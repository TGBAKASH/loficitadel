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

export type QuoteUsdPriceSource =
  | 'external_mark'
  | 'sui_hint'
  | 'trusted_stable_par_fallback'
  | 'unanchored';

export interface QuoteUsdResolution {
  readonly priceUsd: number | null;
  readonly priceSource: QuoteUsdPriceSource;
}

export interface ClmmSimInput {
  readonly depositUsd: number;
  readonly spotPrice: number; // quote (B) per 1 base (A)
  readonly lowerPrice: number;
  readonly upperPrice: number;
  readonly targetPrice: number;
  readonly days?: number;
  readonly fee24hUsd?: number | null;
  readonly poolActiveLiquidityRaw?: string | null;
  readonly existingPositionLiquidityRaw?: string | null;
  readonly currentSqrtPriceRaw?: string | null;
  readonly decimalsA?: number;
  readonly decimalsB?: number;
  readonly tickSpacing?: number | null;
  readonly isPaused?: boolean;
  /** USD price of 1 unit of quote token (B). Needed for USD outputs and active-L fee share estimation. */
  readonly quoteUsdPrice?: number | null;
  readonly priceSource?: QuoteUsdPriceSource;
}

export interface ClmmSimResult {
  readonly valid: boolean;
  readonly initialState: 'in_range' | 'all_base' | 'all_quote';
  readonly targetStatus: 'IN_RANGE' | 'BELOW_RANGE' | 'ABOVE_RANGE';
  readonly usdAnchored: boolean;
  readonly priceSource: QuoteUsdPriceSource;
  readonly lpValueUsd: number | null;
  readonly holdValueUsd: number | null;
  readonly ilUsd: number | null;
  readonly lpValueQuote: number;
  readonly holdValueQuote: number;
  readonly ilQuote: number;
  readonly ilPct: number;
  readonly baseAmount0: number;
  readonly quoteAmount0: number;
  readonly baseAmount1: number;
  readonly quoteAmount1: number;
  readonly effectiveLowerPrice: number;
  readonly effectiveUpperPrice: number;
  readonly alignedTickLower: number | null;
  readonly alignedTickUpper: number | null;
  /** Linear spot-to-target path fraction spent inside [effectiveLowerPrice, effectiveUpperPrice] (0..100). */
  readonly inRangePct: number;
  /** Capital efficiency multiplier STRICTLY vs. a hypothetical full-range position (NOT an APR multiplier!). */
  readonly concentrationFactorVsFullRange: number;
  /** Active-L pool share in [0, 100] when pool raw liquidity & quote USD price are known. */
  readonly activeLiquiditySharePct: number | null;
  /** Honest instantaneous fee estimate (`myL / (others + myL) * fee24h * days * inRangeFraction`) — null when inputs missing. */
  readonly estFeeUsd: number | null;
  readonly feeMethod: 'INSTANTANEOUS_ACTIVE_L_ESTIMATE' | 'POOL_PAUSED' | 'UNAVAILABLE';
  readonly netVsHoldUsd: number | null;
}

const MIN_CLMM_TICK = -443636;
const MAX_CLMM_TICK = 443636;
const LN_1_0001 = Math.log(1.0001);

const CANONICAL_SUI_COIN_TYPE =
  '0x0000000000000000000000000000000000000000000000000000000000000002::sui::sui';

/**
 * Strictly verified Mainnet USD stablecoin types already pinned in `protocolRegistry.ts`.
 * `USDY` is intentionally excluded because no canonical 64-hex address is verified in this repo.
 */
const TRUSTED_MAINNET_STABLE_COIN_TYPES: ReadonlySet<string> = new Set([
  // Circle Native CCTP USDC
  '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::usdc',
  // Wormhole Bridged WUSDC
  '0x5d4b302506645c37ff133b98c4b50a5ae14841659738d6d733d59d0d217a93bf::coin::coin',
  // Wormhole Bridged USDT
  '0xc060006111016b8a020ad5b33834984a437aaa7d3c74c18e09a95d48aceab08c::coin::coin',
  // Sui Native USDSUI
  '0x44f838219cf67b058f3b37907b655f226153c18e33dfcd0da559a844fea9b1c1::usdsui::usdsui',
  // Agora AUSD
  '0x2053d08c1e2bd02791056171aab0fd12bd7cd7efad2ab8f6b9c8902f14df2ff2::ausd::ausd',
  // Ethena SuiUSDe
  '0x41d587e5336f1c86cad50d38a7136db99333bb9bda91cea4ba69115defeb1402::sui_usde::sui_usde',
  // Bucket Protocol BUCK
  '0xce7ff77a83ea0cb6fd39bd8748e2ec89a3f41e8efdc3f4eb123e0ca37b184db2::buck::buck',
]);

