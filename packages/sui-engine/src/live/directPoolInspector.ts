import type { SuiNetwork } from '../clients/dualNetwork.js';
import { sharedSuiTransport } from '../transport/suiTransportPool.js';
import {
  classifyPoolLifecycleState,
  getDeprecatedDexInfo,
  type PoolLifecycleState,
} from './poolIntegrityGuard.js';
import { padSuiHex64 } from './protocolRegistry.js';

/**
 * Glacier First-Party Direct-Chain CLMM Pool & Fake-Liquidity X-Ray (`directPoolInspector.ts`).
 *
 * Talks DIRECTLY to official Sui validators (`graphql.mainnet.sui.io`) — zero DexScreener
 * or GeckoTerminal dependency! Verified live Mainnet struct shapes (`2026-12-31`):
 *   - Cetus CLMM:    Pool<A, B> — coin_a, coin_b, current_sqrt_price, fee_rate (ppm), is_pause, position_manager.positions.size
 *   - Bluefin Spot:  Pool<A, B> — coin_a, coin_b, current_sqrt_price, fee_rate (ppm), is_paused, top-level position_index (cumulative minted LP count)
 *   - Momentum v3:   Pool<X, Y> — reserve_x, reserve_y, sqrt_price, swap_fee_rate (ppm), liquidity
 *   - Turbos CLMM:   Pool<A, B, FeeType> — coin_a, coin_b, sqrt_price, fee (ppm), unlocked (!unlocked = locked), DEPRECATED (Dec 28, 2026 wind-down; withdrawals close Feb 26, 2027)
 */

const SUI_NORM = padSuiHex64('0x2') + '::sui::SUI';
const USDC_MAINNET = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';

type DexProtocolId = 'cetus' | 'bluefin' | 'momentum' | 'turbos';

const POOL_STRUCT_SPECS: ReadonlyArray<{ id: DexProtocolId; dex: string; structType: string; thirdTypeArgs?: readonly string[] }> = [
  { id: 'cetus', dex: 'Cetus CLMM', structType: '0x1eabed72c53feb3805120a081dc15963c204dc8d091542592abaf7a35689b2fb::pool::Pool' },
  { id: 'bluefin', dex: 'Bluefin Spot', structType: '0x3492c874c1e3b3e2984e8c41b589e642d4d0a5d6459e5a9cfc2d52fd7c89c267::pool::Pool' },
  { id: 'momentum', dex: 'Momentum CLMM', structType: '0x70285592c97965e811e0c6f98dccc3a9c2b4ad854b3594faab9597ada267b860::pool::Pool' },
  {
    id: 'turbos',
    dex: 'Turbos CLMM',
    structType: '0x91bfbc386a41afcfd9b2533058d7e915a1d3829089cc268ff4333d54d6339ca1::pool::Pool',
    thirdTypeArgs: [
      '0x91bfbc386a41afcfd9b2533058d7e915a1d3829089cc268ff4333d54d6339ca1::fee100bps::FEE100BPS',
      '0x91bfbc386a41afcfd9b2533058d7e915a1d3829089cc268ff4333d54d6339ca1::fee500bps::FEE500BPS',
      '0x91bfbc386a41afcfd9b2533058d7e915a1d3829089cc268ff4333d54d6339ca1::fee3000bps::FEE3000BPS',
      '0x91bfbc386a41afcfd9b2533058d7e915a1d3829089cc268ff4333d54d6339ca1::fee10000bps::FEE10000BPS',
    ],
  },
];

export interface DirectPoolXrayEntry {
  readonly poolId: string;
  readonly dex: string;
  readonly pairLabel: string;
  readonly quoteSymbol: 'SUI' | 'USDC';
  readonly tokenSideFirst: boolean;
  readonly tokenReserve: number;
  readonly quoteReserve: number;
  readonly quoteReserveUsd: number;
  readonly paperTokenSideUsd: number;
  readonly realCashSharePct: number;
  readonly spotPriceInQuote: number;
  readonly spotPriceUsd: number;
  readonly feeRateBps: number;
  readonly lpPositionCount: number | null;
  readonly lpPositionBasis?: 'active_positions' | 'cumulative_minted_index' | null;
  readonly isPaused: boolean;
  readonly lifecycleState: PoolLifecycleState;
  readonly riskVerdict: 'HEALTHY_DEPTH' | 'THIN_CASH' | 'SINGLE_LP_RUG_RISK' | 'PAUSED' | 'DEPRECATED' | 'ZERO_LIQUIDITY' | 'UNVERIFIED';
  readonly riskNote: string;
}

