/**
 * Phase-2 Multi-DEX Sui LP Yield Truth Client (`multiDexYieldClient.ts`).
 *
 * Zero extra npm SDKs — normalizes 4 verified live keyless Sui DEX APIs alongside Cetus CLMM:
 *   - Cetus DLMM (`POST https://api-sui.cetus.zone/v3/sui/dlmm/stats_pools`) — ratios × 100
 *   - Bluefin (`GET https://swap.api.sui-prod.bluefin.io/api/v1/pools/info`) — already %
 *   - Turbos (`GET https://api.turbos.finance/pools?page=1&pageSize=40&orderBy=tvl`) — already %, fee in ppm
 *   - Momentum (`GET https://api.mmt.finance/pools/v3`) — `lpFeesPercent`/`apy` already %, derives fee APR from `fees24h`
 *
 * Strictly read-only, zero custody, zero fake fallback numbers.
 */

import {
  getDeprecatedDexInfo,
  isPhantomAprDustPool,
  type PoolLifecycleState,
} from './poolIntegrityGuard.js';

export type MultiDexYieldVenue = 'cetus_dlmm' | 'bluefin' | 'turbos' | 'momentum';

export interface MultiDexYieldPoolRow {
  readonly id: string;
  readonly venue: MultiDexYieldVenue;
  readonly venueLabel: string;
  readonly poolAddress: string;
  readonly symbol: string;
  readonly feeTierPct: number | null;
  readonly tvlUsd: number | null;
  readonly volume24hUsd: number | null;
  readonly fee24hUsd: number | null;
  readonly feeAprPct: number | null;
  readonly rewardAprPct: number | null;
  readonly totalAprPct: number | null;
  readonly feeSharePct: number | null;
  readonly rewardSharePct: number | null;
  readonly rewardHeavy: boolean;
  readonly hasVault: boolean;
  readonly activeRewardSymbols: readonly string[];
  readonly poolUrl: string;
  readonly methodologyNote: string;
  readonly deprecated?: boolean;
  readonly lifecycleState?: PoolLifecycleState;
  readonly sunsetNotice?: string;
}

export interface MultiDexYieldSnapshot {
  readonly pools: readonly MultiDexYieldPoolRow[];
  readonly venuesOk: readonly MultiDexYieldVenue[];
  readonly venuesFailed: readonly MultiDexYieldVenue[];
  readonly staleVenues?: readonly MultiDexYieldVenue[];
  readonly rateLimitedVenues?: readonly MultiDexYieldVenue[];
  readonly stale?: boolean;
  readonly rateLimited?: boolean;
  readonly asOfIso: string | null;
  readonly source: 'edge_cached' | 'direct_client';
}

const YIELD_STALE_MAX_AGE_MS = 3_600_000;
const YIELD_COOLDOWN_DEFAULT_MS = 25_000;
const yieldStaleCache = new Map<string, { at: number; data: MultiDexYieldSnapshot }>();
let yieldCooldownUntilMs = 0;

function parseYieldRetryAfterMs(res: Response): number {
  const raw = res.headers.get('Retry-After')?.trim();
  const n = raw ? Number(raw) : Number.NaN;
  if (Number.isFinite(n) && n > 0) return Math.min(120_000, Math.max(10_000, Math.ceil(n) * 1000));
  return YIELD_COOLDOWN_DEFAULT_MS;
}

function numOrNull(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(typeof raw === 'string' ? raw.trim().replace(/%$/, '') : raw);
  return Number.isFinite(n) ? n : null;
}

function symbolFromType(ct: unknown): string {
  const s = String(ct ?? '').trim();
  const tail = s.split('::').pop() ?? '';
  return tail || 'COIN';
}

