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

export const AmmCoinDepthPanel: React.FC<{
  coin: DexTokenSpec;
  poolAddressHint?: string;
}> = ({ coin, poolAddressHint }) => {
  const [busy, setBusy] = React.useState(false);
  const [interval, setInterval] = React.useState<CandleInterval>('1h');
  const [spotUsd, setSpotUsd] = React.useState(0);
  const [totalLiqUsd, setTotalLiqUsd] = React.useState(0);
  const [dexId, setDexId] = React.useState('cetus');
  const [activePool, setActivePool] = React.useState(poolAddressHint ?? '');
  const [tiers, setTiers] = React.useState<DepthTierRow[]>([]);
  const [candles, setCandles] = React.useState<OhlcvCandle[]>([]);
  const [candleSource, setCandleSource] = React.useState('Worker-cached GeckoTerminal OHLCV');
  const [trades, setTrades] = React.useState<AmmTradeRow[]>([]);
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
    let rawJson: { data?: { attributes?: { ohlcv_list?: number[][] } } } | null = null;
    try {
      const qs = poolAddr
        ? `poolAddress=${encodeURIComponent(poolAddr)}&tf=${tf}`
        : `coinType=${encodeURIComponent(coinType)}&tf=${tf}`;
      const edgeRes = await fetch(`/api/edge/market/pool-ohlcv?${qs}`);
      if (edgeRes.ok) {
        rawJson = (await edgeRes.json()) as { data?: { attributes?: { ohlcv_list?: number[][] } } };
        setCandleSource(`Live AMM Candles (${tf} · Edge cached)`);
      }
    } catch {
      // Vite-only dev preview falls through below
    }
    if (!rawJson && poolAddr) {
      try {
        const directRes = await fetch(
          `https://api.geckoterminal.com/api/v2/networks/sui-network/pools/${encodeURIComponent(poolAddr)}/ohlcv/${spec.path}?aggregate=${spec.agg}&limit=72`,
          { headers: { Accept: 'application/json;version=20230203' } },
        );
        if (directRes.ok) {
          rawJson = (await directRes.json()) as { data?: { attributes?: { ohlcv_list?: number[][] } } };
          setCandleSource(`Live AMM Candles (${tf} · GeckoTerminal)`);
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
    if (parsed.length === 0) setCandleSource('No live candles returned for this pool right now');
  }, []);

  const loadAll = React.useCallback(async (targetInterval?: CandleInterval) => {
    const seq = ++seqRef.current;
    const tf = targetInterval ?? interval;
    setBusy(true);
    setTiers([]);
    setTrades([]);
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
      const px = dexInfo?.priceUsd ?? 0;
      const quoteUsd = isSui ? 1 : suiPxRes.price > 0 ? suiPxRes.price : 0;
      const resolvedPool = poolAddressHint || dexInfo?.pools?.[0]?.pairAddress || '';
      setSpotUsd(px);
      setTotalLiqUsd(dexInfo?.totalLiquidityUsd ?? 0);
      if (dexInfo?.pools?.[0]?.dexId) setDexId(dexInfo.pools[0].dexId);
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

      // Worker-cached executed trade tape (with direct fallback)
      if (resolvedPool && /^0x[0-9a-fA-F]{16,64}$/.test(resolvedPool)) {
        const cleanPool = resolvedPool.toLowerCase();
        const fetchTape = async () => {
          let trRes = await fetch(`/api/edge/market/pool-trades?poolAddress=${encodeURIComponent(cleanPool)}`).catch(() => null);
          if (!trRes || !trRes.ok) {
            trRes = await fetch(
              `https://api.geckoterminal.com/api/v2/networks/sui-network/pools/${encodeURIComponent(cleanPool)}/trades`,
              { headers: { Accept: 'application/json;version=20230203' } },
            ).catch(() => null);
          }
          if (!trRes || !trRes.ok) return;
          const j = (await trRes.json()) as {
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
          const list = (j.data ?? []).slice(0, 18).map((item) => {
            const side: 'buy' | 'sell' = String(item.attributes?.kind ?? '').toLowerCase() === 'sell' ? 'sell' : 'buy';
            return {
              txHash: String(item.attributes?.tx_hash ?? ''),
              side,
              volumeUsd: Number(item.attributes?.volume_in_usd ?? 0) || 0,
              priceUsd:
                side === 'buy'
                  ? Number(item.attributes?.price_to_in_usd ?? 0) || px
                  : Number(item.attributes?.price_from_in_usd ?? 0) || px,
              timestampIso: String(item.attributes?.block_timestamp ?? ''),
            };
          });
          setTrades(list);
        };
        void fetchTape();
      }

      // Live 4-size Buy & Sell AMM Depth Ladder — ALL 4 tiers fired in parallel (4x faster!)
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
        if (seqRef.current === seq) setTiers(rows);
      }
    } finally {
      if (seqRef.current === seq) setBusy(false);
    }
  }, [coin, poolAddressHint, interval, loadOhlcv]);

  React.useEffect(() => {
    void loadAll();
  }, [coin.coinType]);

  const dexLink = buildOfficialDexSwapUrl(
    dexId,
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
          <TokenAvatar symbol={coin.symbol} coinType={coin.coinType} size={30} />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <strong className="text-sm" style={{ color: 'var(--text-primary)' }}>{coin.symbol} / SUI</strong>
              <span
                className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
                style={{ background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--accent-line)' }}
              >
                LIVE AMM DEPTH CURVE
              </span>
            </div>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              No active DeepBook CLOB orderbook — showing real 8-DEX execution curve, pool cash, candles &amp; trades.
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
          <strong className="text-sm capitalize" style={{ color: 'var(--text-primary)' }}>
            {dexId.replace(/-sui$/i, '')}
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
                      No multi-size quote curve available right now.
                    </td>
                  </tr>
                ) : (
                  tiers.map((t) => (
                    <tr key={t.usdSize} className="tabular-mono">
                      <td className="py-2 font-medium" style={{ color: 'var(--text-primary)' }}>${t.usdSize.toLocaleString()}</td>
                      <td className="py-2 text-right" style={{ color: 'var(--ok)' }}>
                        {t.buyOk ? formatTokenPriceUsd(t.buyEffUsd) : '—'}
                      </td>
                      <td className="py-2 text-right" style={{ color: t.buyImpactPct > 2 ? 'var(--danger)' : t.buyImpactPct > 0.7 ? 'var(--warn)' : 'var(--text-secondary)' }}>
                        {t.buyOk ? `${t.buyImpactPct >= 0 ? '+' : ''}${t.buyImpactPct}%` : '—'}
                      </td>
                      <td className="py-2 text-right" style={{ color: 'var(--danger)' }}>
                        {t.sellOk ? formatUsdCompact(t.sellOutUsd) : '—'}
                      </td>
                      <td className="py-2 text-right" style={{ color: t.sellImpactPct > 2 ? 'var(--danger)' : t.sellImpactPct > 0.7 ? 'var(--warn)' : 'var(--text-secondary)' }}>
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
          onIntervalChange={(next) => {
            setInterval(next);
            const seq = ++seqRef.current;
            void loadOhlcv(activePool, coin.coinType, next, seq);
          }}
        />
      </div>

      {trades.length > 0 && (
        <div className="rounded-lg p-3" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
          <div className="mb-2 flex items-center justify-between text-[11px]">
            <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
              Recent Executed Pool Trades ({trades.length})
            </span>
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
                <span className="text-right" style={{ color: 'var(--text-primary)' }}>{formatTokenPriceUsd(tr.priceUsd)}</span>
                <span className="text-right" style={{ color: 'var(--text-secondary)' }}>{formatUsdCompact(tr.volumeUsd)}</span>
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
