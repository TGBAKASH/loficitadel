import React from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import {
  SUPPORTED_SWAP_TOKENS,
  buildOfficialDexSwapUrl,
  formatTokenPriceUsd,
  formatUsdCompact,
  getCoinMetadataLive,
  type DexTokenSpec,
  type OhlcvCandle,
} from '@lofi-citadel/sui-engine';
import { TokenAvatar } from '../../components/TokenAvatar';
import {
  TradesAndCandlesCanvas,
  type CandleInterval,
} from '../../components/charts';
import {
  fetchDexScreenerTokenDirect,
  fetchLiveSuiUsdPrice,
  fetchMultiDexDirect,
  inspectDirectPoolsDirect,
} from '../../lib/liveDataClient';

interface DepthTierRow {
  usdSize: number;
  amountInBase: number;
  buyOutTokens: number;
  buyEffUsd: number;
  buyImpactPct: number;
  buyVenue: string;
  buyOk: boolean;
  sellOutUsd: number;
  sellEffUsd: number;
  sellImpactPct: number;
  sellVenue: string;
  sellOk: boolean;
}

interface AmmTradeRow {
  txHash: string;
  side: 'buy' | 'sell';
  priceUsd: number;
  volumeUsd: number;
  timestampIso: string;
}

const NOTIONAL_TIERS = [50, 250, 1000, 5000] as const;

