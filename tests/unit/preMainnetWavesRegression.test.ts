import { afterEach, describe, expect, it, vi } from 'vitest';
import { Transaction } from '@mysten/sui/transactions';
import { decodePtb, verifyIntent } from '@lofi-citadel/ptb-checker';
import { DeepBookClient } from '@mysten/deepbook-v3';
import {
  analyzeUnsignedTxBlastRadius,
  classifyWalletObjectsForRebate,
  compileAndSimulateSwapPtb,
  compileIntentPolicy,
  evaluateTribunalFirewall,
  fetchSharedKioskObjectsForCaps,
  resolveDeepBookV3PoolForPair,
  sharedSuiTransport,
  streamWalletRebatesLive,
} from '@lofi-citadel/sui-engine';
import { auditWebsiteUrlServer } from '@lofi-citadel/edge-intel';
import { evaluateTxFirewallPolicy } from '../../apps/web/src/lib/txFirewall';
import { dryRunSuiTransaction } from '../../apps/web/src/lib/suiTxBuilder';
import { executeWalrusBlobLoad } from '../../apps/web/src/modules/walrus/walrusLoad';
import {
  extractSimulatedObjectChanges,
  findMissingExitedObjectIds,
  type SimulatedObjectChange,
} from '@lofi-citadel/sui-engine';
import { dryRunIncineratorWithIsolation } from '../../apps/web/src/lib/incineratorPtb';
import { streamSquadMissionLive } from '../../apps/web/src/lib/apiClient';
import { signAndExecuteSuiTransaction, type DiscoveredSuiWallet } from '../../apps/web/src/lib/walletStandard';
import { parseRouteFromLocation } from '../../apps/web/src/lib/router';
import { buildMcpManifest } from '../../apps/web/worker/aiOrchestratorEdge';
import workerDefault, { isAllowedOrigin } from '../../apps/web/worker/index';

const SENDER = '0x0000000000000000000000000000000000000000000000000000000000001111';
const OTHER = '0x0000000000000000000000000000000000000000000000000000000000002222';
const SUI = '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI';
const USDC = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';
const CETUS = '0x06864a6f921804860930db6ddbe2e16acdf8504495ea7481637a1c8b9a8fe54b::cetus::CETUS';
const BUCK = '0xce7ff77a83ea0cb6fd39bd8748e2ec89a3f41e8efdc3f4eb123e0ca37b184db2::buck::BUCK';
const DEEP = '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::DEEP';
const FAKE_DEEP = '0xdeadbeef00000000000000000000000000000000000000000000000000000000::deep::DEEP';
const UNCURATED = `0x${'f'.repeat(64)}::alpha::ALPHA`;
const STAKED_SUI_OBJ = `0x${'a'.repeat(64)}`;
const LP_POS_OBJ = `0x${'b'.repeat(64)}`;
const KIOSK_ID = `0x${'c'.repeat(64)}`;
const KIOSK_CAP_ID = `0x${'d'.repeat(64)}`;

function encodeUleb128(n: number): number[] {
  const out: number[] = [];
  let v = n >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    out.push(b);
  } while (v !== 0);
  return out;
}

function hexToBytes(hex: string): number[] {
  const clean = hex.replace(/^0x/, '').padStart(64, '0');
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 2) {
    out.push(parseInt(clean.slice(i, i + 2), 16));
  }
  return out;
}

function u64Le(v: bigint): number[] {
  const out: number[] = [];
  let x = v;
  for (let i = 0; i < 8; i += 1) {
    out.push(Number(x & 0xffn));
    x >>= 8n;
  }
  return out;
}

function buildMoveCallRaw(pkg: string, mod: string, fn: string, gasBudgetMist = 1_000_000n): Uint8Array {
  const modBytes = Array.from(new TextEncoder().encode(mod));
  const fnBytes = Array.from(new TextEncoder().encode(fn));
  return Uint8Array.from([
    0, // TransactionData::V1
    0, // ProgrammableTransaction
    0, // 0 inputs
    1, // 1 command
    0, // MoveCall
    ...hexToBytes(pkg),
    ...encodeUleb128(modBytes.length),
    ...modBytes,
    ...encodeUleb128(fnBytes.length),
    ...fnBytes,
    0, // 0 type args
    0, // 0 args
    ...hexToBytes(SENDER),
    0, // 0 gas payments
    ...hexToBytes(SENDER),
    ...u64Le(1_000n),
    ...u64Le(gasBudgetMist),
    0, // Expiration::None
  ]);
}

