import { padSuiHex64 } from './protocolRegistry.js';

/**
 * Live Keyless GeckoTerminal Public API Client for Sui (`geckoTerminalClient.ts`).
 *
 * Verified live endpoints (`Access-Control-Allow-Origin: *`, network slug = `sui-network`):
 *   - `GET /api/v2/networks/sui-network/trending_pools?include=base_token,quote_token,dex`
 *   - `GET /api/v2/networks/sui-network/new_pools?include=base_token,quote_token,dex`
 *   - `GET /api/v2/networks/sui-network/pools/{poolAddress}/trades` (up to 300 real trades)
 *   - `GET /api/v2/networks/sui-network/pools/{poolAddress}/ohlcv/hour?limit=24`
 *
 * Caching: 30s in-memory TTL keeps browser usage safely inside GeckoTerminal's free rate limit.
 */

export const GECKOTERMINAL_API_BASE = 'https://api.geckoterminal.com/api/v2';
const GECKO_ACCEPT = 'application/json;version=20230203';
const GECKO_CACHE_TTL_MS = 180_000;
const GECKO_STALE_MAX_AGE_MS = 24 * 3_600_000;
const GECKO_DEFAULT_COOLDOWN_MS = 30_000;
const GECKO_MIN_DIRECT_SPACING_MS = 2_200; // <= 27 req/min, safely under GeckoTerminal's ~30/min free cap
const GECKO_5XX_THRESHOLD = 3;
const GECKO_5XX_WINDOW_MS = 60_000;
const GECKO_STORAGE_PREFIX = 'glacier-gt-v1:';
const GECKO_STALE_STORAGE_PREFIX = 'glacier-gt-stale-v1:';
const GECKO_POOL_TAPE_PREFIX = 'glacier-gt-tape-v1:';
const GECKO_POOL_TAPE_STALE_PREFIX = 'glacier-gt-tape-stale-v1:';
const GECKO_MAX_DIRECT_INFLOW_FALLBACKS = 12;

type GeckoEndpointGroup = 'trades' | 'ohlcv' | 'other';

function geckoEndpointGroup(url: string): GeckoEndpointGroup {
  if (url.includes('/trades')) return 'trades';
  if (url.includes('/ohlcv')) return 'ohlcv';
  return 'other';
}

const geckoCooldownByGroup = new Map<GeckoEndpointGroup, number>();
let geckoCooldownUntil = 0;
let geckoConsecutiveErrors = 0;
let geckoLastErrorAtMs = 0;
let geckoLastDirectFetchAtMs = 0;
let geckoDirectChain: Promise<void> = Promise.resolve();

function getGroupCooldownUntil(group: GeckoEndpointGroup): number {
  return geckoCooldownByGroup.get(group) ?? 0;
}

function setGroupCooldown(group: GeckoEndpointGroup, untilMs: number): void {
  geckoCooldownByGroup.set(group, untilMs);
  geckoCooldownUntil = Math.max(geckoCooldownUntil, untilMs);
}

function parseGeckoRetryAfterSec(res: Response | null, fallbackSec = 30): number {
  const raw = res?.headers.get('Retry-After')?.trim();
  if (!raw) return fallbackSec;
  const n = Number(raw);
  if (Number.isFinite(n) && n > 0) return Math.min(120, Math.max(15, Math.ceil(n)));
  const dt = Date.parse(raw);
  if (Number.isFinite(dt)) {
    const delta = Math.ceil((dt - Date.now()) / 1000);
    if (delta > 0) return Math.min(120, Math.max(15, delta));
  }
  return fallbackSec;
}

function recordGeckoFailure(status: number, res: Response | null, group: GeckoEndpointGroup = 'other'): number {
  const now = Date.now();
  if (status === 429) {
    const sec = parseGeckoRetryAfterSec(res, Math.ceil(GECKO_DEFAULT_COOLDOWN_MS / 1000));
    setGroupCooldown(group, now + sec * 1000);
    return sec;
  }
  geckoConsecutiveErrors = now - geckoLastErrorAtMs <= GECKO_5XX_WINDOW_MS ? geckoConsecutiveErrors + 1 : 1;
  geckoLastErrorAtMs = now;
  if (geckoConsecutiveErrors >= GECKO_5XX_THRESHOLD) {
    setGroupCooldown(group, now + 20_000);
    return 20;
  }
  return 0;
}

function recordGeckoSuccess(): void {
  geckoConsecutiveErrors = 0;
}

export function getGeckoRateLimitStatus(): {
  isRateLimited: boolean;
  cooldownUntilMs: number;
  retryAfterSec: number;
} {
  const remMs = Math.max(0, geckoCooldownUntil - Date.now());
  return {
    isRateLimited: remMs > 0,
    cooldownUntilMs: geckoCooldownUntil,
    retryAfterSec: Math.ceil(remMs / 1000),
  };
}

/**
 * Serialized global pacer for ALL direct browser calls to `api.geckoterminal.com`.
 * Enforces `>= 2,200 ms` between requests (<= 27/min) so parallel UI widgets never burst 429s.
 * Cooldowns are scoped per endpoint group (`trades`, `ohlcv`, `other`) so a `429` on `/trades`
 * never cancels its paired `/ohlcv/` candle lookup.
 */
async function scheduleGeckoDirectFetch(
  url: string,
  signal: AbortSignal,
): Promise<Response | null> {
  const group = geckoEndpointGroup(url);
  let release!: () => void;
  const prev = geckoDirectChain;
  geckoDirectChain = new Promise<void>((resolve) => {
    release = resolve;
  });
  await prev;
  try {
    if (signal.aborted || Date.now() < getGroupCooldownUntil(group)) return null;
    const waitMs = Math.max(0, geckoLastDirectFetchAtMs + GECKO_MIN_DIRECT_SPACING_MS - Date.now());
    if (waitMs > 0) {
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, waitMs);
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(t);
            resolve();
          },
          { once: true },
        );
      });
    }
    if (signal.aborted || Date.now() < getGroupCooldownUntil(group)) return null;
    geckoLastDirectFetchAtMs = Date.now();
    const res = await fetch(url, { headers: { Accept: GECKO_ACCEPT }, signal }).catch(() => null);
    if (!res) {
      recordGeckoFailure(0, null, group);
      return null;
    }
    if (res.status === 429 || res.status >= 500) {
      recordGeckoFailure(res.status, res, group);
    } else if (res.ok || res.status === 404) {
      recordGeckoSuccess();
    }
    return res;
  } finally {
    release();
  }
}

/**
 * Anti-spoof sanity filter for Sui launch/discovery lists:
 * Rejects dust pools and single-sided liquidity illusions (e.g. CYRO $157M liq on $38 vol).
 */
export function isSpoofedLiquidityPool(liquidityUsd: number, volume24hUsd: number): boolean {
  if (!Number.isFinite(liquidityUsd) || liquidityUsd <= 0) return false;
  if (liquidityUsd >= 1_000_000 && volume24hUsd < 1_000) return true;
  if (liquidityUsd >= 250_000 && volume24hUsd / liquidityUsd < 0.0005) return true;
  return false;
}

export interface PoolTradesInflowSnapshot {
  readonly poolAddress: string;
  readonly matchedPoolAddress?: string;
  readonly buyVolumeUsd: number;
  readonly sellVolumeUsd: number;
  readonly netInflowUsd: number;
  readonly totalTradesSampled: number;
  readonly venueSource?: 'gecko_primary' | 'deepbook_v3' | 'gecko_fallback_pool' | 'sui_graphql_onchain' | 'sui_graphql_verify';
  readonly status?: 'OK' | 'QUIET_ZERO_TRADES' | 'UNSUPPORTED_DEX_TAPE' | 'UNINDEXED' | 'RATE_LIMITED' | 'UPSTREAM_ERROR';
  readonly metricScope?: 'POOL_EXACT' | 'TOKEN_CLOB_PROXY';
  readonly stale?: boolean;
  readonly asOfIso?: string;
  readonly retryAfterSec?: number;
  readonly upstreamStatus?: number;
  readonly rateLimited?: boolean;
  readonly washSuspect?: boolean;
  readonly washReason?: string;
  readonly fetchedAtMs: number;
}

