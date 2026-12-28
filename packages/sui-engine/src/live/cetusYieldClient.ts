/**
 * Keyless Cetus CLMM Yield Truth Client & Exact Active-L Simulator (`cetusYieldClient.ts`).
 *
 * Uses zero extra npm SDKs — consumes the live keyless Cetus `stats_pools` feed
 * (via Worker coalesced proxy `/api/edge/intel/cetus-pools` with direct CORS fallback).
 *
 * Key data-integrity invariants:
 *   - `apr.fee_apr_24h` and `total_apr` are decimal ratios (`0.4757` => `47.57%`).
 *   - `rewarder_apr[]` elements (always length 5) are ALREADY percentage strings (`"18.72%"` => `18.72%`).
 *   - Missing or invalid fields remain `null` (never coerced to `0`).
 *   - `simulateClmmRangeVsHold` uses exact concentrated-liquidity math:
 *       * `concentrationFactor` is shown STRICTLY vs. a hypothetical full-range position.
 *       * Fee estimates use instantaneous active-liquidity share `myL / (poolL + myL) * fee24hUsd * days`
 *         labeled `INSTANTANEOUS_ACTIVE_L_ESTIMATE` (never naive `fee_apr_24h * concentrationFactor`).
 */

export type CetusPoolSortMode = 'incentivized' | 'top_tvl' | 'top_vol';

export interface CetusRewardCoinInfo {
  readonly coinType: string;
  readonly symbol: string;
  readonly aprPct: number;
  readonly activeEmission: boolean;
}

export interface CetusYieldPoolRow {
  readonly poolAddress: string;
  readonly symbol: string;
  readonly name: string;
  readonly feeTierPct: number | null;
  readonly tickSpacing: number | null;
  readonly coinA: {
    readonly address: string;
    readonly symbol: string;
    readonly decimals: number;
    readonly balanceHuman: string | null;
    readonly logoUrl: string | null;
    readonly isTrusted: boolean;
  };
  readonly coinB: {
    readonly address: string;
    readonly symbol: string;
    readonly decimals: number;
    readonly balanceHuman: string | null;
    readonly logoUrl: string | null;
    readonly isTrusted: boolean;
  };
  readonly tvlUsd: number | null;
  readonly volume24hUsd: number | null;
  readonly fee24hUsd: number | null;
  readonly price: number | null;
  readonly currentSqrtPriceRaw: string | null;
  readonly activeLiquidityRaw: string | null;
  readonly isPaused: boolean;
  readonly hasVault: boolean;
  readonly vaultCount: number;
  readonly feeAprPct: number | null;
  readonly rewardAprPct: number | null;
  readonly totalAprPct: number | null;
  readonly feeSharePct: number | null;
  readonly rewardSharePct: number | null;
  readonly rewardHeavy: boolean;
  readonly aprReconciled: boolean;
  readonly activeRewards: readonly CetusRewardCoinInfo[];
}

export interface CetusYieldSnapshot {
  readonly pools: readonly CetusYieldPoolRow[];
  readonly totalReported: number;
  readonly source: 'edge_cached' | 'cetus_direct';
  readonly stale: boolean;
  readonly asOfIso: string | null;
  readonly fetchedAtMs: number;
}

