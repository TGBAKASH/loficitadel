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
  buildCreatePolicyVaultPtb,
  buildCreateTreasuryVaultPtb,
  discoverUserPolicyVaultsLive,
  fetchDemoPolicyVaultLive,
  simulatePolicyVaultSpend,
  simulatePolicyVaultUnauthorizedPause,
  type OwnedTreasuryVaultSummary,
  type PolicyVaultLiveState,
  type PolicyVaultSimResult,
} from '../../lib/policyVaultClient';
import { useCitadelStore } from '../../stores/useCitadelStore';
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
  const [ownedVaults, setOwnedVaults] = React.useState<{ vaults: PolicyVaultLiveState[]; treasuryVaults: OwnedTreasuryVaultSummary[] }>({ vaults: [], treasuryVaults: [] });
  const walletAddress = useCitadelStore((s) => s.walletAddress);
  const openTxProposal = useCitadelStore((s) => s.openTxProposal);

  React.useEffect(() => {
    if (!walletAddress) {
      setOwnedVaults({ vaults: [], treasuryVaults: [] });
      return;
    }
    void discoverUserPolicyVaultsLive(walletAddress, 'testnet').then((r) => {
      setOwnedVaults({ vaults: r.vaults, treasuryVaults: r.treasuryVaults });
    });
  }, [walletAddress]);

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
        <div className="rounded-[4px] border p-3.5" style={{ borderColor: 'var(--line-strong)', background: 'var(--bg)' }}>
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: 'var(--text-primary)' }}>
              <Lock className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} /> aegis_vault (Live Testnet)
            </span>
            <TruthBadge origin="LIVE_TESTNET" />
          </div>
          <p className="tabular-mono mt-1.5 break-all text-[10px]" style={{ color: 'var(--text-secondary)' }}>
            pkg: {VAULT_META.packageId}
          </p>
          <p className="tabular-mono mt-0.5 break-all text-[10px]" style={{ color: 'var(--text-muted)' }}>
            vault: {VAULT_META.demoPolicyVaultId}
          </p>
          <div className="mt-2 flex flex-wrap gap-3 text-[10px]">
            <a
              href={`https://suiscan.xyz/testnet/object/${VAULT_META.packageId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 hover:underline"
              style={{ color: 'var(--accent)' }}
            >
              Inspect Package <ExternalLink className="h-2.5 w-2.5" />
            </a>
            <a
              href={`https://suiscan.xyz/testnet/tx/${VAULT_META.txDigest}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 hover:underline"
              style={{ color: 'var(--ok)' }}
            >
              Publish Tx <ExternalLink className="h-2.5 w-2.5" />
            </a>
          </div>
        </div>

        <div className="rounded-[4px] border p-3.5" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: 'var(--text-primary)' }}>
              <ShieldCheck className="h-3.5 w-3.5" style={{ color: 'var(--ok)' }} /> citadel_core (Live Testnet)
            </span>
            <span className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>Epoch {CITADEL_TESTNET_DEPLOYMENTS.epoch}</span>
          </div>
          <p className="tabular-mono mt-1.5 break-all text-[10px]" style={{ color: 'var(--text-secondary)' }}>
            pkg: {CORE_META.packageId}
          </p>
          <p className="mt-1 text-[10px]" style={{ color: 'var(--text-secondary)' }}>
            Shared ThreatRegistry: <span className="tabular-mono" style={{ color: 'var(--text-primary)' }}>{VAULT_META.threatRegistryId.slice(0, 14)}…</span>
          </p>
          <a
            href={`https://suiscan.xyz/testnet/object/${CORE_META.packageId}`}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1.5 inline-flex items-center gap-1 text-[10px] hover:underline"
            style={{ color: 'var(--ok)' }}
          >
            Inspect citadel_core <ExternalLink className="h-2.5 w-2.5" />
          </a>
        </div>
      </div>

      {/* Live Vault Parameters */}
      <div className="rounded-[4px] border p-4" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-medium" style={{ color: 'var(--text-primary)' }}>On-Chain Guardrail Policy (Enforced by Sui Move VM)</p>
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              Even if an AI agent is tricked or hijacked, Sui validators mathematically abort unauthorized transactions before funds move.
            </p>
          </div>
          <button
            type="button"
            disabled={loadingState}
            onClick={() => void loadVault()}
            className="btn-secondary inline-flex items-center gap-1 rounded-[4px] px-2.5 py-1 text-[10px]"
          >
            <RefreshCw className={`h-3 w-3 ${loadingState ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-[4px] border p-2.5" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
            <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>24h Spend Cap</p>
            <p className="tabular-mono mt-0.5 font-medium" style={{ color: 'var(--accent)' }}>
              {(Number(vaultState?.dailySpendCapMist ?? VAULT_META.demoDailyCapMist) / 1e9).toFixed(2)} SUI
            </p>
          </div>
          <div className="rounded-[4px] border p-2.5" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
            <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Max Slippage Cap</p>
            <p className="tabular-mono mt-0.5 font-medium" style={{ color: 'var(--ok)' }}>
              {((vaultState?.maxSlippageBps ?? VAULT_META.demoMaxSlippageBps) / 100).toFixed(2)}%
            </p>
          </div>
          <div className="rounded-[4px] border p-2.5" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
            <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Spent Today</p>
            <p className="tabular-mono mt-0.5 font-medium" style={{ color: 'var(--text-primary)' }}>
              {(Number(vaultState?.spentTodayMist ?? '0') / 1e9).toFixed(2)} SUI
            </p>
          </div>
          <div className="rounded-[4px] border p-2.5" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
            <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Vault Status</p>
            <p className="mt-0.5 font-medium" style={{ color: vaultState?.paused ? 'var(--danger)' : 'var(--ok)' }}>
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
          className="btn-primary inline-flex items-center justify-center gap-1.5 rounded-[4px] px-3 py-2.5 text-[11px] font-medium disabled:opacity-50"
        >
          <CheckCircle2 className="h-3.5 w-3.5" /> Test Valid (0.10 SUI)
        </button>
        <button
          type="button"
          disabled={simBusy}
          onClick={() => void runProof('rogue_spend')}
          className="inline-flex items-center justify-center gap-1.5 rounded-[4px] border px-3 py-2.5 text-[11px] font-medium transition disabled:opacity-50"
          style={{ borderColor: 'var(--danger)', background: 'transparent', color: 'var(--danger)' }}
        >
          <ShieldAlert className="h-3.5 w-3.5" /> Try Rogue AI (5.00 SUI)
        </button>
        <button
          type="button"
          disabled={simBusy}
          onClick={() => void runProof('stranger_pause')}
          className="btn-secondary inline-flex items-center justify-center gap-1.5 rounded-[4px] px-3 py-2.5 text-[11px] font-medium disabled:opacity-50"
        >
          <ShieldOff className="h-3.5 w-3.5" style={{ color: 'var(--warn)' }} /> Test Stranger Pause
        </button>
      </div>

      {/* Validator Simulation Results */}
      {results.length > 0 && (
        <div className="space-y-2">
          {results.map((r, i) => {
            const blockedAsExpected =
              Boolean(r.blockedByOwnershipGuard) ||
              (r.expectedAbortCode !== undefined && !r.passed && r.abortCodeDetected === r.expectedAbortCode);
            const borderColor = r.passed ? 'var(--ok)' : blockedAsExpected ? 'var(--accent)' : 'var(--danger)';
            return (
              <div
                key={`${r.actionLabel}-${i}`}
                className="rounded-[4px] border p-3"
                style={{ borderColor, background: 'var(--bg)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{r.actionLabel}</span>
                  <span className="tabular-mono rounded-[4px] border px-2 py-0.5 text-[10px] font-medium" style={{ borderColor: 'var(--line)', color: borderColor }}>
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
                  <p className="tabular-mono mt-1 break-words text-[10px]" style={{ color: 'var(--text-secondary)' }}>{r.rawError}</p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* User-Owned Vault Creation & Discovery */}
      <div className="rounded-[4px] border p-3.5" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-medium" style={{ color: 'var(--text-primary)' }}>
              Personal Policy &amp; Treasury Vaults ({ownedVaults.vaults.length + ownedVaults.treasuryVaults.length} owned on Testnet)
            </p>
            <p className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
              Mint an owned PolicyVault or bounded-cap TreasuryVault&lt;SUI&gt; with non-custodial clear signing.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                openTxProposal({
                  id: `pv_create_${Date.now()}`,
                  title: 'Create Personal PolicyVault (Testnet)',
                  subtitle: 'Sets 0.50 SUI/day agent cap & 1.50% slippage ceiling on-chain',
                  kind: 'vault_tx',
                  network: 'testnet',
                  metadataSummary: { 'Daily Cap': '0.50 SUI', 'Max Slippage': '1.50%', Guardian: 'LOFI Treasury' },
                  buildTx: async (senderAddress) =>
                    buildCreatePolicyVaultPtb({
                      senderAddress,
                      dailySpendCapSui: 0.5,
                      maxSlippageBps: 150,
                      network: 'testnet',
                    }),
                  onConfirmed: () => {
                    if (walletAddress) {
                      void discoverUserPolicyVaultsLive(walletAddress, 'testnet').then((r) =>
                        setOwnedVaults({ vaults: r.vaults, treasuryVaults: r.treasuryVaults }),
                      );
                    }
                  },
                })
              }
              className="btn-secondary h-7 rounded-[4px] px-3 text-[11px] font-medium"
            >
              + Create PolicyVault
            </button>
            <button
              type="button"
              onClick={() =>
                openTxProposal({
                  id: `tv_create_${Date.now()}`,
                  title: 'Create Custody TreasuryVault<SUI> (Testnet)',
                  subtitle: 'Separates OwnerCap, time-limited OperatorSessionCap, and emergency rescue',
                  kind: 'vault_tx',
                  network: 'testnet',
                  metadataSummary: { 'Withdraw Cap': '0.50 SUI/24h', Asset: 'SUI' },
                  buildTx: async (senderAddress) =>
                    buildCreateTreasuryVaultPtb({
                      senderAddress,
                      dailyWithdrawCapSui: 0.5,
                      maxSlippageBps: 100,
                      network: 'testnet',
                    }),
                })
              }
              className="btn-secondary h-7 rounded-[4px] px-3 text-[11px] font-medium"
            >
              + Create TreasuryVault
            </button>
          </div>
        </div>
      </div>

      {/* Honest Self-Audit: Verify Our Own Testnet Deployer UpgradeCaps */}
      <div className="rounded-[4px] border p-3.5" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-medium" style={{ color: 'var(--text-primary)' }}>Don&apos;t Just Trust Us — Audit Our Own Deployer Caps</p>
            <p className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
              Checks whether LOFI CITADEL&apos;s Testnet deployer still holds mutable UpgradeCap or AdminCap objects (honest transparency).
            </p>
          </div>
          <button
            type="button"
            disabled={capAuditBusy}
            onClick={() => void runSelfCapCheck()}
            className="btn-secondary rounded-[4px] px-3 py-1.5 text-[10px] font-medium disabled:opacity-50"
          >
            {capAuditBusy ? 'Checking GraphQL…' : 'Verify Our Deployer Caps'}
          </button>
        </div>
        {selfCapAudit && (
          <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-[4px] border px-3 py-2 text-[10px]" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
            <TruthBadge origin="LIVE_TESTNET" />
            <span className="tabular-mono font-medium" style={{ color: 'var(--text-primary)' }}>
              Found {selfCapAudit.hotCaps.filter((c) => c.capKind === 'UpgradeCap').length} UpgradeCap(s) &amp;{' '}
              {selfCapAudit.hotCaps.filter((c) => c.capKind === 'AdminCap').length} AdminCap(s) across {selfCapAudit.totalObjectsSampled} objects.
            </span>
            <span style={{ color: 'var(--text-muted)' }}>
              (Testnet demo only — for Mainnet production, move UpgradeCaps to multisig/timelock!)
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