const poolTapeSnapCache = new Map<string, { at: number; data: PoolTradesInflowSnapshot }>();
const poolTapeStaleCache = new Map<string, { at: number; data: PoolTradesInflowSnapshot }>();

function readPoolTapeSnap(poolAddress: string): PoolTradesInflowSnapshot | null {
  const key = poolAddress.trim().toLowerCase();
  const mem = poolTapeSnapCache.get(key);
  if (mem && Date.now() - mem.at < GECKO_CACHE_TTL_MS) return mem.data;
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(`${GECKO_POOL_TAPE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at?: number; data?: PoolTradesInflowSnapshot };
    if (typeof parsed.at === 'number' && parsed.data && Date.now() - parsed.at < GECKO_CACHE_TTL_MS) {
      poolTapeSnapCache.set(key, { at: parsed.at, data: parsed.data });
      return parsed.data;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function readPoolTapeStale(poolAddress: string): PoolTradesInflowSnapshot | null {
  const key = poolAddress.trim().toLowerCase();
  const mem = poolTapeStaleCache.get(key);
  if (mem && Date.now() - mem.at < GECKO_STALE_MAX_AGE_MS && mem.data.totalTradesSampled > 0) return mem.data;
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(`${GECKO_POOL_TAPE_STALE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at?: number; data?: PoolTradesInflowSnapshot };
    if (
      typeof parsed.at === 'number' &&
      parsed.data &&
      parsed.data.totalTradesSampled > 0 &&
      Date.now() - parsed.at < GECKO_STALE_MAX_AGE_MS
    ) {
      poolTapeStaleCache.set(key, { at: parsed.at, data: parsed.data });
      return parsed.data;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writePoolTapeSnap(snap: PoolTradesInflowSnapshot): void {
  if (snap.status === 'RATE_LIMITED' || snap.status === 'UPSTREAM_ERROR' || snap.rateLimited) return;
  const key = snap.poolAddress.trim().toLowerCase();
  const now = Date.now();
  const enriched: PoolTradesInflowSnapshot = {
    ...snap,
    asOfIso: snap.asOfIso ?? new Date(snap.fetchedAtMs || now).toISOString(),
  };
  if (!snap.stale) {
    const entry = { at: now, data: enriched };
    poolTapeSnapCache.set(key, entry);
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(`${GECKO_POOL_TAPE_PREFIX}${key}`, JSON.stringify(entry));
      }
    } catch {
      // ignore storage quota errors
    }
  }
  if (enriched.totalTradesSampled > 0) {
    const staleEntry = { at: enriched.fetchedAtMs || now, data: enriched };
    poolTapeStaleCache.set(key, staleEntry);
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(`${GECKO_POOL_TAPE_STALE_PREFIX}${key}`, JSON.stringify(staleEntry));
      }
    } catch {
      // ignore storage quota errors
    }
  }
}

/**
 * Fetches `/pools/{poolAddress}/trades` via Edge cache first, then strictly-paced direct
 * browser fallback (`>= 2.2s` spacing, <= 27/min, zero instant retries on 429).
 * Falls back honestly to last-good stale snapshot (`stale: true`, `asOfIso`) or explicit
 * `RATE_LIMITED` / `UPSTREAM_ERROR` / `QUIET_ZERO_TRADES` / `UNINDEXED` status.
 */
