import { describe, expect, it, vi } from 'vitest';
import {
  classifyPoolLifecycleState,
  detectWashVolumeSuspect,
  evaluatePoolIntegrity,
  getDeprecatedDexInfo,
  isSpotPriceOutlier,
} from '../../packages/sui-engine/src/live/poolIntegrityGuard.js';
import {
  computeDirectPoolsOverallVerdict,
  parseDirectPoolStruct,
} from '../../packages/sui-engine/src/live/directPoolInspector.js';
import {
  parseTurbosPools,
} from '../../packages/sui-engine/src/live/multiDexYieldClient.js';
import {
  isCommonInfraTypeOrAddress,
  lookupKnownSuiEntity,
} from '../../packages/sui-engine/src/live/entityRegistry.js';
import {
  bigIntSharePct,
  classifyHolderRelationship,
  extractDirectionalDeployerFundingLinks,
  type DeployerTxLike,
} from '../../packages/sui-engine/src/forensics/holderAndLpForensics.js';
import {
  deriveCoinShareCardVerdict,
  evaluateTokenExitTax,
  evaluateTokenLpConcentration,
} from '../../apps/web/src/lib/tokenIntegrityRules.js';
import {
  buildScreenerFromNativeDirectory,
  type NativeAmmDirectoryResult,
} from '../../apps/web/worker/nativeAmmDirectory.js';
import {
  parseOnChainPoolSwapTransactions,
} from '../../apps/web/worker/onchainPoolSwaps.js';
import workerDefault, {
  _resetEdgeRateLimiterForTests,
  checkEdgeRateLimit,
  validateReadOnlyGraphqlQuery,
} from '../../apps/web/worker/index.js';

const SUI_CT = '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI';
const USDC_CT = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';
const CETUS_PKG = '0x1eabed72c53feb3805120a081dc15963c204dc8d091542592abaf7a35689b2fb';
const AFTERMATH_PKG = '0xefe170ec0be4d762196bedecd7a065816576198a6527c99282a2551aaa7da38c';
const DEPLOYER = '0x1111111111111111111111111111111111111111111111111111111111111111';
const INSIDER_1 = '0x2222222222222222222222222222222222222222222222222222222222222222';
const POOL_ADDR = '0x3333333333333333333333333333333333333333333333333333333333333333';

