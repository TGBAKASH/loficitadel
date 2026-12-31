import React from 'react';
import type { Transaction } from '@mysten/sui/transactions';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import { decodePtb, isNonCoinStructType } from '@lofi-citadel/ptb-checker';
import { fetchUsdPricesBestEffort, getManyCoinMetadataLive, sharedSuiTransport } from '@lofi-citadel/sui-engine';
import {
  clearSignAndSubmitBuiltTx,
  dryRunSuiTransaction,
  type DryRunSummary,
} from '../lib/suiTxBuilder';
import {
  DEFAULT_FIREWALL_POLICY,
  evaluateTxFirewallPolicy,
  type FirewallDecision,
} from '../lib/txFirewall';
import {
  connectSuiWallet,
  discoverSuiWallets,
  findConnectedWalletAccount,
  normalizeSuiAddress,
  sha256Hex,
  subscribeWalletEvents,
  type DiscoveredSuiWallet,
} from '../lib/walletStandard';
import { useCitadelStore } from '../stores/useCitadelStore';
import { VerdictSummaryCard } from './VerdictSummaryCard';

/**
 * Mandatory Non-Custodial Clear-Signing & Simulation Modal (`TxExecutionModal.tsx`).
 *
 * Enforces the strict 5-stage Sui execution pipeline on every state-changing user action:
 *   1. Build PTB via `@mysten/sui` `Transaction`
 *   2. Dry-Run via Sui 2026 GraphQL `simulateTransaction`
 *   3. Evaluate Programmable Sentinel Firewall (`ALLOW` / `WARN` / `DENY`)
 *   4. Wallet Standard `sui:signAndExecuteTransaction` (user explicit wallet approval)
 *   5. Poll GraphQL finality & record verified Suiscan TX digest
 */

export interface TxExecutionRequest {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly kind:
    | 'swap'
    | 'deepbook_limit'
    | 'deepbook_deposit'
    | 'deepbook_withdraw'
    | 'deepbook_cancel'
    | 'incinerator_batch'
    | 'dust_sweep'
    | 'water_donate'
    | 'vault_tx'
    | 'walrus_certify'
    | 'custom_ptb';
  readonly network: 'mainnet' | 'testnet';
  readonly buildTx: (senderAddress: string) => Promise<Transaction>;
  /** Optional builder returning both `tx` and an already-executed simulation to avoid redundant RPC dry-runs. */
  readonly buildTxWithDryRun?: (senderAddress: string) => Promise<{ tx: Transaction; dryRun: DryRunSummary }>;
  readonly expectedRecipient?: string;
  readonly actualRecipient?: string;
  readonly targetHasDenyCap?: boolean;
  readonly targetPackageVersion?: number;
  readonly metadataSummary?: Record<string, string | number>;
  readonly onConfirmed?: (result: {
    digest: string;
    balanceChanges: DryRunSummary['balanceChanges'];
  }) => void;
}

type StageId = 'building' | 'simulating' | 'firewall' | 'ready' | 'signing' | 'finalizing' | 'pending' | 'confirmed' | 'error';