function shares(feeAprPct: number | null, rewardAprPct: number | null): {
  feeSharePct: number | null;
  rewardSharePct: number | null;
  rewardHeavy: boolean;
} {
  const f = Math.max(0, feeAprPct ?? 0);
  const r = Math.max(0, rewardAprPct ?? 0);
  const sum = f + r;
  if (sum <= 0) return { feeSharePct: 0, rewardSharePct: 0, rewardHeavy: false };
  const feeSharePct = Math.round((f / sum) * 100);
  const rewardSharePct = 100 - feeSharePct;
  return { feeSharePct, rewardSharePct, rewardHeavy: rewardSharePct > 50 };
}

export function parseCetusDlmmPools(payload: unknown): MultiDexYieldPoolRow[] {
  const list = (payload as { data?: { list?: unknown[] } })?.data?.list;
  if (!Array.isArray(list)) return [];
  const rows: MultiDexYieldPoolRow[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    const addr = String(p.pool ?? '').trim();
    if (!addr) continue;
    const coinA = (p.coinA ?? {}) as Record<string, unknown>;
    const coinB = (p.coinB ?? {}) as Record<string, unknown>;
    const symA = String(coinA.symbol ?? symbolFromType(coinA.coinType));
    const symB = String(coinB.symbol ?? symbolFromType(coinB.coinType));
    const stats = Array.isArray(p.stats) ? (p.stats as Array<Record<string, unknown>>) : [];
    const s24 = stats.find((s) => String(s.dateType ?? '').toUpperCase() === '24H') ?? stats[0];
    const tvlUsd = numOrNull(p.tvl);
    const volume24hUsd = s24 ? numOrNull(s24.vol) : null;
    const fee24hUsd = s24 ? numOrNull(s24.fee) : null;
    const feeAprDec = s24 ? numOrNull(s24.apr) : null;
    const feeAprPct = feeAprDec !== null && feeAprDec >= 0 ? Number((feeAprDec * 100).toFixed(4)) : null;

    const rewarders = Array.isArray(p.miningRewarders) ? (p.miningRewarders as Array<Record<string, unknown>>) : [];
    let rewardSumDec = 0;
    const activeRewardSymbols: string[] = [];
    for (const r of rewarders) {
      const rApr = numOrNull(r.apr);
      if (rApr !== null && rApr > 0) {
        rewardSumDec += rApr;
        const rSym = String(r.symbol ?? symbolFromType(r.coinType));
        if (rSym) activeRewardSymbols.push(rSym);
      }
    }
    const rewardAprPct = Number((rewardSumDec * 100).toFixed(4));
    const totalDec = numOrNull(p.totalApr);
    const totalAprPct =
      totalDec !== null && totalDec >= 0
        ? Number((totalDec * 100).toFixed(4))
        : feeAprPct !== null
          ? Number((feeAprPct + rewardAprPct).toFixed(4))
          : null;
    const baseFeeDec = numOrNull(p.baseFeeRate);
    const vault = (p.vault ?? null) as Record<string, unknown> | null;
    const sh = shares(feeAprPct, rewardAprPct);

    rows.push({
      id: `cetus_dlmm:${addr.toLowerCase()}`,
      venue: 'cetus_dlmm',
      venueLabel: 'Cetus DLMM',
      poolAddress: addr,
      symbol: `${symA}-${symB}`,
      feeTierPct: baseFeeDec !== null ? Number((baseFeeDec * 100).toFixed(4)) : null,
      tvlUsd,
      volume24hUsd,
      fee24hUsd,
      feeAprPct,
      rewardAprPct,
      totalAprPct,
      feeSharePct: sh.feeSharePct,
      rewardSharePct: sh.rewardSharePct,
      rewardHeavy: sh.rewardHeavy,
      hasVault: Boolean(vault?.display && vault?.id),
      activeRewardSymbols,
      poolUrl: `https://suiscan.xyz/mainnet/object/${addr}`,
      methodologyNote: '24h fee & mining APR (reported ratios × 100)',
    });
  }
  return rows.sort((a, b) => (b.tvlUsd ?? 0) - (a.tvlUsd ?? 0));
}