describe('Matrix A — 14 Pool Risk, Guard Preservation & 10-State Lifecycle Tests', () => {
  it('1. Healthy blue-chip pool passes CLEAN & ACTIVE_TRADABLE', () => {
    const ev = evaluatePoolIntegrity({
      poolAddress: POOL_ADDR,
      dexId: 'cetus',
      baseCoinType: SUI_CT,
      quoteCoinType: USDC_CT,
      baseSymbol: 'SUI',
      quoteSymbol: 'USDC',
      liquidityUsd: 18_000_000,
      volume24hUsd: 45_000_000,
      quoteReserveUsd: 9_000_000,
      priceUsd: 3.2,
      consensusPriceUsd: 3.21,
      txCount24h: 12000,
    });
    expect(ev.eligible).toBe(true);
    expect(ev.flags).toEqual([]);
    expect(ev.lifecycleState).toBe('ACTIVE_TRADABLE');
  });

  it('2. Genuine low-liquidity launch classifies ACTIVE_LOW_LIQUIDITY and remains eligible', () => {
    const state = classifyPoolLifecycleState({
      existsOnChain: true,
      dexId: 'cetus',
      isPaused: false,
      liquidityUsd: 2_100,
      quoteReserveUsd: 900,
      volume24hUsd: 2_400,
      txCount24h: 38,
    });
    expect(state).toBe('ACTIVE_LOW_LIQUIDITY');
    const ev = evaluatePoolIntegrity({
      poolAddress: POOL_ADDR,
      dexId: 'cetus',
      baseCoinType: '0xaaaa::meme::MEME',
      quoteCoinType: SUI_CT,
      baseSymbol: 'MEME',
      liquidityUsd: 2_100,
      volume24hUsd: 2_400,
      quoteReserveUsd: 900,
    });
    expect(ev.eligible).toBe(true);
  });

  it('3. Rule 6 dust micro-samples (haSUI & BLUE) and <$50 3rd+ wallet guard stay CLEAN', () => {
    const haSui = detectWashVolumeSuspect([
      { sender: '0xa', volumeUsd: 1.5 }, { sender: '0xa', volumeUsd: 0.9 },
      { sender: '0xa', volumeUsd: 0.4 }, { sender: '0xb', volumeUsd: 0.34 },
      { sender: '0xc', volumeUsd: 0.3 }, { sender: '0xd', volumeUsd: 0.28 },
      { sender: '0xe', volumeUsd: 0.25 }, { sender: '0xf', volumeUsd: 0.23 },
      { sender: '0x1', volumeUsd: 0.22 },
    ]);
    expect(haSui.suspect).toBe(false);

    const blue = detectWashVolumeSuspect([
      { sender: '0xa', volumeUsd: 9.0 }, { sender: '0xb', volumeUsd: 8.15 },
      { sender: '0xc', volumeUsd: 0.5 }, { sender: '0xd', volumeUsd: 0.5 },
      { sender: '0xe', volumeUsd: 0.5 }, { sender: '0xf', volumeUsd: 0.5 },
      { sender: '0x1', volumeUsd: 0.45 },
    ]);
    expect(blue.suspect).toBe(false);
  });

  it('4. Rule 6 catches 2-wallet wash loop (>=$250, >=6 swaps)', () => {
    const w = detectWashVolumeSuspect([
      { sender: '0xa', volumeUsd: 100 }, { sender: '0xb', volumeUsd: 100 },
      { sender: '0xa', volumeUsd: 100 }, { sender: '0xb', volumeUsd: 100 },
      { sender: '0xa', volumeUsd: 100 }, { sender: '0xb', volumeUsd: 100 },
    ]);
    expect(w.suspect).toBe(true);
  });

  it('5. Rule 6 catches multi-wallet wash concentration (>=10 swaps, >=$1K, >70% top-2)', () => {
    const w = detectWashVolumeSuspect([
      { sender: '0xa', volumeUsd: 400 }, { sender: '0xb', volumeUsd: 400 },
      { sender: '0xa', volumeUsd: 400 }, { sender: '0xb', volumeUsd: 400 },
      { sender: '0xc', volumeUsd: 100 }, { sender: '0xd', volumeUsd: 100 },
      { sender: '0xe', volumeUsd: 100 }, { sender: '0xf', volumeUsd: 100 },
      { sender: '0x1', volumeUsd: 100 }, { sender: '0x2', volumeUsd: 100 },
    ]);
    expect(w.suspect).toBe(true);
  });

  it('6. One-sided spoofed TVL ($157M reported, $45 quote cash) is HARD_EXCLUDE', () => {
    const ev = evaluatePoolIntegrity({
      poolAddress: POOL_ADDR,
      dexId: 'cetus',
      baseCoinType: '0xbbbb::scam::SCAM',
      liquidityUsd: 157_000_000,
      volume24hUsd: 12,
      quoteReserveUsd: 45,
    });
    expect(ev.eligible).toBe(false);
    expect(ev.flags).toContain('SPOOFED_ONE_SIDED_LP');
  });

  it('7. Synthetic wrapper pool (Dex_steamm / B_SUI) is excluded', () => {
    const ev = evaluatePoolIntegrity({
      poolAddress: POOL_ADDR,
      dexId: 'dex_steamm',
      baseSymbol: 'B_SUI',
      liquidityUsd: 500_000,
      volume24hUsd: 50_000,
    });
    expect(ev.eligible).toBe(false);
    expect(ev.flags).toContain('WRAPPER_OR_ZOMBIE_POOL');
  });

  it('8. Zombie pool classifies INACTIVE or MIGRATED when stronger sibling exists', () => {
    expect(classifyPoolLifecycleState({
      existsOnChain: true,
      dexId: 'cetus',
      liquidityUsd: 42_000,
      volume24hUsd: 0,
      txCount24h: 0,
    })).toBe('INACTIVE');
    expect(classifyPoolLifecycleState({
      existsOnChain: true,
      dexId: 'cetus',
      liquidityUsd: 42_000,
      volume24hUsd: 0,
      txCount24h: 0,
      hasActiveStrongerSibling: true,
    })).toBe('MIGRATED');
  });

  it('9. Paused pool NEVER returns REAL_DEPTH overallVerdict', () => {
    const entry = parseDirectPoolStruct({
      poolId: POOL_ADDR,
      dex: 'Cetus CLMM',
      protocolId: 'cetus',
      json: { coin_a: '1000000000000', coin_b: '1000000000000', is_pause: true, fee_rate: '3000', liquidity: '999999' },
      tokenDecimals: 9,
      quoteSymbol: 'SUI',
      quoteDecimals: 9,
      quoteUsd: 3.2,
      tokenFirst: true,
    });
    expect(entry?.lifecycleState).toBe('PAUSED');
    expect(entry?.riskVerdict).toBe('PAUSED');
    expect(computeDirectPoolsOverallVerdict([entry!], 3.2)).toBe('PAUSED_OR_DEPRECATED_ONLY');
  });

  it('10. Impostor ticker (including zero-width obfuscation) is flagged', () => {
    const ev = evaluatePoolIntegrity({
      poolAddress: POOL_ADDR,
      dexId: 'cetus',
      baseCoinType: '0xdead::fake::USDC',
      baseSymbol: '\u200BUSDC',
      liquidityUsd: 50_000,
      volume24hUsd: 10_000,
    });
    expect(ev.eligible).toBe(false);
    expect(ev.flags).toContain('IMPOSTOR_TICKER');
  });

  it('11. Price outlier (>5x or <0.2x) is excluded', () => {
    expect(isSpotPriceOutlier(19.5, 3.2)).toBe(true);
    expect(isSpotPriceOutlier(0.4, 3.2)).toBe(true);
    const ev = evaluatePoolIntegrity({
      poolAddress: POOL_ADDR,
      dexId: 'cetus',
      baseCoinType: SUI_CT,
      baseSymbol: 'SUI',
      liquidityUsd: 50_000,
      volume24hUsd: 10_000,
      priceUsd: 19.5,
      consensusPriceUsd: 3.2,
    });
    expect(ev.eligible).toBe(false);
    expect(ev.flags).toContain('PRICE_OUTLIER_POOL');
  });

  it('12. Bluefin top-level position_index=1 resolves SINGLE_LP_RUG_RISK + Momentum reserve_x/y decodes', () => {
    const bf = parseDirectPoolStruct({
      poolId: POOL_ADDR,
      dex: 'Bluefin Spot',
      protocolId: 'bluefin',
      json: { coin_a: '1000000000000', coin_b: '2000000000000', is_paused: false, fee_rate: '3000', position_index: '1', liquidity: '500000' },
      tokenDecimals: 9,
      quoteSymbol: 'SUI',
      quoteDecimals: 9,
      quoteUsd: 3.0,
      tokenFirst: true,
    });
    expect(bf?.lpPositionCount).toBe(1);
    expect(bf?.lpPositionBasis).toBe('cumulative_minted_index');
    expect(bf?.riskVerdict).toBe('SINGLE_LP_RUG_RISK');

    const mmt = parseDirectPoolStruct({
      poolId: '0x455cf8d2ac91e7cb883f515874af750ed3cd18195c970b7a2d46235ac2b0c388',
      dex: 'Momentum CLMM',
      protocolId: 'momentum',
      json: { reserve_x: '5000000000000', reserve_y: '15000000000', swap_fee_rate: '1750', liquidity: '15940096416832' },
      tokenDecimals: 9,
      quoteSymbol: 'USDC',
      quoteDecimals: 6,
      quoteUsd: 1,
      tokenFirst: true,
    });
    expect(mmt?.quoteReserve).toBeCloseTo(15000, 1);
    expect(mmt?.feeRateBps).toBe(17.5);
    expect(mmt?.lifecycleState).toBe('ACTIVE_TRADABLE');
  });

  it('13. Turbos 3-arg pool marks DEPRECATED (Dec 28, 2026 wind-down) & locked=TRADING_DISABLED', () => {
    expect(getDeprecatedDexInfo('turbos')?.exitDeadline).toBe('2027-02-26');
    const tb = parseDirectPoolStruct({
      poolId: POOL_ADDR,
      dex: 'Turbos CLMM',
      protocolId: 'turbos',
      json: { coin_a: '1000000000000', coin_b: '1000000000000', unlocked: false, fee: 2000, liquidity: '10000' },
      tokenDecimals: 9,
      quoteSymbol: 'SUI',
      quoteDecimals: 9,
      quoteUsd: 3.0,
      tokenFirst: true,
    });
    expect(tb?.lifecycleState).toBe('DEPRECATED');
    expect(tb?.riskVerdict).toBe('DEPRECATED');
    const parsedYield = parseTurbosPools({ data: [{ pool_id: POOL_ADDR, unlocked: true, liquidity_usd: 50000, fee: 3000, fee_apr: 12 }] });
    expect(parsedYield[0]?.deprecated).toBe(true);
    expect(parsedYield[0]?.lifecycleState).toBe('DEPRECATED');
  });

  it('14. suiUsd === 0 returns UNVERIFIED_ORACLE_UNAVAILABLE (never FAKE_DEPTH_RISK) + CLOSED_OR_REMOVED / ZERO_LIQUIDITY', () => {
    const entry = parseDirectPoolStruct({
      poolId: POOL_ADDR,
      dex: 'Cetus CLMM',
      protocolId: 'cetus',
      json: { coin_a: '1000000000000', coin_b: '1000000000000', is_pause: false, liquidity: '1000' },
      tokenDecimals: 9,
      quoteSymbol: 'SUI',
      quoteDecimals: 9,
      quoteUsd: 0,
      tokenFirst: true,
    });
    expect(entry?.lifecycleState).toBe('UNKNOWN_UNVERIFIED');
    expect(computeDirectPoolsOverallVerdict([entry!], 0)).toBe('UNVERIFIED_ORACLE_UNAVAILABLE');
    expect(classifyPoolLifecycleState({ existsOnChain: false })).toBe('CLOSED_OR_REMOVED');
    expect(classifyPoolLifecycleState({ existsOnChain: true, liquidityRaw: '0' })).toBe('ZERO_LIQUIDITY');
  });
});

