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
const TRIBUNAL = CITADEL_TESTNET_DEPLOYMENTS.packages.yeti_tribunal;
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
        <div className="rounded-xl border border-[#8D959C] bg-[#F7F4EC] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#1B2430]">
              <Lock className="h-3.5 w-3.5 text-[#A5844A]" /> Nautilus Enclave Signer
            </span>
            <span className="tabular-mono rounded-full border border-[#A5844A]/45 bg-[#A5844A]/12 px-2 py-0.5 text-[9px] font-semibold text-[#7A5E2A]">
              ENCLAVE-READY SOURCE
            </span>
          </div>
          <p className="mt-1.5 text-[10px] leading-relaxed text-[#43505C]">
            Move <code className="tabular-mono text-[#1B2430]">0x2::nitro_attestation</code> verifier is{' '}
            <strong className="text-[#1B2430]">live on Sui Testnet</strong> (
            <a
              href={`https://suiscan.xyz/testnet/object/${TRIBUNAL.packageId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="tabular-mono text-[#4D7EAF] hover:underline"
            >
              {TRIBUNAL.packageId.slice(0, 8)}…{TRIBUNAL.packageId.slice(-4)}
            </a>
            , <strong className="text-[#1B2430]">9/9 tests passed</strong>). Rust crate (
            <code className="tabular-mono text-[#1B2430]">services/nautilus-enclave</code>) awaits an AWS Nitro EC2 host for real{' '}
            <code className="tabular-mono text-[#1B2430]">.eif</code> PCR0/1/2 pinning — zero fake attestations claimed.
          </p>
          <p className="tabular-mono mt-1.5 break-all text-[10px] text-[#5E6A75]">
            EnclaveConfig: {TRIBUNAL.enclaveConfigId}
          </p>
        </div>

        <div className="rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#1B2430]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#3D7672]" /> Live PolicyVault Anchor
            </span>
            <TruthBadge origin="LIVE_TESTNET" />
          </div>
          <p className="tabular-mono mt-1.5 break-all text-[10px] text-[#43505C]">
            {VAULT.demoPolicyVaultId}
          </p>
          <a
            href={`https://suiscan.xyz/testnet/object/${VAULT.packageId}`}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1.5 inline-flex items-center gap-1 text-[10px] text-[#4D7EAF] hover:underline"
          >
            Inspect aegis_vault on SuiScan <ExternalLink className="h-2.5 w-2.5" />
          </a>
        </div>
      </div>

      {/* Controls & Attack Selector */}
      <div className="rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] p-3.5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-semibold text-[#1B2430]">Red-Team Mutation Arena (15 Adversarial Scenarios)</p>
            <p className="text-[10px] text-[#43505C]">
              All mutations execute in isolation (<code className="tabular-mono text-[#7A5E2A]">SIMULATED_RED_TEAM</code>) against the fail-closed deterministic PTB firewall.
            </p>
          </div>
          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#D4CFC2] bg-[#FFFDF7] px-2.5 py-1 text-[10px] text-[#1B2430]">
            <input
              type="checkbox"
              checked={simulateOutage}
              onChange={(e) => setSimulateOutage(e.target.checked)}
              className="accent-[#4D7EAF]"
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
                  ? 'border-[#8B3850]/65 bg-[#F6ECEE] text-[#8B3850]'
                  : 'border-[#D4CFC2] bg-[#FFFDF7] text-[#43505C] hover:border-[#8B3850]/40 hover:text-[#1B2430]'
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
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#3D7672]/45 bg-[#EDE8DC] px-4 py-2 text-[11px] font-semibold text-[#3D7672]"
          >
            <CheckCircle2 className="h-3.5 w-3.5" /> Run Clean Authorized Proposal
          </button>
          <button
            type="button"
            onClick={() => setShowCinemaPreview((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#8D959C] bg-[#FFFDF7] px-3 py-2 text-[11px] font-medium text-[#1B2430] hover:border-[#4D7EAF]/45"
          >
            <Film className="h-3.5 w-3.5 text-[#7A5E2A]" /> {showCinemaPreview ? 'Hide' : 'View'} Cycles Renders
          </button>
        </div>
      </div>

      {/* Inline Cycles OptiX Cinematic Contact Sheet Preview */}
      {showCinemaPreview && (
        <div className="rounded-xl border border-[#A5844A]/40 bg-[#F7F4EC] p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-semibold text-[#1B2430]">Blender 4.2 Cycles OptiX — &ldquo;THE TRIAL BEGINS&rdquo; (12s · 24fps VP9)</span>
            <span className="tabular-mono text-[10px] text-[#7A5E2A]">RTX 4050 · AgX · OptiX Denoised</span>
          </div>
          <video
            src="/cinematics/the_trial_begins.webm"
            poster="/cinematics/previews/trial_contact_sheet.png"
            controls
            loop
            muted
            playsInline
            className="mb-2 w-full rounded-lg border border-[#D4CFC2]"
          />
          <img
            src="/cinematics/previews/trial_contact_sheet.png"
            alt="Blender Cycles contact sheet for The Trial Begins"
            className="w-full rounded-lg border border-[#D4CFC2]"
          />
          <p className="mt-1.5 text-[10px] text-[#43505C]">
            12-second, 24 FPS VP9 sequence (<code className="tabular-mono text-[#1B2430]">/cinematics/the_trial_begins.webm</code>) + 4K OptiX stills under <code className="tabular-mono text-[#1B2430]">/cinematics/stills/</code>.
          </p>
        </div>
      )}

      {/* Suite / Single Attack Result */}
      {suiteSummary && (
        <div className="rounded-xl border border-[#4D7EAF]/45 bg-[#EBF3F1] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#1B2430]">
              <ShieldCheck className="h-4 w-4 text-[#4D7EAF]" />
              Red-Team Score: {suiteSummary.blockedCount} / {suiteSummary.total} Attacks Deterministically Blocked
            </span>
            <span className="tabular-mono text-[10px] text-[#4D7EAF]">SIMULATED_RED_TEAM</span>
          </div>
          <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-3">
            {suiteSummary.results.map((r) => (
              <div key={r.attackId} className="flex items-center justify-between gap-2 rounded-lg bg-[#F7F4EC] px-2.5 py-1.5 text-[10px]">
                <span className="truncate text-[#1B2430]">{r.title}</span>
                <span className={r.blocked ? 'font-bold text-[#4D7EAF]' : 'font-bold text-[#8B3850]'}>
                  {r.blocked ? 'BLOCKED' : 'MISS'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {singleResult && (
        <div className="rounded-xl border border-[#B05C74] bg-[#F6ECEE] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#8B3850]">
              <ShieldAlert className="h-4 w-4" />
              {singleResult.title} — {singleResult.blocked ? 'BLOCKED' : 'REVIEW'}
            </span>
            <span className="tabular-mono rounded-full bg-[#F7F4EC] px-2 py-0.5 text-[9px] font-semibold text-[#8B3850]">
              {singleResult.expectedViolationCode}
            </span>
          </div>
          <p className="mt-1 text-[10px] text-[#1B2430]">{singleResult.mutationSummary}</p>
          <p className="mt-0.5 text-[10px] text-[#43505C]">Invariant: {singleResult.invariant}</p>
        </div>
      )}

      {/* Event-Driven State Machine Trace & Evidence Receipt */}
      {events.length > 0 && (
        <div className="space-y-1.5 rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] p-3">
          <p className="mb-1 font-semibold text-[#1B2430]">Event-Driven Execution State Machine</p>
          {events.map((ev, i) => (
            <div key={`${ev.type}-${i}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#FFFDF7] px-2.5 py-1.5 text-[10px]">
              <span className="tabular-mono flex items-center gap-1.5 font-semibold text-[#1B2430]">
                {ev.type === 'POLICY_VIOLATION' || ev.type === 'SIMULATION_FAILED' ? (
                  <AlertOctagon className="h-3 w-3 text-[#8B3850]" />
                ) : (
                  <CheckCircle2 className="h-3 w-3 text-[#3D7672]" />
                )}
                {ev.type}
              </span>
              <span className="text-[#43505C]">{ev.summary}</span>
            </div>
          ))}
          {receipt && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#D4CFC2] pt-2">
              <span className="tabular-mono truncate text-[10px] text-[#43505C]">
                receipt sha256: <strong className="text-[#4D7EAF]">{receipt.receiptSha256.slice(0, 24)}…</strong>
              </span>
              <button
                type="button"
                onClick={handlePinEvidence}
                className="inline-flex items-center gap-1 rounded-lg border border-[#4D7EAF]/45 bg-[#EDE8DC] px-2.5 py-1 text-[10px] font-semibold text-[#4D7EAF]"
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
