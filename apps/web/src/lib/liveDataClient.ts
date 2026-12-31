/**
 * Direct-from-Browser Live Sui, Multi-DEX, DeepBook & Walrus Testnet Client (`liveDataClient.ts`).
 *
 * Works **directly from `loficitadel.tgbakash64.workers.dev`** AND locally with **zero required
 * localhost backend** and **zero paid API keys**, because every endpoint below is official,
 * public, free, and returns `Access-Control-Allow-Origin: *`:
 *   - Sui GraphQL Mainnet & Testnet (`graphql.{mainnet,testnet}.sui.io/graphql`)
 *   - Cetus Aggregator v3 (`api-sui.cetus.zone/router_v3/find_routes?v=1010400`)
 *   - Aftermath Finance Smart-Order Router (`aftermath.finance/api/router/trade-route`)
 *   - DeepBook v3 Indexer (`deepbook-indexer.mainnet.mystenlabs.com`)
 *   - Walrus Testnet Publishers/Aggregators (`nodes.guru` -> `walrus.space` fallback)
 */
import {
  analyzeUnsignedTxBlastRadius,
  auditWebsiteUrlViaEdge,
  auditNormalizedMovePackage,
  fetchAddressExposureLive,
  fetchDeepBookOrderbookLive,
  fetchDeepBookPoolsLive,
  fetchDexScreenerBatchLive,
  fetchDexScreenerTokenLive,
  fetchGeckoTerminalPoolsLive,
  fetchGeckoTopVolumePoolsLive,
  fetchGeckoRealInflowLeaderboardLive,
  fetchPoolInflowBatchLive,
  fetchPoolTapeAndWashAnalysisLive,
  fetchRecentActiveDexScreenerSuiPairs,
  isSpoofedLiquidityPool,
  parseScallopMarketRisk,
  fetchFoundationTreasuryLive,
  inspectDirectOnChainPoolsLive,
  type DirectPoolXrayReport,
  type GeckoScreenerTokenRow,
  type NormalizedScallopPoolRisk,
  type PoolTradesInflowSnapshot,
  type RealInflowLeaderboardResult,
  type PoolTapeForensicsReport,
  type PresignFirewallReport,
  type ScallopMarketSnapshot,
  fetchMultiDexRoutesLive,
  fetchNormalizedPackageLive,
  inspectCoinHoldersAndLpLive,
  inspectTxDigestLive,
  runDeepCoinSecurityAuditLive,
  scanWalletHotCapsLive,
  streamWalletRebatesLive,
  scanWebsiteUrlSafety,
  searchDexScreenerSuiTokens,
  searchUniqueSuiTokensLive,
  type DeduplicatedDexTokenMatch,
  type DeepCoinSecurityReport,
  type DexScreenerPoolInfo,
  type DexScreenerTokenSummary,
  type DexTokenSpec,
  type LiveAddressExposure,
  type LiveDexQuote,
  type LiveFoundationSummary,
  type LiveHolderAndLpReport,
  type MultiDexComparisonResult,
  type SuiNetwork,
  type TxForensicReport,
  type UrlSafetyReport,
  type WalletHygieneReport,
  type WalletRebateReport,
} from '@lofi-citadel/sui-engine';
import type { L2BookSnapshot, MoveCapabilityAudit } from '@lofi-citadel/shared-types';
import { sha256HexAsync } from '@lofi-citadel/pqc-core';

export interface LiveDirectPackageAudit {
  live: boolean;
  dataOrigin: 'LIVE_MAINNET' | 'LIVE_TESTNET' | 'LOCAL_SANDBOX';
  moduleCount: number;
  latencyMs: number;
  audit?: MoveCapabilityAudit;
  error?: string;
}

export interface LiveDirectExposureResult {
  live: boolean;
  dataOrigin: 'LIVE_MAINNET' | 'LIVE_TESTNET' | 'LOCAL_SANDBOX';
  exposure?: LiveAddressExposure;
  error?: string;
}

export interface LiveDirectFoundationResult {
  live: boolean;
  dataOrigin: 'LIVE_MAINNET' | 'LIVE_TESTNET' | 'LOCAL_SANDBOX';
  summary?: LiveFoundationSummary;
  error?: string;
}