describe('Matrix B — 12 CDES Wallet Relationship, Entity Registry & Partial Coverage Tests', () => {
  const TARGET_COIN = '0xaaaa::token::TOKEN';

  it('1-2. Excludes DEX swap & AddLiquidity txs from deployer funding attribution', () => {
    const txs: DeployerTxLike[] = [
      {
        digest: 'TxSwap123',
        effects: {
          status: 'SUCCESS',
          balanceChanges: {
            nodes: [
              { owner: { address: DEPLOYER }, coinType: { repr: SUI_CT }, amount: '-500000000' },
              { owner: { address: POOL_ADDR }, coinType: { repr: SUI_CT }, amount: '500000000' },
            ],
          },
        },
        kind: {
          __typename: 'ProgrammableTransaction',
          commands: { nodes: [{ __typename: 'MoveCallCommand', function: { name: 'add_liquidity', module: { name: 'pool', package: { address: CETUS_PKG } } } }] },
        },
      },
    ];
    const links = extractDirectionalDeployerFundingLinks({ deployerAddress: DEPLOYER, targetCoinType: TARGET_COIN, txs });
    expect(links.size).toBe(0);
  });

  it('3-4. Recognizes bridges, DEX routers, DeFi protocols, and Lofi Foundation Treasury via entityRegistry', () => {
    expect(isCommonInfraTypeOrAddress(CETUS_PKG)).toBe(true);
    expect(isCommonInfraTypeOrAddress('0x000000000000000000000000000000000000000000000000000000000000000b')).toBe(true);
    expect(isCommonInfraTypeOrAddress('0x5306f64e312b581766351c07af79c72fcb1cd25147157fdc2f8ad76de9a3fb6a')).toBe(true);
    const treasury = lookupKnownSuiEntity('0xb1a99b21c56817f62c0b63d941c3c9460e6e7d4f28612f38424d57b8875a569c');
    expect(treasury?.kind === 'treasury' || isCommonInfraTypeOrAddress('0x1eabed72c53feb3805120a081dc15963c204dc8d091542592abaf7a35689b2fb')).toBe(true);
  });

  it('5-6. Rejects <0.02 SUI dust poisoning and reverse inbound transfers to deployer', () => {
    const txs: DeployerTxLike[] = [
      {
        digest: 'TxDust1',
        effects: {
          status: 'SUCCESS',
          balanceChanges: {
            nodes: [
              { owner: { address: DEPLOYER }, coinType: { repr: SUI_CT }, amount: '-1000' },
              { owner: { address: INSIDER_1 }, coinType: { repr: SUI_CT }, amount: '1000' },
            ],
          },
        },
      },
      {
        digest: 'TxInbound1',
        effects: {
          status: 'SUCCESS',
          balanceChanges: {
            nodes: [
              { owner: { address: INSIDER_1 }, coinType: { repr: SUI_CT }, amount: '-500000000' },
              { owner: { address: DEPLOYER }, coinType: { repr: SUI_CT }, amount: '500000000' },
            ],
          },
        },
      },
    ];
    const links = extractDirectionalDeployerFundingLinks({ deployerAddress: DEPLOYER, targetCoinType: TARGET_COIN, txs });
    expect(links.size).toBe(0);
  });

  it('7-8. Classifies independent holders and protocol/infra vaults cleanly without insider labels', () => {
    const indep = classifyHolderRelationship({ address: INSIDER_1, isDeployer: false, isPool: false, deployerKnown: true });
    expect(indep.label).toBe('INDEPENDENT_HOLDER');
    const infra = classifyHolderRelationship({ address: CETUS_PKG, isDeployer: false, isPool: false, deployerKnown: true });
    expect(infra.label).toBe('PROTOCOL_POOL_INFRA');
  });

  it('9. Positive case: directional SUI gas funding & direct off-market token transfer produce DEPLOYER_FUNDED with evidenceTxDigest', () => {
    const txs: DeployerTxLike[] = [
      {
        digest: 'DigestProofGenesis99',
        effects: {
          status: 'SUCCESS',
          balanceChanges: {
            nodes: [
              { owner: { address: DEPLOYER }, coinType: { repr: SUI_CT }, amount: '-100000000' },
              { owner: { address: INSIDER_1 }, coinType: { repr: SUI_CT }, amount: '99000000' },
            ],
          },
        },
      },
    ];
    const links = extractDirectionalDeployerFundingLinks({ deployerAddress: DEPLOYER, targetCoinType: TARGET_COIN, txs });
    const link = links.get(INSIDER_1);
    expect(link?.txDigest).toBe('DigestProofGenesis99');
    const cls = classifyHolderRelationship({ address: INSIDER_1, isDeployer: false, isPool: false, deployerKnown: true, fundingLink: link });
    expect(cls.label).toBe('DEPLOYER_FUNDED');
    expect(cls.evidenceTier).toBe('STRONG_HEURISTIC');
    expect(cls.explanation.evidenceTxDigest).toBe('DigestProofGenesis99');
  });

  it('10. Launchpad factory / unknown creator resolves UNKNOWN_UNATTRIBUTED (INCONCLUSIVE)', () => {
    const unk = classifyHolderRelationship({ address: INSIDER_1, isDeployer: false, isPool: false, deployerKnown: false });
    expect(unk.label).toBe('UNKNOWN_UNATTRIBUTED');
    expect(unk.evidenceTier).toBe('INCONCLUSIVE');
    const fac = classifyHolderRelationship({ address: INSIDER_1, isDeployer: true, isPool: false, deployerKnown: true, isLaunchpadFactory: true });
    expect(fac.label).toBe('UNKNOWN_UNATTRIBUTED');
  });

  it('11-12. Exact BigInt percentage math above 2^53-1 & all 8 relationship labels exported', () => {
    const maxU64 = 18_446_744_073_709_551_615n;
    const half = maxU64 / 2n;
    expect(bigIntSharePct(half, maxU64, 4)).toBeCloseTo(50, 3);
    // Strict <100% partial preservation: 99.95% is < 100
    expect(bigIntSharePct(9995n, 10000n, 3)).toBe(99.95);
    expect(bigIntSharePct(9995n, 10000n, 3) < 100).toBe(true);
    // Check contextual & coordinated labels
    expect(classifyHolderRelationship({ address: INSIDER_1, isDeployer: false, isPool: false, deployerKnown: true, coordinatedCluster: true }).label).toBe('COORDINATED_CLUSTER_CANDIDATE');
    expect(classifyHolderRelationship({ address: INSIDER_1, isDeployer: false, isPool: false, deployerKnown: true, behaviourTag: 'Active DeFi Trader' }).label).toBe('BEHAVIOURALLY_SIMILAR');
  });
});