function parseFinite(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const cleaned = typeof raw === 'string' ? raw.trim().replace(/%$/, '') : raw;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function extractRewardCoinType(entry: Record<string, unknown>): string | null {
  const fields = entry.fields as Record<string, unknown> | undefined;
  const rc = fields?.reward_coin as Record<string, unknown> | undefined;
  // Live Cetus GraphQL/stats shape uses capitalized `Fields.Name`, guard lowercase too
  const name =
    (rc?.Fields as Record<string, unknown> | undefined)?.Name ??
    (rc?.fields as Record<string, unknown> | undefined)?.name ??
    rc?.name;
  if (typeof name !== 'string' || !name.includes('::')) return null;
  return name.startsWith('0x') ? name : `0x${name}`;
}

function sqrtPriceX64ToHumanPrice(
  sqrtPriceRaw: string | null,
  decimalsA: number,
  decimalsB: number,
): number | null {
  if (!sqrtPriceRaw || !/^\d+$/.test(sqrtPriceRaw)) return null;
  if (!Number.isInteger(decimalsA) || !Number.isInteger(decimalsB)) return null;
  const s = Number(sqrtPriceRaw) / Math.pow(2, 64);
  if (!Number.isFinite(s) || s <= 0) return null;
  const p = s * s * Math.pow(10, decimalsA - decimalsB);
  return Number.isFinite(p) && p > 0 ? p : null;
}

function symbolFromCoinType(ct: string): string {
  const parts = ct.split('::');
  return (parts[parts.length - 1] ?? 'REWARD').toUpperCase();
}

export function parseCetusStatsPoolsPayload(
  raw: unknown,
  meta?: { source?: 'edge_cached' | 'cetus_direct'; stale?: boolean; asOfIso?: string | null },
): CetusYieldSnapshot {
  const rec = raw as {
    data?: { total?: unknown; lp_list?: unknown[] };
  } | null;
  const list = Array.isArray(rec?.data?.lp_list) ? rec!.data!.lp_list : [];
  const totalReported = parseFinite(rec?.data?.total) ?? list.length;
  const pools: CetusYieldPoolRow[] = [];

  for (const itemRaw of list) {
    if (!itemRaw || typeof itemRaw !== 'object') continue;
    const item = itemRaw as Record<string, unknown>;
    if (item.is_closed === true) continue;

    const poolAddress = typeof item.address === 'string' ? item.address.trim() : '';
    if (!poolAddress) continue;

    const coinARaw = (item.coin_a ?? {}) as Record<string, unknown>;
    const coinBRaw = (item.coin_b ?? {}) as Record<string, unknown>;
    const objRaw = (item.object ?? {}) as Record<string, unknown>;
    const aprRaw = (item.apr ?? {}) as Record<string, unknown>;

    const feeAprDec = parseFinite(aprRaw.fee_apr_24h);
    const feeAprPct = feeAprDec !== null && feeAprDec >= 0 ? Number((feeAprDec * 100).toFixed(4)) : null;

    // Parse all 5 rewarder_apr slots (percentage strings like "18.717%")
    const rewardArr = Array.isArray(item.rewarder_apr) ? item.rewarder_apr : [];
    const rewarderMgr = objRaw.rewarder_manager as { fields?: { rewarders?: unknown[] } } | undefined;
    const rewarderMeta = Array.isArray(rewarderMgr?.fields?.rewarders) ? rewarderMgr!.fields!.rewarders : [];

    let rewardSumPct = 0;
    let sawRewardSlot = false;
    const activeRewards: CetusRewardCoinInfo[] = [];

    for (let i = 0; i < Math.max(rewardArr.length, 5); i += 1) {
      const slotPct = parseFinite(rewardArr[i]);
      const rm = rewarderMeta[i] && typeof rewarderMeta[i] === 'object'
        ? (rewarderMeta[i] as Record<string, unknown>)
        : null;
      const coinType = rm ? extractRewardCoinType(rm) : null;
      const emissions = rm
        ? String((rm.fields as Record<string, unknown> | undefined)?.emissions_per_second ?? '0')
        : '0';
      const activeEmission = emissions !== '0' && emissions !== '';
      if (slotPct !== null && slotPct > 0) {
        sawRewardSlot = true;
        rewardSumPct += slotPct;
        if (coinType) {
          activeRewards.push({
            coinType,
            symbol: symbolFromCoinType(coinType),
            aprPct: Number(slotPct.toFixed(4)),
            activeEmission,
          });
        }
      }
    }

    const rewardAprPct = sawRewardSlot ? Number(rewardSumPct.toFixed(4)) : 0;
    const totalAprDec = parseFinite(item.total_apr);
    const reportedTotalPct = totalAprDec !== null && totalAprDec >= 0 ? Number((totalAprDec * 100).toFixed(4)) : null;
    const computedSumPct = feeAprPct !== null ? Number((feeAprPct + rewardAprPct).toFixed(4)) : null;
    const totalAprPct = reportedTotalPct ?? computedSumPct;
    const aprReconciled =
      reportedTotalPct !== null && computedSumPct !== null
        ? Math.abs(reportedTotalPct - computedSumPct) <= Math.max(0.5, reportedTotalPct * 0.05)
        : false;

    const denom = totalAprPct !== null && totalAprPct > 0
      ? totalAprPct
      : computedSumPct !== null && computedSumPct > 0
        ? computedSumPct
        : null;
    const feeSharePct =
      denom !== null && feeAprPct !== null
        ? Number(Math.max(0, Math.min(100, (feeAprPct / denom) * 100)).toFixed(1))
        : null;
    const rewardSharePct =
      denom !== null
        ? Number(Math.max(0, Math.min(100, (rewardAprPct / denom) * 100)).toFixed(1))
        : null;

    const vaultsArr = Array.isArray(item.vaults) ? item.vaults : [];
    const hasVault = Boolean(item.is_vaults) && vaultsArr.length > 0;

    const decA = parseFinite(coinARaw.decimals);
    const decB = parseFinite(coinBRaw.decimals);
    const resolvedDecA = decA !== null && Number.isInteger(decA) ? decA : 9;
    const resolvedDecB = decB !== null && Number.isInteger(decB) ? decB : 9;
    const sqrtRaw = typeof objRaw.current_sqrt_price === 'string' ? objRaw.current_sqrt_price : null;
    // Derive exact on-chain pool spot price (`coinB` per `1 coinA`) from `current_sqrt_price`,
    // because Cetus `stats_pools.price` can be wildly skewed (e.g. `USDC-USDsui = 66.51` vs exact `1.000008`!).
    const derivedPrice = sqrtPriceX64ToHumanPrice(sqrtRaw, resolvedDecA, resolvedDecB);

    pools.push({
      poolAddress,
      symbol: typeof item.symbol === 'string' ? item.symbol : `${String(coinARaw.symbol ?? 'A')}-${String(coinBRaw.symbol ?? 'B')}`,
      name: typeof item.name === 'string' ? item.name : '',
      feeTierPct: parseFinite(item.fee),
      tickSpacing: parseFinite(item.tick_spacing) ?? parseFinite(objRaw.tick_spacing),
      coinA: {
        address: typeof coinARaw.address === 'string' ? coinARaw.address : String(item.coin_a_address ?? ''),
        symbol: typeof coinARaw.symbol === 'string' ? coinARaw.symbol : 'A',
        decimals: resolvedDecA,
        balanceHuman: typeof coinARaw.balance === 'string' ? coinARaw.balance : null,
        logoUrl: typeof coinARaw.logo_url === 'string' && coinARaw.logo_url.startsWith('https://') ? coinARaw.logo_url : null,
        isTrusted: Boolean(coinARaw.is_trusted),
      },
      coinB: {
        address: typeof coinBRaw.address === 'string' ? coinBRaw.address : String(item.coin_b_address ?? ''),
        symbol: typeof coinBRaw.symbol === 'string' ? coinBRaw.symbol : 'B',
        decimals: resolvedDecB,
        balanceHuman: typeof coinBRaw.balance === 'string' ? coinBRaw.balance : null,
        logoUrl: typeof coinBRaw.logo_url === 'string' && coinBRaw.logo_url.startsWith('https://') ? coinBRaw.logo_url : null,
        isTrusted: Boolean(coinBRaw.is_trusted),
      },
      tvlUsd: parseFinite(item.pure_tvl_in_usd),
      volume24hUsd: parseFinite(item.vol_in_usd_24h),
      fee24hUsd: parseFinite(item.fee_24_h),
      price: derivedPrice ?? parseFinite(item.price),
      currentSqrtPriceRaw: sqrtRaw,
      activeLiquidityRaw:
        typeof objRaw.liquidity === 'string' || typeof objRaw.liquidity === 'number'
          ? String(objRaw.liquidity)
          : null,
      isPaused: Boolean(objRaw.is_pause),
      hasVault,
      vaultCount: vaultsArr.length,
      feeAprPct,
      rewardAprPct,
      totalAprPct,
      feeSharePct,
      rewardSharePct,
      rewardHeavy: rewardSharePct !== null && rewardSharePct > 50,
      aprReconciled,
      activeRewards,
    });
  }

  return {
    pools,
    totalReported,
    source: meta?.source ?? 'cetus_direct',
    stale: Boolean(meta?.stale),
    asOfIso: meta?.asOfIso ?? null,
    fetchedAtMs: Date.now(),
  };
}

export async function fetchCetusYieldPoolsLive(opts?: {
  mode?: CetusPoolSortMode;
  limit?: number;
  signal?: AbortSignal;
}): Promise<CetusYieldSnapshot> {
  const mode: CetusPoolSortMode = opts?.mode ?? 'incentivized';
  const limit = Math.max(1, Math.min(100, Math.round(opts?.limit ?? (mode === 'incentivized' ? 25 : 60))));

  // 1. Primary: Cloudflare Worker coalesced 120s cache proxy (protects against rate limits)
  if (typeof window !== 'undefined') {
    try {
      const edgeRes = await fetch(
        `/api/edge/intel/cetus-pools?mode=${encodeURIComponent(mode)}&limit=${limit}`,
        { headers: { Accept: 'application/json' }, signal: opts?.signal },
      );
      if (edgeRes.ok) {
        const json = (await edgeRes.json()) as unknown;
        return parseCetusStatsPoolsPayload(json, {
          source: 'edge_cached',
          stale: edgeRes.headers.get('X-Glacier-Stale') === '1',
          asOfIso: edgeRes.headers.get('X-Glacier-As-Of'),
        });
      }
    } catch {
      // Static local Vite dev without Worker falls through cleanly below
    }
  }

  // 2. Direct keyless Cetus CORS endpoint (note: `-vol` works; `-vol_in_usd_24h` returns HTTP 402 Parameter error!)
  const hasMining = mode === 'incentivized' ? 'true' : 'false';
  const orderBy = mode === 'top_vol' ? '-vol' : '-tvl';
  const url = `https://api-sui.cetus.zone/v2/sui/stats_pools?is_vaults=false&display_all_pools=false&has_mining=${hasMining}&order_by=${orderBy}&limit=${limit}&offset=0`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: opts?.signal,
  });
  if (!res.ok) throw new Error(`Cetus stats_pools HTTP ${res.status}`);
  const json = (await res.json()) as unknown;
  return parseCetusStatsPoolsPayload(json, {
    source: 'cetus_direct',
    stale: false,
    asOfIso: new Date().toISOString(),
  });
}

