import React from 'react';
import { ExternalLink, Layers } from 'lucide-react';
import {
  fetchCetusPositionsForWalletLive,
  formatTokenPriceUsd,
  type CetusPositionStatus,
  type CetusPositionsReport,
} from '@lofi-citadel/sui-engine';

/**
 * Read-Only Cetus CLMM Position NFT Checker (`CetusPositionsCard.tsx`).
 *
 * Shown strictly inside `Check -> Inspector` for wallet targets (zero clutter on
 * coin/URL/tx audits). Uses Sui Mainnet GraphQL directly — zero `@cetusprotocol/*` SDKs.
 */

const STATUS_STYLE: Readonly<Record<CetusPositionStatus, { label: string; bg: string; fg: string }>> = {
  IN_RANGE: { label: 'IN RANGE', bg: 'var(--ok-bg)', fg: 'var(--ok)' },
  BELOW_RANGE: { label: 'BELOW RANGE', bg: 'var(--warn-bg)', fg: 'var(--warn)' },
  ABOVE_RANGE: { label: 'ABOVE RANGE', bg: 'var(--warn-bg)', fg: 'var(--warn)' },
  EMPTY_LIQUIDITY: { label: 'EMPTY', bg: 'var(--surface-inset)', fg: 'var(--text-muted)' },
  POOL_PAUSED: { label: 'POOL PAUSED', bg: 'var(--danger-bg)', fg: 'var(--danger)' },
  UNKNOWN: { label: 'UNKNOWN', bg: 'var(--surface-inset)', fg: 'var(--text-muted)' },
};

export const CetusPositionsCard: React.FC<{
  address: string;
  network: 'mainnet' | 'testnet';
}> = ({ address, network }) => {
  const [busy, setBusy] = React.useState(false);
  const [report, setReport] = React.useState<CetusPositionsReport | null>(null);

  React.useEffect(() => {
    const clean = address.trim();
    if (!/^0x[0-9a-fA-F]{1,64}$/.test(clean)) return;
    const ac = new AbortController();
    setBusy(true);
    setReport(null);
    void fetchCetusPositionsForWalletLive(clean, network, ac.signal)
      .then((res) => {
        if (!ac.signal.aborted) setReport(res);
      })
      .catch(() => {
        if (!ac.signal.aborted) {
          setReport({ status: 'error', positions: [], partialSample: false, error: 'Could not read Cetus positions right now.' });
        }
      })
      .finally(() => {
        if (!ac.signal.aborted) setBusy(false);
      });
    return () => ac.abort();
  }, [address, network]);

  if (network !== 'mainnet') return null;

  return (
    <section
      className="space-y-2.5 rounded-xl p-4"
      style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
          <Layers className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
          Cetus LP Positions (Read-Only)
        </h4>
        <div className="flex items-center gap-2">
          {report?.partialSample && (
            <span className="tabular-mono rounded px-1.5 py-0.5 text-[9.5px] font-semibold" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}>
              PARTIAL SAMPLE (first 25)
            </span>
          )}
          <span className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
            Sui Mainnet GraphQL
          </span>
        </div>
      </div>

      {busy && !report && (
        <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          Checking owned Cetus Position NFTs…
        </p>
      )}

      {report?.status === 'empty' && (
        <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          No Cetus CLMM Position NFTs held directly by this wallet.
        </p>
      )}

      {report?.status === 'error' && (
        <p className="text-[11px]" style={{ color: 'var(--warn)' }}>
          {report.error ?? 'Could not read Cetus positions right now.'}
        </p>
      )}

      {report?.status === 'ok' && report.positions.length > 0 && (
        <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
          {report.positions.map((pos) => {
            const st = STATUS_STYLE[pos.status];
            return (
              <div key={pos.objectId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-[11px]">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {pos.symbolA}/{pos.symbolB}
                    </span>
                    <span
                      className="tabular-mono rounded px-1.5 py-0.5 text-[9px] font-semibold"
                      style={{ background: st.bg, color: st.fg }}
                    >
                      {st.label}
                    </span>
                    {pos.decimalsUnverified && (
                      <span className="rounded px-1 py-0.5 text-[9px]" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}>
                        Unverified decimals
                      </span>
                    )}
                  </div>
                  <p className="tabular-mono mt-0.5 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    {pos.decimalsUnverified || pos.lowerPrice === null || pos.upperPrice === null
                      ? `Ticks [${pos.tickLower ?? '?'} .. ${pos.tickUpper ?? '?'}] · now ${pos.currentTick ?? '?'}`
                      : `${formatTokenPriceUsd(pos.lowerPrice).replace(/^\$/, '')} – ${formatTokenPriceUsd(pos.upperPrice).replace(/^\$/, '')} · now ${pos.currentPrice !== null ? formatTokenPriceUsd(pos.currentPrice).replace(/^\$/, '') : '?'}`}
                  </p>
                </div>
                <a
                  href={`https://suiscan.xyz/mainnet/object/${pos.objectId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tabular-mono inline-flex items-center gap-1 text-[10.5px] hover:underline"
                  style={{ color: 'var(--accent)' }}
                >
                  NFT {pos.objectId.slice(0, 6)}…{pos.objectId.slice(-4)} <ExternalLink className="h-2.5 w-2.5" />
                </a>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
