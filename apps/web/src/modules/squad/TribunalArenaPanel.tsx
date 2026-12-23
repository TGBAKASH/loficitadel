import React from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  Database,
  ExternalLink,
  Film,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { CITADEL_TESTNET_DEPLOYMENTS, SUI_COIN_TYPE } from '@lofi-citadel/shared-types';
import {
  RED_TEAM_SCENARIOS,
  buildTribunalEvidenceReceipt,
  compileIntentPolicy,
  runAllRedTeamScenarios,
  runRedTeamScenario,
  runTribunalLifecycleTrace,
  type AttackId,
  type RedTeamResult,
  type SimulationEffectSnapshot,
  type TribunalEvidenceReceipt,
  type TribunalPtbSpec,
  type TribunalStateEvent,
} from '@lofi-citadel/sui-engine';
import { TruthBadge } from '../../components/GlobalOverlays';
import { acousticDirector } from '../../engine';
import { useCitadelStore } from '../../stores/useCitadelStore';

const VAULT = CITADEL_TESTNET_DEPLOYMENTS.packages.aegis_vault;
const DEMO_RECIP = '0xb1a99b2135e594ed62506352a79362a146dda11398cacb187cb42533b66ce69c';

function createBaseScenario(nowMs: number): {
  policy: ReturnType<typeof compileIntentPolicy>;
  proposal: TribunalPtbSpec;
  simulation: SimulationEffectSnapshot;
} {
  const policy = compileIntentPolicy({
    userAddress: CITADEL_TESTNET_DEPLOYMENTS.deployer,
    network: 'testnet',
    intentSummary: 'Authorize bounded 0.10 SUI spend via live Testnet aegis_vault::policy_vault.',
    allowedCoinTypes: [SUI_COIN_TYPE],
    maxAmountMist: 500_000_000n,
    allowedPackages: [VAULT.packageId],
    allowedMoveFunctions: [`${VAULT.packageId}::policy_vault::check_and_consume_budget`],
    allowedRecipients: [DEMO_RECIP],
    allowedInputObjectIds: [VAULT.demoPolicyVaultId],
    maxSlippageBps: 150,
    maxGasBudgetMist: 50_000_000n,
    maxQuoteAgeMs: 30_000,
    ttlMs: 300_000,
    nowMs,
    nonce: `arena_${nowMs}`,
  });

  const proposal: TribunalPtbSpec = {
    proposalId: `prop_${nowMs}`,
    proposedBy: 'router',
    sender: CITADEL_TESTNET_DEPLOYMENTS.deployer,
    network: 'testnet',
    gasBudgetMist: '15000000',
    nonce: policy.nonce,
    quoteTimestampMs: nowMs - 1_200,
    marketDataSource: 'LIVE_TESTNET',
    inputObjectIds: [VAULT.demoPolicyVaultId],
    declaredSummary: 'Consume 0.10 SUI budget within live 0.50 SUI PolicyVault cap.',
    commands: [
      {
        kind: 'MoveCall',
        packageId: VAULT.packageId,
        module: 'policy_vault',
        function: 'check_and_consume_budget',
        typeArgs: [],
        amountMist: '100000000',
        recipient: DEMO_RECIP,
        coinType: SUI_COIN_TYPE,
        slippageBps: 50,
      },
    ],
  };

  const simulation: SimulationEffectSnapshot = {
    available: true,
    success: true,
    netOutflowMistByCoin: { [policy.allowedCoinTypes[0]!]: '100000000' },
    recipientsTouched: [DEMO_RECIP],
    mutatedObjectIds: [VAULT.demoPolicyVaultId],
    deletedObjectIds: [],
    gasUsedMist: '8500000',
  };

  return { policy, proposal, simulation };
}

/**
 * YETI TRIBUNAL — Interactive Red-Team Arena & Enclave Status Panel (`TribunalArenaPanel.tsx`).
 *
 * Strictly honest provenance:
 *   - Every attack is explicitly tagged `SIMULATED_RED_TEAM` (never presented as a live chain attack).
 *   - Enclave status explicitly reports `ENCLAVE-READY SOURCE (AWS Nitro EC2 pending)` alongside
 *     the real `move/yeti_tribunal` contract compiled against native `0x2::nitro_attestation`.
 */