export const TxExecutionModal: React.FC = () => {
  const proposal = useCitadelStore((s) => s.pendingTxProposal);
  const closeTxProposal = useCitadelStore((s) => s.closeTxProposal);
  const walletAddress = useCitadelStore((s) => s.walletAddress);
  const connectedWalletName = useCitadelStore((s) => s.connectedWalletName);
  const setConnectedWallet = useCitadelStore((s) => s.setConnectedWallet);
  const recordTxHistory = useCitadelStore((s) => s.recordTxHistory);
  const pushToast = useCitadelStore((s) => s.pushToast);

  const [wallets, setWallets] = React.useState<DiscoveredSuiWallet[]>([]);
  const [selectedWallet, setSelectedWallet] = React.useState<DiscoveredSuiWallet | null>(null);
  const [stage, setStage] = React.useState<StageId>('building');
  const [builtTx, setBuiltTx] = React.useState<Transaction | null>(null);
  const [dryRun, setDryRun] = React.useState<DryRunSummary | null>(null);
  const [firewall, setFirewall] = React.useState<FirewallDecision | null>(null);
  const [overrideWarn, setOverrideWarn] = React.useState(false);
  const [digest, setDigest] = React.useState<string | null>(null);
  const [errMsg, setErrMsg] = React.useState<string | null>(null);
  const runSeqRef = React.useRef(0);

  React.useEffect(() => {
    const found = discoverSuiWallets();
    setWallets(found);
    // Only bind an extension wallet that actually owns the connected `walletAddress`
    // (prevents "Read-Only Watch" / "Guest Sandbox" from pretending to be a signer!).
    const matched =
      connectedWalletName && walletAddress
        ? found.find(
            (w) =>
              w.name === connectedWalletName &&
              findConnectedWalletAccount(w, walletAddress) !== null,
          ) ?? null
        : null;
    setSelectedWallet(matched);
  }, [connectedWalletName, walletAddress, proposal?.id]);

  // Listen for live wallet extension account switches / disconnects
  React.useEffect(() => {
    if (!selectedWallet) return;
    return subscribeWalletEvents(selectedWallet, (accounts) => {
      if (!accounts || accounts.length === 0) {
        setConnectedWallet(null, null);
        setSelectedWallet(null);
      } else if (walletAddress && !findConnectedWalletAccount(selectedWallet, walletAddress)) {
        setConnectedWallet(accounts[0]!.address, selectedWallet.name);
      }
    });
  }, [selectedWallet, walletAddress, setConnectedWallet]);

  // Escape closes dialog except during active signing / finalizing
  React.useEffect(() => {
    if (!proposal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && stage !== 'signing' && stage !== 'finalizing') {
        closeTxProposal();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [proposal, stage, closeTxProposal]);

  const runBuildAndSimulate = React.useCallback(async () => {
    if (!proposal) return;
    const seq = ++runSeqRef.current;
    setStage('building');
    setBuiltTx(null);
    setDryRun(null);
    setFirewall(null);
    setErrMsg(null);
    setDigest(null);
    setOverrideWarn(false);

    // Never substitute a third-party treasury address as the simulation sender; fail closed if malformed.
    const simSender = normalizeSuiAddress(walletAddress?.trim() ?? '');
    if (!simSender) {
      setErrMsg('Connect a valid Sui wallet address to simulate exact coin inputs and balance changes.');
      setStage('error');
      return;
    }

    try {
      let tx: Transaction;
      let sim: DryRunSummary;
      if (proposal.buildTxWithDryRun) {
        const built = await proposal.buildTxWithDryRun(simSender);
        if (seq !== runSeqRef.current) return;
        tx = built.tx;
        sim = built.dryRun;
        setBuiltTx(tx);
        setDryRun(sim);
      } else {
        tx = await proposal.buildTx(simSender);
        if (seq !== runSeqRef.current) return;
        setBuiltTx(tx);
        setStage('simulating');
        sim = await dryRunSuiTransaction(tx, simSender, proposal.network);
        if (seq !== runSeqRef.current) return;
        setDryRun(sim);
      }
      setStage('firewall');

      // Resolve authoritative on-chain decimals in chunks of 6 (prioritizing sender coin types first).
      const senderBcs = sim.balanceChanges.filter((b) => normalizeSuiAddress(b.owner) === simSender);
      const parseSignedInt = (raw: string): bigint | null => {
        const clean = raw.trim();
        return /^-?\d+$/.test(clean) ? BigInt(clean) : null;
      };
      const senderCoinTypes = Array.from(new Set(senderBcs.map((b) => b.coinType)));
      const allUniqueCoins = Array.from(
        new Set([...senderCoinTypes, ...sim.balanceChanges.map((b) => b.coinType)]),
      );
      const uniqueCoins = allUniqueCoins.slice(0, 64);
      const partialMetadataCount = Math.max(0, allUniqueCoins.length - uniqueCoins.length);
      const resolvedDecimals: Record<string, number> = {};
      const hasSenderSwapLegs =
        senderBcs.some((b) => (parseSignedInt(b.amount) ?? 0n) < 0n) &&
        senderBcs.some((b) => (parseSignedInt(b.amount) ?? 0n) > 0n);
      // Resolve authoritative on-chain decimals in ONE batched parallel GraphQL call
      const usdPricePromise = hasSenderSwapLegs
        ? fetchUsdPricesBestEffort(senderCoinTypes, proposal.network)
        : Promise.resolve(new Map<string, number>());
      const batchMetaMap = await getManyCoinMetadataLive(uniqueCoins, proposal.network).catch(() => new Map());
      for (const ct of uniqueCoins) {
        const meta = batchMetaMap.get(ct) ?? batchMetaMap.get(ct.toLowerCase());
        if (
          meta &&
          (meta.resolvedFrom === 'graphql_live' || meta.resolvedFrom === 'seed') &&
          Number.isInteger(meta.decimals) &&
          meta.decimals >= 0 &&
          meta.decimals <= 18
        ) {
          resolvedDecimals[ct] = meta.decimals;
        }
      }
      const usdPriceMap = await usdPricePromise;
      const usdPricesByCoinType: Record<string, number> = {};
      for (const [k, v] of usdPriceMap.entries()) {
        usdPricesByCoinType[k] = v;
      }
      if (seq !== runSeqRef.current) return;

      // Scan raw canonical BCS bytes via `decodePtb` AND actual sender-owned object exits from
      // `sim.objectChanges` (never blindly flagging borrowed &OwnerCaps in `sim.objectTypes`).
      const transferredObjectTypes: string[] = [];
      const nonCoinObjectExits: string[] = [];
      const senderSuiDeltaMist = senderBcs
        .filter((b) => {
          const parts = b.coinType.trim().split('::');
          if (parts.length !== 3) return false;
          const norm = normalizeSuiAddress(parts[0]!);
          return norm === '0x0000000000000000000000000000000000000000000000000000000000000002' &&
            parts[1] === 'sui' &&
            parts[2] === 'SUI';
        })
        .reduce((acc, b) => acc + (parseSignedInt(b.amount) ?? 0n), 0n);
      let isKioskCloseTx = false;
      let hasExternalTransfer = false;
      if (sim.ok && (!sim.txBytesB64 || sim.txBytesB64.trim().length < 16)) {
        setErrMsg('Refusing transaction with missing raw BCS bytes for firewall verification.');
        setStage('error');
        return;
      }
      let computedSha256 = '';
      if (sim.txBytesB64 && sim.txBytesB64.trim().length >= 16) {
        try {
          const bin = atob(sim.txBytesB64.trim().replace(/\s+/g, ''));
          const rawBytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i += 1) rawBytes[i] = bin.charCodeAt(i);
          computedSha256 = sha256Hex(rawBytes);
          const decoded = decodePtb(rawBytes);
          if (!decoded.decoded) {
            setErrMsg('Refusing non-canonical transaction bytes (BCS decode failed).');
            setStage('error');
            return;
          }
          if (decoded.hasReservationTrailer) {
            setErrMsg('Refusing transaction carrying synthetic 0xac coin-reservation trailer.');
            setStage('error');
            return;
          }
          isKioskCloseTx = decoded.moveCalls.some((mc) => {
            const pkg = normalizeSuiAddress(mc.packageId);
            return pkg === '0x0000000000000000000000000000000000000000000000000000000000000002' &&
              mc.module === 'kiosk' &&
              mc.function === 'close_and_withdraw';
          });
          hasExternalTransfer = decoded.transfers.some((xfer) => {
            const dest = xfer.recipient ? normalizeSuiAddress(xfer.recipient) : null;
            return !dest || dest !== simSender;
          });
          const exemptKioskCap = isKioskCloseTx && !hasExternalTransfer && senderSuiDeltaMist >= 0n;
          if (decoded.sensitiveCapHits.length > 0) {
            for (const hit of decoded.sensitiveCapHits) {
              if (exemptKioskCap && /kioskownercap/i.test(hit)) continue;
              transferredObjectTypes.push(hit);
            }
          }
        } catch {
          setErrMsg('Could not decode raw transaction bytes for firewall inspection.');
          setStage('error');
          return;
        }
      }
      if (sim.objectChanges && sim.objectChanges.length > 0) {
        const exemptKioskCap = isKioskCloseTx && !hasExternalTransfer && senderSuiDeltaMist >= 0n;
        for (const oc of sim.objectChanges) {
          if (oc.inputState !== 'Exists') continue;
          const inOwner = oc.inputOwner;
          if (!inOwner || (inOwner.kind !== 'AddressOwner' && inOwner.kind !== 'ConsensusAddressOwner')) continue;
          if (normalizeSuiAddress(inOwner.address ?? '') !== simSender) continue;
          if (!isNonCoinStructType(oc.objectType)) continue;
          const outOwner = oc.outputOwner;
          const deleted = oc.idOperation === 'Deleted' || oc.outputState === 'DoesNotExist';
          const transferredAway =
            Boolean(outOwner) &&
            (outOwner!.kind === 'AddressOwner' || outOwner!.kind === 'ConsensusAddressOwner') &&
            normalizeSuiAddress(outOwner!.address ?? '') !== simSender;
          const wrapped = outOwner?.kind === 'ObjectOwner';
          const shared = outOwner?.kind === 'Shared';
          const frozen = outOwner?.kind === 'Immutable';
          if (!deleted && !transferredAway && !wrapped && !shared && !frozen) continue;
          if (deleted && exemptKioskCap && /^0x0*2::kiosk::KioskOwnerCap$/i.test(oc.objectType.trim())) {
            continue;
          }
          const exitReason = deleted
            ? (oc.idOperation === 'None' && oc.outputState === 'DoesNotExist' ? 'wrapped' : 'deleted')
            : wrapped
              ? 'wrapped'
              : shared
                ? 'shared'
                : frozen
                  ? 'frozen'
                  : 'transferred';
          const exitLabel = `${oc.objectType || oc.objectId} (${exitReason})`;
          nonCoinObjectExits.push(exitLabel);
          if (oc.objectType) transferredObjectTypes.push(oc.objectType);
        }
      }
      if (sim.txBytesSha256 && computedSha256 && sim.txBytesSha256 !== computedSha256) {
        setErrMsg('Simulation byte digest mismatch — refusing tampered dry-run payload.');
        setStage('error');
        return;
      }
      try {
        const txData = tx.getData();
        for (const cmd of txData.commands) {
          if (cmd.$kind === 'MoveCall') {
            const mc = cmd.MoveCall;
            const callSig = `${mc.module}::${mc.function}`;
            if (/transfer.*cap|upgrade_cap|treasury_cap|deny_cap|owner_cap|guardian_cap|agent_cap|make_immutable|destroy_genesis|authorize_upgrade|commit_upgrade|set_authorized/i.test(callSig)) {
              transferredObjectTypes.push(callSig);
            }
          }
        }
      } catch {
        // ignore serialization quirks
      }

      // Guarantee `txBytesSha256` is pinned from decoded raw bytes when caller left it empty
      const pinnedDryRun: DryRunSummary =
        !sim.txBytesSha256 && computedSha256
          ? { ...sim, txBytesSha256: computedSha256 }
          : sim;
      if (pinnedDryRun !== sim) setDryRun(pinnedDryRun);

      const fw = evaluateTxFirewallPolicy({
        dryRun: pinnedDryRun,
        senderAddress: simSender,
        policy: DEFAULT_FIREWALL_POLICY,
        expectedRecipient: proposal.expectedRecipient,
        actualRecipient: proposal.actualRecipient,
        targetHasDenyCap: proposal.targetHasDenyCap,
        targetPackageVersion: proposal.targetPackageVersion,
        resolvedDecimals,
        usdPricesByCoinType,
        transferredObjectTypes,
        nonCoinObjectExits,
        partialMetadataCount,
        proposalKind: proposal.kind,
      });
      setFirewall(fw);
      setStage('ready');
    } catch (err) {
      if (seq !== runSeqRef.current) return;
      setErrMsg(err instanceof Error ? err.message : 'PTB construction failed.');
      setStage('error');
    }
  }, [proposal, walletAddress]);

  const stageRef = React.useRef<StageId>(stage);
  stageRef.current = stage;
  const activeHistoryIdRef = React.useRef<string | null>(null);
  const activeProposalIdRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!proposal) return;
    // Do NOT abort or reset an active wallet signature / finality poll if the wallet emits an account refresh!
    if (
      activeProposalIdRef.current === proposal.id &&
      (stageRef.current === 'signing' || stageRef.current === 'finalizing')
    ) {
      return;
    }
    activeProposalIdRef.current = proposal.id;
    activeHistoryIdRef.current = null;
    void runBuildAndSimulate();
  }, [proposal?.id, walletAddress]);

  if (!proposal) return null;

  const isLockedBusy = stage === 'signing' || stage === 'finalizing';
  const hasRealConnectedSigner = Boolean(
    walletAddress && selectedWallet && findConnectedWalletAccount(selectedWallet, walletAddress),
  );
  const fwBlocked =
    !dryRun?.ok ||
    firewall?.action === 'DENY' ||
    (firewall?.action === 'WARN' && !overrideWarn);
  const canSign = stage === 'ready' && hasRealConnectedSigner && builtTx && dryRun && !fwBlocked;

  const handleCloseSafe = () => {
    if (!isLockedBusy) closeTxProposal();
  };

  const handleConnectWallet = async (entry: DiscoveredSuiWallet) => {
    try {
      const addr = await connectSuiWallet(entry);
      if (addr) {
        setSelectedWallet(entry);
        setConnectedWallet(addr, entry.name);
        pushToast({ tone: 'success', title: `${entry.name} connected`, message: `${addr.slice(0, 8)}…${addr.slice(-6)}` });
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Wallet connection canceled.');
    }
  };

  const handleRecheckFinality = async () => {
    if (!digest || !proposal || !dryRun) return;
    const seq = runSeqRef.current;
    const lockedId = proposal.id;
    const histId = activeHistoryIdRef.current ?? `${lockedId}_${digest.slice(0, 8)}`;
    activeHistoryIdRef.current = histId;
    setStage('finalizing');
    const finality = await sharedSuiTransport.waitForTxFinality(proposal.network, digest, 12_000);
    if (seq !== runSeqRef.current || activeProposalIdRef.current !== lockedId) return;
    if (finality.status === 'SUCCESS') {
      setStage('confirmed');
      recordTxHistory({
        id: histId,
        network: proposal.network,
        kind: 'wallet_tx',
        label: proposal.title,
        digest,
        status: 'success',
        createdAtMs: Date.now(),
      });
      pushToast({
        tone: 'success',
        title: `${proposal.title} confirmed`,
        message: `Digest ${digest.slice(0, 10)}… finalized on Sui ${proposal.network}.`,
      });
      proposal.onConfirmed?.({ digest, balanceChanges: dryRun.balanceChanges });
    } else if (finality.status === 'FAILURE') {
      recordTxHistory({
        id: histId,
        network: proposal.network,
        kind: 'wallet_tx',
        label: proposal.title,
        digest,
        status: 'failed',
        createdAtMs: Date.now(),
      });
      setErrMsg(finality.error ?? 'Transaction failed on-chain.');
      setStage('error');
    } else {
      setStage('pending');
    }
  };

  const handleSignAndBroadcast = async () => {
    if (!selectedWallet || !walletAddress || !builtTx || !dryRun || !proposal) return;
    const seq = runSeqRef.current;
    const lockedId = proposal.id;
    setStage('signing');
    setErrMsg(null);
    try {
      const res = await clearSignAndSubmitBuiltTx({
        entry: selectedWallet,
        network: proposal.network,
        tx: builtTx,
        dryRun,
        accountAddress: walletAddress,
      });
      if (seq !== runSeqRef.current || activeProposalIdRef.current !== lockedId) return;
      if (!res.ok || !res.digest) {
        setErrMsg(res.errors.join(' ') || 'Wallet did not submit transaction.');
        setStage('error');
        return;
      }

      const histId = `${lockedId}_${res.digest.slice(0, 8)}`;
      activeHistoryIdRef.current = histId;
      setDigest(res.digest);
      setStage('finalizing');
      recordTxHistory({
        id: histId,
        network: proposal.network,
        kind: 'wallet_tx',
        label: proposal.title,
        digest: res.digest,
        status: 'pending',
        createdAtMs: Date.now(),
      });

      const finality = await sharedSuiTransport.waitForTxFinality(
        proposal.network,
        res.digest,
        18_000,
      );
      if (seq !== runSeqRef.current || activeProposalIdRef.current !== lockedId) return;
      if (finality.status === 'FAILURE') {
        recordTxHistory({
          id: histId,
          network: proposal.network,
          kind: 'wallet_tx',
          label: proposal.title,
          digest: res.digest,
          status: 'failed',
          createdAtMs: Date.now(),
        });
        setErrMsg(finality.error ?? 'Transaction failed on-chain.');
        setStage('error');
        return;
      }
      if (finality.status !== 'SUCCESS') {
        // Never mark timed-out PENDING transactions as Confirmed or trigger onConfirmed()!
        setStage('pending');
        pushToast({
          tone: 'warning',
          title: `${proposal.title} still confirming`,
          message: `Digest ${res.digest.slice(0, 10)}… submitted. Check finality before continuing.`,
        });
        return;
      }

      setStage('confirmed');
      recordTxHistory({
        id: histId,
        network: proposal.network,
        kind: 'wallet_tx',
        label: proposal.title,
        digest: res.digest,
        status: 'success',
        createdAtMs: Date.now(),
      });
      pushToast({
        tone: 'success',
        title: `${proposal.title} confirmed`,
        message: `Digest ${res.digest.slice(0, 10)}… finalized on Sui ${proposal.network}.`,
      });
      proposal.onConfirmed?.({ digest: res.digest, balanceChanges: dryRun.balanceChanges });
    } catch (err) {
      if (seq !== runSeqRef.current || activeProposalIdRef.current !== lockedId) return;
      setErrMsg(err instanceof Error ? err.message : 'Transaction broadcast failed.');
      setStage('error');
    }
  };

  const explorerUrl = digest
    ? `https://suiscan.xyz/${proposal.network}/tx/${digest}`
    : null;

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center p-4"
      style={{ background: 'rgba(10, 12, 16, 0.78)' }}
      onClick={handleCloseSafe}
      role="dialog"
      aria-modal="true"
      aria-labelledby="tx-clear-sign-title"
    >
      <div
        className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-[6px] p-4 sm:p-5"
        style={{
          background: 'var(--surface)',
          border: '1px solid var(--line-strong)',
          color: 'var(--text-primary)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-start justify-between gap-3 pb-3"
          style={{ borderBottom: '1px solid var(--line)' }}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className="tabular-mono rounded-[3px] px-1.5 py-0.5 text-[10px] font-medium uppercase"
                style={{
                  border: '1px solid var(--line)',
                  color: proposal.network === 'mainnet' ? 'var(--ok)' : 'var(--accent)',
                }}
              >
                {proposal.network}
              </span>
              <span className="text-[11px] font-medium uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                Clear-Sign Simulation
              </span>
            </div>
            <h2 id="tx-clear-sign-title" className="mt-1 text-[16px] font-semibold tracking-[-0.015em]">
              {proposal.title}
            </h2>
            <p className="mt-0.5 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
              {proposal.subtitle}
            </p>
          </div>
          <button
            type="button"
            disabled={isLockedBusy}
            onClick={handleCloseSafe}
            aria-label="Close transaction clear-signing dialog"
            className="rounded-[4px] p-1.5 transition hover:opacity-75 disabled:opacity-30"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 5-Stage Stepper */}
        <div className="mt-3 flex flex-wrap gap-1.5 text-[10px] sm:grid sm:grid-cols-5">
          {[
            { id: 'building', label: '1. Build PTB' },
            { id: 'simulating', label: '2. Dry-Run' },
            { id: 'firewall', label: '3. Firewall' },
            { id: 'signing', label: '4. Wallet Sign' },
            { id: 'confirmed', label: '5. Finality' },
          ].map((s, idx) => {
            const order: Record<StageId, number> = {
              building: 0,
              simulating: 1,
              firewall: 2,
              ready: 3,
              signing: 3,
              finalizing: 4,
              pending: 4,
              confirmed: 5,
              error: 2,
            };
            const curIdx = order[stage];
            const done = curIdx > idx || stage === 'confirmed';
            const active = curIdx === idx && stage !== 'error';
            return (
              <div
                key={s.id}
                className="tabular-mono shrink-0 whitespace-nowrap rounded-[3px] px-2 py-1 text-center font-medium sm:shrink sm:whitespace-normal"
                style={{
                  border: `1px solid ${active ? 'var(--accent)' : done ? 'var(--ok)' : 'var(--line)'}`,
                  background: done ? 'var(--ok-bg)' : 'var(--surface-raised)',
                  color: done ? 'var(--ok)' : active ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                {s.label}
              </div>
            );
          })}
        </div>

        {/* Summary Params */}
        {proposal.metadataSummary && Object.keys(proposal.metadataSummary).length > 0 && (
          <div
            className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-[4px] p-2.5 text-[11px] sm:grid-cols-3"
            style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}
          >
            {Object.entries(proposal.metadataSummary).map(([k, v]) => (
              <div key={k} className="min-w-0">
                <div className="text-[10px] uppercase tracking-[0.05em]" style={{ color: 'var(--text-muted)' }}>
                  {k}
                </div>
                <div className="tabular-mono truncate font-medium">{String(v)}</div>
              </div>
            ))}
          </div>
        )}

        {/* Simulation & Sentinel Balance Diff */}
        <div className="mt-3 space-y-2.5">
          {stage === 'building' || stage === 'simulating' || stage === 'firewall' ? (
            <div
              className="rounded-[4px] px-3 py-4 text-[12px]"
              style={{ background: 'var(--bg)', border: '1px solid var(--line)', color: 'var(--text-secondary)' }}
            >
              Running live Sui {proposal.network} GraphQL <code className="tabular-mono">simulateTransaction</code> &amp; security pre-checks…
            </div>
          ) : null}

          {firewall && (
            <div
              className="rounded-[4px] p-3"
              style={{
                background: 'var(--bg)',
                border: `1px solid ${
                  firewall.action === 'DENY'
                    ? 'var(--danger)'
                    : firewall.action === 'WARN'
                      ? 'var(--warn)'
                      : 'var(--ok)'
                }`,
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className="inline-flex items-center gap-1.5 text-[12px] font-semibold"
                  style={{
                    color:
                      firewall.action === 'DENY'
                        ? 'var(--danger)'
                        : firewall.action === 'WARN'
                          ? 'var(--warn)'
                          : 'var(--ok)',
                  }}
                >
                  {firewall.action === 'ALLOW' ? (
                    <ShieldCheck className="h-4 w-4" />
                  ) : firewall.action === 'WARN' ? (
                    <AlertTriangle className="h-4 w-4" />
                  ) : (
                    <ShieldAlert className="h-4 w-4" />
                  )}
                  Sentinel Verdict: {firewall.action}
                </span>
                <span className="tabular-mono text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Net Gas: {firewall.gasSui.toFixed(6)} SUI
                </span>
              </div>

              <ul className="mt-2 space-y-1 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                {firewall.plainEnglish.map((line, i) => (
                  <li key={i} className="tabular-mono text-[11px]">
                    {line}
                  </li>
                ))}
              </ul>

              {firewall.triggeredRules.length > 0 && (
                <div className="mt-2.5 space-y-1.5 border-t pt-2" style={{ borderColor: 'var(--line)' }}>
                  {firewall.triggeredRules.map((rule) => (
                    <div key={rule.id} className="text-[11px]">
                      <span
                        className="font-semibold"
                        style={{ color: rule.severity === 'deny' ? 'var(--danger)' : 'var(--warn)' }}
                      >
                        [{rule.severity.toUpperCase()}] {rule.title}:
                      </span>{' '}
                      <span style={{ color: 'var(--text-secondary)' }}>{rule.detail}</span>
                    </div>
                  ))}
                </div>
              )}

              {firewall.action === 'WARN' && dryRun?.ok && (
                <label className="mt-2.5 flex cursor-pointer items-center gap-2 text-[11px]">
                  <input
                    type="checkbox"
                    checked={overrideWarn}
                    onChange={(e) => setOverrideWarn(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  <span style={{ color: 'var(--text-primary)' }}>
                    I reviewed the simulated balance diff above and approve proceeding.
                  </span>
                </label>
              )}
            </div>
          )}

          {errMsg && (
            <div
              className="rounded-[4px] p-2.5 text-[11px]"
              style={{
                border: '1px solid var(--danger)',
                background: 'var(--danger-bg)',
                color: 'var(--danger)',
              }}
            >
              {errMsg}
            </div>
          )}

          {stage === 'confirmed' && explorerUrl && (
            <VerdictSummaryCard
              compact
              tone="verified"
              badge="Confirmed On-Chain"
              title="Transaction Complete"
              explanation={
                firewall && firewall.plainEnglish.length > 0
                  ? `${firewall.plainEnglish.join(' · ')}. Network gas paid: ${firewall.gasSui.toFixed(6)} SUI.`
                  : `Your Sui ${proposal.network} transaction finalized on-chain.`
              }
              actions={[
                {
                  label: 'View on SuiScan ↗',
                  variant: 'secondary',
                  onClick: () => window.open(explorerUrl, '_blank', 'noopener,noreferrer'),
                },
                {
                  label: 'Done',
                  variant: 'primary',
                  onClick: closeTxProposal,
                },
              ]}
            />
          )}

          {explorerUrl && stage !== 'confirmed' && (
            <div
              className="flex items-center justify-between gap-2 rounded-lg p-2.5 text-[11px]"
              style={{
                border: '1px solid var(--ok)',
                background: 'var(--ok-bg)',
                color: 'var(--ok)',
              }}
            >
              <span className="inline-flex items-center gap-1.5 font-medium">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Submitted — Awaiting Finality
              </span>
              <a
                href={explorerUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="tabular-mono inline-flex items-center gap-1 underline underline-offset-2"
              >
                {digest?.slice(0, 10)}… <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          )}
        </div>

        {/* Clear-Signing Hijack Defense Notice */}
        <p
          className="mt-3 rounded-[4px] border px-2.5 py-1.5 text-[10.5px] leading-snug"
          style={{ borderColor: 'var(--line)', background: 'var(--surface-inset)', color: 'var(--text-secondary)' }}
        >
          Never approve if your wallet&apos;s simulated balance change differs from above — protects you even if this site is compromised.
        </p>

        {/* Wallet Connection or Action Footer */}
        <div
          className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-3"
          style={{ borderTop: '1px solid var(--line)' }}
        >
          {!hasRealConnectedSigner ? (
            <div className="flex flex-wrap items-center gap-2">
              {wallets.length > 0 ? (
                wallets.map((w) => (
                  <button
                    key={w.name}
                    type="button"
                    onClick={() => void handleConnectWallet(w)}
                    className="btn-secondary inline-flex h-8 items-center gap-1.5 rounded-[4px] px-3 text-[12px] font-medium"
                  >
                    <Wallet className="h-3.5 w-3.5" /> Connect {w.name} to Sign
                  </button>
                ))
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  <Lock className="h-3.5 w-3.5" /> Install Slush / Suiet / Nightly / OKX Wallet to sign this simulated PTB.
                </span>
              )}
            </div>
          ) : (
            <div className="tabular-mono text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              Signer: {selectedWallet?.name} ({walletAddress?.slice(0, 6)}…{walletAddress?.slice(-4)})
            </div>
          )}

          <div className="ml-auto flex items-center gap-2">
            {stage === 'pending' && (
              <button
                type="button"
                onClick={() => void handleRecheckFinality()}
                className="btn-secondary h-8 rounded-[4px] px-3 text-[12px] font-medium"
              >
                Check Finality
              </button>
            )}
            <button
              type="button"
              disabled={isLockedBusy}
              onClick={() => void runBuildAndSimulate()}
              className="btn-secondary h-8 rounded-[4px] px-3 text-[12px] font-medium disabled:opacity-40"
            >
              Re-Simulate
            </button>
            {stage === 'confirmed' ? (
              <button
                type="button"
                onClick={closeTxProposal}
                className="btn-primary h-8 rounded-[4px] px-4 text-[12px] font-medium"
              >
                Done
              </button>
            ) : stage === 'pending' ? (
              <button
                type="button"
                onClick={closeTxProposal}
                className="btn-primary h-8 rounded-[4px] px-4 text-[12px] font-medium"
              >
                Close (Still Confirming)
              </button>
            ) : (
              <button
                type="button"
                disabled={!canSign}
                onClick={() => void handleSignAndBroadcast()}
                className="btn-primary inline-flex h-8 items-center gap-1.5 rounded-[4px] px-4 text-[12px] font-medium disabled:cursor-not-allowed disabled:opacity-40"
              >
                {stage === 'signing'
                  ? 'Approve in Wallet…'
                  : stage === 'finalizing'
                    ? 'Confirming…'
                    : 'Sign & Broadcast'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
