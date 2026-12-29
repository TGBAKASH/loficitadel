import {
  DEEP_MAINNET_TYPE,
  LOFI_COIN_TYPE,
  SUI_COIN_TYPE,
  USDC_MAINNET_TYPE,
} from '@lofi-citadel/shared-types';
import type { SuiNetwork } from '../clients/dualNetwork.js';
import { padSuiHex64 } from '../live/protocolRegistry.js';
import { mapWithConcurrency } from './concurrency.js';
import { sharedSuiTransport } from './suiTransportPool.js';

/**
 * Authoritative On-Chain CoinMetadata Registry (`coinMetadataRegistry.ts`).
 *
 * Eliminates the bug where unknown/searched tokens fell back to `decimals: 9`
 * (e.g., `BLUB` has `2` decimals, `FUD` has `5`, `USDC`/`DEEP`/`NS`/`SEND` have `6`).
 * Resolves real `decimals`, `symbol`, `name`, `description`, `iconUrl`, and `supply`
 * directly from Sui GraphQL `coinMetadata(coinType)` with chunked batching, memory
 * cache, and optional IndexedDB storage adapter.
 */

export interface ResolvedCoinMetadata {
  readonly coinType: string;
  readonly normalizedType: string;
  readonly symbol: string;
  readonly name: string;
  readonly decimals: number;
  readonly description: string;
  readonly iconUrl: string;
  readonly supplyRaw: string;
  readonly resolvedFrom: 'seed' | 'graphql_live' | 'fallback';
  readonly cachedAtMs: number;
}

export interface MetadataPersistenceAdapter {
  get(key: string): Promise<ResolvedCoinMetadata | undefined>;
  set(key: string, value: ResolvedCoinMetadata): Promise<void>;
}

const WELL_KNOWN_DECIMALS: Record<string, { symbol: string; name: string; decimals: number }> = {
  [normalizeCoinTypeKey(SUI_COIN_TYPE)]: { symbol: 'SUI', name: 'Sui', decimals: 9 },
  [normalizeCoinTypeKey(USDC_MAINNET_TYPE)]: { symbol: 'USDC', name: 'USD Coin', decimals: 6 },
  [normalizeCoinTypeKey(DEEP_MAINNET_TYPE)]: { symbol: 'DEEP', name: 'DeepBook Protocol', decimals: 6 },
  [normalizeCoinTypeKey(LOFI_COIN_TYPE)]: { symbol: 'LOFI', name: 'Lofi The Yeti', decimals: 9 },
  [normalizeCoinTypeKey('0xc060006111016b8a020ad5b33834984a437aaa7d3c74c18e09a95d48aceab08c::coin::COIN')]: {
    symbol: 'USDT',
    name: 'Wormhole Tether USD',
    decimals: 6,
  },
  [normalizeCoinTypeKey('0x356a26eb9e012a68958082340d4c4116e7f55615cf27affcff209cf0ae544f59::wal::WAL')]: {
    symbol: 'WAL',
    name: 'Walrus Protocol',
    decimals: 9,
  },
  [normalizeCoinTypeKey('0xfa7ac3951fdca92c5200d468d31a365eb03b2be9936fde615e69f0c1274ad3a0::BLUB::BLUB')]: {
    symbol: 'BLUB',
    name: 'Blub',
    decimals: 2,
  },
  [normalizeCoinTypeKey('0x76cb819b01abed502bee8a702b4c2d547532c12f25001c9dea795a5e631c26f1::fud::FUD')]: {
    symbol: 'FUD',
    name: 'FUD the Pug',
    decimals: 5,
  },
  [normalizeCoinTypeKey('0x5145494a5f5100e645e4b0aa950fa6b68f614e8c59e17bc5ded3495123a79178::ns::NS')]: {
    symbol: 'NS',
    name: 'SuiNS Token',
    decimals: 6,
  },
  [normalizeCoinTypeKey('0xb45fcfcc2cc07ce0702cc2d229621e046c906ef14d9b25e8e4d25f6e8763fef7::send::SEND')]: {
    symbol: 'SEND',
    name: 'Suilend',
    decimals: 6,
  },
  [normalizeCoinTypeKey('0xbde4ba4c2e274a60ce15c1cfff9e5c42e41654ac8b6d906a57efa4bd3c29f47d::hasui::HASUI')]: {
    symbol: 'haSUI',
    name: 'Haedal Staked SUI',
    decimals: 9,
  },
  [normalizeCoinTypeKey('0xce7ff77a83ea0cb6fd39bd8748e2ec89a3f41e8efdc3f4eb123e0ca37b184db2::buck::BUCK')]: {
    symbol: 'BUCK',
    name: 'Bucket USD',
    decimals: 9,
  },
  [normalizeCoinTypeKey('0xe1b45a0e641b9955a20aa0ad1c1f4ad86aad8afb07296d4085e349a50e90bdca::blue::BLUE')]: {
    symbol: 'BLUE',
    name: 'Bluefin',
    decimals: 9,
  },
  [normalizeCoinTypeKey('0x06864a6f921804860930db6ddbe2e16acdf8504495ea7481637a1c8b9a8fe54b::cetus::CETUS')]: {
    symbol: 'CETUS',
    name: 'Cetus Protocol',
    decimals: 9,
  },
  [normalizeCoinTypeKey('0xf325ce1300e8dac124071d3152c5c5ee6174914f8bc2161e88329cf579246efc::afsui::AFSUI')]: {
    symbol: 'afSUI',
    name: 'Aftermath Staked SUI',
    decimals: 9,
  },
};

