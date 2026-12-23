import React from 'react';
import { ArrowRight, Database, Radio, Search, Shield } from 'lucide-react';
import { LOFI_COIN_TYPE } from '@lofi-citadel/shared-types';
import { formatUsdCompact } from '@lofi-citadel/sui-engine';
import {
  fetchDeepBookPoolsDirect,
  fetchDexScreenerTokenDirect,
  fetchLiveSuiUsdPrice,
} from '../lib/liveDataClient';
import { useCitadelStore } from '../stores/useCitadelStore';

/**
 * Live Overview 3D HUD (`Overview3DHud.tsx`).
 * Replaces the old empty "3D Glacier View" box with live Sui/LOFI/DeepBook stats,
 * inline paste-to-swarm input, and quiet quick-launch links beside the open 3D Sanctuary.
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
  const [lofi, setLofi] = React.useState<{ priceUsd: number; liqUsd: number; vol24hUsd: number } | null>(null);
  const [poolCount, setPoolCount] = React.useState<number | null>(null);

  React.useEffect(() => {
    let alive = true;
    void fetchLiveSuiUsdPrice().then((r) => {
      if (alive && r.live) setSuiUsd(r.price);
    });
    void fetchDexScreenerTokenDirect(LOFI_COIN_TYPE).then((m) => {
      if (alive && m?.found) {
        setLofi({ priceUsd: m.priceUsd, liqUsd: m.totalLiquidityUsd, vol24hUsd: m.totalVolume24hUsd });
      }
    });
    void fetchDeepBookPoolsDirect('mainnet').then((list) => {
      if (alive && list.length > 0) setPoolCount(list.length);
    });
    return () => { alive = false; };
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = query.trim();
    if (!clean) {
      onLaunchSwarm(LOFI_COIN_TYPE);
      return;
    }
    onLaunchSwarm(clean);
  };

  return (
    <div
      className="w-[340px] max-w-[calc(100vw-32px)] space-y-4 rounded-2xl p-5"
      style={{
        background: 'rgba(11, 14, 18, 0.78)',
        backdropFilter: 'blur(22px)',
        WebkitBackdropFilter: 'blur(22px)',
        border: '1px solid var(--glass-border-strong)',
        color: 'var(--text-primary)',
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="tabular-mono text-[10px] uppercase tracking-[0.12em]" style={{ color: 'var(--accent)' }}>
            Live Sanctuary · {networkMode === 'testnet' ? 'Testnet' : 'Mainnet'}
          </p>
          <h3 className="display-heading mt-0.5 text-lg font-semibold tracking-tight">Lofi Citadel</h3>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="btn-secondary rounded-full px-3 py-1 text-[11px] font-medium"
        >
          Back to Overview
        </button>
      </div>

      {/* Live Key Stats */}
      <div className="grid grid-cols-2 gap-3 border-y py-3" style={{ borderColor: 'var(--glass-border)' }}>
        <div>
          <p className="text-[10px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>SUI Price</p>
          <p className="tabular-mono mt-0.5 text-sm font-semibold">
            {suiUsd !== null ? `$${suiUsd.toFixed(3)}` : 'Live…'}
          </p>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>LOFI Price</p>
          <p className="tabular-mono mt-0.5 text-sm font-semibold">
            {lofi ? formatUsdCompact(lofi.priceUsd) : 'Live…'}
          </p>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>LOFI Liquidity</p>
          <p className="tabular-mono mt-0.5 text-sm font-semibold" style={{ color: 'var(--ok)' }}>
            {lofi ? formatUsdCompact(lofi.liqUsd) : '—'}
          </p>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>DeepBook Pools</p>
          <p className="tabular-mono mt-0.5 text-sm font-semibold">
            {poolCount !== null ? `${poolCount} live` : '—'}
          </p>
        </div>
      </div>

      {/* Inline Paste-to-Swarm Launcher */}
      <form onSubmit={handleSubmit} className="space-y-2">
        <div
          className="flex items-center gap-2 rounded-xl px-3 py-2"
          style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid var(--glass-border)' }}
        >
          <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Paste coin CA, wallet, URL, or BLUB…"
            aria-label="Inspect with 5-Yeti 3D Swarm"
            className="tabular-mono min-w-0 flex-1 bg-transparent text-[11px] outline-none"
            style={{ color: 'var(--text-primary)' }}
          />
        </div>
        <button
          type="submit"
          className="btn-primary inline-flex w-full items-center justify-center gap-1.5 rounded-full py-2 text-xs font-semibold"
        >
          <Radio className="h-3.5 w-3.5" />
          Run 5-Yeti 3D Swarm
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </form>

      {/* Quiet Quick Jumps */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
        <button
          type="button"
          onClick={() => { setShieldTab('cleaner'); setDistrict('shield'); }}
          className="inline-flex items-center gap-1 transition hover:opacity-80"
        >
          <Shield className="h-3 w-3" style={{ color: 'var(--accent)' }} /> Rent Reclaimer
        </button>
        <button
          type="button"
          onClick={() => setDistrict('walrus')}
          className="inline-flex items-center gap-1 transition hover:opacity-80"
        >
          <Database className="h-3 w-3" style={{ color: 'var(--accent)' }} /> Archive ({artifacts.length})
        </button>
      </div>
    </div>
  );
};