export function parseBluefinPools(payload: unknown): MultiDexYieldPoolRow[] {
  const list = Array.isArray(payload)
    ? payload
    : (payload as { data?: unknown[] })?.data;
  if (!Array.isArray(list)) return [];
  const rows: MultiDexYieldPoolRow[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    if (p.is_paused === true) continue;
    const addr = String(p.address ?? '').trim();
    if (!addr) continue;
    const tvlUsd = numOrNull(p.tvl);
    if (tvlUsd === null || tvlUsd <= 0) continue;
    const day = (p.day ?? {}) as Record<string, unknown>;
    const dayApr = (day.apr ?? {}) as Record<string, unknown>;
    const feeAprPct = numOrNull(dayApr.feeApr);
    const rewardAprPct = numOrNull(dayApr.rewardApr) ?? 0;
    const totalAprPct =
      numOrNull(dayApr.total) ??
      (feeAprPct !== null ? Number((feeAprPct + rewardAprPct).toFixed(4)) : null);
    const tokenA = ((p.tokenA as Record<string, unknown> | undefined)?.info ?? {}) as Record<string, unknown>;
    const tokenB = ((p.tokenB as Record<string, unknown> | undefined)?.info ?? {}) as Record<string, unknown>;
    const sym = String(p.symbol ?? `${tokenA.symbol ?? 'A'}/${tokenB.symbol ?? 'B'}`).replace('/', '-');
    const sh = shares(feeAprPct, rewardAprPct);

    rows.push({
      id: `bluefin:${addr.toLowerCase()}`,
      venue: 'bluefin',
      venueLabel: 'Bluefin',
      poolAddress: addr,
      symbol: sym,
      feeTierPct: numOrNull(p.feeRate),
      tvlUsd,
      volume24hUsd: numOrNull(day.volume),
      fee24hUsd: numOrNull(day.fee),
      feeAprPct,
      rewardAprPct,
      totalAprPct,
      feeSharePct: sh.feeSharePct,
      rewardSharePct: sh.rewardSharePct,
      rewardHeavy: sh.rewardHeavy,
      hasVault: false,
      activeRewardSymbols: rewardAprPct > 0 ? ['Reward'] : [],
      poolUrl: `https://suiscan.xyz/mainnet/object/${addr}`,
      methodologyNote: '24h Bluefin CLMM fee & reward APR (reported %)',
    });
  }
  return rows.sort((a, b) => (b.tvlUsd ?? 0) - (a.tvlUsd ?? 0)).slice(0, 40);
}

export function parseTurbosPools(payload: unknown): MultiDexYieldPoolRow[] {
  const list = (payload as { result?: unknown[]; data?: unknown[] })?.result ??
    (payload as { data?: unknown[] })?.data;
  if (!Array.isArray(list)) return [];
  const rows: MultiDexYieldPoolRow[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    if (p.unlocked === false) continue;
    const addr = String(p.pool_id ?? '').trim();
    if (!addr) continue;
    const tvlUsd = numOrNull(p.liquidity_usd);
    const feePpm = numOrNull(p.fee);
    const feeAprPct = numOrNull(p.fee_apr);
    const rewardAprPct = numOrNull(p.reward_apr) ?? 0;
    const totalAprPct = numOrNull(p.apr) ?? (feeAprPct !== null ? feeAprPct + rewardAprPct : null);
    const rewInfos = Array.isArray(p.reward_infos) ? (p.reward_infos as Array<Record<string, unknown>>) : [];
    const activeRewardSymbols = rewInfos
      .filter((r) => String(r.emissions_per_second ?? '0') !== '0')
      .map((r) => symbolFromType(r.vault_coin_type));
    const sh = shares(feeAprPct, rewardAprPct);

    const depInfo = getDeprecatedDexInfo('turbos');
    rows.push({
      id: `turbos:${addr.toLowerCase()}`,
      venue: 'turbos',
      venueLabel: 'Turbos',
      poolAddress: addr,
      symbol: `${String(p.coin_symbol_a ?? symbolFromType(p.coin_type_a))}-${String(p.coin_symbol_b ?? symbolFromType(p.coin_type_b))}`,
      feeTierPct: feePpm !== null ? Number((feePpm / 10_000).toFixed(4)) : null,
      tvlUsd,
      volume24hUsd: numOrNull(p.volume_24h_usd),
      fee24hUsd: numOrNull(p.fee_24h_usd),
      feeAprPct,
      rewardAprPct,
      totalAprPct,
      feeSharePct: sh.feeSharePct,
      rewardSharePct: sh.rewardSharePct,
      rewardHeavy: sh.rewardHeavy,
      hasVault: Boolean(p.is_vault),
      activeRewardSymbols,
      poolUrl: `https://suiscan.xyz/mainnet/object/${addr}`,
      methodologyNote: 'EXIT-ONLY — Turbos wind-down (Dec 28, 2026); withdrawals close Feb 26, 2027',
      deprecated: Boolean(depInfo),
      lifecycleState: 'DEPRECATED',
      ...(depInfo ? { sunsetNotice: depInfo.notice } : {}),
    });
  }
  return rows.sort((a, b) => (b.tvlUsd ?? 0) - (a.tvlUsd ?? 0));
}