function normalizeCanonicalCoinType(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '';
  let clean = raw.trim();
  if (!clean) return '';
  if (!clean.startsWith('0x') && !clean.startsWith('0X')) {
    if (/^[0-9a-fA-F]{64}::/.test(clean)) clean = `0x${clean}`;
    else return '';
  }
  const parts = clean.split('::');
  if (parts.length !== 3) return '';
  const pkgMatch = /^0[xX]([0-9a-fA-F]{1,64})$/.exec(parts[0]!);
  const mod = parts[1]!;
  const structName = parts[2]!;
  if (!pkgMatch || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(mod) || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(structName)) {
    return '';
  }
  return `0x${pkgMatch[1]!.toLowerCase().padStart(64, '0')}::${mod.toLowerCase()}::${structName.toLowerCase()}`;
}

function buildNormalizedUsdMarkMap(
  externalUsdByCoinType?: ReadonlyMap<string, number> | Readonly<Record<string, number>> | null,
): Map<string, number> {
  const out = new Map<string, number>();
  if (!externalUsdByCoinType) return out;
  const entries =
    externalUsdByCoinType instanceof Map
      ? externalUsdByCoinType.entries()
      : Object.entries(externalUsdByCoinType);
  for (const [rawKey, rawVal] of entries) {
    const norm = normalizeCanonicalCoinType(rawKey);
    if (!norm) continue;
    if (typeof rawVal === 'number' && Number.isFinite(rawVal) && rawVal > 0) {
      out.set(norm, rawVal);
    }
  }
  return out;
}

/**
 * Resolves the USD price of 1 unit of quote token (`coinB`) strictly by canonical
 * normalized 64-hex coin type — never matching bare ticker symbols like `"USDC"`.
 * Precedence: `external_mark` > `sui_hint` > `trusted_stable_par_fallback` (requires `isTrusted === true`) > `unanchored`.
 */
export function resolveQuoteUsdPriceHint(
  pool: CetusYieldPoolRow,
  suiUsdHint?: number | null,
  externalUsdByCoinType?: ReadonlyMap<string, number> | Readonly<Record<string, number>> | null,
): QuoteUsdResolution {
  const normA = normalizeCanonicalCoinType(pool.coinA.address);
  const normB = normalizeCanonicalCoinType(pool.coinB.address);
  const hasPoolPrice = typeof pool.price === 'number' && Number.isFinite(pool.price) && pool.price > 0;
  const marks = buildNormalizedUsdMarkMap(externalUsdByCoinType);

  // 1. Live external mark (overrides any $1 par fallback, e.g. depegged stablecoin at $0.92)
  const markB = normB ? marks.get(normB) : undefined;
  if (markB !== undefined) {
    return { priceUsd: markB, priceSource: 'external_mark' };
  }
  const markA = normA ? marks.get(normA) : undefined;
  if (markA !== undefined && hasPoolPrice) {
    const derived = markA / pool.price!;
    if (Number.isFinite(derived) && derived > 0) {
      return { priceUsd: derived, priceSource: 'external_mark' };
    }
  }

  // 2. Canonical SUI hint (`0x000...002::sui::sui` only — never bare symbol `'SUI'`)
  if (typeof suiUsdHint === 'number' && Number.isFinite(suiUsdHint) && suiUsdHint > 0) {
    if (normB === CANONICAL_SUI_COIN_TYPE) {
      return { priceUsd: suiUsdHint, priceSource: 'sui_hint' };
    }
    if (normA === CANONICAL_SUI_COIN_TYPE && hasPoolPrice) {
      const derived = suiUsdHint / pool.price!;
      if (Number.isFinite(derived) && derived > 0) {
        return { priceUsd: derived, priceSource: 'sui_hint' };
      }
    }
  }

  // 3. Trusted canonical stablecoin $1.00 par fallback (strictly requires BOTH allowlist match AND `isTrusted === true`)
  if (pool.coinB.isTrusted === true && normB && TRUSTED_MAINNET_STABLE_COIN_TYPES.has(normB)) {
    return { priceUsd: 1, priceSource: 'trusted_stable_par_fallback' };
  }
  if (pool.coinA.isTrusted === true && normA && TRUSTED_MAINNET_STABLE_COIN_TYPES.has(normA) && hasPoolPrice) {
    const derived = 1 / pool.price!;
    if (Number.isFinite(derived) && derived > 0) {
      return { priceUsd: derived, priceSource: 'trusted_stable_par_fallback' };
    }
  }

  return { priceUsd: null, priceSource: 'unanchored' };
}

