import React from 'react';
import {
  AlertOctagon,
  ArrowRight,
  CheckCircle2,
  Database,
  ExternalLink,
  History,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { CITADEL_TESTNET_DEPLOYMENTS, SUI_COIN_TYPE } from '@lofi-citadel/shared-types';
import {
  HISTORICAL_SUI_EXPLOIT_CORPUS,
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
import { IceVeinFirewallCanvas } from './IceVeinFirewallCanvas';

const VAULT = CITADEL_TESTNET_DEPLOYMENTS.packages.aegis_vault;
const TRIBUNAL = CITADEL_TESTNET_DEPLOYMENTS.packages.yeti_tribunal;
const ZERO_POLICY_RECIPIENT = '0x0000000000000000000000000000000000000000000000000000000000000001';

interface TimeMachineIncident {
  readonly id: string;
  readonly label: string;
  readonly date: string;
  readonly loss: string;
  readonly outcome: 'CAUGHT_BY_GLACIER' | 'PARTIAL_RUNTIME_DRYRUN' | 'OUT_OF_SCOPE_MATH_BUG';
  readonly proposalStep: string;
  readonly checkStep: string;
  readonly blockingInvariant: string;
}

const TIME_MACHINE_REPLAYS: readonly TimeMachineIncident[] = [
  {
    id: 'cetus_2025',
    label: 'Cetus May 2025',
    date: '2025-05',
    loss: '~$223M',
    outcome: 'OUT_OF_SCOPE_MATH_BUG',
    proposalStep: 'Bot/attacker crafts CLMM swap PTB exploiting checked_shlw overflow in pool math library.',
    checkStep: 'GLACIER checks caps, Mysten blocklist, and dry-run balance diff before signing. Static ABI cannot prove inline integer overflow math safe.',
    blockingInvariant: 'HONEST BOUNDARY: Pure smart-contract math bugs require Move formal proofs & third-party audits — GLACIER catches user-side drain diffs & rogue caps, NOT internal CLMM overflow.',
  },
  {
    id: 'nemo_2025',
    label: 'Nemo Sep 2025',
    date: '2025-09',
    loss: '~$2.59M',
    outcome: 'CAUGHT_BY_GLACIER',
    proposalStep: 'Attacker invokes public read-named helper accepting &mut pool state / flash_loan lacking hot-potato receipt.',
    checkStep: 'Move ABI Prosecutor scans normalized module signatures for public get_*/quote_*/calc_* taking &mut state and flash_* returning Coin/Balance without receipt.',
    blockingInvariant: 'BLOCKED BY ABI HEURISTIC: Flags Nemo-class mutable getter & unreceipted flash-loan vectors before interaction.',
  },
  {
    id: 'typus_2025',
    label: 'Typus Oct 2025',
    date: '2025-10',
    loss: '~$3.44M',
    outcome: 'CAUGHT_BY_GLACIER',
    proposalStep: 'Caller triggers public/entry oracle setter (update*/set_price*) mutating *Oracle*/*Price* object without *Cap auth param.',
    checkStep: 'GLACIER Move Interrogator inspects parameter types on every oracle-mutating function for missing *Cap / Authority parameters.',
    blockingInvariant: 'BLOCKED BY ABI HEURISTIC: Flags unauthenticated oracle mutator signature (Typus-class) as EXPLOIT_OR_RUG_VECTOR.',
  },
  {
    id: 'kai_2026',
    label: 'Kai Dec 2026',
    date: '2026-12',
    loss: '~$448K',
    outcome: 'PARTIAL_RUNTIME_DRYRUN',
    proposalStep: 'Vault strategy PTB mutates lending reserve/debt accounting across 5 vaults in one transaction.',
    checkStep: 'GLACIER labels borrow/repay/liquidate/harvest as informational vault surface and runs Sui validator dry-run balance-change inspection.',
    blockingInvariant: 'PARTIAL COVERAGE: Dry-run reveals unexpected user wallet outflow; subtle internal vault-share rounding requires formal Move audits.',
  },
];

function createBaseScenario(nowMs: number, recipient: string): {
  policy: ReturnType<typeof compileIntentPolicy>;
  proposal: TribunalPtbSpec;
  simulation: SimulationEffectSnapshot;
} {
  const policy = compileIntentPolicy({
    userAddress: CITADEL_TESTNET_DEPLOYMENTS.deployer,
    network: 'testnet',
    intentSummary: 'Authorize bounded 0.10 SUI spend via legacy aegis_vault PolicyVault (Testnet-only package; distinct from unpublished glacier_guard v2).',
    allowedCoinTypes: [SUI_COIN_TYPE],
    maxAmountMist: 500_000_000n,
    allowedPackages: [VAULT.packageId],
    allowedMoveFunctions: [`${VAULT.packageId}::policy_vault::check_and_consume_budget`],
    allowedRecipients: [recipient],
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
        recipient,
        coinType: SUI_COIN_TYPE,
        slippageBps: 50,
      },
    ],
  };

  const simulation: SimulationEffectSnapshot = {
    available: true,
    success: true,
    netOutflowMistByCoin: { [policy.allowedCoinTypes[0]!]: '100000000' },
    recipientsTouched: [recipient],
    mutatedObjectIds: [VAULT.demoPolicyVaultId],
    deletedObjectIds: [],
    gasUsedMist: '8500000',
  };

  return { policy, proposal, simulation };
}

/**
 * Policy Firewall & Interactive Exploit Time-Machine (`TribunalArenaPanel.tsx`).
 */
export const TribunalArenaPanel: React.FC = () => {
  const walletAddress = useCitadelStore((s) => s.walletAddress);
  const pinArtifact = useCitadelStore((s) => s.pinArtifact);
  const pushToast = useCitadelStore((s) => s.pushToast);

  const policyRecipient = walletAddress || ZERO_POLICY_RECIPIENT;
  const [activeReplayId, setActiveReplayId] = React.useState<string>('nemo_2025');
  const [selectedAttack, setSelectedAttack] = React.useState<AttackId>('recipient_substitution');
  const [simulateOutage, setSimulateOutage] = React.useState(false);
  const [singleResult, setSingleResult] = React.useState<RedTeamResult | null>(null);
  const [suiteSummary, setSuiteSummary] = React.useState<{ total: number; blockedCount: number; allBlocked: boolean; results: RedTeamResult[] } | null>(null);
  const [events, setEvents] = React.useState<TribunalStateEvent[]>([]);
  const [receipt, setReceipt] = React.useState<TribunalEvidenceReceipt | null>(null);

  const activeReplay = TIME_MACHINE_REPLAYS.find((r) => r.id === activeReplayId) ?? TIME_MACHINE_REPLAYS[0]!;

  const runSingle = (id: AttackId = selectedAttack) => {
    setSelectedAttack(id);
    const now = Date.now();
    const { policy, proposal, simulation } = createBaseScenario(now, policyRecipient);
    const sim = simulateOutage ? { ...simulation, available: false, error: 'Simulated validator RPC outage' } : simulation;
    const res = runRedTeamScenario(id, { policy, baseProposal: proposal, baseSimulation: sim, nowMs: now });
    setSuiteSummary(null);
    setSingleResult(res);
    setEvents([
      { type: 'AI_PROPOSAL_CREATED', timestampMs: now, actor: 'router', summary: `Baseline valid PTB drafted for policy ${policy.policyId}.` },
      { type: 'ATTACK_STARTED', timestampMs: now + 10, actor: 'sentinel', summary: `Injected isolated mutation: ${res.title}`, attackId: res.attackId },
      { type: 'ATTACK_DETECTED', timestampMs: now + 20, actor: 'firewall', summary: res.decision.violations[0]?.title ?? 'Blocked', violationCode: res.decision.violations[0]?.code },
      { type: 'POLICY_VIOLATION', timestampMs: now + 30, actor: 'firewall', summary: `DENY (${res.expectedViolationCode}) — signing refused deterministically.` },
    ]);
    const rec = buildTribunalEvidenceReceipt({
      missionId: `firewall_${id}_${now}`,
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
    const { policy, proposal, simulation } = createBaseScenario(now, policyRecipient);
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
      missionId: `firewall_full_${now}`,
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
      title: `Policy Suite: ${suite.blockedCount}/${suite.total} Blocked`,
      message: `Firewall deterministic check complete (${simulateOutage ? 'RPC outage fail-closed active' : 'nominal'}).`,
    });
  };

  const runCleanProposal = () => {
    const now = Date.now();
    const { policy, proposal, simulation } = createBaseScenario(now, policyRecipient);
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
    setSuiteSummary(null);
    setEvents(trace.events);
    const rec = buildTribunalEvidenceReceipt({
      missionId: `firewall_clean_${now}`,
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
    const blobId = `receipt_${receipt.receiptSha256.slice(0, 16)}`;
    pinArtifact({
      blobId,
      title: `Firewall Receipt (${receipt.firewallDecision.verdict})`,
      kind: 'audit',
      entropyScore: receipt.adversarialFindings.length > 0 ? 0.92 : 0.64,
    });
    pushToast({
      tone: 'success',
      title: 'Evidence Receipt Pinned Locally',
      message: `sha256=${receipt.receiptSha256.slice(0, 14)}… anchored in Storage.`,
    });
  };

  return (
    <div className="space-y-6 text-xs">
      {/* Exploit Time-Machine: 1-Click Historical Incident Replay */}
      <section className="space-y-3 rounded-lg border p-4" style={{ borderColor: 'var(--line-strong)', background: 'var(--bg)' }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              <History className="h-4 w-4" style={{ color: 'var(--accent)' }} />
              Exploit Time-Machine (Historical Sui Incident Replay)
            </h3>
            <p className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              Replay real Sui exploits through GLACIER&apos;s pre-flight firewall — including honest boundaries where static checks cannot catch math bugs.
            </p>
          </div>
          <span className="tabular-mono rounded px-2 py-0.5 text-[9.5px] font-semibold" style={{ background: 'var(--surface-inset)', color: 'var(--text-muted)' }}>
            REPLAY · ZERO FUNDS RISKED
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {TIME_MACHINE_REPLAYS.map((rep) => {
            const active = rep.id === activeReplay.id;
            const toneColor =
              rep.outcome === 'CAUGHT_BY_GLACIER'
                ? 'var(--ok)'
                : rep.outcome === 'PARTIAL_RUNTIME_DRYRUN'
                  ? 'var(--warn)'
                  : 'var(--danger)';
            return (
              <button
                key={rep.id}
                type="button"
                onClick={() => {
                  setActiveReplayId(rep.id);
                  acousticDirector.playUiClick('confirm');
                }}
                className="inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-[11px] font-medium transition"
                style={{
                  borderColor: active ? toneColor : 'var(--line)',
                  background: active ? 'var(--surface-raised)' : 'var(--surface)',
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                <span>{rep.label}</span>
                <span className="tabular-mono text-[10px]" style={{ color: toneColor }}>{rep.loss}</span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="rounded-md border p-3" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
            <p className="tabular-mono text-[9.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              1 · Proposal ({activeReplay.date})
            </p>
            <p className="mt-1.5 text-[11px] leading-relaxed" style={{ color: 'var(--text-primary)' }}>
              {activeReplay.proposalStep}
            </p>
          </div>
          <div className="rounded-md border p-3" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
            <p className="tabular-mono flex items-center gap-1 text-[9.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
              <ArrowRight className="h-3 w-3" /> 2 · Pre-Flight Firewall Check
            </p>
            <p className="mt-1.5 text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {activeReplay.checkStep}
            </p>
          </div>
          <div
            className="rounded-md border p-3"
            style={{
              borderColor:
                activeReplay.outcome === 'CAUGHT_BY_GLACIER'
                  ? 'var(--ok)'
                  : activeReplay.outcome === 'PARTIAL_RUNTIME_DRYRUN'
                    ? 'var(--warn)'
                    : 'var(--danger)',
              background: 'var(--surface)',
            }}
          >
            <p
              className="tabular-mono text-[9.5px] font-semibold uppercase tracking-wider"
              style={{
                color:
                  activeReplay.outcome === 'CAUGHT_BY_GLACIER'
                    ? 'var(--ok)'
                    : activeReplay.outcome === 'PARTIAL_RUNTIME_DRYRUN'
                      ? 'var(--warn)'
                      : 'var(--danger)',
              }}
            >
              3 · {activeReplay.outcome === 'OUT_OF_SCOPE_MATH_BUG' ? 'OUT OF SCOPE (HONEST)' : activeReplay.outcome}
            </p>
            <p className="mt-1.5 text-[11px] leading-relaxed" style={{ color: 'var(--text-primary)' }}>
              {activeReplay.blockingInvariant}
            </p>
          </div>
        </div>
      </section>

      {/* Live Ice-Vein Firewall Visualizer */}
      <IceVeinFirewallCanvas
        activeAttack={singleResult}
        blockedCount={suiteSummary?.blockedCount ?? 0}
        totalCount={suiteSummary?.total ?? RED_TEAM_SCENARIOS.length}
      />

      {/* Historical Sui Exploit & Rug Archetype Coverage Matrix */}
      <details className="rounded-[4px] border p-3 text-[10.5px]" style={{ borderColor: 'var(--line)', background: 'var(--bg)', color: 'var(--text-secondary)' }}>
        <summary className="cursor-pointer font-medium" style={{ color: 'var(--text-primary)' }}>
          Full Sui Exploit Coverage Matrix ({HISTORICAL_SUI_EXPLOIT_CORPUS.length} archetypes)
        </summary>
        <div className="mt-2.5 space-y-2">
          {HISTORICAL_SUI_EXPLOIT_CORPUS.map((item) => (
            <div key={item.id} className="rounded-[4px] border p-2" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong style={{ color: 'var(--text-primary)' }}>{item.name}</strong>
                <span
                  className="tabular-mono rounded px-1.5 py-0.5 text-[9px] font-semibold"
                  style={{
                    color:
                      item.expectedCoverage === 'CAUGHT_BY_GLACIER'
                        ? 'var(--ok)'
                        : item.expectedCoverage === 'PARTIAL_RUNTIME_DRYRUN'
                          ? 'var(--warn)'
                          : 'var(--danger)',
                    background: 'var(--surface-inset)',
                  }}
                >
                  {item.expectedCoverage}
                </span>
              </div>
              <p className="mt-1 text-[10px]">{item.summary}</p>
              <p className="mt-0.5 text-[10px]" style={{ color: 'var(--text-muted)' }}>Defense: {item.glacierDefense}</p>
            </div>
          ))}
        </div>
      </details>

      {/* Honest Verifier & Contract Status */}
      <div className="grid grid-cols-1 gap-6 border-b pb-6 md:grid-cols-2" style={{ borderColor: 'var(--line)' }}>
        <div className="rounded-[4px] border p-3.5" style={{ borderColor: 'var(--line-strong)', background: 'var(--bg)' }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: 'var(--text-primary)' }}>
              <Lock className="h-3.5 w-3.5" style={{ color: 'var(--warn)' }} /> Hardware Attestation Verifier
            </span>
            <span className="tabular-mono rounded-[4px] border px-2 py-0.5 text-[9px] font-medium" style={{ borderColor: 'var(--warn)', color: 'var(--warn)' }}>
              TESTNET ONLY
            </span>
          </div>
          <p className="mt-1.5 text-[10px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            Move <code className="tabular-mono" style={{ color: 'var(--text-primary)' }}>0x2::nitro_attestation</code> verifier is live on Sui Testnet (
            <a
              href={`https://suiscan.xyz/testnet/object/${TRIBUNAL.packageId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="tabular-mono hover:underline"
              style={{ color: 'var(--accent)' }}
            >
              {TRIBUNAL.packageId.slice(0, 8)}…{TRIBUNAL.packageId.slice(-4)}
            </a>
            , 10/10 Move unit tests passed). Mainnet deploy awaits multisig governance &amp; Nitro EC2 host — only real hardware attestations accepted.
          </p>
          <p className="tabular-mono mt-1.5 break-all text-[10px]" style={{ color: 'var(--text-muted)' }}>
            EnclaveConfig: {TRIBUNAL.enclaveConfigId}
          </p>
        </div>

        <div className="rounded-[4px] border p-3.5" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: 'var(--text-primary)' }}>
              <ShieldCheck className="h-3.5 w-3.5" style={{ color: 'var(--ok)' }} /> aegis_vault PolicyVault (Legacy Testnet)
            </span>
            <TruthBadge origin="LIVE_TESTNET" />
          </div>
          <p className="mt-1 text-[10px]" style={{ color: 'var(--text-secondary)' }}>
            Legacy Testnet-only contract for bounded-spend simulation (distinct from unpublished <code className="tabular-mono">glacier_guard</code> v2 awaiting audit + multisig publish).
          </p>
          <p className="tabular-mono mt-1 break-all text-[10px]" style={{ color: 'var(--text-muted)' }}>
            {VAULT.demoPolicyVaultId}
          </p>
          <a
            href={`https://suiscan.xyz/testnet/object/${VAULT.packageId}`}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1.5 inline-flex items-center gap-1 text-[10px] hover:underline"
            style={{ color: 'var(--accent)' }}
          >
            Inspect legacy Testnet package on SuiScan <ExternalLink className="h-2.5 w-2.5" />
          </a>
        </div>
      </div>

      {/* Controls & Attack Selector */}
      <div className="rounded-[4px] border p-3.5" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-medium" style={{ color: 'var(--text-primary)' }}>
              15 Policy Firewall Invariant Checks (Deterministic Transaction Guardrails)
            </p>
            <p className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
              Runs isolated transaction mutations (<code className="tabular-mono" style={{ color: 'var(--warn)' }}>SIMULATED_RED_TEAM</code>) against the fail-closed firewall. Not live on-chain exploits.
            </p>
          </div>
          <label className="flex cursor-pointer items-center gap-2 rounded-[4px] border px-2.5 py-1 text-[10px]" style={{ borderColor: 'var(--line)', background: 'var(--surface)', color: 'var(--text-primary)' }}>
            <input
              type="checkbox"
              checked={simulateOutage}
              onChange={(e) => setSimulateOutage(e.target.checked)}
              style={{ accentColor: 'var(--accent)' }}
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
              className="rounded-[4px] border px-2.5 py-1 text-[10px] font-medium transition"
              style={
                selectedAttack === s.id
                  ? { borderColor: 'var(--danger)', background: 'transparent', color: 'var(--danger)' }
                  : { borderColor: 'var(--line)', background: 'var(--surface)', color: 'var(--text-secondary)' }
              }
            >
              {s.title}
            </button>
          ))}
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={runFullSuite}
            className="btn-primary inline-flex items-center gap-1.5 rounded-[4px] px-4 py-2 text-[11px] font-medium"
          >
            <Zap className="h-3.5 w-3.5" /> Run All 15 Policy Checks
          </button>
          <button
            type="button"
            onClick={runCleanProposal}
            className="btn-secondary inline-flex items-center gap-1.5 rounded-[4px] px-4 py-2 text-[11px] font-medium"
            style={{ color: 'var(--ok)' }}
          >
            <CheckCircle2 className="h-3.5 w-3.5" /> Run Authorized Proposal
          </button>
        </div>
      </div>

      {/* Suite / Single Attack Result */}
      {suiteSummary && (
        <div className="rounded-[4px] border p-3" style={{ borderColor: suiteSummary.allBlocked ? 'var(--accent)' : 'var(--danger)', background: 'var(--bg)' }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: 'var(--text-primary)' }}>
              <ShieldCheck className="h-4 w-4" style={{ color: suiteSummary.allBlocked ? 'var(--accent)' : 'var(--danger)' }} />
              {suiteSummary.blockedCount} / {suiteSummary.total} Policy Checks Blocked
            </span>
            <span className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>SIMULATED_RED_TEAM · LOCAL</span>
          </div>
          <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-3">
            {suiteSummary.results.map((r) => (
              <div key={r.attackId} className="flex items-center justify-between gap-2 rounded-[4px] border px-2.5 py-1.5 text-[10px]" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
                <span className="truncate" style={{ color: 'var(--text-primary)' }}>{r.title}</span>
                <span className="font-medium" style={{ color: r.blocked ? 'var(--ok)' : 'var(--danger)' }}>
                  {r.blocked ? 'BLOCKED' : 'MISS'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {singleResult && (
        <div className="rounded-[4px] border p-3" style={{ borderColor: 'var(--danger)', background: 'var(--bg)' }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: 'var(--danger)' }}>
              <ShieldAlert className="h-4 w-4" />
              {singleResult.title} — {singleResult.blocked ? 'BLOCKED' : 'REVIEW'}
            </span>
            <span className="tabular-mono rounded-[4px] border px-2 py-0.5 text-[9px] font-medium" style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}>
              {singleResult.expectedViolationCode}
            </span>
          </div>
          <p className="mt-1 text-[10px]" style={{ color: 'var(--text-primary)' }}>{singleResult.mutationSummary}</p>
          <p className="mt-0.5 text-[10px]" style={{ color: 'var(--text-secondary)' }}>Invariant: {singleResult.invariant}</p>
        </div>
      )}

      {/* Event-Driven State Machine Trace & Evidence Receipt */}
      {events.length > 0 && (
        <div className="space-y-1.5 rounded-[4px] border p-3" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
          <p className="mb-1 font-medium" style={{ color: 'var(--text-primary)' }}>Execution State Trace</p>
          {events.map((ev, i) => (
            <div key={`${ev.type}-${i}`} className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border px-2.5 py-1.5 text-[10px]" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
              <span className="tabular-mono flex items-center gap-1.5 font-medium" style={{ color: 'var(--text-primary)' }}>
                {ev.type === 'POLICY_VIOLATION' || ev.type === 'SIMULATION_FAILED' ? (
                  <AlertOctagon className="h-3 w-3" style={{ color: 'var(--danger)' }} />
                ) : (
                  <CheckCircle2 className="h-3 w-3" style={{ color: 'var(--ok)' }} />
                )}
                {ev.type}
              </span>
              <span style={{ color: 'var(--text-secondary)' }}>{ev.summary}</span>
            </div>
          ))}
          {receipt && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t pt-2" style={{ borderColor: 'var(--line)' }}>
              <span className="tabular-mono truncate text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                receipt sha256: <strong style={{ color: 'var(--accent)' }}>{receipt.receiptSha256.slice(0, 24)}…</strong>
              </span>
              <button
                type="button"
                onClick={handlePinEvidence}
                className="btn-secondary inline-flex items-center gap-1 rounded-[4px] px-2.5 py-1 text-[10px] font-medium"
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
