import { describe, expect, it } from 'vitest';
import {
  EDGE_ERROR_CODES,
  LOFI_COIN_TYPE,
  SUI_COIN_TYPE,
  SUI_COIN_TYPE_CANONICAL,
  USDC_MAINNET_TYPE,
  isCanonicalSuiCoinType,
  toShortSuiCoinType,
} from '@lofi-citadel/shared-types';
import {
  buildOfficialDexSwapUrl,
  compileIntentPolicy,
  evaluateTribunalFirewall,
  parseAftermathSorResponse,
  parseCetusV3Response,
  type SimulationEffectSnapshot,
  type TribunalPtbSpec,
} from '@lofi-citadel/sui-engine';
import { evaluateTxFirewallPolicy, DEFAULT_FIREWALL_POLICY } from '../../apps/web/src/lib/txFirewall';
import { verifySquadMissionPqc } from '../../apps/web/src/lib/squadPlanner';
import edgeWorker from '../../apps/web/worker/index';

describe('Master Single-Pass Fix Regression Suite (2026)', () => {
  it('shares canonical EdgeErrorCode union and SUI coin-type helpers across workspaces', () => {
    expect(EDGE_ERROR_CODES).toContain('intel_source_unavailable');
    expect(EDGE_ERROR_CODES).not.toContain('inodra_key_not_configured');
    expect(isCanonicalSuiCoinType(SUI_COIN_TYPE)).toBe(true);
    expect(isCanonicalSuiCoinType(SUI_COIN_TYPE_CANONICAL)).toBe(true);
    expect(isCanonicalSuiCoinType('0xdead::sui::SUI')).toBe(false);
    expect(toShortSuiCoinType(SUI_COIN_TYPE_CANONICAL)).toBe('0x2::sui::SUI');
  });

  it('builds venue-correct DEX deep-links without dead 7k.ag or encoded Turbos hashes', () => {
    const cetus = buildOfficialDexSwapUrl('cetus', SUI_COIN_TYPE_CANONICAL, LOFI_COIN_TYPE);
    expect(cetus.url).toBe(`https://app.cetus.zone/swap/0x2::sui::SUI/${LOFI_COIN_TYPE}`);

    const aft = buildOfficialDexSwapUrl('aftermath', SUI_COIN_TYPE_CANONICAL, LOFI_COIN_TYPE);
    expect(aft.url).toBe('https://aftermath.finance/trade?from=SUI&to=LOFI');

    const turbos = buildOfficialDexSwapUrl('turbos', SUI_COIN_TYPE_CANONICAL, LOFI_COIN_TYPE);
    expect(turbos.url).toContain('input=0x2::sui::SUI');
    expect(turbos.url).not.toContain('%3A%3A');

    const bluefin = buildOfficialDexSwapUrl('bluefin', SUI_COIN_TYPE_CANONICAL, LOFI_COIN_TYPE);
    expect(bluefin.url).toBe('https://trade.bluefin.io/swap/SUI-LOFI');

    const flowx = buildOfficialDexSwapUrl('flowx', SUI_COIN_TYPE_CANONICAL, LOFI_COIN_TYPE);
    expect(flowx.url).toBe('https://flowx.finance/swap/SUI-LOFI');

    const mmt = buildOfficialDexSwapUrl('momentum', SUI_COIN_TYPE, LOFI_COIN_TYPE);
    expect(mmt.url).toBe('https://app.mmt.finance/trade');

    const db = buildOfficialDexSwapUrl('deepbook', SUI_COIN_TYPE, USDC_MAINNET_TYPE);
    expect(db.url).toBe('https://deepbook.tech');
  });

  it('tags meta-aggregators separately from single-venue direct pools', () => {
    const meta = parseCetusV3Response({
      venueId: 'cetus_meta',
      venueLabel: 'Meta-Split (Cetus v3)',
      payload: {
        code: 200,
        data: { amount_out: '1165370383094', paths: [{ provider: 'CETUS', amount_in: '10000000000', amount_out: '1165370383094', fee_rate: 0.0025 }] },
      },
      amountInRaw: 10_000_000_000n,
      fromDecimals: 9,
      toDecimals: 9,
      latencyMs: 120,
    });
    const pool = parseCetusV3Response({
      venueId: 'turbos',
      venueLabel: 'Turbos',
      payload: {
        code: 200,
        data: { amount_out: '1153173810538', paths: [{ provider: 'TURBOS', amount_in: '10000000000', amount_out: '1153173810538', fee_rate: 0.003 }] },
      },
      amountInRaw: 10_000_000_000n,
      fromDecimals: 9,
      toDecimals: 9,
      latencyMs: 140,
    });
    const aft = parseAftermathSorResponse({
      payload: {
        coinOut: { amount: '1165370383094n' },
        routes: [{ coinIn: { amount: '10000000000n' }, coinOut: { amount: '1165370383094n' }, paths: [{ protocolName: 'CETUS', coinIn: { amount: '10000000000n' }, coinOut: { amount: '1165370383094n' } }] }],
      },
      amountInRaw: 10_000_000_000n,
      fromDecimals: 9,
      toDecimals: 9,
      latencyMs: 180,
    });
    expect(meta.venueTier).toBe('aggregator');
    expect(aft.venueTier).toBe('aggregator');
    expect(pool.venueTier).toBe('direct_pool');
  });

  it('blocks 1-MIST incoming bait bypass and multi-recipient mismatch in txFirewall', () => {
    const sender = `0x${'1'.repeat(64)}`;
    const expectedRecip = `0x${'a'.repeat(64)}`;
    const evilRecip = `0x${'a'.repeat(6)}beef${'0'.repeat(54)}`;
    const res = evaluateTxFirewallPolicy({
      senderAddress: sender,
      expectedRecipient: expectedRecip,
      policy: { ...DEFAULT_FIREWALL_POLICY, maxSuiOutflow: Number.MAX_SAFE_INTEGER },
      dryRun: {
        ok: true,
        gasComputationMist: '1000',
        gasStorageMist: '0',
        gasRebateMist: '0',
        netGasMist: '1000',
        balanceChanges: [
          { owner: sender, coinType: USDC_MAINNET_TYPE, amount: '-5000000' },
          { owner: sender, coinType: SUI_COIN_TYPE, amount: '1' },
          { owner: expectedRecip, coinType: USDC_MAINNET_TYPE, amount: '1000000' },
          { owner: evilRecip, coinType: USDC_MAINNET_TYPE, amount: '4000000' },
        ],
      },
    });
    expect(res.triggeredRules.some((r) => r.id === 'non-sui-one-way-outflow')).toBe(true);
    expect(res.triggeredRules.some((r) => r.id === 'recipient-mismatch')).toBe(true);
  });

  it('blocks negative slippage, unapproved TransferObjects item, and unapproved MergeCoins type in ptbFirewall', () => {
    const now = Date.now();
    const user = `0x${'1'.repeat(64)}`;
    const pkg = `0x${'2'.repeat(64)}`;
    const recip = `0x${'3'.repeat(64)}`;
    const approvedObj = `0x${'4'.repeat(64)}`;
    const evilObj = `0x${'9'.repeat(64)}`;
    const policy = compileIntentPolicy({
      userAddress: user,
      network: 'testnet',
      intentSummary: 'Bounded test',
      allowedCoinTypes: [SUI_COIN_TYPE],
      maxAmountMist: 1_000_000_000n,
      allowedPackages: [pkg],
      allowedMoveFunctions: [`${pkg}::m::f`],
      allowedRecipients: [recip],
      allowedInputObjectIds: [approvedObj],
      maxSlippageBps: 150,
      maxGasBudgetMist: 50_000_000n,
      maxQuoteAgeMs: 30_000,
      ttlMs: 60_000,
      nowMs: now,
      nonce: 'nonce_123456',
    });
    const proposal: TribunalPtbSpec = {
      proposalId: 'p1',
      proposedBy: 'router',
      sender: user,
      network: 'testnet',
      gasBudgetMist: '1000000',
      nonce: policy.nonce,
      quoteTimestampMs: now,
      marketDataSource: 'LIVE_TESTNET',
      inputObjectIds: [approvedObj],
      declaredSummary: 'bad proposal',
      commands: [
        { kind: 'MoveCall', packageId: pkg, module: 'm', function: 'f', slippageBps: -5 },
        { kind: 'TransferObjects', recipient: recip, objectIds: [evilObj] } as never,
        { kind: 'MergeCoins', destObjectId: approvedObj, coinType: USDC_MAINNET_TYPE, sourceObjectIds: [] } as never,
      ],
    };
    const sim: SimulationEffectSnapshot = {
      available: true,
      success: true,
      netOutflowMistByCoin: { [SUI_COIN_TYPE]: '100' },
      recipientsTouched: [recip],
      mutatedObjectIds: [approvedObj],
      deletedObjectIds: [],
      gasUsedMist: '1000',
    };
    const d = evaluateTribunalFirewall({ policy, proposal, simulation: sim, usedNonces: new Set(), nowMs: now });
    expect(d.allowed).toBe(false);
    expect(d.violations.some((v) => v.code === 'SLIPPAGE_EXCEEDS_CAP')).toBe(true);
    expect(d.violations.some((v) => v.code === 'OBJECT_INJECTION_DETECTED')).toBe(true);
    expect(d.violations.some((v) => v.code === 'COIN_NOT_ALLOWED')).toBe(true);
  });

  it('refuses unpinned squad missions lacking agentPubKeyB64', async () => {
    const res = await verifySquadMissionPqc({
      posts: [],
      agentPubKeyB64: undefined,
    } as never);
    expect(res.allValid).toBe(false);
  });

  it('edge worker rejects pre-genesis timestamps and returns shared intel_source_unavailable code', async () => {
    const mockEnv = {
      ASSETS: { fetch: async () => new Response('ok', { status: 200, headers: { 'Content-Type': 'text/html' } }) },
    };
    const preGenesis = await edgeWorker.fetch(
      new Request(`http://127.0.0.1:8787/api/edge/intel/wallet/balances-at?address=0x${'1'.repeat(64)}&at=2020-01-01T00:00:00Z`),
      mockEnv,
    );
    expect(preGenesis.status).toBe(400);

    const noKey = await edgeWorker.fetch(
      new Request(`http://127.0.0.1:8787/api/edge/intel/wallet/balances-at?address=0x${'1'.repeat(64)}&at=2025-01-01T00:00:00Z`),
      mockEnv,
    );
    expect(noKey.status).toBe(503);
    const body = (await noKey.json()) as { error: string };
    expect(body.error).toBe('intel_source_unavailable');

    const htmlRes = await edgeWorker.fetch(new Request('http://127.0.0.1:8787/'), mockEnv);
    // Wave 2 (P1-5): EDGE_CSP must allow `https://*.walrus.space` so @mysten/walrus storage-node uploads work.
    expect(htmlRes.headers.get('content-security-policy')).toContain('https://*.walrus.space');
  });
});
