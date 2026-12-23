import React from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import { CITADEL_TESTNET_DEPLOYMENTS } from '@lofi-citadel/shared-types';
import type { WalletHygieneReport } from '@lofi-citadel/sui-engine';
import { TruthBadge } from '../../components/GlobalOverlays';
import { scanWalletHotCapsDirect } from '../../lib/liveDataClient';
import {
  fetchDemoPolicyVaultLive,
  simulatePolicyVaultSpend,
  simulatePolicyVaultUnauthorizedPause,
  type PolicyVaultLiveState,
  type PolicyVaultSimResult,
} from '../../lib/policyVaultClient';
import { acousticDirector } from '../../engine';

const VAULT_META = CITADEL_TESTNET_DEPLOYMENTS.packages.aegis_vault;
const CORE_META = CITADEL_TESTNET_DEPLOYMENTS.packages.citadel_core;

/**
 * Live On-Chain Move Guardrail Vault Panel (`GuardrailVaultPanel.tsx`).
 *
 * Executes REAL Sui Testnet `SuiGraphQLClient.simulateTransaction` calls against the
 * published `aegis_vault::policy_vault` contract — zero wallet required!
 */
export const GuardrailVaultPanel: React.FC = () => {
  const [vaultState, setVaultState] = React.useState<PolicyVaultLiveState | null>(null);
  const [loadingState, setLoadingState] = React.useState(false);
  const [simBusy, setSimBusy] = React.useState(false);
  const [results, setResults] = React.useState<PolicyVaultSimResult[]>([]);
  const [capAuditBusy, setCapAuditBusy] = React.useState(false);
  const [selfCapAudit, setSelfCapAudit] = React.useState<WalletHygieneReport | null>(null);

  const runSelfCapCheck = async () => {
    setCapAuditBusy(true);
    try {
      const res = await scanWalletHotCapsDirect(CITADEL_TESTNET_DEPLOYMENTS.deployer, 'testnet');
      setSelfCapAudit(res.report);
      acousticDirector.playUiClick('confirm');
    } finally {
      setCapAuditBusy(false);
    }
  };

  const loadVault = React.useCallback(async () => {
    setLoadingState(true);
    try {
      setVaultState(await fetchDemoPolicyVaultLive());
    } finally {
      setLoadingState(false);
    }
  }, []);

  const initRef = React.useRef(false);
  React.useEffect(() => {
    if (initRef.current) return;
    initRef.current = true;
    void loadVault();
  }, [loadVault]);

  const runProof = async (kind: 'valid_spend' | 'rogue_spend' | 'stranger_pause') => {
    setSimBusy(true);
    try {
      let res: PolicyVaultSimResult;
      if (kind === 'valid_spend') {
        res = await simulatePolicyVaultSpend(100_000_000n, 'Valid AI Action: Spend 0.10 SUI (≤ 0.50 SUI cap)');
      } else if (kind === 'rogue_spend') {
        res = await simulatePolicyVaultSpend(5_000_000_000n, 'Rogue AI Attack: Try Spend 5.00 SUI (> 0.50 SUI cap)', 7);
      } else {
        res = await simulatePolicyVaultUnauthorizedPause();
      }
      setResults((prev) => [res, ...prev.slice(0, 5)]);
      acousticDirector.playUiClick(res.passed ? 'confirm' : 'warn');
    } finally {
      setSimBusy(false);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Live Published Contracts Header */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="rounded-xl border border-[#8D959C] bg-[#F7F4EC] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#1B2430]">
              <Lock className="h-3.5 w-3.5 text-[#4D7EAF]" /> aegis_vault (Live Testnet)
            </span>
            <TruthBadge origin="LIVE_TESTNET" />
          </div>
          <p className="tabular-mono mt-1.5 break-all text-[10px] text-[#43505C]">
            pkg: {VAULT_META.packageId}
          </p>
          <p className="tabular-mono mt-0.5 break-all text-[10px] text-[#5E6A75]">
            vault: {VAULT_META.demoPolicyVaultId}
          </p>
          <div className="mt-2 flex flex-wrap gap-3 text-[10px]">
            <a
              href={`https://suiscan.xyz/testnet/object/${VAULT_META.packageId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[#4D7EAF] hover:underline"
            >
              Inspect Package <ExternalLink className="h-2.5 w-2.5" />
            </a>
            <a
              href={`https://suiscan.xyz/testnet/tx/${VAULT_META.txDigest}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[#3D7672] hover:underline"
            >
              Publish Tx <ExternalLink className="h-2.5 w-2.5" />
            </a>
          </div>
        </div>

        <div className="rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#1B2430]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#3D7672]" /> citadel_core (Live Testnet)
            </span>
            <span className="tabular-mono text-[10px] text-[#43505C]">Epoch {CITADEL_TESTNET_DEPLOYMENTS.epoch}</span>
          </div>
          <p className="tabular-mono mt-1.5 break-all text-[10px] text-[#43505C]">
            pkg: {CORE_META.packageId}
          </p>
          <p className="mt-1 text-[10px] text-[#43505C]">
            Shared ThreatRegistry: <span className="tabular-mono text-[#1B2430]">{VAULT_META.threatRegistryId.slice(0, 14)}…</span>
          </p>
          <a
            href={`https://suiscan.xyz/testnet/object/${CORE_META.packageId}`}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1.5 inline-flex items-center gap-1 text-[10px] text-[#3D7672] hover:underline"
          >
            Inspect citadel_core <ExternalLink className="h-2.5 w-2.5" />
          </a>
        </div>
      </div>

      {/* Live Vault Parameters */}
      <div className="rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-semibold text-[#1B2430]">On-Chain Guardrail Policy (Enforced by Sui Move VM)</p>
            <p className="text-[11px] text-[#43505C]">
              Even if an AI agent is tricked or hijacked, Sui validators mathematically abort unauthorized transactions before funds move.
            </p>
          </div>
          <button
            type="button"
            disabled={loadingState}
            onClick={() => void loadVault()}
            className="inline-flex items-center gap-1 rounded-lg border border-[#D4CFC2] bg-[#FFFDF7] px-2.5 py-1 text-[10px] text-[#43505C] hover:text-[#1B2430]"
          >
            <RefreshCw className={`h-3 w-3 ${loadingState ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-lg bg-[#FFFDF7] p-2.5">
            <p className="text-[10px] text-[#43505C]">24h Spend Cap</p>
            <p className="tabular-mono mt-0.5 font-semibold text-[#4D7EAF]">
              {(Number(vaultState?.dailySpendCapMist ?? VAULT_META.demoDailyCapMist) / 1e9).toFixed(2)} SUI
            </p>
          </div>
          <div className="rounded-lg bg-[#FFFDF7] p-2.5">
            <p className="text-[10px] text-[#43505C]">Max Slippage Cap</p>
            <p className="tabular-mono mt-0.5 font-semibold text-[#3D7672]">
              {((vaultState?.maxSlippageBps ?? VAULT_META.demoMaxSlippageBps) / 100).toFixed(2)}%
            </p>
          </div>
          <div className="rounded-lg bg-[#FFFDF7] p-2.5">
            <p className="text-[10px] text-[#43505C]">Spent Today</p>
            <p className="tabular-mono mt-0.5 font-semibold text-[#1B2430]">
              {(Number(vaultState?.spentTodayMist ?? '0') / 1e9).toFixed(2)} SUI
            </p>
          </div>
          <div className="rounded-lg bg-[#FFFDF7] p-2.5">
            <p className="text-[10px] text-[#43505C]">Vault Status</p>
            <p className={`mt-0.5 font-semibold ${vaultState?.paused ? 'text-[#8B3850]' : 'text-[#3D7672]'}`}>
              {vaultState?.paused ? 'PAUSED' : 'ACTIVE'}
            </p>
          </div>
        </div>
      </div>

      {/* 1-Click Live Validator Proof Buttons */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <button
          type="button"
          disabled={simBusy}
          onClick={() => void runProof('valid_spend')}
          className="gold-cta inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-[11px] font-semibold disabled:opacity-50"
        >
          <CheckCircle2 className="h-3.5 w-3.5" /> Test Valid (0.10 SUI)
        </button>
        <button
          type="button"
          disabled={simBusy}
          onClick={() => void runProof('rogue_spend')}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#B05C74] bg-[#F6ECEE] px-3 py-2.5 text-[11px] font-semibold text-[#8B3850] transition hover:bg-[#F2E3E7] disabled:opacity-50"
        >
          <ShieldAlert className="h-3.5 w-3.5" /> Try Rogue AI (5.00 SUI)
        </button>
        <button
          type="button"
          disabled={simBusy}
          onClick={() => void runProof('stranger_pause')}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#8D959C] bg-[#FFFDF7] px-3 py-2.5 text-[11px] font-semibold text-[#1B2430] transition hover:border-[#4D7EAF]/45 disabled:opacity-50"
        >
          <ShieldOff className="h-3.5 w-3.5 text-[#7A5E2A]" /> Test Stranger Pause
        </button>
      </div>

      {/* Validator Simulation Results */}
      {results.length > 0 && (
        <div className="space-y-2">
          {results.map((r, i) => {
            const blockedAsExpected =
              Boolean(r.blockedByOwnershipGuard) ||
              (r.expectedAbortCode !== undefined && !r.passed && r.abortCodeDetected === r.expectedAbortCode);
            return (
              <div
                key={`${r.actionLabel}-${i}`}
                className={`rounded-xl border p-3 ${
                  r.passed
                    ? 'border-[#3D7672]/45 bg-[#EDE8DC]'
                    : blockedAsExpected
                      ? 'border-[#4D7EAF]/45 bg-[#EDE8DC]'
                      : 'border-[#B05C74] bg-[#F6ECEE]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#1B2430]">{r.actionLabel}</span>
                  <span className="tabular-mono rounded-full bg-[#F7F4EC] px-2.5 py-0.5 text-[10px] font-semibold text-[#1B2430]">
                    {r.passed
                      ? 'VALIDATOR: SUCCESS'
                      : r.blockedByOwnershipGuard
                        ? 'BLOCKED BY SUI OWNERSHIP GUARD'
                        : blockedAsExpected
                          ? `BLOCKED ON-CHAIN (${r.errorName} · #${r.abortCodeDetected})`
                          : r.errorName
                            ? `ABORT: ${r.errorName}`
                            : 'FAILED'}
                  </span>
                </div>
                {r.rawError && (
                  <p className="tabular-mono mt-1 break-words text-[10px] text-[#43505C]">{r.rawError}</p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Honest Self-Audit: Verify Our Own Testnet Deployer UpgradeCaps */}
      <div className="rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-semibold text-[#1B2430]">Don&apos;t Just Trust Us — Audit Our Own Deployer Caps</p>
            <p className="text-[10px] text-[#43505C]">
              Checks whether LOFI CITADEL&apos;s Testnet deployer still holds mutable UpgradeCap or AdminCap objects (honest transparency).
            </p>
          </div>
          <button
            type="button"
            disabled={capAuditBusy}
            onClick={() => void runSelfCapCheck()}
            className="rounded-lg border border-[#8D959C] bg-[#FFFDF7] px-3 py-1.5 text-[10px] font-semibold text-[#3D7672] transition hover:border-[#4D7EAF]/50 disabled:opacity-50"
          >
            {capAuditBusy ? 'Checking GraphQL…' : 'Verify Our Deployer Caps'}
          </button>
        </div>
        {selfCapAudit && (
          <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-lg bg-[#FFFDF7] px-3 py-2 text-[10px]">
            <TruthBadge origin="LIVE_TESTNET" />
            <span className="tabular-mono font-semibold text-[#1B2430]">
              Found {selfCapAudit.hotCaps.filter((c) => c.capKind === 'UpgradeCap').length} UpgradeCap(s) &amp;{' '}
              {selfCapAudit.hotCaps.filter((c) => c.capKind === 'AdminCap').length} AdminCap(s) across {selfCapAudit.totalObjectsSampled} objects.
            </span>
            <span className="text-[#43505C]">
              (Testnet demo only — for Mainnet production, move UpgradeCaps to multisig/timelock!)
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