export async function fetchPoolTradesTapeOnly(
  poolAddress: string,
  options?: { signal?: AbortSignal; timeoutMs?: number; skipEdge?: boolean },
): Promise<PoolTradesInflowSnapshot | null> {
  const clean = poolAddress.trim().toLowerCase();
  if (!/^0x[0-9a-f]{16,64}$/.test(clean)) return null;
  const cached = readPoolTapeSnap(clean);
  if (cached) return cached;
  const staleHit = readPoolTapeStale(clean);

  const staleOrStatus = (
    status: 'RATE_LIMITED' | 'UPSTREAM_ERROR',
    retryAfterSec?: number,
    upstreamStatus?: number,
  ): PoolTradesInflowSnapshot => {
    if (staleHit) {
      return {
        ...staleHit,
        stale: true,
        asOfIso: staleHit.asOfIso ?? new Date(staleHit.fetchedAtMs).toISOString(),
        ...(status === 'RATE_LIMITED' ? { rateLimited: true } : {}),
        ...(retryAfterSec ? { retryAfterSec } : {}),
        ...(upstreamStatus ? { upstreamStatus } : {}),
      };
    }
    const now = Date.now();
    return {
      poolAddress: clean,
      buyVolumeUsd: 0,
      sellVolumeUsd: 0,
      netInflowUsd: 0,
      totalTradesSampled: 0,
      status,
      stale: false,
      asOfIso: new Date(now).toISOString(),
      ...(status === 'RATE_LIMITED' ? { rateLimited: true } : {}),
      ...(retryAfterSec ? { retryAfterSec } : {}),
      ...(upstreamStatus ? { upstreamStatus } : {}),
      fetchedAtMs: now,
    };
  };

  const { signal, cleanup } = mergeAbort(options?.signal, options?.timeoutMs ?? 12_000);
  try {
    let res: Response | null = null;
    if (!options?.skipEdge && typeof window !== 'undefined') {
      try {
        const edgeRes = await fetch(
          `/api/edge/market/pool-trades?poolAddress=${encodeURIComponent(clean)}`,
          { headers: { Accept: 'application/json' }, signal },
        );
        if (edgeRes.ok) {
          const edgeJson = (await edgeRes.json()) as {
            data?: RawGeckoTradeItem[];
            rateLimited?: boolean;
            unindexed?: boolean;
            status?: string;
            retryAfterSec?: number;
          };
          const edgeStale = edgeRes.headers.get('X-Glacier-Stale') === '1';
          const edgeAsOf = edgeRes.headers.get('X-Glacier-As-Of') ?? new Date().toISOString();
          if (edgeJson.unindexed || edgeJson.status === 'UNINDEXED') {
            const snap: PoolTradesInflowSnapshot = {
              poolAddress: clean,
              buyVolumeUsd: 0,
              sellVolumeUsd: 0,
              netInflowUsd: 0,
              totalTradesSampled: 0,
              status: 'UNINDEXED',
              stale: false,
              asOfIso: edgeAsOf,
              fetchedAtMs: Date.now(),
            };
            writePoolTapeSnap(snap);
            return snap;
          }
          if (edgeJson.status === 'UNSUPPORTED_DEX_TAPE') {
            const snap: PoolTradesInflowSnapshot = {
              poolAddress: clean,
              buyVolumeUsd: 0,
              sellVolumeUsd: 0,
              netInflowUsd: 0,
              totalTradesSampled: 0,
              status: 'UNSUPPORTED_DEX_TAPE',
              stale: false,
              asOfIso: edgeAsOf,
              fetchedAtMs: Date.now(),
            };
            writePoolTapeSnap(snap);
            return snap;
          }
          if (!edgeJson.rateLimited && Array.isArray(edgeJson.data)) {
            if (edgeJson.data.length === 0) {
              const snap: PoolTradesInflowSnapshot = {
                poolAddress: clean,
                buyVolumeUsd: 0,
                sellVolumeUsd: 0,
                netInflowUsd: 0,
                totalTradesSampled: 0,
                venueSource: 'gecko_primary',
                status: 'QUIET_ZERO_TRADES',
                stale: edgeStale,
                asOfIso: edgeAsOf,
                fetchedAtMs: Date.now(),
              };
              writePoolTapeSnap(snap);
              return snap;
            }
            const analysis = analyzeExecutedPoolTrades(edgeJson.data);
            const snap: PoolTradesInflowSnapshot = {
              poolAddress: clean,
              buyVolumeUsd: Number(analysis.buyVolumeUsd.toFixed(2)),
              sellVolumeUsd: Number(analysis.sellVolumeUsd.toFixed(2)),
              netInflowUsd: Number((analysis.buyVolumeUsd - analysis.sellVolumeUsd).toFixed(2)),
              totalTradesSampled: analysis.totalTrades,
              venueSource: 'gecko_primary',
              status: 'OK',
              stale: edgeStale,
              asOfIso: edgeAsOf,
              fetchedAtMs: Date.now(),
            };
            writePoolTapeSnap(snap);
            return snap;
          }
          // Edge explicitly responded RATE_LIMITED — return stale snapshot or honest RATE_LIMITED
          // without hitting GeckoTerminal directly from the browser (its 429 omits CORS headers).
          return staleOrStatus('RATE_LIMITED', edgeJson.retryAfterSec ?? 45, 429);
        } else if (edgeRes.status === 429) {
          return staleOrStatus('RATE_LIMITED', parseGeckoRetryAfterSec(edgeRes), 429);
        }
      } catch {
        // Pure static local dev without Worker falls through below; production browsers never bypass Worker.
      }
      if (!(typeof import.meta !== 'undefined' && (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV)) {
        return staleOrStatus('UPSTREAM_ERROR');
      }
    }

    if (Date.now() < getGroupCooldownUntil('trades')) {
      return staleOrStatus('RATE_LIMITED', Math.ceil((getGroupCooldownUntil('trades') - Date.now()) / 1000), 429);
    }

    res = await scheduleGeckoDirectFetch(
      `${GECKOTERMINAL_API_BASE}/networks/sui-network/pools/${clean}/trades`,
      signal,
    );
    if (!res) {
      if (Date.now() < getGroupCooldownUntil('trades')) {
        return staleOrStatus('RATE_LIMITED', Math.ceil((getGroupCooldownUntil('trades') - Date.now()) / 1000), 429);
      }
      return staleOrStatus('UPSTREAM_ERROR');
    }
    if (res.status === 429) {
      return staleOrStatus('RATE_LIMITED', parseGeckoRetryAfterSec(res), 429);
    }
    if (res.status === 404) {
      const snap: PoolTradesInflowSnapshot = {
        poolAddress: clean,
        buyVolumeUsd: 0,
        sellVolumeUsd: 0,
        netInflowUsd: 0,
        totalTradesSampled: 0,
        status: 'UNINDEXED',
        stale: false,
        asOfIso: new Date().toISOString(),
        upstreamStatus: 404,
        fetchedAtMs: Date.now(),
      };
      writePoolTapeSnap(snap);
      return snap;
    }
    if (!res.ok) {
      return staleOrStatus('UPSTREAM_ERROR', undefined, res.status);
    }

    const json = (await res.json()) as { data?: RawGeckoTradeItem[] };
    const rawList = Array.isArray(json.data) ? json.data : [];
    const now = Date.now();
    if (rawList.length === 0) {
      const snap: PoolTradesInflowSnapshot = {
        poolAddress: clean,
        buyVolumeUsd: 0,
        sellVolumeUsd: 0,
        netInflowUsd: 0,
        totalTradesSampled: 0,
        venueSource: 'gecko_primary',
        status: 'QUIET_ZERO_TRADES',
        stale: false,
        asOfIso: new Date(now).toISOString(),
        upstreamStatus: res.status,
        fetchedAtMs: now,
      };
      writePoolTapeSnap(snap);
      return snap;
    }
    const analysis = analyzeExecutedPoolTrades(rawList);
    const snap: PoolTradesInflowSnapshot = {
      poolAddress: clean,
      buyVolumeUsd: Number(analysis.buyVolumeUsd.toFixed(2)),
      sellVolumeUsd: Number(analysis.sellVolumeUsd.toFixed(2)),
      netInflowUsd: Number((analysis.buyVolumeUsd - analysis.sellVolumeUsd).toFixed(2)),
      totalTradesSampled: analysis.totalTrades,
      venueSource: 'gecko_primary',
      status: 'OK',
      stale: false,
      asOfIso: new Date(now).toISOString(),
      upstreamStatus: res.status,
      fetchedAtMs: now,
    };
    writePoolTapeSnap(snap);
    return snap;
  } finally {
    cleanup();
  }
}

/**
 * Resolves real executed Net Inflow (`buyVolumeUsd - sellVolumeUsd`) for ALL visible
 * Screener pool addresses (up to 60, chunked cleanly in waves of 8 to `/api/edge/market/inflow-batch`).
 * - Accepts `OK` (including honest `stale: true` KV fallbacks), `QUIET_ZERO_TRADES`, and `UNINDEXED` immediately.
 * - On Edge `RATE_LIMITED` / `UPSTREAM_ERROR` (e.g., Cloudflare shared IP throttled), runs strictly-paced
 *   direct browser fallback (`>= 2.2s` spacing, <= 27/min, capped at 12 fetches per batch, stops on first 429).
 * - Never drops failed coins silently: emits honest `RATE_LIMITED` / `UPSTREAM_ERROR` status or stale cache.
 */
export async function fetchPoolInflowBatchLive(
  poolAddresses: readonly (string | { poolAddress: string; coinType?: string; symbol?: string })[],
  options?: {
    signal?: AbortSignal;
    spacingMs?: number;
    onResolved?: (snap: PoolTradesInflowSnapshot) => void;
  },
): Promise<Map<string, PoolTradesInflowSnapshot>> {
  const out = new Map<string, PoolTradesInflowSnapshot>();
  const normalized = new Map<string, { poolAddress: string; coinType?: string; symbol?: string }>();
  for (const item of poolAddresses) {
    const addr = (typeof item === 'string' ? item : item.poolAddress).trim().toLowerCase();
    if (!/^0x[0-9a-f]{16,64}$/.test(addr) || normalized.has(addr)) continue;
    normalized.set(addr, typeof item === 'string' ? { poolAddress: addr } : { ...item, poolAddress: addr });
  }
  const uniqueList = Array.from(normalized.values()).slice(0, 60);
  if (uniqueList.length === 0) return out;

  const missing: Array<{ poolAddress: string; coinType?: string; symbol?: string }> = [];
  for (const entry of uniqueList) {
    const cached = readPoolTapeSnap(entry.poolAddress);
    if (cached) {
      out.set(entry.poolAddress, cached);
      options?.onResolved?.(cached);
    } else {
      missing.push(entry);
    }
  }
  if (missing.length === 0) return out;

  const edgeOutcomes = new Map<string, PoolTradesInflowSnapshot>();
  let needsDirect: Array<{ poolAddress: string; coinType?: string; symbol?: string }> = [];

  // Chunk into clean waves of 20 (matching Worker cap, cutting POSTs by 60% for shared-NAT users!)
  if (typeof window !== 'undefined') {
    for (let i = 0; i < missing.length; i += 20) {
      if (options?.signal?.aborted) break;
      const wave = missing.slice(i, i + 20);
      let waveOk = false;
      try {
        const edgeRes = await fetch('/api/edge/market/inflow-batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ pools: wave }),
          signal: options?.signal,
        });
        if (edgeRes.ok) {
          waveOk = true;
          const json = (await edgeRes.json()) as {
            results?: Record<string, PoolTradesInflowSnapshot | null>;
          };
          const results = json.results ?? {};
          for (const entry of wave) {
            const hit = results[entry.poolAddress];
            if (
              hit &&
              (hit.totalTradesSampled > 0 ||
                hit.status === 'QUIET_ZERO_TRADES' ||
                hit.status === 'UNSUPPORTED_DEX_TAPE' ||
                hit.status === 'UNINDEXED')
            ) {
              writePoolTapeSnap(hit);
              out.set(entry.poolAddress, hit);
              options?.onResolved?.(hit);
            } else {
              // Edge is reachable and explicitly returned RATE_LIMITED / UPSTREAM_ERROR / null:
              // do NOT hammer GeckoTerminal directly from Chrome (its 429 lacks CORS headers).
              const staleHit = readPoolTapeStale(entry.poolAddress);
              const status: 'RATE_LIMITED' | 'UPSTREAM_ERROR' =
                hit?.status === 'UPSTREAM_ERROR' ? 'UPSTREAM_ERROR' : 'RATE_LIMITED';
              const resolved: PoolTradesInflowSnapshot = staleHit
                ? {
                    ...staleHit,
                    stale: true,
                    asOfIso: staleHit.asOfIso ?? new Date(staleHit.fetchedAtMs).toISOString(),
                    ...(status === 'RATE_LIMITED' ? { rateLimited: true } : {}),
                    ...(hit?.retryAfterSec ? { retryAfterSec: hit.retryAfterSec } : {}),
                    ...(hit?.upstreamStatus ? { upstreamStatus: hit.upstreamStatus } : {}),
                  }
                : hit ?? {
                    poolAddress: entry.poolAddress,
                    buyVolumeUsd: 0,
                    sellVolumeUsd: 0,
                    netInflowUsd: 0,
                    totalTradesSampled: 0,
                    status,
                    rateLimited: status === 'RATE_LIMITED',
                    stale: false,
                    asOfIso: new Date().toISOString(),
                    fetchedAtMs: Date.now(),
                  };
              edgeOutcomes.set(entry.poolAddress, resolved);
              out.set(entry.poolAddress, resolved);
              options?.onResolved?.(resolved);
            }
          }
        }
      } catch {
        // Vite-only preview or unreachable Edge -> try paced direct fallback below
      }
      if (!waveOk) needsDirect.push(...wave);
    }
  } else {
    needsDirect = [...missing];
  }

  let directCount = 0;
  for (let i = 0; i < needsDirect.length; i += 1) {
    if (options?.signal?.aborted) break;
    const entry = needsDirect[i]!;
    const addr = entry.poolAddress;
    const edgeErr = edgeOutcomes.get(addr);
    const staleHit = readPoolTapeStale(addr);

    if (Date.now() < getGroupCooldownUntil('trades') || directCount >= GECKO_MAX_DIRECT_INFLOW_FALLBACKS) {
      const fallback: PoolTradesInflowSnapshot = staleHit
        ? {
            ...staleHit,
            stale: true,
            asOfIso: staleHit.asOfIso ?? new Date(staleHit.fetchedAtMs).toISOString(),
            rateLimited: true,
            retryAfterSec: edgeErr?.retryAfterSec ?? Math.max(15, Math.ceil((getGroupCooldownUntil('trades') - Date.now()) / 1000)),
          }
        : edgeErr ?? {
            poolAddress: addr,
            buyVolumeUsd: 0,
            sellVolumeUsd: 0,
            netInflowUsd: 0,
            totalTradesSampled: 0,
            status: 'RATE_LIMITED',
            rateLimited: true,
            stale: false,
            asOfIso: new Date().toISOString(),
            retryAfterSec: Math.max(15, Math.ceil((getGroupCooldownUntil('trades') - Date.now()) / 1000)),
            fetchedAtMs: Date.now(),
          };
      out.set(addr, fallback);
      options?.onResolved?.(fallback);
      continue;
    }

    directCount += 1;
    const snap = await fetchPoolTradesTapeOnly(addr, { signal: options?.signal, skipEdge: true });
    if (snap) {
      out.set(addr, snap);
      options?.onResolved?.(snap);
    } else if (edgeErr) {
      out.set(addr, edgeErr);
      options?.onResolved?.(edgeErr);
    }
  }
  return out;
}