export function parseMomentumPools(payload: unknown): MultiDexYieldPoolRow[] {
  const list = Array.isArray(payload)
    ? payload
    : (payload as { data?: unknown[]; pools?: unknown[] })?.data ??
      (payload as { pools?: unknown[] })?.pools;
  if (!Array.isArray(list)) return [];
  const rows: MultiDexYieldPoolRow[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    if (p.isDeprecated === true) continue;
    const addr = String(p.poolId ?? '').trim();
    if (!addr) continue;
    const tvlUsd = numOrNull(p.tvl);
    if (tvlUsd === null || tvlUsd <= 0) continue;
    const fee24hUsd = numOrNull(p.fees24h);
    const derivedFeeAprPct =
      fee24hUsd !== null && tvlUsd > 0 ? Number((((fee24hUsd * 365) / tvlUsd) * 100).toFixed(4)) : null;
    const totalAprPct = numOrNull(p.apy);
    const rewarders = Array.isArray(p.rewarders) ? (p.rewarders as Array<Record<string, unknown>>) : [];
    const activeRewardSymbols = rewarders
      .filter((r) => r.hasEnded === false)
      .map((r) => symbolFromType(r.coin_type));
    const hasActiveReward = activeRewardSymbols.length > 0;
    const feeAprPct = derivedFeeAprPct;
    const rewardAprPct =
      hasActiveReward && totalAprPct !== null && feeAprPct !== null
        ? Number(Math.max(0, totalAprPct - feeAprPct).toFixed(4))
        : 0;
    const sh = shares(feeAprPct, rewardAprPct);

    rows.push({
      id: `momentum:${addr.toLowerCase()}`,
      venue: 'momentum',
      venueLabel: 'Momentum',
      poolAddress: addr,
      symbol: `${symbolFromType(p.tokenXType)}-${symbolFromType(p.tokenYType)}`,
      feeTierPct: numOrNull(p.lpFeesPercent),
      tvlUsd,
      volume24hUsd: numOrNull(p.volume24h),
      fee24hUsd,
      feeAprPct,
      rewardAprPct,
      totalAprPct: totalAprPct ?? feeAprPct,
      feeSharePct: sh.feeSharePct,
      rewardSharePct: sh.rewardSharePct,
      rewardHeavy: sh.rewardHeavy,
      hasVault: false,
      activeRewardSymbols,
      poolUrl: `https://suiscan.xyz/mainnet/object/${addr}`,
      methodologyNote: 'Fee APR derived from 24h fees/TVL; residual APY only when active rewarder',
    });
  }
  return rows.sort((a, b) => (b.tvlUsd ?? 0) - (a.tvlUsd ?? 0)).slice(0, 40);
}

