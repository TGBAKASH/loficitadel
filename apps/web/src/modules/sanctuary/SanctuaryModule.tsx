import React from 'react';
import { ArrowRight, ArrowUpRight, Search } from 'lucide-react';
import { LOFI_COIN_TYPE, LOFI_FOUNDATION_TREASURY } from '@lofi-citadel/shared-types';
import {
  OFFICIAL_SUI_PROTOCOLS,
  SUPPORTED_SWAP_TOKENS,
  formatUsdCompact,
  type DexScreenerTokenSummary,
} from '@lofi-citadel/sui-engine';
import {
  fetchDeepBookPoolsDirect,
  fetchDexScreenerBatchDirect,
  fetchLiveSuiUsdPrice,
} from '../../lib/liveDataClient';
import { useCitadelStore } from '../../stores/useCitadelStore';

const DEPLOYED_EXPLORER =
  'https://suiscan.xyz/testnet/object/0x7fff882917f0125c24c76a080180c74309ac71a1836628d15b227ede7c8b0f35';

const WATCH_TOKENS = SUPPORTED_SWAP_TOKENS.filter(
  (t) => t.symbol !== 'USDC' && t.symbol !== 'USDT' && t.symbol !== 'SUI',
);

function normType(raw: string): string {
  const parts = raw.trim().split('::');
  if (parts.length !== 3) return raw.trim().toLowerCase();
  const hex = parts[0]!.replace(/^0x/i, '').toLowerCase().padStart(64, '0');
  return `0x${hex}::${parts[1]!.toLowerCase()}::${parts[2]!.toLowerCase()}`;
}

function formatPrice(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '—';
  if (value >= 1) return `$${value.toFixed(2)}`;
  if (value >= 0.001) return `$${value.toFixed(5)}`;
  if (value >= 0.00001) return `$${value.toFixed(6)}`;
  if (value < 1e-12) return '< $0.0₁₁1';
  const str = value.toFixed(12).replace(/0+$/, '');
  const m = /^0\.(0+)(\d+)/.exec(str);
  if (m) {
    const subs = '₀₁₂₃₄₅₆₇₈₉';
    const subCount = String(m[1]!.length).split('').map((d) => subs[Number(d)] ?? d).join('');
    return `$0.0${subCount}${m[2]!.slice(0, 4)}`;
  }
  return `$${value.toFixed(6)}`;
}

/**
 * Home Terminal (`SanctuaryModule.tsx`).
 * Straight into the live working app — zero hero slogan, zero marketing brochure cards.
 */