function readSessionScreenerCache(feed: string, allowStale = false): { at: number; data: GeckoScreenerTokenRow[]; stale: boolean } | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const primary = sessionStorage.getItem(`${GECKO_STORAGE_PREFIX}${feed}`);
    if (primary) {
      const parsed = JSON.parse(primary) as { at?: number; data?: GeckoScreenerTokenRow[] };
      if (typeof parsed.at === 'number' && Array.isArray(parsed.data) && Date.now() - parsed.at < GECKO_CACHE_TTL_MS) {
        return { at: parsed.at, data: parsed.data, stale: false };
      }
    }
    if (allowStale) {
      const staleRaw = sessionStorage.getItem(`${GECKO_STALE_STORAGE_PREFIX}${feed}`);
      if (staleRaw) {
        const parsed = JSON.parse(staleRaw) as { at?: number; data?: GeckoScreenerTokenRow[] };
        if (typeof parsed.at === 'number' && Array.isArray(parsed.data) && parsed.data.length > 0 && Date.now() - parsed.at < GECKO_STALE_MAX_AGE_MS) {
          return { at: parsed.at, data: parsed.data, stale: true };
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeSessionScreenerCache(feed: string, entry: { at: number; data: GeckoScreenerTokenRow[] }): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.setItem(`${GECKO_STORAGE_PREFIX}${feed}`, JSON.stringify(entry));
    if (entry.data.length > 0) {
      sessionStorage.setItem(`${GECKO_STALE_STORAGE_PREFIX}${feed}`, JSON.stringify(entry));
    }
  } catch {
    // ignore storage quota errors
  }
}

export interface GeckoScreenerTokenRow {
  readonly poolAddress: string;
  readonly pairLabel: string;
  readonly dexId: string;
  readonly coinType: string;
  readonly normalizedCoinType: string;
  readonly symbol: string;
  readonly name: string;
  readonly iconUrl?: string;
  readonly priceUsd: number;
  readonly priceChange1h: number;
  readonly priceChange24h: number;
  readonly volume24hUsd: number;
  readonly liquidityUsd: number;
  readonly fdvUsd: number;
  readonly buys24h: number;
  readonly sells24h: number;
  readonly poolCreatedAtIso: string | null;
  readonly poolUrl: string;
}

export interface GeckoExecutedTrade {
  readonly txHash: string;
  readonly blockNumber: number;
  readonly timestampIso: string;
  readonly makerAddress: string;
  readonly kind: 'buy' | 'sell';
  readonly tokenAmount: number;
  readonly priceUsd: number;
  readonly volumeUsd: number;
  readonly isAnomalous: boolean;
}

export interface GeckoOhlcvCandle {
  readonly timeSec: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly volumeBase: number;
}

export type PoolFlowVerdict = 'ORGANIC_FLOW' | 'BOT_HEAVY' | 'WASH_RISK' | 'RATE_LIMITED' | 'NO_TRADES';

export interface PoolTapeForensicsReport {
  readonly live: boolean;
  readonly tradesLive: boolean;
  readonly poolAddress: string;
  readonly totalTrades: number;
  readonly uniqueWallets: number;
  readonly buyCount: number;
  readonly sellCount: number;
  readonly buyVolumeUsd: number;
  readonly sellVolumeUsd: number;
  readonly pingPongWalletCount: number;
  readonly pingPongVolumeUsd: number;
  readonly pingPongVolumeSharePct: number;
  readonly top3WalletVolumeSharePct: number;
  readonly sameBlockBurstCount: number;
  readonly maxBuysInSingleBlock: number;
  readonly whaleBuyUsd: number;
  readonly whaleSellUsd: number;
  readonly netWhaleFlowUsd: number;
  readonly largestTradeUsd: number;
  readonly flowVerdict: PoolFlowVerdict;
  readonly flowSummary: string;
  readonly recentTrades: GeckoExecutedTrade[];
  readonly candles: GeckoOhlcvCandle[];
  readonly fetchedAtMs: number;
  readonly stale?: boolean;
  readonly asOfIso?: string;
  readonly error?: string;
}

export interface RawGeckoTradeItem {
  attributes?: {
    block_number?: number;
    block_timestamp?: string;
    tx_hash?: string;
    tx_from_address?: string;
    kind?: string;
    from_token_amount?: string | number;
    to_token_amount?: string | number;
    price_from_in_usd?: string | number;
    price_to_in_usd?: string | number;
    volume_in_usd?: string | number;
    is_anomalous?: boolean;
  };
}

interface RawGeckoPoolResponse {
  data?: Array<{
    id?: string;
    attributes?: {
      name?: string;
      address?: string;
      base_token_price_usd?: string | number;
      fdv_usd?: string | number;
      reserve_in_usd?: string | number;
      pool_created_at?: string;
      price_change_percentage?: { h1?: string | number; h24?: string | number };
      volume_usd?: { h24?: string | number };
      transactions?: { h24?: { buys?: number; sells?: number } };
    };
    relationships?: {
      base_token?: { data?: { id?: string } };
      quote_token?: { data?: { id?: string } };
      dex?: { data?: { id?: string } };
    };
  }>;
  included?: Array<{
    id?: string;
    type?: string;
    attributes?: {
      address?: string;
      name?: string;
      symbol?: string;
      image_url?: string | null;
    };
  }>;
}

function normCoinKey(raw: string): string {
  const parts = raw.trim().split('::');
  if (parts.length !== 3) return raw.trim().toLowerCase();
  return `${padSuiHex64(parts[0]!)}::${parts[1]!.toLowerCase()}::${parts[2]!.toLowerCase()}`;
}

function stripNetworkPrefix(id?: string): string {
  if (!id) return '';
  return id.replace(/^sui-network_/i, '').trim();
}

const screenerCache = new Map<string, { at: number; data: GeckoScreenerTokenRow[] }>();
const tapeCache = new Map<string, { at: number; data: PoolTapeForensicsReport }>();

function mergeAbort(userSignal: AbortSignal | undefined, timeoutMs: number) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new Error(`GeckoTerminal timeout after ${timeoutMs}ms`)), timeoutMs);
  const onAbort = () => ac.abort(userSignal?.reason ?? new Error('Aborted'));
  if (userSignal) {
    if (userSignal.aborted) ac.abort(userSignal.reason ?? new Error('Aborted'));
    else userSignal.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: ac.signal,
    cleanup: () => {
      clearTimeout(timer);
      userSignal?.removeEventListener('abort', onAbort);
    },
  };
}