function formatAgeShort(iso?: string | null): string | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts) || ts <= 0) return null;
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 60) return `${sec}s ago`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ago`;
}

export const AmmCoinDepthPanel: React.FC<{
  coin: DexTokenSpec;
  poolAddressHint?: string;
  iconUrl?: string;
}> = ({ coin, poolAddressHint, iconUrl }) => {
  const [busy, setBusy] = React.useState(false);
  const [interval, setInterval] = React.useState<CandleInterval>('1h');
  const [spotUsd, setSpotUsd] = React.useState(0);
  const [totalLiqUsd, setTotalLiqUsd] = React.useState(0);
  const [dexId, setDexId] = React.useState('cetus');
  const [activePool, setActivePool] = React.useState(poolAddressHint ?? '');
  const [tiers, setTiers] = React.useState<DepthTierRow[]>([]);
  const [candles, setCandles] = React.useState<OhlcvCandle[]>([]);
  const [candleSource, setCandleSource] = React.useState('AMM Candles (GeckoTerminal)');
  const [candleStatus, setCandleStatus] = React.useState<'idle' | 'ok' | 'stale' | 'rate_limited' | 'unindexed' | 'backup' | 'empty'>('idle');
  const [candleAsOfIso, setCandleAsOfIso] = React.useState<string | null>(null);
  const [trades, setTrades] = React.useState<AmmTradeRow[]>([]);
  const [tradesStatus, setTradesStatus] = React.useState<'idle' | 'ok' | 'stale' | 'unindexed' | 'rate_limited' | 'backup' | 'empty'>('idle');
  const [tradesAsOfIso, setTradesAsOfIso] = React.useState<string | null>(null);
  const [dexUnavailable, setDexUnavailable] = React.useState(false);
  const [tiersUnavailableMsg, setTiersUnavailableMsg] = React.useState<string | null>(null);
  const [directVaultSummary, setDirectVaultSummary] = React.useState<{
    poolCount: number;
    quoteCashUsd: number;
  } | null>(null);
  const [directVaultStatus, setDirectVaultStatus] = React.useState<'checking' | 'ready' | 'unverified_decimals' | 'unavailable'>('checking');
  const seqRef = React.useRef(0);

  const loadOhlcv = React.useCallback(async (poolAddr: string, coinType: string, tf: CandleInterval, seq: number) => {
    const tfMap: Record<CandleInterval, { path: string; agg: string }> = {
      '1m': { path: 'minute', agg: '1' },
      '5m': { path: 'minute', agg: '5' },
      '15m': { path: 'minute', agg: '15' },
      '1h': { path: 'hour', agg: '1' },
      '4h': { path: 'hour', agg: '4' },
      '1d': { path: 'day', agg: '1' },
    };
    const spec = tfMap[tf];
    type OhlcvPayload = {
      data?: { attributes?: { ohlcv_list?: number[][] } };
      unindexed?: boolean;
      status?: string;
      rateLimited?: boolean;
      stale?: boolean;
      asOfIso?: string | null;
      source?: string;
    };
    let rawJson: OhlcvPayload | null = null;
    let usedBackupDirect = false;
    let edgeBlockedRateLimit = false;
    try {
      const qs = poolAddr
        ? `poolAddress=${encodeURIComponent(poolAddr)}&tf=${tf}${coinType ? `&coinType=${encodeURIComponent(coinType)}` : ''}`
        : `coinType=${encodeURIComponent(coinType)}&tf=${tf}`;
      const edgeRes = await fetch(`/api/edge/market/pool-ohlcv?${qs}`);
      const hdrStale = edgeRes.headers.get('X-Glacier-Stale') === '1';
      const hdrAsOf = edgeRes.headers.get('X-Glacier-As-Of');
      if (edgeRes.status === 429) {
        edgeBlockedRateLimit = true;
        rawJson = { rateLimited: true };
      } else if (edgeRes.status === 404) {
        rawJson = { unindexed: true, status: 'UNINDEXED' };
      } else if (edgeRes.ok) {
        const body = (await edgeRes.json()) as OhlcvPayload;
        rawJson = {
          ...body,
          stale: hdrStale || Boolean(body.stale),
          asOfIso: hdrAsOf || body.asOfIso || null,
        };
      }
    } catch {
      // Static Vite dev without Worker falls through below
    }
    if (!rawJson && !edgeBlockedRateLimit && poolAddr) {
      try {
        const directRes = await fetch(
          `https://api.geckoterminal.com/api/v2/networks/sui-network/pools/${encodeURIComponent(poolAddr)}/ohlcv/${spec.path}?aggregate=${spec.agg}&limit=72`,
          { headers: { Accept: 'application/json;version=20230203' } },
        );
        usedBackupDirect = true;
        if (directRes.ok) {
          rawJson = (await directRes.json()) as OhlcvPayload;
        } else if (directRes.status === 404) {
          rawJson = { unindexed: true, status: 'UNINDEXED' };
        } else if (directRes.status === 429) {
          rawJson = { rateLimited: true };
        }
      } catch {
        // leave empty cleanly
      }
    }
    if (seqRef.current !== seq) return;
    const rows = rawJson?.data?.attributes?.ohlcv_list ?? [];
    const parsed: OhlcvCandle[] = rows
      .filter((r) => Array.isArray(r) && r.length >= 6)
      .map((r) => ({
        bucketStartMs: Number(r[0] ?? 0) * 1000,
        open: Number(r[1] ?? 0),
        high: Number(r[2] ?? 0),
        low: Number(r[3] ?? 0),
        close: Number(r[4] ?? 0),
        volumeBase: Number(r[5] ?? 0),
        buyVolumeBase: 0,
        sellVolumeBase: 0,
        tradeCount: 0,
      }))
      .sort((a, b) => a.bucketStartMs - b.bucketStartMs);
    setCandles(parsed);
    setCandleAsOfIso(rawJson?.asOfIso ?? null);
    if (parsed.length === 0) {
      if (rawJson?.rateLimited) {
        setCandleStatus('rate_limited');
        setCandleSource('Upstream feed throttled — click Refresh to reload');
      } else if (rawJson?.unindexed || rawJson?.status === 'UNINDEXED') {
        setCandleStatus('unindexed');
        setCandleSource('UNINDEXED — pool not tracked on GeckoTerminal');
      } else {
        setCandleStatus('empty');
        setCandleSource('No live AMM candles returned right now');
      }
    } else if (rawJson?.stale) {
      const age = formatAgeShort(rawJson.asOfIso);
      setCandleStatus('stale');
      setCandleSource(`Stale${age ? ` (cached ${age})` : ''} · AMM Candles (${tf})`);
    } else if (usedBackupDirect || rawJson?.source === 'backup' || rawJson?.source === 'defillama_chart' || rawJson?.source === 'gate_spot_backup' || rawJson?.source === 'sui_graphql_synthesized') {
      setCandleStatus('backup');
      const bkLabel =
        rawJson?.source === 'defillama_chart'
          ? 'DefiLlama Chart Backup'
          : rawJson?.source === 'gate_spot_backup'
            ? 'Gate.io Spot Backup'
            : rawJson?.source === 'sui_graphql_synthesized'
              ? 'Sui On-Chain Swaps Backup'
              : 'Backup source active';
      setCandleSource(`${bkLabel} · AMM Candles (${tf})`);
    } else {
      setCandleStatus('ok');
      setCandleSource(`Live AMM Candles (${tf} · Edge cached)`);
    }
  }, []);

  const loadAll = React.useCallback(async (targetInterval?: CandleInterval) => {
    const seq = ++seqRef.current;
    const tf = targetInterval ?? interval;
    setBusy(true);
    setTiers([]);
    setTiersUnavailableMsg(null);
    setDexUnavailable(false);
    setTrades([]);
    setTradesStatus('idle');
    setTradesAsOfIso(null);
    setCandleStatus('idle');
    setCandleAsOfIso(null);
    setDirectVaultSummary(null);
    setDirectVaultStatus('checking');
    try {
      const suiTok = SUPPORTED_SWAP_TOKENS.find((t) => t.symbol === 'SUI')!;
      const usdcTok = SUPPORTED_SWAP_TOKENS.find((t) => t.symbol === 'USDC')!;
      const isSui = coin.symbol.toUpperCase() === 'SUI';
      const quoteTok = isSui ? usdcTok : suiTok;

      const needsMeta = !coin.decimals || Boolean(coin.decimalsUnverified);
      const [dexInfo, suiPxRes, meta] = await Promise.all([
        fetchDexScreenerTokenDirect(coin.coinType).catch(() => null),
        fetchLiveSuiUsdPrice().catch(() => ({ live: false, price: 0 })),
        needsMeta ? getCoinMetadataLive(coin.coinType, 'mainnet').catch(() => null) : Promise.resolve(null),
      ]);
      if (seqRef.current !== seq) return;

      const metaVerified =
        meta !== null &&
        (meta.resolvedFrom === 'graphql_live' || meta.resolvedFrom === 'seed') &&
        Number.isInteger(meta.decimals) &&
        meta.decimals >= 0 &&
        meta.decimals <= 18;
      const decimalsVerified = !needsMeta || metaVerified;
      const resolvedDecimals = !needsMeta ? coin.decimals : metaVerified ? meta.decimals : 9;
      const baseTok: DexTokenSpec = {
        ...coin,
        decimals: resolvedDecimals,
        ...(decimalsVerified ? {} : { decimalsUnverified: true }),
      };
      const px = dexInfo?.found && dexInfo.priceUsd > 0 ? dexInfo.priceUsd : 0;
      const quoteUsd = isSui ? 1 : suiPxRes.live && suiPxRes.price > 0 ? suiPxRes.price : 0;
      const resolvedPool = poolAddressHint || dexInfo?.pools?.[0]?.pairAddress || '';
      setDexUnavailable(!dexInfo?.found);
      setSpotUsd(px);
      setTotalLiqUsd(dexInfo?.found && dexInfo.totalLiquidityUsd > 0 ? dexInfo.totalLiquidityUsd : 0);
      setDexId(dexInfo?.pools?.[0]?.dexId ?? 'unknown');
      setActivePool(resolvedPool);

      void loadOhlcv(resolvedPool, coin.coinType, tf, seq);

      // Direct Sui GraphQL Pool Vault X-Ray (only when token decimals are verified)
      if (!decimalsVerified) {
        setDirectVaultStatus('unverified_decimals');
      } else if (quoteUsd > 0) {
        void inspectDirectPoolsDirect({
          coinType: coin.coinType,
          decimals: resolvedDecimals,
          suiUsd: quoteUsd,
          network: 'mainnet',
        })
          .then((rep) => {
            if (seqRef.current !== seq) return;
            if (!rep || !rep.live) {
              setDirectVaultStatus('unavailable');
              return;
            }
            setDirectVaultSummary({
              poolCount: rep.pools.length,
              quoteCashUsd: rep.totalRealQuoteUsd,
            });
            setDirectVaultStatus('ready');
          })
          .catch(() => {
            if (seqRef.current === seq) setDirectVaultStatus('unavailable');
          });
      } else {
        setDirectVaultStatus('unavailable');
      }

      // Worker-cached executed trade tape (do NOT bypass Edge on HTTP 429!)
      if (resolvedPool && /^0x[0-9a-fA-F]{16,64}$/.test(resolvedPool)) {
        const cleanPool = resolvedPool.toLowerCase();
        const fetchTape = async () => {
          let trRes: Response | null = null;
          let usedBackupDirect = false;
          try {
            trRes = await fetch(
              `/api/edge/market/pool-trades?poolAddress=${encodeURIComponent(cleanPool)}${coin.coinType ? `&coinType=${encodeURIComponent(coin.coinType)}` : ''}`,
            );
          } catch {
            trRes = null;
          }
          if (trRes && trRes.status === 429) {
            if (seqRef.current === seq) setTradesStatus('rate_limited');
            return;
          }
          if (trRes && trRes.status === 404) {
            if (seqRef.current === seq) setTradesStatus('unindexed');
            return;
          }
          if (!trRes || !trRes.ok) {
            usedBackupDirect = true;
            trRes = await fetch(
              `https://api.geckoterminal.com/api/v2/networks/sui-network/pools/${encodeURIComponent(cleanPool)}/trades`,
              { headers: { Accept: 'application/json;version=20230203' } },
            ).catch(() => null);
          }
          if (!trRes) return;
          const hdrStale = trRes.headers.get('X-Glacier-Stale') === '1';
          const hdrAsOf = trRes.headers.get('X-Glacier-As-Of');
          if (!trRes.ok) {
            if (seqRef.current !== seq) return;
            if (trRes.status === 404) setTradesStatus('unindexed');
            else if (trRes.status === 429) setTradesStatus('rate_limited');
            return;
          }
          const j = (await trRes.json()) as {
            unindexed?: boolean;
            status?: string;
            rateLimited?: boolean;
            stale?: boolean;
            source?: string;
            asOfIso?: string | null;
            data?: Array<{
              attributes?: {
                tx_hash?: string;
                kind?: string;
                volume_in_usd?: string | number;
                price_to_in_usd?: string | number;
                price_from_in_usd?: string | number;
                block_timestamp?: string;
              };
            }>;
          };
          if (seqRef.current !== seq) return;
          if (j.rateLimited) {
            setTradesStatus('rate_limited');
            return;
          }
          if (j.unindexed || j.status === 'UNINDEXED') {
            setTradesStatus('unindexed');
            return;
          }
          const list = (j.data ?? []).slice(0, 18).map((item) => {
            const side: 'buy' | 'sell' = String(item.attributes?.kind ?? '').toLowerCase() === 'sell' ? 'sell' : 'buy';
            const rawPrice =
              side === 'buy'
                ? Number(item.attributes?.price_to_in_usd ?? 0)
                : Number(item.attributes?.price_from_in_usd ?? 0);
            const rawVol = Number(item.attributes?.volume_in_usd ?? 0);
            return {
              txHash: String(item.attributes?.tx_hash ?? ''),
              side,
              volumeUsd: Number.isFinite(rawVol) && rawVol > 0 ? rawVol : 0,
              priceUsd: Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : px,
              timestampIso: String(item.attributes?.block_timestamp ?? ''),
            };
          });
          setTrades(list);
          setTradesAsOfIso(hdrAsOf || j.asOfIso || null);
          if (list.length === 0) {
            setTradesStatus('empty');
          } else {
            // Honest fallback: synthesize session candles from live executed pool trades when OHLCV is unavailable/404/429
            const bucketMs = tf === '1m' ? 60_000 : tf === '5m' ? 300_000 : tf === '15m' ? 900_000 : tf === '4h' ? 14_400_000 : tf === '1d' ? 86_400_000 : 3_600_000;
            const buckets = new Map<
              number,
              {
                bucketStartMs: number;
                open: number;
                high: number;
                low: number;
                close: number;
                volumeBase: number;
                buyVolumeBase: number;
                sellVolumeBase: number;
                tradeCount: number;
              }
            >();
            for (const tr of list) {
              if (!(tr.priceUsd > 0)) continue;
              const ts = Date.parse(tr.timestampIso);
              if (!Number.isFinite(ts) || ts <= 0) continue;
              const bStart = Math.floor(ts / bucketMs) * bucketMs;
              const existing = buckets.get(bStart);
              if (!existing) {
                buckets.set(bStart, {
                  bucketStartMs: bStart,
                  open: tr.priceUsd,
                  high: tr.priceUsd,
                  low: tr.priceUsd,
                  close: tr.priceUsd,
                  volumeBase: tr.volumeUsd,
                  buyVolumeBase: tr.side === 'buy' ? tr.volumeUsd : 0,
                  sellVolumeBase: tr.side === 'sell' ? tr.volumeUsd : 0,
                  tradeCount: 1,
                });
              } else {
                existing.high = Math.max(existing.high, tr.priceUsd);
                existing.low = Math.min(existing.low, tr.priceUsd);
                existing.close = tr.priceUsd;
                existing.volumeBase += tr.volumeUsd;
                if (tr.side === 'buy') existing.buyVolumeBase += tr.volumeUsd;
                else existing.sellVolumeBase += tr.volumeUsd;
                existing.tradeCount += 1;
              }
            }
            const derived = Array.from(buckets.values()).sort((a, b) => a.bucketStartMs - b.bucketStartMs);
            if (derived.length > 0) {
              setCandles((prev) => {
                if (prev.length > 0) return prev;
                setCandleSource(`Built from last ${list.length} live trades (${tf})`);
                setCandleStatus(hdrStale || j.stale ? 'stale' : 'backup');
                return derived;
              });
            }
            if (hdrStale || j.stale) setTradesStatus('stale');
            else if (usedBackupDirect || j.source === 'sui_graphql_onchain') setTradesStatus('backup');
            else setTradesStatus('ok');
          }
        };
        void fetchTape();
      } else {
        setTradesStatus('unindexed');
      }

      // Live 4-size Buy & Sell AMM Depth Ladder — ALL 4 tiers fired in parallel
      if (px > 0 && quoteUsd > 0) {
        const rows = await Promise.all(
          NOTIONAL_TIERS.map(async (usdSize): Promise<DepthTierRow> => {
            const quoteIn = usdSize / quoteUsd;
            const baseIn = usdSize / px;
            const [buyQ, sellQ] = await Promise.all([
              fetchMultiDexDirect({ from: quoteTok, to: baseTok, amountIn: Number(quoteIn.toPrecision(6)) }).catch(() => null),
              fetchMultiDexDirect({ from: baseTok, to: quoteTok, amountIn: Number(baseIn.toPrecision(6)) }).catch(() => null),
            ]);
            const buyOut = buyQ?.live ? buyQ.bestAmountOut : 0;
            const buyEff = buyOut > 0 ? usdSize / buyOut : 0;
            const buyImpact = buyEff > 0 && px > 0 ? ((buyEff - px) / px) * 100 : 0;

            const sellOutUsd = sellQ?.live ? sellQ.bestAmountOut * quoteUsd : 0;
            const sellEff = baseIn > 0 && sellOutUsd > 0 ? sellOutUsd / baseIn : 0;
            const sellImpact = sellEff > 0 && px > 0 ? ((px - sellEff) / px) * 100 : 0;

            return {
              usdSize,
              amountInBase: baseIn,
              buyOutTokens: buyOut,
              buyEffUsd: buyEff,
              buyImpactPct: Number(buyImpact.toFixed(2)),
              buyVenue: buyQ?.bestVenue?.replace(' (Cetus v3)', '') ?? '—',
              buyOk: Boolean(buyQ?.live && buyOut > 0),
              sellOutUsd,
              sellEffUsd: sellEff,
              sellImpactPct: Number(sellImpact.toFixed(2)),
              sellVenue: sellQ?.bestVenue?.replace(' (Cetus v3)', '') ?? '—',
              sellOk: Boolean(sellQ?.live && sellOutUsd > 0),
            };
          }),
        );
        if (seqRef.current === seq) {
          setTiers(rows);
          if (rows.every((r) => !r.buyOk && !r.sellOk)) {
            setTiersUnavailableMsg('Live DEX routers did not return quotes right now (rate-limited or thin liquidity).');
          }
        }
      } else {
        setTiersUnavailableMsg('Spot price unavailable from DexScreener right now — skipping synthetic curve.');
      }
    } finally {
      if (seqRef.current === seq) setBusy(false);
    }
  }, [coin, poolAddressHint, interval, loadOhlcv]);

  React.useEffect(() => {
    void loadAll();
    return () => {
      seqRef.current += 1;
    };
  }, [coin.coinType, poolAddressHint]);

  const dexLink = buildOfficialDexSwapUrl(
    dexId === 'unknown' ? 'cetus' : dexId,
    SUPPORTED_SWAP_TOKENS[0]!.coinType,
    coin.coinType,
    { fromSymbol: 'SUI', toSymbol: coin.symbol },
  );

  return (
    <div className="space-y-4">
      <div
        className="flex flex-wrap items-center justify-between gap-3 rounded-lg p-3.5"
        style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}
      >
        <div className="flex items-center gap-3">
          <TokenAvatar symbol={coin.symbol} coinType={coin.coinType} iconUrl={iconUrl} size={30} />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <strong className="text-sm" style={{ color: 'var(--text-primary)' }}>{coin.symbol} / SUI</strong>
              <span
                className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
                style={{ background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--accent-line)' }}
              >
                Live AMM Depth Curve
              </span>
              {candleStatus === 'stale' && (
                <span className="rounded px-1.5 py-0.5 text-[10px] font-medium" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}>
                  Stale{formatAgeShort(candleAsOfIso) ? ` (cached ${formatAgeShort(candleAsOfIso)})` : ''}
                </span>
              )}
              {(candleStatus === 'rate_limited' || tradesStatus === 'rate_limited') && (
                <span className="rounded px-1.5 py-0.5 text-[10px] font-medium" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}>
                  Upstream feed throttled — click Refresh to reload
                </span>
              )}
              {candleStatus === 'unindexed' && (
                <span className="rounded px-1.5 py-0.5 text-[10px] font-medium" style={{ background: 'var(--surface)', color: 'var(--text-muted)', border: '1px solid var(--line)' }}>
                  UNINDEXED
                </span>
              )}
              {(candleStatus === 'backup' || tradesStatus === 'backup') && (
                <span className="rounded px-1.5 py-0.5 text-[10px] font-medium" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
                  Backup source active
                </span>
              )}
            </div>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Not listed on DeepBook CLOB — showing real live DEX execution depth, pool cash, candles &amp; trades.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void loadAll()}
            className="btn-secondary inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[11px]"
          >
            <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <a
            href={dexLink.url}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-primary inline-flex h-8 items-center gap-1 rounded-full px-3 text-[11px] font-medium"
          >
            Trade on {dexLink.label} <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-lg p-3" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
          <span className="block text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Spot Price</span>
          <strong className="tabular-mono text-sm" style={{ color: 'var(--text-primary)' }}>
            {spotUsd > 0 ? formatTokenPriceUsd(spotUsd) : '—'}
          </strong>
        </div>
        <div className="rounded-lg p-3" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
          <span className="block text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Total Pool Liquidity</span>
          <strong className="tabular-mono text-sm" style={{ color: 'var(--ok)' }}>
            {totalLiqUsd > 0 ? formatUsdCompact(totalLiqUsd) : '—'}
          </strong>
        </div>
        <div className="rounded-lg p-3" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
          <span className="block text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Direct Quote Cash</span>
          <strong className="tabular-mono text-sm" style={{ color: 'var(--accent)' }}>
            {directVaultSummary
              ? formatUsdCompact(directVaultSummary.quoteCashUsd)
              : directVaultStatus === 'unverified_decimals'
                ? 'Unverified dec.'
                : directVaultStatus === 'unavailable'
                  ? '—'
                  : 'Checking…'}
          </strong>
        </div>
        <div className="rounded-lg p-3" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
          <span className="block text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Primary Venue</span>
          <strong className="text-sm capitalize" style={{ color: dexId === 'unknown' ? 'var(--text-muted)' : 'var(--text-primary)' }}>
            {dexId === 'unknown' ? (dexUnavailable ? 'Unavailable' : '—') : dexId.replace(/-sui$/i, '')}
          </strong>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-lg p-3.5" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              Effective Buy / Sell Depth Ladder
            </span>
            <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Live 8-DEX quotes</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="tabular-mono text-[10px] uppercase" style={{ color: 'var(--text-muted)', borderBottom: '1px solid var(--line)' }}>
                  <th className="py-1.5 text-left">Size</th>
                  <th className="py-1.5 text-right">Buy Price</th>
                  <th className="py-1.5 text-right">Buy Impact</th>
                  <th className="py-1.5 text-right">Sell Cash Out</th>
                  <th className="py-1.5 text-right">Sell Impact</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--line)' }}>
                {busy && tiers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Measuring real buy &amp; sell execution curves…
                    </td>
                  </tr>
                ) : tiers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {tiersUnavailableMsg ?? 'No multi-size quote curve available right now.'}
                    </td>
                  </tr>
                ) : (
                  tiers.map((t) => (
                    <tr key={t.usdSize} className="tabular-mono">
                      <td className="py-2 font-medium" style={{ color: 'var(--text-primary)' }}>${t.usdSize.toLocaleString()}</td>
                      <td className="py-2 text-right" style={{ color: t.buyOk ? 'var(--ok)' : 'var(--text-muted)' }} title={t.buyOk ? `Best route: ${t.buyVenue}` : 'Unavailable'}>
                        {t.buyOk ? formatTokenPriceUsd(t.buyEffUsd) : '—'}
                      </td>
                      <td className="py-2 text-right" style={{ color: !t.buyOk ? 'var(--text-muted)' : t.buyImpactPct > 2 ? 'var(--danger)' : t.buyImpactPct > 0.7 ? 'var(--warn)' : 'var(--text-secondary)' }}>
                        {t.buyOk ? `${t.buyImpactPct >= 0 ? '+' : ''}${t.buyImpactPct}%` : '—'}
                      </td>
                      <td className="py-2 text-right" style={{ color: t.sellOk ? 'var(--danger)' : 'var(--text-muted)' }} title={t.sellOk ? `Best route: ${t.sellVenue}` : 'Unavailable'}>
                        {t.sellOk ? formatUsdCompact(t.sellOutUsd) : '—'}
                      </td>
                      <td className="py-2 text-right" style={{ color: !t.sellOk ? 'var(--text-muted)' : t.sellImpactPct > 2 ? 'var(--danger)' : t.sellImpactPct > 0.7 ? 'var(--warn)' : 'var(--text-secondary)' }}>
                        {t.sellOk ? `-${Math.max(0, t.sellImpactPct)}%` : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[10px]" style={{ color: 'var(--text-muted)' }}>
            Note: AMM pools have no resting limit orders. This table reflects live swap execution depth, not a CLOB orderbook.
          </p>
        </div>

        <TradesAndCandlesCanvas
          candles={candles}
          pairLabel={`${coin.symbol}/USD`}
          sourceLabel={candleSource}
          interval={interval}
          emptyLabel={
            candleStatus === 'rate_limited'
              ? 'Upstream trade feed throttled — click Refresh to reload'
              : candleStatus === 'unindexed'
                ? 'Pool not indexed on GeckoTerminal (UNINDEXED)'
                : candleStatus === 'empty'
                  ? 'No live AMM candles returned right now'
                  : 'Loading live AMM candles…'
          }
          onIntervalChange={(next) => {
            setInterval(next);
            const seq = ++seqRef.current;
            void loadOhlcv(activePool, coin.coinType, next, seq);
          }}
        />
      </div>

      {trades.length === 0 && (tradesStatus === 'unindexed' || tradesStatus === 'rate_limited' || tradesStatus === 'empty') && (
        <div className="rounded-lg px-3 py-2 text-[10.5px]" style={{ background: tradesStatus === 'rate_limited' ? 'var(--warn-bg)' : 'var(--bg)', border: '1px solid var(--line)', color: tradesStatus === 'rate_limited' ? 'var(--warn)' : 'var(--text-muted)' }}>
          {tradesStatus === 'unindexed'
            ? 'Recent executed trade tape is not indexed on GeckoTerminal for this pool (UNINDEXED).'
            : tradesStatus === 'rate_limited'
              ? 'Upstream trade feed throttled — click Refresh to reload recent trades.'
              : 'No recent executed AMM trades returned for this pool right now.'}
        </div>
      )}

      {trades.length > 0 && (
        <div className="rounded-lg p-3" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-2">
              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                Recent Executed Pool Trades ({trades.length})
              </span>
              {tradesStatus === 'stale' && (
                <span className="rounded px-1.5 py-0.5 text-[9.5px] font-medium" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}>
                  Stale{formatAgeShort(tradesAsOfIso) ? ` (cached ${formatAgeShort(tradesAsOfIso)})` : ''}
                </span>
              )}
              {tradesStatus === 'backup' && (
                <span className="rounded px-1.5 py-0.5 text-[9.5px] font-medium" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
                  Backup source active
                </span>
              )}
            </div>
            <span className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
              {activePool ? `${activePool.slice(0, 8)}…${activePool.slice(-6)}` : 'GeckoTerminal'}
            </span>
          </div>
          <div className="max-h-40 divide-y overflow-y-auto text-[10.5px]" style={{ borderColor: 'var(--line)' }}>
            {trades.map((tr, i) => (
              <div key={`${tr.txHash}-${i}`} className="tabular-mono grid grid-cols-4 items-center gap-2 py-1">
                <span style={{ color: tr.side === 'buy' ? 'var(--ok)' : 'var(--danger)' }}>
                  {tr.side.toUpperCase()}
                </span>
                <span className="text-right" style={{ color: tr.priceUsd > 0 ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                  {tr.priceUsd > 0 ? formatTokenPriceUsd(tr.priceUsd) : '—'}
                </span>
                <span className="text-right" style={{ color: tr.volumeUsd > 0 ? 'var(--text-secondary)' : 'var(--text-muted)' }}>
                  {tr.volumeUsd > 0 ? formatUsdCompact(tr.volumeUsd) : '—'}
                </span>
                <span className="text-right">
                  {tr.txHash ? (
                    <a
                      href={`https://suiscan.xyz/mainnet/tx/${encodeURIComponent(tr.txHash)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:underline"
                      style={{ color: 'var(--accent)' }}
                    >
                      {tr.timestampIso ? new Date(tr.timestampIso).toLocaleTimeString() : 'View Tx'}
                    </a>
                  ) : (
                    <span style={{ color: 'var(--text-muted)' }}>—</span>
                  )}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
