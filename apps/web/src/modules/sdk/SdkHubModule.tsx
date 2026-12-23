import React from 'react';
import { ShieldCheck, Code2 } from 'lucide-react';
import { mountWalrusCrystal, type CrystalWidgetHandle } from '@lofi-citadel/embed-walrus-3d';
import { FrostPanel } from '../../design-system';
import { translate } from '../../i18n';
import { probeOpenApiEndpoint } from '../../lib/apiClient';
import { useCitadelStore } from '../../stores/useCitadelStore';
import { hmacSha256HexBrowser } from '../shared/securityHelpers';

export const SdkHubPanel: React.FC = () => {
  const locale = useCitadelStore((s) => s.locale);
  const activeBlobId = useCitadelStore((s) => s.activeBlobId);
  const crystalBoxRef = React.useRef<HTMLDivElement>(null);
  const widgetRef = React.useRef<CrystalWidgetHandle | null>(null);
  const [explode, setExplode] = React.useState(0.25);

  // HMAC Verifier state
  const [hmacSecret, setHmacSecret] = React.useState('citadel-demo-secret');
  const [hmacBody, setHmacBody] = React.useState('{"event":"waterDonation","liters":21250}');
  const [hmacSig, setHmacSig] = React.useState('');
  const [hmacStatus, setHmacStatus] = React.useState<string | null>(null);

  // OpenAPI Tester state
  const [endpoint, setEndpoint] = React.useState('/api/health');
  const [apiOut, setApiOut] = React.useState<string | null>(null);

  React.useEffect(() => {
    const el = crystalBoxRef.current;
    if (!el) return;
    widgetRef.current = mountWalrusCrystal(el, { blobId: activeBlobId, size: 120, explode });
    return () => {
      widgetRef.current?.dispose();
      widgetRef.current = null;
    };
  }, [activeBlobId]);

  React.useEffect(() => {
    widgetRef.current?.setExplode(explode);
  }, [explode]);

  return (
    <div className="pointer-events-auto flex w-full max-w-md flex-col gap-3 pr-0.5 sm:pr-1">
      <FrostPanel eyebrow="OPEN-SOURCE ECOSYSTEM SDKS" title={translate(locale, 'sdk.title')} subtitle={translate(locale, 'sdk.subtitle')} variant="elevated">
        <div className="flex items-center gap-3 rounded-xl border border-[#BADCFF]/12 bg-[#05090F]/75 p-2.5">
          <div ref={crystalBoxRef} className="shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-[#38BDF8]">
              <Code2 className="h-3.5 w-3.5" /> Live Embed Preview
            </p>
            <p className="tabular-mono mt-0.5 truncate text-[10px] text-[#7B95B5]">{activeBlobId}</p>
            <label className="mt-2 block text-[10px] text-[#7B95B5]">
              Explode Slivers ({Math.round(explode * 100)}%)
              <input type="range" min={0} max={1} step={0.05} value={explode} aria-label="SDK embed crystal explode amount" onChange={(e) => setExplode(Number(e.target.value))} className="mt-0.5 w-full accent-[#38BDF8]" />
            </label>
          </div>
        </div>

        {/* Interactive Yeti Shield Embed Badge Preview (@lofi-citadel/embed-sui-shield) */}
        <div className="mt-2.5 space-y-1.5 rounded-xl border border-[#2DD4BF]/25 bg-[#05090F]/70 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="tabular-mono inline-flex items-center gap-1.5 rounded-full border border-[#2DD4BF]/40 bg-[#0B121D] px-2.5 py-1 text-[10px] font-semibold text-[#2DD4BF]">
              <ShieldCheck className="h-3 w-3" /> {endpoint.includes('walrus') ? 'WALRUS CRYSTAL SDK' : 'YETI SHIELD A+ · 100/100'}
            </span>
            <button
              type="button"
              onClick={() => {
                const snippet = `import { mountWalrusCrystal } from '@lofi-citadel/embed-walrus-3d';\nmountWalrusCrystal(el, { blobId: '${activeBlobId}', size: 180 });`;
                void navigator.clipboard?.writeText(snippet);
                setHmacStatus('Copied embed snippet');
              }}
              className="rounded-lg border border-[#38BDF8]/35 px-2.5 py-1 text-[10px] font-semibold text-[#38BDF8] hover:bg-[#38BDF8]/10"
            >
              Copy Snippet
            </button>
          </div>
          <p className="tabular-mono text-[9px] text-[#7B95B5]">
            Workspace packages: <span className="text-[#EDF4FC]">@lofi-citadel/embed-walrus-3d</span> · <span className="text-[#EDF4FC]">@lofi-citadel/embed-sui-shield</span> (local workspace, npm publish pending)
          </p>
        </div>

        {/* Live WebCrypto HMAC Signer & Tamper Verifier */}
        <div className="mt-3 space-y-1.5 rounded-xl border border-[#BADCFF]/12 bg-[#05090F]/65 p-2.5 text-[10px]">
          <p className="font-semibold text-[#2DD4BF]">HMAC-SHA256 Webhook Signer & Tamper Test</p>
          <input value={hmacBody} onChange={(e) => setHmacBody(e.target.value)} className="tabular-mono w-full rounded-lg border border-[#BADCFF]/15 bg-[#05090F] px-2 py-1 text-[#EDF4FC]" />
          <div className="flex gap-1.5">
            <input value={hmacSecret} onChange={(e) => setHmacSecret(e.target.value)} className="tabular-mono min-w-0 flex-1 rounded-lg border border-[#BADCFF]/15 bg-[#05090F] px-2 py-1 text-[#7B95B5]" />
            <button
              type="button"
              onClick={async () => {
                const sig = await hmacSha256HexBrowser(hmacSecret, hmacBody);
                setHmacSig(sig);
                setHmacStatus('Signed & Valid');
              }}
              className="rounded-lg bg-[#2DD4BF] px-2.5 py-1 font-semibold text-[#05090F]"
            >
              Sign
            </button>
            <button
              type="button"
              onClick={async () => {
                const expected = await hmacSha256HexBrowser(hmacSecret, hmacBody);
                setHmacStatus(expected === hmacSig ? 'VERIFIED MATCH' : 'TAMPER DETECTED');
              }}
              className="rounded-lg border border-[#BADCFF]/20 px-2 py-1 text-[#EDF4FC]"
            >
              Verify
            </button>
          </div>
          {hmacSig && <p className="tabular-mono truncate text-[#7B95B5]">sig={hmacSig}</p>}
          {hmacStatus && (
            <p className={`font-bold ${hmacStatus === 'TAMPER DETECTED' ? 'text-[#F43F5E]' : 'text-[#2DD4BF]'}`}>{hmacStatus}</p>
          )}
        </div>

        {/* Live OpenAPI Endpoint Tester */}
        <div className="mt-3 space-y-1.5 rounded-xl border border-[#BADCFF]/12 bg-[#05090F]/65 p-2.5 text-[10px]">
          <p className="font-semibold text-[#38BDF8]">Live OpenAPI Gateway Tester</p>
          <div className="flex gap-1.5">
            <select value={endpoint} onChange={(e) => setEndpoint(e.target.value)} className="tabular-mono min-w-0 flex-1 rounded-lg border border-[#BADCFF]/15 bg-[#05090F] px-2 py-1 text-[#EDF4FC]">
              <option value="/api/health">GET /api/health</option>
              <option value="/api/openapi.json">GET /api/openapi.json</option>
              <option value="/api/squad/presets">GET /api/squad/presets</option>
              <option value="/api/foundation/summary">GET /api/foundation/summary</option>
              <option value="/api/walrus/blobs">GET /api/walrus/blobs</option>
            </select>
            <button
              type="button"
              onClick={async () => {
                const res = await probeOpenApiEndpoint(endpoint, 'GET');
                setApiOut(`${res.status || 'OFFLINE'} · ${res.latencyMs}ms\n${JSON.stringify(res.data, null, 2).slice(0, 320)}`);
              }}
              className="rounded-lg bg-[#38BDF8] px-3 py-1 font-semibold text-[#05090F]"
            >
              Run
            </button>
          </div>
          {apiOut && <pre className="tabular-mono max-h-24 overflow-auto rounded-lg bg-[#05090F] p-2 text-[9px] text-[#EDF4FC]">{apiOut}</pre>}
        </div>
      </FrostPanel>
    </div>
  );
};
