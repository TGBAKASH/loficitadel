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
}> = ({ open, items, placeholder = 'Jump to a page or action…', emptyLabel = 'No matching actions.', onClose }) => {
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
      className="fixed inset-0 z-[80] flex items-start justify-center bg-black/70 px-4 pt-20"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
    >
      <div
        className="frost-panel-elevated animate-citadel-in w-full max-w-xl overflow-hidden rounded-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-[#2A241C] px-4 py-3">
          <Search className="h-4 w-4 text-[#D4A84F]" />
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
            className="w-full bg-transparent text-sm text-[#F3EFE6] outline-none placeholder:text-[#958B7B]"
          />
          <button type="button" onClick={onClose} aria-label="Close command palette" className="text-[#958B7B] hover:text-[#F3EFE6]">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <p className="px-3 py-8 text-center text-xs text-[#958B7B]">{emptyLabel}</p>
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
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left transition ${
                  idx === activeIdx ? 'bg-[#211A0E] text-[#F3EFE6]' : 'text-[#F3EFE6]/85 hover:bg-[#1E1A14]'
                }`}
              >
                <div>
                  <p className="text-xs font-medium">{item.label}</p>
                  <p className="text-[10px] text-[#958B7B]">{item.category}</p>
                </div>
                <div className="flex items-center gap-2">
                  {item.hint && <span className="tabular-mono text-[10px] text-[#D4A84F]">{item.hint}</span>}
                  {idx === activeIdx && <CornerDownLeft className="h-3.5 w-3.5 text-[#D4A84F]" />}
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
    <div className="pointer-events-none fixed inset-x-3 bottom-4 z-[2600] flex flex-col gap-2 sm:left-auto sm:right-5 sm:bottom-5 sm:w-80">
      {toasts.map((t) => {
        const border =
          t.tone === 'success'
            ? 'border-[#2E4638]'
            : t.tone === 'warning'
              ? 'border-[#4A3C24]'
              : t.tone === 'error'
                ? 'border-[#592C2C]'
                : 'border-[#3A3227]';
        const dot =
          t.tone === 'success'
            ? 'bg-[#4FAE7B]'
            : t.tone === 'warning'
              ? 'bg-[#E8C474]'
              : t.tone === 'error'
                ? 'bg-[#D95F5F]'
                : 'bg-[#D4A84F]';
        return (
          <div
            key={t.id}
            className={`frost-panel-elevated animate-citadel-in pointer-events-auto flex items-start justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 ${border}`}
          >
            <div className="flex min-w-0 items-start gap-2.5">
              <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#F3EFE6]">{t.title}</p>
                {t.message && <p className="mt-0.5 text-[11px] text-[#958B7B]">{t.message}</p>}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label={`Dismiss notification: ${t.title}`}
              className="text-[#958B7B] hover:text-[#F3EFE6]"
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
  <div className="flex h-full w-full items-center justify-center bg-[#090806] p-8">
    <div className="frost-panel max-w-md rounded-xl p-6 text-center">
      <div className="mx-auto mb-3 inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#4A3C24] bg-[#211A0E] text-[#D4A84F]">
        <Layers className="h-5 w-5" />
      </div>
      <h3 className="display-heading text-lg font-semibold text-[#F3EFE6]">{title}</h3>
      <p className="mt-1.5 text-xs leading-relaxed text-[#958B7B]">{subtitle}</p>
      {onEnable3D && (
        <button
          type="button"
          onClick={onEnable3D}
          className="gold-cta mt-4 rounded-lg px-4 py-2 text-xs font-semibold"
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
        <div className="flex h-full w-full items-center justify-center bg-[#090806] p-6">
          <div className="frost-panel max-w-md rounded-xl border-[#592C2C] p-6 text-center">
            <AlertTriangle className="mx-auto mb-3 h-7 w-7 text-[#D95F5F]" />
            <h3 className="display-heading text-base font-semibold text-[#F3EFE6]">
              View Recovered Safely
            </h3>
            <p className="mt-1 text-xs text-[#958B7B]">{this.state.errorMsg}</p>
            <div className="mt-4 flex justify-center gap-2">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, errorMsg: '' })}
                className="rounded-lg border border-[#2A241C] px-3 py-1.5 text-xs text-[#F3EFE6]"
              >
                Retry
              </button>
              {this.props.onFallback2D && (
                <button
                  type="button"
                  onClick={this.props.onFallback2D}
                  className="gold-cta rounded-lg px-3 py-1.5 text-xs font-semibold"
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