export interface LiveDirectBookResult {
  live: boolean;
  dataOrigin: 'LIVE_MAINNET' | 'LIVE_TESTNET' | 'LOCAL_SANDBOX';
  book?: L2BookSnapshot;
  imbalanceRatio?: number;
  whaleWalls?: number;
  anomalyDetected?: boolean;
  error?: string;
}

export interface LiveDirectWalrusUpload {
  live: boolean;
  blobId?: string;
  objectId?: string;
  endEpoch?: number;
  sizeBytes?: number;
  sha256?: string;
  operatorUrl?: string;
  error?: string;
}

export interface LiveDirectWalrusFetch {
  live: boolean;
  sha256?: string;
  sizeBytes?: number;
  previewText?: string;
  operatorUrl?: string;
  error?: string;
}

const WALRUS_TESTNET_PUBLISHERS = [
  'https://walrus-testnet-publisher.nodes.guru',
  'https://publisher.walrus-testnet.walrus.space',
] as const;

const WALRUS_TESTNET_AGGREGATORS = [
  'https://walrus-testnet-aggregator.nodes.guru',
  'https://aggregator.walrus-testnet.walrus.space',
] as const;

export async function auditPackageDirect(
  packageId: string,
  network: SuiNetwork,
): Promise<LiveDirectPackageAudit> {
  try {
    const fetched = await fetchNormalizedPackageLive(packageId, network);
    const audit = auditNormalizedMovePackage(fetched.input);
    return {
      live: true,
      dataOrigin: network === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET',
      moduleCount: fetched.rawModuleCount,
      latencyMs: fetched.latencyMs,
      audit,
    };
  } catch (err) {
    return {
      live: false,
      dataOrigin: 'LOCAL_SANDBOX',
      moduleCount: 0,
      latencyMs: 0,
      error: err instanceof Error ? err.message : 'Sui GraphQL unreachable',
    };
  }
}

export async function scanExposureDirect(
  address: string,
  network: SuiNetwork,
): Promise<LiveDirectExposureResult> {
  try {
    const exposure = await fetchAddressExposureLive(address, network);
    return {
      live: true,
      dataOrigin: network === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET',
      exposure,
    };
  } catch (err) {
    return {
      live: false,
      dataOrigin: 'LOCAL_SANDBOX',
      error: err instanceof Error ? err.message : 'Sui GraphQL unreachable',
    };
  }
}

export async function fetchFoundationDirect(network: SuiNetwork): Promise<LiveDirectFoundationResult> {
  try {
    const summary = await fetchFoundationTreasuryLive(network);
    return {
      live: true,
      dataOrigin: network === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET',
      summary,
    };
  } catch (err) {
    return {
      live: false,
      dataOrigin: 'LOCAL_SANDBOX',
      error: err instanceof Error ? err.message : 'Sui GraphQL unreachable',
    };
  }
}

export async function fetchDeepBookDirect(
  poolKey: string,
  network: SuiNetwork,
): Promise<LiveDirectBookResult> {
  try {
    const book = await fetchDeepBookOrderbookLive(poolKey, network);
    const bidSum = book.bidDepthNotional;
    const askSum = book.askDepthNotional;
    const imbalanceRatio = Number((bidSum / Math.max(askSum, 1e-9)).toFixed(2));
    const whaleWalls = [...book.bids, ...book.asks].filter((l) => l.isWhaleWall).length;
    const anomalyDetected = imbalanceRatio > 2.4 || imbalanceRatio < 0.42 || book.spreadBps > 80;
    return {
      live: true,
      dataOrigin: network === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET',
      book,
      imbalanceRatio,
      whaleWalls,
      anomalyDetected,
    };
  } catch (err) {
    return {
      live: false,
      dataOrigin: 'LOCAL_SANDBOX',
      error: err instanceof Error ? err.message : 'DeepBook indexer unavailable',
    };
  }
}

const SUI_USD_CACHE_TTL_MS = 20_000;
let suiUsdPriceCache: { at: number; value: { price: number; live: boolean; source?: string } } | null = null;
let suiUsdPriceInflight: Promise<{ price: number; live: boolean; source?: string }> | null = null;