/**
 * Fraction of the linear price segment `[start, end]` that lies inside the active
 * CLMM range `[lower, upper]` (half-open on stationary `start === end`).
 */
export function segmentInRange(
  start: number,
  end: number,
  lower: number,
  upper: number,
): number {
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    !Number.isFinite(lower) ||
    !Number.isFinite(upper) ||
    !(upper > lower)
  ) {
    return 0;
  }
  if (start === end) {
    return start >= lower && start < upper ? 1 : 0;
  }
  const segLo = Math.min(start, end);
  const segHi = Math.max(start, end);
  const overlap = Math.min(segHi, upper) - Math.max(segLo, lower);
  return Math.max(0, Math.min(1, overlap / Math.abs(end - start)));
}

function alignPriceBoundsToTicks(
  lowerPrice: number,
  upperPrice: number,
  decimalsA: number,
  decimalsB: number,
  tickSpacing: number,
): { lowerPrice: number; upperPrice: number; tickLower: number; tickUpper: number } | null {
  if (
    !Number.isInteger(tickSpacing) ||
    tickSpacing < 1 ||
    tickSpacing > MAX_CLMM_TICK ||
    !Number.isInteger(decimalsA) ||
    decimalsA < 0 ||
    decimalsA > 18 ||
    !Number.isInteger(decimalsB) ||
    decimalsB < 0 ||
    decimalsB > 18
  ) {
    return null;
  }
  const decScale = 10 ** (decimalsA - decimalsB);
  if (!Number.isFinite(decScale) || decScale <= 0) return null;
  const rawLow = Math.log(lowerPrice / decScale) / LN_1_0001;
  const rawHigh = Math.log(upperPrice / decScale) / LN_1_0001;
  if (!Number.isFinite(rawLow) || !Number.isFinite(rawHigh)) return null;

  const snapNearInt = (v: number) => (Math.abs(v - Math.round(v)) < 1e-9 ? Math.round(v) : v);
  const lowTick = Math.floor(snapNearInt(rawLow));
  const highTick = Math.ceil(snapNearInt(rawHigh));
  const minUsableTick = Math.ceil(MIN_CLMM_TICK / tickSpacing) * tickSpacing;
  const maxUsableTick = Math.floor(MAX_CLMM_TICK / tickSpacing) * tickSpacing;
  if (maxUsableTick <= minUsableTick) return null;

  let tickLower = Math.max(minUsableTick, Math.floor(lowTick / tickSpacing) * tickSpacing);
  let tickUpper = Math.min(maxUsableTick, Math.ceil(highTick / tickSpacing) * tickSpacing);
  if (tickUpper <= tickLower) {
    if (tickLower + tickSpacing <= maxUsableTick) tickUpper = tickLower + tickSpacing;
    else tickLower = Math.max(minUsableTick, tickUpper - tickSpacing);
  }
  if (tickUpper <= tickLower) return null;

  const alignedLower = Math.pow(1.0001, tickLower) * decScale;
  const alignedUpper = Math.pow(1.0001, tickUpper) * decScale;
  if (!Number.isFinite(alignedLower) || !Number.isFinite(alignedUpper) || !(alignedLower > 0) || !(alignedUpper > alignedLower)) {
    return null;
  }
  return {
    lowerPrice: alignedLower,
    upperPrice: alignedUpper,
    tickLower,
    tickUpper,
  };
}

const U128_MAX = (1n << 128n) - 1n;

function parseNonNegativeLiquidity(
  raw: string | null | undefined,
): { ok: true; value: number; exact?: bigint } | { ok: false } {
  if (typeof raw !== 'string') return { ok: false };
  const clean = raw.trim();
  if (!clean || clean.startsWith('-')) return { ok: false };
  if (/^\d+$/.test(clean)) {
    try {
      const bi = BigInt(clean);
      if (bi < 0n || bi > U128_MAX) return { ok: false };
      const num = Number(clean);
      if (!Number.isFinite(num) || num < 0) return { ok: false };
      return { ok: true, value: num, exact: bi };
    } catch {
      return { ok: false };
    }
  }
  const num = Number(clean);
  if (!Number.isFinite(num) || num < 0) return { ok: false };
  return { ok: true, value: num };
}

