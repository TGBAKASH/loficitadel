import React from 'react';
import { CalendarClock, ExternalLink, Layers, UserCheck } from 'lucide-react';
import type { EdgeErrorCode } from '@lofi-citadel/shared-types';
import {
  classifyWalletMirror,
  computeShannonEntropyBits,
  fetchWalletBalancesUnifiedLive,
  resolveSuinsReverse,
  sharedSuiTransport,
  type UnifiedWalletBalance,
  type WalletMirrorClassification,
} from '@lofi-citadel/sui-engine';

/**
 * Wallet Mirror & Sui AddressBalance Split Card (`WalletMirrorCard.tsx`).
 *
 * Brings two verified Dec 25, 2026 audit upgrades right into the Check screen:
 *   1. True `coinBalance` vs `addressBalance` split via `SuiGrpcClient.listBalances`
 *      (catches wallets where 90%+ of SUI sits in Sui's 2026 Address Balance, not `Coin<SUI>`).
 *   2. Upgraded 7-signal Wallet Mirror archetype classifier (`Publish` deployers, `H=0` exchange
 *      hubs, `StakedSui` validators, treasury inflow ratio, and perp/DeFi signals).
 *   3. Optional historical snapshot query via `/api/edge/intel/wallet/balances-at` (Inodra `?at=`).
 */