export async function fetchLiveSuiUsdPrice(): Promise<{ price: number; live: boolean; source?: string }> {
  if (suiUsdPriceCache && Date.now() - suiUsdPriceCache.at < SUI_USD_CACHE_TTL_MS) {
    return suiUsdPriceCache.value;
  }
  if (suiUsdPriceInflight) return suiUsdPriceInflight;

  const runner = (async (): Promise<{ price: number; live: boolean; source?: string }> => {
    try {
      const book = await fetchDeepBookOrderbookLive('SUI_USDC', 'mainnet', 4500);
      if (book.midPrice > 0.01 && book.midPrice < 1000) {
        return { price: Number(book.midPrice.toFixed(4)), live: true, source: 'deepbook' };
      }
    } catch {
      // Fallback chain below
    }
    if (typeof window !== 'undefined') {
      try {
        const edgeRes = await fetch('/api/edge/market/prices?coins=0x2::sui::SUI', {
          signal: AbortSignal.timeout(4000),
        });
        if (edgeRes.ok) {
          const j = (await edgeRes.json()) as { prices?: Record<string, { priceUsd?: number; source?: string }> };
          const entry = Object.values(j.prices ?? {})[0];
          if (entry?.priceUsd && entry.priceUsd > 0.01 && entry.priceUsd < 1000) {
            return { price: Number(entry.priceUsd.toFixed(4)), live: true, source: entry.source ?? 'edge' };
          }
        }
      } catch {
        // Static preview fallback below
      }
    }
    try {
      const ds = await fetchDexScreenerTokenLive('0x2::sui::SUI');
      if (ds?.found && ds.priceUsd > 0.01 && ds.priceUsd < 1000) {
        return { price: Number(ds.priceUsd.toFixed(4)), live: true, source: 'dexscreener' };
      }
    } catch {
      // Fallback to Coinbase spot
    }
    try {
      const cb = await fetch('https://api.coinbase.com/v2/prices/SUI-USD/spot', {
        signal: AbortSignal.timeout(4000),
      });
      if (cb.ok) {
        const j = (await cb.json()) as { data?: { amount?: string } };
        const px = Number(j.data?.amount);
        if (Number.isFinite(px) && px > 0.01 && px < 1000) {
          return { price: Number(px.toFixed(4)), live: true, source: 'coinbase' };
        }
      }
    } catch {
      // Fallback to CoinGecko simple price
    }
    try {
      const cg = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=sui&vs_currencies=usd', {
        signal: AbortSignal.timeout(4000),
      });
      if (cg.ok) {
        const j = (await cg.json()) as { sui?: { usd?: number } };
        const px = Number(j.sui?.usd);
        if (Number.isFinite(px) && px > 0.01 && px < 1000) {
          return { price: Number(px.toFixed(4)), live: true, source: 'coingecko' };
        }
      }
    } catch {
      // Never invent a hardcoded SUI fallback price!
    }
    return { price: 0, live: false };
  })();

  suiUsdPriceInflight = runner
    .then((res) => {
      if (res.live) suiUsdPriceCache = { at: Date.now(), value: res };
      return res;
    })
    .finally(() => {
      suiUsdPriceInflight = null;
    });

  return suiUsdPriceInflight;
}

/**
 * Fetches live USD marks keyed by canonical normalized 64-hex coinType for
 * `resolveQuoteUsdPriceHint` (so depegged stablecoins like suiUSDe/BUCK/AUSD use
 * live market marks instead of a $1.00 par fallback).
 */
