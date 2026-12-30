import { afterEach, describe, expect, it, vi } from 'vitest';
import { bcs } from '@mysten/sui/bcs';
import { toBase58, toBase64 } from '@mysten/sui/utils';
import {
  decodePtb,
  verifyIntent,
} from '@lofi-citadel/ptb-checker';
import {
  analyzeUnsignedTxBlastRadius,
  compileAndSimulateSwapPtb,
  compileIntentPolicy,
  evaluateDeepSecurityChecks,
  evaluateRawPtbWithFirewall,
  fetchMultiDexRoutesLive,
  sharedSuiTransport,
  SUPPORTED_SWAP_TOKENS,
  verifyAftermathTxCommandsAndMinOut,
} from '@lofi-citadel/sui-engine';
import { Transaction } from '@mysten/sui/transactions';
import { evaluateTxFirewallPolicy } from '../../apps/web/src/lib/txFirewall';
import { parseRouteFromLocation } from '../../apps/web/src/lib/router';
import { fetchDemoPolicyVaultLive, discoverUserPolicyVaultsLive } from '../../apps/web/src/lib/policyVaultClient';
import { buildDustSweepToSuiPtb } from '../../apps/web/src/lib/incineratorPtb';
import { generateQrMatrix } from '../../apps/web/src/lib/qrCanvas';

const SENDER = '0x' + 'aa'.repeat(32);
const OTHER = '0x' + 'bb'.repeat(32);
const PKG = '0x' + 'cc'.repeat(32);
const SUI = '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI';
const SUI_LOWER = '0x2::sui::sui';
const USDC = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';
const DEEP = '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::DEEP';

function validDigest(): string {
  const b = new Uint8Array(32);
  b.fill(9);
  return toBase58(b);
}

function moveCallBytes(mod: string, fn: string, typeArgs: string[] = []): Uint8Array {
  return bcs.TransactionData.serialize({
    V1: {
      sender: SENDER,
      expiration: { Epoch: 600 },
      gasData: {
        owner: SENDER,
        payment: [{ objectId: '0x' + '44'.repeat(32), version: '1', digest: validDigest() }],
        price: '1000',
        budget: '10000000',
      },
      kind: {
        ProgrammableTransaction: {
          inputs: [],
          commands: [{ MoveCall: { package: PKG, module: mod, function: fn, typeArguments: typeArgs, arguments: [] } }],
        },
      },
    },
  }).toBytes();
}

function transferRawInputBytes(recipient = OTHER): Uint8Array {
  return bcs.TransactionData.serialize({
    V1: {
      sender: SENDER,
      expiration: { Epoch: 600 },
      gasData: {
        owner: SENDER,
        payment: [{ objectId: '0x' + '44'.repeat(32), version: '1', digest: validDigest() }],
        price: '1000',
        budget: '10000000',
      },
      kind: {
        ProgrammableTransaction: {
          inputs: [
            { Object: { ImmOrOwnedObject: { objectId: '0x' + '55'.repeat(32), version: '3', digest: validDigest() } } },
            { Pure: { bytes: bcs.Address.serialize(recipient).toBase64() } },
          ],
          commands: [{ TransferObjects: { objects: [{ Input: 0 }], address: { Input: 1 } } }],
        },
      },
    },
  }).toBytes();
}

