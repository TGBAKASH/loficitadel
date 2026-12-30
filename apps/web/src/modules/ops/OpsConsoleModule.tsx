import React from 'react';
import {
  Terminal,
  Activity,
  Download,
  Radio,
} from 'lucide-react';
import { sharedSuiTransport } from '@lofi-citadel/sui-engine';
import { FrostPanel, TelemetryMetric } from '../../design-system';
import { translate } from '../../i18n';
import {
  IS_GATEWAY_CONFIGURED,
  fetchOpsTelemetryLive,
  probeBackendHealth,
  setGatewayCircuitBreakerLive,
} from '../../lib/apiClient';
import { citadelBus } from '../../stores/citadelBus';
import { useCitadelStore } from '../../stores/useCitadelStore';

export const OpsConsolePanel: React.FC = () => {
  const locale = useCitadelStore((s) => s.locale);
  const fps = useCitadelStore((s) => s.fps);
  const p95Ms = useCitadelStore((s) => s.p95Ms);
  const hasSampledGpuMetrics = useCitadelStore((s) => s.hasSampledGpuMetrics);
  const qualityPreset = useCitadelStore((s) => s.qualityPreset);
  const is2DMode = qualityPreset === '2d';
  const showGpuMetrics = !is2DMode && hasSampledGpuMetrics && fps > 0;
  const backendMode = useCitadelStore((s) => s.backendMode);
  const backendLatencyMs = useCitadelStore((s) => s.backendLatencyMs);
  const setBackendStatus = useCitadelStore((s) => s.setBackendStatus);
  const pushToast = useCitadelStore((s) => s.pushToast);

  const paused = useCitadelStore((s) => s.circuitBreakerPaused);
  const setCircuitBreakerPaused = useCitadelStore((s) => s.setCircuitBreakerPaused);
  const pqcPosture = useCitadelStore((s) => s.pqcPosture);
  const [busFeed, setBusFeed] = React.useState(() => citadelBus.getHistory(10));
  const [transportHealth, setTransportHealth] = React.useState(() => sharedSuiTransport.getHealthSnapshot());
  const [serverMem, setServerMem] = React.useState<string>(IS_GATEWAY_CONFIGURED ? 'Checking' : 'Browser-only');
  const [adminTokenDraft, setAdminTokenDraft] = React.useState('');
  const [edgeMetrics, setEdgeMetrics] = React.useState<{ coinsScanned: number; urlsAudited: number; ptbsDryRun: number; threatsFlagged: number; storage?: string } | null>(null);
  const [cbSyncStatus, setCbSyncStatus] = React.useState<string>(
    IS_GATEWAY_CONFIGURED ? 'Ready to sync' : 'Local toggle (no API gateway configured)',
  );

  React.useEffect(() => {
    let active = true;
    fetch('/api/edge/metrics/summary')
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { storage?: string; counters?: { coinsScanned: number; urlsAudited: number; ptbsDryRun: number; threatsFlagged: number } } | null) => {
        if (active && j?.counters) setEdgeMetrics({ ...j.counters, storage: j.storage });
      })
      .catch(() => {
        // Vite-only dev without Worker
      });
    return () => {
      active = false;
    };
  }, []);

  React.useEffect(() => citadelBus.subscribe(() => {
    setBusFeed(citadelBus.getHistory(10));
    setTransportHealth(sharedSuiTransport.getHealthSnapshot());
  }), []);

  const refreshHealth = async () => {
    setTransportHealth(sharedSuiTransport.getHealthSnapshot());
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
      setServerMem('Offline');
    }
  };

  const exportDiagJson = () => {
    const safeEvents = citadelBus.getHistory(30).map((ev) => ({
      type: ev.event.type,
      at: new Date(ev.timestampMs).toISOString(),
    }));
    const payload = {
      timestampIso: new Date().toISOString(),
      fps,
      p95Ms,
      backendMode,
      backendLatencyMs,
      paused,
      recentBusEvents: safeEvents,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `glacier-diagnostics-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast({ tone: 'success', title: 'Diagnostics Exported', message: 'Saved JSON snapshot of telemetry & bus history.' });
  };

  return (
    <div className="pointer-events-auto flex w-full max-w-full flex-col gap-3 pr-0.5 sm:pr-1">
      <FrostPanel
        eyebrow="SYSTEM HEALTH & STATUS"
        title={translate(locale, 'ops.title')}
        subtitle={translate(locale, 'ops.subtitle')}
        variant="elevated"
        action={
          <span
            className="tabular-mono inline-flex items-center gap-1 rounded-[4px] border px-2 py-0.5 text-[9px] font-medium"
            style={{
              borderColor:
                backendMode === 'live_sqlite' || edgeMetrics
                  ? 'var(--ok)'
                  : IS_GATEWAY_CONFIGURED
                    ? 'var(--warn)'
                    : 'var(--line-strong)',
              color:
                backendMode === 'live_sqlite' || edgeMetrics
                  ? 'var(--ok)'
                  : IS_GATEWAY_CONFIGURED
                    ? 'var(--warn)'
                    : 'var(--text-secondary)',
            }}
          >
            <Radio className="h-2.5 w-2.5" />
            {backendMode === 'live_sqlite'
              ? `LIVE ${backendLatencyMs}ms`
              : edgeMetrics
                ? 'EDGE LIVE'
                : IS_GATEWAY_CONFIGURED
                  ? 'GATEWAY OFFLINE'
                  : 'BROWSER-ONLY'}
          </span>
        }
      >
        <div className="grid grid-cols-2 gap-2">
          <TelemetryMetric
            label="Render FPS"
            value={is2DMode ? '2D' : showGpuMetrics ? fps : '—'}
            accent="aqua"
            caption={is2DMode ? 'WebGL off' : showGpuMetrics ? undefined : 'No 3D scene active'}
          />
          <TelemetryMetric
            label="p95 Frame"
            value={showGpuMetrics ? p95Ms : '—'}
            unit={showGpuMetrics ? 'ms' : undefined}
            accent="ice"
            caption={is2DMode ? 'No canvas' : showGpuMetrics ? undefined : 'No 3D scene active'}
          />
          <TelemetryMetric label="Gateway" value={serverMem} accent="aqua" caption={IS_GATEWAY_CONFIGURED ? 'SQLite WAL' : 'Optional VITE_API_BASE_URL'} />
          <TelemetryMetric label="Posture" value={pqcPosture.toUpperCase()} accent="aqua" caption="Client crypto active" />
        </div>

        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={() => void refreshHealth()}
            className="btn-primary flex-1 rounded-[4px] py-2 text-[11px] font-medium"
          >
            Probe Gateway
          </button>
          <button
            type="button"
            onClick={exportDiagJson}
            className="btn-secondary inline-flex flex-1 items-center justify-center gap-1.5 rounded-[4px] py-2 text-[11px] font-medium"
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
            className="tabular-mono w-full rounded-[4px] border px-2.5 py-1.5 text-[10px] outline-none"
            style={{ borderColor: 'var(--line)', background: 'var(--bg)', color: 'var(--text-primary)' }}
          />
          <button
            type="button"
            onClick={async () => {
              const nextPaused = !paused;
              const reason = nextPaused ? 'Operator triggered emergency safety halt.' : '';
              setCircuitBreakerPaused(nextPaused, reason);
              if (adminTokenDraft.trim() && IS_GATEWAY_CONFIGURED) {
                const res = await setGatewayCircuitBreakerLive(nextPaused, reason, adminTokenDraft.trim());
                setCbSyncStatus(res.ok ? 'Synced to api-gateway SQLite WAL' : res.status ? `Gateway rejected (${res.status})` : 'Gateway unreachable — local halt active');
              } else {
                setCbSyncStatus(IS_GATEWAY_CONFIGURED ? 'Local toggle (no admin token)' : 'Local toggle (browser-only mode)');
              }
            }}
            className="inline-flex w-full items-center justify-center gap-2 rounded-[4px] border px-4 py-2 text-xs font-medium transition"
            style={
              paused
                ? { borderColor: 'var(--danger)', background: 'var(--danger)', color: '#ffffff' }
                : { borderColor: 'var(--warn)', background: 'transparent', color: 'var(--warn)' }
            }
          >
            <Activity className="h-4 w-4" />
            {paused ? 'Circuit Breaker ACTIVE (Click to Resume)' : translate(locale, 'ops.circuitBreaker')}
          </button>
          <p className="tabular-mono text-center text-[10px]" style={{ color: 'var(--text-muted)' }}>{cbSyncStatus}</p>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-1.5 text-[10px]">
          <div className="tabular-mono rounded-[4px] border px-2 py-1.5" style={{ borderColor: 'var(--line)', background: 'var(--bg)', color: 'var(--text-primary)' }}>
            CSP · Strict Allowlist
          </div>
          <div className="tabular-mono rounded-[4px] border px-2 py-1.5" style={{ borderColor: 'var(--line)', background: 'var(--bg)', color: 'var(--text-primary)' }}>
            Sui Network · Live
          </div>
          <div className="tabular-mono rounded-[4px] border px-2 py-1.5" style={{ borderColor: 'var(--line)', background: 'var(--bg)', color: 'var(--text-primary)' }}>
            API · {IS_GATEWAY_CONFIGURED ? 'Configured' : 'Browser-only'}
          </div>
          <div className="tabular-mono rounded-[4px] border px-2 py-1.5" style={{ borderColor: 'var(--line)', background: 'var(--bg)', color: 'var(--text-primary)' }}>
            Posture · {pqcPosture.toUpperCase()}
          </div>
        </div>

        {/* Honest System Provenance & Live vs Simulated Matrix */}
        <div className="mt-3 border-t pt-2.5" style={{ borderColor: 'var(--line)' }}>
          <p className="tabular-mono mb-1.5 text-[10px] font-medium uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
            System Provenance &amp; Trust Status
          </p>
          <div className="grid grid-cols-1 gap-1 text-[10.5px] sm:grid-cols-2">
            {[
              { name: 'Coin Caps & OTW Checks', status: 'LIVE MAINNET', color: 'var(--ok)' },
              { name: 'Pre-Sign PTB Firewall', status: 'LIVE VALIDATOR DRY-RUN', color: 'var(--ok)' },
              { name: 'Storage Fund Rent Refund (0% fee)', status: 'LIVE MAINNET BUILDER', color: 'var(--ok)' },
              { name: '5-Step Checker & Proof Chain', status: 'DETERMINISTIC + ML-DSA-65', color: 'var(--accent)' },
              { name: 'URL Phishing & RDAP Rules', status: 'SERVER EDGE ISOLATE', color: 'var(--accent)' },
              { name: '15 Simulated Attack Tests', status: 'SIMULATED_RED_TEAM + FUZZ', color: 'var(--warn)' },
              { name: 'yeti_tribunal Move Pkg', status: 'TESTNET ONLY', color: 'var(--warn)' },
              { name: 'glacier_guard Move Pkg', status: 'TESTED · PENDING EXTERNAL AUDIT', color: 'var(--warn)' },
              { name: 'AWS Nitro TEE Enclave', status: 'PROTOTYPE_NOT_DEPLOYED', color: 'var(--text-muted)' },
              ...(edgeMetrics
                ? [{
                    name: `Zero-PII Edge Counters (${edgeMetrics.storage === 'kv_backed' ? 'KV' : 'Mem'})`,
                    status: `${edgeMetrics.coinsScanned} coins · ${edgeMetrics.urlsAudited} URLs · ${edgeMetrics.ptbsDryRun} PTBs`,
                    color: 'var(--accent)',
                  }]
                : []),
            ].map((row) => (
              <div
                key={row.name}
                className="flex items-center justify-between gap-2 rounded-[4px] border px-2 py-1"
                style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}
              >
                <span className="truncate" style={{ color: 'var(--text-secondary)' }}>{row.name}</span>
                <span className="tabular-mono shrink-0 text-[9.5px] font-semibold" style={{ color: row.color }}>
                  {row.status}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Live SuiTransportPool Health Metrics (GraphQL + gRPC EWMA Latency) */}
        <div className="mt-3 border-t pt-2" style={{ borderColor: 'var(--line)' }}>
          <p className="tabular-mono mb-1.5 text-[10px]" style={{ color: 'var(--text-secondary)' }}>
            Sui Transport Pool Health ({transportHealth.length} endpoints)
          </p>
          <div className="tabular-mono max-h-28 space-y-1 overflow-y-auto text-[10px]">
            {transportHealth.map((ep) => (
              <div key={`${ep.network}-${ep.url}`} className="flex items-center justify-between gap-2 rounded-[4px] border px-2 py-1" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
                <span className="truncate" style={{ color: !ep.healthy || ep.cooldownUntilMs > Date.now() ? 'var(--danger)' : 'var(--ok)' }}>
                  [{ep.network.slice(0, 2).toUpperCase()}] {ep.kind} · {(() => { try { return new URL(ep.url).hostname; } catch { return ep.url; } })()}
                </span>
                <span className="shrink-0" style={{ color: 'var(--text-muted)' }}>
                  {Math.round(ep.ewmaLatencyMs)}ms · {ep.totalRequests - ep.totalErrors}/{ep.totalRequests}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Live Event Log */}
        <div className="mt-3 border-t pt-2" style={{ borderColor: 'var(--line)' }}>
          <p className="tabular-mono mb-1.5 flex items-center gap-1.5 text-[10px]" style={{ color: 'var(--text-secondary)' }}>
            <Terminal className="h-3 w-3" /> Live App Event Log ({busFeed.length})
          </p>
          <div className="tabular-mono max-h-28 space-y-1 overflow-y-auto text-[10px]">
            {busFeed.map((ev) => (
              <div key={ev.id} className="flex items-center justify-between gap-2 rounded-[4px] border px-2 py-1" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
                <span style={{ color: 'var(--accent)' }}>{ev.event.type}</span>
                <span style={{ color: 'var(--text-muted)' }}>{new Date(ev.timestampMs).toLocaleTimeString()}</span>
              </div>
            ))}
          </div>
        </div>
      </FrostPanel>
    </div>
  );
};