/**
 * Pure trade-flow & wash-trading analyzer for executed Sui DEX trades.
 * Unit-tested independently of live network calls.
 */
export function analyzeExecutedPoolTrades(rawTrades: readonly RawGeckoTradeItem[]): Omit<
  PoolTapeForensicsReport,
  'live' | 'tradesLive' | 'poolAddress' | 'candles' | 'fetchedAtMs' | 'error'
> {
  const trades: GeckoExecutedTrade[] = [];
  const walletStats = new Map<string, { buys: number; sells: number; volUsd: number }>();
  const buysByBlock = new Map<number, number>();

  let buyCount = 0;
  let sellCount = 0;
  let buyVolumeUsd = 0;
  let sellVolumeUsd = 0;
  let whaleBuyUsd = 0;
  let whaleSellUsd = 0;
  let largestTradeUsd = 0;

  for (const item of rawTrades) {
    const a = item.attributes;
    if (!a) continue;
    const kind: 'buy' | 'sell' = String(a.kind ?? '').toLowerCase() === 'sell' ? 'sell' : 'buy';
    const volumeUsd = Math.max(0, Number(a.volume_in_usd ?? 0) || 0);
    const maker = String(a.tx_from_address ?? '').trim().toLowerCase();
    const blockNumber = Number(a.block_number ?? 0) || 0;
    const tokenAmount =
      kind === 'buy'
        ? Number(a.to_token_amount ?? 0) || 0
        : Number(a.from_token_amount ?? 0) || 0;
    const priceUsd =
      kind === 'buy'
        ? Number(a.price_to_in_usd ?? 0) || 0
        : Number(a.price_from_in_usd ?? 0) || 0;

    trades.push({
      txHash: String(a.tx_hash ?? ''),
      blockNumber,
      timestampIso: String(a.block_timestamp ?? ''),
      makerAddress: maker,
      kind,
      tokenAmount,
      priceUsd,
      volumeUsd,
      isAnomalous: Boolean(a.is_anomalous),
    });

    if (kind === 'buy') {
      buyCount += 1;
      buyVolumeUsd += volumeUsd;
      if (blockNumber > 0) buysByBlock.set(blockNumber, (buysByBlock.get(blockNumber) ?? 0) + 1);
      if (volumeUsd >= 500) whaleBuyUsd += volumeUsd;
    } else {
      sellCount += 1;
      sellVolumeUsd += volumeUsd;
      if (volumeUsd >= 500) whaleSellUsd += volumeUsd;
    }
    if (volumeUsd > largestTradeUsd) largestTradeUsd = volumeUsd;

    if (maker) {
      const ws = walletStats.get(maker) ?? { buys: 0, sells: 0, volUsd: 0 };
      if (kind === 'buy') ws.buys += 1;
      else ws.sells += 1;
      ws.volUsd += volumeUsd;
      walletStats.set(maker, ws);
    }
  }

  const totalVolumeUsd = buyVolumeUsd + sellVolumeUsd;
  let pingPongWalletCount = 0;
  let pingPongVolumeUsd = 0;
  const walletVolumes: number[] = [];

  for (const ws of walletStats.values()) {
    walletVolumes.push(ws.volUsd);
    if (ws.buys >= 1 && ws.sells >= 1) {
      pingPongWalletCount += 1;
      pingPongVolumeUsd += ws.volUsd;
    }
  }

  walletVolumes.sort((a, b) => b - a);
  const top3Vol = walletVolumes.slice(0, 3).reduce((acc, v) => acc + v, 0);
  const top3WalletVolumeSharePct = totalVolumeUsd > 0 ? Number(((top3Vol / totalVolumeUsd) * 100).toFixed(1)) : 0;
  const pingPongVolumeSharePct =
    totalVolumeUsd > 0 ? Number(((pingPongVolumeUsd / totalVolumeUsd) * 100).toFixed(1)) : 0;

  let sameBlockBurstCount = 0;
  let maxBuysInSingleBlock = 0;
  for (const cnt of buysByBlock.values()) {
    if (cnt > maxBuysInSingleBlock) maxBuysInSingleBlock = cnt;
    if (cnt >= 3) sameBlockBurstCount += 1;
  }

  const netWhaleFlowUsd = Number((whaleBuyUsd - whaleSellUsd).toFixed(2));
  let flowVerdict: PoolFlowVerdict = 'ORGANIC_FLOW';
  let flowSummary = `Healthy trade mix across ${walletStats.size} unique wallets in the last ${trades.length} executed trades.`;

  if (
    trades.length >= 12 &&
    ((walletStats.size <= 5 && pingPongVolumeSharePct >= 55) ||
      (pingPongWalletCount <= 3 && pingPongVolumeSharePct >= 55 && top3WalletVolumeSharePct >= 75))
  ) {
    flowVerdict = 'WASH_RISK';
    flowSummary = `${pingPongWalletCount} wallet(s) concentrated inside ${walletStats.size} total traders both bought and sold back-and-forth, accounting for ${pingPongVolumeSharePct}% of sampled volume.`;
  } else if (trades.length >= 8 && (pingPongVolumeSharePct >= 30 || sameBlockBurstCount >= 2 || top3WalletVolumeSharePct >= 60)) {
    flowVerdict = 'BOT_HEAVY';
    flowSummary =
      walletStats.size >= 12 && top3WalletVolumeSharePct < 75
        ? `Active two-sided bot/arbitrage flow across ${walletStats.size} unique wallets (${pingPongVolumeSharePct}% two-sided volume; top 3 drive ${top3WalletVolumeSharePct}%) — common for market-making/arbitrage bots on liquid pools and not proof of wash trading.`
        : `Elevated bot/arb activity: top 3 wallets drive ${top3WalletVolumeSharePct}% of volume${sameBlockBurstCount > 0 ? ` with ${sameBlockBurstCount} same-block buy burst(s)` : ''}.`;
  }

  return {
    totalTrades: trades.length,
    uniqueWallets: walletStats.size,
    buyCount,
    sellCount,
    buyVolumeUsd: Number(buyVolumeUsd.toFixed(2)),
    sellVolumeUsd: Number(sellVolumeUsd.toFixed(2)),
    pingPongWalletCount,
    pingPongVolumeUsd: Number(pingPongVolumeUsd.toFixed(2)),
    pingPongVolumeSharePct,
    top3WalletVolumeSharePct,
    sameBlockBurstCount,
    maxBuysInSingleBlock,
    whaleBuyUsd: Number(whaleBuyUsd.toFixed(2)),
    whaleSellUsd: Number(whaleSellUsd.toFixed(2)),
    netWhaleFlowUsd,
    largestTradeUsd: Number(largestTradeUsd.toFixed(2)),
    flowVerdict,
    flowSummary,
    recentTrades: trades.slice(0, 25),
  };
}