export interface DirectPoolSwapRow {
  readonly digest: string;
  readonly sender: string;
  readonly timestampIso: string;
  readonly deltaQuote: number;
  readonly quoteSymbol: string;
}

export interface DirectPoolXrayReport {
  readonly live: boolean;
  readonly network: SuiNetwork;
  readonly coinType: string;
  readonly suiUsdUsed: number;
  readonly poolsFound: number;
  readonly totalRealQuoteUsd: number;
  readonly totalPaperTokenUsd: number;
  readonly overallVerdict:
    | 'REAL_DEPTH'
    | 'THIN_DEPTH'
    | 'FAKE_DEPTH_RISK'
    | 'NO_DIRECT_POOL'
    | 'PAUSED_OR_DEPRECATED_ONLY'
    | 'ZERO_LIQUIDITY'
    | 'UNVERIFIED_ORACLE_UNAVAILABLE';
  readonly pools: DirectPoolXrayEntry[];
  readonly recentOnChainSwaps: DirectPoolSwapRow[];
}

export interface RawDirectPoolJson {
  coin_a?: string | number;
  coin_b?: string | number;
  reserve_x?: string | number;
  reserve_y?: string | number;
  liquidity?: string | number;
  fee_rate?: string | number;
  swap_fee_rate?: string | number;
  fee?: string | number;
  current_sqrt_price?: string | number;
  sqrt_price?: string | number;
  is_pause?: boolean;
  is_paused?: boolean;
  unlocked?: boolean;
  position_index?: string | number;
  position_manager?: { positions?: { size?: string | number } };
  positions_count?: string | number;
}

/**
 * Pure parser for one Mainnet CLMM pool Move struct (`Cetus`, `Bluefin`, `Momentum`, `Turbos`).
 * Exported for deterministic unit testing of protocol-specific structs and lifecycle states.
 */
