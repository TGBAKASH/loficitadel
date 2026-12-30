import React from 'react';
import { Columns2, Box, LayoutList } from 'lucide-react';
import {
  resolveSuinsReverse,
  startChainHeartbeatSubscription,
  type ChainHeartbeatSnapshot,
} from '@lofi-citadel/sui-engine';
import { acousticDirector } from '../engine';
import { useCitadelStore } from '../stores/useCitadelStore';

/**
 * Matte Precision Workspace Shell (`WorkspaceShell.tsx`).
 *
 * Provides:
 *   - 3 clean desktop/mobile viewing modes (`Terminal` 2D default | `Split 3D` | `Stage 3D`)
 *   - Smooth draggable split divider (persistently remembered, clamped 38%-68%)
 *   - Live Sui Mainnet/Testnet chain heartbeat telemetry (`checkpoint`, `epoch`, `gas`)
 *   - Automatic `.sui` reverse resolution when a user connects a Sui wallet
 */

export type ViewSurfaceMode = 'terminal' | 'split' | 'stage';

export const ViewModeToggle: React.FC<{
  mode: ViewSurfaceMode;
  supports3D: boolean;
  onChange: (next: ViewSurfaceMode) => void;
}> = ({ mode, supports3D, onChange }) => {
  const groupRef = React.useRef<HTMLDivElement>(null);
  const btnRefs = React.useRef<Record<string, HTMLButtonElement | null>>({});
  const [pill, setPill] = React.useState<{ x: number; w: number; ready: boolean }>({ x: 0, w: 0, ready: false });

  const measure = React.useCallback(() => {
    const group = groupRef.current;
    const btn = btnRefs.current[mode];
    if (!group || !btn) return;
    const gRect = group.getBoundingClientRect();
    const bRect = btn.getBoundingClientRect();
    setPill({ x: bRect.left - gRect.left, w: bRect.width, ready: true });
  }, [mode]);

  React.useLayoutEffect(() => {
    measure();
  }, [measure, supports3D]);

  React.useEffect(() => {
    const group = groupRef.current;
    if (!group || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(group);
    return () => ro.disconnect();
  }, [measure]);

  if (!supports3D) return null;
  const items: Array<{ id: ViewSurfaceMode; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'terminal', label: 'Data Only', icon: LayoutList },
    { id: 'split', label: 'Split', icon: Columns2 },
    { id: 'stage', label: 'Full 3D', icon: Box },
  ];
  return (
    <div
      ref={groupRef}
      role="group"
      aria-label="Workspace view mode"
      className="relative hidden items-center gap-0.5 rounded-lg p-0.5 md:inline-flex"
      style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}
    >
      {/* Spring-sliding GPU capsule indicator */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0.5 left-0 top-0.5 rounded-[6px]"
        style={{
          width: `${pill.w}px`,
          transform: `translate3d(${pill.x}px, 0, 0)`,
          opacity: pill.ready ? 1 : 0,
          background: 'var(--surface-raised)',
          border: '1px solid var(--line-ice)',
          boxShadow: '0 2px 10px -2px rgba(15, 23, 42, 0.22), inset 0 1px 0 rgba(255,255,255,0.22)',
          transition: 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1), width 380ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease',
          willChange: 'transform, width',
        }}
      />
      {items.map((it) => {
        const Icon = it.icon;
        const active = mode === it.id;
        return (
          <button
            key={it.id}
            ref={(el) => {
              btnRefs.current[it.id] = el;
            }}
            type="button"
            onClick={() => {
              if (mode === it.id) return;
              acousticDirector.playTabSlide();
              onChange(it.id);
            }}
            aria-pressed={active}
            aria-label={it.label}
            title={it.label}
            className="relative z-10 inline-flex h-7 items-center gap-1.5 rounded-[6px] px-2 text-[11px] font-medium transition-colors duration-200 xl:px-2.5"
            style={{
              color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}
          >
            <Icon className={`h-3.5 w-3.5 transition-transform duration-300 xl:h-3 xl:w-3 ${active ? 'scale-110' : 'scale-100 opacity-75'}`} />
            <span className="hidden xl:inline">{it.label}</span>
          </button>
        );
      })}
    </div>
  );
};

