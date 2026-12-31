/**
 * GLACIER (`LOFI CITADEL`) — Hardened Cloudflare Edge Worker (`apps/web/worker/index.ts`).
 *
 * Serves static SPA assets via `env.ASSETS.fetch(request)` while enforcing:
 *   - Per-IP sliding-window rate limits (stricter on paid `/api/edge/intel/*` routes)
 *   - Strict same-origin / allowlisted CORS (zero `Access-Control-Allow-Origin: *`)
 *   - Canonical allowlisted cache keys + `balances-at` caching + 404/429 negative caching
 *   - Upstream `AbortSignal.timeout(8000)` + 2 MB bounded streaming payload cap
 *   - Unified CSP, HSTS, X-Frame-Options, X-Content-Type-Options on ALL responses
 *   - Real `404` (`Cache-Control: no-store`) for superseded `/assets/*` hashed chunks
 *   - Strictly server-side API keys (`env.TIDE_API_KEY`, `env.INODRA_API_KEY`) — NEVER leaked
 */

import type { EdgeErrorCode } from '@lofi-citadel/shared-types';
import {
  auditWebsiteUrlServer,
  checkMystenBlocklists,
  classifyForensicsServer,
  type ForensicsScoreInput,
} from '../../../packages/edge-intel/src/index.js';
import { decodePtb } from '../../../packages/ptb-checker/src/index.js';
import {
  buildLlmsTxt,
  buildMcpManifest,
  createSquadDebateSseStream,
  runContractInterrogation,
  runIntentToPtbPlanner,
  runRoastOrFlexCard,
  type HolderAttributionEvidenceInput,
  type WorkersAiLike,
} from './aiOrchestratorEdge.js';
import {
  SCALLOP_MAINNET_MARKET_TABLES,
  buildScallopOnChainGraphqlQuery,
  parseScallopOnChainMarket,
  type LlamaCoinPriceMap,
  type ScallopOnChainGqlTables,
} from '../../../packages/sui-engine/src/live/scallopRiskClient.js';
import {
  parseBluefinPools,
  parseCetusDlmmPools,
  parseMomentumPools,
  parseTurbosPools,
  type MultiDexYieldPoolRow,
  type MultiDexYieldVenue,
} from '../../../packages/sui-engine/src/live/multiDexYieldClient.js';
import {
  VERIFIED_SUI_TOKENS,
  VERIFIED_SUI_TOKEN_BY_NORM,
  batchFetchOnChainPoolSwaps,
  batchVerifyPoolsOnChain,
  buildScreenerBackupFromDexScreener,
  fetchBackupOhlcv,
  fetchOnChainPoolSwaps,
  normalizeSwapsToGeckoTrades,
  resolveTopPoolViaDexScreener,
  synthesizeOhlcvFromSwaps,
  type OnChainPoolVerification,
} from './onchainPoolSwaps.js';
import {
  buildScreenerFromNativeDirectory,
  fetchNativeAmmDirectory,
} from './nativeAmmDirectory.js';

export interface GlacierKvLike {
  get: (key: string) => Promise<string | null>;
  put: (key: string, value: string, options?: { expirationTtl?: number }) => Promise<void>;
}

export interface DurableObjectStubLike {
  fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}

export interface GlacierRateLimiterNamespace {
  idFromName: (name: string) => unknown;
  get: (id: unknown) => DurableObjectStubLike;
}

interface DurableObjectStateLike {
  storage: {
    get: <T>(key: string) => Promise<T | undefined>;
    put: <T>(key: string, value: T) => Promise<void>;
  };
}

/**
 * Atomic cross-isolate sliding-window rate limiter (SQLite-backed Durable Object, $0 Workers Free plan).
 * Guarantees strict per-IP global enforcement for `/api/edge/intel/url-audit` and `/api/edge/ai/*`
 * across every Cloudflare edge POP.
 */
export class GlacierRateLimiterDO {
  private readonly state: DurableObjectStateLike;

  constructor(state: DurableObjectStateLike) {
    this.state = state;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const maxRequests = Math.max(1, Math.min(500, Number(url.searchParams.get('max') ?? '20') || 20));
    const windowMs = Math.max(1_000, Math.min(300_000, Number(url.searchParams.get('windowMs') ?? '60000') || 60_000));
    const now = Date.now();
    const stored = (await this.state.storage.get<RateBucket>('b')) ?? null;
    if (!stored || stored.resetAt <= now) {
      await this.state.storage.put('b', { count: 1, resetAt: now + windowMs });
      return new Response(JSON.stringify({ allowed: true, retryAfterSec: 0 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (stored.count >= maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((stored.resetAt - now) / 1000));
      return new Response(JSON.stringify({ allowed: false, retryAfterSec }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    await this.state.storage.put('b', { count: stored.count + 1, resetAt: stored.resetAt });
    return new Response(JSON.stringify({ allowed: true, retryAfterSec: 0 }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}

export interface Env {
  ASSETS: {
    fetch: (request: Request) => Promise<Response>;
  };
  AI?: WorkersAiLike;
  GEMINI_API_KEY?: string;
  GROQ_API_KEY?: string;
  TIDE_API_KEY?: string;
  INODRA_API_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  AI_SESSION_TOKEN?: string;
  BUILD_VERSION?: string;
  EXTRA_ALLOWED_ORIGINS?: string;
  GLACIER_KV?: GlacierKvLike;
  RATE_LIMITER_DO?: GlacierRateLimiterNamespace;
}

const EDGE_CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; media-src 'self' blob: data:; worker-src 'self' blob:; connect-src 'self' https://fullnode.mainnet.sui.io https://fullnode.testnet.sui.io https://graphql.mainnet.sui.io https://graphql.testnet.sui.io https://deepbook-indexer.mainnet.mystenlabs.com https://deepbook-indexer.testnet.mystenlabs.com https://api-sui.cetus.zone https://aftermath.finance https://open-api.naviprotocol.io https://sdk.api.scallop.io https://api.llama.fi https://coins.llama.fi https://api.coinbase.com https://api.coingecko.com https://api.kraken.com https://api.gateio.ws https://api.dexscreener.com https://api.geckoterminal.com https://aggregator.walrus.space https://aggregator.walrus-mainnet.walrus.space https://wal-aggregator-mainnet.staketab.org https://walrus-mainnet-publisher-1.staketab.org https://upload-relay.mainnet.walrus.space https://publisher.walrus-testnet.walrus.space https://aggregator.walrus-testnet.walrus.space https://wal-aggregator-testnet.staketab.org https://wal-publisher-testnet.staketab.org https://walrus-testnet-publisher.nodes.guru https://walrus-testnet-aggregator.nodes.guru https://*.walrus.space https://fonts.googleapis.com https://fonts.gstatic.com blob: data:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; upgrade-insecure-requests";

const JSON_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'";
const HSTS_HEADER = 'max-age=31536000; includeSubDomains';
const UPSTREAM_TIMEOUT_MS = 8_000;
const MAX_UPSTREAM_BYTES = 2 * 1024 * 1024;
const NEGATIVE_CACHE_TTL_SEC = 45;

const PAID_RATE_LIMIT = { maxRequests: 30, windowMs: 60_000 };
const URL_AUDIT_RATE_LIMIT = { maxRequests: 20, windowMs: 60_000 };
const AI_RATE_LIMIT = { maxRequests: 12, windowMs: 60_000 };
const PUBLIC_RATE_LIMIT = { maxRequests: 120, windowMs: 60_000 };
const MARKET_READ_RATE_LIMIT = { maxRequests: 360, windowMs: 60_000 };
const GRAPHQL_RPC_RATE_LIMIT = { maxRequests: 90, windowMs: 60_000 };
const COMPUTE_HEAVY_RATE_LIMIT = { maxRequests: 18, windowMs: 60_000 };
const MAX_STALE_FALLBACK_SEC = 900;
const MAX_GRAPHQL_ALIASES = 16;
const MAX_GRAPHQL_DEPTH = 12;
const MAX_RATE_BUCKETS = 2_048;
// Aligned 1:1 with `@lofi-citadel/ptb-checker` PTB_MAX_BYTES (128 KiB raw bytes).
const MAX_PTB_DRYRUN_B64_CHARS = Math.ceil((128 * 1024 * 4) / 3) + 16;
const SENSITIVE_CAP_TYPE_RE = /(TreasuryCap|UpgradeCap|DenyCap(V2)?|AdminCap|OwnerCap|GuardianCap|AgentCap|MintCap|KioskOwnerCap|Publisher)/i;

// Privacy-first aggregate counters (zero wallet addresses, zero IPs, zero URLs stored!)
// Note: Cloudflare Workers freeze `Date.now()` / `new Date()` to epoch 0 at global module eval time,
// so `sinceIso` is initialized lazily on the first handled request instead of here.
const aggregateMetrics = {
  coinsScanned: 0,
  urlsAudited: 0,
  ptbsDryRun: 0,
  threatsFlagged: 0,
  sinceIso: '',
};

function ensureMetricsSinceIso(): string {
  if (!aggregateMetrics.sinceIso || aggregateMetrics.sinceIso.startsWith('1970-')) {
    aggregateMetrics.sinceIso = new Date().toISOString();
  }
  return aggregateMetrics.sinceIso;
}

const METRICS_KV_KEY = 'glacier:metrics:v1';
const OI_HISTORY_KV_PREFIX = 'glacier:oi:v1:';
const OI_HISTORY_ALL_KV_KEY = 'glacier:oi:v1:all';
const STALE_ALL_KV_KEY = 'glacier:stale:v1:all';
const STALE_HEAVY_KV_KEY = 'glacier:stale:heavy:v1';
const INFLOW_ALL_KV_KEY = 'glacier:inflow:v1:all';
const STALE_KV_WRITE_MIN_MS = 10 * 60_000;
const STALE_HEAVY_KV_WRITE_MIN_MS = 30 * 60_000; // <= 48 global KV writes/day
const INFLOW_KV_WRITE_MIN_MS = 10 * 60_000;
const INFLOW_KV_READ_MIN_MS = 30_000;
const INFLOW_STALE_MAX_AGE_MS = 24 * 3_600_000;
const INFLOW_MAX_PACKED_ENTRIES = 120;
const STALE_MAX_PACKED_ENTRIES = 40;
const STALE_MAX_ENTRY_CHARS = 24_000;
const STALE_MAX_PACKED_CHARS = 450_000;
const STALE_HEAVY_MAX_ENTRY_CHARS = 220_000;
const STALE_HEAVY_MAX_PACKED_CHARS = 900_000;
const METRICS_KV_WRITE_MIN_MS = 5 * 60_000; // <= 288 KV writes/day
const INFLOW_MAX_SUBREQUESTS = 36; // Safe margin below Cloudflare Free Tier 50 subrequests/req cap
const INFLOW_LIVE_WAVE_CAP = 25;
const CIRCUIT_5XX_THRESHOLD = 3;
const CIRCUIT_5XX_WINDOW_MS = 60_000;
const CIRCUIT_5XX_OPEN_MS = 30_000;
const CIRCUIT_429_DEFAULT_SEC = 45;
const CIRCUIT_429_MIN_SEC = 15;
const CIRCUIT_429_MAX_SEC = 120;

// Isolate-level in-flight coalescing + last-good stale fallback + circuit breakers for free-tier APIs
const inflightUpstream = new Map<string, Promise<{ status: number; body: string; contentType: string; asOfIso: string; retryAfterSec?: number }>>();
const lastGoodUpstream = new Map<string, { body: string; contentType: string; asOfIso: string }>();
const lastStaleKvWriteAt = new Map<string, number>();
const inflightTokPool = new Map<string, Promise<{ poolAddress: string | null; status: number; retryAfterSec?: number }>>();
let lastMetricsKvWriteAt = 0;
let cachedManifestCommit: string | null = null;

type UpstreamBreakerKey =
  | 'geckoterminal'
  | 'dexscreener'
  | 'deepbook'
  | 'scallop'
  | 'suigraphql'
  | 'defillama'
  | 'cetus'
  | 'bluefin'
  | 'turbos'
  | 'momentum'
  | 'tide'
  | 'inodra'
  | 'aftermath'
  | 'navi'
  | 'other';

interface BreakerState {
  openUntilMs: number;
  consecutive5xx: number;
  lastFailureAtMs: number;
  lastStatus: number;
}

const upstreamBreakers = new Map<UpstreamBreakerKey, BreakerState>();

interface PackedStaleRecord {
  body: string;
  asOfIso: string;
  savedAtMs: number;
}

let packedStaleMem: Record<string, PackedStaleRecord> | null = null;
let packedStaleLoaded = false;
let packedStaleDirty = false;
let lastPackedStaleKvWriteAt = 0;

let packedHeavyMem: Record<string, PackedStaleRecord> | null = null;
let packedHeavyLoaded = false;
let packedHeavyDirty = false;
let lastPackedHeavyKvWriteAt = 0;

interface PackedInflowEntry {
  poolAddress: string;
  matchedPoolAddress?: string;
  buyVolumeUsd: number;
  sellVolumeUsd: number;
  netInflowUsd: number;
  totalTradesSampled: number;
  fetchedAtMs: number;
  asOfIso?: string;
  stale?: boolean;
  retryAfterSec?: number;
  venueSource?: 'gecko_primary' | 'deepbook_v3' | 'gecko_fallback_pool' | 'sui_graphql_onchain' | 'sui_graphql_verify';
  metricScope?: 'POOL_EXACT' | 'TOKEN_CLOB_PROXY';
  status?: 'OK' | 'QUIET_ZERO_TRADES' | 'UNSUPPORTED_DEX_TAPE' | 'UNINDEXED' | 'RATE_LIMITED' | 'UPSTREAM_ERROR';
  copycatRejected?: boolean;
  washSuspect?: boolean;
  washReason?: string;
  upstreamStatus?: number;
}

const inflightPoolInflow = new Map<string, Promise<PackedInflowEntry>>();

export function validateReadOnlyGraphqlQuery(rawQuery: string): { ok: boolean; status?: 400 | 403; error?: string } {
  const stripped = rawQuery
    .replace(/#[^\n]*/g, ' ')
    .replace(/"""[\s\S]*?"""/g, '""')
    .replace(/"(?:\\.|[^"\\])*"/g, '""');

  if (/\b(mutation|subscription)\b/i.test(stripped)) {
    return { ok: false, status: 403, error: 'read_only_proxy' };
  }

  let parenDepth = 0;
  let braceDepth = 0;
  let maxBraceDepth = 0;
  let aliasCount = 0;
  for (let i = 0; i < stripped.length; i += 1) {
    const ch = stripped[i]!;
    if (ch === '(') parenDepth += 1;
    else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === '{') {
      braceDepth += 1;
      if (braceDepth > maxBraceDepth) maxBraceDepth = braceDepth;
    } else if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
    } else if (ch === ':' && parenDepth === 0) {
      aliasCount += 1;
    }
  }
  if (maxBraceDepth > MAX_GRAPHQL_DEPTH) {
    return { ok: false, status: 400, error: 'GRAPHQL_QUERY_COMPLEXITY_EXCEEDED' };
  }
  if (aliasCount > MAX_GRAPHQL_ALIASES) {
    return { ok: false, status: 400, error: 'GRAPHQL_QUERY_COMPLEXITY_EXCEEDED' };
  }
  return { ok: true };
}

let packedInflowMem: Record<string, PackedInflowEntry> = {};
let lastPackedInflowKvReadAt = 0;
let lastPackedInflowKvWriteAt = 0;
let packedInflowDirty = false;

let deepBookMetaMem: {
  atMs: number;
  activeMap: Map<string, { lastPrice: number; quoteVolume: number; quoteVolumeUsd: number; quoteSym: string; baseCoinTypeNorm: string }>;
  quoteUsdBySym: Map<string, number>;
} | null = null;

function upstreamHostKey(rawUrl: string): UpstreamBreakerKey {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    if (h.includes('geckoterminal.com')) return 'geckoterminal';
    if (h.includes('dexscreener.com')) return 'dexscreener';
    if (h.includes('deepbook-indexer')) return 'deepbook';
    if (h.includes('scallop.io')) return 'scallop';
    if (h.includes('graphql.mainnet.sui.io') || h.includes('graphql.testnet.sui.io')) return 'suigraphql';
    if (h.includes('llama.fi')) return 'defillama';
    if (h.includes('cetus.zone')) return 'cetus';
    if (h.includes('bluefin.io')) return 'bluefin';
    if (h.includes('turbos.finance')) return 'turbos';
    if (h.includes('mmt.finance')) return 'momentum';
    if (h.includes('tide.ad')) return 'tide';
    if (h.includes('inodra.com')) return 'inodra';
    if (h.includes('aftermath.finance')) return 'aftermath';
    if (h.includes('naviprotocol.io')) return 'navi';
    return 'other';
  } catch {
    return 'other';
  }
}

function parseRetryAfterSec(res: Response | null, fallbackSec = CIRCUIT_429_DEFAULT_SEC): number {
  const raw = res?.headers.get('Retry-After')?.trim();
  if (!raw) return fallbackSec;
  const asNum = Number(raw);
  if (Number.isFinite(asNum) && asNum > 0) {
    return Math.max(CIRCUIT_429_MIN_SEC, Math.min(CIRCUIT_429_MAX_SEC, Math.ceil(asNum)));
  }
  const asDate = Date.parse(raw);
  if (Number.isFinite(asDate)) {
    const deltaSec = Math.ceil((asDate - Date.now()) / 1000);
    if (deltaSec > 0) {
      return Math.max(CIRCUIT_429_MIN_SEC, Math.min(CIRCUIT_429_MAX_SEC, deltaSec));
    }
  }
  return fallbackSec;
}

function getOpenBreaker(key: UpstreamBreakerKey, nowMs = Date.now()): { open: boolean; retryAfterSec: number; lastStatus: number } {
  const st = upstreamBreakers.get(key);
  if (!st || st.openUntilMs <= nowMs) {
    return { open: false, retryAfterSec: 0, lastStatus: st?.lastStatus ?? 0 };
  }
  return {
    open: true,
    retryAfterSec: Math.max(1, Math.ceil((st.openUntilMs - nowMs) / 1000)),
    lastStatus: st.lastStatus,
  };
}

function recordBreakerSuccess(key: UpstreamBreakerKey): void {
  if (upstreamBreakers.has(key)) upstreamBreakers.delete(key);
}

function recordBreakerFailure(key: UpstreamBreakerKey, status: number, retryAfterSec?: number, nowMs = Date.now()): number {
  const prev = upstreamBreakers.get(key) ?? { openUntilMs: 0, consecutive5xx: 0, lastFailureAtMs: 0, lastStatus: 0 };
  if (status === 429) {
    const waitSec = Math.max(CIRCUIT_429_MIN_SEC, Math.min(CIRCUIT_429_MAX_SEC, retryAfterSec ?? CIRCUIT_429_DEFAULT_SEC));
    upstreamBreakers.set(key, {
      openUntilMs: nowMs + waitSec * 1000,
      consecutive5xx: prev.consecutive5xx,
      lastFailureAtMs: nowMs,
      lastStatus: 429,
    });
    return waitSec;
  }
  if (status === 0 || status >= 500) {
    const withinWindow = nowMs - prev.lastFailureAtMs <= CIRCUIT_5XX_WINDOW_MS;
    const nextCount = withinWindow ? prev.consecutive5xx + 1 : 1;
    const shouldOpen = nextCount >= CIRCUIT_5XX_THRESHOLD;
    const openMs = shouldOpen ? CIRCUIT_5XX_OPEN_MS : 0;
    upstreamBreakers.set(key, {
      openUntilMs: shouldOpen ? nowMs + openMs : prev.openUntilMs,
      consecutive5xx: nextCount,
      lastFailureAtMs: nowMs,
      lastStatus: status || 502,
    });
    return shouldOpen ? Math.ceil(openMs / 1000) : 0;
  }
  return 0;
}

export function _resetEdgeCircuitBreakersForTests(): void {
  upstreamBreakers.clear();
  lastGoodUpstream.clear();
  inflightUpstream.clear();
  inflightTokPool.clear();
  packedStaleMem = null;
  packedStaleLoaded = false;
  packedStaleDirty = false;
  lastPackedStaleKvWriteAt = 0;
  packedHeavyMem = null;
  packedHeavyLoaded = false;
  packedHeavyDirty = false;
  lastPackedHeavyKvWriteAt = 0;
  packedInflowMem = {};
  lastPackedInflowKvReadAt = 0;
  lastPackedInflowKvWriteAt = 0;
  packedInflowDirty = false;
  deepBookMetaMem = null;
}

async function ensurePackedStaleLoaded(env?: Env): Promise<Record<string, PackedStaleRecord>> {
  if (!packedStaleMem) packedStaleMem = {};
  if (!packedStaleLoaded && env?.GLACIER_KV) {
    packedStaleLoaded = true;
    try {
      const raw = await env.GLACIER_KV.get(STALE_ALL_KV_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, PackedStaleRecord>;
        if (parsed && typeof parsed === 'object') {
          let maxSavedAt = 0;
          for (const [k, v] of Object.entries(parsed)) {
            if (v && typeof v.body === 'string' && typeof v.asOfIso === 'string') {
              packedStaleMem[k] = v;
              if (typeof v.savedAtMs === 'number' && v.savedAtMs > maxSavedAt) maxSavedAt = v.savedAtMs;
            }
          }
          if (maxSavedAt > lastPackedStaleKvWriteAt) lastPackedStaleKvWriteAt = maxSavedAt;
        }
      }
    } catch {
      // Non-fatal: continue with isolate memory map
    }
  }
  return packedStaleMem;
}

async function ensurePackedHeavyLoaded(env?: Env): Promise<Record<string, PackedStaleRecord>> {
  if (!packedHeavyMem) packedHeavyMem = {};
  if (!packedHeavyLoaded && env?.GLACIER_KV) {
    packedHeavyLoaded = true;
    try {
      const raw = await env.GLACIER_KV.get(STALE_HEAVY_KV_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, PackedStaleRecord>;
        if (parsed && typeof parsed === 'object') {
          let maxSavedAt = 0;
          for (const [k, v] of Object.entries(parsed)) {
            if (v && typeof v.body === 'string' && typeof v.asOfIso === 'string') {
              packedHeavyMem[k] = v;
              if (typeof v.savedAtMs === 'number' && v.savedAtMs > maxSavedAt) maxSavedAt = v.savedAtMs;
            }
          }
          if (maxSavedAt > lastPackedHeavyKvWriteAt) lastPackedHeavyKvWriteAt = maxSavedAt;
        }
      }
    } catch {
      // Non-fatal
    }
  }
  return packedHeavyMem;
}

async function recordPackedStaleSnapshot(
  cacheKeyUrl: string,
  body: string,
  asOfIso: string,
  env?: Env,
  ctx?: { waitUntil: (promise: Promise<unknown>) => void },
): Promise<void> {
  if (!env?.GLACIER_KV) return;
  const now = Date.now();
  if (body.length > STALE_MAX_ENTRY_CHARS) {
    if (body.length > STALE_HEAVY_MAX_ENTRY_CHARS) return;
    const hStore = await ensurePackedHeavyLoaded(env);
    hStore[cacheKeyUrl] = { body, asOfIso, savedAtMs: now };
    packedHeavyDirty = true;
    if (packedHeavyDirty && now - lastPackedHeavyKvWriteAt >= STALE_HEAVY_KV_WRITE_MIN_MS) {
      const hEntries = Object.entries(hStore)
        .sort((a, b) => b[1].savedAtMs - a[1].savedAtMs)
        .slice(0, 12);
      const hTrim: Record<string, PackedStaleRecord> = {};
      let hChars = 2;
      for (const [k, v] of hEntries) {
        const est = k.length + v.body.length + 64;
        if (hChars + est > STALE_HEAVY_MAX_PACKED_CHARS) break;
        hTrim[k] = v;
        hChars += est;
      }
      packedHeavyMem = hTrim;
      packedHeavyDirty = false;
      lastPackedHeavyKvWriteAt = now;
      const hPut = env.GLACIER_KV
        .put(STALE_HEAVY_KV_KEY, JSON.stringify(hTrim), { expirationTtl: 86_400 })
        .catch(() => {});
      if (ctx) ctx.waitUntil(hPut);
      else void hPut;
    }
    return;
  }
  const store = await ensurePackedStaleLoaded(env);
  const prevWrite = lastStaleKvWriteAt.get(cacheKeyUrl) ?? 0;
  if (now - prevWrite < STALE_KV_WRITE_MIN_MS && store[cacheKeyUrl]) return;
  lastStaleKvWriteAt.set(cacheKeyUrl, now);
  if (lastStaleKvWriteAt.size > 512) {
    const oldest = lastStaleKvWriteAt.keys().next().value;
    if (oldest) lastStaleKvWriteAt.delete(oldest);
  }
  store[cacheKeyUrl] = { body, asOfIso, savedAtMs: now };
  packedStaleDirty = true;

  // Enforce bounded entry count & serialized size ceiling before writing ONE packed KV key (<= 144 writes/day)
  if (packedStaleDirty && now - lastPackedStaleKvWriteAt >= STALE_KV_WRITE_MIN_MS) {
    const entries = Object.entries(store).sort((a, b) => b[1].savedAtMs - a[1].savedAtMs).slice(0, STALE_MAX_PACKED_ENTRIES);
    const trimmed: Record<string, PackedStaleRecord> = {};
    let totalChars = 2;
    for (const [k, v] of entries) {
      const est = k.length + v.body.length + 64;
      if (totalChars + est > STALE_MAX_PACKED_CHARS) break;
      trimmed[k] = v;
      totalChars += est;
    }
    packedStaleMem = trimmed;
    packedStaleDirty = false;
    lastPackedStaleKvWriteAt = now;
    const putPromise = env.GLACIER_KV
      .put(STALE_ALL_KV_KEY, JSON.stringify(trimmed), { expirationTtl: 86_400 })
      .catch(() => {});
    if (ctx) ctx.waitUntil(putPromise);
    else void putPromise;
  }
}

async function readStaleUpstream(cacheKeyUrl: string, env?: Env): Promise<{ body: string; contentType: string; asOfIso: string } | undefined> {
  const mem = lastGoodUpstream.get(cacheKeyUrl);
  if (mem) return mem;
  if (!env?.GLACIER_KV) return undefined;
  const packed = await ensurePackedStaleLoaded(env);
  const packedHit = packed[cacheKeyUrl];
  if (packedHit) {
    return { body: packedHit.body, contentType: 'application/json; charset=utf-8', asOfIso: packedHit.asOfIso };
  }
  const heavy = await ensurePackedHeavyLoaded(env);
  const heavyHit = heavy[cacheKeyUrl];
  if (heavyHit) {
    return { body: heavyHit.body, contentType: 'application/json; charset=utf-8', asOfIso: heavyHit.asOfIso };
  }
  try {
    // Graceful read-only fallback for legacy per-URL stale keys written by earlier deploys
    const kvRaw = await env.GLACIER_KV.get(`stale:${cacheKeyUrl}`);
    if (kvRaw) {
      const parsed = JSON.parse(kvRaw) as { body?: string; asOfIso?: string };
      if (typeof parsed.body === 'string' && typeof parsed.asOfIso === 'string') {
        return { body: parsed.body, contentType: 'application/json; charset=utf-8', asOfIso: parsed.asOfIso };
      }
    }
  } catch {
    // ignore KV read failure
  }
  return undefined;
}

function buildStaleResponse(
  stale: { body: string; contentType: string; asOfIso: string },
  requestOrigin: string | null,
  extraHeaders?: Record<string, string>,
): Response {
  const ageSec = Math.max(0, Math.floor((Date.now() - Date.parse(stale.asOfIso)) / 1000));
  let finalBody = stale.body;
  try {
    const parsed = JSON.parse(stale.body) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const prevMeta = (parsed.meta && typeof parsed.meta === 'object' ? parsed.meta : {}) as Record<string, unknown>;
      parsed.meta = { ...prevMeta, isStale: true, staleAgeSec: Number.isFinite(ageSec) ? ageSec : 0, provenance: 'STALE_CACHE' };
      parsed.stale = true;
      finalBody = JSON.stringify(parsed);
    }
  } catch {
    // Keep original body if non-JSON
  }
  const headers = baseSecurityHeaders(false);
  headers.set('Content-Type', stale.contentType || 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'public, max-age=15');
  headers.set('Vary', 'Origin');
  headers.set('X-Glacier-Stale', '1');
  headers.set('X-Glacier-Stale-Age', String(Number.isFinite(ageSec) ? ageSec : 0));
  headers.set('X-Glacier-As-Of', stale.asOfIso);
  if (requestOrigin) headers.set('Access-Control-Allow-Origin', requestOrigin);
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) headers.set(k, v);
  }
  return new Response(finalBody, { status: 200, headers });
}

async function readFreshBoundedStaleResponse(
  cacheKeyUrl: string,
  env: Env | undefined,
  maxStaleSec: number,
  requestOrigin: string | null,
  extraHeaders?: Record<string, string>,
): Promise<Response | null> {
  const stale = await readStaleUpstream(cacheKeyUrl, env);
  if (!stale) return null;
  const ageMs = Date.now() - Date.parse(stale.asOfIso);
  if (!Number.isFinite(ageMs) || ageMs > maxStaleSec * 1000) return null;
  return buildStaleResponse(stale, requestOrigin, extraHeaders);
}

function createWorkerSemaphore(maxConcurrency: number) {
  let active = 0;
  const waiters: Array<() => void> = [];
  const limit = Math.max(1, Math.floor(maxConcurrency));
  return async function run<T>(fn: () => Promise<T>): Promise<T> {
    if (active >= limit) {
      await new Promise<void>((resolve) => waiters.push(resolve));
    }
    active += 1;
    try {
      return await fn();
    } finally {
      active = Math.max(0, active - 1);
      const next = waiters.shift();
      if (next) next();
    }
  };
}

async function bumpAggregateMetric(
  env: Env,
  field: 'coinsScanned' | 'urlsAudited' | 'ptbsDryRun' | 'threatsFlagged',
): Promise<void> {
  const sinceIso = ensureMetricsSinceIso();
  aggregateMetrics[field] += 1;
  if (!env.GLACIER_KV) return;
  const now = Date.now();
  if (now - lastMetricsKvWriteAt < METRICS_KV_WRITE_MIN_MS) return;
  lastMetricsKvWriteAt = now;
  try {
    const raw = await env.GLACIER_KV.get(METRICS_KV_KEY);
    const base = raw
      ? (JSON.parse(raw) as Partial<typeof aggregateMetrics>)
      : { ...aggregateMetrics };
    const next = {
      coinsScanned: Math.max(aggregateMetrics.coinsScanned, Number(base.coinsScanned ?? 0) + (field === 'coinsScanned' ? 1 : 0)),
      urlsAudited: Math.max(aggregateMetrics.urlsAudited, Number(base.urlsAudited ?? 0) + (field === 'urlsAudited' ? 1 : 0)),
      ptbsDryRun: Math.max(aggregateMetrics.ptbsDryRun, Number(base.ptbsDryRun ?? 0) + (field === 'ptbsDryRun' ? 1 : 0)),
      threatsFlagged: Math.max(aggregateMetrics.threatsFlagged, Number(base.threatsFlagged ?? 0) + (field === 'threatsFlagged' ? 1 : 0)),
      sinceIso:
        typeof base.sinceIso === 'string' && !base.sinceIso.startsWith('1970-')
          ? base.sinceIso
          : sinceIso,
    };
    aggregateMetrics.coinsScanned = next.coinsScanned;
    aggregateMetrics.urlsAudited = next.urlsAudited;
    aggregateMetrics.ptbsDryRun = next.ptbsDryRun;
    aggregateMetrics.threatsFlagged = next.threatsFlagged;
    await env.GLACIER_KV.put(METRICS_KV_KEY, JSON.stringify(next));
  } catch {
    // Non-fatal: keep in-memory counter live if KV is unavailable or quota-limited.
  }
}

async function cachedCoalescedUpstreamJson(
  cacheKeyUrl: string,
  upstreamUrl: string,
  requestOrigin: string | null,
  ttlSec: number,
  init: { method?: 'GET' | 'POST'; headers?: Record<string, string>; body?: string } = {},
  env?: Env,
  options?: {
    maxBytes?: number;
    transform?: (rawBody: string, asOfIso: string) => string;
    ctx?: { waitUntil: (promise: Promise<unknown>) => void };
    deferStaleForLiveBackup?: boolean;
    maxStaleSec?: number;
  },
): Promise<Response> {
  const cacheStore = getCacheStore();
  const reqKey = new Request(cacheKeyUrl, { method: 'GET' });
  if (cacheStore) {
    const cached = await cacheStore.match(reqKey);
    if (cached) return withCorsHeaders(cached, requestOrigin);
  }

  const deferStale = Boolean(options?.deferStaleForLiveBackup);
  const maxStaleSec = options?.maxStaleSec ?? MAX_STALE_FALLBACK_SEC;
  const breakerKey = upstreamHostKey(upstreamUrl);
  const breaker = getOpenBreaker(breakerKey);
  if (breaker.open) {
    if (!deferStale) {
      const bounded = await readFreshBoundedStaleResponse(cacheKeyUrl, env, maxStaleSec, requestOrigin, {
        'X-Glacier-Circuit-Open': '1',
        ...(breaker.lastStatus === 429 ? { 'X-Glacier-Rate-Limited': '1' } : {}),
        'Retry-After': String(breaker.retryAfterSec),
      });
      if (bounded) return bounded;
    }
    const errStatus = breaker.lastStatus === 429 ? 429 : 503;
    return edgeJsonResponse(
      {
        error: errStatus === 429 ? 'upstream_rate_limited' : 'upstream_circuit_open',
        retryAfterSec: breaker.retryAfterSec,
      },
      errStatus,
      requestOrigin,
      'no-store',
      {
        'X-Glacier-Circuit-Open': '1',
        ...(errStatus === 429 ? { 'X-Glacier-Rate-Limited': '1' } : {}),
        'Retry-After': String(breaker.retryAfterSec),
      },
    );
  }

  let promise = inflightUpstream.get(cacheKeyUrl);
  if (!promise) {
    promise = (async () => {
      try {
        const upstreamRes = await fetch(upstreamUrl, {
          method: init.method ?? 'GET',
          headers: { Accept: 'application/json', ...(init.headers ?? {}) },
          ...(init.body ? { body: init.body } : {}),
          signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
          redirect: 'manual',
        });
        if (upstreamRes.status >= 300 && upstreamRes.status < 400) {
          return {
            status: 502,
            body: JSON.stringify({ error: 'unexpected_redirect' }),
            contentType: 'application/json; charset=utf-8',
            asOfIso: new Date().toISOString(),
          };
        }
        const retryAfterSec = upstreamRes.status === 429 ? parseRetryAfterSec(upstreamRes) : undefined;
        const rawBody = await readBoundedResponseText(upstreamRes, options?.maxBytes ?? MAX_UPSTREAM_BYTES);
        const asOfIso = new Date().toISOString();
        const body =
          upstreamRes.status >= 200 && upstreamRes.status < 300 && options?.transform
            ? options.transform(rawBody, asOfIso)
            : rawBody;
        if ((upstreamRes.status >= 200 && upstreamRes.status < 300) || upstreamRes.status === 404) {
          recordBreakerSuccess(breakerKey);
        } else if (upstreamRes.status === 429 || upstreamRes.status >= 500) {
          recordBreakerFailure(breakerKey, upstreamRes.status, retryAfterSec);
        }
        return {
          status: upstreamRes.status,
          body,
          contentType: upstreamRes.headers.get('content-type') ?? 'application/json; charset=utf-8',
          asOfIso,
          retryAfterSec,
        };
      } catch (err) {
        recordBreakerFailure(breakerKey, 0);
        throw err;
      }
    })().finally(() => {
      inflightUpstream.delete(cacheKeyUrl);
    });
    inflightUpstream.set(cacheKeyUrl, promise);
  }

  let fetched: { status: number; body: string; contentType: string; asOfIso: string; retryAfterSec?: number };
  try {
    fetched = await promise;
  } catch (err) {
    if (!deferStale) {
      const bounded = await readFreshBoundedStaleResponse(cacheKeyUrl, env, maxStaleSec, requestOrigin);
      if (bounded) return bounded;
    }
    throw err;
  }

  if (fetched.status >= 200 && fetched.status < 300) {
    let validJsonPayload = true;
    try {
      const parsedCheck = JSON.parse(fetched.body) as unknown;
      if (parsedCheck === null || parsedCheck === undefined) validJsonPayload = false;
    } catch {
      validJsonPayload = false;
    }
    if (validJsonPayload) {
      lastGoodUpstream.set(cacheKeyUrl, {
        body: fetched.body,
        contentType: fetched.contentType,
        asOfIso: fetched.asOfIso,
      });
      await recordPackedStaleSnapshot(cacheKeyUrl, fetched.body, fetched.asOfIso, env, options?.ctx);
      const headers = baseSecurityHeaders(false);
      headers.set('Content-Type', 'application/json; charset=utf-8');
      headers.set('Cache-Control', `public, max-age=${ttlSec}, s-maxage=${ttlSec}`);
      headers.set('Vary', 'Origin');
      headers.set('X-Glacier-As-Of', fetched.asOfIso);
      const cacheable = new Response(fetched.body, { status: fetched.status, headers });
      if (cacheStore) await cacheStore.put(reqKey, cacheable.clone());
      return withCorsHeaders(cacheable, requestOrigin);
    }
    fetched = { ...fetched, status: 502 };
  }

  if (!deferStale && (fetched.status === 429 || fetched.status >= 500)) {
    const bounded = await readFreshBoundedStaleResponse(cacheKeyUrl, env, maxStaleSec, requestOrigin, {
      ...(fetched.status === 429 ? { 'X-Glacier-Rate-Limited': '1' } : {}),
      ...(fetched.retryAfterSec ? { 'Retry-After': String(fetched.retryAfterSec) } : {}),
    });
    if (bounded) return bounded;
  }

  const errCode =
    fetched.status === 404
      ? 'not_found'
      : fetched.status === 429
        ? 'upstream_rate_limited'
        : 'upstream_error';
  return edgeJsonResponse(
    { error: errCode, ...(fetched.retryAfterSec ? { retryAfterSec: fetched.retryAfterSec } : {}) },
    fetched.status,
    requestOrigin,
    fetched.status === 404 || fetched.status === 429
      ? `public, max-age=${NEGATIVE_CACHE_TTL_SEC}, s-maxage=${NEGATIVE_CACHE_TTL_SEC}`
      : 'no-store',
    {
      ...(fetched.status === 429 ? { 'X-Glacier-Rate-Limited': '1' } : {}),
      ...(fetched.retryAfterSec ? { 'Retry-After': String(fetched.retryAfterSec) } : {}),
    },
  );
}

const STATIC_ALLOWED_ORIGINS = new Set<string>([
  'https://loficitadel.tgbakash64.workers.dev',
  'https://citadel.blockchain-games.site',
]);

const COIN_TYPE_RE = /^0x[0-9a-fA-F]{1,64}::[A-Za-z_][A-Za-z0-9_]*::[A-Za-z_][A-Za-z0-9_]*$/;
const SUI_ADDR_RE = /^0x[0-9a-fA-F]{1,64}$/;
const POOL_NAME_RE = /^[A-Za-z0-9_]{3,40}$/;
const ISO_8601_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const AFTERMATH_USDC_TYPE =
  '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';

class UpstreamPayloadTooLargeError extends Error {
  constructor() {
    super('upstream_payload_too_large');
  }
}

interface RateBucket {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, RateBucket>();

export function _resetEdgeRateLimiterForTests(): void {
  rateBuckets.clear();
}

export function checkEdgeRateLimit(
  clientIp: string,
  bucketName: 'paid' | 'public' | 'url_audit' | 'ai' | 'market_read' | 'graphql_rpc' | 'compute_heavy',
  nowMs = Date.now(),
): { allowed: boolean; retryAfterSec: number } {
  const cfg =
    bucketName === 'paid'
      ? PAID_RATE_LIMIT
      : bucketName === 'url_audit'
        ? URL_AUDIT_RATE_LIMIT
        : bucketName === 'ai'
          ? AI_RATE_LIMIT
          : bucketName === 'market_read'
            ? MARKET_READ_RATE_LIMIT
            : bucketName === 'graphql_rpc'
              ? GRAPHQL_RPC_RATE_LIMIT
              : bucketName === 'compute_heavy'
                ? COMPUTE_HEAVY_RATE_LIMIT
                : PUBLIC_RATE_LIMIT;
  const safeIp = clientIp && clientIp !== 'unknown' ? clientIp : `anon:${bucketName}`;
  const key = `${bucketName}:${safeIp}`;
  if (rateBuckets.size > MAX_RATE_BUCKETS) {
    for (const [k, v] of rateBuckets.entries()) {
      if (v.resetAt <= nowMs) rateBuckets.delete(k);
    }
    if (rateBuckets.size > MAX_RATE_BUCKETS) {
      // Evict the bucket closest to expiring instead of dropping an active hot bucket blindly.
      let evictKey: string | null = null;
      let soonestReset = Infinity;
      for (const [k, v] of rateBuckets.entries()) {
        if (v.resetAt < soonestReset) {
          soonestReset = v.resetAt;
          evictKey = k;
        }
      }
      if (evictKey) rateBuckets.delete(evictKey);
    }
  }
  const existing = rateBuckets.get(key);
  if (!existing || existing.resetAt <= nowMs) {
    rateBuckets.set(key, { count: 1, resetAt: nowMs + cfg.windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (existing.count >= cfg.maxRequests) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)),
    };
  }
  existing.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

async function checkGlobalRateLimit(
  env: Env,
  clientIp: string,
  bucketName: 'paid' | 'public' | 'url_audit' | 'ai' | 'market_read' | 'graphql_rpc' | 'compute_heavy',
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  if (env.RATE_LIMITER_DO && (bucketName === 'url_audit' || bucketName === 'ai' || bucketName === 'paid' || bucketName === 'compute_heavy')) {
    const cfg =
      bucketName === 'ai'
        ? AI_RATE_LIMIT
        : bucketName === 'paid'
          ? PAID_RATE_LIMIT
          : bucketName === 'compute_heavy'
            ? COMPUTE_HEAVY_RATE_LIMIT
            : URL_AUDIT_RATE_LIMIT;
    const safeIp = clientIp && clientIp !== 'unknown' ? clientIp : `anon:${bucketName}`;
    try {
      const id = env.RATE_LIMITER_DO.idFromName(`${bucketName}:${safeIp}`);
      const stub = env.RATE_LIMITER_DO.get(id);
      const res = await stub.fetch(
        `https://do.internal/check?max=${cfg.maxRequests}&windowMs=${cfg.windowMs}`,
      );
      if (res.ok) {
        const j = (await res.json()) as { allowed?: boolean; retryAfterSec?: number };
        if (typeof j.allowed === 'boolean') {
          return { allowed: j.allowed, retryAfterSec: Number(j.retryAfterSec ?? 0) };
        }
      }
    } catch {
      // Fail over cleanly to isolate bucket if DO hits a transient error
    }
  }
  return checkEdgeRateLimit(clientIp, bucketName);
}

export function isAllowedOrigin(origin: string | null, requestUrl: URL, env?: Pick<Env, 'EXTRA_ALLOWED_ORIGINS'>): boolean {
  if (!origin) return true; // same-origin navigation / direct curl without Origin header
  if (origin === requestUrl.origin) return true;
  if (STATIC_ALLOWED_ORIGINS.has(origin)) return true;
  if (env?.EXTRA_ALLOWED_ORIGINS) {
    const extras = env.EXTRA_ALLOWED_ORIGINS.split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter((s) => {
        if (!s || s.includes('*')) return false;
        try {
          const parsed = new URL(s);
          return parsed.protocol === 'https:' && parsed.origin === s;
        } catch {
          return false;
        }
      });
    if (extras.includes(origin)) return true;
  }
  if (requestUrl.hostname === '127.0.0.1' || requestUrl.hostname === 'localhost') {
    try {
      const o = new URL(origin);
      return (o.hostname === '127.0.0.1' || o.hostname === 'localhost') && o.protocol === 'http:';
    } catch {
      return false;
    }
  }
  return false;
}

export function normalizeCanonicalCoinType(raw: string): string {
  const parts = raw.trim().split('::');
  if (parts.length !== 3) return raw.trim().toLowerCase();
  const addrHex = parts[0]!.replace(/^0x/i, '').toLowerCase().padStart(64, '0');
  return `0x${addrHex}::${parts[1]!.toLowerCase()}::${parts[2]!.toLowerCase()}`;
}

export function buildCanonicalCacheKey(
  origin: string,
  pathname: string,
  params: ReadonlyArray<readonly [string, string]>,
): string {
  const sp = new URLSearchParams();
  const sorted = [...params].sort(([a], [b]) => a.localeCompare(b));
  for (const [k, v] of sorted) sp.set(k, v);
  const qs = sp.toString();
  return qs ? `${origin}${pathname}?${qs}` : `${origin}${pathname}`;
}

function baseSecurityHeaders(isHtml: boolean): Headers {
  const headers = new Headers();
  headers.set('Strict-Transport-Security', HSTS_HEADER);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Content-Security-Policy', isHtml ? EDGE_CSP : JSON_CSP);
  return headers;
}

function applySecurityHeaders(res: Response, extraHeaders?: Record<string, string>): Response {
  const headers = new Headers(res.headers);
  const isHtml = (headers.get('content-type') ?? '').toLowerCase().includes('text/html');
  headers.set('Strict-Transport-Security', HSTS_HEADER);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  if (isHtml) {
    headers.set('Content-Security-Policy', EDGE_CSP);
    headers.set('Cache-Control', 'no-cache');
  }
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) headers.set(k, v);
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

function edgeJsonResponse(
  payload: unknown,
  status: number,
  requestOrigin: string | null,
  cacheControl = 'no-store',
  extraHeaders?: Record<string, string>,
): Response {
  const headers = baseSecurityHeaders(false);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', cacheControl);
  headers.set('Vary', 'Origin');
  if (requestOrigin) {
    headers.set('Access-Control-Allow-Origin', requestOrigin);
  }
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) headers.set(k, v);
  }
  return new Response(JSON.stringify(payload), { status, headers });
}

function edgeErrorCode(err: unknown, fallback = 'upstream_error'): { code: string; status: number } {
  if (err instanceof UpstreamPayloadTooLargeError) {
    return { code: 'upstream_payload_too_large', status: 502 };
  }
  if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
    return { code: 'upstream_timeout', status: 504 };
  }
  return { code: fallback, status: 502 };
}

async function readBoundedResponseText(res: Response, maxBytes = MAX_UPSTREAM_BYTES): Promise<string> {
  const declaredLen = Number(res.headers.get('content-length') ?? '0');
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    try {
      await res.body?.cancel();
    } catch {
      // ignore cancel errors
    }
    throw new UpstreamPayloadTooLargeError();
  }
  if (!res.body) {
    const text = await res.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
      throw new UpstreamPayloadTooLargeError();
    }
    return text;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new UpstreamPayloadTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8').decode(merged);
}