export function simulateClmmRangeVsHold(input: ClmmSimInput): ClmmSimResult {
  const { depositUsd, spotPrice, targetPrice } = input;
  const rawDays = input.days ?? 30;
  const validDays = Number.isFinite(rawDays) && rawDays >= 0;
  const usdAnchored =
    typeof input.quoteUsdPrice === 'number' &&
    Number.isFinite(input.quoteUsdPrice) &&
    input.quoteUsdPrice > 0;
  const priceSource: QuoteUsdPriceSource = usdAnchored
    ? (input.priceSource ?? 'external_mark')
    : 'unanchored';
  const invalidBase = (isPausedFlag: boolean): ClmmSimResult => ({
    valid: false,
    initialState: 'in_range',
    targetStatus: 'IN_RANGE',
    usdAnchored,
    priceSource,
    lpValueUsd: usdAnchored ? 0 : null,
    holdValueUsd: usdAnchored ? 0 : null,
    ilUsd: usdAnchored ? 0 : null,
    lpValueQuote: 0,
    holdValueQuote: 0,
    ilQuote: 0,
    ilPct: 0,
    baseAmount0: 0,
    quoteAmount0: 0,
    baseAmount1: 0,
    quoteAmount1: 0,
    effectiveLowerPrice: 0,
    effectiveUpperPrice: 0,
    alignedTickLower: null,
    alignedTickUpper: null,
    inRangePct: 0,
    concentrationFactorVsFullRange: 1,
    activeLiquiditySharePct: null,
    estFeeUsd: isPausedFlag ? 0 : null,
    feeMethod: isPausedFlag ? 'POOL_PAUSED' : 'UNAVAILABLE',
    netVsHoldUsd: usdAnchored ? 0 : null,
  });

  if (
    !validDays ||
    !Number.isFinite(depositUsd) ||
    !(depositUsd > 0) ||
    !Number.isFinite(spotPrice) ||
    !(spotPrice > 0) ||
    !Number.isFinite(input.lowerPrice) ||
    !(input.lowerPrice > 0) ||
    !Number.isFinite(input.upperPrice) ||
    !(input.upperPrice > input.lowerPrice) ||
    !Number.isFinite(targetPrice) ||
    !(targetPrice > 0)
  ) {
    return invalidBase(input.isPaused === true);
  }

  const aligned =
    input.tickSpacing !== undefined &&
    input.tickSpacing !== null &&
    input.decimalsA !== undefined &&
    input.decimalsB !== undefined
      ? alignPriceBoundsToTicks(
          input.lowerPrice,
          input.upperPrice,
          input.decimalsA,
          input.decimalsB,
          input.tickSpacing,
        )
      : null;

  const lowerPrice = aligned ? aligned.lowerPrice : input.lowerPrice;
  const upperPrice = aligned ? aligned.upperPrice : input.upperPrice;
  const days = rawDays;

  // Work strictly in quote-token units (`P = quote per base`); never silently fabricate a $1 anchor when unanchored.
  const unitScale = usdAnchored ? input.quoteUsdPrice! : 1;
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

  const lpValueQuote = x1 * targetPrice + y1;
  const holdValueQuote = x0 * targetPrice + y0;
  const ilQuote = lpValueQuote - holdValueQuote;
  const ilPct = holdValueQuote > 0 ? (lpValueQuote / holdValueQuote - 1) * 100 : 0;

  const lpValueUsd = usdAnchored ? Number((lpValueQuote * unitScale).toFixed(2)) : null;
  const holdValueUsd = usdAnchored ? Number((holdValueQuote * unitScale).toFixed(2)) : null;
  const ilUsd = usdAnchored ? Number((ilQuote * unitScale).toFixed(2)) : null;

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

  // Path-based linear overlap (`segmentInRange`) and paused-pool zero-flow guard
  const rawInRangeFraction =
    input.isPaused === true ? 0 : segmentInRange(spotPrice, targetPrice, lowerPrice, upperPrice);
  const inRangePct = Number((rawInRangeFraction * 100).toFixed(2));

  // Honest instantaneous active-liquidity share fee estimate (zero 170x naive APR multiplication!)
  let activeLiquiditySharePct: number | null = null;
  let estFeeUsd: number | null = null;
  let feeMethod: ClmmSimResult['feeMethod'] = 'UNAVAILABLE';

  if (input.isPaused === true) {
    feeMethod = 'POOL_PAUSED';
    estFeeUsd = 0;
  } else {
    const poolParsed = parseNonNegativeLiquidity(input.poolActiveLiquidityRaw);
    const fee24h = input.fee24hUsd;
    const validFee24h = typeof fee24h === 'number' && Number.isFinite(fee24h) && fee24h >= 0;
    const hasExisting =
      input.existingPositionLiquidityRaw !== undefined &&
      input.existingPositionLiquidityRaw !== null &&
      input.existingPositionLiquidityRaw.trim() !== '';
    const existingParsed = hasExisting ? parseNonNegativeLiquidity(input.existingPositionLiquidityRaw) : null;
    const validDecimals =
      Number.isInteger(input.decimalsA) &&
      (input.decimalsA ?? -1) >= 0 &&
      (input.decimalsA ?? 99) <= 18 &&
      Number.isInteger(input.decimalsB) &&
      (input.decimalsB ?? -1) >= 0 &&
      (input.decimalsB ?? 99) <= 18;
    const validSqrt =
      typeof input.currentSqrtPriceRaw === 'string' &&
      /^\d+$/.test(input.currentSqrtPriceRaw.trim()) &&
      BigInt(input.currentSqrtPriceRaw.trim()) > 0n;

    if (
      usdAnchored &&
      poolParsed.ok &&
      poolParsed.value > 0 &&
      validFee24h &&
      validDecimals &&
      validSqrt &&
      (!hasExisting || existingParsed?.ok)
    ) {
      let othersRawL: number | null = poolParsed.value;
      if (hasExisting && existingParsed?.ok) {
        if (poolParsed.exact !== undefined && existingParsed.exact !== undefined) {
          if (existingParsed.exact > poolParsed.exact) {
            othersRawL = null;
          } else {
            othersRawL = Number(poolParsed.exact - existingParsed.exact);
          }
        } else if (existingParsed.value > poolParsed.value) {
          othersRawL = null;
        } else {
          othersRawL = poolParsed.value - existingParsed.value;
        }
      }

      if (othersRawL !== null && Number.isFinite(othersRawL) && othersRawL >= 0) {
        // In Uniswap v3 / Cetus: raw_L = human_L * sqrt(10^(decA + decB))
        const rawScale = Math.sqrt(10 ** ((input.decimalsA ?? 9) + (input.decimalsB ?? 9)));
        const myRawL = L * rawScale;
        const denom = othersRawL + myRawL;
        if (Number.isFinite(myRawL) && myRawL > 0 && Number.isFinite(denom) && denom > 0) {
          const share = myRawL / denom;
          activeLiquiditySharePct = Number((share * 100).toFixed(4));
          feeMethod = 'INSTANTANEOUS_ACTIVE_L_ESTIMATE';
          estFeeUsd = Number((fee24h * share * days * rawInRangeFraction).toFixed(2));
        }
      }
    }
  }

  return {
    valid: true,
    initialState,
    targetStatus,
    usdAnchored,
    priceSource,
    lpValueUsd,
    holdValueUsd,
    ilUsd,
    lpValueQuote: Number(lpValueQuote.toFixed(6)),
    holdValueQuote: Number(holdValueQuote.toFixed(6)),
    ilQuote: Number(ilQuote.toFixed(6)),
    ilPct: Number(ilPct.toFixed(2)),
    baseAmount0: x0,
    quoteAmount0: y0,
    baseAmount1: x1,
    quoteAmount1: y1,
    effectiveLowerPrice: lowerPrice,
    effectiveUpperPrice: upperPrice,
    alignedTickLower: aligned ? aligned.tickLower : null,
    alignedTickUpper: aligned ? aligned.tickUpper : null,
    inRangePct,
    concentrationFactorVsFullRange,
    activeLiquiditySharePct,
    estFeeUsd,
    feeMethod,
    netVsHoldUsd:
      usdAnchored && lpValueUsd !== null && holdValueUsd !== null
        ? Number((lpValueUsd + (estFeeUsd ?? 0) - holdValueUsd).toFixed(2))
        : null,
  };
}