export async function fetchMultiDexYieldPoolsLive(options?: {
  venue?: MultiDexYieldVenue | 'all';
  includeDeprecated?: boolean;
  signal?: AbortSignal;
}): Promise<MultiDexYieldSnapshot> {
  const venue = options?.venue ?? 'all';
  const staleHit = yieldStaleCache.get(venue);
  const hasUsableStale = Boolean(staleHit && Date.now() - staleHit.at < YIELD_STALE_MAX_AGE_MS);

  if (Date.now() < yieldCooldownUntilMs && hasUsableStale) {
    return {
      ...staleHit!.data,
      stale: true,
      rateLimited: true,
      asOfIso: staleHit!.data.asOfIso ?? new Date(staleHit!.at).toISOString(),
    };
  }

  try {
    const res = await fetch(`/api/edge/intel/multi-dex-yield?venue=${encodeURIComponent(venue)}`, {
      headers: { Accept: 'application/json' },
      signal: options?.signal ?? AbortSignal.timeout(10_000),
    });
    if (res.status === 429) {
      yieldCooldownUntilMs = Date.now() + parseYieldRetryAfterMs(res);
      if (hasUsableStale) {
        return {
          ...staleHit!.data,
          stale: true,
          rateLimited: true,
          asOfIso: staleHit!.data.asOfIso ?? new Date(staleHit!.at).toISOString(),
        };
      }
      throw new Error('Multi-DEX yield endpoint rate-limited (HTTP 429)');
    }
    if (!res.ok) {
      if (hasUsableStale) {
        return {
          ...staleHit!.data,
          stale: true,
          asOfIso: staleHit!.data.asOfIso ?? new Date(staleHit!.at).toISOString(),
        };
      }
      throw new Error(`Multi-DEX yield endpoint returned HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      pools?: MultiDexYieldPoolRow[];
      venuesOk?: MultiDexYieldVenue[];
      venuesFailed?: MultiDexYieldVenue[];
      staleVenues?: MultiDexYieldVenue[];
      rateLimitedVenues?: MultiDexYieldVenue[];
      stale?: boolean;
      rateLimited?: boolean;
      asOfIso?: string | null;
    };
    const isStale = Boolean(json.stale || res.headers.get('X-Glacier-Stale') === '1');
    const isRateLimited = Boolean(json.rateLimited || res.headers.get('X-Glacier-Rate-Limited') === '1');
    const headerAsOf = res.headers.get('X-Glacier-As-Of');
    const asOfIso = typeof json.asOfIso === 'string' ? json.asOfIso : headerAsOf || new Date().toISOString();
    const includeDeprecated = Boolean(options?.includeDeprecated || venue === 'turbos');
    const filteredPools = (Array.isArray(json.pools) ? json.pools : [])
      .filter((p) => !isPhantomAprDustPool(p.tvlUsd, p.totalAprPct))
      .map((p) => {
        const dep = getDeprecatedDexInfo(p.venue);
        if (!dep) return p;
        return {
          ...p,
          deprecated: true,
          lifecycleState: 'DEPRECATED' as const,
          sunsetNotice: dep.notice,
        };
      })
      .filter((p) => includeDeprecated || !p.deprecated);
    const snapshot: MultiDexYieldSnapshot = {
      pools: filteredPools,
      venuesOk: Array.isArray(json.venuesOk) ? json.venuesOk : [],
      venuesFailed: Array.isArray(json.venuesFailed) ? json.venuesFailed : [],
      staleVenues: Array.isArray(json.staleVenues) ? json.staleVenues : [],
      rateLimitedVenues: Array.isArray(json.rateLimitedVenues) ? json.rateLimitedVenues : [],
      stale: isStale,
      rateLimited: isRateLimited,
      asOfIso,
      source: 'edge_cached',
    };
    if (snapshot.pools.length > 0 && !isStale) {
      yieldStaleCache.set(venue, { at: Date.now(), data: snapshot });
    }
    return snapshot;
  } catch (err) {
    if (hasUsableStale) {
      return {
        ...staleHit!.data,
        stale: true,
        asOfIso: staleHit!.data.asOfIso ?? new Date(staleHit!.at).toISOString(),
      };
    }
    throw err;
  }
}