// =====================================================================
// Exact Concentrated-Liquidity (CLMM) Range vs. HOLD Simulator Math
// =====================================================================

export interface ClmmSimInput {
  readonly depositUsd: number;
  readonly spotPrice: number; // quote (B) per 1 base (A)
  readonly lowerPrice: number;
  readonly upperPrice: number;
  readonly targetPrice: number;
  readonly days?: number;
  readonly fee24hUsd?: number | null;
  readonly poolActiveLiquidityRaw?: string | null;
  readonly currentSqrtPriceRaw?: string | null;
  readonly decimalsA?: number;
  readonly decimalsB?: number;
  /** USD price of 1 unit of quote token (B). Needed for active-L fee share estimation. */
  readonly quoteUsdPrice?: number | null;
}

export interface ClmmSimResult {
  readonly valid: boolean;
  readonly initialState: 'in_range' | 'all_base' | 'all_quote';
  readonly targetStatus: 'IN_RANGE' | 'BELOW_RANGE' | 'ABOVE_RANGE';
  readonly lpValueUsd: number;
  readonly holdValueUsd: number;
  readonly ilUsd: number;
  readonly ilPct: number;
  readonly baseAmount0: number;
  readonly quoteAmount0: number;
  readonly baseAmount1: number;
  readonly quoteAmount1: number;
  /** Capital efficiency multiplier STRICTLY vs. a hypothetical full-range position (NOT an APR multiplier!). */
  readonly concentrationFactorVsFullRange: number;
  /** Active-L pool share in [0, 1) when pool raw liquidity & quote USD price are known. */
  readonly activeLiquiditySharePct: number | null;
  /** Honest instantaneous fee estimate (`myL / (poolL + myL) * fee24h * days`) — null when inputs missing. */
  readonly estFeeUsd: number | null;
  readonly feeMethod: 'INSTANTANEOUS_ACTIVE_L_ESTIMATE' | 'UNAVAILABLE';
  readonly netVsHoldUsd: number;
}