export async function fetchLiveCoinUsdPrices(
  coinTypes: readonly string[],
  signal?: AbortSignal,
): Promise<Record<string, number>> {
  const clean = Array.from(
    new Set(
      coinTypes
        .map((c) => c.trim())
        .filter((c) => /^0[xX][0-9a-fA-F]{1,64}::[A-Za-z_][A-Za-z0-9_]*::[A-Za-z_][A-Za-z0-9_]*$/.test(c)),
    ),
  ).slice(0, 30);
  if (clean.length === 0) return {};

  const normKey = (ct: string): string => {
    const parts = ct.trim().split('::');
    if (parts.length !== 3) return '';
    const hex = parts[0]!.replace(/^0[xX]/, '').toLowerCase().padStart(64, '0');
    return `0x${hex}::${parts[1]!.toLowerCase()}::${parts[2]!.toLowerCase()}`;
  };

  if (typeof window !== 'undefined') {
    try {
      const qs = encodeURIComponent(clean.join(',')).replace(/%2C/g, ',');
      const res = await fetch(`/api/edge/market/prices?coins=${qs}`, {
        signal: signal ?? AbortSignal.timeout(5000),
      });
      if (res.ok) {
        const j = (await res.json()) as {
          prices?: Record<string, { priceUsd?: number }>;
        };
        const out: Record<string, number> = {};
        for (const [k, v] of Object.entries(j.prices ?? {})) {
          const nk = normKey(k);
          const px = Number(v?.priceUsd ?? 0);
          if (nk && Number.isFinite(px) && px > 0) out[nk] = px;
        }
        if (Object.keys(out).length > 0) return out;
      }
    } catch {
      // Static preview / Edge unreachable -> direct DefiLlama fallback below
    }
  }

  try {
    const keys = clean.map((c) => `sui:${c}`).join(',');
    const res = await fetch(`https://coins.llama.fi/prices/current/${keys}`, {
      signal: signal ?? AbortSignal.timeout(5000),
    });
    if (res.ok) {
      const j = (await res.json()) as { coins?: Record<string, { price?: number; timestamp?: number }> };
      const nowSec = Math.floor(Date.now() / 1000);
      const out: Record<string, number> = {};
      for (const [k, v] of Object.entries(j.coins ?? {})) {
        const px = Number(v?.price ?? 0);
        const ts = Number(v?.timestamp ?? 0);
        if (Number.isFinite(px) && px > 0 && ts > 0 && nowSec - ts <= 14_400) {
          const nk = normKey(k.replace(/^sui:/i, ''));
          if (nk) out[nk] = px;
        }
      }
      return out;
    }
  } catch {
    // Return empty map honestly (never invent $1.00!)
  }
  return {};
}

export async function fetchMultiDexDirect(params: {
  from: DexTokenSpec;
  to: DexTokenSpec;
  amountIn: number;
  signal?: AbortSignal;
  aggregatorsOnly?: boolean;
  onQuote?: (quote: LiveDexQuote, partial: MultiDexComparisonResult) => void;
}): Promise<MultiDexComparisonResult> {
  return fetchMultiDexRoutesLive({
    from: params.from,
    to: params.to,
    amountIn: params.amountIn,
    timeoutMs: 9000,
    signal: params.signal,
    aggregatorsOnly: params.aggregatorsOnly,
    onQuote: params.onQuote,
  });
}

export async function fetchDexScreenerTokenDirect(
  coinType: string,
  options?: { signal?: AbortSignal },
): Promise<DexScreenerTokenSummary | null> {
  try {
    return await fetchDexScreenerTokenLive(coinType, options);
  } catch {
    return null;
  }
}

export async function fetchDexScreenerBatchDirect(
  coinTypes: readonly string[],
  options?: { signal?: AbortSignal },
): Promise<Map<string, DexScreenerTokenSummary>> {
  try {
    return await fetchDexScreenerBatchLive(coinTypes, options);
  } catch {
    return new Map();
  }
}

export async function searchDexScreenerDirect(
  query: string,
  options?: { signal?: AbortSignal },
): Promise<DexScreenerPoolInfo[]> {
  try {
    return await searchDexScreenerSuiTokens(query, options);
  } catch {
    return [];
  }
}

export async function searchUniqueSuiTokensDirect(
  query: string,
  options?: { signal?: AbortSignal },
): Promise<DeduplicatedDexTokenMatch[]> {
  try {
    return await searchUniqueSuiTokensLive(query, options);
  } catch {
    return [];
  }
}

export async function fetchGeckoScreenerDirect(
  feed: 'trending_pools' | 'new_pools' | 'top_volume',
  options?: { signal?: AbortSignal },
): Promise<GeckoScreenerTokenRow[]> {
  try {
    return await fetchGeckoTerminalPoolsLive(feed, options);
  } catch {
    return [];
  }
}

export async function fetchGeckoTopVolumeDirect(options?: {
  signal?: AbortSignal;
}): Promise<GeckoScreenerTokenRow[]> {
  try {
    return await fetchGeckoTopVolumePoolsLive(options);
  } catch {
    return [];
  }
}

export async function fetchGeckoRealInflowDirect(options?: {
  maxPools?: number;
  signal?: AbortSignal;
}): Promise<RealInflowLeaderboardResult> {
  try {
    return await fetchGeckoRealInflowLeaderboardLive(options);
  } catch {
    return { rows: [], rateLimited: false, fetchedAtMs: Date.now() };
  }
}

export async function fetchPoolTapeDirect(
  poolAddress: string,
  options?: { coinType?: string; signal?: AbortSignal },
): Promise<PoolTapeForensicsReport | null> {
  try {
    return await fetchPoolTapeAndWashAnalysisLive(poolAddress, options);
  } catch {
    return null;
  }
}