function makeMoveVecTaintedTransferBytes(recipient = OTHER): Uint8Array {
  return bcs.TransactionData.serialize({
    V1: {
      sender: SENDER,
      expiration: { Epoch: 600 },
      gasData: {
        owner: SENDER,
        payment: [{ objectId: '0x' + '44'.repeat(32), version: '1', digest: validDigest() }],
        price: '1000',
        budget: '10000000',
      },
      kind: {
        ProgrammableTransaction: {
          inputs: [
            { Object: { ImmOrOwnedObject: { objectId: '0x' + '55'.repeat(32), version: '3', digest: validDigest() } } },
            { Pure: { bytes: bcs.Address.serialize(recipient).toBase64() } },
          ],
          commands: [
            { MakeMoveVec: { type: null, elements: [{ Input: 0 }] } },
            { TransferObjects: { objects: [{ Result: 0 }], address: { Input: 1 } } },
          ],
        },
      },
    },
  }).toBytes();
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ptb-checker regression fixes', () => {
  it('allows real SUI -> USDC swap and non-SUI -> non-SUI swap paying native SUI gas (no lowercased SUI bug)', () => {
    const report = decodePtb(moveCallBytes('router', 'swap'));
    const suiToUsdc = verifyIntent(report, {
      kind: 'swapMinOut',
      network: 'mainnet',
      sender: SENDER,
      fromCoinType: SUI,
      toCoinType: USDC,
      minOutRaw: 1_000_000n,
      simulationSuccess: true,
      balanceChanges: [
        { owner: SENDER, coinType: SUI, amount: '-1002000000' },
        { owner: SENDER, coinType: USDC, amount: '1500000' },
      ],
    });
    expect(suiToUsdc.ok).toBe(true);

    const deepToUsdcWithGas = verifyIntent(report, {
      kind: 'swapMinOut',
      network: 'mainnet',
      sender: SENDER,
      fromCoinType: DEEP,
      toCoinType: USDC,
      minOutRaw: 1_000_000n,
      simulationSuccess: true,
      balanceChanges: [
        { owner: SENDER, coinType: DEEP, amount: '-10000000' },
        { owner: SENDER, coinType: SUI, amount: '-2500000' },
        { owner: SENDER, coinType: USDC, amount: '1200000' },
      ],
    });
    expect(deepToUsdcWithGas.ok).toBe(true);
  });

  it('fails closed in swapMinOut when simulationSuccess is omitted or balanceChanges missing', () => {
    const report = decodePtb(moveCallBytes('router', 'swap'));
    const omittedSim = verifyIntent(report, {
      kind: 'swapMinOut',
      network: 'mainnet',
      sender: SENDER,
      fromCoinType: SUI,
      toCoinType: USDC,
      minOutRaw: 0n,
    });
    expect(omittedSim.ok).toBe(false);
    expect(omittedSim.issues.some((i) => i.code === 'SIMULATION_UNVERIFIED')).toBe(true);
    expect(omittedSim.issues.some((i) => i.code === 'ZERO_MIN_OUT')).toBe(true);

    const missingBalances = verifyIntent(report, {
      kind: 'swapMinOut',
      network: 'mainnet',
      sender: SENDER,
      fromCoinType: SUI,
      toCoinType: USDC,
      minOutRaw: 100n,
      simulationSuccess: true,
    });
    expect(missingBalances.ok).toBe(false);
    expect(missingBalances.issues.some((i) => i.code === 'BALANCE_CHANGES_MISSING')).toBe(true);
  });

  it('blocks TransferObjects([input:0], attacker) with zero MoveCalls in allowlistedMoveCalls', () => {
    const report = decodePtb(transferRawInputBytes(OTHER));
    const res = verifyIntent(report, {
      kind: 'allowlistedMoveCalls',
      network: 'mainnet',
      sender: SENDER,
      allowedPackages: [PKG],
      allowedMoveFunctions: [`${PKG}::router::swap`],
    });
    expect(res.ok).toBe(false);
    expect(res.issues.some((i) => i.code === 'UNEXPECTED_COMMAND')).toBe(true);
    expect(res.issues.some((i) => i.code === 'EMPTY_MOVECALLS')).toBe(true);
  });

  it('blocks MakeMoveVec([input:0]) -> TransferObjects(result:0, recipient) in swapMinOut', () => {
    const report = decodePtb(makeMoveVecTaintedTransferBytes(SENDER));
    const res = verifyIntent(report, {
      kind: 'swapMinOut',
      network: 'mainnet',
      sender: SENDER,
      fromCoinType: SUI,
      toCoinType: USDC,
      minOutRaw: 100n,
      simulationSuccess: true,
      balanceChanges: [
        { owner: SENDER, coinType: SUI, amount: '-1000000' },
        { owner: SENDER, coinType: USDC, amount: '200' },
      ],
    });
    expect(res.ok).toBe(false);
    expect(res.issues.some((i) => i.code === 'UNEXPECTED_OBJECT_TRANSFER')).toBe(true);
  });

  it('enforces case-sensitive Move typeArg matching in allowlistedMoveCalls', () => {
    const report = decodePtb(moveCallBytes('vault', 'deposit', [SUI]));
    const mismatchCase = verifyIntent(report, {
      kind: 'allowlistedMoveCalls',
      network: 'mainnet',
      sender: SENDER,
      allowedPackages: [PKG],
      allowedMoveFunctions: [`${PKG}::vault::deposit`],
      allowedTypeArgs: ['0x2::sui::sui'],
    });
    expect(mismatchCase.ok).toBe(false);
    expect(mismatchCase.issues.some((i) => i.code === 'TYPE_ARG_NOT_ALLOWED')).toBe(true);
  });

  it('rejects mismatched rawTxBytes against proposal in ptbFirewall', () => {
    const now = 1_700_000_000_000;
    const policy = compileIntentPolicy({
      userAddress: SENDER,
      network: 'mainnet',
      intentSummary: 'cross-check',
      allowedCoinTypes: [SUI],
      maxAmountMist: 1_000_000n,
      allowedPackages: [PKG],
      allowedMoveFunctions: [`${PKG}::vault::deposit`, `${PKG}::vault::other`],
      allowedRecipients: [OTHER],
      maxSlippageBps: 50,
      maxGasBudgetMist: 20_000_000n,
      nonce: 'nonce-fw-x1',
      nowMs: now,
    });
    const proposal = {
      proposalId: 'p-x1',
      proposedBy: 'router' as const,
      sender: SENDER,
      network: 'mainnet' as const,
      gasBudgetMist: '10000000',
      nonce: 'nonce-fw-x1',
      quoteTimestampMs: now,
      marketDataSource: 'LIVE_MAINNET' as const,
      commands: [{ kind: 'MoveCall' as const, packageId: PKG, module: 'vault', function: 'deposit', typeArgs: [] }],
      inputObjectIds: [],
      declaredSummary: 'deposit',
    };
    const sim = {
      available: true,
      success: true,
      netOutflowMistByCoin: { [SUI]: '100' },
      recipientsTouched: [OTHER],
      mutatedObjectIds: [],
      deletedObjectIds: [],
      gasUsedMist: '1000',
    };
    const wrongTargetBytes = moveCallBytes('vault', 'other');
    const decision = evaluateRawPtbWithFirewall({
      rawTxBytes: wrongTargetBytes,
      policy,
      proposal,
      simulation: sim,
      usedNonces: new Set(),
      nowMs: now,
    });
    expect(decision.allowed).toBe(false);
    expect(decision.violations.some((v) => v.title.includes('Target Mismatch'))).toBe(true);
  });
});

