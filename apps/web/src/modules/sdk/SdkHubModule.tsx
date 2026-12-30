import React from 'react';
import { ShieldCheck, Code2 } from 'lucide-react';
import { LOFI_COIN_TYPE } from '@lofi-citadel/shared-types';
import { MAINNET_PROOF_REGISTRY } from '@lofi-citadel/sui-engine';
import { mountWalrusCrystal, type CrystalWidgetHandle } from '@lofi-citadel/embed-walrus-3d';
import { FrostPanel } from '../../design-system';
import { translate } from '../../i18n';
import { probeOpenApiEndpoint } from '../../lib/apiClient';
import { useCitadelStore } from '../../stores/useCitadelStore';
import { hmacSha256HexBrowser } from '../shared/securityHelpers';

export const SdkHubPanel: React.FC = () => {
  const locale = useCitadelStore((s) => s.locale);
  const activeBlobId = useCitadelStore((s) => s.activeBlobId);
  const previewBlobId = activeBlobId.trim() || 'sample_walrus_preview';
  const crystalBoxRef = React.useRef<HTMLDivElement>(null);
  const widgetRef = React.useRef<CrystalWidgetHandle | null>(null);
  const [explode, setExplode] = React.useState(0.25);

  // HMAC Verifier state
  const [hmacSecret, setHmacSecret] = React.useState('replace-with-your-webhook-secret');
  const [hmacBody, setHmacBody] = React.useState('{"event":"waterDonation","liters":21250}');
  const [hmacSig, setHmacSig] = React.useState('');
  const [hmacStatus, setHmacStatus] = React.useState<string | null>(null);

  // OpenAPI & Edge Tester state (defaults to live Cloudflare Edge health route)
  const [endpoint, setEndpoint] = React.useState('/api/edge/health');
  const [apiOut, setApiOut] = React.useState<string | null>(null);

  React.useEffect(() => {
    const el = crystalBoxRef.current;
    if (!el) return;
    widgetRef.current = mountWalrusCrystal(el, { blobId: previewBlobId, size: 120, explode });
    return () => {
      widgetRef.current?.dispose();
      widgetRef.current = null;
    };
  }, [previewBlobId]);

  React.useEffect(() => {
    widgetRef.current?.setExplode(explode);
  }, [explode]);

  return (
    <div className="pointer-events-auto flex w-full max-w-full flex-col gap-3 pr-0.5 sm:pr-1">
      <FrostPanel eyebrow="OPEN-SOURCE ECOSYSTEM SDKS" title={translate(locale, 'sdk.title')} subtitle={translate(locale, 'sdk.subtitle')} variant="elevated">
        <div className="flex items-center gap-3 rounded-[4px] border p-2.5" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
          <div ref={crystalBoxRef} className="shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
              <Code2 className="h-3.5 w-3.5" style={{ color: 'var(--text-secondary)' }} /> Live Embed Widget
            </p>
            <p className="tabular-mono mt-0.5 truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
              {activeBlobId ? activeBlobId : `${previewBlobId} (preview — upload in Storage for live Blob ID)`}
            </p>
            <label className="mt-2 block text-[10px]" style={{ color: 'var(--text-secondary)' }}>
              Separate Data Shards ({Math.round(explode * 100)}%)
              <input type="range" min={0} max={1} step={0.05} value={explode} aria-label="SDK embed crystal explode amount" onChange={(e) => setExplode(Number(e.target.value))} className="mt-0.5 w-full" style={{ accentColor: 'var(--accent)' }} />
            </label>
          </div>
        </div>

        {/* Interactive Yeti Shield Embed Badge Preview (@lofi-citadel/embed-sui-shield) */}
        <div className="mt-2.5 space-y-1.5 rounded-[4px] border p-2.5" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
          <div className="flex items-center justify-between gap-2">
            <span className="tabular-mono inline-flex items-center gap-1.5 rounded-[4px] border px-2 py-1 text-[10px] font-medium" style={{ borderColor: 'var(--line)', background: 'var(--surface)', color: 'var(--ok)' }}>
              <ShieldCheck className="h-3 w-3" /> BADGE PREVIEW · VERIFIED
            </span>
            <button
              type="button"
              onClick={() => {
                const snippet = `import { mountWalrusCrystal } from '@lofi-citadel/embed-walrus-3d';\nmountWalrusCrystal(el, { blobId: '${previewBlobId}', size: 180 });`;
                void navigator.clipboard?.writeText(snippet).catch(() => {});
                setHmacStatus('Copied embed snippet');
              }}
              className="btn-secondary rounded-[4px] px-2.5 py-1 text-[10px] font-medium"
            >
              Copy Snippet
            </button>
          </div>
          <p className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
            Workspace packages: <span style={{ color: 'var(--text-primary)' }}>@lofi-citadel/embed-walrus-3d</span> · <span style={{ color: 'var(--text-primary)' }}>@lofi-citadel/embed-sui-shield</span> (local workspace, npm publish pending)
          </p>
        </div>

        {/* Live WebCrypto HMAC Signer & Tamper Verifier */}
        <div className="mt-3 space-y-1.5 rounded-[4px] border p-2.5 text-[10px]" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
          <p className="font-medium" style={{ color: 'var(--text-primary)' }}>HMAC-SHA256 Webhook Signer & Tamper Test</p>
          <input
            value={hmacBody}
            onChange={(e) => setHmacBody(e.target.value)}
            aria-label="Webhook payload JSON"
            className="tabular-mono w-full rounded-[4px] border px-2 py-1.5 outline-none"
            style={{ borderColor: 'var(--line)', background: 'var(--surface)', color: 'var(--text-primary)' }}
          />
          <div className="flex flex-wrap gap-1.5 sm:flex-nowrap">
            <input
              value={hmacSecret}
              onChange={(e) => setHmacSecret(e.target.value)}
              aria-label="Webhook HMAC secret"
              className="tabular-mono min-w-0 flex-1 basis-32 rounded-[4px] border px-2 py-1.5 outline-none"
              style={{ borderColor: 'var(--line)', background: 'var(--surface)', color: 'var(--text-secondary)' }}
            />
            <button
              type="button"
              onClick={async () => {
                const sig = await hmacSha256HexBrowser(hmacSecret, hmacBody);
                setHmacSig(sig);
                setHmacStatus('Signed & Valid');
              }}
              className="btn-primary rounded-[4px] px-2.5 py-1 font-medium"
            >
              Sign
            </button>
            <button
              type="button"
              onClick={async () => {
                if (!hmacSig.trim()) {
                  setHmacStatus('Click Sign first (or paste an HMAC signature) before verifying.');
                  return;
                }
                const expected = await hmacSha256HexBrowser(hmacSecret, hmacBody);
                setHmacStatus(expected === hmacSig.trim() ? 'VERIFIED MATCH' : 'TAMPER DETECTED');
              }}
              className="btn-secondary rounded-[4px] px-2.5 py-1"
            >
              Verify
            </button>
          </div>
          {hmacSig && <p className="tabular-mono truncate" style={{ color: 'var(--text-muted)' }}>sig={hmacSig}</p>}
          {hmacStatus && (
            <p className="font-medium" style={{ color: hmacStatus === 'TAMPER DETECTED' ? 'var(--danger)' : hmacStatus.startsWith('Click Sign') ? 'var(--warn)' : 'var(--ok)' }}>{hmacStatus}</p>
          )}
        </div>

        {/* Live Edge & OpenAPI Endpoint Tester */}
        <div className="mt-3 space-y-1.5 rounded-[4px] border p-2.5 text-[10px]" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
          <p className="font-medium" style={{ color: 'var(--text-primary)' }}>Edge &amp; OpenAPI Gateway Tester</p>
          <div className="flex gap-1.5">
            <select
              value={endpoint}
              onChange={(e) => setEndpoint(e.target.value)}
              aria-label="Edge or OpenAPI endpoint to test"
              className="tabular-mono min-w-0 flex-1 rounded-[4px] border px-2 py-1.5 outline-none"
              style={{ borderColor: 'var(--line)', background: 'var(--surface)', color: 'var(--text-primary)' }}
            >
              <option value="/api/edge/health">GET /api/edge/health (Build Version &amp; AI Status)</option>
              <option value="/llms.txt">GET /llms.txt (Agent Discovery)</option>
              <option value="/.well-known/mcp.json">GET /.well-known/mcp.json (Read-Only MCP Spec)</option>
              <option value="/api/edge/v1/url-audit?url=https%3A%2F%2Fapp.cetus.zone">GET /api/edge/v1/url-audit (Edge RDAP + Blocklist)</option>
              <option value="/api/edge/metrics/summary">GET /api/edge/metrics/summary (Zero-PII Counters)</option>
              <option value="/api/edge/deepbook/pools">GET /api/edge/deepbook/pools (Edge Live)</option>
              <option value="/api/edge/deepbook/summary">GET /api/edge/deepbook/summary (Edge Live)</option>
              <option value="/api/edge/intel/navi-pools">GET /api/edge/intel/navi-pools (Edge Live)</option>
              <option value="/api/edge/intel/suilend">GET /api/edge/intel/suilend (Suilend TVL Proxy)</option>
              <option value="/api/edge/intel/tvl-cliffs">GET /api/edge/intel/tvl-cliffs (24h TVL Cliff Alerts)</option>
              <option value="/api/edge/intel/perps">GET /api/edge/intel/perps (Aftermath Perps Live)</option>
              <option value="/api/health">GET /api/health (Optional Gateway)</option>
              <option value="/api/openapi.json">GET /api/openapi.json (Optional Gateway)</option>
            </select>
            <button
              type="button"
              onClick={async () => {
                if (endpoint.startsWith('/api/edge/') || endpoint === '/llms.txt' || endpoint === '/.well-known/mcp.json') {
                  const t0 = performance.now();
                  try {
                    const r = await fetch(endpoint);
                    const ct = r.headers.get('content-type') ?? '';
                    const bodyText = ct.includes('json')
                      ? JSON.stringify(await r.json(), null, 2)
                      : await r.text();
                    setApiOut(`${r.status} · ${Math.round(performance.now() - t0)}ms\n${bodyText.slice(0, 320)}`);
                  } catch (err) {
                    setApiOut(`EDGE ERROR · ${err instanceof Error ? err.message : 'unreachable'}`);
                  }
                  return;
                }
                const res = await probeOpenApiEndpoint(endpoint, 'GET');
                setApiOut(`${res.status || 'OFFLINE'} · ${res.latencyMs}ms\n${JSON.stringify(res.data, null, 2).slice(0, 320)}`);
              }}
              className="btn-primary rounded-[4px] px-3 py-1 font-medium"
            >
              Run
            </button>
          </div>
          {apiOut && <pre tabIndex={0} className="tabular-mono max-h-24 overflow-auto rounded-[4px] border p-2 text-[10px]" style={{ borderColor: 'var(--line)', background: 'var(--surface)', color: 'var(--text-primary)' }}>{apiOut}</pre>}
        </div>

        {/* Wallet & DeFAI Agent 10-Line Pre-Sign Integration Snippet */}
        <div className="mt-3 space-y-1.5 rounded-[4px] border p-2.5 text-[10px]" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
          <p className="font-medium" style={{ color: 'var(--text-primary)' }}>Wallet &amp; DeFAI Agent Pre-Sign API (No API Key Required)</p>
          <pre tabIndex={0} className="tabular-mono overflow-x-auto rounded-[4px] border p-2 text-[9.5px] leading-relaxed" style={{ borderColor: 'var(--line)', background: 'var(--surface)', color: 'var(--text-primary)' }}>{`// 1. Unified Agent-to-Agent Check (coinType, Move package, or URL)
const check = await fetch('/api/edge/v1/agent-check', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ target: '${LOFI_COIN_TYPE}', network: 'mainnet' }),
}).then(r => r.json());
if (!check.safeToProceed) throw new Error(check.summary);

// 2. Dry-run unsigned Sui PTB before asking user / agent to sign
const sim = await fetch('/api/edge/v1/ptb-dryrun', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ txBytesBase64, network: 'mainnet' }),
}).then(r => r.json());

// MCP manifest: /.well-known/mcp.json · Agent index: /llms.txt`}</pre>
          <div className="mt-2 space-y-1 border-t pt-2" style={{ borderColor: 'var(--line)' }}>
            <p className="font-medium" style={{ color: 'var(--text-primary)' }}>Public Mainnet Proof Registry</p>
            {MAINNET_PROOF_REGISTRY.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 text-[9.5px]">
                <span style={{ color: 'var(--text-secondary)' }}>{p.title}</span>
                {p.status === 'VERIFIED_ON_CHAIN' && p.suiscanUrl ? (
                  <a href={p.suiscanUrl} target="_blank" rel="noopener noreferrer" className="tabular-mono underline" style={{ color: 'var(--ok)' }}>
                    {p.txDigest?.slice(0, 10)}… ↗
                  </a>
                ) : (
                  <span className="tabular-mono rounded px-1.5 py-0.5" style={{ background: 'var(--surface-inset)', color: 'var(--warn)' }}>
                    {p.status === 'DEFERRED_AUDIT_MULTISIG' ? 'Deferred (Audit + Multisig)' : 'Pending Mainnet Execution'}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      </FrostPanel>
    </div>
  );
};
