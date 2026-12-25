import React from 'react';
import {
  Activity,
  Box,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Link2,
  Network,
  RefreshCw,
  Search,
  ShieldAlert,
  TrendingDown,
  Wallet,
} from 'lucide-react';
import {
  SUPPORTED_SWAP_TOKENS,
  buildOfficialDexSwapUrl,
  fetchWalletCoinInventory,
  formatTokenPriceUsd,
  formatUsdCompact,
  getCoinMetadataLive,
  inspectMoveBytecodeLive,
  inspectUpgradeCapAndVersionsLive,
  normalizeCoinTypeLookupKey,
  type DeepCoinSecurityReport,
  type DirectPoolXrayReport,
  type LiveHolderAndLpReport,
  type MoveBytecodeAuditReport,
  type OhlcvCandle,
  type PoolTapeForensicsReport,
  type UpgradeCapInspection,
} from '@lofi-citadel/sui-engine';
import { runMoveBytecodeAnalysisOffThread } from '../../lib/forensicsWorkerClient';
import { buildShareableScanUrl, readInitialScanParam } from '../../lib/universalInput';
import {
  fetchDexScreenerBatchDirect,
  fetchLiveSuiUsdPrice,
  fetchMultiDexDirect,
  fetchPoolTapeDirect,
  inspectDirectPoolsDirect,
  inspectHoldersAndLpDirect,
} from '../../lib/liveDataClient';
import { TokenAvatar } from '../../components/TokenAvatar';
import { ScrollReveal, SpotlightCard } from '../../components/ScrollMotion';
import { acousticDirector } from '../../engine';
import {
  HolderBubbleClusterCanvas,
  HolderDistributionBar,
  TradesAndCandlesCanvas,
} from '../../components/charts';
import {
  VerdictSummaryCard,
  type VerdictCheckPill,
  type VerdictTone,
} from '../../components/VerdictSummaryCard';
import {
  runSwarmInvestigation,
  type UnifiedInvestigationReport,
} from '../../lib/swarmController';
import { useCitadelStore } from '../../stores/useCitadelStore';

const QUICK_EXAMPLES: ReadonlyArray<{ label: string; value: string; net?: 'mainnet' | 'testnet' }> = [
  { label: 'LOFI', value: '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI', net: 'mainnet' },
  { label: 'BLUB', value: 'BLUB', net: 'mainnet' },
  { label: 'WAL', value: 'WAL', net: 'mainnet' },
  { label: 'Official Lofi URL', value: 'https://www.lofitheyeti.com' },
  { label: 'Fake Phish URL', value: 'https://cetus.zone.claim-airdrop.xyz/connect-wallet' },
];

const EXIT_CLIFF_USD_SIZES = [25, 250, 1000, 5000] as const;

interface ExitCliffRow {
  usdSize: number;
  tokenAmount: number;
  ok: boolean;
  outputUsd: number;
  retentionPct: number;
  venue: string;
}

interface WalletHoldingRow {
  coinType: string;
  symbol: string;
  balanceFormatted: number;
  priceUsd: number;
  valueUsd: number;
  iconUrl?: string;
}

function dedupeCoinName(rep: DeepCoinSecurityReport): string {
  if (!rep.metadata) return `Move Package (${rep.packageInfo.moduleCount} modules)`;
  const s = rep.metadata.symbol.trim();
  const n = rep.metadata.name.trim();
  if (!n || s.toLowerCase() === n.toLowerCase()) return s;
  return `${s} (${n})`;
}

/**
 * Deep On-Chain Sui Forensic Cockpit (`UniversalCheckBar.tsx`).
 *
 * Goes beyond generic checkers / AI summaries with 4 visible forensic sections:
 *   A. Sui Move Authority & `UpgradeCap` X-Ray (caps, versions/diffs, ABI entry traps)
 *   B. Live 24h Candles, Wash-Trading Detector & Whale Flow (GeckoTerminal 300-trade tape)
 *   C. Insider Bubble Cluster Map & Deployer Bag (Bubblemaps-style click-to-inspect canvas)
 *   D. Multi-Size Exit Liquidity Cliff Test ($25 / $250 / $1,000 / $5,000 live sell quotes)
 *
 * Zero letter grades (`A+`, `100/100`), zero raw JSON dumps, zero third-party swap signing.
 */