function buildSplitGasRaw(amountMist: bigint, gasBudgetMist = 5_000_000n, extraInputObjId?: string): Uint8Array {
  const amtBytes = u64Le(amountMist);
  const inputs: number[] = [
    0, // CallArg::Pure
    ...encodeUleb128(amtBytes.length),
    ...amtBytes,
  ];
  let inputCount = 1;
  if (extraInputObjId) {
    inputCount = 2;
    inputs.push(
      1, // CallArg::Object
      0, // ObjectArg::ImmOrOwnedObject
      ...hexToBytes(extraInputObjId),
      ...u64Le(1n), // version
      32, // digest len
      ...Array(32).fill(7), // digest bytes
    );
  }
  return Uint8Array.from([
    0, // TransactionData::V1
    0, // ProgrammableTransaction
    ...encodeUleb128(inputCount),
    ...inputs,
    1, // 1 command
    2, // Command::SplitCoins
    0, // Argument::GasCoin
    1, // 1 amount
    1, 0, 0, // Argument::Input(0)
    ...hexToBytes(SENDER),
    0,
    ...hexToBytes(SENDER),
    ...u64Le(1_000n),
    ...u64Le(gasBudgetMist),
    0,
  ]);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Wave 1 — txFirewall, presignFirewall, intentVerifier, DeepBook fallback & tribunal wire checks', () => {
  it('allows canonical 22-coin swaps (USDC -> CETUS, SUI -> BUCK) without false bait-token DENY', () => {
    const decision = evaluateTxFirewallPolicy({
      dryRun: {
        ok: true,
        network: 'mainnet',
        txBytesB64: 'stub',
        txBytesSha256: 'abc',
        senderAddress: SENDER,
        gasComputationMist: '1000000',
        gasStorageMist: '500000',
        netGasMist: '1000000',
        balanceChanges: [
          { owner: SENDER, coinType: USDC, amount: '-100000000' }, // 100 USDC
          { owner: SENDER, coinType: CETUS, amount: '500000000000' }, // 500 CETUS
        ],
      },
      senderAddress: SENDER,
      proposalKind: 'swap',
      usdPricesByCoinType: { [USDC]: 1, [CETUS]: 0.2 },
    });
    expect(decision.action).toBe('ALLOW');

    const buckDecision = evaluateTxFirewallPolicy({
      dryRun: {
        ok: true,
        network: 'mainnet',
        txBytesB64: 'stub',
        txBytesSha256: 'abc',
        senderAddress: SENDER,
        gasComputationMist: '1000000',
        gasStorageMist: '500000',
        netGasMist: '1000000',
        balanceChanges: [
          { owner: SENDER, coinType: SUI, amount: '-1000000000' },
          { owner: SENDER, coinType: BUCK, amount: '3000000000' },
        ],
      },
      senderAddress: SENDER,
      proposalKind: 'swap',
      usdPricesByCoinType: { [SUI]: 3, [BUCK]: 1 },
    });
    expect(buckDecision.action).toBe('ALLOW');
  });

  it('downgrades > 75 SUI outflow to overridable WARN and blocks snake_case cap destruction', () => {
    const bigSend = evaluateTxFirewallPolicy({
      dryRun: {
        ok: true,
        network: 'mainnet',
        txBytesB64: 'stub',
        txBytesSha256: 'abc',
        senderAddress: SENDER,
        gasComputationMist: '1000000',
        gasStorageMist: '0',
        netGasMist: '1000000',
        balanceChanges: [
          { owner: SENDER, coinType: SUI, amount: '-120000000000' },
          { owner: OTHER, coinType: SUI, amount: '119999000000' },
        ],
      },
      senderAddress: SENDER,
    });
    expect(bigSend.action).toBe('WARN');
    expect(bigSend.triggeredRules.some((r) => r.id === 'outflow-limit' && r.severity === 'warn')).toBe(true);

    const snakeCap = evaluateTxFirewallPolicy({
      dryRun: {
        ok: true,
        network: 'mainnet',
        txBytesB64: 'stub',
        txBytesSha256: 'abc',
        senderAddress: SENDER,
        gasComputationMist: '1000000',
        gasStorageMist: '0',
        netGasMist: '1000000',
        balanceChanges: [],
      },
      senderAddress: SENDER,
      transferredObjectTypes: ['cmd:0:0x2::package::make_immutable', 'policy_vault::transfer_cap'],
    });
    expect(snakeCap.action).toBe('DENY');
    expect(snakeCap.triggeredRules.some((r) => r.id === 'privileged-cap-transfer')).toBe(true);
  });

  it('treats fair-value uncurated swap output as WARN and <85% bait return as DENY', () => {
    const fair = evaluateTxFirewallPolicy({
      dryRun: {
        ok: true,
        network: 'mainnet',
        txBytesB64: 'stub',
        txBytesSha256: 'abc',
        senderAddress: SENDER,
        gasComputationMist: '1000000',
        gasStorageMist: '0',
        netGasMist: '1000000',
        balanceChanges: [
          { owner: SENDER, coinType: USDC, amount: '-10000000' }, // $10
          { owner: SENDER, coinType: UNCURATED, amount: '9500000000' }, // $9.50
        ],
      },
      senderAddress: SENDER,
      proposalKind: 'swap',
      resolvedDecimals: { [UNCURATED]: 9 },
      usdPricesByCoinType: { [USDC]: 1, [UNCURATED]: 1 },
    });
    expect(fair.action).toBe('WARN');

    const bait = evaluateTxFirewallPolicy({
      dryRun: {
        ok: true,
        network: 'mainnet',
        txBytesB64: 'stub',
        txBytesSha256: 'abc',
        senderAddress: SENDER,
        gasComputationMist: '1000000',
        gasStorageMist: '0',
        netGasMist: '1000000',
        balanceChanges: [
          { owner: SENDER, coinType: USDC, amount: '-10000000' }, // $10
          { owner: SENDER, coinType: UNCURATED, amount: '1000000000' }, // $1
        ],
      },
      senderAddress: SENDER,
      proposalKind: 'swap',
      resolvedDecimals: { [UNCURATED]: 9 },
      usdPricesByCoinType: { [USDC]: 1, [UNCURATED]: 1 },
    });
    expect(bait.action).toBe('DENY');
  });

  it('flags non-Coin StakedSui/LP drains as HIGH_RISK in presignFirewall & exempts safe Kiosk close', async () => {
    const rawMove = Buffer.from(buildMoveCallRaw(OTHER, 'drain', 'steal_stake')).toString('base64');
    vi.spyOn(sharedSuiTransport, 'simulateRawTransaction').mockResolvedValueOnce({
      success: true,
      gasComputationMist: '1000000',
      gasStorageMist: '0',
      gasRebateMist: '0',
      netGasMist: '1000000',
      balanceChanges: [{ owner: SENDER, coinType: SUI, amount: '1' }],
      objectChanges: [
        {
          objectId: STAKED_SUI_OBJ,
          objectType: '0x3::staking_pool::StakedSui',
          idOperation: 'None',
          inputState: 'Exists',
          outputState: 'ObjectWrite',
          inputOwner: { kind: 'AddressOwner', address: SENDER },
          outputOwner: { kind: 'AddressOwner', address: OTHER },
        },
      ],
      latencyMs: 12,
    });
    const drainReport = await analyzeUnsignedTxBlastRadius({
      txBytesBase64: rawMove,
      network: 'mainnet',
      expectedSender: SENDER,
      skipLivePriceFetch: true,
    });
    expect(drainReport.verdict).toBe('HIGH_RISK');
    expect(drainReport.plainEnglish.some((l) => /non-coin asset exit/i.test(l))).toBe(true);

    const rawKioskClose = Buffer.from(buildMoveCallRaw('0x2', 'kiosk', 'close_and_withdraw')).toString('base64');
    vi.spyOn(sharedSuiTransport, 'simulateRawTransaction').mockResolvedValueOnce({
      success: true,
      gasComputationMist: '500000',
      gasStorageMist: '0',
      gasRebateMist: '2500000',
      netGasMist: '-2000000',
      balanceChanges: [{ owner: SENDER, coinType: SUI, amount: '2000000' }],
      objectChanges: [
        {
          objectId: KIOSK_CAP_ID,
          objectType: '0x2::kiosk::KioskOwnerCap',
          idOperation: 'Deleted',
          inputState: 'Exists',
          outputState: 'DoesNotExist',
          inputOwner: { kind: 'AddressOwner', address: SENDER },
          outputOwner: null,
        },
      ],
      latencyMs: 8,
    });
    const kioskReport = await analyzeUnsignedTxBlastRadius({
      txBytesBase64: rawKioskClose,
      network: 'mainnet',
      expectedSender: SENDER,
      skipLivePriceFetch: true,
    });
    expect(kioskReport.verdict).toBe('SAFE');
  });

  it('fails closed in intentVerifier.swapMinOut on non-Coin LP position drain', () => {
    const decoded = decodePtb(buildMoveCallRaw(OTHER, 'router', 'swap'));
    const res = verifyIntent(decoded, {
      kind: 'swapMinOut',
      network: 'mainnet',
      sender: SENDER,
      fromCoinType: SUI,
      toCoinType: USDC,
      minOutRaw: 1_000n,
      simulationSuccess: true,
      balanceChanges: [
        { owner: SENDER, coinType: SUI, amount: '-1000000000' },
        { owner: SENDER, coinType: USDC, amount: '3000000' },
      ],
      objectChanges: [
        {
          objectId: LP_POS_OBJ,
          objectType: '0x1eab::position::Position',
          idOperation: 'None',
          inputState: 'Exists',
          outputState: 'ObjectWrite',
          inputOwner: { kind: 'AddressOwner', address: SENDER },
          outputOwner: { kind: 'ObjectOwner', address: OTHER },
        },
      ],
    });
    expect(res.ok).toBe(false);
    expect(res.issues.some((i) => i.code === 'NON_COIN_OBJECT_DRAIN')).toBe(true);
  });

  it('falls through from non-whitelisted DeepBook pool to Aftermath SOR only when allowRouterFallback=true', async () => {
    vi.spyOn(DeepBookClient.prototype, 'whitelisted').mockResolvedValue(false);
    vi.spyOn(Transaction.prototype, 'build').mockResolvedValue(buildMoveCallRaw(OTHER, 'aftermath', 'trade'));
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('aftermath.finance/api/router/v1/transactions/trade')) {
        const tx = new Transaction();
        tx.setSender(SENDER);
        return new Response(
          JSON.stringify({
            txKind: Buffer.from(buildMoveCallRaw(OTHER, 'aftermath', 'trade')).toString('base64'),
            route: { coinOut: { amount: '3000000n' } },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.spyOn(sharedSuiTransport, 'simulateRawTransaction').mockResolvedValue({
      success: true,
      gasComputationMist: '1000000',
      gasStorageMist: '0',
      gasRebateMist: '0',
      netGasMist: '1000000',
      balanceChanges: [
        { owner: SENDER, coinType: SUI, amount: '-1000000000' },
        { owner: SENDER, coinType: USDC, amount: '3000000' },
      ],
      latencyMs: 5,
    });
    vi.spyOn(Transaction, 'fromKind').mockImplementation(() => {
      const t = new Transaction();
      t.moveCall({ target: `${OTHER}::aftermath::trade` });
      return t;
    });

    const baseReq = {
      walletAddress: SENDER,
      from: { symbol: 'SUI', coinType: SUI, decimals: 9 },
      to: { symbol: 'USDC', coinType: USDC, decimals: 6 },
      amountIn: 1,
      slippageBps: 100,
      preferredQuote: {
        venueId: 'deepbook',
        venueLabel: 'DeepBook v3',
        source: 'cetus_v3' as const,
        ok: true,
        amountInRaw: '1000000000',
        amountOutRaw: '3000000',
        amountOut: 3,
        effectivePrice: 3,
        deviationPct: 0,
        avgFeeBps: 5,
        gasEstimateSui: 0.002,
        hopCount: 1,
        protocolsUsed: ['DEEPBOOKV3'],
        hops: [],
        latencyMs: 10,
        isBest: true,
        savingsVsWorstPct: 0,
        savingsVsWorstOut: 0,
      },
    };

    const strict = await compileAndSimulateSwapPtb(baseReq);
    expect(strict.ok).toBe(false);
    expect(strict.error).toMatch(/not whitelisted/i);

    const fallback = await compileAndSimulateSwapPtb({ ...baseReq, allowRouterFallback: true });
    expect(fallback.builderKind).toBe('aftermath_v1');
    expect(fetchMock).toHaveBeenCalled();
  });

  it('blocks raw-wire object injection & SplitCoins amount mismatch in tribunal/ptbFirewall and binds wireDigest', () => {
    const rawGood = buildSplitGasRaw(1_000_000n, 5_000_000n);
    const rawMismatchAmt = buildSplitGasRaw(9_000_000n, 5_000_000n);
    const rawInjectedObj = buildSplitGasRaw(1_000_000n, 5_000_000n, LP_POS_OBJ);

    const policy = compileIntentPolicy({
      userAddress: SENDER,
      network: 'mainnet',
      intentSummary: 'split gas test',
      allowedCoinTypes: [SUI],
      maxAmountMist: 10_000_000n,
      allowedPackages: ['0x2'],
      allowedMoveFunctions: ['0x2::coin::zero'],
      allowedRecipients: [SENDER],
      allowedInputObjectIds: [STAKED_SUI_OBJ],
      maxSlippageBps: 50,
      maxGasBudgetMist: 5_000_000n,
      nonce: 'nonce-123456',
      nowMs: 1_000_000,
    });
    const proposal = {
      proposalId: 'prop_1',
      proposedBy: 'router' as const,
      sender: SENDER,
      network: 'mainnet' as const,
      gasBudgetMist: '5000000',
      nonce: 'nonce-123456',
      quoteTimestampMs: 1_000_000,
      marketDataSource: 'LIVE_MAINNET' as const,
      commands: [{ kind: 'SplitCoins' as const, coinType: SUI, amountsMist: ['1000000'] }],
      inputObjectIds: [],
      declaredSummary: 'Split 0.001 SUI',
    };
    const sim = {
      available: true,
      success: true,
      netOutflowMistByCoin: { [SUI]: '1000000' },
      recipientsTouched: [SENDER],
      gasUsedMist: '1000000',
    };

    const okRes = evaluateTribunalFirewall({ policy, proposal, simulation: sim, usedNonces: new Set(), nowMs: 1_000_000, rawTxBytes: rawGood });
    const noWireRes = evaluateTribunalFirewall({ policy, proposal, simulation: sim, usedNonces: new Set(), nowMs: 1_000_000 });
    expect(okRes.allowed).toBe(true);
    expect(okRes.txSpecDigestHex).not.toBe(noWireRes.txSpecDigestHex);

    const amtBad = evaluateTribunalFirewall({ policy, proposal, simulation: sim, usedNonces: new Set(), nowMs: 1_000_000, rawTxBytes: rawMismatchAmt });
    expect(amtBad.allowed).toBe(false);
    expect(amtBad.violations.some((v) => v.title.includes('SplitCoins Amount Mismatch'))).toBe(true);

    const objBad = evaluateTribunalFirewall({ policy, proposal, simulation: sim, usedNonces: new Set(), nowMs: 1_000_000, rawTxBytes: rawInjectedObj });
    expect(objBad.allowed).toBe(false);
    expect(objBad.violations.some((v) => v.code === 'OBJECT_INJECTION_DETECTED')).toBe(true);
  });
});

describe('Wave 2 — Incinerator safety, shared Kiosks, Squad SSE & anti-copycat DeepBook routing', () => {
  it('protects StakedWal, ObligationKey, LPPosition, Walrus Blob & NFTs from burn lists', () => {
    const report = classifyWalletObjectsForRebate({
      address: SENDER,
      network: 'mainnet',
      objects: [
        { objectId: `0x${'1'.repeat(64)}`, version: 1, digest: 'd', storageRebateMist: '1000', typeRepr: '0xabc::staking::StakedWal' },
        { objectId: `0x${'2'.repeat(64)}`, version: 1, digest: 'd', storageRebateMist: '1000', typeRepr: '0xabc::lending::ObligationKey' },
        { objectId: `0x${'3'.repeat(64)}`, version: 1, digest: 'd', storageRebateMist: '1000', typeRepr: '0xabc::dex::LPPosition' },
        { objectId: `0x${'4'.repeat(64)}`, version: 1, digest: 'd', storageRebateMist: '1000', typeRepr: '0xabc::blob::Blob' },
        { objectId: `0x${'5'.repeat(64)}`, version: 1, digest: 'd', storageRebateMist: '1000', typeRepr: '0xabc::events::Ticket' },
      ],
      coinMetaMap: {},
      hasMorePages: false,
      latencyMs: 5,
    });
    expect(report.protectedObjects).toHaveLength(5);
    expect(report.otherObjects).toHaveLength(0);
  });

  it('resolves shared empty 0x2::kiosk::Kiosk objects via batched multiGetObjects and isolates failures', async () => {
    const shared = await fetchSharedKioskObjectsForCaps(
      'mainnet',
      [
        {
          objectId: KIOSK_CAP_ID,
          version: 1,
          digest: 'cap',
          storageRebateMist: '1500000',
          typeRepr: '0x2::kiosk::KioskOwnerCap',
          kioskCapForId: KIOSK_ID,
        },
      ],
      async () => ({
        data: {
          multiGetObjects: [
            {
              address: KIOSK_ID,
              version: 3,
              digest: 'kiosk',
              storageRebate: '2000000',
              asMoveObject: { contents: { type: { repr: '0x2::kiosk::Kiosk' }, json: { item_count: '0' } } },
            },
          ],
        },
      }),
    );
    expect(shared).toHaveLength(1);
    expect(shared[0]?.kioskItemCount).toBe(0);

    const badKiosk = { kioskId: `0x${'9'.repeat(64)}`, kioskCapId: `0x${'8'.repeat(64)}`, storageRebateMist: '1000', estimatedRefundSui: 0.001 };
    const goodKiosk = { kioskId: KIOSK_ID, kioskCapId: KIOSK_CAP_ID, storageRebateMist: '2000', estimatedRefundSui: 0.002 };
    const badQuar = `0x${'7'.repeat(64)}`;
    const goodQuar = `0x${'6'.repeat(64)}`;
    const isolated = await dryRunIncineratorWithIsolation(
      { zeroCoins: [], mergeGroups: [], emptyKiosks: [goodKiosk, badKiosk], quarantineObjectIds: [goodQuar, badQuar], waterLegacyPct: 0 },
      SENDER,
      'mainnet',
      async (p) => {
        const fail =
          (p.emptyKiosks ?? []).some((k) => k.kioskId === badKiosk.kioskId) ||
          p.quarantineObjectIds.includes(badQuar);
        return {
          ok: !fail,
          network: 'mainnet',
          txBytesB64: '',
          commandCount: 1,
          deletedEstimate: 1,
          computationCostMist: '0',
          storageCostMist: '0',
          storageRebateMist: '0',
          netProfitMist: '0',
          netProfitSui: 0,
          storageRebateSui: 0,
          gasFeeGrossSui: 0,
          isProfitable: !fail,
          balanceChanges: [],
          ...(fail ? { error: 'restricted_item' } : {}),
        };
      },
    );
    expect(isolated.receipt.ok).toBe(true);
    expect(isolated.skippedObjects.map((s) => s.objectId)).toContain(badKiosk.kioskId);
    expect(isolated.skippedObjects.map((s) => s.objectId)).toContain(badQuar);
  });

  it('rejects copycat DEEP ticker spoofing in resolveDeepBookV3PoolForPair', async () => {
    const spoofed = await resolveDeepBookV3PoolForPair(FAKE_DEEP, SUI);
    expect(spoofed).toBeNull();
    const real = await resolveDeepBookV3PoolForPair(DEEP, SUI);
    expect(real).toEqual({ poolKey: 'DEEP_SUI', side: 'sell' });
  });

  it('unwraps unwrapped Squad SSE events and normalizes legacy forensics/warning/ruling values', async () => {
    const sseBody = [
      'event: post\ndata: {"id":"p1","stepIndex":0,"from":"forensics","to":"router","kind":"ruling","status":"warning","headline":"Test","summarySimple":"Ok","summaryPro":"ok","toolName":"t","durationMs":10,"xmlWrapped":true,"timestampMs":1}\n\n',
      'event: done\ndata: {"mission":{"missionId":"m1","preset":"check_before_ape","title":"T","targetLabel":"LOFI","verdict":"CAUTION","vetoed":false,"summarySimple":"s","summaryPro":"p","posts":[{"id":"p1","stepIndex":0,"from":"forensics","to":"router","kind":"ruling","status":"warning","headline":"Test","summarySimple":"Ok","summaryPro":"ok","toolName":"t","durationMs":10,"xmlWrapped":true,"timestampMs":1}],"dagSha256":"abc","walrusBlobId":"w"}}\n\n',
    ].join('');
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(sseBody, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }),
    );
    const seen: string[] = [];
    const mission = await streamSquadMissionLive(
      { preset: 'check_before_ape', query: 'LOFI', mode: 'simple', network: 'mainnet' },
      { onPost: (p) => seen.push(`${p.from}:${p.status}:${p.kind}`) },
    );
    expect(seen).toEqual(['archivist:needs_you:verdict']);
    expect(mission?.posts[0]?.from).toBe('archivist');
    expect(mission?.posts[0]?.status).toBe('needs_you');
    expect(mission?.posts[0]?.kind).toBe('verdict');
  });
});