function getCacheStore(): Cache | undefined {
  return typeof caches !== 'undefined'
    ? (caches as unknown as { default?: Cache }).default
    : undefined;
}

function withCorsHeaders(res: Response, requestOrigin: string | null): Response {
  const headers = baseSecurityHeaders(false);
  headers.set('Content-Type', res.headers.get('content-type') ?? 'application/json; charset=utf-8');
  headers.set('Cache-Control', res.headers.get('cache-control') ?? 'no-store');
  headers.set('Vary', 'Origin');
  // Preserve honest degradation / cache-age headers across Cache API hits & CORS wrapping
  const passthrough = [
    'X-Glacier-Stale',
    'X-Glacier-As-Of',
    'X-Glacier-Rate-Limited',
    'X-Glacier-Unindexed',
    'X-Glacier-Circuit-Open',
    'X-Glacier-Subrequests',
    'Retry-After',
  ];
  for (const name of passthrough) {
    const val = res.headers.get(name);
    if (val) headers.set(name, val);
  }
  if (requestOrigin) headers.set('Access-Control-Allow-Origin', requestOrigin);
  return new Response(res.body, { status: res.status, headers });
}

async function cachedUpstreamJson(
  cacheKeyUrl: string,
  upstreamUrl: string,
  requestOrigin: string | null,
  ttlSec = 10,
  init: { method?: 'GET' | 'POST'; headers?: Record<string, string>; body?: string } = {},
): Promise<Response> {
  const cacheStore = getCacheStore();
  const reqKey = new Request(cacheKeyUrl, { method: 'GET' });
  if (cacheStore) {
    const cached = await cacheStore.match(reqKey);
    if (cached) return withCorsHeaders(cached, requestOrigin);
  }

  const upstreamRes = await fetch(upstreamUrl, {
    method: init.method ?? 'GET',
    headers: { Accept: 'application/json', ...(init.headers ?? {}) },
    ...(init.body ? { body: init.body } : {}),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    redirect: 'manual',
  });
  if (upstreamRes.status >= 300 && upstreamRes.status < 400) {
    return edgeJsonResponse({ error: 'unexpected_redirect' }, 502, requestOrigin, 'no-store');
  }
  const body = await readBoundedResponseText(upstreamRes);
  const isNegCacheable = upstreamRes.status === 404 || upstreamRes.status === 429;
  const effectiveTtl = upstreamRes.ok ? ttlSec : isNegCacheable ? NEGATIVE_CACHE_TTL_SEC : 0;
  const cacheControl =
    effectiveTtl > 0 ? `public, max-age=${effectiveTtl}, s-maxage=${effectiveTtl}` : 'no-store';

  const safeBody = upstreamRes.ok
    ? body
    : JSON.stringify({
        error:
          upstreamRes.status === 404
            ? 'not_found'
            : upstreamRes.status === 429
              ? 'upstream_rate_limited'
              : 'upstream_error',
      });

  const baseHeaders = baseSecurityHeaders(false);
  baseHeaders.set('Content-Type', 'application/json; charset=utf-8');
  baseHeaders.set('Cache-Control', cacheControl);
  baseHeaders.set('Vary', 'Origin');

  const cacheableRes = new Response(safeBody, {
    status: upstreamRes.status,
    headers: baseHeaders,
  });
  if (cacheStore && effectiveTtl > 0) {
    await cacheStore.put(reqKey, cacheableRes.clone());
  }
  return withCorsHeaders(cacheableRes, requestOrigin);
}

function tideHeaders(env: Env): Record<string, string> {
  const key = env.TIDE_API_KEY?.trim();
  return key ? { 'x-api-key': key } : {};
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const maxLen = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

async function readBoundedRequestText(request: Request, maxBytes: number): Promise<string | null> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > maxBytes) {
    return null;
  }
  if (!request.body) {
    const text = await request.text();
    return new TextEncoder().encode(text).byteLength <= maxBytes ? text : null;
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(merged);
}

async function readJsonBounded<T>(request: Request, maxBytes = 16_384): Promise<{ ok: true; data: T } | { ok: false; status: number; code: string }> {
  const text = await readBoundedRequestText(request, maxBytes);
  if (text === null) {
    return { ok: false, status: 413, code: 'payload_too_large' };
  }
  try {
    return { ok: true, data: JSON.parse(text) as T };
  } catch {
    return { ok: false, status: 400, code: 'invalid_json' };
  }
}

