import React from 'react';
import { ArrowRight, Search } from 'lucide-react';
import { LOFI_COIN_TYPE } from '@lofi-citadel/shared-types';
import { formatUsdCompact } from '@lofi-citadel/sui-engine';
import {
  fetchDeepBookPoolsDirect,
  fetchDexScreenerTokenDirect,
  fetchLiveSuiUsdPrice,
} from '../lib/liveDataClient';
import { pushAppRoute } from '../lib/router';
import { useCitadelStore } from '../stores/useCitadelStore';

/**
 * Flat matte architectural HUD alongside the open 3D Sanctuary.
 */
export const Overview3DHud: React.FC<{
  onBack: () => void;
  onLaunchSwarm: (raw: string) => void;
}> = ({ onBack, onLaunchSwarm }) => {
  const setDistrict = useCitadelStore((s) => s.setDistrict);
  const setShieldTab = useCitadelStore((s) => s.setShieldTab);
  const networkMode = useCitadelStore((s) => s.networkMode);
  const artifacts = useCitadelStore((s) => s.artifacts);

  const [query, setQuery] = React.useState('');
  const [suiUsd, setSuiUsd] = React.useState<number | null>(null);
  const [lofi, setLofi] = React.useState<{ priceUsd: number; liqUsd: number } | null>(null);
  const [poolCount, setPoolCount] = React.useState<number | null>(null);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    let alive = true;
    setLoading(true);
    void Promise.allSettled([
      fetchLiveSuiUsdPrice().then((r) => {
        if (alive && r.live) setSuiUsd(r.price);
      }),
      fetchDexScreenerTokenDirect(LOFI_COIN_TYPE).then((m) => {
        if (alive && m?.found) setLofi({ priceUsd: m.priceUsd, liqUsd: m.totalLiquidityUsd });
      }),
      fetchDeepBookPoolsDirect('mainnet').then((list) => {
        if (alive && list.length > 0) setPoolCount(list.length);
      }),
    ]).finally(() => {
      if (alive) setLoading(false);
    });
    return () => { alive = false; };
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onLaunchSwarm(query.trim() || LOFI_COIN_TYPE);
  };

  return (
    <div
      className="w-[320px] max-w-[calc(100vw-32px)] space-y-4 p-4"
      style={{
        background: 'rgba(13, 14, 16, 0.92)',
        border: '1px solid #2b3036',
        borderRadius: '4px',
        color: '#f0f1ed',
      }}
    >
      <div className="flex items-center justify-between gap-2 pb-3" style={{ borderBottom: '1px solid #262a2f' }}>
        <div>
          <p className="tabular-mono text-[10px] uppercase tracking-[0.06em]" style={{ color: '#8b929a' }}>
            Live Sui · {networkMode === 'testnet' ? 'Testnet' : 'Mainnet'}
          </p>
          <h3 className="mt-0.5 text-[15px] font-medium">Glacier 3D</h3>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="rounded-[4px] border px-2.5 py-1 text-[11px] font-medium transition hover:bg-white/10"
          style={{ borderColor: '#393f47', color: '#f0f1ed' }}
        >
          Back to Overview
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 pb-3" style={{ borderBottom: '1px solid #262a2f' }}>
        <div>
          <p className="text-[10px]" style={{ color: '#8b929a' }}>SUI Price</p>
          <p className="tabular-mono mt-0.5 text-[13px] font-medium">{suiUsd !== null ? `$${suiUsd.toFixed(3)}` : loading ? 'Loading…' : 'Unavailable'}</p>
        </div>
        <div>
          <p className="text-[10px]" style={{ color: '#8b929a' }}>LOFI Price</p>
          <p className="tabular-mono mt-0.5 text-[13px] font-medium">{lofi ? formatUsdCompact(lofi.priceUsd) : loading ? 'Loading…' : 'Unavailable'}</p>
        </div>
        <div>
          <p className="text-[10px]" style={{ color: '#8b929a' }}>LOFI Liquidity</p>
          <p className="tabular-mono mt-0.5 text-[13px] font-medium">{lofi ? formatUsdCompact(lofi.liqUsd) : loading ? 'Loading…' : 'Unavailable'}</p>
        </div>
        <div>
          <p className="text-[10px]" style={{ color: '#8b929a' }}>DeepBook Pools</p>
          <p className="tabular-mono mt-0.5 text-[13px] font-medium">{poolCount !== null ? `${poolCount} live` : loading ? 'Loading…' : 'Unavailable'}</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-2">
        <div
          className="flex items-center gap-2 rounded-[4px] px-2.5 py-2"
          style={{ background: '#141619', border: '1px solid #393f47' }}
        >
          <Search className="h-3.5 w-3.5 shrink-0" style={{ color: '#8b929a' }} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Coin CA, wallet, URL, or BLUB…"
            aria-label="Inspect target"
            className="tabular-mono min-w-0 flex-1 bg-transparent text-[11px] outline-none"
            style={{ color: '#f0f1ed' }}
          />
        </div>
        <button
          type="submit"
          className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-[4px] text-[12px] font-medium transition hover:opacity-90"
          style={{ background: '#f0f1ed', color: '#0d0e10' }}
        >
          Run AI Squad <ArrowRight className="h-3 w-3" />
        </button>
      </form>

      <div className="flex items-center gap-4 text-[11px]" style={{ color: '#a0a6ad' }}>
        <button type="button" onClick={() => { pushAppRoute({ district: 'shield', shieldTab: 'cleaner' }); setShieldTab('cleaner'); setDistrict('shield'); }} className="hover:underline">
          Rent Reclaimer
        </button>
        <button type="button" onClick={() => { pushAppRoute({ district: 'walrus' }); setDistrict('walrus'); }} className="hover:underline">
          Archive ({artifacts.length})
        </button>
      </div>
    </div>
  );
};