export function parseDirectPoolStruct(params: {
  poolId: string;
  dex: string;
  protocolId: DexProtocolId;
  json: RawDirectPoolJson;
  tokenDecimals: number;
  quoteSymbol: 'SUI' | 'USDC';
  quoteDecimals: number;
  quoteUsd: number;
  tokenFirst: boolean;
}): DirectPoolXrayEntry | null {
  const { json: j } = params;
  const rawA = Number(params.protocolId === 'momentum' ? (j.reserve_x ?? j.coin_a ?? 0) : (j.coin_a ?? j.reserve_x ?? 0)) || 0;
  const rawB = Number(params.protocolId === 'momentum' ? (j.reserve_y ?? j.coin_b ?? 0) : (j.coin_b ?? j.reserve_y ?? 0)) || 0;
  const decA = params.tokenFirst ? params.tokenDecimals : params.quoteDecimals;
  const decB = params.tokenFirst ? params.quoteDecimals : params.tokenDecimals;
  const resA = rawA / Math.pow(10, decA);
  const resB = rawB / Math.pow(10, decB);
  const tokenReserve = params.tokenFirst ? resA : resB;
  const quoteReserve = params.tokenFirst ? resB : resA;

  // Ignore completely empty never-funded objects only when liquidity is also missing/0
  const liqRawStr = j.liquidity !== undefined && j.liquidity !== null ? String(j.liquidity).trim() : null;
  if (quoteReserve < 0.0001 && tokenReserve < 0.01 && (!liqRawStr || liqRawStr === '0')) {
    return null;
  }

  const sqrtRaw = j.current_sqrt_price ?? j.sqrt_price;
  const priceBperA = q64SqrtPriceToPrice(sqrtRaw, decA, decB);
  const spotPriceInQuote =
    priceBperA > 0
      ? params.tokenFirst
        ? priceBperA
        : 1 / priceBperA
      : quoteReserve > 0 && tokenReserve > 0
        ? quoteReserve / tokenReserve
        : 0;

  const oracleAvailable = params.quoteUsd > 0;
  const quoteReserveUsd = oracleAvailable ? quoteReserve * params.quoteUsd : 0;
  const spotPriceUsd = oracleAvailable ? spotPriceInQuote * params.quoteUsd : 0;
  const paperTokenSideUsd = oracleAvailable ? tokenReserve * spotPriceUsd : 0;
  const totalCombined = quoteReserveUsd + paperTokenSideUsd;
  const realCashSharePct =
    oracleAvailable && totalCombined > 0 ? Number(((quoteReserveUsd / totalCombined) * 100).toFixed(1)) : 0;

  let lpPositionCount: number | null = null;
  let lpPositionBasis: DirectPoolXrayEntry['lpPositionBasis'] = null;
  if (j.position_manager?.positions?.size !== undefined && j.position_manager.positions.size !== null) {
    const n = Number(j.position_manager.positions.size);
    if (Number.isFinite(n) && n >= 0) {
      lpPositionCount = n;
      lpPositionBasis = 'active_positions';
    }
  } else if (j.positions_count !== undefined && j.positions_count !== null) {
    const n = Number(j.positions_count);
    if (Number.isFinite(n) && n >= 0) {
      lpPositionCount = n;
      lpPositionBasis = 'active_positions';
    }
  } else if (j.position_index !== undefined && j.position_index !== null) {
    // Verified live on Bluefin Spot: top-level `position_index` is the cumulative LP NFT counter.
    // If `<= 1`, at most 1 LP position has ever existed (definitely single-LP if active).
    const n = Number(j.position_index);
    if (Number.isFinite(n) && n >= 0) {
      lpPositionCount = n;
      lpPositionBasis = 'cumulative_minted_index';
    }
  }

  const isPaused = Boolean(j.is_pause ?? j.is_paused ?? (j.unlocked === false));
  const depInfo = getDeprecatedDexInfo(params.protocolId) ?? getDeprecatedDexInfo(params.dex);
  const feeRaw = Number(j.fee_rate ?? j.swap_fee_rate ?? j.fee ?? 0) || 0;
  // Cetus/Bluefin/Momentum/Turbos report fee in millionths (ppm): 2000 = 20 bps, 10000 = 100 bps
  const feeRateBps = feeRaw > 0 ? Number((feeRaw / 100).toFixed(2)) : 0;

  const lifecycleState = classifyPoolLifecycleState({
    existsOnChain: true,
    dexId: params.protocolId,
    isPaused: Boolean(j.is_pause ?? j.is_paused),
    unlocked: j.unlocked ?? null,
    quoteReserveUsd: oracleAvailable ? quoteReserveUsd : null,
    liquidityUsd: oracleAvailable ? totalCombined : null,
    liquidityRaw: liqRawStr,
    oracleUnavailable: !oracleAvailable,
  });

  let riskVerdict: DirectPoolXrayEntry['riskVerdict'] = 'HEALTHY_DEPTH';
  let riskNote = oracleAvailable
    ? `Balanced on-chain reserves with ${quoteReserve.toFixed(1)} ${params.quoteSymbol} real exit cash.`
    : `On-chain reserves show ${quoteReserve.toFixed(1)} ${params.quoteSymbol} (${params.quoteSymbol} USD price unavailable — USD depth thresholds skipped).`;

  if (depInfo) {
    riskVerdict = 'DEPRECATED';
    riskNote = depInfo.notice;
  } else if (lifecycleState === 'TRADING_DISABLED') {
    riskVerdict = 'PAUSED';
    riskNote = 'Pool trading is locked/disabled on-chain (unlocked=false) — swaps are halted.';
  } else if (isPaused) {
    riskVerdict = 'PAUSED';
    riskNote = 'Pool is PAUSED on-chain — swaps/exits are currently frozen.';
  } else if (lifecycleState === 'ZERO_LIQUIDITY') {
    riskVerdict = 'ZERO_LIQUIDITY';
    riskNote = 'Active liquidity is 0 on-chain — pool holds no executable LP liquidity.';
  } else if (!oracleAvailable) {
    riskVerdict = 'UNVERIFIED';
  } else if (
    lpPositionCount !== null &&
    lpPositionCount <= 1 &&
    quoteReserveUsd < 50_000
  ) {
    riskVerdict = 'SINGLE_LP_RUG_RISK';
    riskNote =
      lpPositionBasis === 'cumulative_minted_index'
        ? `At most ${lpPositionCount} LP position has ever been minted (position_index=${lpPositionCount}) — a single owner controls this pool.`
        : `Only ${lpPositionCount} active LP position controls this pool — a single owner can remove all cash in 1 transaction.`;
  } else if (realCashSharePct < 20 || quoteReserveUsd < 1000) {
    riskVerdict = 'THIN_CASH';
    riskNote = `One-sided / thin pool: real ${params.quoteSymbol} cash is only ${realCashSharePct}% of visible reserves.`;
  }

  return {
    poolId: params.poolId,
    dex: params.dex,
    pairLabel: `Token / ${params.quoteSymbol}`,
    quoteSymbol: params.quoteSymbol,
    tokenSideFirst: params.tokenFirst,
    tokenReserve,
    quoteReserve,
    quoteReserveUsd,
    paperTokenSideUsd,
    realCashSharePct,
    spotPriceInQuote,
    spotPriceUsd,
    feeRateBps,
    lpPositionCount,
    lpPositionBasis,
    isPaused,
    lifecycleState,
    riskVerdict,
    riskNote,
  };
}