export default {
  async fetch(request: Request, env: Env, ctx?: { waitUntil: (promise: Promise<unknown>) => void }): Promise<Response> {
    const url = new URL(request.url);
    const originHeader = request.headers.get('Origin');
    const isEdgeApi = url.pathname.startsWith('/api/edge/');

    if (isEdgeApi) {
      if (!isAllowedOrigin(originHeader, url, env)) {
        return edgeJsonResponse({ error: 'origin_not_allowed' }, 403, null);
      }

      if (request.method === 'OPTIONS') {
        const headers = baseSecurityHeaders(false);
        headers.set('Vary', 'Origin');
        headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        headers.set('Access-Control-Allow-Headers', 'Content-Type, X-Glacier-Session, X-Turnstile-Token, CF-Turnstile-Response');
        headers.set('Access-Control-Max-Age', '600');
        if (originHeader) headers.set('Access-Control-Allow-Origin', originHeader);
        return new Response(null, { status: 204, headers });
      }

      const isPostAllowedRoute =
        url.pathname === '/api/edge/intel/forensics-score' ||
        url.pathname === '/api/edge/v1/ptb-dryrun' ||
        url.pathname === '/api/edge/v1/blocklist-check' ||
        url.pathname === '/api/edge/v1/agent-check' ||
        url.pathname === '/api/edge/market/inflow-batch' ||
        url.pathname === '/api/edge/sui-graphql' ||
        url.pathname === '/api/edge/ai/interrogate' ||
        url.pathname === '/api/edge/ai/intent-ptb' ||
        url.pathname === '/api/edge/ai/squad-stream' ||
        url.pathname === '/api/edge/ai/roast-card';
      if (request.method !== 'GET' && !(request.method === 'POST' && isPostAllowedRoute)) {
        return edgeJsonResponse({ error: 'method_not_allowed' }, 405, originHeader);
      }

      const isAiBucketRoute =
        url.pathname.startsWith('/api/edge/ai/') || url.pathname === '/api/edge/v1/agent-check';
      if (url.pathname !== '/api/edge/health' && url.pathname !== '/api/edge/metrics/summary' && !isAiBucketRoute) {
        const isComputeHeavy =
          url.pathname === '/api/edge/intel/url-audit' ||
          url.pathname === '/api/edge/v1/url-audit' ||
          url.pathname === '/api/edge/walrus/upload';
        const isGraphqlRpc = url.pathname === '/api/edge/sui-graphql';
        const isMarketRead =
          url.pathname.startsWith('/api/edge/market/') || url.pathname === '/api/edge/intel/perps';
        const isPaid =
          url.pathname === '/api/edge/intel/wallet/balances-at' ||
          url.pathname === '/api/edge/intel/protocols' ||
          url.pathname === '/api/edge/intel/coin-holders' ||
          url.pathname === '/api/edge/intel/coin' ||
          url.pathname === '/api/edge/intel/coin-security' ||
          url.pathname === '/api/edge/v1/coin-xray' ||
          url.pathname === '/api/edge/v1/ptb-dryrun' ||
          url.pathname === '/api/edge/v1/blocklist-check';
        const bucket = isComputeHeavy
          ? 'compute_heavy'
          : isGraphqlRpc
            ? 'graphql_rpc'
            : isMarketRead
              ? 'market_read'
              : isPaid
                ? 'paid'
                : 'public';
        const clientIp = request.headers.get('CF-Connecting-IP') ?? 'local';
        const rl = await checkGlobalRateLimit(env, clientIp, bucket);
        if (!rl.allowed) {
          return edgeJsonResponse(
            { error: 'rate_limited', retryAfterSec: rl.retryAfterSec },
            429,
            originHeader,
            'no-store',
            { 'Retry-After': String(rl.retryAfterSec) },
          );
        }
      }
    }

    if (url.pathname === '/api/edge/metrics/summary') {
      const sinceIso = ensureMetricsSinceIso();
      let counters = { ...aggregateMetrics, sinceIso };
      let storage: 'kv_backed' | 'isolate_memory' = 'isolate_memory';
      if (env.GLACIER_KV) {
        try {
          const raw = await env.GLACIER_KV.get(METRICS_KV_KEY);
          if (raw) {
            const parsed = JSON.parse(raw) as Partial<typeof aggregateMetrics>;
            counters = {
              coinsScanned: Math.max(counters.coinsScanned, Number(parsed.coinsScanned ?? 0)),
              urlsAudited: Math.max(counters.urlsAudited, Number(parsed.urlsAudited ?? 0)),
              ptbsDryRun: Math.max(counters.ptbsDryRun, Number(parsed.ptbsDryRun ?? 0)),
              threatsFlagged: Math.max(counters.threatsFlagged, Number(parsed.threatsFlagged ?? 0)),
              sinceIso:
                typeof parsed.sinceIso === 'string' && !parsed.sinceIso.startsWith('1970-')
                  ? parsed.sinceIso
                  : counters.sinceIso,
            };
            storage = 'kv_backed';
          }
        } catch {
          // keep isolate memory fallback
        }
      }
      return edgeJsonResponse(
        {
          ok: true,
          storage,
          privacyGuarantee: 'aggregate_counts_only_no_addresses_no_urls_no_ips',
          counters,
          timestampIso: new Date().toISOString(),
        },
        200,
        originHeader,
        'public, max-age=15',
      );
    }

    if (url.pathname === '/api/edge/intel/oi-history') {
      const pair = (url.searchParams.get('pair') ?? 'SUI_USDC').trim().toUpperCase();
      if (!POOL_NAME_RE.test(pair)) {
        return edgeJsonResponse({ error: 'invalid_pair' }, 400, originHeader);
      }
      if (!env.GLACIER_KV) {
        return edgeJsonResponse(
          { ok: true, pair, storage: 'unbound', points: [], note: 'Bind GLACIER_KV + 15m Cron trigger to retain rolling OI history.' },
          200,
          originHeader,
          'public, max-age=60',
        );
      }
      try {
        let points: unknown[] = [];
        const packedRaw = await env.GLACIER_KV.get(OI_HISTORY_ALL_KV_KEY);
        if (packedRaw) {
          const packed = JSON.parse(packedRaw) as Record<string, unknown>;
          if (Array.isArray(packed[pair])) points = packed[pair];
        }
        if (points.length === 0) {
          const raw = await env.GLACIER_KV.get(`${OI_HISTORY_KV_PREFIX}${pair}`);
          const legacy = raw ? (JSON.parse(raw) as unknown[]) : [];
          if (Array.isArray(legacy)) points = legacy;
        }
        return edgeJsonResponse(
          { ok: true, pair, storage: 'kv_backed', points },
          200,
          originHeader,
          'public, max-age=60',
        );
      } catch (err) {
        const mapped = edgeErrorCode(err);
        return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
      }
    }

    if (url.pathname === '/api/edge/intel/url-audit' || url.pathname === '/api/edge/v1/url-audit') {
      const rawUrl = (url.searchParams.get('url') ?? '').trim();
      if (!rawUrl || rawUrl.length > 512) {
        return edgeJsonResponse({ error: 'invalid_url' }, 400, originHeader);
      }
      const keyUrl = buildCanonicalCacheKey(url.origin, '/api/edge/intel/url-audit', [
        ['url', rawUrl.toLowerCase()],
      ]);
      const cacheStore = getCacheStore();
      const reqKey = new Request(keyUrl, { method: 'GET' });
      if (cacheStore) {
        const cached = await cacheStore.match(reqKey);
        if (cached) return withCorsHeaders(cached, originHeader);
      }
      try {
        const report = await auditWebsiteUrlServer(rawUrl, { liveIntel: true });
        await bumpAggregateMetric(env, 'urlsAudited');
        if (report.verdict === 'PHISHING_RISK') await bumpAggregateMetric(env, 'threatsFlagged');
        const out = edgeJsonResponse(
          report,
          200,
          originHeader,
          'public, max-age=120, s-maxage=120',
        );
        if (cacheStore) await cacheStore.put(reqKey, out.clone());
        return out;
      } catch (err) {
        const mapped = edgeErrorCode(err);
        return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
      }
    }

    if (url.pathname === '/api/edge/intel/forensics-score' && request.method === 'POST') {
      try {
        const bodyText = await readBoundedRequestText(request, 32_768);
        if (bodyText === null) {
          return edgeJsonResponse({ error: 'payload_too_large' }, 413, originHeader);
        }
        const parsed = JSON.parse(bodyText) as Partial<ForensicsScoreInput>;
        const safeNum = (v: unknown, fallback = 0) =>
          typeof v === 'number' && Number.isFinite(v) ? v : fallback;
        const safeOptNum = (v: unknown): number | null =>
          typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : null;
        const rawAttr = parsed.attribution && typeof parsed.attribution === 'object' ? parsed.attribution : undefined;
        const attribution = rawAttr
          ? {
              supplyBasis: (rawAttr.supplyBasis === 'sample_only' ? 'sample_only' : 'total_supply') as 'total_supply' | 'sample_only',
              coverageOfTotalSupplyPct: safeOptNum(rawAttr.coverageOfTotalSupplyPct),
              attributionConfidence: (
                rawAttr.attributionConfidence === 'HIGH' ||
                rawAttr.attributionConfidence === 'MEDIUM' ||
                rawAttr.attributionConfidence === 'LOW' ||
                rawAttr.attributionConfidence === 'INSUFFICIENT'
                  ? rawAttr.attributionConfidence
                  : 'INSUFFICIENT'
              ) as 'HIGH' | 'MEDIUM' | 'LOW' | 'INSUFFICIENT',
              categories: Array.isArray(rawAttr.categories)
                ? rawAttr.categories.slice(0, 16).map((c) => ({
                    category: String(c?.category ?? '').slice(0, 48),
                    sharePctOfTotalSupply: safeOptNum(c?.sharePctOfTotalSupply),
                    sharePctOfObservedSample: Math.max(0, Math.min(100, safeNum(c?.sharePctOfObservedSample))),
                    addressCount: Math.max(0, Math.round(safeNum(c?.addressCount))),
                    addresses: Array.isArray(c?.addresses)
                      ? c.addresses.filter((a): a is string => typeof a === 'string' && /^0x[0-9a-fA-F]{1,64}$/.test(a)).slice(0, 12)
                      : [],
                    verificationStatus: typeof c?.verificationStatus === 'string' ? c.verificationStatus.slice(0, 32) : undefined,
                    hasUnlockedControl: Boolean(c?.hasUnlockedControl),
                    hasVerifiedLock: Boolean(c?.hasVerifiedLock),
                    multisigVerified: typeof c?.multisigVerified === 'boolean' ? c.multisigVerified : null,
                    spendable: typeof c?.spendable === 'boolean' ? c.spendable : null,
                    staleEvidence: Boolean(c?.staleEvidence),
                  }))
                : [],
              deployerUnlockedPct: safeOptNum(rawAttr.deployerUnlockedPct),
              teamInsiderUnlockedPct: safeOptNum(rawAttr.teamInsiderUnlockedPct),
              unknownLargestSinglePct: safeOptNum(rawAttr.unknownLargestSinglePct),
              unknownCombinedTopPct: safeOptNum(rawAttr.unknownCombinedTopPct),
              deployerFundedHeuristicPct: safeOptNum(rawAttr.deployerFundedHeuristicPct),
              deployerFundedAddresses: Array.isArray(rawAttr.deployerFundedAddresses)
                ? rawAttr.deployerFundedAddresses.filter((a): a is string => typeof a === 'string' && /^0x[0-9a-fA-F]{1,64}$/.test(a)).slice(0, 12)
                : [],
              lpPoolPct: safeOptNum(rawAttr.lpPoolPct),
              treasuryPct: safeOptNum(rawAttr.treasuryPct),
              lockedVerifiedPct: safeOptNum(rawAttr.lockedVerifiedPct),
              lockedUnverifiedPct: safeOptNum(rawAttr.lockedUnverifiedPct),
              lockedUnverifiedAddresses: Array.isArray(rawAttr.lockedUnverifiedAddresses)
                ? rawAttr.lockedUnverifiedAddresses.filter((a): a is string => typeof a === 'string' && /^0x[0-9a-fA-F]{1,64}$/.test(a)).slice(0, 12)
                : [],
              cexCustodyPct: safeOptNum(rawAttr.cexCustodyPct),
              bridgeOrStakingPct: safeOptNum(rawAttr.bridgeOrStakingPct),
              burnPct: safeOptNum(rawAttr.burnPct),
              protocolSystemPct: safeOptNum(rawAttr.protocolSystemPct),
              lpHasSinglePositionRisk: Boolean(rawAttr.lpHasSinglePositionRisk),
              treasurySpendableUnrestricted: Boolean(rawAttr.treasurySpendableUnrestricted),
              treasuryAuthorityUnverified: Boolean(rawAttr.treasuryAuthorityUnverified),
              hasStaleEvidenceOnLargeHolder: Boolean(rawAttr.hasStaleEvidenceOnLargeHolder),
              topLargeHolders: Array.isArray(rawAttr.topLargeHolders)
                ? rawAttr.topLargeHolders.slice(0, 12).map((h) => ({
                    address: typeof h?.address === 'string' && /^0x[0-9a-fA-F]{1,64}$/.test(h.address) ? h.address : '',
                    sharePct: safeOptNum(h?.sharePct),
                    primaryCategory: String(h?.primaryCategory ?? '').slice(0, 48),
                    verificationStatus: String(h?.verificationStatus ?? '').slice(0, 32),
                    evidenceSource: String(h?.evidenceSource ?? '').slice(0, 80),
                    evidenceRef: typeof h?.evidenceRef === 'string' ? h.evidenceRef.slice(0, 120) : null,
                    reason: String(h?.reason ?? '').slice(0, 200),
                  })).filter((h) => Boolean(h.address))
                : [],
            }
          : undefined;
        const safeOptInt = (v: unknown): number | undefined =>
          typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(100_000, Math.round(v)) : undefined;
        const uniqueTradeWallets = safeOptInt(parsed.uniqueTradeWallets);
        const sampledTradeCount = safeOptInt(parsed.sampledTradeCount);
        const verdict = classifyForensicsServer({
          coverageOfTotalSupplyPct: safeNum(parsed.coverageOfTotalSupplyPct),
          largestNonPoolHolderPct: safeNum(parsed.largestNonPoolHolderPct),
          deployerCoFundedCount: Math.max(0, Math.round(safeNum(parsed.deployerCoFundedCount))),
          pingPongVolumeSharePct: safeNum(parsed.pingPongVolumeSharePct),
          top3WalletVolumeSharePct: safeNum(parsed.top3WalletVolumeSharePct),
          sameBlockBurstCount: Math.max(0, Math.round(safeNum(parsed.sameBlockBurstCount))),
          ...(uniqueTradeWallets !== undefined ? { uniqueTradeWallets } : {}),
          ...(sampledTradeCount !== undefined ? { sampledTradeCount } : {}),
          hasActiveDenyCap: Boolean(parsed.hasActiveDenyCap),
          hasMutableTreasuryCap: Boolean(parsed.hasMutableTreasuryCap),
          sellBackRetentionPct:
            typeof parsed.sellBackRetentionPct === 'number' && Number.isFinite(parsed.sellBackRetentionPct)
              ? parsed.sellBackRetentionPct
              : null,
          ...(attribution ? { attribution } : {}),
        });
        await bumpAggregateMetric(env, 'coinsScanned');
        if (verdict.category === 'HIGH_RISK') await bumpAggregateMetric(env, 'threatsFlagged');
        return edgeJsonResponse(verdict, 200, originHeader, 'no-store');
      } catch {
        return edgeJsonResponse({ error: 'invalid_json_body' }, 400, originHeader);
      }
    }

    if (url.pathname === '/api/edge/v1/ptb-dryrun' && request.method === 'POST') {
      try {
        const bodyText = await readBoundedRequestText(request, MAX_PTB_DRYRUN_B64_CHARS + 512);
        if (bodyText === null) {
          return edgeJsonResponse({ error: 'payload_too_large' }, 413, originHeader);
        }
        const parsed = JSON.parse(bodyText) as { txBytesBase64?: unknown; network?: unknown };
        const txBytes = typeof parsed.txBytesBase64 === 'string' ? parsed.txBytesBase64.trim() : '';
        if (!txBytes || txBytes.length > MAX_PTB_DRYRUN_B64_CHARS || !/^[A-Za-z0-9+/=\s]+$/.test(txBytes)) {
          return edgeJsonResponse({ error: 'invalid_tx_bytes' }, 400, originHeader);
        }
        const cleanB64 = txBytes.replace(/\s+/g, '');
        let rawBytes: Uint8Array;
        try {
          const bin = atob(cleanB64);
          rawBytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i += 1) rawBytes[i] = bin.charCodeAt(i);
        } catch {
          return edgeJsonResponse({ ok: false, error: 'invalid_base64_tx_bytes', bcsCanonicalChecked: false }, 400, originHeader);
        }
        if (rawBytes.byteLength === 0 || rawBytes.byteLength > 128 * 1024) {
          return edgeJsonResponse({ ok: false, error: 'payload_too_large', bcsCanonicalChecked: false }, 413, originHeader);
        }

        const decoded = decodePtb(rawBytes);
        if (!decoded.decoded) {
          return edgeJsonResponse(
            {
              ok: false,
              status: 'error',
              error: decoded.issues[0] ?? 'Non-canonical BCS TransactionData bytes rejected.',
              simulationTransport: 'sui_graphql_simulateTransaction',
              bcsCanonicalChecked: true,
              maxPayloadBytes: 128 * 1024,
              riskFlags: decoded.issues,
            },
            400,
            originHeader,
            'no-store',
          );
        }
        if (decoded.hasReservationTrailer) {
          return edgeJsonResponse(
            {
              ok: false,
              status: 'error',
              error: 'Refused transaction carrying synthetic 0xac coin-reservation trailer.',
              simulationTransport: 'sui_graphql_simulateTransaction',
              bcsCanonicalChecked: true,
              maxPayloadBytes: 128 * 1024,
              riskFlags: ['Synthetic 0xac coin-reservation trailer detected'],
            },
            400,
            originHeader,
            'no-store',
          );
        }

        const net = parsed.network === 'testnet' ? 'testnet' : 'mainnet';
        const gqlUrl =
          net === 'testnet'
            ? 'https://graphql.testnet.sui.io/graphql'
            : 'https://graphql.mainnet.sui.io/graphql';
        const gqlQuery = `query EdgeDryRun($tx: JSON!) {
          simulateTransaction(transaction: $tx, checksEnabled: true, doGasSelection: false) {
            effects {
              status
              executionError { message }
              gasEffects {
                gasSummary {
                  computationCost
                  storageCost
                  storageRebate
                  nonRefundableStorageFee
                }
              }
              balanceChanges {
                nodes {
                  owner { address }
                  coinType { repr }
                  amount
                }
              }
              objectChanges {
                nodes {
                  address
                  idCreated
                  idDeleted
                  outputState {
                    owner {
                      __typename
                      ... on AddressOwner { address { address } }
                      ... on ObjectOwner { address { address } }
                      ... on Shared { initialSharedVersion }
                      ... on ConsensusAddressOwner { address { address } }
                      ... on Immutable { _ }
                    }
                    asMoveObject { contents { type { repr } } }
                    asMovePackage { address }
                  }
                  inputState {
                    owner {
                      __typename
                      ... on AddressOwner { address { address } }
                      ... on ObjectOwner { address { address } }
                      ... on Shared { initialSharedVersion }
                      ... on ConsensusAddressOwner { address { address } }
                      ... on Immutable { _ }
                    }
                    asMoveObject { contents { type { repr } } }
                  }
                }
              }
            }
          }
        }`;
        const rpcRes = await fetch(gqlUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            query: gqlQuery,
            variables: { tx: { bcs: { value: cleanB64 } } },
          }),
          signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
          redirect: 'manual',
        });
        if (rpcRes.status >= 300 && rpcRes.status < 400) {
          return edgeJsonResponse({ error: 'upstream_redirect_blocked' }, 502, originHeader);
        }
        const text = await readBoundedResponseText(rpcRes, MAX_UPSTREAM_BYTES);
        await bumpAggregateMetric(env, 'ptbsDryRun');
        let parsedGql: {
          data?: {
            simulateTransaction?: {
              effects?: {
                status?: string;
                executionError?: { message?: string } | null;
                gasEffects?: {
                  gasSummary?: {
                    computationCost?: string | number;
                    storageCost?: string | number;
                    storageRebate?: string | number;
                    nonRefundableStorageFee?: string | number;
                  };
                };
                balanceChanges?: {
                  nodes?: Array<{
                    owner?: { address?: string };
                    coinType?: { repr?: string };
                    amount?: string | number;
                  }>;
                };
                objectChanges?: {
                  nodes?: Array<{
                    address?: string;
                    idCreated?: boolean;
                    idDeleted?: boolean;
                    outputState?: {
                      owner?: {
                        __typename?: string;
                        address?: { address?: string };
                        initialSharedVersion?: string | number;
                      } | null;
                      asMoveObject?: { contents?: { type?: { repr?: string } } };
                      asMovePackage?: { address?: string };
                    } | null;
                    inputState?: {
                      owner?: {
                        __typename?: string;
                        address?: { address?: string };
                        initialSharedVersion?: string | number;
                      } | null;
                      asMoveObject?: { contents?: { type?: { repr?: string } } };
                    } | null;
                  }>;
                };
              };
            } | null;
          } | null;
          errors?: Array<{ message?: string }>;
        } | null = null;
        try {
          parsedGql = JSON.parse(text);
        } catch {
          parsedGql = null;
        }
        const fx = parsedGql?.data?.simulateTransaction?.effects;
        const gasUsed = fx?.gasEffects?.gasSummary;
        const safeMist = (v: string | number | undefined): bigint => {
          const s = String(v ?? '0').trim();
          return /^\d+$/.test(s) ? BigInt(s) : 0n;
        };
        const compMist = safeMist(gasUsed?.computationCost);
        const storeMist = safeMist(gasUsed?.storageCost);
        const rebateMist = safeMist(gasUsed?.storageRebate);
        const netGasMist = compMist + storeMist - rebateMist;
        const bChanges = (fx?.balanceChanges?.nodes ?? []).map((bc) => ({
          owner: bc.owner?.address ?? 'unknown',
          coinType: bc.coinType?.repr ?? '',
          amountRaw: String(bc.amount ?? '0'),
        }));
        const objNodes = fx?.objectChanges?.nodes ?? [];
        const normAddr64 = (v: string | null | undefined): string => {
          const clean = (v ?? '').trim().toLowerCase();
          if (!/^0x[0-9a-f]{1,64}$/.test(clean)) return '';
          return `0x${clean.slice(2).padStart(64, '0')}`;
        };
        const senderNorm = normAddr64(decoded.sender);
        const senderSuiMist = bChanges
          .filter((bc) => {
            if (!senderNorm || normAddr64(bc.owner) !== senderNorm) return false;
            const ct = bc.coinType.trim().toLowerCase();
            return /^0x0*2::sui::sui$/.test(ct);
          })
          .reduce((acc, bc) => (/^-?\d+$/.test(bc.amountRaw.trim()) ? acc + BigInt(bc.amountRaw.trim()) : acc), 0n);
        const isKioskCloseTx = decoded.moveCalls.some(
          (mc) => normAddr64(mc.packageId) === normAddr64('0x2') && mc.module === 'kiosk' && mc.function === 'close_and_withdraw',
        );
        const hasExternalXfer = decoded.transfers.some((t) => {
          const dest = normAddr64(t.recipient);
          return !dest || !senderNorm || dest !== senderNorm;
        });
        const exemptKioskCapClose = isKioskCloseTx && !hasExternalXfer && senderSuiMist >= 0n;
        let createdCount = 0;
        let mutatedCount = 0;
        let deletedCount = 0;
        let transferredCount = 0;
        const riskFlags: string[] = [];
        for (const hit of decoded.sensitiveCapHits) {
          if (exemptKioskCapClose && /kioskownercap/i.test(hit)) continue;
          riskFlags.push(`BCS references sensitive capability: ${hit}`);
        }
        for (const o of objNodes) {
          const pkgAddr = o.outputState?.asMovePackage?.address;
          if (pkgAddr) {
            riskFlags.push(`Publishes new Move package bytecode: ${pkgAddr}`);
            continue;
          }
          const outType = o.outputState?.asMoveObject?.contents?.type?.repr ?? '';
          const inType = o.inputState?.asMoveObject?.contents?.type?.repr ?? '';
          const objType = outType || inType;
          const inOwn = o.inputState?.owner;
          const outOwn = o.outputState?.owner;
          const inKind = inOwn?.__typename ?? '';
          const outKind = outOwn?.__typename ?? '';
          const inOwnerAddr = normAddr64(inOwn?.address?.address);
          const outOwnerAddr = normAddr64(outOwn?.address?.address);
          const wasSenderOwned =
            Boolean(senderNorm) &&
            (inKind === 'AddressOwner' || inKind === 'ConsensusAddressOwner') &&
            inOwnerAddr === senderNorm;
          const transferredAway =
            wasSenderOwned &&
            (outKind === 'AddressOwner' || outKind === 'ConsensusAddressOwner') &&
            outOwnerAddr !== senderNorm;
          const wrapped = wasSenderOwned && (outKind === 'ObjectOwner' || (!o.outputState && !o.idDeleted));
          const shared = wasSenderOwned && outKind === 'Shared';
          const frozen = wasSenderOwned && outKind === 'Immutable';
          const isCoinObj = /^0x0*2::coin::coin</i.test(objType.trim());
          if (transferredAway) transferredCount += 1;
          if (o.idCreated) createdCount += 1;
          else if (o.idDeleted) deletedCount += 1;
          else if (!transferredAway) mutatedCount += 1;

          if (wasSenderOwned && !isCoinObj && (transferredAway || wrapped || shared || frozen || o.idDeleted)) {
            const isExemptKioskCap =
              Boolean(o.idDeleted) && exemptKioskCapClose && /^0x0*2::kiosk::KioskOwnerCap$/i.test(objType.trim());
            if (!isExemptKioskCap) {
              const reason = o.idDeleted
                ? 'deleted'
                : wrapped
                  ? 'wrapped'
                  : shared
                    ? 'shared'
                    : frozen
                      ? 'frozen'
                      : `transferred to ${(outOwn?.address?.address ?? 'external').slice(0, 10)}…`;
              riskFlags.push(`NON_COIN_ASSET_EXIT: ${objType || o.address || 'object'} (${reason})`);
            }
          }
          if (!objType || !SENSITIVE_CAP_TYPE_RE.test(objType)) continue;
          if (o.idDeleted && exemptKioskCapClose && /^0x0*2::kiosk::KioskOwnerCap$/i.test(objType.trim())) continue;
          if (o.idDeleted) riskFlags.push(`Deletes sensitive capability: ${objType}`);
          else if (o.idCreated) riskFlags.push(`Creates sensitive capability: ${objType}`);
          else riskFlags.push(`Mutates sensitive capability: ${objType}`);
        }
        const txStatus =
          fx?.status?.toUpperCase() === 'SUCCESS'
            ? 'success'
            : fx?.status?.toUpperCase() === 'FAILURE'
              ? 'failure'
              : parsedGql?.errors?.length
                ? 'error'
                : 'unknown';
        const errorMsg = fx?.executionError?.message ?? parsedGql?.errors?.[0]?.message ?? null;
        if (riskFlags.length > 0) await bumpAggregateMetric(env, 'threatsFlagged');
        return edgeJsonResponse(
          {
            ok: rpcRes.ok && txStatus === 'success',
            network: net,
            status: txStatus,
            simulationTransport: 'sui_graphql_simulateTransaction',
            bcsCanonicalChecked: true,
            maxPayloadBytes: 128 * 1024,
            error: errorMsg,
            gasSummary: {
              computationCostMist: compMist.toString(),
              storageCostMist: storeMist.toString(),
              storageRebateMist: rebateMist.toString(),
              netGasMist: netGasMist.toString(),
              netGasSui: Number((Number(netGasMist) / 1e9).toFixed(6)),
            },
            balanceChanges: bChanges,
            objectSummary: { created: createdCount, mutated: mutatedCount, deleted: deletedCount, transferred: transferredCount },
            riskFlags: Array.from(new Set(riskFlags)),
            summary:
              txStatus === 'success'
                ? `Dry-run succeeded (${bChanges.length} balance delta(s), net gas ${(Number(netGasMist) / 1e9).toFixed(6)} SUI, ${new Set(riskFlags).size} cap warning(s)).`
                : `Dry-run failed: ${errorMsg ?? 'validator rejected tx'}`,
            raw: parsedGql?.data?.simulateTransaction ?? parsedGql?.errors ?? null,
          },
          rpcRes.status,
          originHeader,
          'no-store',
        );
      } catch (err) {
        const mapped = edgeErrorCode(err);
        return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
      }
    }

    if (url.pathname === '/api/edge/market/prices') {
      const coinsParam = (url.searchParams.get('coins') ?? '').trim();
      const rawTokens = coinsParam
        .split(',')
        .map((c) => c.trim().replace(/^sui:/i, ''))
        .filter((c) => /^0x[0-9a-fA-F]{1,64}::[A-Za-z_][A-Za-z0-9_]*::[A-Za-z_][A-Za-z0-9_]*$/.test(c));
      const uniqueCoins = Array.from(new Set(rawTokens)).slice(0, 30);
      if (uniqueCoins.length === 0) {
        return edgeJsonResponse({ error: 'invalid_coins_param' }, 400, originHeader);
      }
      const normKey = (ct: string): string => {
        const [pkg, mod, st] = ct.split('::');
        const hex = (pkg ?? '').replace(/^0x/i, '').toLowerCase().padStart(64, '0');
        return `0x${hex}::${(mod ?? '').toLowerCase()}::${(st ?? '').toLowerCase()}`;
      };
      const nowSec = Math.floor(Date.now() / 1000);
      const llamaKeys = uniqueCoins.map((c) => `sui:${c}`).join(',');
      const llamaCacheKey = buildCanonicalCacheKey(url.origin, `${url.pathname}:llama`, [['coins', uniqueCoins.map(normKey).sort().join(',')]]);
      const dsCacheKey = buildCanonicalCacheKey(url.origin, `${url.pathname}:ds`, [['coins', uniqueCoins.map(normKey).sort().join(',')]]);

      const llamaPrices = new Map<string, { price: number; timestamp: number; stale: boolean }>();
      const dsPrices = new Map<string, { price: number; liquidityUsd: number }>();
      const dbPrices = new Map<string, number>();
      const krakenPrices = new Map<string, number>();
      const coinbasePrices = new Map<string, number>();
      const gatePrices = new Map<string, number>();
      let anyStale = false;

      const needsKraken = uniqueCoins.some((c) => Boolean(VERIFIED_SUI_TOKEN_BY_NORM.get(normKey(c))?.krakenPair));
      const needsCbCoins = uniqueCoins
        .map((c) => ({ nk: normKey(c), pair: VERIFIED_SUI_TOKEN_BY_NORM.get(normKey(c))?.coinbasePair }))
        .filter((x): x is { nk: string; pair: string } => Boolean(x.pair));
      const needsGateCoins = uniqueCoins
        .map((c) => ({ nk: normKey(c), pair: VERIFIED_SUI_TOKEN_BY_NORM.get(normKey(c))?.gatePair }))
        .filter((x): x is { nk: string; pair: string } => Boolean(x.pair));

      const [llamaRes, dsRes, dbSumRes, krakenRes, ...cbAndGateRes] = await Promise.allSettled([
        cachedCoalescedUpstreamJson(
          llamaCacheKey,
          `https://coins.llama.fi/prices/current/${encodeURIComponent(llamaKeys).replace(/%2C/g, ',')}`,
          originHeader,
          60,
          {},
          env,
        ),
        cachedCoalescedUpstreamJson(
          dsCacheKey,
          `https://api.dexscreener.com/tokens/v1/sui/${uniqueCoins.join(',')}`,
          originHeader,
          60,
          {},
          env,
        ),
        cachedCoalescedUpstreamJson(
          buildCanonicalCacheKey(url.origin, `${url.pathname}:db-summary`, []),
          'https://deepbook-indexer.mainnet.mystenlabs.com/summary',
          originHeader,
          30,
          {},
          env,
        ),
        needsKraken
          ? cachedCoalescedUpstreamJson(
              buildCanonicalCacheKey(url.origin, `${url.pathname}:kraken`, []),
              'https://api.kraken.com/0/public/Ticker?pair=SUIUSD,USDCUSD,USDTZUSD',
              originHeader,
              45,
              {},
              env,
            )
          : Promise.resolve(null),
        ...needsCbCoins.slice(0, 3).map((x) =>
          cachedCoalescedUpstreamJson(
            buildCanonicalCacheKey(url.origin, `${url.pathname}:cb-${x.pair.toLowerCase()}`, []),
            `https://api.coinbase.com/v2/prices/${encodeURIComponent(x.pair)}/spot`,
            originHeader,
            45,
            {},
            env,
          ),
        ),
        ...needsGateCoins.slice(0, 3).map((x) =>
          cachedCoalescedUpstreamJson(
            buildCanonicalCacheKey(url.origin, `${url.pathname}:gate-${x.pair.toLowerCase()}`, []),
            `https://api.gateio.ws/api/v4/spot/tickers?currency_pair=${encodeURIComponent(x.pair)}`,
            originHeader,
            45,
            {},
            env,
          ),
        ),
      ]);

      if (llamaRes.status === 'fulfilled' && llamaRes.value.ok) {
        if (llamaRes.value.headers.get('X-Glacier-Stale') === '1') anyStale = true;
        try {
          const j = JSON.parse(await llamaRes.value.text()) as {
            coins?: Record<string, { price?: number; timestamp?: number }>;
          };
          for (const [k, v] of Object.entries(j.coins ?? {})) {
            const ct = k.replace(/^sui:/i, '');
            const px = Number(v?.price);
            const ts = Number(v?.timestamp);
            const ageSec = nowSec - ts;
            // Fresh <= 30m; 30m..4h accepted as honestly stale-tagged (covers quieter wrapped stables)
            if (Number.isFinite(px) && px > 0 && Number.isFinite(ts) && ts > 0 && ts <= nowSec + 60 && ageSec <= 14_400) {
              const isStaleMark = ageSec > 1_800;
              if (isStaleMark) anyStale = true;
              llamaPrices.set(normKey(ct), { price: px, timestamp: ts, stale: isStaleMark });
            }
          }
        } catch {
          // ignore malformed llama body
        }
      }
      if (dsRes.status === 'fulfilled' && dsRes.value.ok) {
        if (dsRes.value.headers.get('X-Glacier-Stale') === '1') anyStale = true;
        try {
          const pairs = JSON.parse(await dsRes.value.text()) as Array<{
            chainId?: string;
            baseToken?: { address?: string };
            priceUsd?: string | number;
            liquidity?: { usd?: number };
          }>;
          if (Array.isArray(pairs)) {
            for (const p of pairs) {
              if (p.chainId !== 'sui' || !p.baseToken?.address) continue;
              const px = Number(p.priceUsd);
              const liq = Number(p.liquidity?.usd ?? 0);
              if (!Number.isFinite(px) || px <= 0 || !Number.isFinite(liq) || liq < 5_000) continue;
              const nk = normKey(p.baseToken.address);
              const prev = dsPrices.get(nk);
              if (!prev || liq > prev.liquidityUsd) {
                dsPrices.set(nk, { price: px, liquidityUsd: liq });
              }
            }
          }
        } catch {
          // ignore malformed dexscreener body
        }
      }
      if (dbSumRes.status === 'fulfilled' && dbSumRes.value && dbSumRes.value.ok) {
        try {
          const rows = JSON.parse(await dbSumRes.value.text()) as Array<{
            trading_pairs?: string;
            last_price?: number;
            quote_volume?: number;
          }>;
          if (Array.isArray(rows)) {
            for (const r of rows) {
              const pair = String(r.trading_pairs ?? '').toUpperCase();
              const px = Number(r.last_price ?? 0);
              const qv = Number(r.quote_volume ?? 0);
              if (!pair.endsWith('_USDC') || !(px > 0) || !(qv > 0)) continue;
              const baseSym = pair.slice(0, -'_USDC'.length);
              const canon = VERIFIED_SUI_TOKENS.find((t) => t.symbol.toUpperCase() === baseSym);
              if (canon) dbPrices.set(normKey(canon.coinType), px);
            }
          }
        } catch {
          // ignore malformed DeepBook summary
        }
      }
      if (krakenRes.status === 'fulfilled' && krakenRes.value && krakenRes.value.ok) {
        try {
          const kj = JSON.parse(await krakenRes.value.text()) as {
            result?: Record<string, { c?: string[] }>;
          };
          for (const tok of VERIFIED_SUI_TOKENS) {
            if (!tok.krakenPair) continue;
            const px = Number(kj.result?.[tok.krakenPair]?.c?.[0] ?? 0);
            if (Number.isFinite(px) && px > 0) krakenPrices.set(normKey(tok.coinType), px);
          }
        } catch {
          // ignore malformed Kraken ticker
        }
      }
      const cbSlice = needsCbCoins.slice(0, 3);
      for (let i = 0; i < cbSlice.length; i += 1) {
        const res = cbAndGateRes[i];
        if (res && res.status === 'fulfilled' && res.value && res.value.ok) {
          try {
            const j = JSON.parse(await res.value.text()) as { data?: { amount?: string } };
            const px = Number(j.data?.amount);
            if (Number.isFinite(px) && px > 0) coinbasePrices.set(cbSlice[i]!.nk, px);
          } catch {
            // ignore
          }
        }
      }
      const gateSlice = needsGateCoins.slice(0, 3);
      for (let i = 0; i < gateSlice.length; i += 1) {
        const res = cbAndGateRes[cbSlice.length + i];
        if (res && res.status === 'fulfilled' && res.value && res.value.ok) {
          try {
            const arr = JSON.parse(await res.value.text()) as Array<{ last?: string }>;
            const px = Number(arr?.[0]?.last ?? 0);
            if (Number.isFinite(px) && px > 0) gatePrices.set(gateSlice[i]!.nk, px);
          } catch {
            // ignore
          }
        }
      }

      const prices: Record<string, { priceUsd: number; source: string; stale?: boolean; disagreement?: boolean }> = {};
      const disagreements: string[] = [];
      for (const ct of uniqueCoins) {
        const nk = normKey(ct);
        const llama = llamaPrices.get(nk);
        const ds = dsPrices.get(nk);
        const db = dbPrices.get(nk);
        const kr = krakenPrices.get(nk);
        const cb = coinbasePrices.get(nk);
        const gt = gatePrices.get(nk);

        const candidates: Array<{ source: string; price: number; stale?: boolean }> = [];
        if (llama) candidates.push({ source: 'defillama', price: llama.price, ...(llama.stale ? { stale: true } : {}) });
        if (ds) candidates.push({ source: 'dexscreener', price: ds.price });
        if (db !== undefined) candidates.push({ source: 'deepbook_v3', price: db });
        if (kr !== undefined) candidates.push({ source: 'kraken', price: kr });
        if (cb !== undefined) candidates.push({ source: 'coinbase', price: cb });
        if (gt !== undefined) candidates.push({ source: 'gate_spot', price: gt });

        if (candidates.length === 0) continue;
        // Prefer non-stale live prices for disagreement comparison when available
        const liveCands = candidates.filter((c) => !c.stale);
        const checkSet = liveCands.length >= 2 ? liveCands : candidates;
        if (checkSet.length >= 2) {
          const minP = Math.min(...checkSet.map((c) => c.price));
          const maxP = Math.max(...checkSet.map((c) => c.price));
          if (minP > 0 && (maxP - minP) / minP > 0.15) {
            disagreements.push(ct);
            continue; // Fail closed: omit ambiguous divergent prices
          }
        }
        const preferred =
          (llama && !llama.stale ? { priceUsd: llama.price, source: 'defillama' } : null) ??
          (cb !== undefined ? { priceUsd: cb, source: 'coinbase' } : null) ??
          (kr !== undefined ? { priceUsd: kr, source: 'kraken' } : null) ??
          (db !== undefined ? { priceUsd: db, source: 'deepbook_v3' } : null) ??
          (ds ? { priceUsd: ds.price, source: 'dexscreener' } : null) ??
          (gt !== undefined ? { priceUsd: gt, source: 'gate_spot' } : null) ??
          { priceUsd: llama!.price, source: 'defillama', stale: true };
        prices[nk] = preferred;
      }

      return edgeJsonResponse(
        {
          ok: true,
          asOfIso: new Date().toISOString(),
          stale: anyStale,
          prices,
          disagreements,
        },
        200,
        originHeader,
        'public, max-age=45, s-maxage=45',
        anyStale ? { 'X-Glacier-Stale': '1', 'X-Glacier-As-Of': new Date().toISOString() } : undefined,
      );
    }

    if (url.pathname === '/api/edge/intel/scallop-market') {
      const keyUrl = buildCanonicalCacheKey(url.origin, url.pathname, []);
      const onChainKeyUrl = buildCanonicalCacheKey(url.origin, `${url.pathname}:onchain`, []);
      const rlKeyUrl = buildCanonicalCacheKey(url.origin, `${url.pathname}:rl`, []);
      const cs = getCacheStore();
      if (cs) {
        const onChainHit = await cs.match(new Request(onChainKeyUrl, { method: 'GET' }));
        if (onChainHit) return withCorsHeaders(onChainHit, originHeader);
      }
      try {
        const res = await cachedCoalescedUpstreamJson(
          keyUrl,
          'https://sdk.api.scallop.io/api/market',
          originHeader,
          60,
          {},
          env,
        );
        if (res.status === 429 || res.status >= 500) {
          // Tier 1 keyless bypass: read Scallop's live on-chain Market tables directly via Sui Mainnet GraphQL
          // + DefiLlama coins prices (0 rate limits, matches DefiLlama debt within ~0.01%!).
          try {
            const gqlRes = await cachedCoalescedUpstreamJson(
              buildCanonicalCacheKey(url.origin, `${url.pathname}:gql-tables`, []),
              'https://graphql.mainnet.sui.io/graphql',
              originHeader,
              60,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ query: buildScallopOnChainGraphqlQuery(SCALLOP_MAINNET_MARKET_TABLES) }),
              },
              env,
            );
            if (gqlRes.ok) {
              const gqlJson = (await gqlRes.json()) as { data?: ScallopOnChainGqlTables };
              const coinKeys = new Set<string>();
              for (const n of gqlJson.data?.bs?.dynamicFields?.nodes ?? []) {
                const raw = String(n.name?.json ?? '').trim();
                if (raw) coinKeys.add(`sui:${raw.startsWith('0x') ? raw : `0x${raw}`}`);
              }
              for (const n of gqlJson.data?.cs?.dynamicFields?.nodes ?? []) {
                const raw = String(n.name?.json ?? '').trim();
                if (raw) coinKeys.add(`sui:${raw.startsWith('0x') ? raw : `0x${raw}`}`);
              }
              if (coinKeys.size > 0) {
                const priceRes = await cachedCoalescedUpstreamJson(
                  buildCanonicalCacheKey(url.origin, `${url.pathname}:llama-prices`, []),
                  `https://coins.llama.fi/prices/current/${Array.from(coinKeys).join(',')}`,
                  originHeader,
                  60,
                  {},
                  env,
                );
                if (priceRes.ok) {
                  const priceJson = (await priceRes.json()) as { coins?: LlamaCoinPriceMap };
                  const snap = parseScallopOnChainMarket(gqlJson.data, priceJson.coins ?? {});
                  if (snap.pools.length > 0) {
                    const out = edgeJsonResponse(
                      {
                        tvl: snap.totalTvlUsd,
                        totalBorrowedUsd: snap.totalBorrowedUsd,
                        totalPoolCashUsd: snap.totalPoolCashUsd,
                        totalCollateralUsd: snap.totalCollateralUsd,
                        updatedAt: snap.updatedAtIso,
                        source: 'sui_graphql_onchain',
                        restApiRateLimited: res.status === 429,
                        pools: snap.pools.map((p) => ({
                          symbol: p.symbol,
                          coinType: p.coinType,
                          coinPrice: p.coinPriceUsd,
                          supplyUsd: p.supplyUsd,
                          borrowUsd: p.borrowUsd,
                          supplyApy: p.supplyApyPct,
                          borrowApy: p.borrowApyPct,
                          utilizationRate: p.utilizationPct,
                          collateralFactor: p.collateralFactorPct,
                          liquidationFactor: p.liquidationFactorPct,
                          liquidationPenalty: p.liquidationPenaltyPct,
                          alreadyPercent: true,
                        })),
                      },
                      200,
                      originHeader,
                      'public, max-age=60, s-maxage=60',
                    );
                    if (cs) await cs.put(new Request(onChainKeyUrl, { method: 'GET' }), out.clone()).catch(() => {});
                    return out;
                  }
                }
              }
            }
          } catch {
            // fall through to DefiLlama TVL summary stub below
          }

          if (cs) {
            const rlHit = await cs.match(new Request(rlKeyUrl, { method: 'GET' }));
            if (rlHit) return withCorsHeaders(rlHit, originHeader);
          }
          let fallback: { tvlUsd: number; borrowedUsd: number; source: string } | null = null;
          try {
            const llamaRes = await cachedCoalescedUpstreamJson(
              buildCanonicalCacheKey(url.origin, '/api/edge/intel/scallop-llama-fallback', []),
              'https://api.llama.fi/protocol/scallop',
              originHeader,
              180,
              {},
              env,
              {
                maxBytes: 4 * 1024 * 1024,
                transform: (rawBody) => {
                  const d = JSON.parse(rawBody) as { currentChainTvls?: Record<string, number> };
                  return JSON.stringify({
                    tvlUsd: Number(d.currentChainTvls?.Sui ?? 0) || 0,
                    borrowedUsd: Number(d.currentChainTvls?.['Sui-borrowed'] ?? 0) || 0,
                    source: 'defillama',
                  });
                },
              },
            );
            if (llamaRes.ok) {
              fallback = (await llamaRes.json()) as { tvlUsd: number; borrowedUsd: number; source: string };
            }
          } catch {
            // keep null fallback if DefiLlama is unreachable too
          }
          const stub = edgeJsonResponse(
            { pools: [], rateLimited: true, source: 'scallop_rate_limited', fallback },
            200,
            originHeader,
            'public, max-age=20, s-maxage=20',
            { 'X-Glacier-Rate-Limited': '1' },
          );
          if (cs) {
            await cs.put(new Request(rlKeyUrl, { method: 'GET' }), stub.clone()).catch(() => {});
          }
          return stub;
        }
        return res;
      } catch (err) {
        const mapped = edgeErrorCode(err);
        return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
      }
    }

    if (url.pathname === '/api/edge/market/inflow-batch') {
      type InflowCandidate = { poolAddress: string; coinType?: string; symbol?: string };
      let candidates: InflowCandidate[] = [];
      if (request.method === 'POST') {
        const parsed = await readJsonBounded<{ pools?: Array<{ poolAddress?: string; coinType?: string; symbol?: string }> }>(request, 16_384);
        if (!parsed.ok) return edgeJsonResponse({ error: parsed.code }, parsed.status, originHeader);
        const body = parsed.data;
        if (Array.isArray(body.pools)) {
          for (const item of body.pools) {
            const p = String(item?.poolAddress ?? '').trim().toLowerCase();
            if (SUI_ADDR_RE.test(p)) {
              candidates.push({
                poolAddress: p,
                coinType: typeof item?.coinType === 'string' && COIN_TYPE_RE.test(item.coinType.trim()) ? item.coinType.trim() : undefined,
                symbol: typeof item?.symbol === 'string' ? item.symbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) : undefined,
              });
            }
          }
        }
      } else {
        const rawPools = (url.searchParams.get('pools') ?? '').trim();
        const rawCoins = (url.searchParams.get('coinTypes') ?? '').split(',');
        const rawSyms = (url.searchParams.get('symbols') ?? '').split(',');
        candidates = rawPools
          .split(',')
          .map((p, idx) => {
            const addr = p.trim().toLowerCase();
            if (!SUI_ADDR_RE.test(addr)) return null;
            const ct = rawCoins[idx]?.trim() ?? '';
            const sym = rawSyms[idx]?.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) ?? '';
            return {
              poolAddress: addr,
              coinType: COIN_TYPE_RE.test(ct) ? ct : undefined,
              symbol: sym || undefined,
            };
          })
          .filter((x): x is InflowCandidate => x !== null);
      }
      const dedup = new Map<string, InflowCandidate>();
      for (const c of candidates) {
        if (!dedup.has(c.poolAddress)) dedup.set(c.poolAddress, c);
      }
      const poolList = Array.from(dedup.values()).slice(0, 25);
      if (poolList.length === 0) {
        return edgeJsonResponse({ error: 'invalid_pools' }, 400, originHeader);
      }

      type InflowSnap = PackedInflowEntry;

      const cacheStore = getCacheStore();
      const results: Record<string, InflowSnap | null> = {};
      const staleByPool = new Map<string, InflowSnap>();
      const uncached: InflowCandidate[] = [];
      let subrequestsUsed = 0;
      let hasAnyStale = false;
      let hasAnyRateLimit = false;
      let oldestStaleAsOfMs = Infinity;

      const markStale = (asOfIso: string) => {
        hasAnyStale = true;
        const ms = Date.parse(asOfIso);
        if (Number.isFinite(ms) && ms < oldestStaleAsOfMs) oldestStaleAsOfMs = ms;
      };

      const inflowCacheKeyFor = (cand: InflowCandidate): string => {
        const ctNorm = cand.coinType ? normalizeCanonicalCoinType(cand.coinType) : 'nocoin';
        return `${cand.poolAddress}:${ctNorm}`;
      };

      const nowMs = Date.now();
      // Read packed KV store AT MOST once per 30s per isolate (1 KV read for all pools instead of 24!)
      if (env.GLACIER_KV && nowMs - lastPackedInflowKvReadAt >= INFLOW_KV_READ_MIN_MS) {
        lastPackedInflowKvReadAt = nowMs;
        try {
          const rawPacked = await env.GLACIER_KV.get(INFLOW_ALL_KV_KEY);
          if (rawPacked) {
            const parsed = JSON.parse(rawPacked) as Record<string, InflowSnap>;
            if (parsed && typeof parsed === 'object') {
              for (const [k, v] of Object.entries(parsed)) {
                if (v && typeof v.fetchedAtMs === 'number' && !packedInflowMem[k]) {
                  packedInflowMem[k] = v;
                } else if (v && typeof v.fetchedAtMs === 'number' && v.fetchedAtMs > (packedInflowMem[k]?.fetchedAtMs ?? 0)) {
                  packedInflowMem[k] = v;
                }
              }
            }
          }
        } catch {
          // Non-fatal: continue with isolate memory + Cache API
        }
      }

      // Pass 1: Read ONE packed Edge Cache entry + isolate packed KV memory (1 subrequest instead of 25!)
      const inflowPackCacheUrl = buildCanonicalCacheKey(url.origin, '/api/edge/market/inflow-pack-v4', []);
      const inflowPackReq = new Request(inflowPackCacheUrl, { method: 'GET' });
      let cachePackDirty = false;
      if (cacheStore) {
        const packHit = await cacheStore.match(inflowPackReq);
        if (packHit && packHit.ok) {
          try {
            const packJson = (await packHit.json()) as Record<string, InflowSnap>;
            if (packJson && typeof packJson === 'object') {
              for (const [k, v] of Object.entries(packJson)) {
                if (v && typeof v.fetchedAtMs === 'number') {
                  if (!packedInflowMem[k] || v.fetchedAtMs > packedInflowMem[k]!.fetchedAtMs) {
                    packedInflowMem[k] = v;
                  }
                }
              }
            }
          } catch {
            // Ignore malformed pack cache entry
          }
        }
      }
      for (const cand of poolList) {
        const packedKey = inflowCacheKeyFor(cand);
        const hit = packedInflowMem[packedKey];
        if (hit && hit.status !== 'RATE_LIMITED' && hit.status !== 'UPSTREAM_ERROR') {
          const ageMs = nowMs - (hit.fetchedAtMs || 0);
          const freshTtlMs = hit.status === 'OK' ? 120_000 : 60_000;
          if (ageMs >= 0 && ageMs < freshTtlMs) {
            results[cand.poolAddress] = hit;
            continue;
          }
          if (hit.status === 'OK' && hit.totalTradesSampled > 0 && ageMs < INFLOW_STALE_MAX_AGE_MS) {
            staleByPool.set(cand.poolAddress, hit);
          }
        }
        uncached.push(cand);
      }

      // Helper: Parse GeckoTerminal trades JSON -> InflowSnap
      const parseGeckoTrades = (raw: string, poolAddr: string, venueSource: InflowSnap['venueSource']): InflowSnap | null => {
        try {
          const parsed = JSON.parse(raw) as { data?: Array<{ attributes?: { kind?: string; volume_in_usd?: string | number } }> };
          const items = Array.isArray(parsed.data) ? parsed.data : [];
          const fetchedAtMs = Date.now();
          const asOfIso = new Date(fetchedAtMs).toISOString();
          if (items.length === 0) {
            return {
              poolAddress: poolAddr,
              buyVolumeUsd: 0,
              sellVolumeUsd: 0,
              netInflowUsd: 0,
              totalTradesSampled: 0,
              fetchedAtMs,
              asOfIso,
              stale: false,
              venueSource,
              status: 'QUIET_ZERO_TRADES',
            };
          }
          let buyUsd = 0;
          let sellUsd = 0;
          for (const item of items) {
            const vol = Math.max(0, Number(item.attributes?.volume_in_usd ?? 0) || 0);
            if (String(item.attributes?.kind ?? '').toLowerCase() === 'sell') sellUsd += vol;
            else buyUsd += vol;
          }
          return {
            poolAddress: poolAddr,
            buyVolumeUsd: Number(buyUsd.toFixed(2)),
            sellVolumeUsd: Number(sellUsd.toFixed(2)),
            netInflowUsd: Number((buyUsd - sellUsd).toFixed(2)),
            totalTradesSampled: items.length,
            fetchedAtMs,
            asOfIso,
            stale: false,
            venueSource,
            status: 'OK',
          };
        } catch {
          return null;
        }
      };

      const countedFetch = async (targetUrl: string, init: RequestInit): Promise<Response> => {
        if (subrequestsUsed >= INFLOW_MAX_SUBREQUESTS) {
          throw new Error('inflow_subrequest_budget_exhausted');
        }
        subrequestsUsed += 1;
        return fetch(targetUrl, {
          ...init,
          signal: init.signal ?? AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
          redirect: 'manual',
        });
      };

      // Cached DeepBook summary + pool registry (`base_asset_id`) so Tier 2 strictly matches
      // `cand.coinType` against canonical DeepBook base coin (zero copycat poisoning!) and costs
      // 0 subrequests when warm instead of 2 uncached fetches per request.
      const loadDeepBookFallbackMeta = async () => {
        const memFresh = deepBookMetaMem && Date.now() - deepBookMetaMem.atMs < 30_000;
        if (memFresh && deepBookMetaMem) return deepBookMetaMem;
        const dbBreaker = getOpenBreaker('deepbook');
        if (dbBreaker.open && deepBookMetaMem) return deepBookMetaMem;
        if (dbBreaker.open) {
          return { atMs: Date.now(), activeMap: new Map(), quoteUsdBySym: new Map([['USDC', 1]]) };
        }

        const readCachedOrFetchJson = async <T,>(cachePath: string, upstream: string, ttlSec: number): Promise<T | null> => {
          const kUrl = buildCanonicalCacheKey(url.origin, cachePath, []);
          const req = new Request(kUrl, { method: 'GET' });
          if (cacheStore) {
            const hit = await cacheStore.match(req);
            if (hit && hit.ok) {
              try {
                return (await hit.json()) as T;
              } catch {
                // refetch below
              }
            }
          }
          if (subrequestsUsed >= INFLOW_MAX_SUBREQUESTS) return null;
          try {
            const res = await countedFetch(upstream, {
              headers: { Accept: 'application/json' },
              signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
              redirect: 'manual',
            });
            if (res.ok) {
              recordBreakerSuccess('deepbook');
              const txt = await readBoundedResponseText(res, MAX_UPSTREAM_BYTES);
              if (cacheStore) {
                const h = baseSecurityHeaders(false);
                h.set('Content-Type', 'application/json; charset=utf-8');
                h.set('Cache-Control', `public, max-age=${ttlSec}, s-maxage=${ttlSec}`);
                await cacheStore.put(req, new Response(txt, { status: 200, headers: h })).catch(() => {});
              }
              return JSON.parse(txt) as T;
            }
            if (res.status === 429 || res.status >= 500) {
              recordBreakerFailure('deepbook', res.status, res.status === 429 ? parseRetryAfterSec(res) : undefined);
            }
          } catch {
            recordBreakerFailure('deepbook', 0);
          }
          return null;
        };

        const [rows, poolsMeta] = await Promise.all([
          readCachedOrFetchJson<Array<{ trading_pairs?: string; last_price?: number; quote_volume?: number }>>(
            '/api/edge/market/db-summary-cache-v1',
            'https://deepbook-indexer.mainnet.mystenlabs.com/summary',
            30,
          ),
          readCachedOrFetchJson<Array<{ pool_name?: string; base_asset_id?: string }>>(
            '/api/edge/market/db-pools-cache-v1',
            'https://deepbook-indexer.mainnet.mystenlabs.com/get_pools',
            600,
          ),
        ]);

        const activeMap = new Map<string, { lastPrice: number; quoteVolume: number; quoteVolumeUsd: number; quoteSym: string; baseCoinTypeNorm: string }>();
        const quoteUsdBySym = new Map<string, number>([['USDC', 1]]);
        if (Array.isArray(rows) && Array.isArray(poolsMeta)) {
          // Derive live USD spot prices for quote assets from `*_USDC` pairs (never guess $1 for non-USDC!)
          for (const r of rows) {
            const pair = String(r.trading_pairs ?? '').toUpperCase();
            const px = Number(r.last_price ?? 0) || 0;
            if (pair.endsWith('_USDC') && px > 0) {
              const base = pair.slice(0, -'_USDC'.length);
              if (base) quoteUsdBySym.set(base, px);
            }
          }
          const baseByPair = new Map<string, string>();
          for (const pm of poolsMeta) {
            const pName = String(pm.pool_name ?? '').toUpperCase();
            const bId = String(pm.base_asset_id ?? '').trim();
            if (pName && COIN_TYPE_RE.test(bId)) {
              baseByPair.set(pName, normalizeCanonicalCoinType(bId));
            }
          }
          for (const r of rows) {
            const pair = String(r.trading_pairs ?? '').toUpperCase();
            const qVol = Number(r.quote_volume ?? 0) || 0;
            const px = Number(r.last_price ?? 0) || 0;
            const baseCoinTypeNorm = baseByPair.get(pair);
            if (pair && qVol > 0 && px > 0 && baseCoinTypeNorm) {
              const quoteSym = pair.split('_')[1] ?? '';
              const quoteUsd = quoteUsdBySym.get(quoteSym) ?? 0;
              activeMap.set(pair, {
                lastPrice: px,
                quoteVolume: qVol,
                quoteVolumeUsd: quoteUsd > 0 ? qVol * quoteUsd : 0,
                quoteSym,
                baseCoinTypeNorm,
              });
            }
          }
          deepBookMetaMem = { atMs: Date.now(), activeMap, quoteUsdBySym };
          return deepBookMetaMem;
        }
        return deepBookMetaMem ?? { atMs: Date.now(), activeMap, quoteUsdBySym };
      };

      const geckoSem = createWorkerSemaphore(2);
      const deepBookSem = createWorkerSemaphore(4);

      const randomJitterMs = (spanMs: number): number => {
        const buf = new Uint32Array(1);
        crypto.getRandomValues(buf);
        return Math.floor((buf[0]! / 0x1_0000_0000) * spanMs);
      };

      const fetchGeckoWithBreaker = async (targetUrl: string): Promise<Response | { failedStatus: number; retryAfterSec?: number; circuitOpen?: boolean }> =>
        geckoSem(async () => {
          const br = getOpenBreaker('geckoterminal');
          if (br.open) {
            return { failedStatus: br.lastStatus || 429, retryAfterSec: br.retryAfterSec, circuitOpen: true };
          }
          if (subrequestsUsed >= INFLOW_MAX_SUBREQUESTS) {
            return { failedStatus: 503 };
          }
          let lastStatus = 0;
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              const res = await countedFetch(targetUrl, {
                headers: { Accept: 'application/json;version=20230203' },
                signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
                redirect: 'manual',
              });
              lastStatus = res.status;
              if (res.ok || res.status === 404) {
                recordBreakerSuccess('geckoterminal');
                return res;
              }
              if (res.status === 429) {
                // CRITICAL: NEVER retry immediately on 429! Trip circuit breaker right away to stop burst storm.
                const waitSec = parseRetryAfterSec(res);
                recordBreakerFailure('geckoterminal', 429, waitSec);
                return { failedStatus: 429, retryAfterSec: waitSec };
              }
              if (res.status >= 500) {
                recordBreakerFailure('geckoterminal', res.status);
                if (attempt === 0 && subrequestsUsed < INFLOW_MAX_SUBREQUESTS - 2) {
                  await new Promise((r) => setTimeout(r, 250 + randomJitterMs(150)));
                  continue;
                }
              }
              return { failedStatus: res.status };
            } catch {
              lastStatus = 0;
              recordBreakerFailure('geckoterminal', 0);
              if (attempt === 0 && subrequestsUsed < INFLOW_MAX_SUBREQUESTS - 2 && !getOpenBreaker('geckoterminal').open) {
                await new Promise((r) => setTimeout(r, 200 + randomJitterMs(120)));
                continue;
              }
            }
          }
          return { failedStatus: lastStatus };
        });

      const resolveTopGeckoPoolForCoin = async (coinType: string, excludeAddr?: string): Promise<{ poolAddress: string | null; status: number; retryAfterSec?: number }> => {
        const ctNorm = normalizeCanonicalCoinType(coinType);
        const tokPoolsCacheUrl = buildCanonicalCacheKey(url.origin, '/api/edge/market/gecko-tok-top-pool', [['ct', ctNorm]]);
        const tokReq = new Request(tokPoolsCacheUrl, { method: 'GET' });
        if (cacheStore) {
          const hitTok = await cacheStore.match(tokReq);
          if (hitTok && hitTok.ok) {
            const j = (await hitTok.json()) as { poolAddress?: string | null };
            if (j.poolAddress && j.poolAddress.toLowerCase() !== excludeAddr) {
              return { poolAddress: j.poolAddress.toLowerCase(), status: 200 };
            }
          }
        }
        const br = getOpenBreaker('geckoterminal');
        if (br.open) {
          return { poolAddress: null, status: br.lastStatus || 429, retryAfterSec: br.retryAfterSec };
        }
        let task = inflightTokPool.get(ctNorm);
        if (!task) {
          task = (async () => {
            const pResp = await fetchGeckoWithBreaker(
              `https://api.geckoterminal.com/api/v2/networks/sui-network/tokens/${encodeURIComponent(coinType)}/pools`,
            );
            if (!(pResp instanceof Response)) {
              return { poolAddress: null, status: pResp.failedStatus, retryAfterSec: pResp.retryAfterSec };
            }
            if (!pResp.ok) return { poolAddress: null, status: pResp.status };
            const pTxt = await readBoundedResponseText(pResp, MAX_UPSTREAM_BYTES);
            const pJson = JSON.parse(pTxt) as {
              data?: Array<{ attributes?: { address?: string; volume_usd?: { h24?: string | number } } }>;
            };
            const sorted = (pJson.data ?? [])
              .filter((p) => p.attributes?.address)
              .sort((a, b) => (Number(b.attributes?.volume_usd?.h24 ?? 0) || 0) - (Number(a.attributes?.volume_usd?.h24 ?? 0) || 0));
            const top = sorted[0]?.attributes?.address?.toLowerCase() ?? null;
            if (cacheStore && top) {
              const h = baseSecurityHeaders(false);
              h.set('Content-Type', 'application/json; charset=utf-8');
              h.set('Cache-Control', 'public, max-age=600, s-maxage=600');
              await cacheStore.put(tokReq, new Response(JSON.stringify({ poolAddress: top }), { status: 200, headers: h }));
            }
            return { poolAddress: top, status: pResp.status };
          })().finally(() => {
            inflightTokPool.delete(ctNorm);
          });
          inflightTokPool.set(ctNorm, task);
        }
        const resolved = await task;
        if (resolved.poolAddress && excludeAddr && resolved.poolAddress === excludeAddr) {
          return { poolAddress: null, status: resolved.status };
        }
        return resolved;
      };

      // Seed shared USD quote marks (DeepBook *_USDC mids + DefiLlama canonical quotes for DEEP/WAL/CETUS/NS/SEND/IKA)
      let quoteUsdMapCache: Map<string, number> | null = null;
      const loadQuoteUsdMap = async (): Promise<Map<string, number>> => {
        if (quoteUsdMapCache) return quoteUsdMapCache;
        const map = new Map<string, number>();
        const dbMeta = await loadDeepBookFallbackMeta();
        for (const tok of VERIFIED_SUI_TOKENS) {
          if (tok.isStable) map.set(normalizeCanonicalCoinType(tok.coinType), 1);
          const symPx = dbMeta.quoteUsdBySym.get(tok.symbol.toUpperCase());
          if (typeof symPx === 'number' && symPx > 0) {
            map.set(normalizeCanonicalCoinType(tok.coinType), symPx);
          }
        }
        const missingQuotes = VERIFIED_SUI_TOKENS.filter((t) => !map.has(normalizeCanonicalCoinType(t.coinType)));
        if (missingQuotes.length > 0 && subrequestsUsed < INFLOW_MAX_SUBREQUESTS - 1) {
          const keys = missingQuotes.slice(0, 14).map((t) => `sui:${t.coinType}`).join(',');
          try {
            const lr = await countedFetch(`https://coins.llama.fi/prices/current/${keys}`, {
              headers: { Accept: 'application/json' },
              signal: AbortSignal.timeout(5_000),
              redirect: 'manual',
            });
            if (lr.ok) {
              const lj = (await lr.json()) as { coins?: Record<string, { price?: number }> };
              for (const [k, v] of Object.entries(lj.coins ?? {})) {
                const px = Number(v?.price ?? 0);
                if (Number.isFinite(px) && px > 0) {
                  map.set(normalizeCanonicalCoinType(k.replace(/^sui:/i, '')), px);
                }
              }
            }
          } catch {
            // Keep DeepBook + canonical stable marks
          }
        }
        quoteUsdMapCache = map;
        return map;
      };

      // SINGLE aliased Sui GraphQL batch (chunked <=10 pools/POST, <=3 subrequests for 25 pools!)
      // Simultaneously verifies pool existence, detects wrapper/copycat pools, AND decodes recent swaps!
      const poolVerifyMap = new Map<string, OnChainPoolVerification>();
      const preDecodedSwapsMap = new Map<string, Awaited<ReturnType<typeof fetchOnChainPoolSwaps>>>();
      const toBatchCandidates = uncached.slice(0, INFLOW_LIVE_WAVE_CAP);
      if (toBatchCandidates.length > 0 && subrequestsUsed < INFLOW_MAX_SUBREQUESTS - 3) {
        const quoteUsdMap = await loadQuoteUsdMap();
        const batchOut = await batchFetchOnChainPoolSwaps(
          toBatchCandidates.map((c) => ({
            poolAddress: c.poolAddress,
            rawCoinTypesHint: c.coinType ? [c.coinType] : undefined,
          })),
          {
            quoteUsdByNorm: quoteUsdMap,
            fetchFn: countedFetch,
            limitPerPool: 15,
            timeoutMs: 7_500,
          },
        );
        for (const [addr, ver] of batchOut.verifyByPool.entries()) {
          poolVerifyMap.set(addr, ver);
        }
        for (const [addr, sw] of batchOut.swapsByPool.entries()) {
          preDecodedSwapsMap.set(addr, sw);
        }
      }

      const fetchAndResolveCandidate = async (cand: InflowCandidate): Promise<InflowSnap> => {
        const addr = cand.poolAddress;
        let sawRateLimit = false;
        let sawUpstreamError = false;
        let lastHttpStatus = 0;
        let lastRetryAfterSec: number | undefined;

        // Tier 0: Sui Mainnet GraphQL pool existence + generic CoinType anti-copycat check!
        // Deterministically rejects fabricated pools (`0x...beef`) or spoofed coinTypes in <150ms
        // even while GeckoTerminal is completely rate-limited (HTTP 429).
        const onChainVer = poolVerifyMap.get(addr);
        if (onChainVer) {
          if (!onChainVer.exists) {
            const fetchedAtMs = Date.now();
            return {
              poolAddress: addr,
              buyVolumeUsd: 0,
              sellVolumeUsd: 0,
              netInflowUsd: 0,
              totalTradesSampled: 0,
              fetchedAtMs,
              asOfIso: new Date(fetchedAtMs).toISOString(),
              stale: false,
              venueSource: 'sui_graphql_verify',
              status: 'UNINDEXED',
              copycatRejected: true,
            };
          }
          if (cand.coinType && onChainVer.genericCoinTypesNorm.length >= 2) {
            const normCandCoin = normalizeCanonicalCoinType(cand.coinType);
            if (!onChainVer.genericCoinTypesNorm.includes(normCandCoin)) {
              const fetchedAtMs = Date.now();
              return {
                poolAddress: addr,
                buyVolumeUsd: 0,
                sellVolumeUsd: 0,
                netInflowUsd: 0,
                totalTradesSampled: 0,
                fetchedAtMs,
                asOfIso: new Date(fetchedAtMs).toISOString(),
                stale: false,
                venueSource: 'sui_graphql_verify',
                status: 'UNINDEXED',
                copycatRejected: true,
              };
            }
          }
        }

        // Tier 1: Primary GeckoTerminal pool trades (breaker-gated, zero instant retry on 429)
        const t1 = await fetchGeckoWithBreaker(
          `https://api.geckoterminal.com/api/v2/networks/sui-network/pools/${encodeURIComponent(addr)}/trades`,
        );
        if (t1 instanceof Response) {
          lastHttpStatus = t1.status;
          if (t1.ok) {
            const txt = await readBoundedResponseText(t1, MAX_UPSTREAM_BYTES);
            const snap = parseGeckoTrades(txt, addr, 'gecko_primary');
            if (snap && snap.totalTradesSampled > 0) return { ...snap, upstreamStatus: t1.status };
            if (snap && snap.status === 'QUIET_ZERO_TRADES' && !cand.coinType && !cand.symbol) {
              return { ...snap, upstreamStatus: t1.status };
            }
          }
        } else {
          lastHttpStatus = t1.failedStatus;
          if (t1.failedStatus === 429) {
            sawRateLimit = true;
            lastRetryAfterSec = t1.retryAfterSec ?? CIRCUIT_429_DEFAULT_SEC;
          } else if (t1.failedStatus === 0 || t1.failedStatus >= 500 || t1.failedStatus === 403) {
            sawUpstreamError = true;
          }
        }

        const batchSwapHit = preDecodedSwapsMap.get(addr);
        if (batchSwapHit && batchSwapHit.totalTradesSampled > 0) {
          return {
            poolAddress: addr,
            matchedPoolAddress: addr,
            buyVolumeUsd: batchSwapHit.buyVolumeUsd,
            sellVolumeUsd: batchSwapHit.sellVolumeUsd,
            netInflowUsd: batchSwapHit.netInflowUsd,
            totalTradesSampled: batchSwapHit.totalTradesSampled,
            fetchedAtMs: Date.now(),
            asOfIso: batchSwapHit.asOfIso,
            stale: false,
            venueSource: 'sui_graphql_onchain',
            metricScope: 'POOL_EXACT',
            status: 'OK',
            ...(batchSwapHit.washSuspect ? { washSuspect: true, washReason: batchSwapHit.washReason } : {}),
          };
        }

        const isDeepBookPoolOrUnindexed =
          !onChainVer?.exists || Boolean(onChainVer.typeRepr?.toLowerCase().includes('2c8d603bc51326b8c13cef9dd07031a408a48dddb541963357661df5d3204809'));
        if (isDeepBookPoolOrUnindexed && cand.coinType && cand.symbol && !['USDC', 'USDT', 'USDSUI', 'AUSD'].includes(cand.symbol)) {
          const candCoinNorm = normalizeCanonicalCoinType(cand.coinType);
          const dbMeta = await loadDeepBookFallbackMeta();
          const matchingPairs = Array.from(dbMeta.activeMap.entries())
            .filter(([, m]) => m.baseCoinTypeNorm === candCoinNorm && (dbMeta.quoteUsdBySym.get(m.quoteSym) ?? 0) > 0)
            .sort((a, b) => b[1].quoteVolumeUsd - a[1].quoteVolumeUsd);
          const bestPair = matchingPairs[0];
          if (bestPair && !getOpenBreaker('deepbook').open && subrequestsUsed < INFLOW_MAX_SUBREQUESTS) {
            const [pairName, meta] = bestPair;
            const quoteUsd = dbMeta.quoteUsdBySym.get(meta.quoteSym) ?? 0;
            if (quoteUsd > 0) {
              try {
                const trRes = await deepBookSem(() =>
                  countedFetch(
                    `https://deepbook-indexer.mainnet.mystenlabs.com/trades/${encodeURIComponent(pairName)}?limit=200`,
                    { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS), redirect: 'manual' },
                  ),
                );
                if (trRes.ok) {
                  recordBreakerSuccess('deepbook');
                  const fills = (await trRes.json()) as Array<{ type?: string; quote_volume?: number }>;
                  if (Array.isArray(fills) && fills.length > 0) {
                    let buyUsd = 0;
                    let sellUsd = 0;
                    for (const f of fills) {
                      const qv = Math.max(0, Number(f.quote_volume ?? 0) || 0) * quoteUsd;
                      if (String(f.type ?? '').toLowerCase() === 'sell') sellUsd += qv;
                      else buyUsd += qv;
                    }
                    const fetchedAtMs = Date.now();
                    return {
                      poolAddress: addr,
                      matchedPoolAddress: `deepbook:${pairName}`,
                      buyVolumeUsd: Number(buyUsd.toFixed(2)),
                      sellVolumeUsd: Number(sellUsd.toFixed(2)),
                      netInflowUsd: Number((buyUsd - sellUsd).toFixed(2)),
                      totalTradesSampled: fills.length,
                      fetchedAtMs,
                      asOfIso: new Date(fetchedAtMs).toISOString(),
                      stale: false,
                      venueSource: 'deepbook_v3',
                      metricScope: 'TOKEN_CLOB_PROXY',
                      status: 'OK',
                      upstreamStatus: trRes.status,
                    };
                  }
                } else if (trRes.status === 429 || trRes.status >= 500) {
                  recordBreakerFailure('deepbook', trRes.status, trRes.status === 429 ? parseRetryAfterSec(trRes) : undefined);
                }
              } catch {
                recordBreakerFailure('deepbook', 0);
              }
            }
          }
        }

        // Tier 3: GeckoTerminal #1 indexed pool for coinType (ONLY when Gecko is NOT rate-limited and budget allows!)
        if (cand.coinType && !sawRateLimit && !getOpenBreaker('geckoterminal').open && subrequestsUsed < INFLOW_MAX_SUBREQUESTS - 2) {
          try {
            const topResolved = await resolveTopGeckoPoolForCoin(cand.coinType, addr);
            lastHttpStatus = topResolved.status;
            if (topResolved.status === 429) {
              sawRateLimit = true;
              lastRetryAfterSec = topResolved.retryAfterSec ?? CIRCUIT_429_DEFAULT_SEC;
            } else if (topResolved.status === 0 || topResolved.status >= 500 || topResolved.status === 403) {
              sawUpstreamError = true;
            }
            const altPoolAddr = topResolved.poolAddress;
            if (altPoolAddr && SUI_ADDR_RE.test(altPoolAddr) && !sawRateLimit && !getOpenBreaker('geckoterminal').open) {
              const altResp = await fetchGeckoWithBreaker(
                `https://api.geckoterminal.com/api/v2/networks/sui-network/pools/${encodeURIComponent(altPoolAddr)}/trades`,
              );
              if (altResp instanceof Response) {
                lastHttpStatus = altResp.status;
                if (altResp.ok) {
                  const altTxt = await readBoundedResponseText(altResp, MAX_UPSTREAM_BYTES);
                  const altSnap = parseGeckoTrades(altTxt, addr, 'gecko_fallback_pool');
                  if (altSnap) return { ...altSnap, matchedPoolAddress: altPoolAddr, upstreamStatus: altResp.status };
                }
              } else {
                lastHttpStatus = altResp.failedStatus;
                if (altResp.failedStatus === 429) {
                  sawRateLimit = true;
                  lastRetryAfterSec = altResp.retryAfterSec ?? CIRCUIT_429_DEFAULT_SEC;
                } else if (altResp.failedStatus === 0 || altResp.failedStatus >= 500 || altResp.failedStatus === 403) {
                  sawUpstreamError = true;
                }
              }
            }
          } catch {
            sawUpstreamError = true;
          }
        }

        // Tier 3c: If candidate pool is a dead wrapper / returned 0 swaps and coinType is known,
        // rescue via DexScreener `/token-pairs/v1/sui/{coinType}` filtered by `poolIntegrityGuard`!
        if (cand.coinType && subrequestsUsed < INFLOW_MAX_SUBREQUESTS - 2) {
          const betterPool = await resolveTopPoolViaDexScreener(cand.coinType, countedFetch).catch(() => null);
          if (betterPool && betterPool !== addr && SUI_ADDR_RE.test(betterPool)) {
            const qUsdMap = await loadQuoteUsdMap();
            const rescued = await fetchOnChainPoolSwaps(betterPool, {
              quoteUsdByNorm: qUsdMap,
              fetchFn: countedFetch,
              rawCoinTypesHint: [cand.coinType],
              limit: 15,
              timeoutMs: 6_000,
            }).catch(() => null);
            if (rescued && rescued.totalTradesSampled > 0) {
              return {
                poolAddress: addr, // Keep origKey intact so UI row matches!
                matchedPoolAddress: betterPool,
                buyVolumeUsd: rescued.buyVolumeUsd,
                sellVolumeUsd: rescued.sellVolumeUsd,
                netInflowUsd: rescued.netInflowUsd,
                totalTradesSampled: rescued.totalTradesSampled,
                fetchedAtMs: Date.now(),
                asOfIso: rescued.asOfIso,
                stale: false,
                venueSource: 'sui_graphql_onchain',
                status: 'OK',
                ...(rescued.washSuspect ? { washSuspect: true, washReason: rescued.washReason } : {}),
              };
            }
          }
        }

        // Tier 4: Honest stale last-good snapshot (never hide real history during a 429 window!)
        const staleHit = staleByPool.get(addr);
        if (staleHit && staleHit.totalTradesSampled > 0) {
          const asOfIso = staleHit.asOfIso ?? new Date(staleHit.fetchedAtMs).toISOString();
          markStale(asOfIso);
          if (sawRateLimit) hasAnyRateLimit = true;
          return {
            ...staleHit,
            stale: true,
            asOfIso,
            ...(lastRetryAfterSec ? { retryAfterSec: lastRetryAfterSec } : {}),
            ...(lastHttpStatus ? { upstreamStatus: lastHttpStatus } : {}),
          };
        }

        if (onChainVer?.exists && batchSwapHit && batchSwapHit.totalTradesSampled === 0) {
          const fetchedAtMs = Date.now();
          return {
            poolAddress: addr,
            matchedPoolAddress: addr,
            buyVolumeUsd: 0,
            sellVolumeUsd: 0,
            netInflowUsd: 0,
            totalTradesSampled: 0,
            fetchedAtMs,
            asOfIso: batchSwapHit.asOfIso,
            stale: false,
            venueSource: 'sui_graphql_onchain',
            metricScope: 'POOL_EXACT',
            status: batchSwapHit.parserSupported ? 'QUIET_ZERO_TRADES' : 'UNSUPPORTED_DEX_TAPE',
          };
        }

        // Tier 5: Honest status (ZERO fabricated zeros!)
        const finalStatus: InflowSnap['status'] = sawRateLimit
          ? 'RATE_LIMITED'
          : sawUpstreamError
            ? 'UPSTREAM_ERROR'
            : 'UNINDEXED';
        if (finalStatus === 'RATE_LIMITED') hasAnyRateLimit = true;
        const fetchedAtMs = Date.now();
        return {
          poolAddress: addr,
          buyVolumeUsd: 0,
          sellVolumeUsd: 0,
          netInflowUsd: 0,
          totalTradesSampled: 0,
          fetchedAtMs,
          asOfIso: new Date(fetchedAtMs).toISOString(),
          stale: false,
          status: finalStatus,
          ...(lastRetryAfterSec ? { retryAfterSec: lastRetryAfterSec } : {}),
          ...(lastHttpStatus ? { upstreamStatus: lastHttpStatus } : {}),
        };
      };

      const toFetch = uncached.slice(0, INFLOW_LIVE_WAVE_CAP);
      for (let i = 0; i < toFetch.length; i += 4) {
        const chunk = toFetch.slice(i, i + 4);
        await Promise.all(
          chunk.map(async (cand) => {
            const coalesceKey = inflowCacheKeyFor(cand);
            let pending = inflightPoolInflow.get(coalesceKey);
            if (!pending) {
              pending = fetchAndResolveCandidate(cand).finally(() => {
                inflightPoolInflow.delete(coalesceKey);
              });
              inflightPoolInflow.set(coalesceKey, pending);
            }
            const snap = await pending;
            if (snap.status === 'RATE_LIMITED') hasAnyRateLimit = true;
            results[cand.poolAddress] = snap;
            if (snap.stale || snap.status === 'RATE_LIMITED' || snap.status === 'UPSTREAM_ERROR' || snap.status === 'UNSUPPORTED_DEX_TAPE') return;
            packedInflowMem[coalesceKey] = snap;
            cachePackDirty = true;
            if (snap.status === 'OK') {
              packedInflowDirty = true;
            }
          }),
        );
      }

      if (cacheStore && cachePackDirty) {
        const prunedPack: Record<string, InflowSnap> = {};
        const sortedPack = Object.entries(packedInflowMem)
          .filter(([, v]) => v && v.status !== 'RATE_LIMITED' && v.status !== 'UPSTREAM_ERROR' && Date.now() - v.fetchedAtMs < INFLOW_STALE_MAX_AGE_MS)
          .sort((a, b) => b[1].fetchedAtMs - a[1].fetchedAtMs)
          .slice(0, INFLOW_MAX_PACKED_ENTRIES);
        for (const [k, v] of sortedPack) prunedPack[k] = v;
        packedInflowMem = prunedPack;
        const h = baseSecurityHeaders(false);
        h.set('Content-Type', 'application/json; charset=utf-8');
        h.set('Cache-Control', 'public, max-age=90, s-maxage=90');
        const packPut = cacheStore
          .put(inflowPackReq, new Response(JSON.stringify(prunedPack), { status: 200, headers: h }))
          .catch(() => {});
        if (ctx) ctx.waitUntil(packPut);
        else await packPut;
      }

      // Overflow candidates beyond wave cap: serve stale KV snapshot if present, else honest null for next client wave
      for (const skipped of uncached.slice(INFLOW_LIVE_WAVE_CAP)) {
        const staleHit = staleByPool.get(skipped.poolAddress);
        if (staleHit && staleHit.totalTradesSampled > 0) {
          const asOfIso = staleHit.asOfIso ?? new Date(staleHit.fetchedAtMs).toISOString();
          markStale(asOfIso);
          results[skipped.poolAddress] = { ...staleHit, stale: true, asOfIso };
        } else {
          results[skipped.poolAddress] = null;
        }
      }

      // Flush ALL updated real inflow snapshots into ONE packed KV key (<= 144 writes/day, 24h stale retention!)
      if (env.GLACIER_KV && packedInflowDirty && Date.now() - lastPackedInflowKvWriteAt >= INFLOW_KV_WRITE_MIN_MS) {
        const entries = Object.entries(packedInflowMem)
          .filter(([, v]) => v && v.status === 'OK' && Date.now() - v.fetchedAtMs < INFLOW_STALE_MAX_AGE_MS)
          .sort((a, b) => b[1].fetchedAtMs - a[1].fetchedAtMs)
          .slice(0, INFLOW_MAX_PACKED_ENTRIES);
        const packed: Record<string, InflowSnap> = {};
        for (const [k, v] of entries) packed[k] = v;
        packedInflowMem = packed;
        packedInflowDirty = false;
        lastPackedInflowKvWriteAt = Date.now();
        const inflowPut = env.GLACIER_KV
          .put(INFLOW_ALL_KV_KEY, JSON.stringify(packed), { expirationTtl: 86_400 })
          .catch(() => {});
        if (ctx) ctx.waitUntil(inflowPut);
        else void inflowPut;
      }

      const geckBreaker = getOpenBreaker('geckoterminal');
      return edgeJsonResponse(
        {
          ok: true,
          results,
          stale: hasAnyStale,
          rateLimited: hasAnyRateLimit,
          geckoBreakerOpen: geckBreaker.open,
          ...(hasAnyRateLimit && geckBreaker.open ? { retryAfterSec: geckBreaker.retryAfterSec } : {}),
          ...(hasAnyStale && Number.isFinite(oldestStaleAsOfMs) ? { oldestAsOfIso: new Date(oldestStaleAsOfMs).toISOString() } : {}),
          timestampIso: new Date().toISOString(),
        },
        200,
        originHeader,
        hasAnyStale || hasAnyRateLimit ? 'public, max-age=15' : 'public, max-age=45',
        {
          'X-Glacier-Subrequests': String(subrequestsUsed),
          ...(hasAnyStale ? { 'X-Glacier-Stale': '1' } : {}),
          ...(hasAnyStale && Number.isFinite(oldestStaleAsOfMs) ? { 'X-Glacier-As-Of': new Date(oldestStaleAsOfMs).toISOString() } : {}),
          ...(hasAnyRateLimit ? { 'X-Glacier-Rate-Limited': '1' } : {}),
          ...(geckBreaker.open ? { 'X-Glacier-Circuit-Open': '1' } : {}),
        },
      );
    }

    if (url.pathname === '/api/edge/market/pool-ohlcv') {
      const poolAddress = (url.searchParams.get('poolAddress') ?? '').trim().toLowerCase();
      const coinType = (url.searchParams.get('coinType') ?? '').trim();
      const tfRaw = (url.searchParams.get('tf') ?? '1h').trim().toLowerCase();
      const tfMap: Record<string, { path: string; aggregate: string }> = {
        '1m': { path: 'minute', aggregate: '1' },
        '5m': { path: 'minute', aggregate: '5' },
        '15m': { path: 'minute', aggregate: '15' },
        '1h': { path: 'hour', aggregate: '1' },
        '4h': { path: 'hour', aggregate: '4' },
        '1d': { path: 'day', aggregate: '1' },
      };
      const tf = tfMap[tfRaw] ?? tfMap['1h']!;
      let targetPool = SUI_ADDR_RE.test(poolAddress) ? poolAddress : '';
      if (!targetPool && COIN_TYPE_RE.test(coinType)) {
        const ctNorm = normalizeCanonicalCoinType(coinType);
        const cacheStore = getCacheStore();
        const tokKey = buildCanonicalCacheKey(url.origin, '/api/edge/market/gecko-tok-top-pool', [['ct', ctNorm]]);
        const tokReq = new Request(tokKey, { method: 'GET' });
        if (cacheStore) {
          const hitTok = await cacheStore.match(tokReq);
          if (hitTok && hitTok.ok) {
            const j = (await hitTok.json()) as { poolAddress?: string | null };
            if (j.poolAddress) targetPool = j.poolAddress.toLowerCase();
          }
        }
        if (!targetPool && !getOpenBreaker('geckoterminal').open) {
          let task = inflightTokPool.get(ctNorm);
          if (!task) {
            task = (async () => {
              const pRes = await fetch(
                `https://api.geckoterminal.com/api/v2/networks/sui-network/tokens/${encodeURIComponent(coinType)}/pools`,
                { headers: { Accept: 'application/json;version=20230203' }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS), redirect: 'manual' },
              );
              if (pRes.status === 429) {
                const retryAfterSec = parseRetryAfterSec(pRes);
                recordBreakerFailure('geckoterminal', 429, retryAfterSec);
                return { poolAddress: null, status: 429, retryAfterSec };
              }
              if (!pRes.ok) {
                if (pRes.status >= 500) recordBreakerFailure('geckoterminal', pRes.status);
                return { poolAddress: null, status: pRes.status };
              }
              recordBreakerSuccess('geckoterminal');
              const pTxt = await readBoundedResponseText(pRes, MAX_UPSTREAM_BYTES);
              const pJson = JSON.parse(pTxt) as {
                data?: Array<{ attributes?: { address?: string; volume_usd?: { h24?: string | number } } }>;
              };
              const top = (pJson.data ?? [])
                .filter((p) => p.attributes?.address)
                .sort((a, b) => (Number(b.attributes?.volume_usd?.h24 ?? 0) || 0) - (Number(a.attributes?.volume_usd?.h24 ?? 0) || 0))[0];
              const addr = top?.attributes?.address?.toLowerCase() ?? null;
              if (cacheStore && addr) {
                const h = baseSecurityHeaders(false);
                h.set('Content-Type', 'application/json; charset=utf-8');
                h.set('Cache-Control', 'public, max-age=600, s-maxage=600');
                await cacheStore.put(tokReq, new Response(JSON.stringify({ poolAddress: addr }), { status: 200, headers: h }));
              }
              return { poolAddress: addr, status: pRes.status };
            })().finally(() => {
              inflightTokPool.delete(ctNorm);
            });
            inflightTokPool.set(ctNorm, task);
          }
          try {
            const resolved = await task;
            if (resolved.poolAddress) targetPool = resolved.poolAddress;
          } catch {
            recordBreakerFailure('geckoterminal', 0);
          }
        }
        // Decoupled from Gecko's circuit breaker: always rescue via DexScreener `/token-pairs` (`poolIntegrityGuard`-filtered)!
        if (!targetPool) {
          const dsPool = await resolveTopPoolViaDexScreener(coinType).catch(() => null);
          if (dsPool && SUI_ADDR_RE.test(dsPool)) targetPool = dsPool;
        }
      }
      if (!targetPool || !SUI_ADDR_RE.test(targetPool)) {
        if (COIN_TYPE_RE.test(coinType)) {
          const bk = await fetchBackupOhlcv(coinType, tfRaw);
          if (bk) {
            return edgeJsonResponse(
              {
                data: { attributes: { ohlcv_list: bk.ohlcvList } },
                source: bk.source,
                asOfIso: bk.asOfIso,
                meta: { candleScope: bk.candleScope, volumeAvailable: bk.volumeAvailable, venueLabel: bk.venueLabel },
              },
              200,
              originHeader,
              'public, max-age=60, s-maxage=60',
            );
          }
        }
        return edgeJsonResponse({ error: 'pool_not_found' }, 404, originHeader);
      }
      const keyUrl = buildCanonicalCacheKey(url.origin, url.pathname, [
        ['pool', targetPool],
        ['tf', tfRaw],
      ]);
      try {
        const res = await cachedCoalescedUpstreamJson(
          keyUrl,
          `https://api.geckoterminal.com/api/v2/networks/sui-network/pools/${encodeURIComponent(targetPool)}/ohlcv/${tf.path}?aggregate=${tf.aggregate}&limit=72`,
          originHeader,
          60,
          { headers: { Accept: 'application/json;version=20230203' } },
          env,
          { deferStaleForLiveBackup: true, maxStaleSec: MAX_STALE_FALLBACK_SEC },
        );
        if (!res.ok) {
          // Tier 2 (POOL_EXACT): Synthesize candles from live executed Sui Mainnet GraphQL pool swaps FIRST!
          const verMap = await batchVerifyPoolsOnChain([targetPool]).catch(() => null);
          const verPool = verMap?.get(targetPool);
          const quoteUsdMap = new Map<string, number>();
          for (const tok of VERIFIED_SUI_TOKENS) {
            if (tok.isStable) quoteUsdMap.set(normalizeCanonicalCoinType(tok.coinType), 1);
          }
          try {
            const lr = await fetch(
              `https://coins.llama.fi/prices/current/${VERIFIED_SUI_TOKENS.filter((t) => t.isStable || t.symbol === 'SUI').map((t) => `sui:${t.coinType}`).join(',')}`,
              { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(4_500), redirect: 'manual' },
            );
            if (lr.ok) {
              const lj = (await lr.json()) as { coins?: Record<string, { price?: number }> };
              for (const [k, v] of Object.entries(lj.coins ?? {})) {
                const px = Number(v?.price ?? 0);
                if (px > 0) quoteUsdMap.set(normalizeCanonicalCoinType(k.replace(/^sui:/i, '')), px);
              }
            }
          } catch {
            // proceed with whatever marks exist
          }
          const swapsRes = await fetchOnChainPoolSwaps(targetPool, {
            quoteUsdByNorm: quoteUsdMap,
            poolTypeHint: verPool?.typeRepr ?? null,
            rawCoinTypesHint: verPool?.rawCoinTypes,
            limit: 25,
          });
          if (swapsRes && swapsRes.swaps.length >= 2) {
            const synth = synthesizeOhlcvFromSwaps(swapsRes.swaps, tfRaw);
            if (synth.length >= 1) {
              return edgeJsonResponse(
                {
                  data: { attributes: { ohlcv_list: synth } },
                  source: 'sui_graphql_synthesized',
                  asOfIso: swapsRes.asOfIso,
                  meta: { candleScope: 'POOL_EXACT', volumeAvailable: true, venueLabel: 'On-Chain Pool Swaps (Recent Sample)' },
                },
                200,
                originHeader,
                'public, max-age=30, s-maxage=30',
              );
            }
          }
          // Tier 3 (OFF-POOL REFERENCE): DefiLlama / Gate.io cached under SEPARATE ref-ohlcv key!
          let coinTypeForBackup = COIN_TYPE_RE.test(coinType) ? coinType : '';
          if (!coinTypeForBackup) {
            const nonStable = verPool?.rawCoinTypes.find(
              (c) => !VERIFIED_SUI_TOKEN_BY_NORM.get(normalizeCanonicalCoinType(c))?.isStable && normalizeCanonicalCoinType(c) !== '0x0000000000000000000000000000000000000000000000000000000000000002::sui::sui',
            );
            coinTypeForBackup = nonStable ?? verPool?.rawCoinTypes[0] ?? '';
          }
          if (coinTypeForBackup) {
            const bk = await fetchBackupOhlcv(coinTypeForBackup, tfRaw);
            if (bk) {
              const refKeyUrl = buildCanonicalCacheKey(url.origin, '/api/edge/market/ref-ohlcv', [
                ['ct', normalizeCanonicalCoinType(coinTypeForBackup)],
                ['tf', tfRaw],
              ]);
              const outBk = edgeJsonResponse(
                {
                  data: { attributes: { ohlcv_list: bk.ohlcvList } },
                  source: bk.source,
                  asOfIso: bk.asOfIso,
                  meta: { candleScope: bk.candleScope, volumeAvailable: bk.volumeAvailable, venueLabel: bk.venueLabel },
                },
                200,
                originHeader,
                'public, max-age=60, s-maxage=60',
              );
              const cs = getCacheStore();
              if (cs) await cs.put(new Request(refKeyUrl, { method: 'GET' }), outBk.clone()).catch(() => {});
              return outBk;
            }
          }
          // Tier 4: Bounded <=15m stale pool OHLCV only after live backups fail
          const boundedStaleOhlcv = await readFreshBoundedStaleResponse(keyUrl, env, MAX_STALE_FALLBACK_SEC, originHeader, {
            ...(res.status === 429 ? { 'X-Glacier-Rate-Limited': '1' } : {}),
          });
          if (boundedStaleOhlcv) return boundedStaleOhlcv;

          // Never `cs.put()` degraded RATE_LIMITED / UNINDEXED stubs into Edge Cache!
          if (res.status === 429) {
            const waitSec = parseRetryAfterSec(res);
            return edgeJsonResponse(
              { data: { attributes: { ohlcv_list: [] } }, rateLimited: true, status: 'RATE_LIMITED', retryAfterSec: waitSec, source: 'gecko_rate_limited' },
              200,
              originHeader,
              'no-store',
              { 'X-Glacier-Rate-Limited': '1', 'Retry-After': String(waitSec) },
            );
          }
          return edgeJsonResponse(
            { data: { attributes: { ohlcv_list: [] } }, unindexed: true, status: 'UNINDEXED', source: 'gecko_unindexed' },
            200,
            originHeader,
            'no-store',
            { 'X-Glacier-Unindexed': '1' },
          );
        }
        return res;
      } catch (err) {
        const mapped = edgeErrorCode(err);
        return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
      }
    }

    if (url.pathname === '/api/edge/market/pool-trades') {
      const poolAddress = (url.searchParams.get('poolAddress') ?? '').trim().toLowerCase();
      if (!SUI_ADDR_RE.test(poolAddress)) {
        return edgeJsonResponse({ error: 'invalid_pool_address' }, 400, originHeader);
      }
      const keyUrl = buildCanonicalCacheKey(url.origin, url.pathname, [['pool', poolAddress]]);
      try {
        const res = await cachedCoalescedUpstreamJson(
          keyUrl,
          `https://api.geckoterminal.com/api/v2/networks/sui-network/pools/${encodeURIComponent(poolAddress)}/trades`,
          originHeader,
          45,
          { headers: { Accept: 'application/json;version=20230203' } },
          env,
          { deferStaleForLiveBackup: true, maxStaleSec: MAX_STALE_FALLBACK_SEC },
        );
        if (!res.ok) {
          // Live on-chain backup on ANY non-OK (404, 429, 500, 502, 503 circuit-open):
          const quoteUsdMap = new Map<string, number>();
          for (const tok of VERIFIED_SUI_TOKENS) {
            if (tok.isStable) quoteUsdMap.set(normalizeCanonicalCoinType(tok.coinType), 1);
          }
          try {
            const lr = await fetch(
              `https://coins.llama.fi/prices/current/${VERIFIED_SUI_TOKENS.filter((t) => !t.isStable).map((t) => `sui:${t.coinType}`).join(',')}`,
              { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(4_500), redirect: 'manual' },
            );
            if (lr.ok) {
              const lj = (await lr.json()) as { coins?: Record<string, { price?: number }> };
              for (const [k, v] of Object.entries(lj.coins ?? {})) {
                const px = Number(v?.price ?? 0);
                if (px > 0) quoteUsdMap.set(normalizeCanonicalCoinType(k.replace(/^sui:/i, '')), px);
              }
            }
          } catch {
            // continue honestly with canonical stable marks
          }
          const verMap = await batchVerifyPoolsOnChain([poolAddress]);
          const verPool = verMap?.get(poolAddress);
          const swapsRes = await fetchOnChainPoolSwaps(poolAddress, {
            quoteUsdByNorm: quoteUsdMap,
            poolTypeHint: verPool?.typeRepr ?? null,
            rawCoinTypesHint: verPool?.rawCoinTypes,
            limit: 25,
          });
          if (swapsRes && swapsRes.swaps.length > 0) {
            const bkRes = edgeJsonResponse(
              normalizeSwapsToGeckoTrades(swapsRes),
              200,
              originHeader,
              'public, max-age=30, s-maxage=30',
            );
            const cs = getCacheStore();
            if (cs) await cs.put(new Request(keyUrl, { method: 'GET' }), bkRes.clone()).catch(() => {});
            return bkRes;
          }
          const boundedStaleTrades = await readFreshBoundedStaleResponse(keyUrl, env, MAX_STALE_FALLBACK_SEC, originHeader);
          if (boundedStaleTrades) return boundedStaleTrades;
          if (swapsRes && !swapsRes.parserSupported) {
            return edgeJsonResponse(
              { data: [], status: 'UNSUPPORTED_DEX_TAPE', source: 'sui_graphql_onchain' },
              200,
              originHeader,
              'no-store',
            );
          }
          // Never `cs.put()` degraded stubs into Edge Cache!
          if (res.status === 429) {
            const waitSec = parseRetryAfterSec(res);
            return edgeJsonResponse(
              { data: [], rateLimited: true, status: 'RATE_LIMITED', retryAfterSec: waitSec, source: 'gecko_rate_limited' },
              200,
              originHeader,
              'no-store',
              { 'X-Glacier-Rate-Limited': '1', 'Retry-After': String(waitSec) },
            );
          }
          return edgeJsonResponse(
            { data: [], unindexed: true, status: 'UNINDEXED', source: 'gecko_unindexed' },
            200,
            originHeader,
            'no-store',
            { 'X-Glacier-Unindexed': '1' },
          );
        }
        return res;
      } catch (err) {
        const mapped = edgeErrorCode(err);
        return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
      }
    }

    if (url.pathname === '/api/edge/market/gecko-screener') {
      const feedRaw = (url.searchParams.get('feed') ?? 'trending_pools').trim();
      const feed =
        feedRaw === 'new_pools' || feedRaw === 'top_volume' || feedRaw === 'trending_pools'
          ? feedRaw
          : null;
      if (!feed) {
        return edgeJsonResponse({ error: 'invalid_feed' }, 400, originHeader);
      }
      const upstreamUrl =
        feed === 'top_volume'
          ? 'https://api.geckoterminal.com/api/v2/networks/sui-network/pools?sort=h24_volume_usd_desc&include=base_token,quote_token,dex'
          : `https://api.geckoterminal.com/api/v2/networks/sui-network/${feed}?include=base_token,quote_token,dex`;
      const keyUrl = buildCanonicalCacheKey(url.origin, url.pathname, [['feed', feed]]);
      try {
        const res = await cachedCoalescedUpstreamJson(
          keyUrl,
          upstreamUrl,
          originHeader,
          60,
          { headers: { Accept: 'application/json;version=20230203' } },
          env,
          { deferStaleForLiveBackup: true, maxStaleSec: MAX_STALE_FALLBACK_SEC },
        );
        if (!res.ok) {
          const dsBackup = await buildScreenerBackupFromDexScreener(feed).catch(() => null);
          if (dsBackup && dsBackup.data.length > 0) {
            const bkRes = edgeJsonResponse(dsBackup, 200, originHeader, 'public, max-age=45, s-maxage=45');
            const cs = getCacheStore();
            if (cs) await cs.put(new Request(keyUrl, { method: 'GET' }), bkRes.clone()).catch(() => {});
            return bkRes;
          }
          if (feed !== 'new_pools') {
            const nativeDir = await fetchNativeAmmDirectory().catch(() => null);
            const nativeBk = nativeDir ? buildScreenerFromNativeDirectory(nativeDir, feed) : null;
            if (nativeBk && nativeBk.data.length > 0) {
              const bkRes = edgeJsonResponse(nativeBk, 200, originHeader, 'public, max-age=60, s-maxage=60');
              const cs = getCacheStore();
              if (cs) await cs.put(new Request(keyUrl, { method: 'GET' }), bkRes.clone()).catch(() => {});
              return bkRes;
            }
          }
          const boundedStaleScreener = await readFreshBoundedStaleResponse(keyUrl, env, MAX_STALE_FALLBACK_SEC, originHeader);
          if (boundedStaleScreener) return boundedStaleScreener;
          if (feed === 'new_pools') {
            return edgeJsonResponse(
              { data: [], included: [], meta: { status: 'UNAVAILABLE_NEW_POOLS_FEED' }, source: 'unavailable' },
              200,
              originHeader,
              'no-store',
            );
          }
          if (res.status === 429) {
            const waitSec = parseRetryAfterSec(res);
            return edgeJsonResponse(
              { data: [], included: [], rateLimited: true, status: 'RATE_LIMITED', retryAfterSec: waitSec, source: 'gecko_rate_limited' },
              200,
              originHeader,
              'no-store',
              { 'X-Glacier-Rate-Limited': '1', 'Retry-After': String(waitSec) },
            );
          }
        }
        return res;
      } catch (err) {
        const nativeDir = await fetchNativeAmmDirectory().catch(() => null);
        const nativeBk = nativeDir ? buildScreenerFromNativeDirectory(nativeDir, feed) : null;
        if (nativeBk && nativeBk.data.length > 0) {
          return edgeJsonResponse(nativeBk, 200, originHeader, 'public, max-age=45, s-maxage=45');
        }
        const dsBackup = await buildScreenerBackupFromDexScreener(feed).catch(() => null);
        if (dsBackup) {
          return edgeJsonResponse(dsBackup, 200, originHeader, 'public, max-age=45, s-maxage=45');
        }
        const mapped = edgeErrorCode(err);
        return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
      }
    }

    if (url.pathname === '/api/edge/market/amm-directory') {
      const keyUrl = buildCanonicalCacheKey(url.origin, url.pathname, []);
      const cs = getCacheStore();
      if (cs) {
        const hit = await cs.match(new Request(keyUrl, { method: 'GET' }));
        if (hit) return withCorsHeaders(hit, originHeader);
      }
      const dir = await fetchNativeAmmDirectory().catch(() => null);
      if (dir && dir.tokens.length > 0) {
        const body = JSON.stringify({ ok: true, ...dir });
        await recordPackedStaleSnapshot(keyUrl, body, dir.asOfIso, env, ctx);
        const res = edgeJsonResponse(
          { ok: true, ...dir },
          200,
          originHeader,
          'public, max-age=120, s-maxage=120',
          { 'X-Glacier-As-Of': dir.asOfIso },
        );
        if (cs) await cs.put(new Request(keyUrl, { method: 'GET' }), res.clone()).catch(() => {});
        return res;
      }
      const stale = await readStaleUpstream(keyUrl, env);
      if (stale) return buildStaleResponse(stale, originHeader);
      return edgeJsonResponse({ error: 'amm_directory_unavailable' }, 502, originHeader);
    }

    if (url.pathname === '/api/edge/sui-graphql' && request.method === 'POST') {
      const rawText = await request.text();
      if (rawText.length > 12_288) {
        return edgeJsonResponse({ error: 'payload_too_large' }, 413, originHeader);
      }
      let parsedBody: { query?: unknown; variables?: unknown } = {};
      try {
        parsedBody = JSON.parse(rawText) as { query?: unknown; variables?: unknown };
      } catch {
        return edgeJsonResponse({ error: 'invalid_json' }, 400, originHeader);
      }
      const gqlQuery = typeof parsedBody.query === 'string' ? parsedBody.query.trim() : '';
      if (!gqlQuery || gqlQuery.length > 10_000) {
        return edgeJsonResponse({ error: 'invalid_query' }, 400, originHeader);
      }
      const gqlCheck = validateReadOnlyGraphqlQuery(gqlQuery);
      if (!gqlCheck.ok) {
        return edgeJsonResponse({ error: gqlCheck.error ?? 'read_only_proxy' }, gqlCheck.status ?? 403, originHeader);
      }
      const net = url.searchParams.get('network') === 'testnet' ? 'testnet' : 'mainnet';
      const upstream = net === 'testnet' ? 'https://graphql.testnet.sui.io/graphql' : 'https://graphql.mainnet.sui.io/graphql';
      const digestBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${net}:${rawText}`));
      const qHash = Array.from(new Uint8Array(digestBuf)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 24);
      const keyUrl = buildCanonicalCacheKey(url.origin, url.pathname, [['h', qHash]]);
      try {
        return await cachedCoalescedUpstreamJson(
          keyUrl,
          upstream,
          originHeader,
          10,
          { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: rawText },
          env,
          { ctx },
        );
      } catch (err) {
        const mapped = edgeErrorCode(err);
        return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
      }
    }

    if (url.pathname === '/api/edge/market/gecko-inflow') {
      const poolAddress = (url.searchParams.get('poolAddress') ?? '').trim();
      if (poolAddress && !SUI_ADDR_RE.test(poolAddress)) {
        return edgeJsonResponse({ error: 'invalid_pool_address' }, 400, originHeader);
      }
      if (!poolAddress) {
        // Default: return cached top-volume pools list; on !res.ok fall back to Native 5-DEX Directory / DexScreener!
        const keyUrl = buildCanonicalCacheKey(url.origin, url.pathname, [['mode', 'top_pools']]);
        try {
          const res = await cachedCoalescedUpstreamJson(
            keyUrl,
            'https://api.geckoterminal.com/api/v2/networks/sui-network/pools?sort=h24_volume_usd_desc&include=base_token,quote_token,dex',
            originHeader,
            90,
            { headers: { Accept: 'application/json;version=20230203' } },
            env,
            { ctx, deferStaleForLiveBackup: true, maxStaleSec: MAX_STALE_FALLBACK_SEC },
          );
          if (!res.ok) {
            const dsBk = await buildScreenerBackupFromDexScreener('top_volume').catch(() => null);
            if (dsBk && dsBk.data.length > 0) {
              return edgeJsonResponse(dsBk, 200, originHeader, 'public, max-age=45, s-maxage=45');
            }
            const nativeDir = await fetchNativeAmmDirectory().catch(() => null);
            const nativeBk = nativeDir ? buildScreenerFromNativeDirectory(nativeDir, 'top_volume') : null;
            if (nativeBk && nativeBk.data.length > 0) {
              const bkBody = JSON.stringify(nativeBk);
              await recordPackedStaleSnapshot(keyUrl, bkBody, nativeBk.asOfIso, env, ctx);
              return edgeJsonResponse(nativeBk, 200, originHeader, 'public, max-age=60, s-maxage=60');
            }
            const boundedStaleTop = await readFreshBoundedStaleResponse(keyUrl, env, MAX_STALE_FALLBACK_SEC, originHeader);
            if (boundedStaleTop) return boundedStaleTop;
            if (res.status === 429) {
              return edgeJsonResponse({ data: [], rateLimited: true, source: 'gecko_rate_limited' }, 200, originHeader, 'no-store', { 'X-Glacier-Rate-Limited': '1' });
            }
          }
          return res;
        } catch (err) {
          const nativeDir = await fetchNativeAmmDirectory().catch(() => null);
          const nativeBk = nativeDir ? buildScreenerFromNativeDirectory(nativeDir, 'top_volume') : null;
          if (nativeBk && nativeBk.data.length > 0) {
            return edgeJsonResponse(nativeBk, 200, originHeader, 'public, max-age=45, s-maxage=45');
          }
          const mapped = edgeErrorCode(err);
          return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
        }
      }
      const keyUrl = buildCanonicalCacheKey(url.origin, url.pathname, [
        ['poolAddress', poolAddress.toLowerCase()],
      ]);
      try {
        const res = await cachedCoalescedUpstreamJson(
          keyUrl,
          `https://api.geckoterminal.com/api/v2/networks/sui-network/pools/${encodeURIComponent(poolAddress)}/trades`,
          originHeader,
          90,
          { headers: { Accept: 'application/json;version=20230203' } },
          env,
          { ctx, deferStaleForLiveBackup: true, maxStaleSec: MAX_STALE_FALLBACK_SEC },
        );
        if (!res.ok) {
          const quoteUsdMap = new Map<string, number>();
          for (const tok of VERIFIED_SUI_TOKENS) {
            if (tok.isStable) quoteUsdMap.set(normalizeCanonicalCoinType(tok.coinType), 1);
          }
          try {
            const lr = await fetch(
              `https://coins.llama.fi/prices/current/${VERIFIED_SUI_TOKENS.filter((t) => !t.isStable).map((t) => `sui:${t.coinType}`).join(',')}`,
              { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(4_500), redirect: 'manual' },
            );
            if (lr.ok) {
              const lj = (await lr.json()) as { coins?: Record<string, { price?: number }> };
              for (const [k, v] of Object.entries(lj.coins ?? {})) {
                const px = Number(v?.price ?? 0);
                if (px > 0) quoteUsdMap.set(normalizeCanonicalCoinType(k.replace(/^sui:/i, '')), px);
              }
            }
          } catch {
            // Continue honestly with canonical stable marks
          }
          const verMap = await batchVerifyPoolsOnChain([poolAddress.toLowerCase()]).catch(() => null);
          const verPool = verMap?.get(poolAddress.toLowerCase());
          const sw = await fetchOnChainPoolSwaps(poolAddress, {
            quoteUsdByNorm: quoteUsdMap,
            poolTypeHint: verPool?.typeRepr ?? null,
            rawCoinTypesHint: verPool?.rawCoinTypes,
            limit: 20,
          }).catch(() => null);
          if (sw && sw.swaps.length > 0) {
            return edgeJsonResponse(normalizeSwapsToGeckoTrades(sw), 200, originHeader, 'public, max-age=30, s-maxage=30');
          }
          const boundedStaleInflow = await readFreshBoundedStaleResponse(keyUrl, env, MAX_STALE_FALLBACK_SEC, originHeader);
          if (boundedStaleInflow) return boundedStaleInflow;
          if (sw && !sw.parserSupported) {
            return edgeJsonResponse(
              { data: [], status: 'UNSUPPORTED_DEX_TAPE', source: 'sui_graphql_onchain' },
              200,
              originHeader,
              'no-store',
            );
          }
          if (res.status === 429) {
            const waitSec = parseRetryAfterSec(res);
            return edgeJsonResponse(
              { data: [], rateLimited: true, status: 'RATE_LIMITED', retryAfterSec: waitSec, source: 'gecko_rate_limited' },
              200,
              originHeader,
              'no-store',
              { 'X-Glacier-Rate-Limited': '1', 'Retry-After': String(waitSec) },
            );
          }
        }
        return res;
      } catch (err) {
        const mapped = edgeErrorCode(err);
        return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
      }
    }

    // Pillar 4: Machine-readable LLM & MCP discovery manifests (zero custody, read-only)
    if (url.pathname === '/llms.txt') {
      const h = baseSecurityHeaders(false);
      h.set('Content-Type', 'text/plain; charset=utf-8');
      h.set('Cache-Control', 'public, max-age=300');
      return new Response(buildLlmsTxt(url.origin), { status: 200, headers: h });
    }
    if (url.pathname === '/.well-known/mcp.json') {
      return edgeJsonResponse(buildMcpManifest(url.origin), 200, originHeader, 'public, max-age=300');
    }

    // Pillar 1, 2, 3, 4 & Viral Roast Card — Cloudflare Workers AI ($0 binding)
    // Abuse protection (F-09): supports optional Cloudflare Turnstile (`TURNSTILE_SECRET_KEY`)
    // and signed/shared session token (`AI_SESSION_TOKEN`) alongside WAF rate-limiting rules
    // (documented in `wrangler.jsonc`). Falls back to isolate-local 12 req/min bucket only when unset.
    if (url.pathname.startsWith('/api/edge/ai/') || url.pathname === '/api/edge/v1/agent-check') {
      const clientIp = request.headers.get('CF-Connecting-IP') ?? 'local';
      const rl = await checkGlobalRateLimit(env, clientIp, 'ai');
      if (!rl.allowed) {
        return edgeJsonResponse({ error: 'rate_limited', retryAfterSec: rl.retryAfterSec }, 429, originHeader, 'no-store', { 'Retry-After': String(rl.retryAfterSec) });
      }

      if (env.AI_SESSION_TOKEN) {
        const providedSession = request.headers.get('X-Glacier-Session') ?? '';
        if (!providedSession || !timingSafeEqualStr(providedSession, env.AI_SESSION_TOKEN)) {
          return edgeJsonResponse({ error: 'session_required' }, 401, originHeader);
        }
      }
      if (env.TURNSTILE_SECRET_KEY) {
        const token = request.headers.get('CF-Turnstile-Response') ?? request.headers.get('X-Turnstile-Token') ?? '';
        if (!token) {
          return edgeJsonResponse({ error: 'turnstile_required' }, 403, originHeader);
        }
        try {
          const form = new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: token, remoteip: clientIp });
          const tsRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
            method: 'POST',
            body: form,
            redirect: 'manual',
            signal: AbortSignal.timeout(4_000),
          });
          if (!tsRes.ok) return edgeJsonResponse({ error: 'turnstile_unavailable' }, 503, originHeader);
          const tsJson = (await tsRes.json()) as { success?: boolean };
          if (!tsJson.success) return edgeJsonResponse({ error: 'turnstile_failed' }, 403, originHeader);
        } catch {
          return edgeJsonResponse({ error: 'turnstile_unavailable' }, 503, originHeader);
        }
      }

      if (url.pathname === '/api/edge/ai/interrogate' && request.method === 'POST') {
        const parsed = await readJsonBounded<{
          target?: string;
          coinType?: string;
          packageId?: string;
          network?: 'mainnet' | 'testnet';
          holderAttribution?: HolderAttributionEvidenceInput | null;
        }>(request, 24_576);
        if (!parsed.ok) return edgeJsonResponse({ error: parsed.code }, parsed.status, originHeader);
        const body = parsed.data;
        const target = String(body.target ?? body.coinType ?? body.packageId ?? '').trim();
        const network = body.network === 'testnet' ? 'testnet' : 'mainnet';
        if (!target || target.length > 220) return edgeJsonResponse({ error: 'invalid_target' }, 400, originHeader);

        const rawHa = body.holderAttribution && typeof body.holderAttribution === 'object' ? body.holderAttribution : null;
        const holderAttribution: HolderAttributionEvidenceInput | null = rawHa
          ? {
              supplyBasis: rawHa.supplyBasis === 'sample_only' ? 'sample_only' : 'total_supply',
              coverageOfTotalSupplyPct:
                typeof rawHa.coverageOfTotalSupplyPct === 'number' && Number.isFinite(rawHa.coverageOfTotalSupplyPct)
                  ? Math.max(0, Math.min(100, rawHa.coverageOfTotalSupplyPct))
                  : null,
              attributionStatus: typeof rawHa.attributionStatus === 'string' ? rawHa.attributionStatus.slice(0, 40) : undefined,
              attributionConfidence: typeof rawHa.attributionConfidence === 'string' ? rawHa.attributionConfidence.slice(0, 24) : undefined,
              categories: Array.isArray(rawHa.categories)
                ? rawHa.categories.slice(0, 12).map((c) => ({
                    category: String(c?.category ?? '').slice(0, 48),
                    sharePctOfTotalSupply:
                      typeof c?.sharePctOfTotalSupply === 'number' && Number.isFinite(c.sharePctOfTotalSupply)
                        ? Math.max(0, Math.min(100, c.sharePctOfTotalSupply))
                        : null,
                    sharePctOfObservedSample:
                      typeof c?.sharePctOfObservedSample === 'number' && Number.isFinite(c.sharePctOfObservedSample)
                        ? Math.max(0, Math.min(100, c.sharePctOfObservedSample))
                        : 0,
                    addressCount: Math.max(0, Math.round(Number(c?.addressCount ?? 0) || 0)),
                  }))
                : undefined,
              topWarnings: Array.isArray(rawHa.topWarnings)
                ? rawHa.topWarnings.slice(0, 6).map((w) => ({
                    code: String(w?.code ?? '').slice(0, 48),
                    severity: w?.severity === 'high' || w?.severity === 'medium' ? w.severity : 'info',
                    whatWasDetected: String(w?.whatWasDetected ?? '').slice(0, 200),
                    classification: String(w?.classification ?? '').slice(0, 80),
                    supportingEvidence: String(w?.supportingEvidence ?? '').slice(0, 160),
                    whatRemainsUnknown: String(w?.whatRemainsUnknown ?? '').slice(0, 160),
                  }))
                : undefined,
            }
          : null;

        // Do not serve cached no-attribution responses when caller supplies live attribution context.
        const cacheKeyUrl = buildCanonicalCacheKey(url.origin, '/api/edge/ai/interrogate', [
          ['net', network],
          ['t', target.toLowerCase()],
        ]);
        const cacheStore = getCacheStore();
        if (cacheStore && !holderAttribution) {
          const hit = await cacheStore.match(new Request(cacheKeyUrl, { method: 'GET' }));
          if (hit) return withCorsHeaders(hit, originHeader);
        }

        try {
          const report = await runContractInterrogation(env, target, network, holderAttribution);
          await bumpAggregateMetric(env, 'coinsScanned');
          if (report.verdict === 'EXPLOIT_OR_RUG_VECTOR') await bumpAggregateMetric(env, 'threatsFlagged');
          const res = edgeJsonResponse(
            report,
            200,
            originHeader,
            holderAttribution ? 'no-store' : 'public, max-age=60, s-maxage=60',
          );
          if (cacheStore && !holderAttribution) await cacheStore.put(new Request(cacheKeyUrl, { method: 'GET' }), res.clone());
          return res;
        } catch (err) {
          const mapped = edgeErrorCode(err);
          return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
        }
      }

      if (url.pathname === '/api/edge/ai/intent-ptb' && request.method === 'POST') {
        const parsed = await readJsonBounded<{ prompt?: string; connectedAddress?: string | null; network?: 'mainnet' | 'testnet' }>(request, 8_192);
        if (!parsed.ok) return edgeJsonResponse({ error: parsed.code }, parsed.status, originHeader);
        const body = parsed.data;
        const prompt = String(body.prompt ?? '').trim();
        if (!prompt || prompt.length > 500) return edgeJsonResponse({ error: 'invalid_prompt' }, 400, originHeader);
        try {
          const result = await runIntentToPtbPlanner(env, prompt, {
            connectedAddress: body.connectedAddress ?? null,
            network: body.network === 'testnet' ? 'testnet' : 'mainnet',
          });
          if (result.status === 'SENTINEL_VETO') await bumpAggregateMetric(env, 'threatsFlagged');
          return edgeJsonResponse(result, 200, originHeader, 'no-store');
        } catch (err) {
          const mapped = edgeErrorCode(err);
          return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
        }
      }

      if (url.pathname === '/api/edge/ai/squad-stream' && request.method === 'POST') {
        const parsed = await readJsonBounded<{ targetId?: string; query?: string; network?: 'mainnet' | 'testnet'; preset?: string }>(request, 8_192);
        if (!parsed.ok) return edgeJsonResponse({ error: parsed.code }, parsed.status, originHeader);
        const body = parsed.data;
        const target = String(body.targetId ?? body.query ?? 'LOFI').trim().slice(0, 200);
        const network = body.network === 'testnet' ? 'testnet' : 'mainnet';
        const preset = body.preset === 'red_team' ? 'red_team' : 'check_before_ape';
        const stream = createSquadDebateSseStream(env, target, network, preset);
        const h = baseSecurityHeaders(false);
        h.set('Content-Type', 'text/event-stream; charset=utf-8');
        h.set('Cache-Control', 'no-cache, no-transform');
        return withCorsHeaders(new Response(stream, { status: 200, headers: h }), originHeader);
      }

      if (url.pathname === '/api/edge/ai/roast-card' && request.method === 'POST') {
        const parsed = await readJsonBounded<{
          mode?: 'roast' | 'flex';
          kind?: 'wallet' | 'coin';
          network?: 'mainnet' | 'testnet';
          label?: string;
          reclaimableSui?: number;
          spamDodged?: number;
          objectsCount?: number;
          liquidityUsd?: number;
          verdict?: string;
        }>(request, 8_192);
        if (!parsed.ok) return edgeJsonResponse({ error: parsed.code }, parsed.status, originHeader);
        const body = parsed.data;
        try {
          const out = await runRoastOrFlexCard(env, {
            mode: body.mode === 'flex' ? 'flex' : 'roast',
            kind: body.kind === 'coin' ? 'coin' : 'wallet',
            network: body.network === 'testnet' ? 'testnet' : 'mainnet',
            label: String(body.label ?? 'Sui Target'),
            reclaimableSui: Number(body.reclaimableSui ?? 0) || 0,
            spamDodged: Number(body.spamDodged ?? 0) || 0,
            objectsCount: Number(body.objectsCount ?? 0) || 0,
            liquidityUsd: Number(body.liquidityUsd ?? 0) || 0,
            verdict: typeof body.verdict === 'string' ? body.verdict : undefined,
          });
          return edgeJsonResponse(out, 200, originHeader, 'no-store');
        } catch (err) {
          const mapped = edgeErrorCode(err);
          return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
        }
      }

      if (url.pathname === '/api/edge/v1/agent-check' && request.method === 'POST') {
        const parsed = await readJsonBounded<{ target?: string; network?: 'mainnet' | 'testnet' }>(request, 8_192);
        if (!parsed.ok) return edgeJsonResponse({ error: parsed.code }, parsed.status, originHeader);
        const body = parsed.data;
        const target = String(body.target ?? '').trim();
        if (!target || target.length > 320) return edgeJsonResponse({ error: 'invalid_target' }, 400, originHeader);
        try {
          if (/^https?:\/\//i.test(target)) {
            const urlRep = await auditWebsiteUrlServer(target, { liveIntel: true });
            if (urlRep.verdict === 'PHISHING_RISK') await bumpAggregateMetric(env, 'threatsFlagged');
            return edgeJsonResponse(
              {
                ok: true,
                kind: 'url',
                verdict: urlRep.verdict,
                safeToProceed: urlRep.verdict === 'OFFICIAL' || urlRep.verdict === 'LOOKS_CLEAN',
                summary: urlRep.recommendation,
                mystenBlocklist: urlRep.intelSources.mystenBlocklist,
              },
              200,
              originHeader,
              'public, max-age=60',
            );
          }
          const report = await runContractInterrogation(env, target, body.network === 'testnet' ? 'testnet' : 'mainnet');
          if (report.verdict === 'EXPLOIT_OR_RUG_VECTOR') await bumpAggregateMetric(env, 'threatsFlagged');
          return edgeJsonResponse(
            {
              ok: true,
              kind: 'contract',
              verdict: report.verdict,
              safeToProceed: report.verdict === 'CLEAN_IMMUTABLE',
              provenance: report.provenance,
              summary: report.plainSummary,
              evidence: report.evidenceSummary,
              disclaimer: report.disclaimer,
            },
            200,
            originHeader,
            'public, max-age=60',
          );
        } catch (err) {
          const mapped = edgeErrorCode(err);
          return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
        }
      }
    }

    if (url.pathname === '/api/edge/v1/blocklist-check' && request.method === 'POST') {
      const parsed = await readJsonBounded<{
        domains?: string[];
        objects?: string[];
        packages?: string[];
        coins?: string[];
      }>(request, 65_536);
      if (!parsed.ok) return edgeJsonResponse({ error: parsed.code }, parsed.status, originHeader);
      const body = parsed.data;
      const res = await checkMystenBlocklists({
        domains: Array.isArray(body.domains) ? body.domains : undefined,
        objects: Array.isArray(body.objects) ? body.objects : undefined,
        packages: Array.isArray(body.packages) ? body.packages : undefined,
        coins: Array.isArray(body.coins) ? body.coins : undefined,
      });
      if (res.anyBlocked) await bumpAggregateMetric(env, 'threatsFlagged');
      return edgeJsonResponse({ ok: true, ...res }, 200, originHeader, 'public, max-age=60');
    }

    if (url.pathname === '/api/edge/v1/coin-xray') {
      const coinType = (url.searchParams.get('type') ?? url.searchParams.get('coinType') ?? '').trim();
      if (!COIN_TYPE_RE.test(coinType)) {
        return edgeJsonResponse({ error: 'invalid_coin_type' }, 400, originHeader);
      }
      await bumpAggregateMetric(env, 'coinsScanned');
      const normType = normalizeCanonicalCoinType(coinType);
      const keyUrl = buildCanonicalCacheKey(url.origin, '/api/edge/v1/coin-xray', [
        ['type', normType],
      ]);
      const cacheStore = getCacheStore();
      const reqKey = new Request(keyUrl, { method: 'GET' });
      if (cacheStore) {
        const cached = await cacheStore.match(reqKey);
        if (cached) return withCorsHeaders(cached, originHeader);
      }
      try {
        // Keyless authoritative Sui Mainnet GraphQL Coin X-Ray (zero API keys required!)
        const gqlBreaker = getOpenBreaker('suigraphql');
        if (!gqlBreaker.open) {
          const gqlQuery = `query CoinXray($ct: String!, $t: String!, $d: String!, $d2: String!) {
            coinMetadata(coinType: $ct) { name symbol decimals supply description iconUrl }
            treasury: objects(first: 5, filter: { type: $t }) { nodes { address owner { __typename ... on AddressOwner { address { address } } ... on ObjectOwner { address { address } } } } }
            deny: objects(first: 5, filter: { type: $d }) { nodes { address owner { __typename ... on AddressOwner { address { address } } } } }
            denyV2: objects(first: 5, filter: { type: $d2 }) { nodes { address owner { __typename ... on AddressOwner { address { address } } } } }
          }`;
          const gqlRes = await fetch('https://graphql.mainnet.sui.io/graphql', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
              query: gqlQuery,
              variables: {
                ct: coinType,
                t: `0x2::coin::TreasuryCap<${coinType}>`,
                d: `0x2::coin::DenyCap<${coinType}>`,
                d2: `0x2::coin::DenyCapV2<${coinType}>`,
              },
            }),
            signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
            redirect: 'manual',
          });
          const gqlText = await readBoundedResponseText(gqlRes, MAX_UPSTREAM_BYTES);
          if (gqlRes.ok) {
            recordBreakerSuccess('suigraphql');
            const parsed = JSON.parse(gqlText) as {
              data?: {
                coinMetadata?: { name?: string; symbol?: string; decimals?: number; supply?: string; description?: string; iconUrl?: string } | null;
                treasury?: { nodes?: Array<{ address?: string; owner?: { __typename?: string; address?: { address?: string } } }> };
                deny?: { nodes?: Array<{ address?: string; owner?: { __typename?: string; address?: { address?: string } } }> };
                denyV2?: { nodes?: Array<{ address?: string; owner?: { __typename?: string; address?: { address?: string } } }> };
              };
            };
            const caps = [
              ...(parsed.data?.treasury?.nodes ?? []).map((n) => ({
                capType: 'TreasuryCap',
                objectId: n.address ?? '',
                ownerKind: n.owner?.__typename ?? 'Unknown',
                ownerAddress: n.owner?.address?.address ?? null,
              })),
              ...(parsed.data?.deny?.nodes ?? []).map((n) => ({
                capType: 'DenyCap',
                objectId: n.address ?? '',
                ownerKind: n.owner?.__typename ?? 'Unknown',
                ownerAddress: n.owner?.address?.address ?? null,
              })),
              ...(parsed.data?.denyV2?.nodes ?? []).map((n) => ({
                capType: 'DenyCapV2',
                objectId: n.address ?? '',
                ownerKind: n.owner?.__typename ?? 'Unknown',
                ownerAddress: n.owner?.address?.address ?? null,
              })),
            ];
            const hasActiveDenyCap = caps.some(
              (c) => (c.capType === 'DenyCap' || c.capType === 'DenyCapV2') && c.ownerKind !== 'Immutable',
            );
            const hasMutableTreasuryCap = caps.some(
              (c) => c.capType === 'TreasuryCap' && c.ownerKind !== 'Immutable',
            );
            if (hasActiveDenyCap) await bumpAggregateMetric(env, 'threatsFlagged');
            const asOfIso = new Date().toISOString();
            const payload = {
              ok: true,
              provenance: 'sui_mainnet_graphql_live',
              coinType,
              metadata: parsed.data?.coinMetadata ?? null,
              capOwnership: caps,
              hasActiveDenyCap,
              hasMutableTreasuryCap,
              isRegulated: caps.some((c) => c.capType === 'DenyCap' || c.capType === 'DenyCapV2'),
              suiscanUrl: `https://suiscan.xyz/mainnet/coin/${encodeURIComponent(coinType)}`,
              timestampIso: asOfIso,
            };
            const bodyStr = JSON.stringify(payload);
            lastGoodUpstream.set(keyUrl, { body: bodyStr, contentType: 'application/json; charset=utf-8', asOfIso });
            await recordPackedStaleSnapshot(keyUrl, bodyStr, asOfIso, env);
            const out = edgeJsonResponse(payload, 200, originHeader, 'public, max-age=180, s-maxage=180', {
              'X-Glacier-As-Of': asOfIso,
            });
            if (cacheStore) await cacheStore.put(reqKey, out.clone());
            return out;
          }
          if (gqlRes.status === 429 || gqlRes.status >= 500) {
            recordBreakerFailure('suigraphql', gqlRes.status, gqlRes.status === 429 ? parseRetryAfterSec(gqlRes) : undefined);
          }
        }
        const staleXray = await readStaleUpstream(keyUrl, env);
        if (staleXray) {
          return buildStaleResponse(staleXray, originHeader, {
            ...(gqlBreaker.open ? { 'X-Glacier-Circuit-Open': '1', 'Retry-After': String(gqlBreaker.retryAfterSec) } : {}),
          });
        }
        return await cachedCoalescedUpstreamJson(
          buildCanonicalCacheKey(url.origin, '/api/edge/v1/coin-xray:tide', [['type', normType]]),
          `https://api.tide.ad/v1/coins/${encodeURIComponent(coinType)}/security`,
          originHeader,
          300,
          { headers: tideHeaders(env) },
          env,
        );
      } catch (err) {
        recordBreakerFailure('suigraphql', 0);
        const staleXray = await readStaleUpstream(keyUrl, env);
        if (staleXray) return buildStaleResponse(staleXray, originHeader);
        const mapped = edgeErrorCode(err);
        return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
      }
    }

    if (url.pathname === '/api/edge/health') {
      let buildVersion = env.BUILD_VERSION?.trim() || '';
      if (!buildVersion) {
        if (cachedManifestCommit) {
          buildVersion = cachedManifestCommit;
        } else {
          try {
            const mfRes = await env.ASSETS.fetch(new Request(new URL('/build-manifest.json', url.origin)));
            if (mfRes.ok && (mfRes.headers.get('content-type') ?? '').includes('application/json')) {
              const mfJson = (await mfRes.json()) as { commitSha?: string };
              if (typeof mfJson.commitSha === 'string' && mfJson.commitSha.trim() && mfJson.commitSha !== 'unknown') {
                cachedManifestCommit = mfJson.commitSha.trim().slice(0, 16);
                buildVersion = cachedManifestCommit;
              }
            }
          } catch {
            // fall through to local-dev if manifest unavailable
          }
        }
      }
      return edgeJsonResponse(
        {
          ok: true,
          service: 'glacier-edge',
          runtime: 'cloudflare-workers',
          buildVersion: buildVersion || 'local-dev',
          geckoBreakerOpen: getOpenBreaker('geckoterminal').open,
          timestampIso: new Date().toISOString(),
        },
        200,
        originHeader,
      );
    }

    if (url.pathname === '/api/edge/intel/status') {
      // Do not expose API key presence flags publicly (prevents targeted credit-exhaustion recon).
      return edgeJsonResponse(
        {
          ok: true,
          intelAvailable: Boolean(env.INODRA_API_KEY?.trim() || env.TIDE_API_KEY?.trim()),
          keylessSources: [
            'official_sui_graphql',
            'official_sui_grpc',
            'deepbook_v3',
            'aftermath_perps',
            'navi_open_api',
          ],
          timestampIso: new Date().toISOString(),
        },
        200,
        originHeader,
      );
    }

    if (url.pathname === '/api/edge/intel/coin') {
      const coinType = (url.searchParams.get('type') ?? url.searchParams.get('coinType') ?? '').trim();
      if (!COIN_TYPE_RE.test(coinType)) {
        return edgeJsonResponse({ error: 'invalid_coin_type' }, 400, originHeader);
      }
      const keyUrl = buildCanonicalCacheKey(url.origin, url.pathname, [
        ['type', normalizeCanonicalCoinType(coinType)],
      ]);
      try {
        return await cachedUpstreamJson(
          keyUrl,
          `https://api.tide.ad/v1/coins/${encodeURIComponent(coinType)}`,
          originHeader,
          300,
          { headers: tideHeaders(env) },
        );
      } catch (err) {
        const mapped = edgeErrorCode(err);
        return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
      }
    }

    if (url.pathname === '/api/edge/intel/coin-security') {
      const coinType = (url.searchParams.get('type') ?? url.searchParams.get('coinType') ?? '').trim();
      if (!COIN_TYPE_RE.test(coinType)) {
        return edgeJsonResponse({ error: 'invalid_coin_type' }, 400, originHeader);
      }
      const keyUrl = buildCanonicalCacheKey(url.origin, url.pathname, [
        ['type', normalizeCanonicalCoinType(coinType)],
      ]);
      try {
        return await cachedUpstreamJson(
          keyUrl,
          `https://api.tide.ad/v1/coins/${encodeURIComponent(coinType)}/security`,
          originHeader,
          300,
          { headers: tideHeaders(env) },
        );
      } catch (err) {
        const mapped = edgeErrorCode(err);
        return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
      }
    }

    if (url.pathname === '/api/edge/intel/wallet/balances-at') {
      const address = (url.searchParams.get('address') ?? '').trim();
      const at = (url.searchParams.get('at') ?? '').trim();
      const inodraKey = env.INODRA_API_KEY?.trim();
      if (!SUI_ADDR_RE.test(address)) {
        return edgeJsonResponse({ error: 'invalid_address' }, 400, originHeader);
      }
      const SUI_GENESIS_MS = Date.parse('2023-05-03T00:00:00Z');
      const reqMs = ISO_8601_RE.test(at) ? Date.parse(at) : Number.NaN;
      if (!Number.isFinite(reqMs) || reqMs < SUI_GENESIS_MS || reqMs > Date.now() + 60_000) {
        return edgeJsonResponse({ error: 'invalid_at_timestamp' satisfies EdgeErrorCode }, 400, originHeader);
      }
      if (!inodraKey) {
        return edgeJsonResponse({ error: 'intel_source_unavailable' satisfies EdgeErrorCode }, 503, originHeader);
      }
      const normAddr = `0x${address.replace(/^0x/i, '').toLowerCase().padStart(64, '0')}`;
      const normAt = new Date(reqMs).toISOString();
      const isHistorical = Date.now() - reqMs > 3_600_000;
      const ttlSec = isHistorical ? 3_600 : 300;
      const cacheKeyUrl = buildCanonicalCacheKey(url.origin, url.pathname, [
        ['address', normAddr],
        ['at', normAt],
      ]);
      const cacheStore = getCacheStore();
      const reqKey = new Request(cacheKeyUrl, { method: 'GET' });
      if (cacheStore) {
        const cached = await cacheStore.match(reqKey);
        if (cached) return withCorsHeaders(cached, originHeader);
      }
      try {
        // Strictly pass `?at=` (NEVER `?timestamp=`, which Inodra silently ignores and falls back to live tip!).
        const upstream = await fetch(
          `https://mainnet-api.inodra.com/v1/accounts/${encodeURIComponent(address)}/balances-at?at=${encodeURIComponent(normAt)}`,
          {
            headers: { Accept: 'application/json', Authorization: `Bearer ${inodraKey}` },
            signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
            redirect: 'manual',
          },
        );
        const text = await readBoundedResponseText(upstream);
        if (!upstream.ok) {
          const negTtl = [401, 403, 404, 429, 502].includes(upstream.status) ? NEGATIVE_CACHE_TTL_SEC : 0;
          const res = edgeJsonResponse(
            {
              error:
                upstream.status === 404
                  ? 'not_found'
                  : upstream.status === 429
                    ? 'upstream_rate_limited'
                    : 'upstream_error',
            },
            upstream.status,
            originHeader,
            negTtl > 0 ? `public, max-age=${negTtl}, s-maxage=${negTtl}` : 'no-store',
          );
          if (cacheStore && negTtl > 0) await cacheStore.put(reqKey, res.clone());
          return res;
        }
        const parsed = JSON.parse(text) as Record<string, unknown>;
        const inner =
          parsed.data && typeof parsed.data === 'object'
            ? (parsed.data as Record<string, unknown>)
            : parsed;
        const asOfRaw = typeof inner.asOfTimestamp === 'string' ? inner.asOfTimestamp : null;
        const asOfMs = asOfRaw ? Date.parse(asOfRaw) : Number.NaN;
        const driftSec = Number.isFinite(asOfMs) ? Math.round(Math.abs(asOfMs - reqMs) / 1000) : null;
        if (driftSec === null || driftSec > 3600) {
          return edgeJsonResponse(
            {
              error: 'as_of_timestamp_mismatch',
              requestedAt: normAt,
              asOfTimestamp: asOfRaw,
              driftSeconds: driftSec,
            },
            502,
            originHeader,
          );
        }
        const balancesArr = Array.isArray(inner.balances)
          ? (inner.balances as Array<{ coinType?: string; balance?: string }>)
          : [];
        const suiEntry = balancesArr.find(
          (b) =>
            typeof b?.coinType === 'string' &&
            normalizeCanonicalCoinType(b.coinType) ===
              '0x0000000000000000000000000000000000000000000000000000000000000002::sui::sui',
        );
        const suiBalanceRaw =
          typeof inner.balance === 'string'
            ? inner.balance
            : typeof suiEntry?.balance === 'string'
              ? suiEntry.balance
              : '0';
        const out = edgeJsonResponse(
          {
            address: inner.address ?? address,
            asOfCheckpoint: inner.asOfCheckpoint ?? null,
            asOfTimestamp: asOfRaw,
            balance: suiBalanceRaw,
            balances: balancesArr,
            verifiedAsOfDriftSeconds: driftSec,
          },
          200,
          originHeader,
          `public, max-age=${ttlSec}, s-maxage=${ttlSec}`,
        );
        if (cacheStore) await cacheStore.put(reqKey, out.clone());
        return out;
      } catch (err) {
        const mapped = edgeErrorCode(err);
        return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
      }
    }

    if (url.pathname === '/api/edge/intel/protocols') {
      const inodraKey = env.INODRA_API_KEY?.trim();
      if (!inodraKey) {
        return edgeJsonResponse({ error: 'intel_source_unavailable' }, 503, originHeader);
      }
      const keyUrl = buildCanonicalCacheKey(url.origin, url.pathname, []);
      try {
        return await cachedUpstreamJson(
          keyUrl,
          'https://mainnet-api.inodra.com/v1/chain/stats/protocols',
          originHeader,
          300,
          { headers: { Authorization: `Bearer ${inodraKey}` } },
        );
      } catch (err) {
        const mapped = edgeErrorCode(err);
        return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
      }
    }

    if (url.pathname === '/api/edge/intel/suilend') {
      const cacheStore = getCacheStore();
      const keyUrl = buildCanonicalCacheKey(url.origin, url.pathname, []);
      const reqKey = new Request(keyUrl, { method: 'GET' });
      if (cacheStore) {
        const hit = await cacheStore.match(reqKey);
        if (hit) return withCorsHeaders(hit, originHeader);
      }
      try {
        const llamaKeyUrl = buildCanonicalCacheKey(url.origin, '/api/edge/intel/suilend-llama', []);
        const [llamaRes, pkgRes] = await Promise.allSettled([
          cachedCoalescedUpstreamJson(
            llamaKeyUrl,
            'https://api.llama.fi/protocol/suilend',
            originHeader,
            120,
            {},
            env,
            {
              maxBytes: 6 * 1024 * 1024,
              transform: (rawBody) => {
                const d = JSON.parse(rawBody) as {
                  currentChainTvls?: Record<string, number>;
                  tvl?: Array<{ totalLiquidityUSD?: number }>;
                  chainTvls?: { Sui?: { tvl?: Array<{ totalLiquidityUSD?: number }> } };
                };
                const tvlUsd = Number(d.currentChainTvls?.Sui ?? 0) || 0;
                const borrowedUsd = Number(d.currentChainTvls?.['Sui-borrowed'] ?? 0) || 0;
                const suiSeries = d.chainTvls?.Sui?.tvl ?? d.tvl ?? [];
                const last = suiSeries.length > 0 ? Number(suiSeries[suiSeries.length - 1]?.totalLiquidityUSD ?? 0) : 0;
                const prev = suiSeries.length > 1 ? Number(suiSeries[suiSeries.length - 2]?.totalLiquidityUSD ?? 0) : 0;
                const change24hPct = prev > 0 && last > 0 ? ((last - prev) / prev) * 100 : null;
                return JSON.stringify({ tvlUsd, borrowedUsd, change24hPct });
              },
            },
          ),
          fetch('https://graphql.mainnet.sui.io/graphql', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              query: '{ object(address: "0xf95b06141ed4a174f239417323bde3f209b972f5930d8521ea38a52aff3a6ddf") { address version } }',
            }),
            signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
            redirect: 'manual',
          }).then(async (r) => (r.ok ? ((await r.json()) as { data?: { object?: { address?: string } | null } }) : null)),
        ]);
        const llamaHttp = llamaRes.status === 'fulfilled' && llamaRes.value.ok ? llamaRes.value : null;
        if (!llamaHttp) {
          // Ultra-compact 17 B fallback so Suilend TVL stays visible even if the full payload trips limits
          const tvlFallback = await fetch('https://api.llama.fi/tvl/suilend', {
            signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
            redirect: 'manual',
          }).catch(() => null);
          if (!tvlFallback || !tvlFallback.ok) {
            return edgeJsonResponse({ error: 'suilend_upstream_error' }, 502, originHeader);
          }
          const tvlUsd = Number(await readBoundedResponseText(tvlFallback, 1024)) || 0;
          const out = edgeJsonResponse(
            {
              ok: true,
              tvlUsd,
              borrowedUsd: 0,
              change24hPct: null,
              onChainPackageLive: pkgRes.status === 'fulfilled' && Boolean(pkgRes.value?.data?.object?.address),
              source: 'defillama_tvl_compact_plus_sui_graphql',
              asOfIso: new Date().toISOString(),
            },
            200,
            originHeader,
            'public, max-age=120, s-maxage=120',
          );
          if (cacheStore) await cacheStore.put(reqKey, out.clone());
          return out;
        }
        const parsed = (await llamaHttp.json()) as { tvlUsd?: number; borrowedUsd?: number; change24hPct?: number | null };
        const payload = {
          ok: true,
          tvlUsd: Number(parsed.tvlUsd ?? 0) || 0,
          borrowedUsd: Number(parsed.borrowedUsd ?? 0) || 0,
          change24hPct: typeof parsed.change24hPct === 'number' ? parsed.change24hPct : null,
          onChainPackageLive: pkgRes.status === 'fulfilled' && Boolean(pkgRes.value?.data?.object?.address),
          source: 'defillama_plus_sui_graphql',
          asOfIso: new Date().toISOString(),
        };
        const out = edgeJsonResponse(payload, 200, originHeader, 'public, max-age=120, s-maxage=120');
        if (cacheStore) await cacheStore.put(reqKey, out.clone());
        return out;
      } catch (err) {
        const mapped = edgeErrorCode(err);
        return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
      }
    }

    if (url.pathname === '/api/edge/intel/tvl-cliffs') {
      const keyUrl = buildCanonicalCacheKey(url.origin, url.pathname, []);
      try {
        return await cachedCoalescedUpstreamJson(
          keyUrl,
          'https://api.llama.fi/protocols',
          originHeader,
          180,
          {},
          env,
          {
            maxBytes: 12 * 1024 * 1024,
            transform: (rawBody, asOfIso) => {
              const list = JSON.parse(rawBody) as Array<{ name?: string; chains?: string[]; category?: string; tvl?: number; change_1d?: number | null }>;
              const cliffs = (Array.isArray(list) ? list : [])
                .filter(
                  (p) =>
                    Array.isArray(p.chains) &&
                    p.chains.includes('Sui') &&
                    (p.category === 'Lending' || p.category === 'CDP' || p.category === 'Dexs') &&
                    Number(p.tvl ?? 0) >= 250_000 &&
                    typeof p.change_1d === 'number' &&
                    p.change_1d <= -25,
                )
                .sort((a, b) => Number(a.change_1d ?? 0) - Number(b.change_1d ?? 0))
                .slice(0, 6)
                .map((p) => ({
                  name: String(p.name ?? 'Sui Protocol'),
                  tvlUsd: Number(p.tvl ?? 0),
                  change24hPct: Number(p.change_1d ?? 0),
                }));
              return JSON.stringify({ ok: true, cliffs, asOfIso });
            },
          },
        );
      } catch (err) {
        const mapped = edgeErrorCode(err);
        return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
      }
    }

    if (url.pathname === '/api/edge/card-og.svg') {
      const rawTarget = (url.searchParams.get('target') ?? 'SUI').trim().slice(0, 64);
      const escapeXml = (s: string) =>
        s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
      const shortLabel =
        rawTarget.length > 26 ? `${rawTarget.slice(0, 12)}…${rawTarget.slice(-8)}` : rawTarget;
      const isWallet = /^0x[0-9a-fA-F]{32,64}$/.test(rawTarget);
      const kindLabel = isWallet ? 'SUI WALLET SAFETY & RENT CARD' : 'SUI TOKEN PRE-FLIGHT RECEIPT';
      const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#050c17"/>
      <stop offset="55%" stop-color="#0a182b"/>
      <stop offset="100%" stop-color="#07101d"/>
    </linearGradient>
    <radialGradient id="aurora" cx="82%" cy="18%" r="55%">
      <stop offset="0%" stop-color="#7cc4df" stop-opacity="0.28"/>
      <stop offset="65%" stop-color="#0e684f" stop-opacity="0.10"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect width="1200" height="630" fill="url(#aurora)"/>
  <polygon points="0,630 0,480 280,395 540,460 880,355 1200,455 1200,630" fill="#bcd6ec" fill-opacity="0.06"/>
  <rect x="34" y="34" width="1132" height="562" fill="none" stroke="#bcd6ec" stroke-opacity="0.24" stroke-width="2"/>
  <text x="84" y="108" fill="#7cc4df" font-family="system-ui, sans-serif" font-size="22" font-weight="600" letter-spacing="2">GLACIER · SUI PRE-FLIGHT FIREWALL</text>
  <text x="84" y="176" fill="#93abc4" font-family="ui-monospace, monospace" font-size="20">${escapeXml(kindLabel)}</text>
  <text x="84" y="295" fill="#f4f7fb" font-family="Georgia, serif" font-size="68">${escapeXml(shortLabel)}</text>
  <text x="84" y="362" fill="#c0d2e6" font-family="system-ui, sans-serif" font-size="28">Verify real pool cash, Move caps, Mysten blocklist &amp; 0%-fee SUI rent live.</text>
  <line x1="84" y1="455" x2="1116" y2="455" stroke="#bcd6ec" stroke-opacity="0.18" stroke-width="2"/>
  <text x="84" y="516" fill="#7cc4df" font-family="system-ui, sans-serif" font-size="22" font-weight="600">Check your own wallet rent (0% fee) &amp; coin safety:</text>
  <text x="84" y="552" fill="#f4f7fb" font-family="ui-monospace, monospace" font-size="24">${escapeXml(url.origin.replace(/^https?:\/\//, ''))}/card/${escapeXml(encodeURIComponent(rawTarget).slice(0, 48))}</text>
</svg>`;
      const headers = baseSecurityHeaders(false);
      headers.set('Content-Type', 'image/svg+xml; charset=utf-8');
      headers.set('Cache-Control', 'public, max-age=300, s-maxage=300');
      headers.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
      return new Response(svg, { status: 200, headers });
    }

    if (url.pathname === '/api/edge/intel/perps') {
      const keyUrl = buildCanonicalCacheKey(url.origin, url.pathname, []);
      try {
        const res = await cachedCoalescedUpstreamJson(
          keyUrl,
          'https://aftermath.finance/api/perpetuals/all-markets',
          originHeader,
          30,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ collateralCoinType: AFTERMATH_USDC_TYPE }),
          },
          env,
          { ctx },
        );
        // Prefer live Tier-2/3 backups (Hyperliquid / Gate.io) over stale KV whenever Aftermath degraded!
        if (res.ok && res.headers.get('X-Glacier-Stale') !== '1') return res;
        // Tier-2 Backup: Hyperliquid `metaAndAssetCtxs` (`SUI` perp, live HTTP 200 keyless)
        try {
          const hlRes = await fetch('https://api.hyperliquid.xyz/info', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type: 'metaAndAssetCtxs' }),
            signal: AbortSignal.timeout(6_000),
            redirect: 'manual',
          });
          if (hlRes.ok) {
            const hlJson = (await hlRes.json()) as [
              { universe?: Array<{ name?: string }> },
              Array<{ funding?: string; openInterest?: string; markPx?: string; dayNtlVlm?: string }>,
            ];
            const idx = hlJson?.[0]?.universe?.findIndex((u) => u.name === 'SUI') ?? -1;
            const ctxRow = idx >= 0 ? hlJson?.[1]?.[idx] : undefined;
            if (ctxRow && Number(ctxRow.markPx) > 0) {
              return edgeJsonResponse(
                {
                  source: 'hyperliquid_backup',
                  markets: [
                    {
                      marketId: 'hyperliquid:SUI-PERP',
                      symbol: 'SUI-USD',
                      markPrice: Number(ctxRow.markPx),
                      fundingRateHourly: Number(ctxRow.funding ?? 0),
                      openInterestBase: Number(ctxRow.openInterest ?? 0),
                      openInterestUsd: Number(ctxRow.openInterest ?? 0) * Number(ctxRow.markPx),
                      volume24hUsd: Number(ctxRow.dayNtlVlm ?? 0),
                    },
                  ],
                  asOfIso: new Date().toISOString(),
                },
                200,
                originHeader,
                'public, max-age=30, s-maxage=30',
              );
            }
          }
        } catch {
          // Fall through to Gate.io backup
        }
        // Tier-3 Backup: Gate.io `SUI_USDT` perpetual futures contract
        try {
          const gtRes = await fetch('https://api.gateio.ws/api/v4/futures/usdt/contracts/SUI_USDT', {
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(6_000),
            redirect: 'manual',
          });
          if (gtRes.ok) {
            const gt = (await gtRes.json()) as {
              mark_price?: string;
              funding_rate?: string;
              position_size?: number;
              quanto_multiplier?: string;
            };
            const mark = Number(gt.mark_price ?? 0);
            const size = Number(gt.position_size ?? 0) * (Number(gt.quanto_multiplier ?? 1) || 1);
            if (mark > 0) {
              return edgeJsonResponse(
                {
                  source: 'gate_futures_backup',
                  markets: [
                    {
                      marketId: 'gateio:SUI_USDT',
                      symbol: 'SUI-USDT',
                      markPrice: mark,
                      fundingRate8h: Number(gt.funding_rate ?? 0),
                      openInterestUsd: size * mark,
                    },
                  ],
                  asOfIso: new Date().toISOString(),
                },
                200,
                originHeader,
                'public, max-age=30, s-maxage=30',
              );
            }
          }
        } catch {
          // Return original Aftermath status if all backups fail
        }
        return res;
      } catch (err) {
        const mapped = edgeErrorCode(err);
        return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
      }
    }

    if (url.pathname === '/api/edge/intel/cetus-pools') {
      const modeRaw = (url.searchParams.get('mode') ?? 'incentivized').trim();
      const mode =
        modeRaw === 'incentivized' || modeRaw === 'top_tvl' || modeRaw === 'top_vol'
          ? modeRaw
          : null;
      if (!mode) {
        return edgeJsonResponse({ error: 'invalid_mode' }, 400, originHeader);
      }
      const limitRaw = Number(url.searchParams.get('limit') ?? (mode === 'incentivized' ? '25' : '60'));
      const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(100, Math.round(limitRaw))) : 25;
      const hasMining = mode === 'incentivized' ? 'true' : 'false';
      const orderBy = mode === 'top_vol' ? '-vol' : '-tvl';
      const keyUrl = buildCanonicalCacheKey(url.origin, url.pathname, [
        ['mode', mode],
        ['limit', String(limit)],
      ]);
      try {
        return await cachedCoalescedUpstreamJson(
          keyUrl,
          `https://api-sui.cetus.zone/v2/sui/stats_pools?is_vaults=false&display_all_pools=false&has_mining=${hasMining}&order_by=${orderBy}&limit=${limit}&offset=0`,
          originHeader,
          120,
          { headers: { Accept: 'application/json' } },
          env,
          { ctx },
        );
      } catch (err) {
        const mapped = edgeErrorCode(err);
        return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
      }
    }

    if (url.pathname === '/api/edge/intel/multi-dex-yield') {
      const venueRaw = (url.searchParams.get('venue') ?? 'all').trim().toLowerCase();
      const allowedVenues: readonly MultiDexYieldVenue[] = ['cetus_dlmm', 'bluefin', 'turbos', 'momentum'];
      const requested: MultiDexYieldVenue[] =
        venueRaw === 'all'
          ? [...allowedVenues]
          : allowedVenues.includes(venueRaw as MultiDexYieldVenue)
            ? [venueRaw as MultiDexYieldVenue]
            : [];
      if (requested.length === 0) {
        return edgeJsonResponse({ error: 'invalid_venue' }, 400, originHeader);
      }

      const fetchVenueRows = async (venue: MultiDexYieldVenue): Promise<{
        rows: MultiDexYieldPoolRow[];
        stale: boolean;
        asOfIso: string | null;
        rateLimited: boolean;
      }> => {
        const readVenueRes = async (r: Response, label: string) => {
          if (!r.ok) {
            const err = new Error(`${label}_${r.status}`) as Error & { status?: number };
            err.status = r.status;
            throw err;
          }
          return {
            rows: (await r.json()) as MultiDexYieldPoolRow[],
            stale: r.headers.get('X-Glacier-Stale') === '1',
            asOfIso: r.headers.get('X-Glacier-As-Of'),
            rateLimited: r.headers.get('X-Glacier-Rate-Limited') === '1',
          };
        };
        if (venue === 'cetus_dlmm') {
          const r = await cachedCoalescedUpstreamJson(
            buildCanonicalCacheKey(url.origin, '/api/edge/intel/multi-dex-raw', [['v', 'cetus_dlmm']]),
            'https://api-sui.cetus.zone/v3/sui/dlmm/stats_pools',
            originHeader,
            120,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ limit: 40, offset: 0, order_by: '-tvl' }),
            },
            env,
            {
              maxBytes: 4 * 1024 * 1024,
              transform: (raw) => JSON.stringify(parseCetusDlmmPools(JSON.parse(raw))),
            },
          );
          return readVenueRes(r, 'cetus_dlmm');
        }
        if (venue === 'bluefin') {
          const r = await cachedCoalescedUpstreamJson(
            buildCanonicalCacheKey(url.origin, '/api/edge/intel/multi-dex-raw', [['v', 'bluefin']]),
            'https://swap.api.sui-prod.bluefin.io/api/v1/pools/info',
            originHeader,
            120,
            {},
            env,
            {
              maxBytes: 4 * 1024 * 1024,
              transform: (raw) => JSON.stringify(parseBluefinPools(JSON.parse(raw))),
            },
          );
          return readVenueRes(r, 'bluefin');
        }
        if (venue === 'turbos') {
          const r = await cachedCoalescedUpstreamJson(
            buildCanonicalCacheKey(url.origin, '/api/edge/intel/multi-dex-raw', [['v', 'turbos']]),
            'https://api.turbos.finance/pools?page=1&pageSize=40&orderBy=tvl',
            originHeader,
            120,
            {},
            env,
            {
              maxBytes: 4 * 1024 * 1024,
              transform: (raw) => JSON.stringify(parseTurbosPools(JSON.parse(raw))),
            },
          );
          return readVenueRes(r, 'turbos');
        }
        const r = await cachedCoalescedUpstreamJson(
          buildCanonicalCacheKey(url.origin, '/api/edge/intel/multi-dex-raw', [['v', 'momentum']]),
          'https://api.mmt.finance/pools/v3',
          originHeader,
          120,
          {},
          env,
          {
            maxBytes: 4 * 1024 * 1024,
            transform: (raw) => JSON.stringify(parseMomentumPools(JSON.parse(raw))),
          },
        );
        return readVenueRes(r, 'momentum');
      };

      const settled = await Promise.allSettled(requested.map(fetchVenueRows));
      const pools: MultiDexYieldPoolRow[] = [];
      const venuesOk: MultiDexYieldVenue[] = [];
      const venuesFailed: MultiDexYieldVenue[] = [];
      const staleVenues: MultiDexYieldVenue[] = [];
      const rateLimitedVenues: MultiDexYieldVenue[] = [];
      let oldestAsOfMs = Infinity;
      settled.forEach((res, idx) => {
        const v = requested[idx]!;
        if (res.status === 'fulfilled') {
          venuesOk.push(v);
          pools.push(...res.value.rows);
          if (res.value.stale) staleVenues.push(v);
          if (res.value.rateLimited) rateLimitedVenues.push(v);
          if (res.value.asOfIso) {
            const ms = Date.parse(res.value.asOfIso);
            if (Number.isFinite(ms) && ms < oldestAsOfMs) oldestAsOfMs = ms;
          }
        } else {
          venuesFailed.push(v);
          const status = (res.reason as { status?: number } | undefined)?.status;
          if (status === 429) rateLimitedVenues.push(v);
        }
      });
      pools.sort((a, b) => (b.tvlUsd ?? 0) - (a.tvlUsd ?? 0));
      const isStale = staleVenues.length > 0;
      const asOfIso = Number.isFinite(oldestAsOfMs) ? new Date(oldestAsOfMs).toISOString() : new Date().toISOString();
      return edgeJsonResponse(
        {
          ok: venuesOk.length > 0,
          venuesOk,
          venuesFailed,
          staleVenues,
          rateLimitedVenues,
          stale: isStale,
          rateLimited: rateLimitedVenues.length > 0,
          pools: pools.slice(0, 80),
          asOfIso,
        },
        venuesOk.length > 0 ? 200 : 502,
        originHeader,
        isStale ? 'public, max-age=20, s-maxage=20' : 'public, max-age=120, s-maxage=120',
        {
          ...(isStale ? { 'X-Glacier-Stale': '1' } : {}),
          'X-Glacier-As-Of': asOfIso,
          ...(rateLimitedVenues.length > 0 ? { 'X-Glacier-Rate-Limited': '1' } : {}),
        },
      );
    }

    if (url.pathname === '/api/edge/intel/navi-pools') {
      const keyUrl = buildCanonicalCacheKey(url.origin, url.pathname, []);
      try {
        const res = await cachedCoalescedUpstreamJson(
          keyUrl,
          'https://open-api.naviprotocol.io/api/navi/pools?env=prod',
          originHeader,
          60,
          {},
          env,
          { ctx },
        );
        // Prefer live DefiLlama backup over stale KV whenever NAVI degraded!
        if (res.ok && res.headers.get('X-Glacier-Stale') !== '1') return res;
        // Tier-2 Backup: DefiLlama Sui lending yields (`navi-lending`)
        try {
          const llRes = await fetch('https://yields.llama.fi/pools', {
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(7_000),
            redirect: 'manual',
          });
          if (llRes.ok) {
            const llJson = (await llRes.json()) as {
              data?: Array<{ chain?: string; project?: string; symbol?: string; tvlUsd?: number; apyBase?: number; apyReward?: number; apy?: number }>;
            };
            const naviRows = (llJson.data ?? []).filter(
              (p) => String(p.chain ?? '').toLowerCase() === 'sui' && String(p.project ?? '').toLowerCase().includes('navi'),
            );
            if (naviRows.length > 0) {
              return edgeJsonResponse(
                { source: 'defillama_backup', data: naviRows, asOfIso: new Date().toISOString() },
                200,
                originHeader,
                'public, max-age=120, s-maxage=120',
              );
            }
          }
        } catch {
          // Return original response if DefiLlama backup also fails
        }
        return res;
      } catch (err) {
        const mapped = edgeErrorCode(err);
        return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
      }
    }

    if (url.pathname === '/api/edge/intel/deepbook-margin') {
      const maxRiskRaw = Number(url.searchParams.get('maxRiskRatio') ?? '100');
      const maxRisk = Number.isFinite(maxRiskRaw) ? Math.max(1, Math.min(1000, Math.round(maxRiskRaw))) : 100;
      const keyUrl = buildCanonicalCacheKey(url.origin, url.pathname, [
        ['maxRiskRatio', String(maxRisk)],
      ]);
      try {
        return await cachedCoalescedUpstreamJson(
          keyUrl,
          `https://deepbook-indexer.mainnet.mystenlabs.com/margin_manager_states?max_risk_ratio=${maxRisk}`,
          originHeader,
          30,
          {},
          env,
        );
      } catch (err) {
        const mapped = edgeErrorCode(err);
        return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
      }
    }

    if (url.pathname === '/api/edge/intel/deepbook-ohclv') {
      const pool = (url.searchParams.get('pool') ?? 'SUI_USDC').trim();
      if (!POOL_NAME_RE.test(pool)) {
        return edgeJsonResponse({ error: 'invalid_pool' }, 400, originHeader);
      }
      const intervalRaw = url.searchParams.get('interval') ?? '1h';
      const interval = ['1m', '5m', '15m', '1h', '4h', '1d'].includes(intervalRaw) ? intervalRaw : '1h';
      const limitRaw = Number(url.searchParams.get('limit') ?? '72');
      const limit = Number.isFinite(limitRaw) ? Math.max(5, Math.min(500, Math.round(limitRaw))) : 72;
      const keyUrl = buildCanonicalCacheKey(url.origin, url.pathname, [
        ['pool', pool.toUpperCase()],
        ['interval', interval],
        ['limit', String(limit)],
      ]);
      try {
        return await cachedCoalescedUpstreamJson(
          keyUrl,
          `https://deepbook-indexer.mainnet.mystenlabs.com/ohclv/${encodeURIComponent(pool)}?interval=${encodeURIComponent(interval)}&limit=${limit}`,
          originHeader,
          60,
          {},
          env,
        );
      } catch (err) {
        const mapped = edgeErrorCode(err);
        return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
      }
    }

    if (url.pathname === '/api/edge/deepbook/summary') {
      const keyUrl = buildCanonicalCacheKey(url.origin, url.pathname, []);
      try {
        return await cachedCoalescedUpstreamJson(
          keyUrl,
          'https://deepbook-indexer.mainnet.mystenlabs.com/summary',
          originHeader,
          10,
          {},
          env,
        );
      } catch (err) {
        const mapped = edgeErrorCode(err);
        return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
      }
    }

    if (url.pathname === '/api/edge/deepbook/pools') {
      const keyUrl = buildCanonicalCacheKey(url.origin, url.pathname, []);
      try {
        return await cachedCoalescedUpstreamJson(
          keyUrl,
          'https://deepbook-indexer.mainnet.mystenlabs.com/get_pools',
          originHeader,
          60,
          {},
          env,
        );
      } catch (err) {
        const mapped = edgeErrorCode(err);
        return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
      }
    }

    if (url.pathname === '/api/edge/intel/coin-holders') {
      const coinType = (url.searchParams.get('type') ?? url.searchParams.get('coinType') ?? '').trim();
      const limitRaw = Number(url.searchParams.get('limit') ?? '25');
      const limit = Number.isFinite(limitRaw) ? Math.max(5, Math.min(50, Math.round(limitRaw))) : 25;
      if (!COIN_TYPE_RE.test(coinType)) {
        return edgeJsonResponse({ error: 'invalid_coin_type' }, 400, originHeader);
      }
      const normType = normalizeCanonicalCoinType(coinType);
      const padAddr64 = (raw: string): string => {
        const clean = raw.trim().toLowerCase();
        if (!/^0x[0-9a-f]{1,64}$/.test(clean)) return clean;
        return `0x${clean.slice(2).padStart(64, '0')}`;
      };
      const inodraKey = env.INODRA_API_KEY?.trim();
      const fetchTide = () =>
        cachedCoalescedUpstreamJson(
          buildCanonicalCacheKey(url.origin, url.pathname, [
            ['limit', String(limit)],
            ['src', 'tide'],
            ['type', normType],
          ]),
          `https://api.tide.ad/v1/coins/${encodeURIComponent(coinType)}/holders?limit=${limit}`,
          originHeader,
          300,
          { headers: tideHeaders(env) },
          env,
        );
      if (inodraKey) {
        // Fetch Inodra balances AND Tide entity labels in parallel so CEX/burn labels are
        // NEVER dropped on coins indexed by both providers (e.g. DEEP, CETUS, NS, WAL, LOFI, BLUB).
        const [inodraRes, tideRes] = await Promise.allSettled([
          cachedCoalescedUpstreamJson(
            buildCanonicalCacheKey(url.origin, url.pathname, [
              ['limit', String(limit)],
              ['src', 'inodra'],
              ['type', normType],
            ]),
            `https://mainnet-api.inodra.com/v1/coins/${encodeURIComponent(coinType)}/holders?limit=${limit}`,
            originHeader,
            300,
            { headers: { Authorization: `Bearer ${inodraKey}` } },
            env,
          ),
          fetchTide(),
        ]);
        const inodraOk = inodraRes.status === 'fulfilled' && inodraRes.value.ok ? inodraRes.value : null;
        const tideOk = tideRes.status === 'fulfilled' && tideRes.value.ok ? tideRes.value : null;
        if (inodraOk && tideOk) {
          try {
            const inodraJson = (await inodraOk.clone().json()) as {
              data?: { holders?: Array<Record<string, unknown>>; holderCount?: number };
              holders?: Array<Record<string, unknown>>;
              [k: string]: unknown;
            };
            const tideJson = (await tideOk.clone().json()) as {
              items?: Array<{
                owner?: { address?: string; label?: string | null; name?: string | null };
                kind?: string | null;
                parts?: unknown;
              }>;
              top10Pct?: number;
              asOf?: { checkpoint?: number; timestamp?: string };
            };
            const tideMeta = new Map<string, { label: string | null; name: string | null; kind: string | null; parts: unknown }>();
            for (const item of tideJson.items ?? []) {
              const addr = item.owner?.address;
              if (typeof addr !== 'string' || !/^0x[0-9a-fA-F]{1,64}$/.test(addr.trim())) continue;
              const lbl = typeof item.owner?.label === 'string' && item.owner.label.trim() ? item.owner.label.trim() : null;
              const nm = typeof item.owner?.name === 'string' && item.owner.name.trim() ? item.owner.name.trim() : null;
              const knd = typeof item.kind === 'string' && item.kind.trim() ? item.kind.trim() : null;
              if (lbl || nm || knd || item.parts) {
                tideMeta.set(padAddr64(addr), { label: lbl, name: nm, kind: knd, parts: item.parts ?? null });
              }
            }
            const enrichRows = (rows: Array<Record<string, unknown>>) =>
              rows.map((row) => {
                const rawAddr =
                  typeof row.address === 'string'
                    ? row.address
                    : row.owner && typeof row.owner === 'object' && typeof (row.owner as { address?: unknown }).address === 'string'
                      ? String((row.owner as { address?: string }).address)
                      : '';
                const hit = rawAddr ? tideMeta.get(padAddr64(rawAddr)) : undefined;
                if (!hit) return row;
                return {
                  ...row,
                  ...(hit.label ? { label: hit.label } : {}),
                  ...(hit.name ? { name: hit.name } : {}),
                  ...(hit.kind ? { kind: hit.kind } : {}),
                  ...(hit.parts ? { parts: hit.parts } : {}),
                  labelSource: 'tide_merged',
                };
              });
            const mergedPayload: Record<string, unknown> = {
              ...inodraJson,
              ...(inodraJson.data && Array.isArray(inodraJson.data.holders)
                ? { data: { ...inodraJson.data, holders: enrichRows(inodraJson.data.holders) } }
                : {}),
              ...(Array.isArray(inodraJson.holders)
                ? { holders: enrichRows(inodraJson.holders) }
                : {}),
              ...(typeof tideJson.top10Pct === 'number' && Number.isFinite(tideJson.top10Pct)
                ? { top10Pct: tideJson.top10Pct }
                : {}),
              ...(tideJson.asOf ? { labelAsOf: tideJson.asOf } : {}),
              labelProvider: 'tide',
            };
            return edgeJsonResponse(mergedPayload, 200, originHeader, 'public, max-age=300, s-maxage=300');
          } catch {
            return inodraOk;
          }
        }
        if (inodraOk) return inodraOk;
        if (tideOk) return tideOk;
      }
      try {
        return await fetchTide();
      } catch (err) {
        const mapped = edgeErrorCode(err, 'holders_upstream_error');
        return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
      }
    }

    if (url.pathname === '/api/edge/dex-cache') {
      const q = (url.searchParams.get('q') ?? '').trim();
      if (!q || q.length > 160) {
        return edgeJsonResponse({ error: 'invalid_query' }, 400, originHeader);
      }
      const isCoinLookup = q.includes('::');
      if (isCoinLookup && !COIN_TYPE_RE.test(q)) {
        return edgeJsonResponse({ error: 'invalid_coin_type' }, 400, originHeader);
      }
      const canonicalQ = isCoinLookup ? normalizeCanonicalCoinType(q) : q.toLowerCase();
      const keyUrl = buildCanonicalCacheKey(url.origin, url.pathname, [['q', canonicalQ]]);
      try {
        const upstream = isCoinLookup
          ? `https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(q)}`
          : `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(q)}`;
        return await cachedCoalescedUpstreamJson(keyUrl, upstream, originHeader, 15, {}, env);
      } catch (err) {
        const mapped = edgeErrorCode(err);
        return edgeJsonResponse({ error: mapped.code }, mapped.status, originHeader);
      }
    }

    // Unmatched `/api/edge/*` routes return JSON 404 (never fall through to SPA index.html).
    if (isEdgeApi) {
      return edgeJsonResponse({ error: 'not_found' }, 404, originHeader, 'no-store');
    }

    // Intercept `/assets/*` so superseded hashed chunks after a deploy return real 404 (not SPA index.html).
    if (url.pathname.startsWith('/assets/')) {
      const assetRes = await env.ASSETS.fetch(request);
      const ct = (assetRes.headers.get('content-type') ?? '').toLowerCase();
      if (assetRes.status === 404 || ct.includes('text/html')) {
        const headers = baseSecurityHeaders(false);
        headers.set('Content-Type', 'text/plain; charset=utf-8');
        headers.set('Cache-Control', 'no-store');
        return new Response('Asset not found', { status: 404, headers });
      }
      return applySecurityHeaders(assetRes, {
        'Cache-Control': 'public, max-age=31536000, immutable',
      });
    }

    // Inject dynamic OG/Twitter meta tags for shareable `/card/:target` and `/check?q=...` routes!
    if (url.pathname.startsWith('/card/') || url.pathname === '/check') {
      let rawTarget = '';
      if (url.pathname.startsWith('/card/')) {
        try {
          rawTarget = decodeURIComponent(url.pathname.slice('/card/'.length)).trim();
        } catch {
          return new Response('Malformed card URL encoding', { status: 400, headers: baseSecurityHeaders(false) });
        }
      } else {
        rawTarget = (
          url.searchParams.get('q') ??
          url.searchParams.get('scan') ??
          url.searchParams.get('target') ??
          url.searchParams.get('addr') ??
          url.searchParams.get('coin') ??
          ''
        ).trim();
      }
      // eslint-disable-next-line no-control-regex
      const safeTarget = rawTarget.replace(/[\u0000-\u001F\u007F]/g, '').slice(0, 80);
      const spaRes = await env.ASSETS.fetch(new Request(new URL('/', url.origin)));
      if (!safeTarget) {
        return applySecurityHeaders(spaRes);
      }
      const ct = (spaRes.headers.get('content-type') ?? '').toLowerCase();
      if (spaRes.ok && ct.includes('text/html')) {
        const html = await spaRes.text();
        const escAttr = (s: string) =>
          s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const short = safeTarget.length > 26 ? `${safeTarget.slice(0, 12)}…${safeTarget.slice(-8)}` : safeTarget;
        const title = url.pathname.startsWith('/card/')
          ? `GLACIER Verdict Card — ${short}`
          : `GLACIER Safety Check — ${short}`;
        const desc = `Live Sui Mainnet safety, liquidity, Move ABI, and 0%-fee SUI rent check for ${short}.`;
        const ogImg = `${url.origin}/api/edge/card-og.svg?target=${encodeURIComponent(safeTarget)}`;
        const metaTags = [
          `<title>${escAttr(title)}</title>`,
          `<meta property="og:title" content="${escAttr(title)}" />`,
          `<meta property="og:description" content="${escAttr(desc)}" />`,
          `<meta property="og:type" content="website" />`,
          `<meta property="og:url" content="${escAttr(url.toString())}" />`,
          `<meta property="og:image" content="${escAttr(ogImg)}" />`,
          `<meta name="twitter:card" content="summary_large_image" />`,
          `<meta name="twitter:title" content="${escAttr(title)}" />`,
          `<meta name="twitter:description" content="${escAttr(desc)}" />`,
          `<meta name="twitter:image" content="${escAttr(ogImg)}" />`,
        ].join('\n    ');
        const patched = html.replace(/<title>[\s\S]*?<\/title>/i, () => metaTags);
        return applySecurityHeaders(
          new Response(patched, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }),
        );
      }
      return applySecurityHeaders(spaRes);
    }

    const assetRes = await env.ASSETS.fetch(request);
    return applySecurityHeaders(assetRes);
  },

  /**
   * Scheduled 15-minute Cloudflare Cron handler recording compact, zero-PII
   * DeepBook v3 OI / leveraged-position snapshots into `GLACIER_KV` (96-point = 24h ring buffer).
   */
  async scheduled(_controller: unknown, env: Env): Promise<void> {
    if (!env.GLACIER_KV) return;

    // Phase 1 (independent): DeepBook v3 OI / margin snapshot -> `glacier:oi:v1:all`
    try {
      const [poolsRes, statesRes] = await Promise.all([
        fetch('https://deepbook-indexer.mainnet.mystenlabs.com/get_pools', {
          signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
          redirect: 'manual',
        }),
        fetch('https://deepbook-indexer.mainnet.mystenlabs.com/margin_manager_states?max_risk_ratio=100', {
          signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
          redirect: 'manual',
        }),
      ]);
      if (poolsRes.ok && statesRes.ok) {
        const pools = (await poolsRes.json()) as Array<{ pool_id?: string; pool_name?: string }>;
        const states = (await statesRes.json()) as Array<{
          deepbook_pool_id?: string;
          base_debt?: string;
          quote_debt?: string;
          base_pyth_price?: number;
          base_pyth_decimals?: number;
          quote_pyth_price?: number;
          quote_pyth_decimals?: number;
        }>;
        if (Array.isArray(pools) && Array.isArray(states)) {
          const nameById = new Map<string, string>();
          for (const p of pools) {
            if (p.pool_id && p.pool_name) nameById.set(p.pool_id, p.pool_name);
          }
          const agg = new Map<string, { longDebtUsd: number; shortDebtUsd: number; positionCount: number }>();
          for (const s of states) {
            const pair = s.deepbook_pool_id ? nameById.get(s.deepbook_pool_id) : undefined;
            if (!pair) continue;
            const rawBDec = s.base_pyth_decimals;
            const rawQDec = s.quote_pyth_decimals;
            const hasBDec = typeof rawBDec === 'number' && Number.isInteger(rawBDec) && rawBDec >= 0 && rawBDec <= 18;
            const hasQDec = typeof rawQDec === 'number' && Number.isInteger(rawQDec) && rawQDec >= 0 && rawQDec <= 18;
            const bPx = hasBDec ? Number(s.base_pyth_price ?? 0) / 10 ** rawBDec : 0;
            const qPx = hasQDec ? Number(s.quote_pyth_price ?? 0) / 10 ** rawQDec : 0;
            const qDebt = Number(s.quote_debt ?? 0) || 0;
            const bDebt = Number(s.base_debt ?? 0) || 0;
            const hasValidQuotePrice = Number.isFinite(qPx) && qPx > 0;
            const hasValidBasePrice = Number.isFinite(bPx) && bPx > 0;
            if ((qDebt > 0 && !hasValidQuotePrice) || (bDebt > 0 && !hasValidBasePrice)) {
              continue;
            }
            const cur = agg.get(pair) ?? { longDebtUsd: 0, shortDebtUsd: 0, positionCount: 0 };
            cur.positionCount += 1;
            if (qDebt > 0 && hasValidQuotePrice) cur.longDebtUsd += qDebt * qPx;
            if (bDebt > 0 && hasValidBasePrice) cur.shortDebtUsd += bDebt * bPx;
            agg.set(pair, cur);
          }
          const tsIso = new Date().toISOString();
          const existingRaw = await env.GLACIER_KV.get(OI_HISTORY_ALL_KV_KEY);
          const packed: Record<string, unknown[]> = existingRaw
            ? (JSON.parse(existingRaw) as Record<string, unknown[]>)
            : {};
          for (const [pair, val] of agg.entries()) {
            const key = pair.toUpperCase();
            const prev = Array.isArray(packed[key]) ? packed[key] : [];
            packed[key] = [
              ...prev,
              {
                tsIso,
                longDebtUsd: Number(val.longDebtUsd.toFixed(2)),
                shortDebtUsd: Number(val.shortDebtUsd.toFixed(2)),
                positionCount: val.positionCount,
              },
            ].slice(-96);
          }
          await env.GLACIER_KV.put(OI_HISTORY_ALL_KV_KEY, JSON.stringify(packed), { expirationTtl: 7 * 86_400 });
        }
      }
    } catch {
      // Independent phase: never abort Phase 2 Net Flow pre-warm if DeepBook blips!
    }

    // Phase 2 (independent): Pre-warm Net Flow via Native 5-DEX Directory + aliased Sui GraphQL swap batch
    try {
      const nativeDir = await fetchNativeAmmDirectory().catch(() => null);
      const topCandidates =
        nativeDir && nativeDir.tokens.length > 0
          ? nativeDir.tokens.slice(0, 12).map((t) => ({ poolAddress: t.topPoolAddress, coinType: t.coinType }))
          : (((await buildScreenerBackupFromDexScreener('top_volume'))?.data ?? []).slice(0, 10) as Array<{
              attributes?: { address?: string };
              relationships?: { base_token?: { data?: { id?: string } } };
            }>)
              .map((row) => ({
                poolAddress: row.attributes?.address?.toLowerCase() ?? '',
                coinType: row.relationships?.base_token?.data?.id?.replace(/^sui-network_/, '') ?? '',
              }))
              .filter((c) => SUI_ADDR_RE.test(c.poolAddress));

      const qMap = new Map<string, number>();
      for (const t of VERIFIED_SUI_TOKENS) {
        if (t.isStable) qMap.set(normalizeCanonicalCoinType(t.coinType), 1);
      }
      const nonStableKeys = VERIFIED_SUI_TOKENS.filter((t) => !t.isStable).map((t) => `sui:${t.coinType}`).join(',');
      const pxRes = await fetch(`https://coins.llama.fi/prices/current/${nonStableKeys}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(5_000),
        redirect: 'manual',
      }).catch(() => null);
      if (pxRes?.ok) {
        const pj = (await pxRes.json()) as { coins?: Record<string, { price?: number }> };
        for (const [k, v] of Object.entries(pj.coins ?? {})) {
          const px = Number(v?.price ?? 0);
          if (px > 0) qMap.set(normalizeCanonicalCoinType(k.replace(/^sui:/i, '')), px);
        }
      }

      if (topCandidates.length > 0) {
        const batchOut = await batchFetchOnChainPoolSwaps(
          topCandidates.map((c) => ({ poolAddress: c.poolAddress, rawCoinTypesHint: c.coinType ? [c.coinType] : undefined })),
          { quoteUsdByNorm: qMap, limitPerPool: 15, timeoutMs: 6_500 },
        );
        const existingInflowRaw = await env.GLACIER_KV.get(INFLOW_ALL_KV_KEY);
        const packedInflow: Record<string, PackedInflowEntry> = existingInflowRaw
          ? (JSON.parse(existingInflowRaw) as Record<string, PackedInflowEntry>)
          : {};
        let warmed = 0;
        for (const cand of topCandidates) {
          const sw = batchOut.swapsByPool.get(cand.poolAddress);
          if (sw && sw.totalTradesSampled > 0) {
            const ctNorm = COIN_TYPE_RE.test(cand.coinType) ? normalizeCanonicalCoinType(cand.coinType) : 'nocoin';
            packedInflow[`${cand.poolAddress}:${ctNorm}`] = {
              poolAddress: cand.poolAddress,
              matchedPoolAddress: cand.poolAddress,
              buyVolumeUsd: sw.buyVolumeUsd,
              sellVolumeUsd: sw.sellVolumeUsd,
              netInflowUsd: sw.netInflowUsd,
              totalTradesSampled: sw.totalTradesSampled,
              fetchedAtMs: Date.now(),
              asOfIso: sw.asOfIso,
              stale: false,
              venueSource: 'sui_graphql_onchain',
              status: 'OK',
              ...(sw.washSuspect ? { washSuspect: true, washReason: sw.washReason } : {}),
            };
            warmed += 1;
          }
        }
        if (warmed > 0) {
          const prunedEntries = Object.entries(packedInflow)
            .filter(([, v]) => v && v.status === 'OK' && Date.now() - v.fetchedAtMs < INFLOW_STALE_MAX_AGE_MS)
            .sort((a, b) => b[1].fetchedAtMs - a[1].fetchedAtMs)
            .slice(0, INFLOW_MAX_PACKED_ENTRIES);
          const pruned: Record<string, PackedInflowEntry> = {};
          for (const [k, v] of prunedEntries) pruned[k] = v;
          await env.GLACIER_KV.put(INFLOW_ALL_KV_KEY, JSON.stringify(pruned), { expirationTtl: 86_400 });
        }
      }
    } catch {
      // Non-fatal Cron pre-warm error
    }
  },
};
