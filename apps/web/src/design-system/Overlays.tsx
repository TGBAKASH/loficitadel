import React from 'react';
import { Search, CornerDownLeft, AlertTriangle, X, Layers } from 'lucide-react';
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
  onClose: () => void;
}> = ({ open, items, placeholder = 'Jump to a district or ask the Yeti AI...', emptyLabel = 'No matching actions.', onClose }) => {
  const [query, setQuery] = React.useState('');
  const [activeIdx, setActiveIdx] = React.useState(0);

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

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-start justify-center bg-black/60 px-4 pt-20 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
    >
      <div
        className="frost-panel-elevated animate-citadel-in w-full max-w-xl overflow-hidden rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-[#BADCFF]/12 px-4 py-3">
          <Search className="h-4 w-4 text-[#38BDF8]" />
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
                setActiveIdx((i) => Math.min(filtered.length - 1, i + 1));
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((i) => Math.max(0, i - 1));
              }
              if (e.key === 'Enter' && filtered[activeIdx]) {
                filtered[activeIdx]!.action();
                onClose();
              }
            }}
            placeholder={placeholder}
            className="w-full bg-transparent text-sm text-[#EDF4FC] outline-none placeholder:text-[#7B95B5]"
          />
          <button type="button" onClick={onClose} aria-label="Close command palette" className="text-[#7B95B5] hover:text-[#EDF4FC]">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <p className="px-3 py-8 text-center text-xs text-[#7B95B5]">{emptyLabel}</p>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  item.action();
                  onClose();
                }}
                onMouseEnter={() => setActiveIdx(idx)}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition ${
                  idx === activeIdx ? 'bg-[#38BDF8]/18 text-[#EDF4FC]' : 'text-[#EDF4FC]/85 hover:bg-white/5'
                }`}
              >
                <div>
                  <p className="text-xs font-medium">{item.label}</p>
                  <p className="tabular-mono text-[10px] text-[#7B95B5]">{item.category}</p>
                </div>
                <div className="flex items-center gap-2">
                  {item.hint && <span className="tabular-mono text-[10px] text-[#38BDF8]">{item.hint}</span>}
                  {idx === activeIdx && <CornerDownLeft className="h-3.5 w-3.5 text-[#38BDF8]" />}
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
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
  if (toasts.length === 0) return null;
  return (
    <div className="pointer-events-none fixed inset-x-3 top-14 z-[90] flex flex-col gap-2 sm:left-auto sm:right-4 sm:top-20 sm:w-80">
      {toasts.map((t) => {
        const border =
          t.tone === 'success'
            ? 'border-[#2DD4BF]/40'
            : t.tone === 'warning'
              ? 'border-[#F59E0B]/40'
              : t.tone === 'error'
                ? 'border-[#F43F5E]/45'
                : 'border-[#38BDF8]/35';
        return (
          <div
            key={t.id}
            className={`frost-panel-elevated animate-citadel-in pointer-events-auto flex items-start justify-between gap-2 rounded-xl border px-3.5 py-2.5 ${border}`}
          >
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#EDF4FC]">{t.title}</p>
              {t.message && <p className="mt-0.5 text-[11px] text-[#7B95B5]">{t.message}</p>}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label={`Dismiss notification: ${t.title}`}
              className="text-[#7B95B5] hover:text-[#EDF4FC]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};

export const ReducedMotionFallback: React.FC<{
  title: string;
  subtitle: string;
  onEnable3D?: () => void;
}> = ({ title, subtitle, onEnable3D }) => (
  <div className="flex h-full w-full items-center justify-center bg-[radial-gradient(circle_at_25%_20%,rgba(56,189,248,0.14),transparent_48%),radial-gradient(circle_at_80%_80%,rgba(45,212,191,0.1),transparent_46%),#05090F] p-8">
    <div className="frost-panel max-w-md rounded-2xl p-6 text-center">
      <div className="mx-auto mb-3 inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#38BDF8]/30 bg-[#38BDF8]/10 text-[#38BDF8]">
        <Layers className="h-5 w-5" />
      </div>
      <h3 className="display-heading text-lg font-semibold text-[#EDF4FC]">{title}</h3>
      <p className="mt-1.5 text-xs leading-relaxed text-[#7B95B5]">{subtitle}</p>
      {onEnable3D && (
        <button
          type="button"
          onClick={onEnable3D}
          className="mt-4 rounded-xl bg-[#38BDF8] px-4 py-2 text-xs font-semibold text-[#05090F] transition hover:bg-[#7DD3FC]"
        >
          Re-enable WebGL2 3D Canvas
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
        <div className="flex h-full w-full items-center justify-center bg-[#05090F] p-6">
          <div className="frost-panel max-w-md rounded-2xl border-[#F43F5E]/40 p-6 text-center">
            <AlertTriangle className="mx-auto mb-3 h-7 w-7 text-[#F43F5E]" />
            <h3 className="display-heading text-base font-semibold text-[#EDF4FC]">
              3D Scene Recovered Safely
            </h3>
            <p className="mt-1 text-xs text-[#7B95B5]">{this.state.errorMsg}</p>
            <div className="mt-4 flex justify-center gap-2">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, errorMsg: '' })}
                className="rounded-xl border border-[#BADCFF]/20 px-3 py-1.5 text-xs text-[#EDF4FC]"
              >
                Retry 3D
              </button>
              {this.props.onFallback2D && (
                <button
                  type="button"
                  onClick={this.props.onFallback2D}
                  className="rounded-xl bg-[#38BDF8] px-3 py-1.5 text-xs font-semibold text-[#05090F]"
                >
                  Switch to 2D Mode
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
