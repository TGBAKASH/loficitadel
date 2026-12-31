import React from 'react';
import { AlertTriangle, Bot, ChevronDown, ChevronUp, ShieldCheck } from 'lucide-react';
import { verifyCapsIndependently, type IndependentVerificationResult } from '../lib/independentVerifier';

interface InterrogationResponse {
  ok: boolean;
  provenance: 'LIVE_WORKERS_AI' | 'LIVE_GROQ' | 'LIVE_GEMINI' | 'DETERMINISTIC_FALLBACK';
  model: string;
  target: string;
  packageId: string;
  verdict: 'CLEAN_IMMUTABLE' | 'PRIVILEGED_CAUTION' | 'EXPLOIT_OR_RUG_VECTOR' | 'UNVERIFIED';
  injectionQuarantined: boolean;
  truncated?: boolean;
  plainSummary: string;
  attackHypotheses: Array<{
    evidenceId?: string;
    vector: string;
    citation: string;
    scenario: string;
    severity: 'high' | 'medium' | 'info';
  }>;
  mitigations: string[];
  evidenceSummary?: {
    mystenBlocked: boolean;
    hasActiveDenyCap: boolean;
    hasMutableTreasuryCap: boolean;
    packageVersion: number | null;
    liquidityUsd: number | null;
    abiFlagsCount: number;
    truncated?: boolean;
  };
  disclaimer: string;
}

export interface AiHolderAttributionProp {
  supplyBasis: 'total_supply' | 'sample_only';
  coverageOfTotalSupplyPct: number | null;
  attributionStatus?: string;
  attributionConfidence?: string;
  categories?: ReadonlyArray<{
    category: string;
    sharePctOfTotalSupply: number | null;
    sharePctOfObservedSample: number;
    addressCount: number;
  }>;
  topWarnings?: ReadonlyArray<{
    code: string;
    severity: 'high' | 'medium' | 'info';
    whatWasDetected: string;
    classification: string;
    supportingEvidence: string;
    whatRemainsUnknown: string;
  }>;
}