describe('presignFirewall regression fixes', () => {
  it('catches -100 SUI drain when expectedSender is omitted or unpadded (0xaa)', async () => {
    vi.spyOn(sharedSuiTransport, 'simulateRawTransaction').mockResolvedValue({
      success: true,
      gasComputationMist: '1000',
      gasStorageMist: '0',
      gasRebateMist: '0',
      netGasMist: '1000',
      balanceChanges: [{ owner: SENDER, coinType: SUI, amount: (-100_000_000_000n).toString() }],
      latencyMs: 5,
    });
    const bytesB64 = toBase64(moveCallBytes('router', 'drain'));

    const omitted = await analyzeUnsignedTxBlastRadius({ txBytesBase64: bytesB64, network: 'mainnet', skipLivePriceFetch: true });
    expect(omitted.verdict).toBe('HIGH_RISK');

    const badSender = await analyzeUnsignedTxBlastRadius({ txBytesBase64: bytesB64, network: 'mainnet', expectedSender: '0xaa', skipLivePriceFetch: true });
    expect(badSender.verdict).toBe('HIGH_RISK');
    expect(badSender.error).toBe('sender_mismatch');

    const paddedShortSender = '0x' + '0'.repeat(62) + 'aa';
    vi.spyOn(sharedSuiTransport, 'simulateRawTransaction').mockResolvedValueOnce({
      success: true,
      gasComputationMist: '1000',
      gasStorageMist: '0',
      gasRebateMist: '0',
      netGasMist: '1000',
      balanceChanges: [{ owner: paddedShortSender, coinType: SUI, amount: (-100_000_000_000n).toString() }],
      latencyMs: 5,
    });
    const unpaddedSame = await analyzeUnsignedTxBlastRadius({
      txBytesBase64: toBase64(
        bcs.TransactionData.serialize({
          V1: {
            sender: paddedShortSender,
            expiration: { Epoch: 600 },
            gasData: { owner: paddedShortSender, payment: [{ objectId: '0x' + '44'.repeat(32), version: '1', digest: validDigest() }], price: '1000', budget: '10000000' },
            kind: { ProgrammableTransaction: { inputs: [], commands: [{ MoveCall: { package: PKG, module: 'r', function: 'f', typeArguments: [], arguments: [] } }] } },
          },
        }).toBytes(),
      ),
      network: 'mainnet',
      expectedSender: '0xaa',
      skipLivePriceFetch: true,
    });
    expect(unpaddedSame.verdict).toBe('HIGH_RISK');
  });

  it('rejects missing/zero DeFiLlama price timestamp (never bypasses staleness to SAFE)', async () => {
    vi.spyOn(sharedSuiTransport, 'simulateRawTransaction').mockResolvedValue({
      success: true,
      gasComputationMist: '1000',
      gasStorageMist: '0',
      gasRebateMist: '0',
      netGasMist: '1000',
      balanceChanges: [
        { owner: SENDER, coinType: SUI, amount: (-1_000_000_000n).toString() },
        { owner: SENDER, coinType: USDC, amount: '1500000' },
      ],
      latencyMs: 5,
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          coins: {
            [`sui:${SUI}`]: { price: 1.5, timestamp: 0 },
            [`sui:${USDC}`]: { price: 1.0 },
          },
        }),
        { status: 200 },
      ),
    );
    const rep = await analyzeUnsignedTxBlastRadius({
      txBytesBase64: toBase64(moveCallBytes('router', 'swap')),
      network: 'mainnet',
      expectedSender: SENDER,
    });
    expect(rep.verdict).toBe('CAUTION');
  });

  it('does not false-positive lowercase native 0x2::sui::sui as spoofed SUI', async () => {
    vi.spyOn(sharedSuiTransport, 'simulateRawTransaction').mockResolvedValue({
      success: true,
      gasComputationMist: '1000',
      gasStorageMist: '0',
      gasRebateMist: '0',
      netGasMist: '1000',
      balanceChanges: [
        { owner: SENDER, coinType: SUI_LOWER, amount: (-1_000_000_000n).toString() },
        { owner: SENDER, coinType: USDC, amount: '1500000' },
      ],
      latencyMs: 5,
    });
    const rep = await analyzeUnsignedTxBlastRadius({
      txBytesBase64: toBase64(moveCallBytes('router', 'swap')),
      network: 'mainnet',
      expectedSender: SENDER,
      usdPricesByCoinType: { [SUI]: 1.5, [USDC]: 1.0 },
    });
    expect(rep.verdict).toBe('SAFE');
  });

  it('detects Unicode variation selectors and tag chars as confusable spoofing', async () => {
    vi.spyOn(sharedSuiTransport, 'simulateRawTransaction').mockResolvedValue({
      success: true,
      gasComputationMist: '1000',
      gasStorageMist: '0',
      gasRebateMist: '0',
      netGasMist: '1000',
      balanceChanges: [
        { owner: SENDER, coinType: `0x999::tok::BAD\uFE0F`, amount: '100' },
      ],
      latencyMs: 5,
    });
    const rep = await analyzeUnsignedTxBlastRadius({
      txBytesBase64: toBase64(moveCallBytes('r', 'f')),
      network: 'mainnet',
      skipLivePriceFetch: true,
    });
    expect(rep.verdict).toBe('HIGH_RISK');
  });

  it('warns on fair swap bundled with raw-input TransferObjects (not SAFE)', async () => {
    vi.spyOn(sharedSuiTransport, 'simulateRawTransaction').mockResolvedValue({
      success: true,
      gasComputationMist: '1000',
      gasStorageMist: '0',
      gasRebateMist: '0',
      netGasMist: '1000',
      balanceChanges: [
        { owner: SENDER, coinType: SUI, amount: (-1_000_000_000n).toString() },
        { owner: SENDER, coinType: USDC, amount: '1500000' },
      ],
      latencyMs: 5,
    });
    const rep = await analyzeUnsignedTxBlastRadius({
      txBytesBase64: toBase64(makeMoveVecTaintedTransferBytes(OTHER)),
      network: 'mainnet',
      expectedSender: SENDER,
      usdPricesByCoinType: { [SUI]: 1.5, [USDC]: 1.0 },
    });
    expect(rep.verdict).toBe('CAUTION');
    expect(rep.headline).toMatch(/Bundled object transfer/i);
  });
});