export async function inspectDirectPoolsDirect(params: {
  coinType: string;
  decimals: number;
  suiUsd: number;
  network?: SuiNetwork;
}): Promise<DirectPoolXrayReport | null> {
  try {
    return await inspectDirectOnChainPoolsLive(params);
  } catch {
    return null;
  }
}

export async function simulatePresignFirewallDirect(params: {
  txBytesBase64: string;
  network?: SuiNetwork;
  expectedSender?: string | null;
}): Promise<PresignFirewallReport> {
  return analyzeUnsignedTxBlastRadius(params);
}

export async function fetchDeepBookPoolsDirect(
  network: SuiNetwork = 'mainnet',
): Promise<Array<{ pool_name: string; pool_id: string }>> {
  try {
    return await fetchDeepBookPoolsLive(network, 6500);
  } catch {
    return [];
  }
}

export async function publishWalrusBlobDirect(
  bytes: Uint8Array,
  contentType = 'application/octet-stream',
  epochs = 1,
): Promise<LiveDirectWalrusUpload> {
  if (bytes.byteLength === 0 || bytes.byteLength > 256 * 1024) {
    return { live: false, error: 'Payload must be between 1 byte and 256 KB.' };
  }
  const sha = await sha256HexAsync(bytes);
  let lastError = 'No Walrus Testnet publisher reachable';
  for (const base of WALRUS_TESTNET_PUBLISHERS) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 9000);
    try {
      const bodyBuffer = bytes.slice().buffer as ArrayBuffer;
      const res = await fetch(`${base}/v1/blobs?epochs=${Math.max(1, Math.min(5, epochs))}`, {
        method: 'PUT',
        headers: { 'Content-Type': contentType },
        body: new Blob([bodyBuffer], { type: contentType }),
        signal: controller.signal,
      });
      if (!res.ok) {
        lastError = `${base} HTTP ${res.status}`;
        continue;
      }
      const data = (await res.json()) as {
        newlyCreated?: { blobObject?: { id?: string; blobId?: string; storage?: { endEpoch?: number }; size?: number } };
        alreadyCertified?: { blobId?: string; endEpoch?: number };
      };
      const blobId = data.newlyCreated?.blobObject?.blobId ?? data.alreadyCertified?.blobId;
      if (!blobId) {
        lastError = `${base} missing blobId`;
        continue;
      }
      return {
        live: true,
        blobId,
        objectId: data.newlyCreated?.blobObject?.id,
        endEpoch: data.newlyCreated?.blobObject?.storage?.endEpoch ?? data.alreadyCertified?.endEpoch,
        sizeBytes: bytes.byteLength,
        sha256: sha,
        operatorUrl: base,
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : `${base} failed`;
    } finally {
      window.clearTimeout(timer);
    }
  }
  return { live: false, error: lastError };
}