export function normalizeCoinTypeKey(coinType: string): string {
  const parts = coinType.trim().split('::');
  if (parts.length !== 3) return coinType.trim().toLowerCase();
  return `${padSuiHex64(parts[0]!)}::${parts[1]!}::${parts[2]!}`;
}

export function normalizeCoinTypeLookupKey(coinType: string): string {
  const parts = coinType.trim().split('::');
  if (parts.length !== 3) return coinType.trim().toLowerCase();
  return `${padSuiHex64(parts[0]!)}::${parts[1]!.toLowerCase()}::${parts[2]!.toLowerCase()}`;
}

// Keep WELL_KNOWN_DECIMALS lookup consistent on lowercase module/struct too
const WELL_KNOWN_BY_LOWER = new Map<string, { symbol: string; name: string; decimals: number }>();
for (const [k, v] of Object.entries(WELL_KNOWN_DECIMALS)) {
  WELL_KNOWN_BY_LOWER.set(normalizeCoinTypeLookupKey(k), v);
}

const META_TTL_MS = 12 * 60 * 60_000;
const FALLBACK_TTL_MS = 10_000;
const metaCache = new Map<string, ResolvedCoinMetadata>();
const inFlight = new Map<string, Promise<ResolvedCoinMetadata>>();
let persistenceAdapter: MetadataPersistenceAdapter | null = null;

function isCacheFresh(entry: ResolvedCoinMetadata, now = Date.now()): boolean {
  const ttl = entry.resolvedFrom === 'graphql_live' ? META_TTL_MS : FALLBACK_TTL_MS;
  return now - entry.cachedAtMs < ttl;
}

export function setCoinMetadataPersistence(adapter: MetadataPersistenceAdapter | null): void {
  persistenceAdapter = adapter;
}

function buildFallbackMeta(coinType: string): ResolvedCoinMetadata {
  const norm = normalizeCoinTypeLookupKey(coinType);
  const seed = WELL_KNOWN_BY_LOWER.get(norm);
  const structName = coinType.split('::').pop() ?? 'COIN';
  return {
    coinType: coinType.trim(),
    normalizedType: norm,
    symbol: seed?.symbol ?? structName,
    name: seed?.name ?? structName,
    decimals: seed?.decimals ?? 9,
    description: '',
    iconUrl: '',
    supplyRaw: '0',
    resolvedFrom: seed ? 'seed' : 'fallback',
    cachedAtMs: Date.now(),
  };
}

export async function getCoinMetadataLive(
  coinType: string,
  network: SuiNetwork = 'mainnet',
): Promise<ResolvedCoinMetadata> {
  const clean = coinType.trim();
  const key = `${network}:${normalizeCoinTypeLookupKey(clean)}`;
  const hit = metaCache.get(key);
  if (hit && isCacheFresh(hit)) {
    return hit;
  }

  const inflight = inFlight.get(key);
  if (inflight) return inflight;

  const task = (async (): Promise<ResolvedCoinMetadata> => {
    if (persistenceAdapter) {
      try {
        const persisted = await persistenceAdapter.get(key);
        if (persisted && Date.now() - persisted.cachedAtMs < META_TTL_MS && persisted.resolvedFrom === 'graphql_live') {
          metaCache.set(key, persisted);
          return persisted;
        }
      } catch {
        // ignore persistence read errors
      }
    }

    try {
      const res = await sharedSuiTransport.graphql<{
        coinMetadata?: {
          name?: string;
          symbol?: string;
          decimals?: number;
          description?: string;
          iconUrl?: string;
          supply?: string;
        } | null;
      }>(
        network,
        `query CoinMeta($ct: String!) {
          coinMetadata(coinType: $ct) {
            name
            symbol
            decimals
            description
            iconUrl
            supply
          }
        }`,
        { ct: clean },
        { timeoutMs: 6500, maxRetries: 1 },
      );

      const raw = res.data?.coinMetadata;
      if (raw && typeof raw.decimals === 'number') {
        const record: ResolvedCoinMetadata = {
          coinType: clean,
          normalizedType: normalizeCoinTypeLookupKey(clean),
          symbol: raw.symbol || (clean.split('::').pop() ?? 'COIN'),
          name: raw.name || raw.symbol || 'Coin',
          decimals: raw.decimals,
          description: raw.description ?? '',
          iconUrl: raw.iconUrl ?? '',
          supplyRaw: raw.supply ?? '0',
          resolvedFrom: 'graphql_live',
          cachedAtMs: Date.now(),
        };
        metaCache.set(key, record);
        void persistenceAdapter?.set(key, record).catch(() => {});
        return record;
      }
    } catch {
      // fall through cleanly to deterministic seed/fallback
    }

    const fb = buildFallbackMeta(clean);
    metaCache.set(key, fb);
    return fb;
  })();

  inFlight.set(key, task);
  try {
    return await task;
  } finally {
    inFlight.delete(key);
  }
}