export const WalletMirrorCard: React.FC<{
  address: string;
  network: 'mainnet' | 'testnet';
}> = ({ address, network }) => {
  const [busy, setBusy] = React.useState(false);
  const [mirror, setMirror] = React.useState<WalletMirrorClassification | null>(null);
  const [suiSplit, setSuiSplit] = React.useState<UnifiedWalletBalance | null>(null);
  const [archiveDate, setArchiveDate] = React.useState('2026-11-01');
  const [archiveBusy, setArchiveBusy] = React.useState(false);
  const [archiveMsg, setArchiveMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    const clean = address.trim();
    if (!/^0x[0-9a-fA-F]{1,64}$/.test(clean)) return;
    setBusy(true);
    setMirror(null);
    setSuiSplit(null);
    setArchiveMsg(null);

    const q = `query MirrorSample($addr: SuiAddress!) {
      sent: transactions(last: 30, filter: { sentAddress: $addr }) {
        nodes {
          digest
          kind {
            __typename
            ... on ProgrammableTransaction {
              commands(first: 10) {
                nodes {
                  __typename
                  ... on MoveCallCommand {
                    function { name module { name package { address } } }
                  }
                }
              }
            }
          }
        }
      }
      recv: transactions(last: 50, filter: { affectedAddress: $addr }) {
        nodes { digest }
      }
      staked: objects(first: 20, filter: { owner: $addr, type: "0x3::staking_pool::StakedSui" }) {
        nodes { address }
      }
    }`;

    Promise.all([
      fetchWalletBalancesUnifiedLive(clean, network, 10).catch(() => []),
      resolveSuinsReverse(clean, network).catch(() => null),
      sharedSuiTransport
        .graphql<{
          sent?: {
            nodes?: Array<{
              digest?: string;
              kind?: {
                commands?: {
                  nodes?: Array<{
                    __typename?: string;
                    function?: { name?: string; module?: { name?: string; package?: { address?: string } } };
                  }>;
                };
              };
            }>;
          };
          recv?: { nodes?: Array<{ digest?: string }> };
          staked?: { nodes?: Array<{ address?: string }> };
        }>(network, q, { addr: clean }, { timeoutMs: 7500, maxRetries: 1 })
        .catch(() => null),
    ])
      .then(([balances, suinsName, gqlRes]) => {
        if (!active) return;
        const sui = balances.find((b) => b.coinType.toLowerCase().endsWith('::sui::sui')) ?? null;
        setSuiSplit(sui);

        const sentNodes = gqlRes?.data?.sent?.nodes ?? [];
        const recvNodes = gqlRes?.data?.recv?.nodes ?? [];
        const stakedCount = gqlRes?.data?.staked?.nodes?.length ?? 0;

        const fnCounts = new Map<string, number>();
        const pkgSet = new Set<string>();
        let hasPublish = false;
        const sampleCalls: string[] = [];

        for (const tx of sentNodes) {
          for (const cmd of tx.kind?.commands?.nodes ?? []) {
            if (cmd.__typename === 'PublishCommand') hasPublish = true;
            if (cmd.__typename === 'MoveCallCommand' && cmd.function?.name) {
              const pkg = cmd.function.module?.package?.address ?? '';
              const mod = cmd.function.module?.name ?? '';
              const key = `${mod}::${cmd.function.name}`;
              if (pkg) pkgSet.add(pkg.toLowerCase());
              fnCounts.set(key, (fnCounts.get(key) ?? 0) + 1);
              if (sampleCalls.length < 24) sampleCalls.push(key);
            } else if (cmd.__typename) {
              fnCounts.set(cmd.__typename, (fnCounts.get(cmd.__typename) ?? 0) + 1);
            }
          }
        }

        const entropy = computeShannonEntropyBits([...fnCounts.values()]);
        const sentDigests = new Set(sentNodes.map((n) => n.digest).filter(Boolean));
        const pureInboundCount = recvNodes.filter((n) => n.digest && !sentDigests.has(n.digest)).length;
        const topTxDigest = sentNodes[0]?.digest ?? recvNodes[0]?.digest ?? null;

        setMirror(
          classifyWalletMirror({
            address: clean,
            sentTxCount: sentNodes.length,
            receivedTxCount: pureInboundCount,
            uniquePackages: pkgSet.size,
            entropyBits: entropy,
            stakedObjectCount: stakedCount,
            hasPublishCommand: hasPublish,
            sampleMoveCalls: sampleCalls,
            knownLabel: suinsName,
            txTimeUsdAvailable: false,
            topTxDigest,
          }),
        );
      })
      .finally(() => {
        if (active) setBusy(false);
      });

    return () => {
      active = false;
    };
  }, [address, network]);

  const checkPastBalance = async () => {
    if (!archiveDate) return;
    setArchiveBusy(true);
    setArchiveMsg(null);
    try {
      const iso = `${archiveDate}T00:00:00Z`;
      const res = await fetch(
        `/api/edge/intel/wallet/balances-at?address=${encodeURIComponent(address)}&at=${encodeURIComponent(iso)}`,
      );
      const data = (await res.json()) as {
        balance?: string;
        asOfCheckpoint?: number;
        verifiedAsOfDriftSeconds?: number;
        error?: EdgeErrorCode;
      };
      if (res.status === 503 && data.error === 'intel_source_unavailable') {
        setArchiveMsg('Past-date archive requires server-side archival credentials on the edge worker.');
      } else if (!res.ok) {
        setArchiveMsg(`Archive lookup failed: ${data.error ?? `HTTP ${res.status}`}`);
      } else {
        const suiVal = Number(BigInt(data.balance ?? '0')) / 1e9;
        setArchiveMsg(
          `On ${archiveDate}: ${suiVal.toLocaleString(undefined, { maximumFractionDigits: 4 })} SUI (cp #${data.asOfCheckpoint?.toLocaleString() ?? '?'}, drift ${data.verifiedAsOfDriftSeconds ?? 0}s).`,
        );
      }
    } catch {
      setArchiveMsg('Archive proxy is available when running against the deployed Cloudflare Worker.');
    } finally {
      setArchiveBusy(false);
    }
  };

  const suiTotal = suiSplit ? Number(BigInt(suiSplit.totalBalance)) / 1e9 : 0;
  const suiCoin = suiSplit ? Number(BigInt(suiSplit.coinBalance)) / 1e9 : 0;
  const suiAddr = suiSplit ? Number(BigInt(suiSplit.addressBalance)) / 1e9 : 0;
  const addrPct = suiSplit?.addressBalanceSharePct ?? 0;

  return (
    <section
      className="space-y-3 rounded-xl p-4"
      style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="inline-flex items-center gap-2 text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
          <UserCheck className="h-4 w-4" style={{ color: 'var(--accent)' }} />
          Wallet Mirror &amp; Address Balance Split
        </h4>
        {mirror && (
          <span
            className="rounded px-2 py-0.5 text-[10.5px] font-semibold"
            style={{
              background: 'var(--accent-soft)',
              color: 'var(--accent)',
              border: '1px solid var(--line-strong)',
            }}
          >
            {mirror.label}
          </span>
        )}
      </div>

      {busy ? (
        <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
          Reading live on-chain SUI balances and recent wallet activity…
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Unified Coin vs Address Balance Split */}
          <div className="space-y-2 rounded-lg p-3" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span
                className="inline-flex items-center gap-1.5 font-medium"
                style={{ color: 'var(--text-primary)' }}
                title={
                  suiSplit?.source === 'grpc_unified'
                    ? 'Combined from both individual SUI coin objects and your direct account balance via Sui gRPC'
                    : 'Fetched directly from Sui GraphQL'
                }
              >
                <Layers className="h-3.5 w-3.5" style={{ color: 'var(--ok)' }} />
                {suiSplit?.source === 'grpc_unified'
                  ? 'Live On-Chain SUI (Coins + Direct)'
                  : 'Live On-Chain SUI'}
              </span>
              <strong className="tabular-mono" style={{ color: 'var(--text-primary)' }}>
                {suiTotal.toLocaleString(undefined, { maximumFractionDigits: 4 })} SUI
              </strong>
            </div>

            <div className="flex h-2 w-full overflow-hidden rounded-full" style={{ background: 'var(--surface-inset)' }}>
              <div
                className="h-full transition-all duration-300"
                style={{ width: `${Math.max(0, 100 - addrPct)}%`, background: 'var(--ok)' }}
                title={`SUI Coin Objects: ${suiCoin.toFixed(4)} SUI`}
              />
              <div
                className="h-full transition-all duration-300"
                style={{ width: `${Math.max(0, addrPct)}%`, background: 'var(--accent)' }}
                title={`Direct Address Balance: ${suiAddr.toFixed(4)} SUI`}
              />
            </div>

            <div className="tabular-mono flex flex-wrap justify-between gap-2 text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>
              <span>Wallet Coins: {suiCoin.toLocaleString(undefined, { maximumFractionDigits: 3 })} SUI</span>
              <span style={{ color: addrPct > 20 ? 'var(--accent)' : 'var(--text-secondary)' }}>
                Direct Account Balance: {suiAddr.toLocaleString(undefined, { maximumFractionDigits: 3 })} SUI ({addrPct}%)
              </span>
            </div>

            {addrPct > 50 && (
              <p className="text-[10.5px]" style={{ color: 'var(--accent)' }}>
                Most of this wallet&apos;s SUI sits in the direct account balance (not individual coin objects) — older trackers often miss it.
              </p>
            )}
          </div>

          {/* Behavioral Archetype & Cited Evidence */}
          {mirror && (
            <div className="space-y-1.5 rounded-lg p-3" style={{ background: 'var(--bg)', border: '1px solid var(--line)' }}>
              <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                {mirror.plainEnglishInsight}
              </p>
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {mirror.evidence.slice(0, 3).map((ev, i) => (
                  <span
                    key={`${i}-${ev}`}
                    className="tabular-mono rounded px-1.5 py-0.5 text-[10px]"
                    style={{ background: 'var(--surface-inset)', color: 'var(--text-secondary)' }}
                  >
                    {ev}
                  </span>
                ))}
              </div>
              {mirror.citedTxDigest && (
                <a
                  href={`https://suiscan.xyz/${network}/tx/${mirror.citedTxDigest}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tabular-mono inline-flex items-center gap-1 pt-0.5 text-[10.5px] hover:underline"
                  style={{ color: 'var(--accent)' }}
                >
                  Sample tx {mirror.citedTxDigest.slice(0, 12)}… <ExternalLink className="h-2.5 w-2.5" />
                </a>
              )}
            </div>
          )}
        </div>
      )}

      {/* Historical Snapshot (Inodra ?at= verified!) */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 pt-2 text-[11px]"
        style={{ borderTop: '1px solid var(--line)' }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <CalendarClock className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
          <span style={{ color: 'var(--text-secondary)' }}>Past SUI balance on</span>
          <input
            type="date"
            value={archiveDate}
            onChange={(e) => setArchiveDate(e.target.value)}
            aria-label="Historical balance date"
            className="tabular-mono rounded px-2 py-0.5 text-[11px] outline-none"
            style={{ background: 'var(--bg)', border: '1px solid var(--line-strong)', color: 'var(--text-primary)' }}
          />
          <button
            type="button"
            disabled={archiveBusy}
            onClick={() => void checkPastBalance()}
            className="btn-secondary rounded-md px-2.5 py-1 text-[11px] font-medium"
          >
            {archiveBusy ? 'Checking…' : 'Check Archive'}
          </button>
        </div>
        {archiveMsg && (
          <span className="tabular-mono text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>
            {archiveMsg}
          </span>
        )}
      </div>
    </section>
  );
};