export async function runDeepCoinScanDirect(
  target: string,
  network: SuiNetwork,
): Promise<{ live: boolean; dataOrigin: 'LIVE_MAINNET' | 'LIVE_TESTNET' | 'LOCAL_SANDBOX'; report: DeepCoinSecurityReport }> {
  const report = await runDeepCoinSecurityAuditLive(target, network);
  return {
    live: report.live,
    dataOrigin: report.live ? (network === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET') : 'LOCAL_SANDBOX',
    report,
  };
}

export async function inspectHoldersAndLpDirect(params: {
  coinType: string;
  decimals: number;
  deployerAddress?: string | null;
  network?: SuiNetwork;
  dexMarket?: DexScreenerTokenSummary | null;
  verifiedPools?: ReadonlyArray<{
    poolId: string;
    dex: string;
    coinType?: string | null;
    verifiedOnChain: boolean;
    lpPositionCount?: number | null;
    quoteReserveUsd?: number | null;
    isPaused?: boolean;
  }>;
}): Promise<LiveHolderAndLpReport> {
  return inspectCoinHoldersAndLpLive(params);
}

export async function fetchPoolInflowBatchDirect(
  poolAddresses: readonly (string | { poolAddress: string; coinType?: string; symbol?: string })[],
  options?: { signal?: AbortSignal; spacingMs?: number; onResolved?: (snap: PoolTradesInflowSnapshot) => void },
): Promise<Map<string, PoolTradesInflowSnapshot>> {
  return fetchPoolInflowBatchLive(poolAddresses, options);
}

export async function fetchRecentDexScreenerSuiPairsDirect(options?: {
  signal?: AbortSignal;
  maxAgeHours?: number;
}): Promise<DexScreenerPoolInfo[]> {
  return fetchRecentActiveDexScreenerSuiPairs(options);
}

export { isSpoofedLiquidityPool, parseScallopMarketRisk };
export type { PoolTradesInflowSnapshot, NormalizedScallopPoolRisk, ScallopMarketSnapshot };

export async function scanWalletHotCapsDirect(
  address: string,
  network: SuiNetwork,
): Promise<{ live: boolean; dataOrigin: 'LIVE_MAINNET' | 'LIVE_TESTNET' | 'LOCAL_SANDBOX'; report: WalletHygieneReport }> {
  const report = await scanWalletHotCapsLive(address, network);
  return {
    live: report.live,
    dataOrigin: report.live ? (network === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET') : 'LOCAL_SANDBOX',
    report,
  };
}

export async function scanWalletRebatesDirect(
  address: string,
  network: SuiNetwork,
  options?: { maxPages?: number; signal?: AbortSignal; onProgress?: (scanned: number, page: number) => void },
): Promise<{ live: boolean; dataOrigin: 'LIVE_MAINNET' | 'LIVE_TESTNET' | 'LOCAL_SANDBOX'; report: WalletRebateReport }> {
  const report = await streamWalletRebatesLive(address, network, {
    maxPages: options?.maxPages ?? 40,
    signal: options?.signal,
    onProgress: (p) => options?.onProgress?.(p.scannedObjects, p.page),
  });
  return {
    live: report.live,
    dataOrigin: report.live ? (network === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET') : 'LOCAL_SANDBOX',
    report,
  };
}

export async function inspectTxDigestDirect(
  digest: string,
  network: SuiNetwork,
): Promise<{ live: boolean; dataOrigin: 'LIVE_MAINNET' | 'LIVE_TESTNET' | 'LOCAL_SANDBOX'; report: TxForensicReport }> {
  const report = await inspectTxDigestLive(digest, network);
  return {
    live: report.live,
    dataOrigin: report.live ? (network === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET') : 'LOCAL_SANDBOX',
    report,
  };
}

export function scanWebsiteUrlDirect(rawUrl: string): UrlSafetyReport {
  return scanWebsiteUrlSafety(rawUrl);
}

export async function auditWebsiteUrlDirect(rawUrl: string, signal?: AbortSignal): Promise<UrlSafetyReport> {
  return auditWebsiteUrlViaEdge(rawUrl, { signal });
}

const MAX_WALRUS_FETCH_BYTES = 2 * 1024 * 1024; // 2 MB browser safety cap

export async function fetchWalrusBlobDirect(blobId: string): Promise<LiveDirectWalrusFetch> {
  const safeId = blobId.trim();
  if (!safeId || safeId.length < 10) return { live: false, error: 'Invalid Blob ID.' };
  let lastError = 'Blob not found on public aggregators';
  for (const base of WALRUS_TESTNET_AGGREGATORS) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`${base}/v1/blobs/${encodeURIComponent(safeId)}`, {
        method: 'GET',
        signal: controller.signal,
      });
      if (!res.ok) {
        lastError = `${base} HTTP ${res.status}`;
        continue;
      }
      const contentLen = Number(res.headers.get('content-length') ?? '0');
      if (Number.isFinite(contentLen) && contentLen > MAX_WALRUS_FETCH_BYTES) {
        return { live: false, error: `Blob exceeds ${MAX_WALRUS_FETCH_BYTES / (1024 * 1024)} MB browser safety limit.` };
      }
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.byteLength > MAX_WALRUS_FETCH_BYTES) {
        return { live: false, error: `Blob exceeds ${MAX_WALRUS_FETCH_BYTES / (1024 * 1024)} MB browser safety limit.` };
      }
      const sha = await sha256HexAsync(buf);
      const preview = new TextDecoder().decode(buf.slice(0, 180));
      return {
        live: true,
        sha256: sha,
        sizeBytes: buf.byteLength,
        previewText: preview,
        operatorUrl: base,
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : `${base} failed`;
    } finally {
      window.clearTimeout(timer);
    }
  }
  return { live: false, error: lastError };
}