export const ChainHeartbeatStrip: React.FC = () => {
  const networkMode = useCitadelStore((s) => s.networkMode);
  const walletAddress = useCitadelStore((s) => s.walletAddress);
  const [pulse, setPulse] = React.useState<ChainHeartbeatSnapshot | null>(null);
  const [walletSuins, setWalletSuins] = React.useState<string | null>(null);
  const activeNet = networkMode === 'testnet' ? 'testnet' : 'mainnet';

  React.useEffect(() => {
    if (networkMode === 'sandbox') {
      setPulse(null);
      return;
    }
    return startChainHeartbeatSubscription(
      activeNet,
      (hb) => setPulse(hb),
      15_000,
    );
  }, [activeNet, networkMode]);

  React.useEffect(() => {
    if (!walletAddress) {
      setWalletSuins(null);
      return;
    }
    let alive = true;
    void resolveSuinsReverse(walletAddress, activeNet).then((name) => {
      if (alive) setWalletSuins(name);
    }).catch(() => {});
    return () => {
      alive = false;
    };
  }, [walletAddress, activeNet]);

  return (
    <div
      className="relative z-20 flex h-7 shrink-0 items-center justify-between gap-2 px-3 text-[10px] sm:gap-4 sm:px-6 lg:px-8"
      style={{
        background: 'var(--bg)',
        borderTop: '1px solid var(--line)',
        color: 'var(--text-muted)',
      }}
    >
      <div className="tabular-mono flex min-w-0 items-center gap-2 truncate sm:gap-3">
        <span className="inline-flex shrink-0 items-center gap-1.5">
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ background: pulse ? 'var(--ok)' : 'var(--text-muted)' }}
          />
          {networkMode === 'sandbox' ? 'OFFLINE' : `SUI ${activeNet.toUpperCase()}`}
        </span>
        {pulse && (
          <>
            <span className="hidden min-[360px]:inline">Epoch #{pulse.epochId}</span>
            <span className="hidden min-[440px]:inline">Checkpoint #{pulse.checkpoint.toLocaleString()}</span>
            <span className="hidden sm:inline">Gas {pulse.referenceGasPriceMist} MIST</span>
            <span className="hidden md:inline">{pulse.latencyMs}ms</span>
          </>
        )}
      </div>

      <div className="tabular-mono flex shrink-0 items-center gap-2 sm:gap-3">
        {walletSuins && <span className="max-w-[100px] truncate" style={{ color: 'var(--accent)' }}>{walletSuins}</span>}
        <span>0% Glacier fee</span>
      </div>
    </div>
  );
};

export const SplitWorkspaceContainer: React.FC<{
  splitRatio: number;
  onResize: (next: number) => void;
  leftPane: React.ReactNode;
  rightPane: React.ReactNode;
}> = ({ splitRatio, onResize, leftPane, rightPane }) => {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const draggingRef = React.useRef(false);
  const [isDesktop, setIsDesktop] = React.useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );

  React.useEffect(() => {
    const onResizeWin = () => setIsDesktop(window.innerWidth >= 1024);
    window.addEventListener('resize', onResizeWin);
    return () => window.removeEventListener('resize', onResizeWin);
  }, []);

  React.useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!draggingRef.current || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = (e.clientX - rect.left) / rect.width;
      onResize(Math.max(0.36, Math.min(0.68, Number(ratio.toFixed(3)))));
    };
    const onUp = () => {
      draggingRef.current = false;
      document.body.style.cursor = '';
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [onResize]);

  return (
    <div ref={containerRef} className="relative flex h-full w-full flex-col overflow-hidden lg:flex-row">
      <div
        className="glass-scope workspace-pane h-1/2 w-full shrink-0 overflow-y-auto px-4 py-5 lg:h-full lg:px-5 lg:py-5"
        style={{
          width: isDesktop ? `${Math.round(splitRatio * 100)}%` : '100%',
          background: 'var(--bg)',
          borderRight: isDesktop ? '1px solid var(--line)' : 'none',
          borderBottom: isDesktop ? 'none' : '1px solid var(--line)',
        }}
      >
        {leftPane}
      </div>

      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize 2D and 3D split panes"
        onPointerDown={() => {
          draggingRef.current = true;
          document.body.style.cursor = 'col-resize';
        }}
        className="hidden h-full w-1.5 shrink-0 cursor-col-resize items-center justify-center transition-colors hover:bg-[var(--accent-soft)] lg:flex"
        style={{ background: 'var(--surface)' }}
      >
        <span className="h-8 w-0.5 rounded-full" style={{ background: 'var(--line-strong)' }} />
      </div>

      <div className="relative h-1/2 min-w-0 flex-1 overflow-hidden lg:h-full">
        {rightPane}
      </div>
    </div>
  );
};