export const SanctuaryOverview: React.FC<{ onOpen3D?: () => void; isSplitPane?: boolean }> = ({
  onOpen3D,
  isSplitPane = false,
}) => {
  const setDistrict = useCitadelStore((s) => s.setDistrict);
  const setShieldTab = useCitadelStore((s) => s.setShieldTab);
  const setPendingRefundAddress = useCitadelStore((s) => s.setPendingRefundAddress);
  const setPendingSwapCoinType = useCitadelStore((s) => s.setPendingSwapCoinType);
  const setPendingDeepBookPool = useCitadelStore((s) => s.setPendingDeepBookPool);
  const requestCheckTarget = useCitadelStore((s) => s.requestCheckTarget);
  const networkMode = useCitadelStore((s) => s.networkMode);
  const artifacts = useCitadelStore((s) => s.artifacts);

  const [query, setQuery] = React.useState('');
  const [refundAddr, setRefundAddr] = React.useState('');
  const [refundErr, setRefundErr] = React.useState<string | null>(null);
  const [tableTab, setTableTab] = React.useState<'tokens' | 'memes' | 'pools'>('tokens');
  const [suiUsd, setSuiUsd] = React.useState<number | null>(null);
  const [marketMap, setMarketMap] = React.useState<Map<string, DexScreenerTokenSummary>>(new Map());
  const [pools, setPools] = React.useState<Array<{ poolName: string; baseSymbol: string; quoteSymbol: string }>>([]);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    const ac = new AbortController();
    let alive = true;
    void fetchLiveSuiUsdPrice().then((r) => {
      if (alive && r.live) setSuiUsd(r.price);
    });
    void fetchDexScreenerBatchDirect(
      WATCH_TOKENS.map((t) => t.coinType),
      { signal: ac.signal },
    )
      .then((m) => {
        if (alive) setMarketMap(m);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    void fetchDeepBookPoolsDirect('mainnet').then((list) => {
      if (alive && list.length > 0) {
        setPools(
          list.map((p) => {
            const parts = p.pool_name.split('_');
            return {
              poolName: p.pool_name,
              baseSymbol: parts[0] ?? p.pool_name,
              quoteSymbol: parts[1] ?? 'SUI',
            };
          }),
        );
      }
    });
    return () => {
      alive = false;
      ac.abort();
    };
  }, []);

  const handleCheck = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = query.trim();
    if (!clean) {
      setShieldTab('deep');
      setDistrict('shield');
      return;
    }
    requestCheckTarget(clean, networkMode === 'testnet' ? 'testnet' : 'mainnet');
  };

  const inspectTarget = (target: string, net: 'mainnet' | 'testnet' = 'mainnet') => {
    requestCheckTarget(target, net);
  };

  const openSwapForToken = (coinType: string) => {
    setPendingSwapCoinType(coinType);
    setDistrict('deepbook');
  };

  const openDeepBookPool = (poolName: string) => {
    setPendingDeepBookPool(poolName);
    setDistrict('deepbook');
  };

  const handleRefundScan = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = refundAddr.trim();
    if (raw && !/^0x[0-9a-fA-F]{4,64}$/.test(raw)) {
      setRefundErr('Enter a valid 0x Sui address.');
      return;
    }
    setRefundErr(null);
    const addr = raw || LOFI_FOUNDATION_TREASURY;
    setPendingRefundAddress(addr);
    setShieldTab('cleaner');
    setDistrict('shield');
  };

  const lofiData = marketMap.get(normType(LOFI_COIN_TYPE));
  const deepData = marketMap.get(normType(WATCH_TOKENS.find((t) => t.symbol === 'DEEP')?.coinType ?? ''));
  const walData = marketMap.get(normType(WATCH_TOKENS.find((t) => t.symbol === 'WAL')?.coinType ?? ''));

  const visibleTokens = React.useMemo(() => {
    const base = tableTab === 'memes' ? WATCH_TOKENS.filter((t) => t.category === 'meme') : WATCH_TOKENS;
    const populated = loading
      ? base
      : base.filter((t) => marketMap.has(normType(t.coinType)));
    const list = populated.length > 0 ? populated : base;
    return [...list].sort((a, b) => {
      const la = marketMap.get(normType(a.coinType))?.totalLiquidityUsd ?? 0;
      const lb = marketMap.get(normType(b.coinType))?.totalLiquidityUsd ?? 0;
      return lb - la;
    });
  }, [tableTab, marketMap, loading]);

  const officialList = OFFICIAL_SUI_PROTOCOLS.filter((p) =>
    ['lofi', 'walrus', 'deepbook', 'cetus', 'bluefin', 'turbos'].includes(p.id),
  );

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[1280px] flex-col gap-0 pb-6">
      {/* Top Action Strip — Search + Live Inline Prices (no hero title, no slogan) */}
      <div
        className="flex flex-col gap-3 pb-4 lg:flex-row lg:items-center lg:justify-between"
        style={{ borderBottom: '1px solid var(--line)' }}
      >
        <form onSubmit={handleCheck} className="flex w-full max-w-[620px] items-center gap-2">
          <div
            className="flex min-w-0 flex-1 items-center gap-2 rounded-[4px] px-3 py-2"
            style={{ background: 'var(--surface)', border: '1px solid var(--line-strong)' }}
          >
            <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Paste a Sui coin CA, wallet, URL, or tx hash"
              aria-label="Check Sui coin, wallet, URL, or transaction hash"
              className="tabular-mono w-full bg-transparent text-[13px] outline-none"
              style={{ color: 'var(--text-primary)' }}
            />
          </div>
          <button
            type="submit"
            className="btn-primary h-[38px] shrink-0 rounded-[4px] px-4 text-[13px] font-medium"
          >
            Check
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px]">
          <button type="button" onClick={() => setDistrict('deepbook')} className="tabular-mono hover:underline">
            <span style={{ color: 'var(--text-muted)' }}>SUI </span>
            <span style={{ color: 'var(--text-primary)' }}>{suiUsd !== null ? `$${suiUsd.toFixed(3)}` : '—'}</span>
          </button>
          <button type="button" onClick={() => inspectTarget(LOFI_COIN_TYPE)} className="tabular-mono hover:underline">
            <span style={{ color: 'var(--text-muted)' }}>LOFI </span>
            <span style={{ color: 'var(--text-primary)' }}>{lofiData ? formatUsdCompact(lofiData.priceUsd) : '—'}</span>
          </button>
          <button type="button" onClick={() => inspectTarget(WATCH_TOKENS.find((t) => t.symbol === 'WAL')!.coinType)} className="tabular-mono hover:underline">
            <span style={{ color: 'var(--text-muted)' }}>WAL </span>
            <span style={{ color: 'var(--text-primary)' }}>{walData ? formatUsdCompact(walData.priceUsd) : '—'}</span>
          </button>
          <button type="button" onClick={() => inspectTarget(WATCH_TOKENS.find((t) => t.symbol === 'DEEP')!.coinType)} className="tabular-mono hover:underline">
            <span style={{ color: 'var(--text-muted)' }}>DEEP </span>
            <span style={{ color: 'var(--text-primary)' }}>{deepData ? formatUsdCompact(deepData.priceUsd) : '—'}</span>
          </button>
        </div>
      </div>

      {/* Main Asymmetric Working Grid (8 / 4 split separated by single 1px vertical rule; stacked in split pane) */}
      <div className={isSplitPane ? 'flex flex-1 flex-col' : 'grid flex-1 grid-cols-1 lg:grid-cols-12'}>
        {/* Left: Real Live Sui Markets & Tokens Table */}
        <section className={isSplitPane ? 'min-w-0 py-5' : 'min-w-0 py-5 lg:col-span-8 lg:pr-8'}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3" style={{ borderBottom: '1px solid var(--line)' }}>
            <div className="flex items-center gap-5">
              {([
                ['tokens', 'Sui tokens'],
                ['memes', 'Memecoins'],
                ['pools', `DeepBook (${pools.length || 27})`],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTableTab(key)}
                  className="border-b-2 pb-2.5 text-[13px] font-medium transition-colors"
                  style={{
                    color: tableTab === key ? 'var(--text-primary)' : 'var(--text-secondary)',
                    borderBottomColor: tableTab === key ? 'var(--text-primary)' : 'transparent',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="pb-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              DexScreener · DeepBook mainnet
            </span>
          </div>

          {tableTab !== 'pools' ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12px] sm:text-[13px]">
                <thead>
                  <tr style={{ color: 'var(--text-muted)', borderBottom: '1px solid var(--line)' }}>
                    <th className="py-2 pr-1.5 font-normal sm:pr-3">Token</th>
                    <th className="py-2 px-1 text-right font-normal sm:px-2">Price</th>
                    <th className="py-2 px-1 text-right font-normal sm:px-2">Liquidity</th>
                    <th className="hidden py-2 px-2 text-right font-normal sm:table-cell">24h vol</th>
                    <th className="hidden py-2 px-1.5 text-right font-normal sm:table-cell sm:px-2">24h</th>
                    <th className="py-2 pl-1.5 text-right font-normal sm:pl-3" />
                  </tr>
                </thead>
                <tbody>
                  {visibleTokens.map((tok) => {
                    const m = marketMap.get(normType(tok.coinType));
                    const chg = m?.priceChange24h ?? 0;
                    return (
                      <tr
                        key={tok.coinType}
                        style={{ borderBottom: '1px solid var(--line)' }}
                        className="transition-colors hover:bg-[var(--surface)]"
                      >
                        <td className="py-2.5 pr-3">
                          <div className="flex items-baseline gap-2">
                            <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{tok.symbol}</span>
                            {tok.category === 'meme' && (
                              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>meme</span>
                            )}
                          </div>
                        </td>
                        <td className="tabular-mono py-2.5 px-2 text-right" style={{ color: 'var(--text-primary)' }}>
                          {m ? formatPrice(m.priceUsd) : loading ? '…' : '—'}
                        </td>
                        <td className="tabular-mono py-2.5 px-2 text-right" style={{ color: 'var(--text-secondary)' }}>
                          {m ? formatUsdCompact(m.totalLiquidityUsd) : '—'}
                        </td>
                        <td className="tabular-mono hidden py-2.5 px-2 text-right sm:table-cell" style={{ color: 'var(--text-secondary)' }}>
                          {m ? formatUsdCompact(m.totalVolume24hUsd) : '—'}
                        </td>
                        <td
                          className="tabular-mono hidden py-2.5 px-1.5 text-right sm:table-cell sm:px-2"
                          style={{
                            color: !m
                              ? 'var(--text-muted)'
                              : chg > 0
                                ? 'var(--ok)'
                                : chg < 0
                                  ? 'var(--danger)'
                                  : 'var(--text-secondary)',
                          }}
                        >
                          {m ? `${chg > 0 ? '+' : ''}${chg.toFixed(1)}%` : '—'}
                        </td>
                        <td className="py-2.5 pl-1.5 text-right whitespace-nowrap sm:pl-3">
                          <button
                            type="button"
                            onClick={() => inspectTarget(tok.coinType)}
                            className="mr-2 text-[11px] font-medium hover:underline sm:mr-3 sm:text-[12px]"
                            style={{ color: 'var(--accent)' }}
                          >
                            Check
                          </button>
                          <button
                            type="button"
                            onClick={() => openSwapForToken(tok.coinType)}
                            className="text-[11px] hover:underline sm:text-[12px]"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            Swap
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-x-6 sm:grid-cols-3">
              {pools.map((p) => (
                <button
                  key={p.poolName}
                  type="button"
                  onClick={() => openDeepBookPool(p.poolName)}
                  className="flex items-center justify-between py-2.5 text-left text-[13px] transition hover:underline"
                  style={{ borderBottom: '1px solid var(--line)', color: 'var(--text-primary)' }}
                >
                  <span className="tabular-mono font-medium">
                    {p.baseSymbol}/{p.quoteSymbol}
                  </span>
                  <ArrowRight className="h-3 w-3" style={{ color: 'var(--text-muted)' }} />
                </button>
              ))}
              {pools.length === 0 && (
                <p className="py-6 text-[13px]" style={{ color: 'var(--text-muted)' }}>Loading pools…</p>
              )}
            </div>
          )}
        </section>

        {/* Right Sidebar Tools (single left rule — no nested boxes) */}
        <aside
          className={isSplitPane ? 'flex flex-col gap-7 border-t py-5' : 'flex flex-col gap-7 py-5 lg:col-span-4 lg:border-l lg:pl-8'}
          style={{ borderColor: 'var(--line)' }}
        >
          {/* 1. Direct Rent Refund Scanner */}
          <div>
            <h2 className="text-[14px] font-medium" style={{ color: 'var(--text-primary)' }}>
              Rent refund
            </h2>
            <p className="mt-1 text-[12px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Empty coins and split balances lock SUI storage deposits. Scan any address read-only.
            </p>
            <form onSubmit={handleRefundScan} className="mt-3 flex gap-2">
              <input
                value={refundAddr}
                onChange={(e) => setRefundAddr(e.target.value)}
                placeholder="0x wallet address"
                aria-label="Wallet address for SUI rent refund"
                className="tabular-mono min-w-0 flex-1 rounded-[4px] px-2.5 py-1.5 text-[12px] outline-none"
                style={{ background: 'var(--surface)', border: '1px solid var(--line-strong)', color: 'var(--text-primary)' }}
              />
              <button
                type="submit"
                className="btn-secondary shrink-0 rounded-[4px] px-3 py-1.5 text-[12px] font-medium"
              >
                Scan
              </button>
            </form>
            {refundErr && (
              <p className="mt-1.5 text-[11px]" style={{ color: 'var(--danger)' }}>
                {refundErr}
              </p>
            )}
            <button
              type="button"
              onClick={() => {
                setPendingRefundAddress(LOFI_FOUNDATION_TREASURY);
                setShieldTab('cleaner');
                setDistrict('shield');
              }}
              className="mt-2 text-[11px] underline underline-offset-4"
              style={{ color: 'var(--text-muted)' }}
            >
              Try Lofi Treasury
            </button>
          </div>

          <hr style={{ borderColor: 'var(--line)' }} />

          {/* 2. Natural Lofi Yeti 3D Squad & Runway Switcher */}
          <div className="flex items-center gap-4">
            <img
              src="/runway/look-1-1080.webp"
              alt="Lofi The Yeti"
              className="h-24 w-auto shrink-0 rounded-[4px] object-contain"
              style={{ background: 'var(--surface)', border: '1px solid var(--line)', padding: '6px' }}
            />
            <div className="min-w-0 space-y-2">
              <p className="text-[14px] font-medium" style={{ color: 'var(--text-primary)' }}>
                Yeti 3D views
              </p>
              <div className="flex flex-col items-start gap-1 text-[12px]">
                <button
                  type="button"
                  onClick={() => setDistrict('squad')}
                  className="font-medium hover:underline"
                  style={{ color: 'var(--accent)' }}
                >
                  Open 3D Squad →
                </button>
                <button
                  type="button"
                  onClick={() => setDistrict('vault')}
                  className="hover:underline"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Yeti Runway →
                </button>
                {onOpen3D && (
                  <button
                    type="button"
                    onClick={onOpen3D}
                    className="hover:underline"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Sanctuary 3D →
                  </button>
                )}
              </div>
            </div>
          </div>

          <hr style={{ borderColor: 'var(--line)' }} />

          {/* 3. Real Bookmark Directory: Official Sui Contracts */}
          <div>
            <h2 className="mb-2 text-[14px] font-medium" style={{ color: 'var(--text-primary)' }}>
              Official contracts
            </h2>
            <div>
              {officialList.map((proto) => {
                const pkg = proto.packageIds[0]!;
                return (
                  <div
                    key={proto.id}
                    className="flex items-center justify-between py-2 text-[12px]"
                    style={{ borderBottom: '1px solid var(--line)' }}
                  >
                    <button
                      type="button"
                      onClick={() => inspectTarget(pkg, 'mainnet')}
                      className="text-left font-medium hover:underline"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {proto.name}
                    </button>
                    <a
                      href={proto.officialUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="tabular-mono inline-flex items-center gap-1 hover:underline"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {pkg.slice(0, 6)}…{pkg.slice(-4)} <ArrowUpRight className="h-3 w-3" />
                    </a>
                  </div>
                );
              })}
            </div>
          </div>
        </aside>
      </div>

      {/* Minimal Bottom Bar */}
      <footer
        className="mt-4 flex flex-wrap items-center justify-between gap-4 pt-3 text-[12px]"
        style={{ borderTop: '1px solid var(--line)', color: 'var(--text-muted)' }}
      >
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <button type="button" onClick={() => setDistrict('walrus')} className="hover:underline" style={{ color: 'var(--text-secondary)' }}>
            Archive ({artifacts.length})
          </button>
          <button type="button" onClick={() => setDistrict('wellspring')} className="hover:underline" style={{ color: 'var(--text-secondary)' }}>
            Clean water
          </button>
          <button type="button" onClick={() => setDistrict('sdk')} className="hover:underline" style={{ color: 'var(--text-secondary)' }}>
            SDK
          </button>
          <button type="button" onClick={() => setDistrict('ops')} className="hover:underline" style={{ color: 'var(--text-secondary)' }}>
            Ops
          </button>
        </div>

        <a
          href={DEPLOYED_EXPLORER}
          target="_blank"
          rel="noopener noreferrer"
          className="tabular-mono inline-flex items-center gap-1 hover:underline"
          style={{ color: 'var(--text-secondary)' }}
        >
          yeti_tribunal 0x7fff…0f35 <ArrowUpRight className="h-3 w-3" />
        </a>
      </footer>
    </div>
  );
};

export const SanctuaryPanel = SanctuaryOverview;