export const STABLE_COIN_SYMBOLS: ReadonlySet<string> = new Set([
  'USDC', 'USDT', 'USDSUI', 'AUSD', 'BUCK', 'SUIUSDE', 'WUSDC', 'WUSDT', 'USDB',
]);

export const ESTABLISHED_BLUECHIP_SYMBOLS: ReadonlySet<string> = new Set([
  'SUI', 'LOFI', 'WAL', 'DEEP', 'CETUS', 'NS', 'SCA', 'HASUI', 'AFSUI', 'SEND', 'BLUE',
  ...STABLE_COIN_SYMBOLS,
]);

/** Returns true when BOTH legs of a pair label (e.g. "USDSUI / USDC") are stablecoins. */
export function isPureStablePool(pairLabel: string): boolean {
  const parts = pairLabel.split('/').map((p) => p.trim().toUpperCase().split(/\s+/)[0] ?? '');
  if (parts.length < 2) return false;
  return STABLE_COIN_SYMBOLS.has(parts[0]!) && STABLE_COIN_SYMBOLS.has(parts[1]!);
}

export interface RealPoolInflowRow {
  readonly poolAddress: string;
  readonly matchedPoolAddress?: string;
  readonly pairLabel: string;
  readonly dexId: string;
  readonly coinType: string;
  readonly normalizedCoinType: string;
  readonly symbol: string;
  readonly name: string;
  readonly iconUrl?: string;
  readonly volume24hUsd: number;
  readonly buyVolumeUsd: number;
  readonly sellVolumeUsd: number;
  readonly netInflowUsd: number;
  readonly totalTradesSampled: number;
  readonly venueSource?: 'gecko_primary' | 'deepbook_v3' | 'gecko_fallback_pool' | 'sui_graphql_onchain' | 'sui_graphql_verify';
  readonly status?: 'OK' | 'QUIET_ZERO_TRADES' | 'UNSUPPORTED_DEX_TAPE' | 'UNINDEXED' | 'RATE_LIMITED' | 'UPSTREAM_ERROR';
  readonly metricScope?: 'POOL_EXACT' | 'TOKEN_CLOB_PROXY';
  readonly stale?: boolean;
  readonly asOfIso?: string;
  readonly washSuspect?: boolean;
  readonly washReason?: string;
  readonly poolUrl: string;
}

export interface RealInflowLeaderboardResult {
  readonly rows: RealPoolInflowRow[];
  readonly rateLimited: boolean;
  readonly stale?: boolean;
  readonly asOfIso?: string;
  readonly fetchedAtMs: number;
}