export const AiInterrogationCard: React.FC<{
  target: string;
  network: 'mainnet' | 'testnet';
  holderAttribution?: AiHolderAttributionProp | null;
}> = ({ target, network, holderAttribution = null }) => {
  const [open, setOpen] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [data, setData] = React.useState<InterrogationResponse | null>(null);
  const [directCheck, setDirectCheck] = React.useState<IndependentVerificationResult | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const attrKey = React.useMemo(
    () =>
      holderAttribution
        ? JSON.stringify({
            b: holderAttribution.supplyBasis,
            c: holderAttribution.coverageOfTotalSupplyPct,
            s: holderAttribution.attributionStatus ?? '',
            cf: holderAttribution.attributionConfidence ?? '',
            cats: (holderAttribution.categories ?? []).map((cat) => [
              cat.category,
              cat.sharePctOfTotalSupply,
              cat.sharePctOfObservedSample,
              cat.addressCount,
            ]),
            warn: (holderAttribution.topWarnings ?? []).map((w) => [w.code, w.severity]),
          })
        : '',
    [holderAttribution],
  );

  React.useEffect(() => {
    if (!target) return;
    const ac = new AbortController();
    setBusy(true);
    setError(null);
    setData(null);
    setDirectCheck(null);
    fetch('/api/edge/ai/interrogate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        target,
        network,
        ...(holderAttribution ? { holderAttribution } : {}),
      }),
      signal: ac.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return (await r.json()) as InterrogationResponse;
      })
      .then((json) => {
        if (!ac.signal.aborted && json.ok) {
          setData(json);
          if (json.evidenceSummary && json.target.includes('::')) {
            void verifyCapsIndependently(
              {
                coinType: json.target,
                packageId: json.packageId,
                network,
                hasActiveDenyCap: json.evidenceSummary.hasActiveDenyCap,
                hasMutableTreasuryCap: json.evidenceSummary.hasMutableTreasuryCap,
                packageVersion: json.evidenceSummary.packageVersion ?? undefined,
              },
              ac.signal,
            ).then((res) => {
              if (!ac.signal.aborted) setDirectCheck(res);
            }).catch(() => {});
          }
        }
      })
      .catch(() => {
        if (!ac.signal.aborted) setError('AI contract analysis is currently unavailable.');
      })
      .finally(() => {
        if (!ac.signal.aborted) setBusy(false);
      });
    return () => ac.abort();
  }, [target, network, attrKey]);

  if (error) return null;

  const badgeTone =
    data?.verdict === 'EXPLOIT_OR_RUG_VECTOR'
      ? { bg: 'var(--danger-bg)', fg: 'var(--danger)' }
      : data?.verdict === 'PRIVILEGED_CAUTION' || data?.verdict === 'UNVERIFIED'
        ? { bg: 'var(--warn-bg)', fg: 'var(--warn)' }
        : { bg: 'var(--ok-bg)', fg: 'var(--ok)' };

  return (
    <section
      className="rounded-xl p-4"
      style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 text-left"
      >
        <div className="flex flex-wrap items-center gap-2">
          <Bot className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
          <h4 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            AI Contract Interrogation (Move ABI + Attack Paths)
          </h4>
          {data && (
            <span
              className="tabular-mono rounded px-1.5 py-0.5 text-[9.5px] font-semibold"
              style={{ background: 'var(--surface-inset)', color: data.provenance === 'DETERMINISTIC_FALLBACK' ? 'var(--text-muted)' : 'var(--accent)' }}
            >
              {data.provenance === 'LIVE_WORKERS_AI' ? 'LIVE AI' : data.provenance === 'DETERMINISTIC_FALLBACK' ? 'STATIC ABI' : data.provenance}
            </span>
          )}
          {data?.injectionQuarantined && (
            <span className="rounded px-1.5 py-0.5 text-[9.5px] font-semibold" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}>
              Injection Quarantined
            </span>
          )}
          {data?.truncated && (
            <span className="rounded px-1.5 py-0.5 text-[9.5px] font-semibold" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}>
              Partial Module Sample
            </span>
          )}
        </div>
        {open ? <ChevronUp className="h-4 w-4" style={{ color: 'var(--text-muted)' }} /> : <ChevronDown className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />}
      </button>

      {open && (
        <div className="mt-3 space-y-3 text-[12px]">
          {directCheck?.code === 'WORKER_MISMATCH_DETECTED' && (
            <div
              role="alert"
              className="rounded-lg border p-3 text-[11.5px]"
              style={{ borderColor: 'var(--danger)', background: 'var(--danger-bg)', color: 'var(--danger)' }}
            >
              <strong>WORKER_MISMATCH_DETECTED:</strong> On-chain check disagrees with the API:{' '}
              {directCheck.mismatches.join(' · ')}
            </div>
          )}
          {directCheck?.code === 'VERIFIED_MATCH' && (
            <p className="tabular-mono text-[10px]" style={{ color: 'var(--ok)' }}>
              ✓ Browser on-chain cross-check matched API cap &amp; version report.
            </p>
          )}
          {busy && !data && (
            <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              Decompiling normalized Move modules &amp; checking Nemo / Typus / Kai / Cetus exploit signatures…
            </p>
          )}
          {data && (
            <>
              <div
                className="flex flex-wrap items-start gap-2 rounded-lg p-3"
                style={{ background: badgeTone.bg, color: badgeTone.fg }}
              >
                {data.verdict === 'CLEAN_IMMUTABLE' ? (
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <p className="text-[12px] leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                  {data.plainSummary}
                </p>
              </div>

              {data.attackHypotheses.length > 0 && (
                <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                  {data.attackHypotheses.map((h, i) => (
                    <div key={`${h.citation}-${i}`} className="py-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="rounded px-1.5 py-0.5 text-[9.5px] font-semibold uppercase"
                          style={{
                            background: h.severity === 'high' ? 'var(--danger-bg)' : h.severity === 'medium' ? 'var(--warn-bg)' : 'var(--accent-soft)',
                            color: h.severity === 'high' ? 'var(--danger)' : h.severity === 'medium' ? 'var(--warn)' : 'var(--accent)',
                          }}
                        >
                          {h.severity}
                        </span>
                        {h.evidenceId && (
                          <code className="tabular-mono rounded px-1 py-0.5 text-[9.5px] font-semibold" style={{ background: 'var(--surface-inset)', color: 'var(--accent)' }}>
                            {h.evidenceId}
                          </code>
                        )}
                        <strong className="text-[11.5px]" style={{ color: 'var(--text-primary)' }}>{h.vector}</strong>
                        <code className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>{h.citation}</code>
                      </div>
                      <p className="mt-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>{h.scenario}</p>
                    </div>
                  ))}
                </div>
              )}

              <p className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                {data.disclaimer}
              </p>
            </>
          )}
        </div>
      )}
    </section>
  );
};