const STABLE_SYMBOLS = new Set(['USDC', 'USDT', 'USDY', 'USDSUI', 'AUSD', 'BUCK', 'SUIUSDE']);

export function resolveQuoteUsdPriceHint(pool: CetusYieldPoolRow, suiUsdHint?: number | null): number | null {
  const symA = pool.coinA.symbol.toUpperCase();
  const symB = pool.coinB.symbol.toUpperCase();
  if (STABLE_SYMBOLS.has(symB)) return 1;
  if (STABLE_SYMBOLS.has(symA) && pool.price && pool.price > 0) return 1 / pool.price;
  if (symB === 'SUI' && suiUsdHint && suiUsdHint > 0) return suiUsdHint;
  if (symA === 'SUI' && suiUsdHint && suiUsdHint > 0 && pool.price && pool.price > 0) return suiUsdHint / pool.price;
  return null;
}

export function simulateClmmRangeVsHold(input: ClmmSimInput): ClmmSimResult {
  const { depositUsd, spotPrice, lowerPrice, upperPrice, targetPrice } = input;
  const days = Math.max(0, Number.isFinite(input.days ?? 30) ? (input.days ?? 30) : 30);

  if (
    !(depositUsd > 0) ||
    !(spotPrice > 0) ||
    !(lowerPrice > 0) ||
    !(upperPrice > lowerPrice) ||
    !(targetPrice > 0)
  ) {
    return {
      valid: false,
      initialState: 'in_range',
      targetStatus: 'IN_RANGE',
      lpValueUsd: 0,
      holdValueUsd: 0,
      ilUsd: 0,
      ilPct: 0,
      baseAmount0: 0,
      quoteAmount0: 0,
      baseAmount1: 0,
      quoteAmount1: 0,
      concentrationFactorVsFullRange: 1,
      activeLiquiditySharePct: null,
      estFeeUsd: null,
      feeMethod: 'UNAVAILABLE',
      netVsHoldUsd: 0,
    };
  }

  // Work in quote-token units (P = quote per base); scale final USD by quoteUsd (or treat quote=1 unit if purely relative)
  const unitScale = input.quoteUsdPrice && input.quoteUsdPrice > 0 ? input.quoteUsdPrice : 1;
  const V0 = depositUsd / unitScale;
  const s0 = Math.sqrt(spotPrice);
  const sa = Math.sqrt(lowerPrice);
  const sb = Math.sqrt(upperPrice);
  const s1 = Math.sqrt(targetPrice);

  let initialState: ClmmSimResult['initialState'] = 'in_range';
  let L = 0;
  let x0 = 0;
  let y0 = 0;

  if (spotPrice <= lowerPrice) {
    initialState = 'all_base';
    x0 = V0 / spotPrice;
    y0 = 0;
    L = x0 / (1 / sa - 1 / sb);
  } else if (spotPrice >= upperPrice) {
    initialState = 'all_quote';
    x0 = 0;
    y0 = V0;
    L = y0 / (sb - sa);
  } else {
    initialState = 'in_range';
    const denom = 2 * s0 - sa - spotPrice / sb;
    L = denom > 0 ? V0 / denom : 0;
    x0 = L * (1 / s0 - 1 / sb);
    y0 = L * (s0 - sa);
  }

  const sc = Math.max(sa, Math.min(sb, s1));
  const x1 = L * (1 / sc - 1 / sb);
  const y1 = L * (sc - sa);

  const lpValueUsd = (x1 * targetPrice + y1) * unitScale;
  const holdValueUsd = (x0 * targetPrice + y0) * unitScale;
  const ilUsd = lpValueUsd - holdValueUsd;
  const ilPct = holdValueUsd > 0 ? (lpValueUsd / holdValueUsd - 1) * 100 : 0;

  const targetStatus: ClmmSimResult['targetStatus'] =
    targetPrice < lowerPrice
      ? 'BELOW_RANGE'
      : targetPrice > upperPrice
        ? 'ABOVE_RANGE'
        : 'IN_RANGE';

  // Capital efficiency strictly relative to a hypothetical full-range position (0, infinity)
  const fullRangeDenom = 2 * s0;
  const activeDenom = 2 * s0 - sa - spotPrice / sb;
  const concentrationFactorVsFullRange =
    initialState === 'in_range' && activeDenom > 0
      ? Number(Math.max(1, fullRangeDenom / activeDenom).toFixed(2))
      : 1;

  // Honest instantaneous active-liquidity share fee estimate (zero 170x naive APR multiplication!)
  let activeLiquiditySharePct: number | null = null;
  let estFeeUsd: number | null = null;
  let feeMethod: ClmmSimResult['feeMethod'] = 'UNAVAILABLE';

  const poolL = Number(input.poolActiveLiquidityRaw ?? '');
  const fee24h = input.fee24hUsd ?? null;
  const quoteUsd = input.quoteUsdPrice ?? null;
  if (
    Number.isFinite(poolL) &&
    poolL > 0 &&
    fee24h !== null &&
    fee24h >= 0 &&
    quoteUsd !== null &&
    quoteUsd > 0 &&
    Number.isInteger(input.decimalsA) &&
    Number.isInteger(input.decimalsB) &&
    input.currentSqrtPriceRaw
  ) {
    // Convert human liquidity L into raw base/quote units matching Cetus `object.liquidity`
    // In Uniswap v3 / Cetus: raw_L = human_L * sqrt(10^(decA + decB))
    const rawScale = Math.sqrt(10 ** ((input.decimalsA ?? 9) + (input.decimalsB ?? 9)));
    const myRawL = L * rawScale;
    if (Number.isFinite(myRawL) && myRawL > 0) {
      const share = myRawL / (poolL + myRawL);
      activeLiquiditySharePct = Number((share * 100).toFixed(4));
      feeMethod = 'INSTANTANEOUS_ACTIVE_L_ESTIMATE';
      estFeeUsd =
        targetStatus === 'IN_RANGE' && initialState === 'in_range'
          ? Number((fee24h * share * days).toFixed(2))
          : 0;
    }
  }

  return {
    valid: true,
    initialState,
    targetStatus,
    lpValueUsd: Number(lpValueUsd.toFixed(2)),
    holdValueUsd: Number(holdValueUsd.toFixed(2)),
    ilUsd: Number(ilUsd.toFixed(2)),
    ilPct: Number(ilPct.toFixed(2)),
    baseAmount0: x0,
    quoteAmount0: y0,
    baseAmount1: x1,
    quoteAmount1: y1,
    concentrationFactorVsFullRange,
    activeLiquiditySharePct,
    estFeeUsd,
    feeMethod,
    netVsHoldUsd: Number((lpValueUsd + (estFeeUsd ?? 0) - holdValueUsd).toFixed(2)),
  };
}