export async function fetchGeckoTerminalPoolsLive(
  feed: 'trending_pools' | 'new_pools' | 'top_volume',
  options?: { signal?: AbortSignal; timeoutMs?: number },
): Promise<GeckoScreenerTokenRow[]> {
  const cached = screenerCache.get(feed);
  if (cached && Date.now() - cached.at < GECKO_CACHE_TTL_MS) return cached.data;
  const persisted = readSessionScreenerCache(feed, false);
  if (persisted) {
    screenerCache.set(feed, persisted);
    return persisted.data;
  }
  const staleFallback = () => cached?.data ?? readSessionScreenerCache(feed, true)?.data ?? [];

  const endpoint =
    feed === 'top_volume'
      ? `${GECKOTERMINAL_API_BASE}/networks/sui-network/pools?sort=h24_volume_usd_desc&include=base_token,quote_token,dex`
      : `${GECKOTERMINAL_API_BASE}/networks/sui-network/${feed}?include=base_token,quote_token,dex`;

  const { signal, cleanup } = mergeAbort(options?.signal, options?.timeoutMs ?? 12_000);
  try {
    let res: Response | null = null;
    if (typeof window !== 'undefined') {
      // Prefer Cloudflare Worker 60s edge cache + coalescing + stale KV fallback first.
      try {
        const edgeRes = await fetch(`/api/edge/market/gecko-screener?feed=${encodeURIComponent(feed)}`, {
          headers: { Accept: 'application/json' },
          signal,
        });
        if (edgeRes.ok) {
          const edgeJson = (await edgeRes.json()) as RawGeckoPoolResponse & { rateLimited?: boolean };
          if (edgeJson.rateLimited) {
            return staleFallback();
          }
          if (Array.isArray(edgeJson.data) && edgeJson.data.length > 0) {
            res = new Response(JSON.stringify(edgeJson), { status: 200, headers: edgeRes.headers });
          }
        }
      } catch {
        // Local Vite-only dev without Worker proxy falls back to paced direct call below.
      }
    }
    if (!res) {
      if (typeof window !== 'undefined' && !(typeof import.meta !== 'undefined' && (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV)) {
        return staleFallback();
      }
      if (Date.now() < getGroupCooldownUntil('other')) return staleFallback();
      res = await scheduleGeckoDirectFetch(endpoint, signal);
    }
    if (!res || res.status === 429) return staleFallback();
    if (!res.ok) throw new Error(`GeckoTerminal ${feed} HTTP ${res.status}`);
    const json = (await res.json()) as RawGeckoPoolResponse & { rateLimited?: boolean };
    if (json.rateLimited) return staleFallback();
    const includedTokens = new Map<string, { address: string; name: string; symbol: string; imageUrl?: string }>();
    for (const inc of json.included ?? []) {
      if (inc.type !== 'token' || !inc.id) continue;
      const addr = String(inc.attributes?.address ?? stripNetworkPrefix(inc.id));
      const rawImg = inc.attributes?.image_url;
      const img = rawImg && rawImg.startsWith('https://') ? rawImg : undefined;
      includedTokens.set(inc.id, {
        address: addr,
        name: String(inc.attributes?.name ?? ''),
        symbol: String(inc.attributes?.symbol ?? ''),
        imageUrl: img,
      });
    }

    const byCoin = new Map<string, GeckoScreenerTokenRow>();
    for (const item of json.data ?? []) {
      const a = item.attributes;
      if (!a?.address) continue;
      const baseId = item.relationships?.base_token?.data?.id ?? '';
      const baseTok = includedTokens.get(baseId);
      const coinType = baseTok?.address || stripNetworkPrefix(baseId);
      if (!coinType.includes('::')) continue;
      const norm = normCoinKey(coinType);
      const liq = Math.max(0, Number(a.reserve_in_usd ?? 0) || 0);
      const existing = byCoin.get(norm);
      if (existing && existing.liquidityUsd >= liq) continue;

      const pairName = String(a.name ?? baseTok?.symbol ?? 'POOL');
      const dexId = stripNetworkPrefix(item.relationships?.dex?.data?.id) || 'dex';
      const sym = baseTok?.symbol || pairName.split('/')[0]?.trim() || 'COIN';
      byCoin.set(norm, {
        poolAddress: a.address,
        pairLabel: pairName,
        dexId,
        coinType,
        normalizedCoinType: norm,
        symbol: sym,
        name: baseTok?.name || sym,
        iconUrl: baseTok?.imageUrl,
        priceUsd: Number(a.base_token_price_usd ?? 0) || 0,
        priceChange1h: Number(a.price_change_percentage?.h1 ?? 0) || 0,
        priceChange24h: Number(a.price_change_percentage?.h24 ?? 0) || 0,
        volume24hUsd: Number(a.volume_usd?.h24 ?? 0) || 0,
        liquidityUsd: liq,
        fdvUsd: Number(a.fdv_usd ?? 0) || 0,
        buys24h: Number(a.transactions?.h24?.buys ?? 0) || 0,
        sells24h: Number(a.transactions?.h24?.sells ?? 0) || 0,
        poolCreatedAtIso: a.pool_created_at ?? null,
        poolUrl: `https://www.geckoterminal.com/sui-network/pools/${a.address}`,
      });
    }

    const rows = Array.from(byCoin.values());
    const entry = { at: Date.now(), data: rows };
    screenerCache.set(feed, entry);
    writeSessionScreenerCache(feed, entry);
    return rows;
  } catch {
    return staleFallback();
  } finally {
    cleanup();
  }
}

export async function fetchGeckoTopVolumePoolsLive(options?: {
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<GeckoScreenerTokenRow[]> {
  return fetchGeckoTerminalPoolsLive('top_volume', options);
}

const inflowCacheKey = 'glacier-gt-inflow-v1';
let inflowMemCache: { at: number; data: RealInflowLeaderboardResult } | null = null;

/**
 * Computes real executed USD `buyVolumeUsd - sellVolumeUsd` from GeckoTerminal `/trades`
 * across top-volume Sui pools, excluding pure stable-to-stable pools (`USDC/USDT`, `USDSUI/USDC`, etc.).
 * Never invents synthetic inflow approximations.
 */
export async function fetchGeckoRealInflowLeaderboardLive(options?: {
  maxPools?: number;
  signal?: AbortSignal;
}): Promise<RealInflowLeaderboardResult> {
  if (inflowMemCache && Date.now() - inflowMemCache.at < GECKO_CACHE_TTL_MS) {
    return inflowMemCache.data;
  }
  try {
    if (typeof sessionStorage !== 'undefined') {
      const raw = sessionStorage.getItem(inflowCacheKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { at?: number; data?: RealInflowLeaderboardResult };
        if (typeof parsed.at === 'number' && parsed.data && Date.now() - parsed.at < GECKO_CACHE_TTL_MS) {
          inflowMemCache = { at: parsed.at, data: parsed.data };
          return parsed.data;
        }
      }
    }
  } catch {
    // ignore storage errors
  }

  // Always allow Worker `/api/edge/market/*` backups to answer even while client Gecko cooldown is active!
  const maxPools = Math.max(1, Math.min(10, options?.maxPools ?? 8));
  const topPools = await fetchGeckoTopVolumePoolsLive({ signal: options?.signal });
  const eligible = topPools
    .filter((p) => p.volume24hUsd > 0 && !isPureStablePool(p.pairLabel) && !isSpoofedLiquidityPool(p.liquidityUsd, p.volume24hUsd))
    .sort((a, b) => b.volume24hUsd - a.volume24hUsd)
    .slice(0, maxPools);

  if (eligible.length === 0) {
    return {
      rows: [],
      rateLimited: Date.now() < geckoCooldownUntil,
      fetchedAtMs: Date.now(),
    };
  }

  const rows: RealPoolInflowRow[] = [];
  let rateLimited = false;
  let anyStale = false;
  let oldestAsOfMs = Infinity;
  const byPool = await fetchPoolInflowBatchLive(
    eligible.map((p) => ({
      poolAddress: p.poolAddress,
      coinType: p.coinType,
      symbol: p.symbol,
    })),
    { signal: options?.signal },
  );

  for (const pool of eligible) {
    const snap = byPool.get(pool.poolAddress.toLowerCase());
    if (!snap || snap.totalTradesSampled === 0) {
      if (snap?.rateLimited || snap?.status === 'RATE_LIMITED') rateLimited = true;
      continue;
    }
    if (snap.stale) {
      anyStale = true;
      const ms = Date.parse(snap.asOfIso ?? '');
      if (Number.isFinite(ms) && ms < oldestAsOfMs) oldestAsOfMs = ms;
    }
    rows.push({
      poolAddress: pool.poolAddress,
      ...(snap.matchedPoolAddress ? { matchedPoolAddress: snap.matchedPoolAddress } : {}),
      pairLabel: pool.pairLabel,
      dexId: pool.dexId,
      coinType: pool.coinType,
      normalizedCoinType: pool.normalizedCoinType,
      symbol: pool.symbol,
      name: pool.name,
      iconUrl: pool.iconUrl,
      volume24hUsd: pool.volume24hUsd,
      buyVolumeUsd: snap.buyVolumeUsd,
      sellVolumeUsd: snap.sellVolumeUsd,
      netInflowUsd: snap.netInflowUsd,
      totalTradesSampled: snap.totalTradesSampled,
      venueSource: snap.venueSource,
      status: snap.status,
      stale: snap.stale,
      asOfIso: snap.asOfIso,
      ...(snap.washSuspect ? { washSuspect: true, washReason: snap.washReason } : {}),
      poolUrl: pool.poolUrl,
    });
  }

  rows.sort((a, b) => b.netInflowUsd - a.netInflowUsd);
  const result: RealInflowLeaderboardResult = {
    rows,
    rateLimited,
    stale: anyStale,
    asOfIso: Number.isFinite(oldestAsOfMs) ? new Date(oldestAsOfMs).toISOString() : new Date().toISOString(),
    fetchedAtMs: Date.now(),
  };
  if (rows.length > 0) {
    const entry = { at: Date.now(), data: result };
    inflowMemCache = entry;
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(inflowCacheKey, JSON.stringify(entry));
      }
    } catch {
      // ignore storage errors
    }
  }
  return result;
}

export async function fetchPoolTapeAndWashAnalysisLive(
  poolAddress: string,
  options?: { coinType?: string; signal?: AbortSignal; timeoutMs?: number },
): Promise<PoolTapeForensicsReport> {
  const cleanPool = poolAddress.trim().toLowerCase();
  const cacheKey = options?.coinType ? `coin:${normCoinKey(options.coinType)}` : `pool:${cleanPool}`;
  const cached = tapeCache.get(cacheKey);
  if (cached && Date.now() - cached.at < (cached.data.live ? GECKO_CACHE_TTL_MS : 60_000)) return cached.data;

  const empty = (
    error: string,
    verdict: PoolFlowVerdict = 'NO_TRADES',
  ): PoolTapeForensicsReport => ({
    live: false,
    tradesLive: false,
    poolAddress: cleanPool,
    totalTrades: 0,
    uniqueWallets: 0,
    buyCount: 0,
    sellCount: 0,
    buyVolumeUsd: 0,
    sellVolumeUsd: 0,
    pingPongWalletCount: 0,
    pingPongVolumeUsd: 0,
    pingPongVolumeSharePct: 0,
    top3WalletVolumeSharePct: 0,
    sameBlockBurstCount: 0,
    maxBuysInSingleBlock: 0,
    whaleBuyUsd: 0,
    whaleSellUsd: 0,
    netWhaleFlowUsd: 0,
    largestTradeUsd: 0,
    flowVerdict: verdict,
    flowSummary: error,
    recentTrades: [],
    candles: [],
    fetchedAtMs: Date.now(),
    error,
  });

  if (!options?.coinType && !/^0x[0-9a-f]{16,64}$/.test(cleanPool)) return empty('No valid pool address.');
  // Do NOT abort before calling `/api/edge/market/*`: Worker serves live keyless Sui GraphQL / backup tiers even during Gecko cooldown!
  const { signal, cleanup } = mergeAbort(options?.signal, options?.timeoutMs ?? 12_000);
  try {
    // Route browser tape lookups through the Worker first even when `poolAddress` is omitted
    // (Worker resolves via DexScreener + Native Directory + DefiLlama + GraphQL with zero browser-direct 429!)
    const targetPool = cleanPool;
    const coinQs = options?.coinType ? `&coinType=${encodeURIComponent(options.coinType.trim())}` : '';
    const hasPool = /^0x[0-9a-f]{16,64}$/.test(targetPool);
    const fetchOhlcvViaEdgeOrDirect = async (): Promise<Response | null> => {
      if (typeof window !== 'undefined') {
        try {
          const qs = hasPool ? `poolAddress=${encodeURIComponent(targetPool)}&tf=1h${coinQs}` : `tf=1h${coinQs}`;
          const edgeRes = await fetch(`/api/edge/market/pool-ohlcv?${qs}`, {
            headers: { Accept: 'application/json' },
            signal,
          });
          if (edgeRes.ok) return edgeRes;
          if (edgeRes.status !== 404) return edgeRes;
        } catch {
          // Pure static local dev without Worker falls back below
        }
      }
      if (!hasPool || (typeof window !== 'undefined' && !(typeof import.meta !== 'undefined' && (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV))) {
        return null;
      }
      return scheduleGeckoDirectFetch(
        `${GECKOTERMINAL_API_BASE}/networks/sui-network/pools/${targetPool}/ohlcv/hour?limit=24`,
        signal,
      );
    };

    const fetchTradesViaEdgeOrDirect = async (): Promise<Response | null> => {
      if (!hasPool) return null;
      if (typeof window !== 'undefined') {
        try {
          const edgeRes = await fetch(
            `/api/edge/market/pool-trades?poolAddress=${encodeURIComponent(targetPool)}${coinQs}`,
            { headers: { Accept: 'application/json' }, signal },
          );
          if (edgeRes.ok) return edgeRes;
          if (edgeRes.status !== 404) return edgeRes;
        } catch {
          // Pure static local dev without Worker falls back below
        }
      }
      if (typeof window !== 'undefined' && !(typeof import.meta !== 'undefined' && (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV)) {
        return null;
      }
      return scheduleGeckoDirectFetch(
        `${GECKOTERMINAL_API_BASE}/networks/sui-network/pools/${targetPool}/trades`,
        signal,
      );
    };

    const [tradesRes, ohlcvRes] = await Promise.all([
      fetchTradesViaEdgeOrDirect(),
      fetchOhlcvViaEdgeOrDirect(),
    ]);
    const anyStaleHeader =
      tradesRes?.headers.get('X-Glacier-Stale') === '1' ||
      ohlcvRes?.headers.get('X-Glacier-Stale') === '1';
    const headerAsOf =
      tradesRes?.headers.get('X-Glacier-As-Of') ??
      ohlcvRes?.headers.get('X-Glacier-As-Of') ??
      new Date().toISOString();

    const tradesJson = tradesRes?.ok
      ? ((await tradesRes.json()) as {
          data?: RawGeckoTradeItem[];
          rateLimited?: boolean;
          unindexed?: boolean;
          status?: string;
        })
      : { data: [], rateLimited: tradesRes?.status === 429, unindexed: tradesRes?.status === 404, status: tradesRes?.status === 404 ? 'UNINDEXED' : undefined };
    const ohlcvJson = ohlcvRes?.ok
      ? ((await ohlcvRes.json()) as {
          data?: { attributes?: { ohlcv_list?: number[][] } };
          rateLimited?: boolean;
          unindexed?: boolean;
          status?: string;
        })
      : { data: { attributes: { ohlcv_list: [] } }, rateLimited: ohlcvRes?.status === 429, unindexed: ohlcvRes?.status === 404, status: ohlcvRes?.status === 404 ? 'UNINDEXED' : undefined };

    const rawList = Array.isArray(tradesJson.data) ? tradesJson.data : [];
    const rawCandles = ohlcvJson?.data?.attributes?.ohlcv_list ?? [];
    const candles: GeckoOhlcvCandle[] = rawCandles
      .filter((c) => Array.isArray(c) && c.length >= 6)
      .map((c) => ({
        timeSec: Number(c[0] ?? 0),
        open: Number(c[1] ?? 0),
        high: Number(c[2] ?? 0),
        low: Number(c[3] ?? 0),
        close: Number(c[4] ?? 0),
        volumeBase: Number(c[5] ?? 0),
      }))
      .sort((a, b) => a.timeSec - b.timeSec);

    const tradesWasRateLimited = tradesRes?.status === 429 || Boolean(tradesJson.rateLimited);
    const ohlcvWasRateLimited = ohlcvRes?.status === 429 || Boolean(ohlcvJson?.rateLimited);
    const tradesWasUnindexed =
      tradesRes?.status === 404 || Boolean(tradesJson.unindexed) || tradesJson.status === 'UNINDEXED';
    const ohlcvWasUnindexed =
      ohlcvRes?.status === 404 || Boolean(ohlcvJson?.unindexed) || ohlcvJson?.status === 'UNINDEXED';
    if (tradesWasRateLimited || ohlcvWasRateLimited) {
      if (cached && cached.data.live) {
        return { ...cached.data, stale: true, asOfIso: cached.data.asOfIso ?? new Date(cached.at).toISOString() };
      }
    }

    if (rawList.length === 0 && candles.length === 0) {
      const rateLimited = tradesWasRateLimited || ohlcvWasRateLimited;
      const unindexed = !rateLimited && (tradesWasUnindexed || ohlcvWasUnindexed);
      const miss = empty(
        rateLimited
          ? 'Rate-limited by GeckoTerminal — try again in a few seconds.'
          : unindexed
            ? 'Pool not indexed on GeckoTerminal (UNINDEXED).'
            : 'No recent executed trades indexed for this pool.',
        rateLimited ? 'RATE_LIMITED' : 'NO_TRADES',
      );
      if (!rateLimited) tapeCache.set(cacheKey, { at: Date.now(), data: miss });
      return miss;
    }

    const tradesRateLimited = tradesWasRateLimited || (!tradesRes?.ok && !tradesWasUnindexed && rawList.length === 0);
    if (rawList.length === 0) {
      const report: PoolTapeForensicsReport = {
        ...empty(
          tradesRateLimited
            ? 'Trade tape rate-limited by GeckoTerminal (HTTP 429) — showing 24h candles only; wash-trade stats unavailable.'
            : tradesWasUnindexed
              ? 'Trade tape not indexed on GeckoTerminal (UNINDEXED) — showing 24h candles only; wash-trade stats unavailable.'
              : 'No recent executed trades returned for this pool — wash-trade stats unavailable.',
          tradesRateLimited ? 'RATE_LIMITED' : 'NO_TRADES',
        ),
        live: candles.length > 0,
        tradesLive: false,
        poolAddress: targetPool,
        candles,
        stale: anyStaleHeader,
        asOfIso: headerAsOf,
      };
      if (!tradesRateLimited && !anyStaleHeader) tapeCache.set(cacheKey, { at: Date.now(), data: report });
      return report;
    }

    const analysis = analyzeExecutedPoolTrades(rawList);
    const report: PoolTapeForensicsReport = {
      live: true,
      tradesLive: true,
      poolAddress: targetPool,
      ...analysis,
      candles,
      stale: anyStaleHeader,
      asOfIso: headerAsOf,
      fetchedAtMs: Date.now(),
    };
    if (!anyStaleHeader) tapeCache.set(cacheKey, { at: Date.now(), data: report });
    return report;
  } catch (err) {
    return empty(err instanceof Error ? err.message : 'Unable to fetch trade tape.');
  } finally {
    cleanup();
  }
}
