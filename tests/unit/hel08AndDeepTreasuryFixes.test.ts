import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LOFI_FOUNDATION_TREASURY,
  SUI_COIN_TYPE,
  USDC_MAINNET_TYPE,
} from '../../packages/shared-types/src/constants/lofi.js';
import { sharedSuiTransport } from '../../packages/sui-engine/src/transport/suiTransportPool.js';
import { inspectTxDigestLive } from '../../packages/sui-engine/src/live/txForensics.js';
import { fetchLiveFoundationLedger } from '../../apps/web/src/lib/waterDonationLive.js';
import {
  decodeSuiSignatureScheme,
  lookupPublishedTokenomics,
  PUBLISHED_TOKENOMICS_REGISTRY,
} from '../../packages/sui-engine/src/live/tokenomicsRegistry.js';
import { classifyForensicsServer } from '../../packages/edge-intel/src/forensicsScoringServer.js';
import { verifyCapsIndependently } from '../../apps/web/src/lib/independentVerifier.js';
import {
  buildIncineratorPtb,
  dryRunIncineratorBatches,
  type IncineratorDryRunReceipt,
  type IncineratorSelectionPlan,
  type ZeroBalanceCoinItem,
} from '../../apps/web/src/lib/incineratorPtb.js';

const BLUB_CT = '0xfa7ac3951fdca92c5200d468d31a365eb03b2be9936fde615e69f0c1274ad3a0::BLUB::BLUB';
const MYSTERY_CT = '0x9999999999999999999999999999999999999999999999999999999999999999::mystery::MYSTERY';
const DEEP_CT = '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::DEEP';
const SENDER = '0x1111111111111111111111111111111111111111111111111111111111111111';
const addr = (n: number) => `0x${n.toString(16).padStart(64, '0')}`;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('HEL-08.1 — Wellspring multi-asset address.balances parsing', () => {
  it('parses real multi-asset balances with live decimals, excludes zero/failed txs, and leaves unknown coins unpriced with null decimals', async () => {
    const origFetch = globalThis.fetch;
    vi.spyOn(sharedSuiTransport, 'graphql').mockImplementation(async (_net, query) => {
      if (query.includes('FoundationLedger')) {
        return {
          endpoint: 'mock-gql',
          latencyMs: 1,
          data: {
            address: {
              balances: {
                nodes: [
                  { coinType: { repr: SUI_COIN_TYPE }, totalBalance: '2500000000' }, // 2.5 SUI * $3 = $7.50
                  { coinType: { repr: USDC_MAINNET_TYPE }, totalBalance: '15000000' }, // 15 USDC * $1 = $15.00
                  { coinType: { repr: BLUB_CT }, totalBalance: '50000' }, // 500 BLUB (dec=2) * $0.001 = $0.50
                  { coinType: { repr: MYSTERY_CT }, totalBalance: '12345' }, // unknown decimals -> MUST be null!
                  { coinType: { repr: '0x2::zero::ZERO' }, totalBalance: '0' }, // excluded
                ],
              },
            },
            transactions: {
              nodes: [
                {
                  digest: 'TxSuccessDonation1',
                  sender: { address: SENDER },
                  effects: {
                    status: 'SUCCESS',
                    timestamp: '2026-12-31T08:00:00Z',
                    balanceChanges: {
                      nodes: [
                        { owner: { address: LOFI_FOUNDATION_TREASURY }, coinType: { repr: SUI_COIN_TYPE }, amount: '2000000000' },
                      ],
                    },
                  },
                },
                {
                  digest: 'TxFailedMustSkip2',
                  sender: { address: SENDER },
                  effects: {
                    status: 'FAILURE',
                    timestamp: '2026-12-31T08:01:00Z',
                    balanceChanges: {
                      nodes: [
                        { owner: { address: LOFI_FOUNDATION_TREASURY }, coinType: { repr: SUI_COIN_TYPE }, amount: '5000000000' },
                      ],
                    },
                  },
                },
                {
                  digest: 'TxSelfTransferSkip3',
                  sender: { address: LOFI_FOUNDATION_TREASURY },
                  effects: {
                    status: 'SUCCESS',
                    timestamp: '2026-12-31T08:02:00Z',
                    balanceChanges: {
                      nodes: [
                        { owner: { address: LOFI_FOUNDATION_TREASURY }, coinType: { repr: USDC_MAINNET_TYPE }, amount: '1000000' },
                      ],
                    },
                  },
                },
              ],
            },
          },
        };
      }
      // getManyCoinMetadataLive GraphQL batch query
      if (query.includes('coinMetadata')) {
        const out: Record<string, unknown> = {};
        if (query.includes(BLUB_CT)) out.m2 = { decimals: 2, symbol: 'BLUB', name: 'BLUB', description: '' };
        // Match aliases dynamically by checking the query string
        const matches = [...query.matchAll(/(m\d+):\s*coinMetadata\(coinType:\s*"([^"]+)"\)/g)];
        for (const [, alias, ct] of matches) {
          if (ct === BLUB_CT) out[alias!] = { decimals: 2, symbol: 'BLUB', name: 'BLUB', description: '' };
          else if (ct === USDC_MAINNET_TYPE) out[alias!] = { decimals: 6, symbol: 'USDC', name: 'USD Coin', description: '' };
          else if (ct === SUI_COIN_TYPE) out[alias!] = { decimals: 9, symbol: 'SUI', name: 'Sui', description: '' };
          else out[alias!] = null;
        }
        return { endpoint: 'mock-gql', latencyMs: 1, data: out };
      }
      return { endpoint: 'mock-gql', latencyMs: 1, data: {} };
    });

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('api.dexscreener.com')) {
        return new Response(
          JSON.stringify({
            pairs: [
              {
                chainId: 'sui',
                dexId: 'cetus',
                pairAddress: addr(999),
                baseToken: { address: BLUB_CT, symbol: 'BLUB', name: 'BLUB' },
                quoteToken: { address: USDC_MAINNET_TYPE, symbol: 'USDC' },
                priceUsd: '0.001',
                liquidity: { usd: 250_000 },
                volume: { h24: 100_000 },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    try {
      const snap = await fetchLiveFoundationLedger('mainnet', 10, { suiUsd: 3.0, lofiUsd: 0.05 });
      expect(snap.suiBalance).toBe('2.5000');
      expect(snap.usdcBalance).toBe('15.00');
      expect(snap.allBalances).toHaveLength(4); // zero-balance excluded

      // Sorted descending by USD value, unpriced last
      expect(snap.allBalances.map((b) => b.symbol)).toEqual(['USDC', 'SUI', 'BLUB', 'MYSTERY']);
      expect(snap.allBalances[2]).toMatchObject({
        coinType: BLUB_CT,
        symbol: 'BLUB',
        decimals: 2,
        balanceRaw: '50000',
        balanceFormatted: 500,
        usdValue: 0.5,
        valuationBasis: 'current_spot_reference',
      });
      // Unknown coin MUST never fabricate decimals=9 or $0 value
      expect(snap.allBalances[3]).toMatchObject({
        coinType: MYSTERY_CT,
        decimals: null,
        balanceRaw: '12345',
        balanceFormatted: null,
        usdPrice: null,
        usdValue: null,
        valuationBasis: 'unpriced',
      });

      // Only genuinely SUCCEEDED external donations appear (failed & self-transfer skipped!)
      expect(snap.recentDonations).toHaveLength(1);
      expect(snap.recentDonations[0]?.digest).toBe('TxSuccessDonation1');
      expect(snap.totalObservedSui).toBe(2);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe('HEL-08.2 — Transaction forensics dynamic metadata & executed-only certificates', () => {
  it('resolves unseeded BLUB (dec=2) dynamically, refuses hardcoded decimals=9 for unknown coins, and flags FAILURE txs', async () => {
    vi.spyOn(sharedSuiTransport, 'graphql').mockImplementation(async (_net, query) => {
      if (query.includes('TxInspect')) {
        return {
          endpoint: 'mock-gql',
          latencyMs: 1,
          data: {
            transaction: {
              digest: 'TxForensicsTestDigest1234567890123456789',
              sender: { address: SENDER },
              effects: {
                status: 'FAILURE',
                timestamp: '2026-12-31T08:15:00Z',
                checkpoint: { sequenceNumber: 123456 },
                gasEffects: {
                  gasSummary: { computationCost: '1500000', storageCost: '500000', storageRebate: '200000' },
                },
                balanceChanges: {
                  nodes: [
                    { owner: { address: SENDER }, coinType: { repr: BLUB_CT }, amount: '50000' },
                    { owner: { address: SENDER }, coinType: { repr: MYSTERY_CT }, amount: '12345' },
                    { owner: { address: SENDER }, coinType: { repr: DEEP_CT }, amount: '-1000000' },
                  ],
                },
              },
              kind: {
                __typename: 'ProgrammableTransaction',
                commands: { nodes: [] },
              },
            },
          },
        };
      }
      const out: Record<string, unknown> = {};
      const matches = [...query.matchAll(/(m\d+):\s*coinMetadata\(coinType:\s*"([^"]+)"\)/g)];
      for (const [, alias, ct] of matches) {
        if (ct === BLUB_CT) out[alias!] = { decimals: 2, symbol: 'BLUB', name: 'BLUB', description: '' };
        else if (ct === DEEP_CT) out[alias!] = { decimals: 6, symbol: 'DEEP', name: 'DeepBook Token', description: '' };
        else out[alias!] = null;
      }
      return { endpoint: 'mock-gql', latencyMs: 1, data: out };
    });

    const report = await inspectTxDigestLive('TxForensicsTestDigest1234567890123456789', 'mainnet');
    expect(report.status).toBe('FAILURE');
    expect(report.riskFlags.some((f) => f.title === 'Transaction Reverted')).toBe(true);

    const blub = report.balanceDeltas.find((d) => d.coinType === BLUB_CT);
    const deep = report.balanceDeltas.find((d) => d.coinType === DEEP_CT);
    const mystery = report.balanceDeltas.find((d) => d.coinType === MYSTERY_CT);
    expect(blub).toMatchObject({ decimals: 2, formatted: 500, direction: 'IN' });
    expect(deep).toMatchObject({ decimals: 6, formatted: -1, direction: 'OUT' });
    expect(mystery).toMatchObject({
      decimals: null,
      formatted: null,
      formattedLabel: '12345 raw units (decimals unverified) MYSTERY',
    });
    expect(report.plainEnglish.some((l) => l.includes('decimals unverified'))).toBe(true);
  });

  it('Wellspring Estimate Cert preview never invokes recordDonation() or pinArtifact()', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'apps/web/src/modules/wellspring/WellspringModule.tsx'),
      'utf8',
    );
    const codeOnly = src
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    expect(codeOnly).not.toMatch(/\brecordDonation\s*\(/);
    expect(codeOnly).not.toMatch(/\bpinArtifact\s*\(/);
    expect(src).toContain('ESTIMATE ONLY — NOT AN ON-CHAIN RECEIPT');
  });
});

describe('HEL-08.3 — Empty Kiosk 99.99% rebate & per-chunk batch isolation', () => {
  it('computes exact BigInt 9999n/10000n floor rebate and deduplicates duplicate Kiosk IDs', () => {
    const k1 = addr(501);
    const c1 = addr(601);
    const k2 = addr(502);
    const c2 = addr(602);
    const built = buildIncineratorPtb({
      zeroCoins: [],
      mergeGroups: [],
      quarantineObjectIds: [],
      emptyKiosks: [
        { kioskId: k1, kioskCapId: c1, storageRebateMist: '10000000' }, // -> 9,999,000
        { kioskId: k2, kioskCapId: c2, storageRebateMist: '10000001' }, // floor(10000001 * 9999 / 10000) -> 9,999,000
        { kioskId: k1, kioskCapId: c1, storageRebateMist: '10000000' }, // duplicate -> skipped
      ],
      waterLegacyPct: 0,
      ownerAddress: SENDER,
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.expectedGrossRebateMist).toBe(19_998_000n);
    expect(built.deletedEstimate).toBe(4);
    expect(built.commandCount).toBe(4);
  });

  it('isolates a single restricted object inside chunk 2 without invalidating chunk 1', async () => {
    const coins: ZeroBalanceCoinItem[] = Array.from({ length: 400 }, (_, i) => ({
      objectId: addr(1000 + i),
      coinType: '0xabc::dust::DUST',
      symbol: i === 395 ? 'FROZEN_BAD' : 'DUST',
      version: '1',
      digest: `dig_${i}`,
    }));
    const badId = addr(1395);
    const plan: IncineratorSelectionPlan = {
      zeroCoins: coins,
      mergeGroups: [],
      quarantineObjectIds: [],
      waterLegacyPct: 0,
      ownerAddress: SENDER,
    };

    const sim = async (p: IncineratorSelectionPlan): Promise<IncineratorDryRunReceipt> => {
      const hasBad = p.zeroCoins.some((c) => c.objectId === badId);
      const count = p.zeroCoins.length;
      if (hasBad) {
        return {
          ok: false,
          network: 'mainnet',
          txBytesB64: '',
          commandCount: count,
          deletedEstimate: count,
          computationCostMist: '100000',
          storageCostMist: '0',
          storageRebateMist: '0',
          netProfitMist: '-100000',
          netProfitSui: -0.0001,
          storageRebateSui: 0,
          gasFeeGrossSui: 0.0001,
          isProfitable: false,
          balanceChanges: [],
          error: 'DenyList frozen coin',
        };
      }
      return {
        ok: true,
        network: 'mainnet',
        txBytesB64: 'ok',
        commandCount: count,
        deletedEstimate: count,
        computationCostMist: '100000',
        storageCostMist: '0',
        storageRebateMist: String(count * 1_000_000),
        netProfitMist: String(count * 1_000_000 - 100_000),
        netProfitSui: Number(((count * 1_000_000 - 100_000) / 1e9).toFixed(6)),
        storageRebateSui: Number(((count * 1_000_000) / 1e9).toFixed(6)),
        gasFeeGrossSui: 0.0001,
        isProfitable: true,
        balanceChanges: [],
      };
    };

    const summary = await dryRunIncineratorBatches(plan, SENDER, 'mainnet', sim);
    expect(summary.totalBatches).toBe(2);
    expect(summary.allOk).toBe(true);
    expect(summary.skippedObjects).toHaveLength(1);
    expect(summary.skippedObjects[0]?.objectId).toBe(badId);
    expect(summary.totalDeletedEstimate).toBe(399);
    expect(summary.totalStorageRebateSui).toBe(0.399);
    expect(summary.totalGasGrossSui).toBe(0.0002);
  });

  it('excludes completely failed chunks from batch summary totals (never produces misleading profit)', async () => {
    const coins: ZeroBalanceCoinItem[] = Array.from({ length: 400 }, (_, i) => ({
      objectId: addr(2000 + i),
      coinType: '0xabc::dust::DUST',
      symbol: 'DUST',
      version: '1',
      digest: `dig2_${i}`,
    }));
    const chunk2Trigger = addr(2399);
    const plan: IncineratorSelectionPlan = {
      zeroCoins: coins,
      mergeGroups: [],
      quarantineObjectIds: [],
      waterLegacyPct: 0,
      ownerAddress: SENDER,
    };

    const sim = async (p: IncineratorSelectionPlan): Promise<IncineratorDryRunReceipt> => {
      if (p.zeroCoins.length === 0 || p.zeroCoins.some((c) => c.objectId === chunk2Trigger) || p.zeroCoins.every((c) => Number(BigInt(c.objectId)) >= 2360)) {
        return {
          ok: false,
          network: 'mainnet',
          txBytesB64: '',
          commandCount: p.zeroCoins.length,
          deletedEstimate: p.zeroCoins.length, // misleading if summed!
          computationCostMist: '500000',
          storageCostMist: '0',
          storageRebateMist: '9999000000', // misleading if summed!
          netProfitMist: '9998500000',
          netProfitSui: 9.9985,
          storageRebateSui: 9.999,
          gasFeeGrossSui: 0.0005,
          isProfitable: false,
          balanceChanges: [],
          error: 'RPC node timeout on chunk 2',
        };
      }
      return {
        ok: true,
        network: 'mainnet',
        txBytesB64: 'ok',
        commandCount: p.zeroCoins.length,
        deletedEstimate: p.zeroCoins.length,
        computationCostMist: '100000',
        storageCostMist: '0',
        storageRebateMist: '360000000',
        netProfitMist: '359900000',
        netProfitSui: 0.3599,
        storageRebateSui: 0.36,
        gasFeeGrossSui: 0.0001,
        isProfitable: true,
        balanceChanges: [],
      };
    };

    const summary = await dryRunIncineratorBatches(plan, SENDER, 'mainnet', sim);
    expect(summary.totalBatches).toBe(2);
    expect(summary.allOk).toBe(false);
    expect(summary.batches[0]?.ok).toBe(true);
    expect(summary.batches[1]?.ok).toBe(false);
    // Totals MUST reflect ONLY chunk 1!
    expect(summary.totalDeletedEstimate).toBe(360);
    expect(summary.totalNetProfitSui).toBe(0.3599);
    expect(summary.totalStorageRebateSui).toBe(0.36);
    expect(summary.totalGasGrossSui).toBe(0.0001);
  });
});

describe('Live DEEP ProtectedTreasury parity regression', () => {
  it('aiOrchestratorEdge.ts pins the exact live Mainnet DEEP module (0xdeeb...::deep::protectedtreasury) and rejects spoofed 0x2::coin::ProtectedTreasury', () => {
    const edgeSrc = fs.readFileSync(path.join(process.cwd(), 'apps/web/worker/aiOrchestratorEdge.ts'), 'utf8');
    const secSrc = fs.readFileSync(path.join(process.cwd(), 'packages/sui-engine/src/live/deepCoinSecurity.ts'), 'utf8');
    const verSrc = fs.readFileSync(path.join(process.cwd(), 'apps/web/src/lib/independentVerifier.ts'), 'utf8');
    const exactType = '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::protectedtreasury';
    expect(edgeSrc).toContain(exactType);
    expect(secSrc).toContain(exactType);
    expect(verSrc).toContain(exactType);
    expect(edgeSrc).not.toContain('0x0*2::coin::ProtectedTreasury');
    expect(secSrc).not.toContain('::protected_treasury::protectedtreasury');
  });

  it('verifyCapsIndependently walks DEEP 2-hop dynamic_field -> Shared ProtectedTreasury and avoids false mismatch', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (_url, init) => {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as { query?: string; variables?: { id?: string } };
      if (parsed.query?.includes('DirectVerify')) {
        return new Response(JSON.stringify({
          data: {
            object: { version: 1 },
            treasury: { nodes: [{ owner: { __typename: 'ObjectOwner', address: { address: '0x42c98e4c' } } }] },
            deny: { nodes: [] },
            denyV2: { nodes: [] },
          },
        }), { status: 200 });
      }
      if (parsed.variables?.id === '0x42c98e4c') {
        return new Response(JSON.stringify({
          data: {
            object: {
              owner: { __typename: 'ObjectOwner', address: { address: '0x032abf89' } },
              asMoveObject: { contents: { type: { repr: '0x2::dynamic_field::Field<0x2::dynamic_object_field::Wrapper<0xdeeb::deep::TreasuryCapKey>,0x2::object::ID>' } } },
            },
          },
        }), { status: 200 });
      }
      return new Response(JSON.stringify({
        data: {
          object: {
            owner: { __typename: 'Shared' },
            asMoveObject: { contents: { type: { repr: '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::ProtectedTreasury' } } },
          },
        },
      }), { status: 200 });
    }) as typeof fetch;
    try {
      const res = await verifyCapsIndependently({
        coinType: DEEP_CT,
        packageId: '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270',
        network: 'mainnet',
        hasActiveDenyCap: false,
        hasMutableTreasuryCap: false,
        packageVersion: 1,
      });
      expect(res.code).toBe('VERIFIED_MATCH');
      expect(res.verified).toBe(true);
      expect(res.mismatches).toEqual([]);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe('Systemic forensicsScoringServer calibration (blue-chip treasury/vesting vs real scams)', () => {
  it('DEEP/NS/blue-chip profile (immutable, 99.95% exit, 0 deployer links, 44.6% unlabeled vesting/treasury wallet + arb top-3) returns TRADEABLE with informational advisories (no false CAUTION flag)', () => {
    const res = classifyForensicsServer({
      coverageOfTotalSupplyPct: 71.7,
      largestNonPoolHolderPct: 44.6,
      deployerCoFundedCount: 0,
      pingPongVolumeSharePct: 0,
      top3WalletVolumeSharePct: 78,
      sameBlockBurstCount: 0,
      hasActiveDenyCap: false,
      hasMutableTreasuryCap: false,
      sellBackRetentionPct: 99.95,
    });
    expect(res.category).toBe('TRADEABLE');
    expect(res.flags).toEqual([]);
    expect(res.advisories.some((f) => f.includes('vesting/locked allocation'))).toBe(true);
    expect(res.advisories.some((f) => f.includes('arbitrage flow'))).toBe(true);
  });

  it('lookupPublishedTokenomics resolves all 8 curated Sui protocols cleanly, returns null for unknown tokens, and decodeSuiSignatureScheme identifies Multisig vs Ed25519', () => {
    expect(PUBLISHED_TOKENOMICS_REGISTRY.length).toBe(8);
    expect(lookupPublishedTokenomics(DEEP_CT)?.releaseHorizon).toContain('2031');
    expect(lookupPublishedTokenomics(DEEP_CT)?.basis).toBe('PUBLISHED_REFERENCE_NOT_ONCHAIN_LOCK');
    expect(lookupPublishedTokenomics(MYSTERY_CT)).toBeNull();
    expect(decodeSuiSignatureScheme(Buffer.from([0x03, 0x01, 0x02]).toString('base64'))).toBe('MULTISIG');
    expect(decodeSuiSignatureScheme(Buffer.from([0x00, 0x01]).toString('base64'))).toBe('ED25519');
    expect(decodeSuiSignatureScheme(Buffer.from([0x01, 0x01]).toString('base64'))).toBe('SECP256K1');
    expect(decodeSuiSignatureScheme(null)).toBe('UNKNOWN');
  });

  it('unclean mutable token with >=20% unlabeled holder still adds CAUTION flag (never hides risk)', () => {
    const res = classifyForensicsServer({
      coverageOfTotalSupplyPct: 55,
      largestNonPoolHolderPct: 35,
      deployerCoFundedCount: 0,
      pingPongVolumeSharePct: 0,
      top3WalletVolumeSharePct: 20,
      sameBlockBurstCount: 0,
      hasActiveDenyCap: false,
      hasMutableTreasuryCap: true,
      sellBackRetentionPct: 98,
    });
    expect(res.category).toBe('CAUTION');
    expect(res.flags.some((f) => f.includes('mutable'))).toBe(true);
    expect(res.flags.some((f) => f.includes('35.0%'))).toBe(true);
  });

  it('still catches real honeypots, mint+sybil clusters, DenyCap+mint, and wash+sybil rings as HIGH_RISK', () => {
    expect(classifyForensicsServer({
      coverageOfTotalSupplyPct: 50,
      largestNonPoolHolderPct: 5,
      deployerCoFundedCount: 0,
      pingPongVolumeSharePct: 0,
      top3WalletVolumeSharePct: 20,
      sameBlockBurstCount: 0,
      hasActiveDenyCap: false,
      hasMutableTreasuryCap: false,
      sellBackRetentionPct: 12,
    }).category).toBe('HIGH_RISK');

    expect(classifyForensicsServer({
      coverageOfTotalSupplyPct: 60,
      largestNonPoolHolderPct: 35,
      deployerCoFundedCount: 4,
      pingPongVolumeSharePct: 0,
      top3WalletVolumeSharePct: 30,
      sameBlockBurstCount: 0,
      hasActiveDenyCap: false,
      hasMutableTreasuryCap: true,
      sellBackRetentionPct: 98,
    }).category).toBe('HIGH_RISK');

    expect(classifyForensicsServer({
      coverageOfTotalSupplyPct: 85,
      largestNonPoolHolderPct: 10,
      deployerCoFundedCount: 0,
      pingPongVolumeSharePct: 0,
      top3WalletVolumeSharePct: 20,
      sameBlockBurstCount: 0,
      hasActiveDenyCap: true,
      hasMutableTreasuryCap: true,
      sellBackRetentionPct: 99,
    }).category).toBe('HIGH_RISK');

    expect(classifyForensicsServer({
      coverageOfTotalSupplyPct: 60,
      largestNonPoolHolderPct: 25,
      deployerCoFundedCount: 2,
      pingPongVolumeSharePct: 50,
      top3WalletVolumeSharePct: 80,
      sameBlockBurstCount: 2,
      hasActiveDenyCap: false,
      hasMutableTreasuryCap: false,
      sellBackRetentionPct: 95,
    }).category).toBe('HIGH_RISK');
  });

  it('clean distributed immutable token returns TRADEABLE', () => {
    expect(classifyForensicsServer({
      coverageOfTotalSupplyPct: 82,
      largestNonPoolHolderPct: 6.5,
      deployerCoFundedCount: 0,
      pingPongVolumeSharePct: 5,
      top3WalletVolumeSharePct: 35,
      sameBlockBurstCount: 0,
      hasActiveDenyCap: false,
      hasMutableTreasuryCap: false,
      sellBackRetentionPct: 99.6,
    }).category).toBe('TRADEABLE');
  });
});