/**
 * Batch-resolves `coinMetadata` for up to 100 distinct coin types in chunked GraphQL alias queries.
 */
export async function getManyCoinMetadataLive(
  coinTypes: readonly string[],
  network: SuiNetwork = 'mainnet',
): Promise<Map<string, ResolvedCoinMetadata>> {
  const out = new Map<string, ResolvedCoinMetadata>();
  const unique = Array.from(new Set(coinTypes.map((c) => c.trim()).filter(Boolean)));
  const missing: string[] = [];
  const now = Date.now();

  for (const ct of unique) {
    const norm = normalizeCoinTypeLookupKey(ct);
    const cacheKey = `${network}:${norm}`;
    const hit = metaCache.get(cacheKey);
    if (hit && now - hit.cachedAtMs < META_TTL_MS && hit.resolvedFrom === 'graphql_live') {
      out.set(norm, hit);
    } else {
      missing.push(ct);
    }
  }

  // Sui Mainnet GraphQL hits RESOURCE_EXHAUSTED around n>=7 when `supply` is requested per alias.
  // Use chunks of 5 across 3 concurrent requests and retry any dropped/error slots individually.
  const CHUNK_SIZE = 5;
  const chunks: string[][] = [];
  for (let offset = 0; offset < missing.length; offset += CHUNK_SIZE) {
    chunks.push(missing.slice(offset, offset + CHUNK_SIZE));
  }

  await mapWithConcurrency(chunks, 3, async (chunk) => {
    const varsDecl = chunk.map((_, i) => `$t${i}: String!`).join(', ');
    const body = chunk
      .map((_, i) => `m${i}: coinMetadata(coinType: $t${i}) { name symbol decimals description iconUrl supply }`)
      .join('\n');
    const vars: Record<string, unknown> = {};
    chunk.forEach((ct, i) => {
      vars[`t${i}`] = ct;
    });

    const retryIndividually: string[] = [];
    try {
      const res = await sharedSuiTransport.graphql<
        Record<
          string,
          {
            name?: string;
            symbol?: string;
            decimals?: number;
            description?: string;
            iconUrl?: string;
            supply?: string;
          } | null
        >
      >(network, `query BatchCoinMeta(${varsDecl}) { ${body} }`, vars, { timeoutMs: 7500, maxRetries: 1 });
      const hadPartialErrors = Boolean(res.errors?.length);

      chunk.forEach((ct, i) => {
        const raw = res.data?.[`m${i}`];
        const norm = normalizeCoinTypeLookupKey(ct);
        if (raw && typeof raw.decimals === 'number') {
          const rec: ResolvedCoinMetadata = {
            coinType: ct,
            normalizedType: norm,
            symbol: raw.symbol || (ct.split('::').pop() ?? 'COIN'),
            name: raw.name || raw.symbol || 'Coin',
            decimals: raw.decimals,
            description: raw.description ?? '',
            iconUrl: raw.iconUrl ?? '',
            supplyRaw: raw.supply ?? '0',
            resolvedFrom: 'graphql_live',
            cachedAtMs: Date.now(),
          };
          metaCache.set(`${network}:${norm}`, rec);
          out.set(norm, rec);
          void persistenceAdapter?.set(`${network}:${norm}`, rec).catch(() => {});
        } else if (hadPartialErrors) {
          retryIndividually.push(ct);
        } else {
          const fb = buildFallbackMeta(ct);
          metaCache.set(`${network}:${norm}`, fb);
          out.set(norm, fb);
        }
      });
    } catch {
      retryIndividually.push(...chunk);
    }

    if (retryIndividually.length > 0) {
      await mapWithConcurrency(retryIndividually, 2, async (ct) => {
        const single = await getCoinMetadataLive(ct, network);
        out.set(single.normalizedType, single);
      });
    }
  });

  return out;
}

export async function resolveCoinDecimals(coinType: string, network: SuiNetwork = 'mainnet'): Promise<number> {
  const meta = await getCoinMetadataLive(coinType, network);
  return meta.decimals;
}

export function clearCoinMetadataCache(): void {
  metaCache.clear();
}
