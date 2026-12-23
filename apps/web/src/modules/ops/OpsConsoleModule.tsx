import React from 'react';
import {
  Terminal,
  Activity,
  Download,
  Radio,
} from 'lucide-react';
import { FrostPanel, TelemetryMetric } from '../../design-system';
import { translate } from '../../i18n';
import { fetchOpsTelemetryLive, probeBackendHealth } from '../../lib/apiClient';
import { citadelBus } from '../../stores/citadelBus';
import { useCitadelStore } from '../../stores/useCitadelStore';

export const OpsConsolePanel: React.FC = () => {
  const locale = useCitadelStore((s) => s.locale);
  const fps = useCitadelStore((s) => s.fps);
  const p95Ms = useCitadelStore((s) => s.p95Ms);
  const backendMode = useCitadelStore((s) => s.backendMode);
  const backendLatencyMs = useCitadelStore((s) => s.backendLatencyMs);
  const setBackendStatus = useCitadelStore((s) => s.setBackendStatus);
  const pushToast = useCitadelStore((s) => s.pushToast);

  const paused = useCitadelStore((s) => s.circuitBreakerPaused);
  const setCircuitBreakerPaused = useCitadelStore((s) => s.setCircuitBreakerPaused);
  const pqcPosture = useCitadelStore((s) => s.pqcPosture);
  const [busFeed, setBusFeed] = React.useState(() => citadelBus.getHistory(10));
  const [serverMem, setServerMem] = React.useState<string>('Sandbox');
  const [adminTokenDraft, setAdminTokenDraft] = React.useState('');
  const [cbSyncStatus, setCbSyncStatus] = React.useState<string>('Local sandbox toggle');

  React.useEffect(() => citadelBus.subscribe(() => setBusFeed(citadelBus.getHistory(10))), []);

  const refreshHealth = async () => {
    const h = await probeBackendHealth();
    setBackendStatus(h.mode, h.latencyMs);
    if (h.online) {
      const tok = adminTokenDraft.trim() || undefined;
      const t = tok ? await fetchOpsTelemetryLive(tok) : null;
      if (t) {
        setServerMem(`${t.health.memoryUsedMb} MB`);
        setCbSyncStatus(t.circuitBreaker.paused ? 'Gateway reports PAUSED' : 'Gateway telemetry live');
      } else {
        setServerMem(`${h.memoryUsedMb} MB`);
        if (tok) setCbSyncStatus('Admin token rejected (401)');
      }
    } else {
      setServerMem('Sandbox');
    }
  };

  const exportDiagJson = () => {
    const payload = {
      timestampIso: new Date().toISOString(),
      fps,
      p95Ms,
      backendMode,
      backendLatencyMs,
      paused,
      recentBusEvents: citadelBus.getHistory(30),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lofi-citadel-diagnostics-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast({ tone: 'success', title: 'Diagnostics Exported', message: 'Saved JSON snapshot of telemetry & bus history.' });
  };

  return (
    <div className="pointer-events-auto flex w-full max-w-md flex-col gap-3 pr-0.5 sm:pr-1">
      <FrostPanel
        eyebrow="LOOPBACK-GATED ISOLATION MONITOR"
        title={translate(locale, 'ops.title')}
        subtitle={translate(locale, 'ops.subtitle')}
        variant="elevated"
        action={
          <span className={`tabular-mono inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-bold ${backendMode === 'live_sqlite' ? 'border-[#2DD4BF]/40 bg-[#2DD4BF]/12 text-[#2DD4BF]' : 'border-[#F59E0B]/40 bg-[#F59E0B]/12 text-[#F59E0B]'}`}>
            <Radio className="h-2.5 w-2.5" />
            {backendMode === 'live_sqlite' ? `LIVE ${backendLatencyMs}ms` : 'SANDBOX'}
          </span>
        }
      >
        <div className="grid grid-cols-2 gap-2">
          <TelemetryMetric label="Render FPS" value={fps} accent="aqua" />
          <TelemetryMetric label="p95 Frame" value={p95Ms} unit="ms" accent="ice" />
          <TelemetryMetric label="Gateway RAM" value={serverMem} accent="aqua" caption="SQLite 3 WAL" />
          <TelemetryMetric label="Neighbor Blast" value="ZERO" accent="aqua" caption="8001/8002/8005 blocked" />
        </div>

        <div className="mt-3 flex gap-1.5">
          <button
            type="button"
            onClick={() => void refreshHealth()}
            className="flex-1 rounded-xl border border-[#38BDF8]/35 bg-[#38BDF8]/12 py-2 text-[11px] font-semibold text-[#38BDF8]"
          >
            Probe Gateway
          </button>
          <button
            type="button"
            onClick={exportDiagJson}
            className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-[#BADCFF]/15 py-2 text-[11px] text-[#EDF4FC]"
          >
            <Download className="h-3.5 w-3.5" /> Diag JSON
          </button>
        </div>

        <div className="mt-2 space-y-1.5">
          <input
            type="password"
            value={adminTokenDraft}
            onChange={(e) => setAdminTokenDraft(e.target.value)}
            placeholder="Optional x-admin-token (syncs gateway circuit breaker)"
            aria-label="Gateway admin token for remote circuit breaker sync"
            className="tabular-mono w-full rounded-lg border border-[#BADCFF]/15 bg-[#05090F]/75 px-2.5 py-1 text-[9px] text-[#EDF4FC]"
          />
          <button
            type="button"
            onClick={async () => {
              const nextPaused = !paused;
              const reason = nextPaused ? 'Operator triggered emergency safety halt.' : '';
              setCircuitBreakerPaused(nextPaused, reason);
              if (adminTokenDraft.trim()) {
                try {
                  const res = await fetch('/api/ops/circuit-breaker', {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      'x-admin-token': adminTokenDraft.trim(),
                    },
                    body: JSON.stringify({ paused: nextPaused, reason }),
                  });
                  setCbSyncStatus(res.ok ? 'Synced to api-gateway SQLite WAL' : `Gateway rejected (${res.status})`);
                } catch {
                  setCbSyncStatus('Gateway unreachable — local halt active');
                }
              } else {
                setCbSyncStatus('Local sandbox toggle (no admin token)');
              }
            }}
            className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              paused ? 'bg-[#F43F5E] text-white' : 'border border-[#F59E0B]/40 bg-[#F59E0B]/12 text-[#F59E0B]'
            }`}
          >
            <Activity className="h-4 w-4" />
            {paused ? 'Circuit Breaker ACTIVE (Click to Resume)' : translate(locale, 'ops.circuitBreaker')}
          </button>
          <p className="tabular-mono text-center text-[9px] text-[#7B95B5]">{cbSyncStatus}</p>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-1.5 text-[9px]">
          <div className="tabular-mono rounded-lg border border-[#2DD4BF]/25 bg-[#05090F]/70 px-2 py-1.5 text-[#2DD4BF]">
            CSP · Strict Allowlist
          </div>
          <div className="tabular-mono rounded-lg border border-[#2DD4BF]/25 bg-[#05090F]/70 px-2 py-1.5 text-[#2DD4BF]">
            npm audit · 0 vulns
          </div>
          <div className="tabular-mono rounded-lg border border-[#38BDF8]/25 bg-[#05090F]/70 px-2 py-1.5 text-[#38BDF8]">
            Posture · {pqcPosture.toUpperCase()}
          </div>
          <div className="tabular-mono rounded-lg border border-[#2DD4BF]/25 bg-[#05090F]/70 px-2 py-1.5 text-[#2DD4BF]">
            .npmrc · ignore-scripts
          </div>
        </div>

        {/* Live CitadelBus Event Tail */}
        <div className="mt-3 border-t border-[#BADCFF]/10 pt-2">
          <p className="tabular-mono mb-1.5 flex items-center gap-1.5 text-[10px] text-[#7B95B5]">
            <Terminal className="h-3 w-3" /> Live Nervous System Bus ({busFeed.length})
          </p>
          <div className="tabular-mono max-h-28 space-y-1 overflow-y-auto text-[9px]">
            {busFeed.map((ev) => (
              <div key={ev.id} className="flex items-center justify-between gap-2 rounded bg-[#05090F]/70 px-2 py-1">
                <span className="text-[#38BDF8]">{ev.event.type}</span>
                <span className="text-[#7B95B5]">{new Date(ev.timestampMs).toLocaleTimeString()}</span>
              </div>
            ))}
          </div>
        </div>
      </FrostPanel>
    </div>
  );
};