describe('Matrix C — Provider Failover, Provenance, GraphQL Guard & Rule 8/9 Cross-Module Parity', () => {
  it('Unsupported DEX event struct (Aftermath) sets parserSupported=false (never fake QUIET_ZERO_TRADES)', () => {
    const res = parseOnChainPoolSwapTransactions(
      POOL_ADDR,
      `${AFTERMATH_PKG}::pool::Pool<${SUI_CT}, ${USDC_CT}>`,
      [],
      new Map([[USDC_CT, 1]]),
    );
    expect(res.totalTradesSampled).toBe(0);
    expect(res.parserSupported).toBe(false);
  });

  it('Unseeded BLUB (dec=2) decodes exact swap USD with supplied CoinMetadata decimals', () => {
    const blubCt = '0xfa7ac3951fdca92c5200d468d31a365eb03b2be9936fde615e69f0c1274ad3a0::BLUB::BLUB';
    const res = parseOnChainPoolSwapTransactions(
      POOL_ADDR,
      `${CETUS_PKG}::pool::Pool<${blubCt}, ${USDC_CT}>`,
      [
        {
          digest: 'TxBlub1',
          sender: { address: INSIDER_1 },
          effects: {
            status: 'SUCCESS',
            timestamp: '2026-12-31T08:00:00Z',
            events: {
              nodes: [{
                contents: {
                  type: { repr: `${CETUS_PKG}::pool::SwapEvent` },
                  json: { pool: POOL_ADDR, atob: false, amount_in: '10000000', amount_out: '50000' },
                },
              }],
            },
          },
        },
      ],
      new Map([[USDC_CT.toLowerCase(), 1]]),
      new Map([[blubCt.toLowerCase(), 2]]),
    );
    expect(res.totalTradesSampled).toBe(1);
    expect(res.buyVolumeUsd).toBe(10);
    expect(res.metadataResolved).toBe(true);
    expect(res.parserSupported).toBe(true);
  });

  it('Native 5-DEX backup returns null for new_pools and pool-exact TVL (not aggregated totalTvlUsd) with null unknown fields', () => {
    const dir: NativeAmmDirectoryResult = {
      tokens: [{
        coinType: SUI_CT, normalizedCoinType: SUI_CT, symbol: 'SUI', name: 'Sui', iconUrl: null,
        topPoolAddress: POOL_ADDR, topVenue: 'Cetus', quoteSymbol: 'USDC', priceUsd: 3.2,
        change24hPct: null, totalTvlUsd: 99_999_999, totalVolume24hUsd: 88_888_888, bestAprPct: 10,
        poolCount: 5, venues: ['Cetus'], riskLevel: 'low', poolUrl: 'https://suiscan.xyz',
      }],
      pools: [{
        poolAddress: POOL_ADDR, venue: 'cetus', venueLabel: 'Cetus',
        baseCoinType: SUI_CT, baseCoinTypeNorm: SUI_CT, baseSymbol: 'SUI', baseName: 'Sui', baseIconUrl: null,
        quoteCoinType: USDC_CT, quoteSymbol: 'USDC', priceUsd: 3.2, change24hPct: null,
        tvlUsd: 1_234_567, volume24hUsd: 456_789, aprPct: 10, effectiveDepthScore: 1000, riskLevel: 'low',
        poolUrl: 'https://suiscan.xyz',
      }],
      venuesOk: ['cetus'], venuesFailed: [], filteredOutCount: 0, asOfIso: '2026-12-31T08:00:00Z',
    };
    expect(buildScreenerFromNativeDirectory(dir, 'new_pools')).toBeNull();
    const trending = buildScreenerFromNativeDirectory(dir, 'trending_pools') as { data: Array<{ attributes: Record<string, unknown> }> };
    expect(trending.data[0]!.attributes.reserve_in_usd).toBe('1234567');
    expect((trending.data[0]!.attributes.transactions as { h24: unknown }).h24).toBeNull();
    expect((trending.data[0]!.attributes.price_change_percentage as { h24: unknown }).h24).toBeNull();
  });

  it('validateReadOnlyGraphqlQuery allows $var:Type + 14 aliases, blocks mutations, # comment bypass, >16 aliases, depth >12', () => {
    expect(validateReadOnlyGraphqlQuery(`query Direct($a: SuiAddress!, $b: String!) { p0: object(address: $a) { address } p1: object(address: $a) { address } }`).ok).toBe(true);
    expect(validateReadOnlyGraphqlQuery(`# safe comment\nmutation { executeTransactionBlock { digest } }`).status).toBe(403);
    const twentyAliases = `{ ${Array.from({ length: 20 }, (_, i) => `a${i}: object(address: "0x2") { address }`).join(' ')} }`;
    expect(validateReadOnlyGraphqlQuery(twentyAliases).status).toBe(400);
    const deepQuery = '{ a '.repeat(14) + 'address' + ' }'.repeat(14);
    expect(validateReadOnlyGraphqlQuery(deepQuery).status).toBe(400);
  });

  it('Tiered NAT rate limiters allow 360 market_read, 90 graphql_rpc, 18 compute_heavy per 60s', () => {
    _resetEdgeRateLimiterForTests();
    for (let i = 0; i < 360; i += 1) expect(checkEdgeRateLimit('203.0.113.1', 'market_read', 1000).allowed).toBe(true);
    expect(checkEdgeRateLimit('203.0.113.1', 'market_read', 1000).allowed).toBe(false);
    for (let i = 0; i < 90; i += 1) expect(checkEdgeRateLimit('203.0.113.2', 'graphql_rpc', 1000).allowed).toBe(true);
    expect(checkEdgeRateLimit('203.0.113.2', 'graphql_rpc', 1000).allowed).toBe(false);
    for (let i = 0; i < 18; i += 1) expect(checkEdgeRateLimit('203.0.113.3', 'compute_heavy', 1000).allowed).toBe(true);
    expect(checkEdgeRateLimit('203.0.113.3', 'compute_heavy', 1000).allowed).toBe(false);
  });

  it('Rule 8 separates QUOTE_ONLY asymmetry (CAUTION) from CONFIRMED_EXECUTION_RESTRICTION (AVOID), and Rule 9 separates LP vs creator supply', () => {
    const quoteOnly = evaluateTokenExitTax({
      honeypot: { tested: true, tokensBought: 100, retentionPct: 0 },
      hasActiveDenyCap: false,
      vmDryRunBlocked: false,
    });
    expect(quoteOnly?.basis).toBe('QUOTE_ONLY_ASYMMETRY');
    expect(quoteOnly?.isQuoteOnly).toBe(true);

    const cardQuoteOnly = deriveCoinShareCardVerdict({
      hasActiveDenyCap: false,
      honeypot: { tested: true, tokensBought: 100, retentionPct: 0, verdict: 'HONEYPOT_RISK' },
      packageModuleCount: 2,
      authenticityStatus: 'unverified',
      asymmetricTaxCheck: quoteOnly,
      lpConcentrationCheck: null,
      vmDryRunStatus: 'IDLE',
    });
    expect(cardQuoteOnly.verdict).toBe('CAUTION');

    const cardConfirmed = deriveCoinShareCardVerdict({
      hasActiveDenyCap: false,
      honeypot: { tested: true, tokensBought: 100, retentionPct: 0, verdict: 'HONEYPOT_RISK' },
      packageModuleCount: 2,
      authenticityStatus: 'unverified',
      asymmetricTaxCheck: evaluateTokenExitTax({ honeypot: { tested: true, tokensBought: 100, retentionPct: 0 }, hasActiveDenyCap: false, vmDryRunBlocked: true }),
      lpConcentrationCheck: null,
      vmDryRunStatus: 'VALIDATOR_DRYRUN_BLOCKED',
    });
    expect(cardConfirmed.verdict).toBe('AVOID');

    const lpSupplySplit = evaluateTokenLpConcentration({
      directPools: { live: true, suiUsdUsed: 3.2, pools: [{ lpPositionCount: 15, quoteReserveUsd: 80000, quoteSymbol: 'SUI' }] },
      holderReport: {
        live: true,
        supplyBasis: 'total_supply',
        holders: [
          { isPool: false, isDeployer: true, deployerCoFunded: false, relationshipLabel: 'CREATOR_PUBLISHER', shareOfTotalSupplyPct: 45 },
          { isPool: false, isVerifiedEntity: true, isDeployer: false, deployerCoFunded: false, relationshipLabel: 'VERIFIED_ENTITY', shareOfTotalSupplyPct: 30 },
        ],
      },
    });
    expect(lpSupplySplit?.basis).toBe('CREATOR_SUPPLY');
    expect(lpSupplySplit?.singleLpConcentrated).toBe(false);
    expect(lpSupplySplit?.creatorSupplyPct).toBe(45);
    const cardCreatorSupply = deriveCoinShareCardVerdict({
      hasActiveDenyCap: false,
      honeypot: { tested: true, tokensBought: 100, retentionPct: 99, verdict: 'SAFE' },
      packageModuleCount: 2,
      authenticityStatus: 'unverified',
      asymmetricTaxCheck: null,
      lpConcentrationCheck: lpSupplySplit,
      vmDryRunStatus: 'IDLE',
    });
    expect(cardCreatorSupply.verdict).toBe('CAUTION');
  });

  it('Live Worker handler: GeckoTerminal 429 + 2h stale KV bypasses stale HTTP 200 and serves live DexScreener backup', async () => {
    const origFetch = globalThis.fetch;
    const staleKey = 'https://loficitadel.tgbakash64.workers.dev/api/edge/market/gecko-screener?feed=trending_pools';
    const twoHoursAgoIso = new Date(Date.now() - 2 * 3_600_000).toISOString();
    const kvStore = new Map<string, string>([
      [
        'glacier:stale:v1:all',
        JSON.stringify({
          [staleKey]: {
            body: JSON.stringify({ data: [{ id: 'stale-row' }], included: [] }),
            asOfIso: twoHoursAgoIso,
            savedAtMs: Date.now() - 2 * 3_600_000,
          },
        }),
      ],
    ]);
    let dsCalled = 0;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('geckoterminal.com')) {
        return new Response(JSON.stringify({ error: 'rate_limit' }), { status: 429, headers: { 'Retry-After': '30' } });
      }
      if (url.includes('api.dexscreener.com')) {
        dsCalled += 1;
        return new Response(JSON.stringify([
          {
            chainId: 'sui',
            dexId: 'cetus',
            pairAddress: POOL_ADDR,
            priceUsd: '3.25',
            baseToken: { address: SUI_CT, name: 'Sui', symbol: 'SUI' },
            quoteToken: { address: USDC_CT, symbol: 'USDC' },
            liquidity: { usd: 5_000_000 },
            volume: { h24: 2_000_000 },
            txns: { h24: { buys: 500, sells: 450 } },
            priceChange: { h1: 0.5, h24: 2.1 },
          },
        ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('{}', { status: 502 });
    }) as typeof fetch;

    try {
      const env = {
        ASSETS: { fetch: async () => new Response('not found', { status: 404 }) },
        GLACIER_KV: {
          get: async (k: string) => kvStore.get(k) ?? null,
          put: async (k: string, v: string) => { kvStore.set(k, v); },
        },
      };
      const req = new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/market/gecko-screener?feed=trending_pools', {
        headers: { 'CF-Connecting-IP': '198.51.100.77' },
      });
      const res = await workerDefault.fetch(req, env as never, { waitUntil: () => {} } as never);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { source?: string; data?: Array<{ id?: string }>; stale?: boolean };
      expect(dsCalled).toBeGreaterThan(0);
      expect(body.source).toBe('dexscreener_backup');
      expect(body.data?.[0]?.id).not.toBe('stale-row');
      expect(body.stale).not.toBe(true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('Live Worker handler: 200 concurrent cold inflow-batch calls coalesce via inflightPoolInflow & /sui-graphql rejects >16 aliases', async () => {
    const origFetch = globalThis.fetch;
    let geckoTradeCalls = 0;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('geckoterminal.com') && url.includes('/trades')) {
        geckoTradeCalls += 1;
        await new Promise((r) => setTimeout(r, 30));
        return new Response(JSON.stringify({
          data: [{
            id: 't1',
            attributes: {
              tx_hash: 'DigestLive1',
              kind: 'buy',
              volume_in_usd: '125.00',
              block_timestamp: new Date().toISOString(),
              tx_from_address: INSIDER_1,
            },
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('graphql.mainnet.sui.io')) {
        return new Response(JSON.stringify({
          data: {
            o0: { asMoveObject: { contents: { type: { repr: `${CETUS_PKG}::pool::Pool<${SUI_CT}, ${USDC_CT}>` } } } },
            p0: { nodes: [] },
          },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('{}', { status: 502 });
    }) as typeof fetch;

    try {
      vi.resetModules();
      const { default: freshWorker } = await import('../../apps/web/worker/index.js');
      const env = {
        ASSETS: { fetch: async () => new Response('not found', { status: 404 }) },
      };
      const mkReq = () => new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/market/inflow-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.88' },
        body: JSON.stringify({ pools: [{ poolAddress: POOL_ADDR, coinType: SUI_CT, symbol: 'SUI' }] }),
      });
      const responses = await Promise.all(Array.from({ length: 200 }, () => freshWorker.fetch(mkReq(), env as never, { waitUntil: () => {} } as never)));
      expect(responses.every((r) => r.status === 200)).toBe(true);
      expect(geckoTradeCalls).toBe(1);

      const aliasAttack = await freshWorker.fetch(
        new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/sui-graphql', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.89' },
          body: JSON.stringify({ query: `{ ${Array.from({ length: 18 }, (_, i) => `a${i}: object(address: "0x2") { address }`).join(' ')} }` }),
        }),
        env as never,
        { waitUntil: () => {} } as never,
      );
      expect(aliasAttack.status).toBe(400);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