describe('txFirewall, swapPtbCompiler, incineratorPtb, policyVaultClient & router fixes', () => {
  it('blocks bait-token bypass >10_000n, missing sender pooling & OwnerCap/GuardianCap/AgentCap transfers', () => {
    const baitDecision = evaluateTxFirewallPolicy({
      senderAddress: SENDER,
      dryRun: {
        ok: true,
        network: 'mainnet',
        txBytesB64: '',
        txBytesSha256: '',
        senderAddress: SENDER,
        gasComputationMist: '1000',
        gasStorageMist: '0',
        netGasMist: '1000',
        balanceChanges: [
          { owner: SENDER, coinType: USDC, amount: '-1000000000' },
          { owner: SENDER, coinType: '0x999::scam::BAIT', amount: '999999999' },
        ],
      },
    });
    expect(baitDecision.action).toBe('DENY');

    const badSenderDecision = evaluateTxFirewallPolicy({
      senderAddress: 'not-an-address',
      dryRun: {
        ok: true,
        network: 'mainnet',
        txBytesB64: '',
        txBytesSha256: '',
        senderAddress: '',
        gasComputationMist: '1000',
        gasStorageMist: '0',
        netGasMist: '1000',
        balanceChanges: [{ owner: OTHER, coinType: SUI, amount: '-1000' }],
      },
    });
    expect(badSenderDecision.action).toBe('DENY');
    expect(badSenderDecision.triggeredRules.some((r) => r.id === 'invalid-sender')).toBe(true);

    for (const cap of ['OwnerCap', 'GuardianCap', 'AgentCap']) {
      const capDecision = evaluateTxFirewallPolicy({
        senderAddress: SENDER,
        transferredObjectTypes: [`${PKG}::guard_vault::${cap}`],
        dryRun: {
          ok: true,
          network: 'mainnet',
          txBytesB64: '',
          txBytesSha256: '',
          senderAddress: SENDER,
          gasComputationMist: '1000',
          gasStorageMist: '0',
          netGasMist: '1000',
          balanceChanges: [],
        },
      });
      expect(capDecision.action).toBe('DENY');
      expect(capDecision.triggeredRules.some((r) => r.id === 'privileged-cap-transfer')).toBe(true);
    }
  });

  it('rejects waterSplitBps=50 and malformed balance delta amount in swapPtbCompiler', async () => {
    const sub100 = await compileAndSimulateSwapPtb({
      walletAddress: SENDER,
      from: SUPPORTED_SWAP_TOKENS[0]!,
      to: SUPPORTED_SWAP_TOKENS[1]!,
      amountIn: 1,
      slippageBps: 50,
      waterSplitBps: 50,
    });
    expect(sub100.ok).toBe(false);
    expect(sub100.error).toMatch(/100 and 500/);

    const tx = Transaction.from(moveCallBytes('router', 'swap'));
    const malformedErr = verifyAftermathTxCommandsAndMinOut({
      tx,
      senderAddress: SENDER,
      fromCoinType: SUI,
      toCoinType: USDC,
      toDecimals: 6,
      minOutRaw: 100n,
      sim: {
        success: true,
        balanceChanges: [{ owner: SENDER, coinType: USDC, amount: 'not-a-number' }],
      },
    });
    expect(malformedErr).toMatch(/malformed balance delta/i);
  });

  it('hardens buildDustSweepToSuiPtb with redirect: error and malformed balance rejection', async () => {
    const badAmt = await buildDustSweepToSuiPtb({
      walletAddress: SENDER,
      coinType: DEEP,
      totalBalanceRaw: '0',
    });
    expect(badAmt.ok).toBe(false);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      expect(init?.redirect).toBe('error');
      return new Response(JSON.stringify({ coinOut: { amount: '0' } }), { status: 200 });
    });
    const noRoute = await buildDustSweepToSuiPtb({
      walletAddress: SENDER,
      coinType: DEEP,
      totalBalanceRaw: '1000',
    });
    expect(noRoute.ok).toBe(false);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('returns live: false in fetchDemoPolicyVaultLive when contents.json is absent', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ data: { object: { address: '0x123' } } }), { status: 200 }),
    );
    const state = await fetchDemoPolicyVaultLive();
    expect(state.live).toBe(false);
    expect(state.error).toMatch(/contents\.json missing/i);
  });

  it('marks empty multiDexRouter result as UNAVAILABLE (never LOCAL_SANDBOX) and uses redirect: error', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      expect(init?.redirect).toBe('error');
      return new Response('err', { status: 500 });
    });
    const res = await fetchMultiDexRoutesLive({
      from: SUPPORTED_SWAP_TOKENS[0]!,
      to: SUPPORTED_SWAP_TOKENS[1]!,
      amountIn: 1,
      timeoutMs: 2000,
      aggregatorsOnly: true,
    });
    expect(res.live).toBe(false);
    expect(res.dataOrigin).toBe('UNAVAILABLE');
  });

  it('handles malformed % encoding in router.ts without throwing', () => {
    const parsed = parseRouteFromLocation('/card/%E0%A4%A', '');
    expect(parsed.district).toBe('shield');
    expect(parsed.cardTarget).toBeUndefined();
  });

  it('does not claim v1 immutable when packageVersion is 0/missing in deepCoinSecurity', () => {
    const evaluated = evaluateDeepSecurityChecks({
      coinType: null,
      metadata: null,
      packageVersion: 0,
      moduleNames: ['mod'],
      structNames: [],
      dangerousFunctions: [],
      packageEntryTraps: [],
      otwValid: null,
      capOwnership: [],
      honeypot: {
        tested: false,
        sellable: false,
        verdict: 'UNQUOTED',
        suiIn: 0,
        tokensBought: 0,
        suiBack: 0,
        retentionPct: 0,
        buyVenue: '—',
        sellVenue: '—',
        crossDeltaPct: 0,
        note: 'n/a',
      },
    });
    const verCheck = evaluated.checks.find((c) => c.id === 'pkg-version');
    expect(verCheck?.status).toBe('warn');
    expect(verCheck?.evidence).toMatch(/unavailable/i);
  });

  it('catches GuardianCap, AgentCap, authorize_upgrade & commit_upgrade in decodePtb', () => {
    for (const [mod, fn, tArgs] of [
      ['guard', 'move_g', [`${PKG}::guard_vault::GuardianCap`]],
      ['guard', 'move_a', [`${PKG}::guard_vault::AgentCap`]],
      ['package', 'authorize_upgrade', []],
      ['package', 'commit_upgrade', []],
    ] as const) {
      const rep = decodePtb(moveCallBytes(mod, fn, [...tArgs]));
      expect(rep.sensitiveCapHits.length).toBeGreaterThan(0);
    }
  });

  it('blocks SplitCoins(input:0) -> TransferObjects(nestedResult, FEE) fee-skim in swapMinOut while allowing remainder to sender', () => {
    const buildSplitInputTransfer = (dest: string) =>
      bcs.TransactionData.serialize({
        V1: {
          sender: SENDER,
          expiration: { Epoch: 600 },
          gasData: {
            owner: SENDER,
            payment: [{ objectId: '0x' + '44'.repeat(32), version: '1', digest: validDigest() }],
            price: '1000',
            budget: '10000000',
          },
          kind: {
            ProgrammableTransaction: {
              inputs: [
                { Object: { ImmOrOwnedObject: { objectId: '0x' + '55'.repeat(32), version: '3', digest: validDigest() } } },
                { Pure: { bytes: bcs.u64().serialize('500').toBase64() } },
                { Pure: { bytes: bcs.Address.serialize(dest).toBase64() } },
              ],
              commands: [
                { SplitCoins: { coin: { Input: 0 }, amounts: [{ Input: 1 }] } },
                { TransferObjects: { objects: [{ NestedResult: [0, 0] }], address: { Input: 2 } } },
              ],
            },
          },
        },
      }).toBytes();

    const toFee = verifyIntent(decodePtb(buildSplitInputTransfer(OTHER)), {
      kind: 'swapMinOut',
      network: 'mainnet',
      sender: SENDER,
      fromCoinType: DEEP,
      toCoinType: USDC,
      minOutRaw: 100n,
      allowedFeeRecipients: [OTHER],
      simulationSuccess: true,
      balanceChanges: [
        { owner: SENDER, coinType: DEEP, amount: '-1000' },
        { owner: SENDER, coinType: USDC, amount: '200' },
      ],
    });
    expect(toFee.ok).toBe(false);
    expect(toFee.issues.some((i) => i.code === 'UNEXPECTED_OBJECT_TRANSFER')).toBe(true);

    const toSelf = verifyIntent(decodePtb(buildSplitInputTransfer(SENDER)), {
      kind: 'swapMinOut',
      network: 'mainnet',
      sender: SENDER,
      fromCoinType: DEEP,
      toCoinType: USDC,
      minOutRaw: 100n,
      simulationSuccess: true,
      balanceChanges: [
        { owner: SENDER, coinType: DEEP, amount: '-1000' },
        { owner: SENDER, coinType: USDC, amount: '200' },
      ],
    });
    expect(toSelf.ok).toBe(true);
  });

  it('rejects raw-wire MoveCall typeArg mismatch in ptbFirewall', () => {
    const now = 1_700_000_000_000;
    const policy = compileIntentPolicy({
      userAddress: SENDER,
      network: 'mainnet',
      intentSummary: 'typearg-xcheck',
      allowedCoinTypes: [SUI, USDC],
      maxAmountMist: 1_000_000n,
      allowedPackages: [PKG],
      allowedMoveFunctions: [`${PKG}::vault::deposit`],
      allowedRecipients: [OTHER],
      maxSlippageBps: 50,
      maxGasBudgetMist: 20_000_000n,
      nonce: 'nonce-ta-1',
      nowMs: now,
    });
    const proposal = {
      proposalId: 'p-ta-1',
      proposedBy: 'router' as const,
      sender: SENDER,
      network: 'mainnet' as const,
      gasBudgetMist: '10000000',
      nonce: 'nonce-ta-1',
      quoteTimestampMs: now,
      marketDataSource: 'LIVE_MAINNET' as const,
      commands: [{ kind: 'MoveCall' as const, packageId: PKG, module: 'vault', function: 'deposit', typeArgs: [SUI] }],
      inputObjectIds: [],
      declaredSummary: 'deposit SUI',
    };
    const sim = {
      available: true,
      success: true,
      netOutflowMistByCoin: { [SUI]: '100' },
      recipientsTouched: [OTHER],
      mutatedObjectIds: [],
      deletedObjectIds: [],
      gasUsedMist: '1000',
    };
    const decision = evaluateRawPtbWithFirewall({
      rawTxBytes: moveCallBytes('vault', 'deposit', [USDC]),
      policy,
      proposal,
      simulation: sim,
      usedNonces: new Set(),
      nowMs: now,
    });
    expect(decision.allowed).toBe(false);
    expect(decision.violations.some((v) => v.title.includes('Type Argument Mismatch'))).toBe(true);
  });

  it('fails closed in presignFirewall on malformed balance amount and future-skewed DeFiLlama timestamp', async () => {
    vi.spyOn(sharedSuiTransport, 'simulateRawTransaction').mockResolvedValueOnce({
      success: true,
      gasComputationMist: '1000',
      gasStorageMist: '0',
      gasRebateMist: '0',
      netGasMist: '1000',
      balanceChanges: [{ owner: SENDER, coinType: SUI, amount: 'not-an-int' }],
      latencyMs: 5,
    });
    const malformed = await analyzeUnsignedTxBlastRadius({
      txBytesBase64: toBase64(moveCallBytes('router', 'swap')),
      network: 'mainnet',
      expectedSender: SENDER,
      skipLivePriceFetch: true,
    });
    expect(malformed.verdict).toBe('HIGH_RISK');
    expect(malformed.error).toBe('malformed_balance_delta');

    vi.spyOn(sharedSuiTransport, 'simulateRawTransaction').mockResolvedValueOnce({
      success: true,
      gasComputationMist: '1000',
      gasStorageMist: '0',
      gasRebateMist: '0',
      netGasMist: '1000',
      balanceChanges: [
        { owner: SENDER, coinType: SUI, amount: (-1_000_000_000n).toString() },
        { owner: SENDER, coinType: USDC, amount: '1500000' },
      ],
      latencyMs: 5,
    });
    const futureSec = Math.floor(Date.now() / 1000) + 300;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).includes('coins.llama.fi')) {
        return new Response(
          JSON.stringify({
            coins: {
              [`sui:${SUI}`]: { price: 1.5, timestamp: futureSec },
              [`sui:${USDC}`]: { price: 1.0, timestamp: futureSec },
            },
          }),
          { status: 200 },
        );
      }
      return new Response('unavailable', { status: 503 });
    });
    const skewed = await analyzeUnsignedTxBlastRadius({
      txBytesBase64: toBase64(moveCallBytes('router', 'swap')),
      network: 'mainnet',
      expectedSender: SENDER,
    });
    fetchSpy.mockRestore();
    expect(skewed.verdict).toBe('CAUTION');
  });

  it('catches 10,000 USDC -> 10,001 MIST dust-major bait drain AND hidden second recipient in txFirewall', () => {
    const pricedBait = evaluateTxFirewallPolicy({
      senderAddress: SENDER,
      usdPricesByCoinType: { [USDC]: 1.0, [SUI]: 1.5 },
      dryRun: {
        ok: true,
        network: 'mainnet',
        txBytesB64: '',
        txBytesSha256: '',
        senderAddress: SENDER,
        gasComputationMist: '1000',
        gasStorageMist: '0',
        netGasMist: '1000',
        balanceChanges: [
          { owner: SENDER, coinType: USDC, amount: '-10000000000' }, // -$10,000
          { owner: SENDER, coinType: SUI, amount: '10001' }, // +$0.000015
        ],
      },
    });
    expect(pricedBait.action).toBe('DENY');
    expect(pricedBait.triggeredRules.some((r) => r.id === 'bait-return-value-loss')).toBe(true);

    const unpricedBait = evaluateTxFirewallPolicy({
      senderAddress: SENDER,
      dryRun: {
        ok: true,
        network: 'mainnet',
        txBytesB64: '',
        txBytesSha256: '',
        senderAddress: SENDER,
        gasComputationMist: '1000',
        gasStorageMist: '0',
        netGasMist: '1000',
        balanceChanges: [
          { owner: SENDER, coinType: USDC, amount: '-10000000000' },
          { owner: SENDER, coinType: SUI, amount: '10001' },
        ],
      },
    });
    expect(unpricedBait.action).toBe('WARN');
    expect(unpricedBait.triggeredRules.some((r) => r.id === 'unverified-swap-value-ratio')).toBe(true);

    const hiddenSecondRecipient = evaluateTxFirewallPolicy({
      senderAddress: SENDER,
      expectedRecipient: OTHER,
      actualRecipient: OTHER,
      dryRun: {
        ok: true,
        network: 'mainnet',
        txBytesB64: '',
        txBytesSha256: '',
        senderAddress: SENDER,
        gasComputationMist: '1000',
        gasStorageMist: '0',
        netGasMist: '1000',
        balanceChanges: [
          { owner: SENDER, coinType: SUI, amount: '-1000000000' },
          { owner: OTHER, coinType: SUI, amount: '100000' },
          { owner: PKG, coinType: SUI, amount: '999900000' },
        ],
      },
    });
    expect(hiddenSecondRecipient.action).toBe('DENY');
    expect(hiddenSecondRecipient.triggeredRules.some((r) => r.id === 'recipient-mismatch')).toBe(true);
  });

  it('rejects negative slippageBps in swapPtbCompiler and malformed coinType / NaN slippage in buildDustSweepToSuiPtb', async () => {
    const negSlip = await compileAndSimulateSwapPtb({
      walletAddress: SENDER,
      from: SUPPORTED_SWAP_TOKENS[0]!,
      to: SUPPORTED_SWAP_TOKENS[1]!,
      amountIn: 1,
      slippageBps: -50,
    });
    expect(negSlip.ok).toBe(false);
    expect(negSlip.error).toMatch(/slippage/i);

    const badCoin = await buildDustSweepToSuiPtb({
      walletAddress: SENDER,
      coinType: 'not-a-coin',
      totalBalanceRaw: '1000',
      slippageDecimal: Number.NaN,
    });
    expect(badCoin.ok).toBe(false);
    expect(badCoin.error).toMatch(/coin type/i);
  });

  it('returns live: false for unpublished Mainnet policy vault discovery and skips missing contents.json nodes', async () => {
    const mainnetRes = await discoverUserPolicyVaultsLive(SENDER, 'mainnet');
    expect(mainnetRes.live).toBe(false);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: {
            address: {
              policies: { nodes: [{ address: '0x1', contents: null }] },
              treasuries: { nodes: [{ address: '0x2', contents: null }] },
            },
          },
        }),
        { status: 200 },
      ),
    );
    const testnetRes = await discoverUserPolicyVaultsLive(SENDER, 'testnet');
    expect(testnetRes.live).toBe(true);
    expect(testnetRes.vaults).toHaveLength(0);
    expect(testnetRes.treasuryVaults).toHaveLength(0);
  });

  it('decodes ISO QR Version 6-L matrix (41x41) cleanly for canonical Sui coinType URLs', () => {
    const url = 'https://loficitadel.tgbakash64.workers.dev/card/0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::lofi::LOFI';
    const mat = generateQrMatrix(url);
    expect(mat).not.toBeNull();
    expect(mat!.length).toBe(41);
    expect(mat![0]!.length).toBe(41);
    expect(generateQrMatrix('https://loficitadel.tgbakash64.workers.dev/card/' + 'x'.repeat(90))).toBeNull();
  });
});