function normCoinFull(raw: string): string {
  const parts = raw.trim().split('::');
  if (parts.length !== 3) return raw.trim();
  return `${padSuiHex64(parts[0]!)}::${parts[1]!}::${parts[2]!}`;
}

function q64SqrtPriceToPrice(sqrtPriceRaw: string | number | undefined, decA: number, decB: number): number {
  if (!sqrtPriceRaw) return 0;
  try {
    const sp = Number(BigInt(String(sqrtPriceRaw))) / Math.pow(2, 64);
    if (!Number.isFinite(sp) || sp <= 0) return 0;
    return sp * sp * Math.pow(10, decA - decB);
  } catch {
    return 0;
  }
}

export async function inspectDirectOnChainPoolsLive(params: {
  coinType: string;
  decimals: number;
  suiUsd: number;
  network?: SuiNetwork;
}): Promise<DirectPoolXrayReport> {
  const network = params.network ?? 'mainnet';
  const coinFull = normCoinFull(params.coinType);
  const suiUsd = Number.isFinite(params.suiUsd) && params.suiUsd > 0 ? params.suiUsd : 0;
  const quoteTargets: ReadonlyArray<{ sym: 'SUI' | 'USDC'; coinType: string; dec: number; usd: number }> = [
    { sym: 'SUI', coinType: SUI_NORM, dec: 9, usd: suiUsd },
    { sym: 'USDC', coinType: USDC_MAINNET, dec: 6, usd: 1 },
  ];

  const found: DirectPoolXrayEntry[] = [];

  const queries: Array<{ protocolId: DexProtocolId; dex: string; quote: (typeof quoteTargets)[number]; fullType: string; tokenFirst: boolean }> = [];
  for (const proto of POOL_STRUCT_SPECS) {
    for (const q of quoteTargets) {
      if (coinFull.toLowerCase() === q.coinType.toLowerCase()) continue;
      if (proto.thirdTypeArgs && proto.thirdTypeArgs.length > 0) {
        for (const feeType of proto.thirdTypeArgs) {
          queries.push({ protocolId: proto.id, dex: proto.dex, quote: q, fullType: `${proto.structType}<${coinFull}, ${q.coinType}, ${feeType}>`, tokenFirst: true });
          queries.push({ protocolId: proto.id, dex: proto.dex, quote: q, fullType: `${proto.structType}<${q.coinType}, ${coinFull}, ${feeType}>`, tokenFirst: false });
        }
      } else {
        queries.push({ protocolId: proto.id, dex: proto.dex, quote: q, fullType: `${proto.structType}<${coinFull}, ${q.coinType}>`, tokenFirst: true });
        queries.push({ protocolId: proto.id, dex: proto.dex, quote: q, fullType: `${proto.structType}<${q.coinType}, ${coinFull}>`, tokenFirst: false });
      }
    }
  }

  try {
    // Batch into <=2 aliased GraphQL POSTs (each strictly <=14 aliases, inside Worker's <=16 alias cap!)
    // Covers Cetus, Bluefin, Momentum mmt_v3, AND Turbos 3-arg canonical fee tiers (100/500/3000/10000 bps).
    type PoolNode = {
      address?: string;
      asMoveObject?: {
        contents?: {
          json?: RawDirectPoolJson;
        };
      };
    };

    const chunkSize = Math.ceil(queries.length / 2) || 1;
    const batches: Array<typeof queries> = [];
    for (let i = 0; i < queries.length; i += Math.min(14, chunkSize)) {
      batches.push(queries.slice(i, i + Math.min(14, chunkSize)));
    }

    const batchResults = await Promise.all(
      batches.map(async (batch) => {
        const varDecls = batch.map((_, i) => `$t${i}: String!`).join(', ');
        const aliasFields = batch
          .map(
            (_, i) =>
              `p${i}: objects(first: 5, filter: { type: $t${i} }) { nodes { address asMoveObject { contents { json } } } }`,
          )
          .join('\n');
        const vars: Record<string, unknown> = {};
        batch.forEach((item, i) => {
          vars[`t${i}`] = item.fullType;
        });
        const res = await sharedSuiTransport.graphql<Record<string, { nodes?: PoolNode[] } | undefined>>(
          network,
          `query DirectPoolsBatch(${varDecls}) {\n${aliasFields}\n}`,
          vars,
          { timeoutMs: 7000, maxRetries: 1 },
        );
        return batch.map((item, i) => ({
          item,
          nodes: res.data?.[`p${i}`]?.nodes ?? [],
        }));
      }),
    );

    const responses = batchResults.flat();

    const seenIds = new Set<string>();
    for (const { item, nodes } of responses) {
      for (const n of nodes) {
        const poolId = n.address;
        const j = n.asMoveObject?.contents?.json;
        if (!poolId || !j || seenIds.has(poolId.toLowerCase())) continue;
        seenIds.add(poolId.toLowerCase());

        const parsed = parseDirectPoolStruct({
          poolId,
          dex: item.dex,
          protocolId: item.protocolId,
          json: j,
          tokenDecimals: params.decimals,
          quoteSymbol: item.quote.sym,
          quoteDecimals: item.quote.dec,
          quoteUsd: item.quote.usd,
          tokenFirst: item.tokenFirst,
        });
        if (parsed) found.push(parsed);
      }
    }

    found.sort((a, b) => b.quoteReserveUsd - a.quoteReserveUsd || b.quoteReserve - a.quoteReserve);
    const activePools = found.filter(
      (p) => p.lifecycleState === 'ACTIVE_TRADABLE' || p.lifecycleState === 'ACTIVE_LOW_LIQUIDITY',
    );
    const totalRealQuoteUsd = activePools.reduce((acc, p) => acc + p.quoteReserveUsd, 0);
    const totalPaperTokenUsd = activePools.reduce((acc, p) => acc + p.paperTokenSideUsd, 0);

    // Fetch direct on-chain recent tx activity on the biggest active pool (or top found pool if none active)
    const recentOnChainSwaps: DirectPoolSwapRow[] = [];
    const txTarget = activePools[0] ?? found[0];
    if (txTarget) {
      const top = txTarget;
      try {
        const txRes = await sharedSuiTransport.graphql<{
          transactions?: {
            nodes?: Array<{
              digest?: string;
              sender?: { address?: string };
              effects?: {
                timestamp?: string;
                balanceChanges?: {
                  nodes?: Array<{ owner?: { address?: string }; coinType?: { repr?: string }; amount?: string }>;
                };
              };
            }>;
          };
        }>(
          network,
          `query DirectPoolTx($obj: SuiAddress!) {
            transactions(last: 12, filter: { affectedObject: $obj }) {
              nodes {
                digest
                sender { address }
                effects {
                  timestamp
                  balanceChanges(first: 8) {
                    nodes {
                      owner { address }
                      coinType { repr }
                      amount
                    }
                  }
                }
              }
            }
          }`,
          { obj: top.poolId },
          { timeoutMs: 5000, maxRetries: 0 },
        );
        const quoteLower = top.quoteSymbol === 'SUI' ? '::sui::sui' : '::usdc::usdc';
        const qDec = top.quoteSymbol === 'SUI' ? 9 : 6;
        for (const tx of txRes.data?.transactions?.nodes ?? []) {
          if (!tx.digest) continue;
          const sender = tx.sender?.address ?? '';
          const matchBc = (tx.effects?.balanceChanges?.nodes ?? []).find(
            (b) =>
              b.owner?.address?.toLowerCase() === sender.toLowerCase() &&
              (b.coinType?.repr ?? '').toLowerCase().endsWith(quoteLower),
          );
          const deltaQuote = matchBc ? Number(matchBc.amount ?? 0) / Math.pow(10, qDec) : 0;
          recentOnChainSwaps.push({
            digest: tx.digest,
            sender,
            timestampIso: tx.effects?.timestamp ?? '',
            deltaQuote,
            quoteSymbol: top.quoteSymbol,
          });
        }
        recentOnChainSwaps.reverse();
      } catch {
        // non-fatal
      }
    }

    const overallVerdict = computeDirectPoolsOverallVerdict(found, suiUsd);

    return {
      live: true,
      network,
      coinType: coinFull,
      suiUsdUsed: suiUsd,
      poolsFound: found.length,
      totalRealQuoteUsd,
      totalPaperTokenUsd,
      overallVerdict,
      pools: found.slice(0, 8),
      recentOnChainSwaps,
    };
  } catch {
    return {
      live: false,
      network,
      coinType: coinFull,
      suiUsdUsed: suiUsd,
      poolsFound: 0,
      totalRealQuoteUsd: 0,
      totalPaperTokenUsd: 0,
      overallVerdict: 'NO_DIRECT_POOL',
      pools: [],
      recentOnChainSwaps: [],
    };
  }
}