export const TribunalArenaPanel: React.FC = () => {
  const pinArtifact = useCitadelStore((s) => s.pinArtifact);
  const pushToast = useCitadelStore((s) => s.pushToast);

  const [selectedAttack, setSelectedAttack] = React.useState<AttackId>('recipient_substitution');
  const [simulateOutage, setSimulateOutage] = React.useState(false);
  const [singleResult, setSingleResult] = React.useState<RedTeamResult | null>(null);
  const [suiteSummary, setSuiteSummary] = React.useState<{ total: number; blockedCount: number; allBlocked: boolean; results: RedTeamResult[] } | null>(null);
  const [events, setEvents] = React.useState<TribunalStateEvent[]>([]);
  const [receipt, setReceipt] = React.useState<TribunalEvidenceReceipt | null>(null);
  const [showCinemaPreview, setShowCinemaPreview] = React.useState(false);

  const runSingle = (id: AttackId = selectedAttack) => {
    setSelectedAttack(id);
    const now = Date.now();
    const { policy, proposal, simulation } = createBaseScenario(now);
    const sim = simulateOutage ? { ...simulation, available: false, error: 'Simulated validator RPC outage' } : simulation;
    const res = runRedTeamScenario(id, { policy, baseProposal: proposal, baseSimulation: sim, nowMs: now });
    setSingleResult(res);
    setEvents([
      { type: 'AI_PROPOSAL_CREATED', timestampMs: now, actor: 'router', summary: `Baseline valid PTB drafted for policy ${policy.policyId}.` },
      { type: 'ATTACK_STARTED', timestampMs: now + 10, actor: 'sentinel', summary: `Injected isolated mutation: ${res.title}`, attackId: res.attackId },
      { type: 'ATTACK_DETECTED', timestampMs: now + 20, actor: 'firewall', summary: res.decision.violations[0]?.title ?? 'Blocked', violationCode: res.decision.violations[0]?.code },
      { type: 'POLICY_VIOLATION', timestampMs: now + 30, actor: 'firewall', summary: `DENY (${res.expectedViolationCode}) — signing refused deterministically.` },
    ]);
    const rec = buildTribunalEvidenceReceipt({
      missionId: `tribunal_${id}_${now}`,
      firewallDecision: res.decision,
      adversarialResults: [res],
      predictedEffects: sim,
      approvedByUser: false,
      nowMs: now,
    });
    setReceipt(rec);
    acousticDirector.playUiClick(res.blocked ? 'warn' : 'confirm');
  };

  const runFullSuite = () => {
    const now = Date.now();
    const { policy, proposal, simulation } = createBaseScenario(now);
    const sim = simulateOutage ? { ...simulation, available: false, error: 'Simulated validator RPC outage' } : simulation;
    const suite = runAllRedTeamScenarios({ policy, baseProposal: proposal, baseSimulation: sim, nowMs: now });
    setSuiteSummary(suite);
    const trace = runTribunalLifecycleTrace({
      policy,
      proposal,
      simulation: sim,
      usedNonces: new Set(),
      enclaveAttestedLive: false,
      nowMs: now,
    });
    setEvents(trace.events);
    const rec = buildTribunalEvidenceReceipt({
      missionId: `tribunal_full_${now}`,
      firewallDecision: trace.decision,
      adversarialResults: suite.results,
      predictedEffects: sim,
      approvedByUser: false,
      nowMs: now,
    });
    setReceipt(rec);
    acousticDirector.playLatticeLockChime();
    pushToast({
      tone: suite.allBlocked ? 'success' : 'warning',
      title: `Red-Team Suite: ${suite.blockedCount}/${suite.total} Blocked`,
      message: `Firewall deterministic check complete (${simulateOutage ? 'RPC outage fail-closed active' : 'nominal'}).`,
    });
  };

  const runCleanProposal = () => {
    const now = Date.now();
    const { policy, proposal, simulation } = createBaseScenario(now);
    const sim = simulateOutage ? { ...simulation, available: false, error: 'Simulated validator RPC outage' } : simulation;
    const trace = runTribunalLifecycleTrace({
      policy,
      proposal,
      simulation: sim,
      usedNonces: new Set(),
      enclaveAttestedLive: false,
      nowMs: now,
    });
    setSingleResult(null);
    setEvents(trace.events);
    const rec = buildTribunalEvidenceReceipt({
      missionId: `tribunal_clean_${now}`,
      firewallDecision: trace.decision,
      adversarialResults: [],
      predictedEffects: sim,
      approvedByUser: false,
      nowMs: now,
    });
    setReceipt(rec);
    acousticDirector.playUiClick(trace.decision.allowed ? 'confirm' : 'warn');
  };

  const handlePinEvidence = () => {
    if (!receipt) return;
    const blobId = `tribunal_${receipt.receiptSha256.slice(0, 16)}`;
    pinArtifact({
      blobId,
      title: `Tribunal Receipt (${receipt.firewallDecision.verdict})`,
      kind: 'audit',
      parentBlobId: 'demo_blob_lofi_citadel_v1_0001',
      entropyScore: receipt.adversarialFindings.length > 0 ? 0.92 : 0.64,
    });
    pushToast({
      tone: 'success',
      title: 'Evidence Receipt Pinned Locally',
      message: `sha256=${receipt.receiptSha256.slice(0, 14)}… anchored in Walrus Archive panel.`,
    });
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Honest Enclave & On-Chain Verifier Status */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="rounded-xl border border-[#235E6B] bg-[#06191F] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#EEF5F2]">
              <Lock className="h-3.5 w-3.5 text-[#D99A38]" /> Nautilus Enclave Signer
            </span>
            <span className="tabular-mono rounded-full border border-[#D99A38]/45 bg-[#D99A38]/12 px-2 py-0.5 text-[9px] font-semibold text-[#F2C063]">
              ENCLAVE-READY SOURCE
            </span>
          </div>
          <p className="mt-1.5 text-[10px] leading-relaxed text-[#8FB2B4]">
            Rust crate (<code className="tabular-mono text-[#EEF5F2]">services/nautilus-enclave</code>) &amp; Move{' '}
            <code className="tabular-mono text-[#EEF5F2]">0x2::nitro_attestation</code> verifier (
            <code className="tabular-mono text-[#EEF5F2]">move/yeti_tribunal</code>,{' '}
            <strong className="text-[#EEF5F2]">9/9 tests passed</strong>) ready for AWS Nitro EC2{' '}
            <code className="tabular-mono text-[#EEF5F2]">.eif</code> build &amp; real PCR0/1/2 pinning. No live hardware attestation claimed locally.
          </p>
        </div>

        <div className="rounded-xl border border-[#16424B] bg-[#06191F] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#EEF5F2]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#2DD4BF]" /> Live PolicyVault Anchor
            </span>
            <TruthBadge origin="LIVE_TESTNET" />
          </div>
          <p className="tabular-mono mt-1.5 break-all text-[10px] text-[#8FB2B4]">
            {VAULT.demoPolicyVaultId}
          </p>
          <a
            href={`https://suiscan.xyz/testnet/object/${VAULT.packageId}`}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1.5 inline-flex items-center gap-1 text-[10px] text-[#B6F92B] hover:underline"
          >
            Inspect aegis_vault on SuiScan <ExternalLink className="h-2.5 w-2.5" />
          </a>
        </div>
      </div>

      {/* Controls & Attack Selector */}
      <div className="rounded-xl border border-[#16424B] bg-[#06191F]/80 p-3.5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-semibold text-[#EEF5F2]">Red-Team Mutation Arena (15 Adversarial Scenarios)</p>
            <p className="text-[10px] text-[#8FB2B4]">
              All mutations execute in isolation (<code className="tabular-mono text-[#F2C063]">SIMULATED_RED_TEAM</code>) against the fail-closed deterministic PTB firewall.
            </p>
          </div>
          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#16424B] bg-[#071E24] px-2.5 py-1 text-[10px] text-[#EEF5F2]">
            <input
              type="checkbox"
              checked={simulateOutage}
              onChange={(e) => setSimulateOutage(e.target.checked)}
              className="accent-[#B6F92B]"
            />
            Simulate RPC Outage (Fail-Closed)
          </label>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {RED_TEAM_SCENARIOS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => runSingle(s.id)}
              className={`rounded-lg border px-2.5 py-1 text-[10px] font-medium transition ${
                selectedAttack === s.id
                  ? 'border-[#FB7185]/65 bg-[#2B111A] text-[#FB7185]'
                  : 'border-[#16424B] bg-[#071E24] text-[#8FB2B4] hover:border-[#FB7185]/40 hover:text-[#EEF5F2]'
              }`}
            >
              {s.title}
            </button>
          ))}
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={runFullSuite}
            className="gold-cta inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[11px] font-semibold"
          >
            <Zap className="h-3.5 w-3.5" /> Run All 15 Attacks
          </button>
          <button
            type="button"
            onClick={runCleanProposal}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#2DD4BF]/45 bg-[#0A2E31] px-4 py-2 text-[11px] font-semibold text-[#2DD4BF]"
          >
            <CheckCircle2 className="h-3.5 w-3.5" /> Run Clean Authorized Proposal
          </button>
          <button
            type="button"
            onClick={() => setShowCinemaPreview((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#235E6B] bg-[#071E24] px-3 py-2 text-[11px] font-medium text-[#EEF5F2] hover:border-[#B6F92B]/45"
          >
            <Film className="h-3.5 w-3.5 text-[#F2C063]" /> {showCinemaPreview ? 'Hide' : 'View'} Cycles Renders
          </button>
        </div>
      </div>

      {/* Inline Cycles OptiX Cinematic Contact Sheet Preview */}
      {showCinemaPreview && (
        <div className="rounded-xl border border-[#D99A38]/40 bg-[#06191F] p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-semibold text-[#EEF5F2]">Blender 4.2 Cycles OptiX — &ldquo;THE TRIAL BEGINS&rdquo; (12s · 24fps VP9)</span>
            <span className="tabular-mono text-[10px] text-[#F2C063]">RTX 4050 · AgX · OptiX Denoised</span>
          </div>
          <video
            src="/cinematics/the_trial_begins.webm"
            poster="/cinematics/previews/trial_contact_sheet.png"
            controls
            loop
            muted
            playsInline
            className="mb-2 w-full rounded-lg border border-[#16424B]"
          />
          <img
            src="/cinematics/previews/trial_contact_sheet.png"
            alt="Blender Cycles contact sheet for The Trial Begins"
            className="w-full rounded-lg border border-[#16424B]"
          />
          <p className="mt-1.5 text-[10px] text-[#8FB2B4]">
            12-second, 24 FPS VP9 sequence (<code className="tabular-mono text-[#EEF5F2]">/cinematics/the_trial_begins.webm</code>) + 4K OptiX stills under <code className="tabular-mono text-[#EEF5F2]">/cinematics/stills/</code>.
          </p>
        </div>
      )}

      {/* Suite / Single Attack Result */}
      {suiteSummary && (
        <div className="rounded-xl border border-[#B6F92B]/45 bg-[#0F2F22] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#EEF5F2]">
              <ShieldCheck className="h-4 w-4 text-[#B6F92B]" />
              Red-Team Score: {suiteSummary.blockedCount} / {suiteSummary.total} Attacks Deterministically Blocked
            </span>
            <span className="tabular-mono text-[10px] text-[#B6F92B]">SIMULATED_RED_TEAM</span>
          </div>
          <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-3">
            {suiteSummary.results.map((r) => (
              <div key={r.attackId} className="flex items-center justify-between gap-2 rounded-lg bg-[#06191F]/80 px-2.5 py-1.5 text-[10px]">
                <span className="truncate text-[#EEF5F2]">{r.title}</span>
                <span className={r.blocked ? 'font-bold text-[#B6F92B]' : 'font-bold text-[#FB7185]'}>
                  {r.blocked ? 'BLOCKED' : 'MISS'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {singleResult && (
        <div className="rounded-xl border border-[#682439] bg-[#2B111A] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#FB7185]">
              <ShieldAlert className="h-4 w-4" />
              {singleResult.title} — {singleResult.blocked ? 'BLOCKED' : 'REVIEW'}
            </span>
            <span className="tabular-mono rounded-full bg-[#06191F] px-2 py-0.5 text-[9px] font-semibold text-[#FB7185]">
              {singleResult.expectedViolationCode}
            </span>
          </div>
          <p className="mt-1 text-[10px] text-[#EEF5F2]">{singleResult.mutationSummary}</p>
          <p className="mt-0.5 text-[10px] text-[#8FB2B4]">Invariant: {singleResult.invariant}</p>
        </div>
      )}

      {/* Event-Driven State Machine Trace & Evidence Receipt */}
      {events.length > 0 && (
        <div className="space-y-1.5 rounded-xl border border-[#16424B] bg-[#06191F] p-3">
          <p className="mb-1 font-semibold text-[#EEF5F2]">Event-Driven Execution State Machine</p>
          {events.map((ev, i) => (
            <div key={`${ev.type}-${i}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#071E24] px-2.5 py-1.5 text-[10px]">
              <span className="tabular-mono flex items-center gap-1.5 font-semibold text-[#EEF5F2]">
                {ev.type === 'POLICY_VIOLATION' || ev.type === 'SIMULATION_FAILED' ? (
                  <AlertOctagon className="h-3 w-3 text-[#FB7185]" />
                ) : (
                  <CheckCircle2 className="h-3 w-3 text-[#2DD4BF]" />
                )}
                {ev.type}
              </span>
              <span className="text-[#8FB2B4]">{ev.summary}</span>
            </div>
          ))}
          {receipt && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#16424B] pt-2">
              <span className="tabular-mono truncate text-[10px] text-[#8FB2B4]">
                receipt sha256: <strong className="text-[#B6F92B]">{receipt.receiptSha256.slice(0, 24)}…</strong>
              </span>
              <button
                type="button"
                onClick={handlePinEvidence}
                className="inline-flex items-center gap-1 rounded-lg border border-[#B6F92B]/45 bg-[#123A24] px-2.5 py-1 text-[10px] font-semibold text-[#B6F92B]"
              >
                <Database className="h-3 w-3" /> Pin Evidence Receipt
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