describe('Wave 3 & Mainnet Cutover Edge Guards', () => {
  it('routes paid bucket through RATE_LIMITER_DO, handles bare /check & /card/, returns 404 JSON on unknown edge routes, and respects EXTRA_ALLOWED_ORIGINS', async () => {
    const doCalls: string[] = [];
    const env = {
      ASSETS: {
        fetch: async () => new Response('<html><head><title>Glacier</title></head><body>ok</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        }),
      },
      RATE_LIMITER_DO: {
        idFromName: (name: string) => {
          doCalls.push(name);
          return { name };
        },
        get: () => ({
          fetch: async () => new Response(JSON.stringify({ allowed: true, retryAfterSec: 0 }), { status: 200 }),
        }),
      },
      EXTRA_ALLOWED_ORIGINS: 'https://mirror.example, https://*.wildcard.invalid',
    };

    expect(isAllowedOrigin('https://mirror.example', new URL('https://loficitadel.tgbakash64.workers.dev'), env)).toBe(true);
    expect(isAllowedOrigin('https://a.wildcard.invalid', new URL('https://loficitadel.tgbakash64.workers.dev'), env)).toBe(false);

    const bareCheck = await workerDefault.fetch(new Request('https://loficitadel.tgbakash64.workers.dev/check'), env as never);
    expect(bareCheck.status).toBe(200);
    const bareCard = await workerDefault.fetch(new Request('https://loficitadel.tgbakash64.workers.dev/card/'), env as never);
    expect(bareCard.status).toBe(200);
    const scanCheck = await workerDefault.fetch(new Request('https://loficitadel.tgbakash64.workers.dev/check?scan=LOFI'), env as never);
    expect(await scanCheck.text()).toContain('og:image');

    const unknownApi = await workerDefault.fetch(new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/__nope__'), env as never);
    expect(unknownApi.status).toBe(404);
    expect(unknownApi.headers.get('content-type')).toContain('application/json');

    await workerDefault.fetch(
      new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/v1/blocklist-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domains: [] }),
      }),
      env as never,
    );
    expect(doCalls.some((c) => c.startsWith('paid:'))).toBe(true);

    expect(parseRouteFromLocation('/check', '?scan=LOFI').query).toBe('LOFI');
    const mcp = buildMcpManifest('https://loficitadel.tgbakash64.workers.dev');
    expect(mcp.tools.map((t) => t.name)).toContain('glacier_coin_xray');
    expect(mcp.tools.map((t) => t.name)).toContain('glacier_url_audit');
    const coinXrayTool = mcp.tools.find((t) => t.name === 'glacier_coin_xray');
    expect(coinXrayTool?.description).toMatch(/GraphQL.*metadata.*TreasuryCap/i);
    expect(coinXrayTool?.inputSchema).toMatchObject({
      anyOf: [{ required: ['type'] }, { required: ['coinType'] }],
    });
    expect((coinXrayTool?.inputSchema as { required?: string[] } | undefined)?.required).toBeUndefined();
  });

  it('falls back to DexScreener backup when gecko-screener upstream returns 502', async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (u.includes('api.geckoterminal.com')) {
        return new Response('Bad Gateway', { status: 502, headers: { 'Content-Type': 'text/plain' } });
      }
      if (u.includes('token-boosts/top/v1')) {
        return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (u.includes('api.dexscreener.com/tokens/v1/sui/')) {
        return new Response(
          JSON.stringify([
            {
              chainId: 'sui',
              dexId: 'cetus',
              pairAddress: '0xb8d7d9e66a60c239e7a60110efcf8de6c705580ed924d0dde141f4a0e2c90105',
              baseToken: {
                address: '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI',
                symbol: 'SUI',
                name: 'Sui',
              },
              quoteToken: {
                address: '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC',
                symbol: 'USDC',
                name: 'USD Coin',
              },
              priceUsd: '0.57',
              liquidity: { usd: 5000000 },
              volume: { h24: 1200000 },
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('not found', { status: 404 });
    });
    const origFetch = globalThis.fetch;
    globalThis.fetch = mockFetch as typeof fetch;
    try {
      const env = {
        ASSETS: { fetch: async () => new Response('ok', { status: 200 }) },
      };
      const res = await workerDefault.fetch(
        new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/market/gecko-screener?feed=top_volume'),
        env as never,
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as { source?: string; data?: unknown[] };
      expect(body.source).toBe('dexscreener_backup');
      expect((body.data ?? []).length).toBeGreaterThan(0);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('never trusts @ userinfo or non-ASCII URLs as OFFICIAL in urlAuditServer', async () => {
    const atSpoof = await auditWebsiteUrlServer('https://app.cetus.zone@evil.example', { liveIntel: false });
    expect(atSpoof.isOfficialTrusted).toBe(false);
    const userInfoTrustedHost = await auditWebsiteUrlServer('https://user@app.cetus.zone', { liveIntel: false });
    expect(userInfoTrustedHost.isOfficialTrusted).toBe(false);
    const idnSpoof = await auditWebsiteUrlServer('https://app.cetus.zone\u200b', { liveIntel: false });
    expect(idnSpoof.isOfficialTrusted).toBe(false);
  });

  it('blocks Wallet Standard signing when active account chain is pinned to Testnet during Mainnet tx', async () => {
    const walletEntry = {
      id: 'mock_wallet',
      name: 'MockWallet',
      wallet: {
        name: 'MockWallet',
        chains: ['sui:mainnet', 'sui:testnet'],
        accounts: [{ address: SENDER, chains: ['sui:testnet'], features: [], publicKey: new Uint8Array(32) }],
        features: {
          'sui:signAndExecuteTransaction': { signAndExecuteTransaction: vi.fn() },
        },
      },
    } as unknown as DiscoveredSuiWallet;

    const tx = new Transaction();
    const res = await signAndExecuteSuiTransaction({
      entry: walletEntry,
      expectedChain: 'sui:mainnet',
      targetChain: 'sui:mainnet',
      txBytesB64: 'AAAAAAAAAAAAAAAAAAAAAAAA',
      dryRunVerified: true,
      accountAddress: SENDER,
      expectedTxBytesSha256: 'abc',
      actualTxBytesSha256: 'abc',
      transactionObject: tx,
    });
    expect(res.ok).toBe(false);
    expect(res.errors[0]).toMatch(/active on sui:testnet.*sui:mainnet/i);
  });

  it('denies non-Coin owned-object exits (StakedSui, LP Position, unknown object) in Clear-Sign txFirewall', () => {
    const decision = evaluateTxFirewallPolicy({
      dryRun: {
        ok: true,
        network: 'mainnet',
        txBytesB64: 'stub',
        txBytesSha256: 'abc',
        senderAddress: SENDER,
        gasComputationMist: '1000000',
        gasStorageMist: '0',
        netGasMist: '1000000',
        balanceChanges: [{ owner: SENDER, coinType: SUI, amount: '1' }],
      },
      senderAddress: SENDER,
      nonCoinObjectExits: ['0x3::staking_pool::StakedSui (transferred)', '0x1eab::position::Position (wrapped)'],
    });
    expect(decision.action).toBe('DENY');
    expect(decision.triggeredRules.some((r) => r.id === 'non-coin-object-exit' && r.severity === 'deny')).toBe(true);
  });

  it('flags transferred AND wrapped non-Coin exits in Worker ptb-dryrun and exempts safe Kiosk close', async () => {
    const env = { ASSETS: { fetch: async () => new Response('ok') } };
    const drainB64 = Buffer.from(buildMoveCallRaw(OTHER, 'drain', 'steal')).toString('base64');
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: {
            simulateTransaction: {
              effects: {
                status: 'SUCCESS',
                gasEffects: { gasSummary: { computationCost: '1000000', storageCost: '0', storageRebate: '0' } },
                balanceChanges: { nodes: [] },
                objectChanges: {
                  nodes: [
                    {
                      address: STAKED_SUI_OBJ,
                      idCreated: false,
                      idDeleted: false,
                      inputState: {
                        owner: { __typename: 'AddressOwner', address: { address: SENDER } },
                        asMoveObject: { contents: { type: { repr: '0x3::staking_pool::StakedSui' } } },
                      },
                      outputState: {
                        owner: { __typename: 'AddressOwner', address: { address: OTHER } },
                        asMoveObject: { contents: { type: { repr: '0x3::staking_pool::StakedSui' } } },
                      },
                    },
                    {
                      address: LP_POS_OBJ,
                      idCreated: false,
                      idDeleted: false,
                      inputState: {
                        owner: { __typename: 'AddressOwner', address: { address: SENDER } },
                        asMoveObject: { contents: { type: { repr: '0x1eab::position::Position' } } },
                      },
                      outputState: null,
                    },
                  ],
                },
              },
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const drainRes = await workerDefault.fetch(
      new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/v1/ptb-dryrun', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ txBytesBase64: drainB64, network: 'mainnet' }),
      }),
      env as never,
    );
    const drainJson = (await drainRes.json()) as { objectSummary?: { transferred?: number }; riskFlags?: string[] };
    expect(drainRes.status).toBe(200);
    expect(drainJson.objectSummary?.transferred).toBe(1);
    expect(drainJson.riskFlags?.some((f) => f.includes('NON_COIN_ASSET_EXIT') && f.includes('StakedSui'))).toBe(true);
    expect(drainJson.riskFlags?.some((f) => f.includes('NON_COIN_ASSET_EXIT') && f.includes('Position') && f.includes('wrapped'))).toBe(true);

    const kioskB64 = Buffer.from(buildMoveCallRaw('0x2', 'kiosk', 'close_and_withdraw')).toString('base64');
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: {
            simulateTransaction: {
              effects: {
                status: 'SUCCESS',
                gasEffects: { gasSummary: { computationCost: '500000', storageCost: '0', storageRebate: '2500000' } },
                balanceChanges: {
                  nodes: [
                    { owner: { address: SENDER }, coinType: { repr: '0x2::sui::SUI' }, amount: '2000000' },
                  ],
                },
                objectChanges: {
                  nodes: [
                    {
                      address: KIOSK_CAP_ID,
                      idCreated: false,
                      idDeleted: true,
                      inputState: {
                        owner: { __typename: 'AddressOwner', address: { address: SENDER } },
                        asMoveObject: { contents: { type: { repr: '0x2::kiosk::KioskOwnerCap' } } },
                      },
                      outputState: null,
                    },
                  ],
                },
              },
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const kioskRes = await workerDefault.fetch(
      new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/v1/ptb-dryrun', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ txBytesBase64: kioskB64, network: 'mainnet' }),
      }),
      env as never,
    );
    const kioskJson = (await kioskRes.json()) as { objectSummary?: { transferred?: number }; riskFlags?: string[] };
    expect(kioskRes.status).toBe(200);
    expect(kioskJson.objectSummary?.transferred).toBe(0);
    expect(kioskJson.riskFlags).toEqual([]);
  });

  it('ignores non-numeric item_count in walletObjectStreamer so blank strings are never treated as empty Kiosks', async () => {
    vi.spyOn(sharedSuiTransport, 'graphql').mockResolvedValueOnce({
      data: {
        address: {
          balance: { totalBalance: '1000', coinBalance: '1000', addressBalance: '0' },
          objects: {
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes: [
              {
                address: KIOSK_ID,
                version: 1,
                digest: 'd1',
                storageRebate: '2000000',
                contents: { type: { repr: '0x2::kiosk::Kiosk' }, json: { item_count: '' } },
              },
              {
                address: KIOSK_CAP_ID,
                version: 1,
                digest: 'd2',
                storageRebate: '1000000',
                contents: { type: { repr: '0x2::kiosk::KioskOwnerCap' }, json: { for: KIOSK_ID } },
              },
            ],
          },
        },
      },
      latencyMs: 5,
      endpointUrl: 'https://graphql.mainnet.sui.io/graphql',
    });
    const report = await streamWalletRebatesLive(SENDER, 'mainnet', { maxPages: 1 });
    expect(report.emptyKiosks).toHaveLength(0);
  });

  it('preserves preset=red_team in Worker squad-stream SSE done event and rejects malformed EXTRA_ALLOWED_ORIGINS', async () => {
    const env = {
      ASSETS: { fetch: async () => new Response('ok') },
      EXTRA_ALLOWED_ORIGINS: 'https://mirror.example/, https://mirror.example/subpath, http://insecure.example',
    };
    const originUrl = new URL('https://loficitadel.tgbakash64.workers.dev');
    expect(isAllowedOrigin('https://mirror.example', originUrl, env)).toBe(true);
    expect(isAllowedOrigin('https://mirror.example/subpath', originUrl, env)).toBe(false);
    expect(isAllowedOrigin('http://insecure.example', originUrl, env)).toBe(false);

    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline_test'));
    const res = await workerDefault.fetch(
      new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/ai/squad-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetId: 'LOFI', network: 'mainnet', preset: 'red_team' }),
      }),
      env as never,
    );
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain('"preset":"red_team"');
    expect(body).not.toContain('"forensics"');
  });
});

describe('Gap closure regressions — missing deleted objectTypes & Walrus Load 404 honesty', () => {
  it('resolves empty objectTypes on deleted KioskOwnerCap and deleted StakedSui via one bounded GraphQL multiGetObjects call', async () => {
    const rawKioskClose = buildMoveCallRaw('0x2', 'kiosk', 'close_and_withdraw');
    const shortKioskCapId = `0x${'d'.repeat(64)}`;
    const stakedObjId = `0x${'a'.repeat(64)}`;

    vi.spyOn(sharedSuiTransport, 'getGraphQLClient').mockReturnValue({
      simulateTransaction: vi.fn().mockResolvedValue({
        $kind: 'Transaction',
        Transaction: {
          effects: {
            status: { success: true },
            gasUsed: { computationCost: '500000', storageCost: '0', storageRebate: '2500000' },
            changedObjects: [
              {
                objectId: shortKioskCapId,
                idOperation: 'Deleted',
                inputState: 'Exists',
                outputState: 'DoesNotExist',
                inputOwner: { $kind: 'AddressOwner', AddressOwner: SENDER },
                outputOwner: null,
              },
              {
                objectId: stakedObjId,
                idOperation: 'Deleted',
                inputState: 'Exists',
                outputState: 'DoesNotExist',
                inputOwner: { $kind: 'AddressOwner', AddressOwner: SENDER },
                outputOwner: null,
              },
            ],
          },
          balanceChanges: [{ address: SENDER, coinType: SUI, amount: '2000000' }],
          objectTypes: {},
        },
      }),
    } as unknown as ReturnType<typeof sharedSuiTransport.getGraphQLClient>);

    const gqlSpy = vi.spyOn(sharedSuiTransport, 'graphql').mockResolvedValueOnce({
      data: {
        multiGetObjects: [
          {
            address: shortKioskCapId,
            asMoveObject: { contents: { type: { repr: '0x0000000000000000000000000000000000000000000000000000000000000002::kiosk::KioskOwnerCap' } } },
          },
          {
            address: stakedObjId,
            asMoveObject: { contents: { type: { repr: '0x0000000000000000000000000000000000000000000000000000000000000003::staking_pool::StakedSui' } } },
          },
        ],
      },
      latencyMs: 6,
      endpointUrl: 'https://graphql.mainnet.sui.io/graphql',
    });

    const sim = await sharedSuiTransport.simulateRawTransaction('mainnet', rawKioskClose);
    expect(gqlSpy).toHaveBeenCalledTimes(1);
    expect(sim.objectTypes?.[shortKioskCapId]).toMatch(/^0x0*2::kiosk::KioskOwnerCap$/);
    expect(sim.objectTypes?.[stakedObjId]).toMatch(/^0x0*3::staking_pool::StakedSui$/);
    expect(sim.objectChanges?.find((c) => c.objectId === shortKioskCapId)?.objectType).toMatch(/::kiosk::KioskOwnerCap$/);
    expect(sim.objectChanges?.find((c) => c.objectId === stakedObjId)?.objectType).toMatch(/::staking_pool::StakedSui$/);

    // End-to-end check: deleted StakedSui must report its real Move type (not "unknown object") as HIGH_RISK.
    gqlSpy.mockResolvedValueOnce({
      data: {
        multiGetObjects: [
          {
            address: shortKioskCapId,
            asMoveObject: { contents: { type: { repr: '0x2::kiosk::KioskOwnerCap' } } },
          },
          {
            address: stakedObjId,
            asMoveObject: { contents: { type: { repr: '0x3::staking_pool::StakedSui' } } },
          },
        ],
      },
      latencyMs: 5,
      endpointUrl: 'https://graphql.mainnet.sui.io/graphql',
    });
    const report = await analyzeUnsignedTxBlastRadius({
      txBytesBase64: Buffer.from(rawKioskClose).toString('base64'),
      network: 'mainnet',
      expectedSender: SENDER,
      skipLivePriceFetch: true,
    });
    expect(report.verdict).toBe('HIGH_RISK');
    expect(report.plainEnglish.some((l) => l.includes('0x3::staking_pool::StakedSui'))).toBe(true);
    expect(report.plainEnglish.some((l) => l.includes('unknown object'))).toBe(false);
    expect(report.plainEnglish.some((l) => l.includes('KioskOwnerCap'))).toBe(false);
  });

  it('exempts legitimate 0x2::kiosk::close_and_withdraw when deleted KioskOwnerCap type was missing from GraphQL objectTypes', async () => {
    const rawKioskClose = buildMoveCallRaw('0x2', 'kiosk', 'close_and_withdraw');
    vi.spyOn(sharedSuiTransport, 'getGraphQLClient').mockReturnValue({
      simulateTransaction: vi.fn().mockResolvedValue({
        $kind: 'Transaction',
        Transaction: {
          effects: {
            status: { success: true },
            gasUsed: { computationCost: '500000', storageCost: '0', storageRebate: '2500000' },
            changedObjects: [
              {
                objectId: KIOSK_CAP_ID,
                idOperation: 'Deleted',
                inputState: 'Exists',
                outputState: 'DoesNotExist',
                inputOwner: { $kind: 'AddressOwner', AddressOwner: SENDER },
                outputOwner: null,
              },
            ],
          },
          balanceChanges: [{ address: SENDER, coinType: SUI, amount: '2000000' }],
          objectTypes: {},
        },
      }),
    } as unknown as ReturnType<typeof sharedSuiTransport.getGraphQLClient>);
    vi.spyOn(sharedSuiTransport, 'graphql').mockResolvedValueOnce({
      data: {
        multiGetObjects: [
          {
            address: KIOSK_CAP_ID,
            asMoveObject: { contents: { type: { repr: '0x0000000000000000000000000000000000000000000000000000000000000002::kiosk::KioskOwnerCap' } } },
          },
        ],
      },
      latencyMs: 4,
      endpointUrl: 'https://graphql.mainnet.sui.io/graphql',
    });

    const report = await analyzeUnsignedTxBlastRadius({
      txBytesBase64: Buffer.from(rawKioskClose).toString('base64'),
      network: 'mainnet',
      expectedSender: SENDER,
      skipLivePriceFetch: true,
    });
    expect(report.verdict).toBe('SAFE');
  });

  it('resolves missing deleted objectTypes via gRPC getObjects on failover and caps lookups / fails closed on lookup errors', async () => {
    const rawKioskClose = buildMoveCallRaw('0x2', 'kiosk', 'close_and_withdraw');
    vi.spyOn(sharedSuiTransport, 'getGraphQLClient').mockReturnValue({
      simulateTransaction: vi.fn().mockRejectedValue(new Error('gql_down')),
    } as unknown as ReturnType<typeof sharedSuiTransport.getGraphQLClient>);
    const getObjectsMock = vi.fn().mockResolvedValue({
      objects: [
        { objectId: KIOSK_CAP_ID, type: '0x2::kiosk::KioskOwnerCap' },
        { objectId: STAKED_SUI_OBJ, type: '0x3::staking_pool::StakedSui' },
      ],
    });
    vi.spyOn(sharedSuiTransport, 'getGrpcClient').mockReturnValue({
      simulateTransaction: vi.fn().mockResolvedValue({
        $kind: 'Transaction',
        Transaction: {
          effects: {
            status: { success: true },
            gasUsed: { computationCost: '500000', storageCost: '0', storageRebate: '1000000' },
            changedObjects: [
              {
                objectId: KIOSK_CAP_ID,
                idOperation: 'Deleted',
                inputState: 'Exists',
                outputState: 'DoesNotExist',
                inputOwner: { $kind: 'AddressOwner', AddressOwner: SENDER },
                outputOwner: null,
              },
              {
                objectId: STAKED_SUI_OBJ,
                idOperation: 'Deleted',
                inputState: 'Exists',
                outputState: 'DoesNotExist',
                inputOwner: { $kind: 'AddressOwner', AddressOwner: SENDER },
                outputOwner: null,
              },
            ],
          },
          balanceChanges: [],
          objectTypes: {},
        },
      }),
      getObjects: getObjectsMock,
    } as unknown as ReturnType<typeof sharedSuiTransport.getGrpcClient>);

    const grpcSim = await sharedSuiTransport.simulateRawTransaction('mainnet', rawKioskClose);
    expect(getObjectsMock).toHaveBeenCalledTimes(1);
    expect(getObjectsMock.mock.calls[0]?.[0]?.signal).toBeInstanceOf(AbortSignal);
    expect(grpcSim.objectTypes?.[KIOSK_CAP_ID]).toBe('0x2::kiosk::KioskOwnerCap');
    expect(grpcSim.objectTypes?.[STAKED_SUI_OBJ]).toBe('0x3::staking_pool::StakedSui');

    // Matches short-hex changedObjects IDs against 64-hex padded objectTypes keys.
    const paddedKey = `0x${'d'.padStart(64, '0')}`;
    const shortExtracted = extractSimulatedObjectChanges(
      [
        {
          objectId: '0xd',
          idOperation: 'Deleted',
          inputState: 'Exists',
          outputState: 'DoesNotExist',
          inputOwner: { $kind: 'AddressOwner', AddressOwner: SENDER },
          outputOwner: null,
        },
      ],
      { [paddedKey]: '0x2::kiosk::KioskOwnerCap' },
    );
    expect(shortExtracted[0]?.objectType).toBe('0x2::kiosk::KioskOwnerCap');

    // Lookup error leaves objectType empty so downstream firewall fails closed.
    getObjectsMock.mockRejectedValueOnce(new Error('grpc_get_objects_failed'));
    const failClosedSim = await sharedSuiTransport.simulateRawTransaction('mainnet', rawKioskClose);
    expect(failClosedSim.success).toBe(true);
    expect(failClosedSim.objectChanges?.every((c) => c.objectType === '')).toBe(true);

    // Bounds lookup to 40 IDs and ignores newly created + same-owner in-place mutations.
    const manyChanges: SimulatedObjectChange[] = [
      {
        objectId: `0x${'1'.repeat(64)}`,
        objectType: '',
        idOperation: 'Created',
        inputState: 'DoesNotExist',
        outputState: 'ObjectWrite',
        inputOwner: null,
        outputOwner: { kind: 'AddressOwner', address: SENDER },
      },
      {
        objectId: `0x${'2'.repeat(64)}`,
        objectType: '',
        idOperation: 'None',
        inputState: 'Exists',
        outputState: 'ObjectWrite',
        inputOwner: { kind: 'AddressOwner', address: SENDER },
        outputOwner: { kind: 'AddressOwner', address: SENDER },
      },
      ...Array.from({ length: 45 }, (_, i): SimulatedObjectChange => ({
        objectId: `0x${(i + 100).toString(16).padStart(64, '0')}`,
        objectType: '',
        idOperation: 'Deleted',
        inputState: 'Exists',
        outputState: 'DoesNotExist',
        inputOwner: { kind: 'AddressOwner', address: SENDER },
        outputOwner: null,
      })),
    ];
    const missing = findMissingExitedObjectIds(manyChanges);
    expect(missing).toHaveLength(40);
    expect(missing.includes(`0x${'1'.repeat(64)}`)).toBe(false);
    expect(missing.includes(`0x${'2'.repeat(64)}`)).toBe(false);
  });

  it('never falls back to LOCAL_SANDBOX or fake Walrus Proof Loaded toast on dual-network 404 in WalrusArchiveModule Load', async () => {
    const validBlobId = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_1234';
    const fetchDual = vi.fn().mockRejectedValue(new Error('HTTP 404 Not Found'));

    const mainnetRes = await executeWalrusBlobLoad({
      draftId: validBlobId,
      activeBlobId: '',
      networkMode: 'mainnet',
      fetchDual,
    });
    expect(fetchDual.mock.calls).toEqual([
      [validBlobId, 'mainnet'],
      [validBlobId, 'testnet'],
    ]);
    expect(mainnetRes.ok).toBe(false);
    expect(mainnetRes.blobId).toBeUndefined();
    expect(mainnetRes.dataOrigin).toBeUndefined();
    expect(mainnetRes.verifyNote).toBeNull();
    expect(mainnetRes.toast.tone).toBe('warning');
    expect(mainnetRes.toast.title).toBe('Live Walrus Blob Unavailable');
    expect(mainnetRes.toast.title).not.toMatch(/Walrus Proof Loaded/i);
    expect(mainnetRes.liveWalrusMsg).toMatch(/Live fetch failed on Mainnet & Testnet/i);

    fetchDual.mockClear();
    const testnetRes = await executeWalrusBlobLoad({
      draftId: validBlobId,
      activeBlobId: '',
      networkMode: 'testnet',
      fetchDual,
    });
    expect(fetchDual.mock.calls).toEqual([
      [validBlobId, 'testnet'],
      [validBlobId, 'mainnet'],
    ]);
    expect(testnetRes.ok).toBe(false);
    expect(testnetRes.blobId).toBeUndefined();
    expect(testnetRes.dataOrigin).toBeUndefined();
    expect(testnetRes.verifyNote).toBeNull();
    expect(testnetRes.toast.title).not.toMatch(/Walrus Proof Loaded/i);

    // Fallback succeeds when primary 404s and alternate network has the blob.
    fetchDual
      .mockRejectedValueOnce(new Error('HTTP 404'))
      .mockResolvedValueOnce({
        bytes: new Uint8Array([1, 2, 3, 4]),
        endpointUsed: 'https://aggregator.walrus-testnet.walrus.space',
        sha256Hex: 'deadbeef1234567890',
        quorumVerified: true,
        secondAggregatorUsed: 'https://walrus-testnet-aggregator.nodeinfra.com',
        quorumNote: '2-of-2 match',
      });
    const fallbackRes = await executeWalrusBlobLoad({
      draftId: validBlobId,
      activeBlobId: '',
      networkMode: 'mainnet',
      fetchDual,
      nowMs: () => 100,
    });
    expect(fallbackRes.ok).toBe(true);
    expect(fallbackRes.dataOrigin).toBe('LIVE_TESTNET');
    expect(fallbackRes.toast.tone).toBe('success');

    // Sandbox stays explicitly local without hitting network.
    fetchDual.mockClear();
    const sandboxRes = await executeWalrusBlobLoad({
      draftId: validBlobId,
      activeBlobId: '',
      networkMode: 'sandbox',
      fetchDual,
    });
    expect(fetchDual).not.toHaveBeenCalled();
    expect(sandboxRes.ok).toBe(true);
    expect(sandboxRes.dataOrigin).toBe('LOCAL_SANDBOX');
    expect(sandboxRes.verifyNote).toBeNull();
    expect(sandboxRes.toast.title).toBe('Walrus Proof Loaded');
  });

  it('routes TxExecutionModal dryRunSuiTransaction through simulateRawTransaction so missing deleted objectTypes resolve', async () => {
    const rawKioskClose = buildMoveCallRaw('0x2', 'kiosk', 'close_and_withdraw');
    vi.spyOn(Transaction.prototype, 'build').mockResolvedValueOnce(rawKioskClose);
    const gqlSimMock = vi.fn().mockResolvedValue({
      $kind: 'Transaction',
      Transaction: {
        effects: {
          status: { success: true },
          gasUsed: { computationCost: '500000', storageCost: '0', storageRebate: '2500000' },
          changedObjects: [
            {
              objectId: KIOSK_CAP_ID,
              idOperation: 'Deleted',
              inputState: 'Exists',
              outputState: 'DoesNotExist',
              inputOwner: { $kind: 'AddressOwner', AddressOwner: SENDER },
              outputOwner: null,
            },
            {
              objectId: STAKED_SUI_OBJ,
              idOperation: 'Deleted',
              inputState: 'Exists',
              outputState: 'DoesNotExist',
              inputOwner: { $kind: 'AddressOwner', AddressOwner: SENDER },
              outputOwner: null,
            },
          ],
        },
        balanceChanges: [{ address: SENDER, coinType: SUI, amount: '2000000' }],
        objectTypes: {},
      },
    });
    vi.spyOn(sharedSuiTransport, 'getGraphQLClient').mockReturnValue({
      simulateTransaction: gqlSimMock,
    } as unknown as ReturnType<typeof sharedSuiTransport.getGraphQLClient>);
    const gqlSpy = vi.spyOn(sharedSuiTransport, 'graphql').mockResolvedValueOnce({
      data: {
        multiGetObjects: [
          {
            address: KIOSK_CAP_ID,
            asMoveObject: { contents: { type: { repr: '0x0000000000000000000000000000000000000000000000000000000000000002::kiosk::KioskOwnerCap' } } },
          },
          {
            address: STAKED_SUI_OBJ,
            asMoveObject: { contents: { type: { repr: '0x0000000000000000000000000000000000000000000000000000000000000003::staking_pool::StakedSui' } } },
          },
        ],
      },
      latencyMs: 5,
      endpointUrl: 'https://graphql.mainnet.sui.io/graphql',
    });

    const tx = new Transaction();
    const dryRun = await dryRunSuiTransaction(tx, SENDER, 'mainnet');
    expect(dryRun.ok).toBe(true);
    expect(gqlSimMock).toHaveBeenCalledTimes(1);
    expect(gqlSpy).toHaveBeenCalledTimes(1);
    expect(dryRun.objectTypes?.[KIOSK_CAP_ID]).toMatch(/::kiosk::KioskOwnerCap$/);
    expect(dryRun.objectTypes?.[STAKED_SUI_OBJ]).toMatch(/::staking_pool::StakedSui$/);
    expect(dryRun.objectChanges?.find((c) => c.objectId === KIOSK_CAP_ID)?.objectType).toMatch(/::kiosk::KioskOwnerCap$/);
    expect(dryRun.objectChanges?.find((c) => c.objectId === STAKED_SUI_OBJ)?.objectType).toMatch(/::staking_pool::StakedSui$/);
  });
});