export function computeDirectPoolsOverallVerdict(
  pools: readonly DirectPoolXrayEntry[],
  suiUsd: number,
): DirectPoolXrayReport['overallVerdict'] {
  if (pools.length === 0) return 'NO_DIRECT_POOL';

  const activePools = pools.filter(
    (p) => p.lifecycleState === 'ACTIVE_TRADABLE' || p.lifecycleState === 'ACTIVE_LOW_LIQUIDITY',
  );
  if (activePools.length === 0) {
    if (pools.every((p) => p.lifecycleState === 'ZERO_LIQUIDITY')) return 'ZERO_LIQUIDITY';
    if (pools.every((p) => p.lifecycleState === 'UNKNOWN_UNVERIFIED') && suiUsd <= 0) {
      return 'UNVERIFIED_ORACLE_UNAVAILABLE';
    }
    return 'PAUSED_OR_DEPRECATED_ONLY';
  }

  const totalRealQuoteUsd = activePools.reduce((acc, p) => acc + p.quoteReserveUsd, 0);
  const totalPaperTokenUsd = activePools.reduce((acc, p) => acc + p.paperTokenSideUsd, 0);
  if (suiUsd <= 0 && activePools.every((p) => p.quoteSymbol === 'SUI')) {
    return 'UNVERIFIED_ORACLE_UNAVAILABLE';
  }

  const cashRatio = totalRealQuoteUsd / Math.max(1, totalRealQuoteUsd + totalPaperTokenUsd);
  const topActive = [...activePools].sort((a, b) => b.quoteReserveUsd - a.quoteReserveUsd)[0];
  if (
    (topActive && topActive.riskVerdict === 'SINGLE_LP_RUG_RISK') ||
    (totalRealQuoteUsd + totalPaperTokenUsd > 0 && cashRatio < 0.15)
  ) {
    return 'FAKE_DEPTH_RISK';
  }
  if (totalRealQuoteUsd < 2500 || cashRatio < 0.3) return 'THIN_DEPTH';
  return 'REAL_DEPTH';
}
