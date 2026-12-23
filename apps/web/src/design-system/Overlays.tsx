import React from 'react';
import { createPortal } from 'react-dom';
import { Search, CornerDownLeft, AlertTriangle, X, Layers, Radio } from 'lucide-react';
import type { CitadelDistrictId } from '@lofi-citadel/shared-types';

export interface CommandItem {
  id: string;
  label: string;
  category: string;
  hint?: string;
  district?: CitadelDistrictId;
  action: () => void;
}

export const CommandPalette: React.FC<{
  open: boolean;
  items: readonly CommandItem[];
  placeholder?: string;
  emptyLabel?: string;
  onInspectQuery?: (raw: string) => void;
  onClose: () => void;
}> = ({
  open,
  items,
  placeholder = 'Jump to a page, or paste any 0x CA / wallet / URL / ticker…',
  emptyLabel = 'No matching actions.',
  onInspectQuery,
  onClose,
}) => {
  const [query, setQuery] = React.useState('');
  const [activeIdx, setActiveIdx] = React.useState(0);

  const trimmed = query.trim();
  const looksLikeTarget =
    trimmed.length >= 2 &&
    (trimmed.startsWith('0x') ||
      trimmed.startsWith('http://') ||
      trimmed.startsWith('https://') ||
      /^[A-Za-z0-9_-]{32,50}$/.test(trimmed) ||
      (trimmed.includes('.') && !trimmed.includes(' ')));

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.label.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q) ||
        (i.hint ?? '').toLowerCase().includes(q),
    );
  }, [items, query]);

  React.useEffect(() => {
    if (!open) {
      setQuery('');
      setActiveIdx(0);
    }
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const triggerInspect = () => {
    if (!trimmed || !onInspectQuery) return;
    onInspectQuery(trimmed);
    onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-start justify-center px-4 pt-20 sm:pt-24"
      style={{ background: 'rgba(5, 8, 12, 0.72)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
    >
      <div
        className="animate-citadel-in w-full max-w-xl overflow-hidden rounded-2xl"
        style={{
          background: 'var(--bg)',
          border: '1px solid var(--glass-border-strong)',
          boxShadow: '0 28px 80px rgba(0, 0, 0, 0.65)',
          color: 'var(--text-primary)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center gap-3 px-4 py-3.5"
          style={{ borderBottom: '1px solid var(--glass-border)' }}
        >
          <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx((i) => Math.min(Math.max(0, filtered.length - 1), i + 1));
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((i) => Math.max(0, i - 1));
              }
              if (e.key === 'Enter') {
                if (looksLikeTarget && onInspectQuery) {
                  e.preventDefault();
                  triggerInspect();
                } else if (filtered[activeIdx]) {
                  e.preventDefault();
                  filtered[activeIdx]!.action();
                  onClose();
                } else if (trimmed && onInspectQuery) {
                  e.preventDefault();
                  triggerInspect();
                }
              }
            }}
            placeholder={placeholder}
            className="w-full bg-transparent text-sm outline-none"
            style={{ color: 'var(--text-primary)' }}
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="rounded-full p-1 transition hover:opacity-80"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2">
          {trimmed && onInspectQuery && (
            <button
              type="button"
              onClick={triggerInspect}
              className="mb-1 flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition"
              style={{
                background: 'var(--accent-soft)',
                border: '1px solid var(--glass-border)',
                color: 'var(--text-primary)',
              }}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <Radio className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium">
                    Investigate with 5-Yeti Swarm: <span className="tabular-mono">{trimmed}</span>
                  </p>
                  <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    Live Sui GraphQL, DexScreener liquidity &amp; DEX route check
                  </p>
                </div>
              </div>
              <CornerDownLeft className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
            </button>
          )}

          {filtered.length === 0 ? (
            !onInspectQuery && (
              <p className="px-3 py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                {emptyLabel}
              </p>
            )
          ) : (
            filtered.map((item, idx) => {
              const active = idx === activeIdx && !looksLikeTarget;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    item.action();
                    onClose();
                  }}
                  onMouseEnter={() => setActiveIdx(idx)}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left transition"
                  style={{
                    background: active ? 'var(--glass-bg-hover)' : 'transparent',
                    color: 'var(--text-primary)',
                  }}
                >
                  <div>
                    <p className="text-[13px] font-medium">{item.label}</p>
                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{item.category}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {item.hint && (
                      <span className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {item.hint}
                      </span>
                    )}
                    {active && <CornerDownLeft className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};

export interface ToastItem {
  id: string;
  tone: 'info' | 'success' | 'warning' | 'error';
  title: string;
  message?: string;
}

export const ToastStack: React.FC<{
  toasts: readonly ToastItem[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0 || typeof document === 'undefined') return null;
  const visible = toasts.slice(-2);
  return createPortal(
    <div className="pointer-events-none fixed inset-x-3 bottom-4 z-[2600] flex flex-col gap-2 sm:left-auto sm:right-5 sm:bottom-5 sm:w-80">
      {visible.map((t) => {
        const dot =
          t.tone === 'success'
            ? 'var(--ok)'
            : t.tone === 'warning'
              ? 'var(--warn)'
              : t.tone === 'error'
                ? 'var(--danger)'
                : 'var(--accent)';
        return (
          <div
            key={t.id}
            className="animate-citadel-in pointer-events-auto flex items-start justify-between gap-2.5 rounded-xl px-3.5 py-2.5"
            style={{
              background: 'var(--glass-bg-strong)',
              backdropFilter: 'blur(20px)',
              WebkitBackdropFilter: 'blur(20px)',
              border: '1px solid var(--glass-border-strong)',
              boxShadow: '0 14px 36px rgba(0,0,0,0.35)',
              color: 'var(--text-primary)',
            }}
          >
            <div className="flex min-w-0 items-start gap-2.5">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: dot }} />
              <div className="min-w-0">
                <p className="text-xs font-medium">{t.title}</p>
                {t.message && (
                  <p className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {t.message}
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label={`Dismiss notification: ${t.title}`}
              style={{ color: 'var(--text-muted)' }}
              className="hover:opacity-80"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>,
    document.body,
  );
};

export const ReducedMotionFallback: React.FC<{
  title: string;
  subtitle: string;
  onEnable3D?: () => void;
}> = ({ title, subtitle, onEnable3D }) => (
  <div className="flex h-full w-full items-center justify-center p-8" style={{ background: 'var(--bg)' }}>
    <div className="glass-deck max-w-md p-6 text-center">
      <div
        className="mx-auto mb-3 inline-flex h-10 w-10 items-center justify-center rounded-lg"
        style={{ background: 'var(--glass-inset)', border: '1px solid var(--glass-border)', color: 'var(--text-secondary)' }}
      >
        <Layers className="h-5 w-5" />
      </div>
      <h3 className="display-heading text-base font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</h3>
      <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{subtitle}</p>
      {onEnable3D && (
        <button
          type="button"
          onClick={onEnable3D}
          className="btn-primary mt-4 rounded-full px-5 py-2 text-xs font-semibold"
        >
          Enable 3D View
        </button>
      )}
    </div>
  </div>
);

interface BoundaryState {
  hasError: boolean;
  errorMsg: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode; onFallback2D?: () => void },
  BoundaryState
> {
  constructor(props: { children: React.ReactNode; onFallback2D?: () => void }) {
    super(props);
    this.state = { hasError: false, errorMsg: '' };
  }

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { hasError: true, errorMsg: error.message };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full items-center justify-center p-6" style={{ background: 'var(--bg)' }}>
          <div className="glass-deck max-w-md p-6 text-center" style={{ borderColor: 'var(--danger)' }}>
            <AlertTriangle className="mx-auto mb-3 h-6 w-6" style={{ color: 'var(--danger)' }} />
            <h3 className="display-heading text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
              View Recovered Safely
            </h3>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>{this.state.errorMsg}</p>
            <div className="mt-4 flex justify-center gap-2">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, errorMsg: '' })}
                className="btn-secondary rounded-full px-4 py-1.5 text-xs font-medium"
              >
                Retry
              </button>
              {this.props.onFallback2D && (
                <button
                  type="button"
                  onClick={this.props.onFallback2D}
                  className="btn-primary rounded-full px-4 py-1.5 text-xs font-semibold"
                >
                  Use 2D Mode
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