export const UniversalCheckBar: React.FC<{ onLaunch3DSwarm?: () => void }> = ({ onLaunch3DSwarm }) => {
  const pushToast = useCitadelStore((s) => s.pushToast);
  const activeScanTarget = useCitadelStore((s) => s.activeScanTarget);
  const activeScanNetwork = useCitadelStore((s) => s.activeScanNetwork);
  const swarm = useCitadelStore((s) => s.swarmInvestigation);
  const setLastLiveAuditReport = useCitadelStore((s) => s.setLastLiveAuditReport);
  const setPendingSwapCoinType = useCitadelStore((s) => s.setPendingSwapCoinType);
  const setDistrict = useCitadelStore((s) => s.setDistrict);

  const [input, setInput] = React.useState(activeScanTarget);
  const [net, setNet] = React.useState<'mainnet' | 'testnet'>(activeScanNetwork);
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<UnifiedInvestigationReport | null>(null);
  const [copiedCa, setCopiedCa] = React.useState(false);

  // Coin forensic panels
  const [upgradeCapInfo, setUpgradeCapInfo] = React.useState<UpgradeCapInspection | null>(null);
  const [abiReport, setAbiReport] = React.useState<MoveBytecodeAuditReport | null>(null);
  const [holderReport, setHolderReport] = React.useState<LiveHolderAndLpReport | null>(null);
  const [poolTape, setPoolTape] = React.useState<PoolTapeForensicsReport | null>(null);
  const [tapeBusy, setTapeBusy] = React.useState(false);
  const [exitCliff, setExitCliff] = React.useState<ExitCliffRow[]>([]);
  const [cliffBusy, setCliffBusy] = React.useState(false);
  const [directPools, setDirectPools] = React.useState<DirectPoolXrayReport | null>(null);
  const [directPoolsBusy, setDirectPoolsBusy] = React.useState(false);

  // Wallet holdings with real coin icons & USD values
  const [walletHoldings, setWalletHoldings] = React.useState<WalletHoldingRow[]>([]);
  const [holdingsBusy, setHoldingsBusy] = React.useState(false);

  const checkSeqRef = React.useRef(0);

  const runExitCliffTest = React.useCallback(
    async (seq: number, coinType: string, symbol: string, decimals: number, priceUsd: number) => {
      if (!priceUsd || priceUsd <= 0) {
        setExitCliff([]);
        return;
      }
      const suiTok = SUPPORTED_SWAP_TOKENS.find((t) => t.symbol === 'SUI')!;
      const usdcTok = SUPPORTED_SWAP_TOKENS.find((t) => t.symbol === 'USDC')!;
      const isSui = normalizeCoinTypeLookupKey(coinType) === normalizeCoinTypeLookupKey(suiTok.coinType);
      const quoteTok = isSui ? usdcTok : suiTok;

      setCliffBusy(true);
      setExitCliff([]);
      try {
        const suiPriceRes = await fetchLiveSuiUsdPrice();
        if (checkSeqRef.current !== seq) return;
        const quotePriceUsd = isSui ? 1 : suiPriceRes.price > 0 ? suiPriceRes.price : 0;
        if (quotePriceUsd <= 0) return;

        const outRows: ExitCliffRow[] = [];
        // Batch 2 at a time to stay friendly to free DEX router rate limits
        for (let i = 0; i < EXIT_CLIFF_USD_SIZES.length; i += 2) {
          const chunk = EXIT_CLIFF_USD_SIZES.slice(i, i + 2);
          const batchRes = await Promise.all(
            chunk.map(async (usdSize) => {
              const tokenAmount = usdSize / priceUsd;
              const route = await fetchMultiDexDirect({
                from: { symbol, coinType, decimals },
                to: quoteTok,
                amountIn: tokenAmount,
              }).catch(() => null);
              if (!route || !route.live || route.bestAmountOut <= 0) {
                return { usdSize, tokenAmount, ok: false, outputUsd: 0, retentionPct: 0, venue: 'Unquoted' };
              }
              const outputUsd = route.bestAmountOut * quotePriceUsd;
              const retentionPct = Number(Math.min(105, (outputUsd / usdSize) * 100).toFixed(1));
              return {
                usdSize,
                tokenAmount,
                ok: true,
                outputUsd,
                retentionPct,
                venue: route.bestVenue.replace(/\s*\([^)]*\)/g, ''),
              };
            }),
          );
          if (checkSeqRef.current !== seq) return;
          outRows.push(...batchRes);
          setExitCliff([...outRows]);
        }
      } finally {
        if (checkSeqRef.current === seq) setCliffBusy(false);
      }
    },
    [],
  );

  const loadWalletHoldings = React.useCallback(async (seq: number, address: string, network: 'mainnet' | 'testnet') => {
    setHoldingsBusy(true);
    setWalletHoldings([]);
    try {
      const inv = await fetchWalletCoinInventory(address, network, { maxPages: 6 });
      if (checkSeqRef.current !== seq) return;
      const entries = Array.from(inv.totalBalanceByType.entries())
        .filter(([, bal]) => bal > 0n)
        .slice(0, 20);
      if (entries.length === 0) return;

      const coinTypes = entries.map(([ct]) => ct);
      const dexMap = network === 'mainnet' ? await fetchDexScreenerBatchDirect(coinTypes) : new Map();
      const rows = await Promise.all(
        entries.map(async ([coinType, rawBal]) => {
          const curated = SUPPORTED_SWAP_TOKENS.find(
            (t) => normalizeCoinTypeLookupKey(t.coinType) === normalizeCoinTypeLookupKey(coinType),
          );
          const market = dexMap.get(normalizeCoinTypeLookupKey(coinType));
          const meta = curated
            ? null
            : await getCoinMetadataLive(coinType, network).catch(() => null);
          const decimals = curated?.decimals ?? meta?.decimals ?? 9;
          const symbol = curated?.symbol ?? market?.symbol ?? meta?.symbol ?? (coinType.split('::')[2] ?? 'COIN').slice(0, 10);
          const bal = Number(rawBal) / 10 ** decimals;
          const priceUsd = market?.priceUsd ?? 0;
          return {
            coinType,
            symbol,
            balanceFormatted: Number.isFinite(bal) ? bal : 0,
            priceUsd,
            valueUsd: Number.isFinite(bal * priceUsd) ? bal * priceUsd : 0,
            iconUrl: market?.iconUrl ?? meta?.iconUrl ?? undefined,
          };
        }),
      );
      if (checkSeqRef.current !== seq) return;
      rows.sort((a, b) => b.valueUsd - a.valueUsd || b.balanceFormatted - a.balanceFormatted);
      setWalletHoldings(rows);
    } catch {
      if (checkSeqRef.current === seq) setWalletHoldings([]);
    } finally {
      if (checkSeqRef.current === seq) setHoldingsBusy(false);
    }
  }, []);

  const runCheck = React.useCallback(
    async (raw: string, overrideNet?: 'mainnet' | 'testnet') => {
      const clean = raw.trim();
      if (!clean) return;
      const seq = ++checkSeqRef.current;
      const useNet = overrideNet ?? net;
      setInput(clean);
      setNet(useNet);
      setBusy(true);
      setResult(null);
      setUpgradeCapInfo(null);
      setAbiReport(null);
      setHolderReport(null);
      setPoolTape(null);
      setTapeBusy(false);
      setExitCliff([]);
      setCliffBusy(false);
      setDirectPools(null);
      setDirectPoolsBusy(false);
      setWalletHoldings([]);
      setHoldingsBusy(false);
      acousticDirector.playScanPulse();
      try {
        const res = await runSwarmInvestigation(clean, useNet);
        if (checkSeqRef.current !== seq) return;
        if (res) {
          setResult(res);
          if (res.kind === 'coin') {
            setLastLiveAuditReport(res.report);
            const coinNet = res.report.network;
            const pkg = res.report.packageId;
            const coinType = res.report.coinType;
            const sym = res.report.metadata?.symbol ?? res.market?.symbol ?? 'COIN';
            const decimals = res.report.metadata?.decimals ?? 9;

            void Promise.all([
              inspectUpgradeCapAndVersionsLive(pkg, coinNet).catch(() => null),
              inspectMoveBytecodeLive(pkg, coinNet, runMoveBytecodeAnalysisOffThread).catch(() => null),
              coinType
                ? inspectHoldersAndLpDirect({
                    coinType,
                    decimals,
                    deployerAddress: res.report.packageInfo.deployerAddress,
                    network: coinNet,
                    dexMarket: res.market,
                  }).catch(() => null)
                : Promise.resolve(null),
            ]).then(([up, abi, holders]) => {
              if (checkSeqRef.current !== seq) return;
              if (up) setUpgradeCapInfo(up);
              if (abi) setAbiReport(abi);
              if (holders) setHolderReport(holders);
            });

            if (res.market?.topPoolAddress || coinType) {
              setTapeBusy(true);
              void fetchPoolTapeDirect(res.market?.topPoolAddress ?? '', { coinType: coinType ?? undefined })
                .then((tape) => {
                  if (checkSeqRef.current === seq) setPoolTape(tape);
                })
                .finally(() => {
                  if (checkSeqRef.current === seq) setTapeBusy(false);
                });
            }

            if (coinType && res.market?.found && res.market.priceUsd > 0 && coinNet === 'mainnet') {
              void runExitCliffTest(seq, coinType, sym, decimals, res.market.priceUsd);
            }
            if (coinType) {
              setDirectPoolsBusy(true);
              void fetchLiveSuiUsdPrice()
                .then((suiPx) =>
                  inspectDirectPoolsDirect({
                    coinType,
                    decimals,
                    suiUsd: suiPx.price > 0 ? suiPx.price : 0.59,
                    network: coinNet,
                  }),
                )
                .then((dp) => {
                  if (checkSeqRef.current === seq) setDirectPools(dp);
                })
                .finally(() => {
                  if (checkSeqRef.current === seq) setDirectPoolsBusy(false);
                });
            }
          } else if (res.kind === 'wallet') {
            void loadWalletHoldings(seq, res.rebate.address, res.rebate.network);
          }
        }
      } finally {
        if (checkSeqRef.current === seq) setBusy(false);
      }
    },
    [net, setLastLiveAuditReport, runExitCliffTest, loadWalletHoldings],
  );

  const lastTargetRef = React.useRef<string>('');
  React.useEffect(() => {
    const param = readInitialScanParam();
    const seed = activeScanTarget || param || '';
    if (seed && seed !== lastTargetRef.current) {
      lastTargetRef.current = seed;
      void runCheck(seed, activeScanNetwork);
    }
  }, [activeScanTarget, activeScanNetwork, runCheck]);

  const handleCopyLink = () => {
    const clean = input.trim();
    if (!clean) return;
    acousticDirector.playCopyChime();
    void navigator.clipboard?.writeText(buildShareableScanUrl(clean));
    pushToast({ tone: 'success', title: 'Scan link copied', message: 'Shareable direct link with zero login required.' });
  };

  const handleCopyCa = (coinType: string) => {
    acousticDirector.playCopyChime();
    void navigator.clipboard?.writeText(coinType);
    setCopiedCa(true);
    window.setTimeout(() => setCopiedCa(false), 1600);
  };

  const candleData: OhlcvCandle[] = React.useMemo(() => {
    if (!poolTape?.candles?.length) return [];
    return poolTape.candles.map((c) => ({
      bucketStartMs: c.timeSec * 1000,
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      volumeBase: c.volumeBase,
      buyVolumeBase: c.volumeBase * 0.5,
      sellVolumeBase: c.volumeBase * 0.5,
      tradeCount: 1,
    }));
  }, [poolTape]);

  const suiTok = SUPPORTED_SWAP_TOKENS.find((t) => t.symbol === 'SUI')!;

  return (
    <div className="space-y-4 text-xs">
      {/* Unified Search Form */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
            On-chain Sui token forensics, wash-trade detection, insider clusters &amp; wallet X-ray
          </span>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_EXAMPLES.map((ex) => (
              <button
                key={ex.label}
                type="button"
                onClick={() => void runCheck(ex.value, ex.net)}
                className="btn-secondary rounded-md px-2.5 py-1 text-[11px] font-medium"
              >
                {ex.label}
              </button>
            ))}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            lastTargetRef.current = input.trim();
            void runCheck(input);
          }}
          className="flex flex-col gap-2 sm:flex-row"
        >
          <select
            value={net}
            onChange={(e) => setNet(e.target.value as 'mainnet' | 'testnet')}
            className="rounded-lg px-3 py-2 text-xs outline-none"
            style={{ background: 'var(--surface-inset)', border: '1px solid var(--line-strong)', color: 'var(--text-primary)' }}
            aria-label="Network"
          >
            <option value="mainnet">Mainnet</option>
            <option value="testnet">Testnet</option>
          </select>
          <div
            className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-3 py-2"
            style={{ background: 'var(--surface-inset)', border: '1px solid var(--line-strong)' }}
          >
            <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="0x...::mod::COIN, wallet address, BLUB, https://..., or tx digest"
              aria-label="Paste Sui coin CA, memecoin, wallet, URL, or transaction digest"
              className="tabular-mono min-w-0 flex-1 bg-transparent text-xs outline-none"
              style={{ color: 'var(--text-primary)' }}
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="btn-primary inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg px-5 text-xs font-semibold disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
            {busy ? 'Auditing…' : 'Check Live'}
          </button>
        </form>
      </div>

      {/* Plain-English Verdict Summary Card */}
      {(busy || swarm.status === 'done') && (() => {
        let tone: VerdictTone = 'loading';
        let badge = `Auditing · ${swarm.network}`;
        let explanation = 'Checking Move caps, UpgradeCap policy, live DEX liquidity, and buy → sell exitability…';
        let pills: VerdictCheckPill[] = [];

        if (!busy && swarm.status === 'done') {
          if (swarm.verdict === 'risk') {
            tone = 'risk';
            badge = 'High Risk — Caution';
          } else if (swarm.verdict === 'caution') {
            tone = 'caution';
            badge = 'Tradeable · Review Permissions';
          } else if (swarm.verdict === 'verified') {
            tone = 'verified';
            badge = 'Verified Official';
          } else {
            tone = 'tradeable';
            badge = 'Tradeable';
          }

          if (result?.kind === 'coin') {
            const rep = result.report;
            const tCap = rep.capOwnership.find((c) => c.capType === 'TreasuryCap');
            const dCap = rep.capOwnership.find((c) => c.capType === 'DenyCap' || c.capType === 'DenyCapV2');
            const supplyLocked = !tCap || tCap.ownerKind === 'Immutable';
            const freezeNone = !dCap || dCap.ownerKind === 'Immutable';
            const canSell = rep.honeypot.tested && rep.honeypot.sellable;
            const liqText = result.market?.found ? formatUsdCompact(result.market.totalLiquidityUsd) : 'No indexed pool';

            explanation =
              rep.honeypot.verdict === 'HONEYPOT_RISK'
                ? `Warning: our live buy → sell simulation suggests you may NOT be able to exit cleanly (${rep.honeypot.retentionPct}% retained). Review contract permissions before interacting.`
                : `${result.authenticity.status === 'verified_official' ? `Official ${result.authenticity.protocolName} contract. ` : ''}${canSell ? `You can buy and sell normally (${rep.honeypot.retentionPct}% retained in round-trip test across ${liqText} liquidity). ` : `No live swap route returned right now (${liqText}). `}${supplyLocked ? 'Supply is permanently locked.' : `Note: ${tCap?.ownerKind} still holds TreasuryCap (mint authority).`}`;

            pills = [
              {
                label: 'Can You Sell?',
                value: rep.honeypot.tested ? (canSell ? `Yes (${rep.honeypot.retentionPct}%)` : 'Blocked / Low') : 'Unquoted',
                tone: canSell ? 'ok' : rep.honeypot.tested ? 'risk' : 'neutral',
              },
              {
                label: 'Supply Fixed?',
                value: supplyLocked ? 'Locked Forever' : 'Creator Can Mint',
                tone: supplyLocked ? 'ok' : 'warn',
              },
              {
                label: 'Freeze Risk?',
                value: freezeNone ? 'None' : 'Active DenyCap',
                tone: freezeNone ? 'ok' : 'risk',
              },
            ];
          } else if (result?.kind === 'wallet') {
            const reb = result.rebate;
            const hotCount = result.permissions?.hotCaps.length ?? 0;
            explanation = `Scanned ${reb.totalObjectsSampled} objects in this wallet on Sui ${reb.network}. Found ${reb.zeroBalanceCoins.length} empty coins and ${reb.fragmentedCoins.length} split coin groups locking +${reb.netEstimatedRebateSui.toFixed(5)} SUI in refundable storage rent${hotCount > 0 ? ` — plus ${hotCount} admin cap(s) sitting in a hot wallet.` : ' — with zero exposed admin keys.'}`;
            pills = [
              { label: 'Empty Coins', value: `${reb.zeroBalanceCoins.length}`, tone: reb.zeroBalanceCoins.length > 0 ? 'ok' : 'neutral' },
              { label: 'Refund Est.', value: `+${reb.netEstimatedRebateSui.toFixed(4)} SUI`, tone: reb.netEstimatedRebateSui > 0 ? 'ok' : 'neutral' },
              { label: 'Admin Keys', value: hotCount === 0 ? 'None Exposed' : `${hotCount} In Hot Wallet`, tone: hotCount === 0 ? 'ok' : 'warn' },
            ];
          } else {
            explanation = swarm.summaryLines.join(' · ');
          }
        }

        const coinType = result?.kind === 'coin' ? result.report.coinType : undefined;
        const primaryDexUrl = coinType ? buildOfficialDexSwapUrl('cetus', suiTok.coinType, coinType).url : undefined;

        return (
          <VerdictSummaryCard
            tone={tone}
            badge={badge}
            title={swarm.title}
            explanation={explanation}
            pills={pills}
            actions={
              busy
                ? undefined
                : [
                    ...(result?.kind === 'coin' && coinType
                      ? [{
                          label: 'Compare All Quotes',
                          variant: 'accent' as const,
                          onClick: () => {
                            setPendingSwapCoinType(coinType);
                            setDistrict('deepbook');
                          },
                        }]
                      : []),
                    ...(primaryDexUrl
                      ? [{
                          label: 'Trade on Cetus ↗',
                          variant: 'secondary' as const,
                          onClick: () => window.open(primaryDexUrl, '_blank', 'noopener,noreferrer'),
                        }]
                      : []),
                    ...(result?.kind === 'wallet'
                      ? [{
                          label: 'Open Rent Refund',
                          variant: 'accent' as const,
                          onClick: () => {
                            useCitadelStore.getState().setPendingRefundAddress(result.rebate.address);
                            useCitadelStore.getState().setShieldTab('cleaner');
                          },
                        }]
                      : []),
                    ...(onLaunch3DSwarm
                      ? [{
                          label: '3D Swarm View',
                          variant: 'secondary' as const,
                          icon: <Box className="h-3.5 w-3.5" />,
                          onClick: onLaunch3DSwarm,
                        }]
                      : []),
                    {
                      label: 'Copy Link',
                      variant: 'ghost' as const,
                      icon: <Link2 className="h-3 w-3" />,
                      onClick: handleCopyLink,
                    },
                  ]
            }
          />
        );
      })()}

      {/* Token Identity Header + Direct Official DEX Links */}
      {result?.kind === 'coin' && (() => {
        const rep = result.report;
        const mkt = result.market;
        const sym = rep.metadata?.symbol ?? mkt?.symbol ?? 'COIN';
        const coinType = rep.coinType ?? rep.packageId;
        const dexLinks = rep.coinType
          ? [
              buildOfficialDexSwapUrl('cetus', suiTok.coinType, rep.coinType),
              buildOfficialDexSwapUrl('aftermath', suiTok.coinType, rep.coinType),
              buildOfficialDexSwapUrl('sevenk', suiTok.coinType, rep.coinType),
            ]
          : [];
        const totalTxns = (mkt?.buys24h ?? 0) + (mkt?.sells24h ?? 0);
        const buyRatioPct = totalTxns > 0 ? Math.round(((mkt?.buys24h ?? 0) / totalTxns) * 100) : 50;

        return (
          <div
            className="space-y-4 rounded-xl p-4 sm:p-5"
            style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex min-w-0 items-center gap-3">
                <TokenAvatar symbol={sym} coinType={rep.coinType ?? undefined} iconUrl={mkt?.iconUrl} size={42} />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {dedupeCoinName(rep)}
                    </h3>
                    <span
                      className="tabular-mono rounded px-1.5 py-0.5 text-[10px] font-medium uppercase"
                      style={{ background: 'var(--surface-inset)', color: 'var(--text-secondary)', border: '1px solid var(--line)' }}
                    >
                      Sui {rep.network} · v{rep.packageInfo.version}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyCa(coinType)}
                    className="tabular-mono mt-1 inline-flex max-w-full items-center gap-1.5 text-[11px] hover:underline"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <span className="truncate">{coinType}</span>
                    {copiedCa ? <Check className="h-3 w-3 shrink-0" style={{ color: 'var(--ok)' }} /> : <Copy className="h-3 w-3 shrink-0" />}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {dexLinks.map((lnk) => (
                  <a
                    key={lnk.label}
                    href={lnk.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-secondary inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium"
                  >
                    {lnk.label} <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                ))}
                {mkt?.topPairUrl && (
                  <a
                    href={mkt.topPairUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-secondary inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium"
                  >
                    DexScreener <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                )}
                <a
                  href={`https://suiscan.xyz/${rep.network}/object/${rep.packageId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-secondary inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium"
                >
                  SuiScan <ExternalLink className="h-2.5 w-2.5" />
                </a>
              </div>
            </div>

            {mkt?.found && (
              <div
                className="grid grid-cols-2 gap-3 pt-3 sm:grid-cols-5"
                style={{ borderTop: '1px solid var(--line)' }}
              >
                <div>
                  <p className="text-[10px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>Live Price</p>
                  <p className="tabular-mono mt-0.5 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {formatTokenPriceUsd(mkt.priceUsd)}
                  </p>
                  <p className="tabular-mono text-[10px]">
                    <span style={{ color: mkt.priceChange1h >= 0 ? 'var(--ok)' : 'var(--danger)' }}>
                      1h {mkt.priceChange1h >= 0 ? '+' : ''}{mkt.priceChange1h.toFixed(1)}%
                    </span>{' '}
                    <span style={{ color: 'var(--text-muted)' }}>·</span>{' '}
                    <span style={{ color: mkt.priceChange24h >= 0 ? 'var(--ok)' : 'var(--danger)' }}>
                      24h {mkt.priceChange24h >= 0 ? '+' : ''}{mkt.priceChange24h.toFixed(1)}%
                    </span>
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>Aggregated Liq</p>
                  <p className="tabular-mono mt-0.5 text-sm font-semibold" style={{ color: 'var(--ok)' }}>
                    {formatUsdCompact(mkt.totalLiquidityUsd)}
                  </p>
                  <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{mkt.pools.length} live pool(s)</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>24h Volume</p>
                  <p className="tabular-mono mt-0.5 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {formatUsdCompact(mkt.totalVolume24hUsd)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>FDV</p>
                  <p className="tabular-mono mt-0.5 text-sm font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    {formatUsdCompact(mkt.fdvUsd)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>24h Buy / Sell</p>
                  <p className="tabular-mono mt-0.5 text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
                    <span style={{ color: 'var(--ok)' }}>{mkt.buys24h}</span> / <span style={{ color: 'var(--danger)' }}>{mkt.sells24h}</span>
                  </p>
                  <div className="mt-1 flex h-1.5 w-full overflow-hidden rounded-full" style={{ background: 'var(--danger-bg)' }}>
                    <div className="h-full" style={{ width: `${buyRatioPct}%`, background: 'var(--ok)' }} />
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* 4 VISIBLE STRUCTURED FORENSIC SECTIONS (Coins) */}
      {result?.kind === 'coin' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {/* SECTION A: Sui Move Authority & UpgradeCap X-Ray */}
          <section
            className="space-y-3 rounded-xl p-4"
            style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="inline-flex items-center gap-2 text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                <ShieldAlert className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                A. Move Authority &amp; UpgradeCap X-Ray
              </h4>
              <span className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                {upgradeCapInfo?.status === 'IMMUTABLE_BURNED'
                  ? 'Immutable'
                  : upgradeCapInfo?.live
                    ? upgradeCapInfo.status.replace(/_/g, ' ')
                    : `v${result.report.packageInfo.version}`}
              </span>
            </div>

            <div className="divide-y text-[11.5px]" style={{ borderColor: 'var(--line)' }}>
              {(() => {
                const tCap = result.report.capOwnership.find((c) => c.capType === 'TreasuryCap');
                const dCap = result.report.capOwnership.find((c) => c.capType === 'DenyCap' || c.capType === 'DenyCapV2');
                const rows: Array<{ label: string; value: string; sub: string; tone: 'ok' | 'warn' | 'risk' }> = [
                  {
                    label: 'TreasuryCap (Mint)',
                    value: !result.report.capQueryOk ? 'Unverified' : !tCap || tCap.ownerKind === 'Immutable' ? 'Locked Forever' : `Held by ${tCap.ownerKind}`,
                    sub: !tCap || tCap.ownerKind === 'Immutable' ? 'Fixed supply — zero minting possible.' : 'Owner may mint additional coins.',
                    tone: !result.report.capQueryOk ? 'warn' : !tCap || tCap.ownerKind === 'Immutable' ? 'ok' : 'warn',
                  },
                  {
                    label: 'DenyCap (Freeze)',
                    value: !dCap || dCap.ownerKind === 'Immutable' ? 'Absent / Locked' : `Active ${dCap.capType}`,
                    sub: !dCap || dCap.ownerKind === 'Immutable' ? 'No wallet can be frozen or paused.' : 'Issuer can freeze balances or pause transfers.',
                    tone: !dCap || dCap.ownerKind === 'Immutable' ? 'ok' : 'risk',
                  },
                  {
                    label: 'UpgradeCap Policy',
                    value: upgradeCapInfo?.live
                      ? upgradeCapInfo.status === 'IMMUTABLE_BURNED'
                        ? 'Burned (Immutable)'
                        : upgradeCapInfo.policyLabel
                      : 'Loading on-chain history…',
                    sub: upgradeCapInfo?.live
                      ? `${upgradeCapInfo.versionCount} on-chain version(s)${upgradeCapInfo.upgradeCapOwnerSuins ? ` · Owner ${upgradeCapInfo.upgradeCapOwnerSuins}` : ''}`
                      : `Package currently at v${result.report.packageInfo.version}`,
                    tone: upgradeCapInfo?.status === 'IMMUTABLE_BURNED' ? 'ok' : upgradeCapInfo?.status === 'HOT_EOA_UPGRADEABLE' ? 'risk' : 'warn',
                  },
                  {
                    label: 'Contract Verification',
                    value:
                      result.authenticity.status === 'verified_official'
                        ? `Official ${result.authenticity.protocolName}`
                        : result.authenticity.status === 'impersonator_suspect'
                          ? 'Impersonator Warning'
                          : 'Unlisted Package',
                    sub: result.authenticity.reason,
                    tone:
                      result.authenticity.status === 'verified_official'
                        ? 'ok'
                        : result.authenticity.status === 'impersonator_suspect'
                          ? 'risk'
                          : 'warn',
                  },
                ];
                return rows.map((r) => {
                  const col = r.tone === 'ok' ? 'var(--ok)' : r.tone === 'risk' ? 'var(--danger)' : 'var(--warn)';
                  return (
                    <div key={r.label} className="flex items-start justify-between gap-3 py-2">
                      <div>
                        <p className="font-medium" style={{ color: 'var(--text-primary)' }}>{r.label}</p>
                        <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{r.sub}</p>
                      </div>
                      <span className="shrink-0 text-right text-[11px] font-semibold" style={{ color: col }}>
                        {r.value}
                      </span>
                    </div>
                  );
                });
              })()}
            </div>

            {abiReport?.live && (
              <div
                className="space-y-1.5 rounded-lg p-3 text-[11px]"
                style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}
              >
                <div className="tabular-mono flex flex-wrap justify-between gap-2 font-medium" style={{ color: 'var(--text-primary)' }}>
                  <span>Normalized Move ABI: {abiReport.modules.length} module(s) · {(abiReport.totalBytes / 1024).toFixed(1)} KB</span>
                  {upgradeCapInfo?.deployerSuins && (
                    <span style={{ color: 'var(--accent)' }}>Deployer: {upgradeCapInfo.deployerSuins}</span>
                  )}
                </div>
                <div className="tabular-mono flex flex-wrap gap-x-4 gap-y-1 text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>
                  <span>Mint fns: <strong style={{ color: abiReport.mintCapabilityEntryFns.length ? 'var(--warn)' : 'var(--ok)' }}>{abiReport.mintCapabilityEntryFns.length}</strong></span>
                  <span>Freeze fns: <strong style={{ color: abiReport.freezeCapabilityEntryFns.length ? 'var(--danger)' : 'var(--ok)' }}>{abiReport.freezeCapabilityEntryFns.length}</strong></span>
                  <span>Friend traps: <strong style={{ color: abiReport.friendEntryTraps.length ? 'var(--warn)' : 'var(--ok)' }}>{abiReport.friendEntryTraps.length}</strong></span>
                  <span>Drain risk fns: <strong style={{ color: abiReport.coinDrainRiskFns.length ? 'var(--danger)' : 'var(--ok)' }}>{abiReport.coinDrainRiskFns.length}</strong></span>
                </div>
                {upgradeCapInfo?.versionDiffs && upgradeCapInfo.versionDiffs.length > 0 && (
                  <div className="space-y-0.5 pt-1 text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                    {upgradeCapInfo.versionDiffs.slice(-3).map((d) => (
                      <p key={d.toVersion} className="tabular-mono">
                        v{d.fromVersion} → v{d.toVersion}: +{d.addedModules.length} mod · +{d.addedEntryFunctions.length} entry · {d.signatureChanges.length} sig change(s)
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* SECTION B: Live 24h Candles, Wash-Trading Detector & Whale Flow */}
          <section
            className="space-y-3 rounded-xl p-4"
            style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="inline-flex items-center gap-2 text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                <Activity className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                B. 24h Candles, Wash-Trade &amp; Whale Flow
              </h4>
              {poolTape?.live && (
                <span
                  className="tabular-mono rounded-full px-2.5 py-0.5 text-[10px] font-semibold"
                  style={{
                    background:
                      poolTape.flowVerdict === 'WASH_RISK'
                        ? 'var(--danger-bg)'
                        : poolTape.flowVerdict === 'BOT_HEAVY'
                          ? 'var(--warn-bg)'
                          : 'var(--ok-bg)',
                    color:
                      poolTape.flowVerdict === 'WASH_RISK'
                        ? 'var(--danger)'
                        : poolTape.flowVerdict === 'BOT_HEAVY'
                          ? 'var(--warn)'
                          : 'var(--ok)',
                  }}
                >
                  {poolTape.flowVerdict.replace('_', ' ')}
                </span>
              )}
            </div>

            {tapeBusy && (
              <p className="py-6 text-center text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                Fetching up to 300 real executed trades &amp; 24h candles from GeckoTerminal…
              </p>
            )}

            {!tapeBusy && !poolTape?.live && (
              <p className="py-6 text-center text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                {poolTape?.error ?? 'No indexed Sui DEX pool address returned for trade-tape inspection.'}
              </p>
            )}

            {!tapeBusy && poolTape?.live && (
              <>
                <TradesAndCandlesCanvas
                  candles={candleData}
                  pairLabel={`${result.market?.symbol ?? 'TOKEN'} (1h)`}
                  height={175}
                />

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-lg p-2.5" style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}>
                    <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Unique Traders</p>
                    <p className="tabular-mono text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {poolTape.uniqueWallets} <span className="text-[10px] font-normal" style={{ color: 'var(--text-muted)' }}>/ {poolTape.totalTrades} tx</span>
                    </p>
                  </div>
                  <div className="rounded-lg p-2.5" style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}>
                    <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Ping-Pong Wash</p>
                    <p className="tabular-mono text-sm font-semibold" style={{ color: poolTape.pingPongVolumeSharePct >= 55 ? 'var(--danger)' : poolTape.pingPongVolumeSharePct >= 30 ? 'var(--warn)' : 'var(--ok)' }}>
                      {poolTape.pingPongVolumeSharePct}%
                    </p>
                  </div>
                  <div className="rounded-lg p-2.5" style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}>
                    <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Sniper Bursts</p>
                    <p className="tabular-mono text-sm font-semibold" style={{ color: poolTape.sameBlockBurstCount >= 2 ? 'var(--warn)' : 'var(--text-primary)' }}>
                      {poolTape.sameBlockBurstCount} blk
                    </p>
                  </div>
                  <div className="rounded-lg p-2.5" style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}>
                    <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Net Whale (≥$500)</p>
                    <p className="tabular-mono text-sm font-semibold" style={{ color: poolTape.netWhaleFlowUsd >= 0 ? 'var(--ok)' : 'var(--danger)' }}>
                      {poolTape.netWhaleFlowUsd >= 0 ? '+' : '-'}{formatUsdCompact(Math.abs(poolTape.netWhaleFlowUsd))}
                    </p>
                  </div>
                </div>

                <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>{poolTape.flowSummary}</p>

                {/* Scrollable Last 12 Executed Trades Tape */}
                {poolTape.recentTrades.length > 0 && (
                  <div className="overflow-hidden rounded-lg" style={{ border: '1px solid var(--line)' }}>
                    <div
                      className="tabular-mono grid grid-cols-[54px_1fr_76px_1fr_24px] gap-2 px-2.5 py-1.5 text-[10px] uppercase"
                      style={{ background: 'var(--surface-inset)', color: 'var(--text-muted)' }}
                    >
                      <span>Side</span>
                      <span className="text-right">USD</span>
                      <span className="text-right">Price</span>
                      <span>Maker</span>
                      <span />
                    </div>
                    <div className="max-h-40 divide-y overflow-y-auto" style={{ borderColor: 'var(--line)' }}>
                      {poolTape.recentTrades.slice(0, 12).map((tr, i) => (
                        <div
                          key={`${tr.txHash}-${i}`}
                          className="tabular-mono grid grid-cols-[54px_1fr_76px_1fr_24px] items-center gap-2 px-2.5 py-1.5 text-[10.5px]"
                        >
                          <span className="font-semibold uppercase" style={{ color: tr.kind === 'buy' ? 'var(--ok)' : 'var(--danger)' }}>
                            {tr.kind}
                          </span>
                          <span className="text-right" style={{ color: 'var(--text-primary)' }}>
                            {formatUsdCompact(tr.volumeUsd)}
                          </span>
                          <span className="text-right" style={{ color: 'var(--text-secondary)' }}>
                            {formatTokenPriceUsd(tr.priceUsd)}
                          </span>
                          <button
                            type="button"
                            onClick={() => void runCheck(tr.makerAddress, 'mainnet')}
                            className="truncate text-left hover:underline"
                            style={{ color: 'var(--accent)' }}
                            title={`Inspect wallet ${tr.makerAddress}`}
                          >
                            {tr.makerAddress ? `${tr.makerAddress.slice(0, 6)}…${tr.makerAddress.slice(-4)}` : '—'}
                          </button>
                          <a
                            href={`https://suiscan.xyz/mainnet/tx/${tr.txHash}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="Open trade on SuiScan"
                            className="flex justify-end hover:opacity-80"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </section>

          {/* SECTION C: Insider Bubble Cluster Map & Deployer Bag */}
          <section
            className="space-y-3 rounded-xl p-4"
            style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="inline-flex items-center gap-2 text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                <Network className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                C. Insider Bubble Cluster Map &amp; Deployer Bag
              </h4>
              {holderReport?.live && (
                <span className="tabular-mono text-[10px]" style={{ color: holderReport.deployerSharedFunderCount > 0 ? 'var(--warn)' : 'var(--ok)' }}>
                  {holderReport.deployerSharedFunderCount} co-funded insider(s)
                </span>
              )}
            </div>

            {!holderReport?.live ? (
              <p className="py-6 text-center text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                Sampling live coin holders &amp; checking shared deployer funding lineage…
              </p>
            ) : (
              <>
                <HolderBubbleClusterCanvas
                  report={holderReport}
                  network={result.report.network}
                  onSelectAddress={(addr) => void runCheck(addr, result.report.network)}
                  height={240}
                />
                <HolderDistributionBar report={holderReport} />
                <div className="divide-y pt-1 text-[11px]" style={{ borderColor: 'var(--line)' }}>
                  {holderReport.holders.slice(0, 8).map((h) => {
                    const pct = holderReport.supplyBasis === 'total_supply' ? h.shareOfTotalSupplyPct : h.shareOfSamplePct;
                    return (
                      <div key={h.address} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                        <div className="flex min-w-0 items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void runCheck(h.address, result.report.network)}
                            className="tabular-mono truncate text-left hover:underline"
                            style={{ color: h.isDeployer ? 'var(--danger)' : h.isPool ? 'var(--accent)' : h.deployerCoFunded ? 'var(--warn)' : 'var(--text-primary)' }}
                          >
                            {h.suins ?? `${h.address.slice(0, 8)}…${h.address.slice(-6)}`}
                          </button>
                          {h.isDeployer && <span className="rounded px-1.5 py-0.5 text-[9px] font-semibold" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}>Deployer</span>}
                          {h.isPool && <span className="rounded px-1.5 py-0.5 text-[9px] font-semibold" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>Pool</span>}
                          {h.deployerCoFunded && h.proofTxDigest && (
                            <a
                              href={`https://suiscan.xyz/${result.report.network}/tx/${h.proofTxDigest}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[9px] font-semibold hover:underline"
                              style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}
                              title="Open exact proof transaction on SuiScan"
                            >
                              Proof Tx <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          )}
                        </div>
                        <span className="shrink-0 font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>
                          {h.balanceFormatted.toLocaleString(undefined, { maximumFractionDigits: 2 })} ({pct < 0.01 && pct > 0 ? '<0.01%' : `${pct.toFixed(2)}%`})
                        </span>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </section>

          {/* SECTION D: Multi-Size Exit Liquidity Cliff Test */}
          <section
            className="space-y-3 rounded-xl p-4"
            style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="inline-flex items-center gap-2 text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                <TrendingDown className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                D. Multi-Size Exit Liquidity Cliff Test
              </h4>
              {result.report.coinType && result.market?.found && result.market.priceUsd > 0 && result.report.network === 'mainnet' && (
                <button
                  type="button"
                  disabled={cliffBusy}
                  onClick={() =>
                    void runExitCliffTest(
                      checkSeqRef.current,
                      result.report.coinType!,
                      result.report.metadata?.symbol ?? result.market?.symbol ?? 'COIN',
                      result.report.metadata?.decimals ?? 9,
                      result.market!.priceUsd,
                    )
                  }
                  className="btn-secondary rounded-md px-2.5 py-1 text-[10.5px] font-medium disabled:opacity-50"
                >
                  {cliffBusy ? 'Testing…' : 'Re-run'}
                </button>
              )}
            </div>
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              Simulates selling 4 real USD bag sizes right now across live Sui DEX routers to expose thin pools before you buy.
            </p>

            {exitCliff.length === 0 && !cliffBusy ? (
              <p className="py-6 text-center text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                {result.report.network !== 'mainnet'
                  ? 'Exit cliff simulation applies to Sui Mainnet tokens with live liquidity.'
                  : 'No live USD price available to size sell quotes.'}
              </p>
            ) : (
              <div className="space-y-2.5">
                {exitCliff.map((row) => {
                  const toneColor = !row.ok
                    ? 'var(--danger)'
                    : row.retentionPct >= 95
                      ? 'var(--ok)'
                      : row.retentionPct >= 85
                        ? 'var(--warn)'
                        : 'var(--danger)';
                  return (
                    <div
                      key={row.usdSize}
                      className="rounded-lg p-3"
                      style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                        <span className="tabular-mono font-semibold" style={{ color: 'var(--text-primary)' }}>
                          Sell ${row.usdSize.toLocaleString()} bag
                        </span>
                        <span className="tabular-mono font-semibold" style={{ color: toneColor }}>
                          {row.ok ? `${formatUsdCompact(row.outputUsd)} out (${row.retentionPct}%)` : 'Unquoted / Illiquid'}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full" style={{ background: 'var(--line)' }}>
                        <div
                          className="bar-grow h-full rounded-full transition-all duration-500"
                          style={{ width: `${row.ok ? Math.min(100, Math.max(4, row.retentionPct)) : 0}%`, background: toneColor }}
                        />
                      </div>
                      <div className="tabular-mono mt-1 flex justify-between text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        <span>{row.tokenAmount.toLocaleString(undefined, { maximumFractionDigits: 2 })} tokens</span>
                        <span>Best exit: {row.venue}</span>
                      </div>
                    </div>
                  );
                })}
                {cliffBusy && (
                  <p className="text-center text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    Quoting remaining bag sizes…
                  </p>
                )}
              </div>
            )}
          </section>

          {/* SECTION E: Glacier First-Party Direct-Chain Pool & Fake-Liquidity X-Ray (Zero External APIs!) */}
          <ScrollReveal className="xl:col-span-2">
            <SpotlightCard
              className="space-y-3 rounded-xl p-4"
              style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="inline-flex items-center gap-2 text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    <Search className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                    E. Glacier Direct-Chain Pool Cash vs. Fake Depth X-Ray
                  </h4>
                  <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    Read straight from official Sui validators — zero DexScreener or GeckoTerminal required.
                  </p>
                </div>
                {directPools?.live && (
                  <span
                    className="rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold"
                    style={{
                      background:
                        directPools.overallVerdict === 'FAKE_DEPTH_RISK'
                          ? 'var(--danger-bg)'
                          : directPools.overallVerdict === 'REAL_DEPTH'
                            ? 'var(--ok-bg)'
                            : 'var(--warn-bg)',
                      color:
                        directPools.overallVerdict === 'FAKE_DEPTH_RISK'
                          ? 'var(--danger)'
                          : directPools.overallVerdict === 'REAL_DEPTH'
                            ? 'var(--ok)'
                            : 'var(--warn)',
                    }}
                  >
                    {directPools.overallVerdict.replace(/_/g, ' ')}
                  </span>
                )}
              </div>

              {directPoolsBusy && (
                <p className="py-5 text-center text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                  Reading raw Cetus, Bluefin &amp; Turbos Move pool objects directly from Sui validators…
                </p>
              )}

              {!directPoolsBusy && (!directPools?.live || directPools.pools.length === 0) && (
                <p className="py-4 text-center text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                  No active direct Cetus / Bluefin / Turbos SUI or USDC CLMM pools returned on {result.report.network}.
                </p>
              )}

              {!directPoolsBusy && directPools?.live && directPools.pools.length > 0 && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="rounded-lg p-3" style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}>
                      <p className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>Real Withdrawable Cash (SUI/USDC)</p>
                      <p className="mt-0.5 text-base font-semibold tabular-nums" style={{ color: 'var(--ok)' }}>
                        {formatUsdCompact(directPools.totalRealQuoteUsd)}
                      </p>
                    </div>
                    <div className="rounded-lg p-3" style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}>
                      <p className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>Paper Token Side Value</p>
                      <p className="mt-0.5 text-base font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                        {formatUsdCompact(directPools.totalPaperTokenUsd)}
                      </p>
                    </div>
                    <div className="rounded-lg p-3" style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}>
                      <p className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>Pools Verified On-Chain</p>
                      <p className="mt-0.5 text-base font-semibold tabular-nums" style={{ color: 'var(--accent)' }}>
                        {directPools.poolsFound}
                      </p>
                    </div>
                  </div>

                  <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                    {directPools.pools.slice(0, 5).map((p) => {
                      const vColor =
                        p.riskVerdict === 'SINGLE_LP_RUG_RISK' || p.riskVerdict === 'PAUSED'
                          ? 'var(--danger)'
                          : p.riskVerdict === 'THIN_CASH'
                            ? 'var(--warn)'
                            : 'var(--ok)';
                      return (
                        <div key={p.poolId} className="space-y-1.5 py-2.5 text-[11.5px]">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                                {p.dex} · {p.pairLabel}
                              </span>
                              <span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                                {p.feeRateBps} bps · {p.lpPositionCount !== null ? `${p.lpPositionCount} LP pos` : 'LP n/a'}
                              </span>
                              <a
                                href={`https://suiscan.xyz/${result.report.network}/object/${p.poolId}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-0.5 text-[10.5px] hover:underline"
                                style={{ color: 'var(--accent)' }}
                              >
                                Pool <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            </div>
                            <span className="font-semibold tabular-nums" style={{ color: vColor }}>
                              {p.realCashSharePct}% real {p.quoteSymbol} cash ({formatUsdCompact(p.quoteReserveUsd)})
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ background: 'var(--surface-inset)' }}>
                            <div
                              className="bar-grow h-full rounded-full"
                              style={{ width: `${Math.min(100, Math.max(4, p.realCashSharePct))}%`, background: vColor }}
                            />
                          </div>
                          <p className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>{p.riskNote}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </SpotlightCard>
          </ScrollReveal>
        </div>
      )}

      {/* WALLET VIEW: Real Token Holdings with Logos + Admin Permissions */}
      {result?.kind === 'wallet' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section
            className="space-y-3 rounded-xl p-4"
            style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="inline-flex items-center gap-2 text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                <Wallet className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                Wallet Token Holdings
              </h4>
              <span className="tabular-mono text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                {holdingsBusy ? 'Loading…' : `${walletHoldings.length} token(s)`}
              </span>
            </div>
            {holdingsBusy ? (
              <p className="py-4 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>Loading live balances and USD prices…</p>
            ) : walletHoldings.length === 0 ? (
              <p className="py-4 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>No non-zero token balances found.</p>
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                {walletHoldings.map((h) => (
                  <div key={h.coinType} className="flex items-center justify-between gap-3 py-2">
                    <button
                      type="button"
                      onClick={() => void runCheck(h.coinType, result.rebate.network)}
                      className="flex min-w-0 items-center gap-2.5 text-left hover:underline"
                    >
                      <TokenAvatar symbol={h.symbol} coinType={h.coinType} iconUrl={h.iconUrl} size={26} />
                      <div className="min-w-0">
                        <p className="truncate text-[12px] font-semibold" style={{ color: 'var(--text-primary)' }}>{h.symbol}</p>
                        <p className="tabular-mono truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          {h.priceUsd > 0 ? formatTokenPriceUsd(h.priceUsd) : `${h.coinType.slice(0, 8)}…${h.coinType.slice(-6)}`}
                        </p>
                      </div>
                    </button>
                    <div className="tabular-mono text-right">
                      <p className="text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
                        {h.balanceFormatted.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                      </p>
                      {h.valueUsd > 0 && (
                        <p className="text-[10.5px]" style={{ color: 'var(--ok)' }}>
                          {formatUsdCompact(h.valueUsd)}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section
            className="space-y-3 rounded-xl p-4"
            style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
          >
            <h4 className="inline-flex items-center gap-2 text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              <KeyRound className="h-4 w-4" style={{ color: (result.permissions?.hotCaps.length ?? 0) > 0 ? 'var(--warn)' : 'var(--ok)' }} />
              Admin Keys in Hot Wallet
            </h4>
            {!result.permissions || result.permissions.hotCaps.length === 0 ? (
              <p className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                No exposed UpgradeCap, TreasuryCap, DenyCap, or AdminCap objects found in sampled objects.
              </p>
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                {result.permissions.hotCaps.slice(0, 8).map((c) => (
                  <div key={c.objectId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-[11px]">
                    <div className="min-w-0">
                      <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{c.capKind}</span>
                      <span className="tabular-mono ml-2" style={{ color: 'var(--text-muted)' }}>
                        {c.objectId.slice(0, 10)}…{c.objectId.slice(-6)}
                      </span>
                    </div>
                    <span style={{ color: 'var(--text-secondary)' }}>{c.recommendation}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* URL & TX FINDINGS */}
      {result?.kind === 'url' && (
        <section
          className="space-y-2 rounded-xl p-4 text-[11.5px]"
          style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
        >
          <h4 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>Domain &amp; Phishing Findings</h4>
          <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
            {result.report.findings.map((f, i) => (
              <div key={i} className="flex flex-wrap justify-between gap-3 py-2">
                <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{f.title}</span>
                <span style={{ color: 'var(--text-secondary)' }}>{f.detail}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {result?.kind === 'tx' && (
        <section
          className="space-y-2 rounded-xl p-4 text-[11.5px]"
          style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
        >
          <h4 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>Transaction Breakdown</h4>
          {result.report.plainEnglish.map((line, i) => (
            <p key={i} style={{ color: 'var(--text-secondary)' }}>• {line}</p>
          ))}
          <a
            href={`https://suiscan.xyz/${result.report.network}/tx/${result.report.digest}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 pt-1 font-medium hover:underline"
            style={{ color: 'var(--accent)' }}
          >
            Open on SuiScan <ExternalLink className="h-3 w-3" />
          </a>
        </section>
      )}
    </div>
  );
};
