import React from 'react';
import {
  Activity,
  Box,
  Check,
  ChevronDown,
  ChevronUp,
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
  SUPPLY_CATEGORY_LABELS,
  buildOfficialDexSwapUrl,
  checkImpostorTicker,
  classifyForensicsViaEdge,
  compileAndSimulateSwapPtb,
  enrichHolderReportWithExternalEvidence,
  fetchWalletCoinInventory,
  formatTokenPriceUsd,
  formatUsdCompact,
  getCoinMetadataLive,
  getManyCoinMetadataLive,
  inspectMoveBytecodeLive,
  inspectUpgradeCapAndVersionsLive,
  lookupPublishedTokenomics,
  normalizeCoinTypeLookupKey,
  padSuiHex64,
  probeHolderCustodyOnChainLive,
  type DeepCoinSecurityReport,
  type DirectPoolXrayReport,
  type ForensicsAttributionPayload,
  type ForensicsEdgeVerdict,
  type HolderCustodyProbeResult,
  type HolderDirectObjectInfo,
  type LiveHolderAndLpReport,
  type MoveBytecodeAuditReport,
  type OhlcvCandle,
  type PoolTapeForensicsReport,
  type SupplyCategory,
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
import { AiInterrogationCard, type AiHolderAttributionProp } from '../../components/AiInterrogationCard';
import { ArcticVerdictCardModal, type VerdictCardInput } from '../../components/ArcticVerdictCardModal';
import { ScrollReveal, SpotlightCard } from '../../components/ScrollMotion';
import { HairlineLedger, ThermalCoreBar } from '../../design-system';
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
import {
  deriveCoinShareCardVerdict,
  evaluateTokenExitTax,
  evaluateTokenLpConcentration,
} from '../../lib/tokenIntegrityRules';
import { WalletMirrorCard } from './WalletMirrorCard';
import { CetusPositionsCard } from './CetusPositionsCard';
import { useCitadelStore } from '../../stores/useCitadelStore';

const QUICK_EXAMPLES: ReadonlyArray<{ label: string; value: string; net?: 'mainnet' | 'testnet' }> = [
  { label: 'LOFI', value: '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI', net: 'mainnet' },
  { label: 'BLUB', value: 'BLUB', net: 'mainnet' },
  { label: 'WAL', value: 'WAL', net: 'mainnet' },
  { label: 'Official Lofi URL', value: 'https://www.lofitheyeti.com' },
  { label: 'Phish URL', value: 'https://cetus.zone.claim-airdrop.xyz/connect-wallet' },
];

const EXIT_CLIFF_USD_SIZES = [25, 250, 1000, 5000] as const;

interface ExitCliffRow {
  usdSize: number;
  tokenAmount: number;
  ok: boolean;
  outputUsd: number;
  retentionPct: number;
  venue: string;
  anomaly?: boolean;
}

interface WalletHoldingRow {
  coinType: string;
  symbol: string;
  balanceFormatted: number;
  decimalsVerified: boolean;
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
 *   C. Holder Attribution, Bubble Map & Supply Breakdown (reconciled 12-category explorer)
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
  const walletAddress = useCitadelStore((s) => s.walletAddress);

  const [input, setInput] = React.useState(activeScanTarget);
  const [net, setNet] = React.useState<'mainnet' | 'testnet'>(activeScanNetwork);
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<UnifiedInvestigationReport | null>(null);
  const [copiedCa, setCopiedCa] = React.useState(false);

  // Coin forensic panels
  const [upgradeCapInfo, setUpgradeCapInfo] = React.useState<UpgradeCapInspection | null>(null);
  const [abiReport, setAbiReport] = React.useState<MoveBytecodeAuditReport | null>(null);
  const [holderReport, setHolderReport] = React.useState<LiveHolderAndLpReport | null>(null);
  const [holdersBusy, setHoldersBusy] = React.useState(false);
  const [holdersError, setHoldersError] = React.useState<string | null>(null);
  const [poolTape, setPoolTape] = React.useState<PoolTapeForensicsReport | null>(null);
  const [tapeBusy, setTapeBusy] = React.useState(false);
  const [exitCliff, setExitCliff] = React.useState<ExitCliffRow[]>([]);
  const [cliffBusy, setCliffBusy] = React.useState(false);
  const [directPools, setDirectPools] = React.useState<DirectPoolXrayReport | null>(null);
  const [directPoolsBusy, setDirectPoolsBusy] = React.useState(false);
  const [edgeVerdict, setEdgeVerdict] = React.useState<ForensicsEdgeVerdict | null>(null);
  const [topCustodyProbe, setTopCustodyProbe] = React.useState<HolderCustodyProbeResult | null>(null);
  const [showTechDetails, setShowTechDetails] = React.useState(false);
  const [vmDryRun, setVmDryRun] = React.useState<{
    status: 'IDLE' | 'RUNNING' | 'VALIDATOR_DRYRUN_PASS' | 'VALIDATOR_DRYRUN_BLOCKED';
    note: string;
  }>({ status: 'IDLE', note: '' });

  // Wallet holdings with real coin icons & USD values
  const [walletHoldings, setWalletHoldings] = React.useState<WalletHoldingRow[]>([]);
  const [holdingsBusy, setHoldingsBusy] = React.useState(false);
  const [showUnpricedHoldings, setShowUnpricedHoldings] = React.useState(false);
  const [shareCardKind, setShareCardKind] = React.useState<'wallet' | 'coin' | null>(null);

  const checkSeqRef = React.useRef(0);

  const runExitCliffTest = React.useCallback(
    async (seq: number, coinType: string, symbol: string, _initialDecimals: number, priceUsd: number) => {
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
        // Parallelize metadata + SUI spot price (cuts initial waterfall in half!)
        const curated = SUPPORTED_SWAP_TOKENS.find(
          (t) => normalizeCoinTypeLookupKey(t.coinType) === normalizeCoinTypeLookupKey(coinType),
        );
        const [liveMeta, suiPriceRes] = await Promise.all([
          curated ? Promise.resolve(null) : getCoinMetadataLive(coinType, 'mainnet').catch(() => null),
          fetchLiveSuiUsdPrice(),
        ]);
        if (checkSeqRef.current !== seq) return;
        const decimals = curated?.decimals ?? liveMeta?.decimals ?? _initialDecimals;
        const quotePriceUsd = isSui ? 1 : suiPriceRes.price > 0 ? suiPriceRes.price : 0;
        if (quotePriceUsd <= 0) return;

        // Run all 4 exit-cliff sizes in parallel using aggregator routes only (45 -> 12 calls max!)
        const allSizes = await Promise.all(
          EXIT_CLIFF_USD_SIZES.map(async (usdSize): Promise<ExitCliffRow> => {
            const tokenAmount = usdSize / priceUsd;
            const route = await fetchMultiDexDirect({
              from: { symbol, coinType, decimals },
              to: quoteTok,
              amountIn: tokenAmount,
              aggregatorsOnly: true,
            }).catch(() => null);
            if (!route || !route.live || route.bestAmountOut <= 0) {
              return { usdSize, tokenAmount, ok: false, outputUsd: 0, retentionPct: 0, venue: 'Unquoted' };
            }
            const outputUsd = route.bestAmountOut * quotePriceUsd;
            const rawRetention = (outputUsd / usdSize) * 100;
            if (!Number.isFinite(rawRetention) || rawRetention > 105) {
              return {
                usdSize,
                tokenAmount,
                ok: false,
                outputUsd,
                retentionPct: Number(rawRetention.toFixed(1)),
                venue: 'Quote anomaly (decimal/price mismatch)',
                anomaly: true,
              };
            }
            return {
              usdSize,
              tokenAmount,
              ok: true,
              outputUsd,
              retentionPct: Number(rawRetention.toFixed(1)),
              venue: route.bestVenue.replace(/\s*\([^)]*\)/g, ''),
            };
          }),
        );
        if (checkSeqRef.current !== seq) return;
        setExitCliff(allSizes);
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
      // Preserve exact on-chain struct casing (`::suipump::SUIPUMP`) so Sui GraphQL coinMetadata & DexScreener match!
      const entries = Array.from(inv.totalBalanceByType.entries())
        .filter(([, bal]) => bal > 0n)
        .map(([lookupKey, rawBal]) => [inv.coinTypeByKey.get(lookupKey) ?? lookupKey, rawBal] as const)
        .slice(0, 50);
      if (entries.length === 0) return;

      const coinTypes = entries.map(([ct]) => ct);
      const uncuratedTypes = coinTypes.filter(
        (ct) => !SUPPORTED_SWAP_TOKENS.some((t) => normalizeCoinTypeLookupKey(t.coinType) === normalizeCoinTypeLookupKey(ct)),
      );
      const [dexMap, batchMeta] = await Promise.all([
        network === 'mainnet' ? fetchDexScreenerBatchDirect(coinTypes) : Promise.resolve(new Map()),
        uncuratedTypes.length > 0 ? getManyCoinMetadataLive(uncuratedTypes, network).catch(() => new Map()) : Promise.resolve(new Map()),
      ]);
      const rawRows = entries.map(([coinType, rawBal]) => {
        const lookup = normalizeCoinTypeLookupKey(coinType);
        const curated = SUPPORTED_SWAP_TOKENS.find(
          (t) => normalizeCoinTypeLookupKey(t.coinType) === lookup,
        );
        const market = dexMap.get(lookup);
        const meta = curated ? null : batchMeta.get(lookup) ?? null;
        const verifiedDec =
          curated?.decimals ??
          (meta &&
          (meta.resolvedFrom === 'graphql_live' || meta.resolvedFrom === 'seed') &&
          Number.isInteger(meta.decimals) &&
          meta.decimals >= 0 &&
          meta.decimals <= 18
            ? meta.decimals
            : null);
        const decimalsVerified = verifiedDec !== null;
        const decimals = verifiedDec ?? 9;
        const baseSymbol = curated?.symbol ?? market?.symbol ?? meta?.symbol ?? (coinType.split('::')[2] ?? 'COIN').slice(0, 12);
        const bal = Number(rawBal) / 10 ** decimals;
        const priceUsd = decimalsVerified ? (market?.priceUsd ?? 0) : 0;
        return {
          coinType,
          symbol: baseSymbol,
          balanceFormatted: Number.isFinite(bal) ? bal : 0,
          decimalsVerified,
          priceUsd,
          valueUsd: decimalsVerified && Number.isFinite(bal * priceUsd) ? bal * priceUsd : 0,
          iconUrl: market?.iconUrl ?? meta?.iconUrl ?? undefined,
        };
      });
      if (checkSeqRef.current !== seq) return;
      // Disambiguate duplicate symbols (e.g. multiple `SUIPUMP` launches) using short package ID suffix.
      const symCounts = new Map<string, number>();
      for (const r of rawRows) {
        const k = r.symbol.toUpperCase();
        symCounts.set(k, (symCounts.get(k) ?? 0) + 1);
      }
      const rows = rawRows
        .filter((r) => r.balanceFormatted > 0)
        .map((r) =>
          (symCounts.get(r.symbol.toUpperCase()) ?? 0) > 1
            ? { ...r, symbol: `${r.symbol} · ${r.coinType.slice(0, 6)}…` }
            : r,
        );
      rows.sort((a, b) => b.valueUsd - a.valueUsd || b.balanceFormatted - a.balanceFormatted);
      setWalletHoldings(rows);
    } catch {
      if (checkSeqRef.current === seq) setWalletHoldings([]);
    } finally {
      if (checkSeqRef.current === seq) setHoldingsBusy(false);
    }
  }, []);

  const lastTargetRef = React.useRef<string>('');
  const runCheck = React.useCallback(
    async (raw: string, overrideNet?: 'mainnet' | 'testnet') => {
      const clean = raw.trim();
      if (!clean) return;
      lastTargetRef.current = clean;
      const seq = ++checkSeqRef.current;
      const useNet = overrideNet ?? net;
      setInput(clean);
      setNet(useNet);
      setBusy(true);
      setResult(null);
      setUpgradeCapInfo(null);
      setAbiReport(null);
      setHolderReport(null);
      setHoldersBusy(false);
      setHoldersError(null);
      setPoolTape(null);
      setTapeBusy(false);
      setExitCliff([]);
      setCliffBusy(false);
      setDirectPools(null);
      setDirectPoolsBusy(false);
      setEdgeVerdict(null);
      setTopCustodyProbe(null);
      setShowTechDetails(false);
      setVmDryRun({ status: 'IDLE', note: '' });
      setShareCardKind(null);
      setWalletHoldings([]);
      setHoldingsBusy(false);
      acousticDirector.playScanPulse();
      try {
        // Kick off shared Sui USD price once alongside full-CA investigation to cut waterfall delay
        const sharedSuiPricePromise = fetchLiveSuiUsdPrice();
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

            if (res.report.upgradeCap?.live) {
              setUpgradeCapInfo(res.report.upgradeCap);
            } else {
              void inspectUpgradeCapAndVersionsLive(pkg, coinNet)
                .catch(() => null)
                .then((up) => {
                  if (checkSeqRef.current === seq && up) setUpgradeCapInfo(up);
                });
            }
            if (res.report.bytecodeAudit?.live) {
              setAbiReport(res.report.bytecodeAudit);
            } else {
              void inspectMoveBytecodeLive(pkg, coinNet, runMoveBytecodeAnalysisOffThread)
                .catch(() => null)
                .then((abi) => {
                  if (checkSeqRef.current === seq && abi) setAbiReport(abi);
                });
            }

            if (coinType) {
              setHoldersBusy(true);
              setHoldersError(null);
              void inspectHoldersAndLpDirect({
                coinType,
                decimals,
                deployerAddress: res.report.packageInfo.deployerAddress,
                network: coinNet,
                dexMarket: res.market,
              })
                .then((hr) => {
                  if (checkSeqRef.current === seq) setHolderReport(hr);
                })
                .catch((err) => {
                  if (checkSeqRef.current === seq) {
                    setHoldersError(err instanceof Error ? err.message : 'Unable to fetch holder distribution.');
                  }
                })
                .finally(() => {
                  if (checkSeqRef.current === seq) setHoldersBusy(false);
                });
            }

            if (res.market?.topPoolAddress || coinType) {
              setTapeBusy(true);
              void fetchPoolTapeDirect(res.market?.topPoolAddress ?? '', { coinType: coinType ?? undefined })
                .then((tape) => {
                  if (checkSeqRef.current === seq) setPoolTape(tape);
                })
                .catch(() => {
                  if (checkSeqRef.current === seq) setPoolTape(null);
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
              void sharedSuiPricePromise
                .then((suiPx) =>
                  inspectDirectPoolsDirect({
                    coinType,
                    decimals,
                    suiUsd: suiPx.price > 0 ? suiPx.price : 0,
                    network: coinNet,
                  }),
                )
                .then((dp) => {
                  if (checkSeqRef.current === seq) setDirectPools(dp);
                })
                .catch(() => {})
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

  // Post-enrich holder report with late-arriving on-chain directPools & custody probe (0 extra calls)
  const enrichedHolderReport = React.useMemo(() => {
    if (!holderReport?.live) return holderReport;
    const verifiedPools = (directPools?.live ? directPools.pools : []).map((p) => ({
      poolId: p.poolId,
      dex: p.dex,
      coinType: holderReport.coinType,
      verifiedOnChain: true,
      lpPositionCount: p.lpPositionCount,
      quoteReserveUsd: p.quoteReserveUsd,
      isPaused: p.isPaused,
    }));
    const custodyProbes = new Map<string, HolderDirectObjectInfo>();
    if (topCustodyProbe?.address) {
      custodyProbes.set(padSuiHex64(topCustodyProbe.address), {
        isMoveObject: topCustodyProbe.isMoveObject,
        ownerKind: topCustodyProbe.objectOwnerKind,
        objectType: topCustodyProbe.objectType,
        sigScheme: topCustodyProbe.sigScheme,
        walletAgeDays: topCustodyProbe.walletAgeDays,
        suiBalanceSui: topCustodyProbe.suiBalanceSui,
      });
    }
    return enrichHolderReportWithExternalEvidence(holderReport, {
      verifiedPools,
      custodyProbes,
    });
  }, [holderReport, directPools, topCustodyProbe]);

  const forensicsAttribution = React.useMemo<ForensicsAttributionPayload | undefined>(() => {
    if (!enrichedHolderReport?.live || !enrichedHolderReport.supplyBreakdown) return undefined;
    const sb = enrichedHolderReport.supplyBreakdown;
    const isTotal = sb.denominatorBasis === 'total_supply';
    const pctOf = (h: LiveHolderAndLpReport['holders'][number]) =>
      isTotal
        ? (h.shareOfTotalSupplyPctOrNull !== undefined ? h.shareOfTotalSupplyPctOrNull : h.shareOfTotalSupplyPct)
        : null;
    const sumCat = (pred: (h: LiveHolderAndLpReport['holders'][number]) => boolean) => {
      if (!isTotal) return null;
      return Number(
        enrichedHolderReport.holders
          .filter(pred)
          .reduce((a, h) => a + (pctOf(h) ?? 0), 0)
          .toFixed(4),
      );
    };
    const unknownHolders = enrichedHolderReport.holders.filter(
      (h) => (h.primaryCategory ?? 'UNKNOWN_UNVERIFIED') === 'UNKNOWN_UNVERIFIED',
    );
    const unknownLargestSinglePct = isTotal
      ? Math.max(0, ...unknownHolders.map((h) => pctOf(h) ?? 0))
      : null;
    const unknownCombinedTopPct = isTotal
      ? Number(
          unknownHolders
            .slice(0, 10)
            .reduce((a, h) => a + (pctOf(h) ?? 0), 0)
            .toFixed(4),
        )
      : null;
    const lpHasSinglePositionRisk = Boolean(
      directPools?.live &&
      directPools.pools.some(
        (p) => p.lpPositionCount === 1 && p.quoteReserveUsd < 50_000 && !(p.quoteSymbol === 'SUI' && directPools.suiUsdUsed === 0),
      ),
    );
    const treasurySpendableUnrestricted = enrichedHolderReport.holders.some(
      (h) =>
        h.primaryCategory === 'PROTOCOL_TREASURY' &&
        (pctOf(h) ?? 0) >= 10 &&
        h.treasuryDetails?.spendable === true &&
        h.treasuryDetails?.multisigVerified !== true,
    );
    const treasuryAuthorityUnverified = enrichedHolderReport.holders.some(
      (h) =>
        h.primaryCategory === 'PROTOCOL_TREASURY' &&
        (pctOf(h) ?? 0) >= 10 &&
        (h.treasuryDetails?.spendable === null ||
          h.treasuryDetails?.spendable === undefined ||
          h.treasuryDetails?.multisigVerified === null ||
          h.treasuryDetails?.multisigVerified === undefined),
    );
    const deployerFundedAddresses = enrichedHolderReport.holders
      .filter((h) => h.relationshipLabel === 'DEPLOYER_FUNDED')
      .map((h) => h.address)
      .slice(0, 12);
    const lockedUnverifiedAddresses = enrichedHolderReport.holders
      .filter(
        (h) =>
          (h.primaryCategory ?? 'UNKNOWN_UNVERIFIED') === 'UNKNOWN_UNVERIFIED' &&
          Boolean(h.secondaryLabels?.includes('PROVIDER_TAG_LOCKED_UNVERIFIED')),
      )
      .map((h) => h.address)
      .slice(0, 12);
    const hasStaleEvidenceOnLargeHolder = enrichedHolderReport.holders.some(
      (h) => Boolean(h.evidenceStale) && (pctOf(h) ?? 0) >= 10,
    );
    return {
      supplyBasis: isTotal ? 'total_supply' : 'sample_only',
      coverageOfTotalSupplyPct: sb.coverageOfTotalSupplyPct,
      attributionConfidence: sb.attributionConfidence,
      categories: sb.categories
        .filter((c) => c.addressCount > 0)
        .map((c) => ({
          category: c.category,
          sharePctOfTotalSupply: c.shareOfTotalSupplyPct,
          sharePctOfObservedSample: c.shareOfObservedSamplePct,
          addressCount: c.addressCount,
          addresses: c.addresses.slice(0, 10),
          hasUnlockedControl: enrichedHolderReport.holders.some(
            (h) => h.primaryCategory === c.category && h.isUnlockedControl,
          ),
          hasVerifiedLock: enrichedHolderReport.holders.some(
            (h) => h.primaryCategory === c.category && h.isLockedVerified,
          ),
          staleEvidence: enrichedHolderReport.holders.some(
            (h) => h.primaryCategory === c.category && Boolean(h.evidenceStale),
          ),
        })),
      deployerUnlockedPct: sumCat((h) => h.primaryCategory === 'DEPLOYER_CREATOR' && h.isUnlockedControl !== false),
      teamInsiderUnlockedPct: sumCat((h) => h.primaryCategory === 'TEAM_INSIDER' && h.isUnlockedControl !== false),
      unknownLargestSinglePct,
      unknownCombinedTopPct,
      deployerFundedHeuristicPct: sumCat((h) => h.relationshipLabel === 'DEPLOYER_FUNDED'),
      deployerFundedAddresses,
      lpPoolPct: sumCat((h) => h.primaryCategory === 'DEX_LIQUIDITY_POOL'),
      treasuryPct: sumCat((h) => h.primaryCategory === 'PROTOCOL_TREASURY'),
      lockedVerifiedPct: sumCat((h) => h.primaryCategory === 'LOCKED_VESTING_CONTRACT' && h.isLockedVerified === true),
      lockedUnverifiedPct: sumCat(
        (h) =>
          (h.primaryCategory ?? 'UNKNOWN_UNVERIFIED') === 'UNKNOWN_UNVERIFIED' &&
          Boolean(h.secondaryLabels?.includes('PROVIDER_TAG_LOCKED_UNVERIFIED')),
      ),
      lockedUnverifiedAddresses,
      cexCustodyPct: sumCat((h) => h.primaryCategory === 'CEX_CUSTODY'),
      bridgeOrStakingPct: sumCat(
        (h) => h.primaryCategory === 'BRIDGE_ESCROW' || h.primaryCategory === 'STAKING_REWARD_CONTRACT',
      ),
      burnPct: sumCat((h) => h.primaryCategory === 'BURN_DEAD_ADDRESS'),
      protocolSystemPct: sumCat((h) => h.primaryCategory === 'PROTOCOL_SYSTEM_CONTRACT'),
      lpHasSinglePositionRisk,
      treasurySpendableUnrestricted,
      treasuryAuthorityUnverified,
      hasStaleEvidenceOnLargeHolder,
      topLargeHolders: enrichedHolderReport.holders.slice(0, 8).map((h) => ({
        address: h.address,
        sharePct: pctOf(h),
        primaryCategory: h.primaryCategory ?? 'UNKNOWN_UNVERIFIED',
        verificationStatus: h.verificationStatus ?? 'UNVERIFIED',
        evidenceSource: h.evidenceSource ?? 'None',
        evidenceRef: h.evidenceRef ?? h.proofTxDigest ?? null,
        reason: h.classificationReason ?? h.relationshipExplanation.reasonSummary,
      })),
    };
  }, [enrichedHolderReport, directPools]);

  const aiHolderAttribution = React.useMemo<AiHolderAttributionProp | null>(() => {
    if (!forensicsAttribution) return null;
    return {
      supplyBasis: forensicsAttribution.supplyBasis,
      coverageOfTotalSupplyPct: forensicsAttribution.coverageOfTotalSupplyPct,
      attributionStatus: edgeVerdict?.attributionStatus,
      attributionConfidence: forensicsAttribution.attributionConfidence,
      categories: forensicsAttribution.categories.map((c) => ({
        category: c.category,
        sharePctOfTotalSupply: c.sharePctOfTotalSupply,
        sharePctOfObservedSample: c.sharePctOfObservedSample,
        addressCount: c.addressCount,
      })),
      topWarnings: (edgeVerdict?.warnings ?? []).slice(0, 5).map((w) => ({
        code: w.code,
        severity: w.severity,
        whatWasDetected: w.whatWasDetected,
        classification: w.classification,
        supportingEvidence: w.supportingEvidence,
        whatRemainsUnknown: w.whatRemainsUnknown,
      })),
    };
  }, [forensicsAttribution, edgeVerdict?.attributionStatus, edgeVerdict?.warnings]);

  React.useEffect(() => {
    if (!result || result.kind !== 'coin') return;
    if (!enrichedHolderReport?.live && !poolTape?.live) return;
    let active = true;
    const tCap = result.report.capOwnership.find((c) => c.capType === 'TreasuryCap');
    const dCap = result.report.capOwnership.find((c) => c.capType === 'DenyCap' || c.capType === 'DenyCapV2');
    const hasExactSupply = enrichedHolderReport?.supplyBasis === 'total_supply';
    const nonPool = (enrichedHolderReport?.holders ?? []).filter((h) => !h.isPool);
    const largestNonPool = hasExactSupply
      ? (nonPool[0]?.shareOfTotalSupplyPctOrNull !== undefined
          ? (nonPool[0].shareOfTotalSupplyPctOrNull ?? 0)
          : (nonPool[0]?.shareOfTotalSupplyPct ?? 0))
      : 0;
    void classifyForensicsViaEdge({
      coverageOfTotalSupplyPct: hasExactSupply ? (enrichedHolderReport?.coverageOfTotalSupplyPct ?? 0) : 0,
      largestNonPoolHolderPct: largestNonPool,
      deployerCoFundedCount: enrichedHolderReport?.deployerSharedFunderCount ?? 0,
      pingPongVolumeSharePct: poolTape?.tradesLive ? poolTape.pingPongVolumeSharePct : 0,
      top3WalletVolumeSharePct: poolTape?.tradesLive ? poolTape.top3WalletVolumeSharePct : 0,
      sameBlockBurstCount: poolTape?.tradesLive ? poolTape.sameBlockBurstCount : 0,
      ...(poolTape?.tradesLive ? { uniqueTradeWallets: poolTape.uniqueWallets, sampledTradeCount: poolTape.totalTrades } : {}),
      hasActiveDenyCap: Boolean(dCap && dCap.ownerKind !== 'Immutable'),
      hasMutableTreasuryCap: Boolean(tCap && tCap.ownerKind !== 'Immutable' && !tCap.wrappedImmutableBurnOnly),
      sellBackRetentionPct: result.report.honeypot.tested ? result.report.honeypot.retentionPct : null,
      attribution: forensicsAttribution,
    }).then((v) => {
      if (active && v) setEdgeVerdict(v);
    }).catch(() => {});
    return () => {
      active = false;
    };
  }, [result, enrichedHolderReport, forensicsAttribution, poolTape]);

  // Separate effect for custody probe on the largest unverified/non-pool holder (avoids feedback loop with enrichedHolderReport)
  React.useEffect(() => {
    if (!result || result.kind !== 'coin' || !holderReport?.live) {
      setTopCustodyProbe(null);
      setShowTechDetails(false);
      return;
    }
    const hasExactSupply = holderReport.supplyBasis === 'total_supply';
    const topNonPool = holderReport.holders.find((h) => !h.isPool && h.primaryCategory !== 'CEX_CUSTODY');
    const share = hasExactSupply
      ? (topNonPool?.shareOfTotalSupplyPctOrNull !== undefined
          ? (topNonPool.shareOfTotalSupplyPctOrNull ?? 0)
          : (topNonPool?.shareOfTotalSupplyPct ?? 0))
      : 0;
    if (!topNonPool?.address || !hasExactSupply || share < 10) {
      setTopCustodyProbe(null);
      setShowTechDetails(false);
      return;
    }
    let active = true;
    void probeHolderCustodyOnChainLive(topNonPool.address, result.report.network)
      .then((p) => {
        if (active) setTopCustodyProbe(p);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [result, holderReport]);

  const handleValidatorDryRun = React.useCallback(async () => {
    if (!result || result.kind !== 'coin' || !result.report.coinType) return;
    if (!walletAddress) {
      pushToast({ tone: 'info', title: 'Connect wallet for VM dry-run', message: 'Sui validator simulation needs a sender address (0 gas, never signs).' });
      return;
    }
    const suiTok = SUPPORTED_SWAP_TOKENS.find((t) => t.symbol === 'SUI')!;
    const targetCoinType = result.report.coinType;
    const sym = result.report.metadata?.symbol ?? result.market?.symbol ?? 'TOKEN';
    const decimals = result.report.metadata?.decimals;
    if (typeof decimals !== 'number' || !Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
      setVmDryRun({
        status: 'VALIDATOR_DRYRUN_BLOCKED',
        note: 'On-chain token decimals unavailable — refusing to simulate swap output with guessed 9 decimals.',
      });
      return;
    }
    setVmDryRun({ status: 'RUNNING', note: 'Simulating 1 SUI swap PTB on Sui Mainnet validators (0 gas)…' });
    try {
      const compiled = await compileAndSimulateSwapPtb({
        walletAddress,
        from: suiTok,
        to: { symbol: sym, coinType: targetCoinType, decimals },
        amountIn: 1,
        slippageBps: 100,
      });
      if (compiled.ok && compiled.simulatedSuccess) {
        setVmDryRun({
          status: 'VALIDATOR_DRYRUN_PASS',
          note: `VM dry-run passed on ${compiled.venueUsed} · Est. out ${compiled.expectedOut.toFixed(4)} ${sym} · Net gas ${(Number(compiled.netGasMist) / 1e9).toFixed(5)} SUI`,
        });
      } else {
        setVmDryRun({
          status: 'VALIDATOR_DRYRUN_BLOCKED',
          note: compiled.simulationError ?? compiled.error ?? 'Validator rejected swap simulation.',
        });
      }
    } catch (err) {
      setVmDryRun({
        status: 'VALIDATOR_DRYRUN_BLOCKED',
        note: err instanceof Error ? err.message : 'Unable to execute validator dry-run.',
      });
    }
  }, [result, walletAddress, pushToast]);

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
    void navigator.clipboard?.writeText(buildShareableScanUrl(clean)).catch(() => {});
    pushToast({ tone: 'success', title: 'Scan link copied', message: 'Shareable direct link with zero login required.' });
  };

  const handleCopyCa = (coinType: string) => {
    acousticDirector.playCopyChime();
    void navigator.clipboard?.writeText(coinType).catch(() => {});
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

  const asymmetricTaxCheck = React.useMemo(() => {
    if (!result || result.kind !== 'coin') return null;
    const dCap = result.report.capOwnership.find(
      (c) => c.capType === 'DenyCap' || c.capType === 'DenyCapV2',
    );
    return evaluateTokenExitTax({
      honeypot: result.report.honeypot,
      hasActiveDenyCap: Boolean(dCap && dCap.ownerKind !== 'Immutable'),
      vmDryRunBlocked: vmDryRun.status === 'VALIDATOR_DRYRUN_BLOCKED',
      exitCliff,
    });
  }, [result, exitCliff, vmDryRun.status]);

  const lpConcentrationCheck = React.useMemo(() => {
    if (!result || result.kind !== 'coin') return null;
    return evaluateTokenLpConcentration({
      directPools,
      holderReport: enrichedHolderReport,
    });
  }, [result, directPools, enrichedHolderReport]);

  const integrityFlags = React.useMemo(() => {
    const extra: string[] = [];
    if (asymmetricTaxCheck && asymmetricTaxCheck.status !== 'OK') extra.push(asymmetricTaxCheck.reason);
    if (lpConcentrationCheck?.concentrated) extra.push(lpConcentrationCheck.reason);
    return extra;
  }, [asymmetricTaxCheck, lpConcentrationCheck]);

  // Derive Share Card input reactively so late-arriving edgeVerdict, Rule 8/9 checks,
  // or validator dry-run results immediately update an already-open modal.
  const activeShareCardInput = React.useMemo<VerdictCardInput | null>(() => {
    if (!shareCardKind || !result) return null;
    if (shareCardKind === 'coin' && result.kind === 'coin') {
      const rep = result.report;
      const mkt = result.market;
      const sym = rep.metadata?.symbol ?? mkt?.symbol ?? 'COIN';
      const coinType = rep.coinType ?? rep.packageId;
      const tCap = rep.capOwnership.find((c) => c.capType === 'TreasuryCap');
      const dCap = rep.capOwnership.find((c) => c.capType === 'DenyCap' || c.capType === 'DenyCapV2');
      const hasActiveDenyCap = Boolean(dCap && dCap.ownerKind !== 'Immutable');
      const hasMutableTreasuryCap = Boolean(tCap && tCap.ownerKind !== 'Immutable' && !tCap.wrappedImmutableBurnOnly);
      const { verdict, exitRetentionPct } = deriveCoinShareCardVerdict({
        hasActiveDenyCap,
        honeypot: rep.honeypot,
        packageModuleCount: rep.packageInfo.moduleCount,
        authenticityStatus: result.authenticity.status,
        asymmetricTaxCheck,
        lpConcentrationCheck,
        vmDryRunStatus: vmDryRun.status,
        edgeVerdictCategory: edgeVerdict?.category ?? null,
      });
      return {
        kind: 'coin',
        network: rep.network,
        target: coinType,
        label: sym,
        liquidityUsd: mkt?.totalLiquidityUsd ?? directPools?.totalRealQuoteUsd ?? 0,
        hasActiveDenyCap,
        hasMutableTreasuryCap,
        exitRetentionPct,
        verdict,
      };
    }
    if (shareCardKind === 'wallet' && result.kind === 'wallet') {
      return {
        kind: 'wallet',
        network: result.rebate.network,
        target: result.rebate.address,
        label: `${result.rebate.address.slice(0, 6)}…${result.rebate.address.slice(-4)}`,
        reclaimableSui: result.rebate.reclaimableRebateSui,
        spamDodged: result.rebate.suspiciousJunk.length,
        objectsCount: result.rebate.totalObjectsSampled,
        portfolioUsd: walletHoldings.reduce((a, h) => a + h.valueUsd, 0),
      };
    }
    return null;
  }, [
    shareCardKind,
    result,
    directPools,
    asymmetricTaxCheck,
    lpConcentrationCheck,
    vmDryRun.status,
    edgeVerdict?.category,
    walletHoldings,
  ]);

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
              placeholder="0x... CA, wallet, BLUB, URL, or tx"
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
            const supplyLocked = !tCap || tCap.ownerKind === 'Immutable' || tCap.wrappedImmutableBurnOnly === true;
            const freezeNone = !dCap || dCap.ownerKind === 'Immutable';
            const cliffFallback =
              exitCliff.find((r) => r.ok && r.usdSize === 250) ??
              exitCliff.find((r) => r.ok && r.usdSize > 0 && r.usdSize <= 250);
            const canSell = (rep.honeypot.tested && rep.honeypot.sellable) || Boolean(cliffFallback);
            const sellTested = rep.honeypot.tested || Boolean(cliffFallback);
            const sellRetentionPct = rep.honeypot.tested
              ? rep.honeypot.retentionPct
              : (cliffFallback?.retentionPct ?? 0);
            const effectiveTaxRetention =
              asymmetricTaxCheck?.retentionPct ?? sellRetentionPct;
            const exitIsTrap =
              asymmetricTaxCheck?.basis === 'CONFIRMED_EXECUTION_RESTRICTION';
            const exitIsQuoteWarn =
              !exitIsTrap &&
              (rep.honeypot.verdict === 'HONEYPOT_RISK' || asymmetricTaxCheck?.status === 'HONEYPOT_RISK');
            const exitIsHighTax = !exitIsTrap && !exitIsQuoteWarn && asymmetricTaxCheck?.status === 'HIGH_TAX';
            const liqText = result.market?.found ? formatUsdCompact(result.market.totalLiquidityUsd) : 'No indexed pool';
            const isVerifiedOfficial = result.authenticity.status === 'verified_official';
            const upgradeWarning =
              upgradeCapInfo?.status === 'HOT_EOA_UPGRADEABLE'
                ? isVerifiedOfficial
                  ? ' Note: official deployer wallet holds UpgradeCap.'
                  : ' Caution: unlisted deployer hot wallet holds UpgradeCap and can alter contract logic.'
                : '';

            const ownerLabel =
              tCap?.ownerKind === 'AddressOwner'
                ? 'a personal wallet'
                : tCap?.ownerKind === 'ObjectOwner'
                  ? 'a contract/object'
                  : tCap?.ownerKind === 'Shared'
                    ? 'a shared object'
                    : tCap?.ownerKind;
            explanation = exitIsTrap
              ? `Confirmed execution restriction detected (${effectiveTaxRetention}% retained). ${asymmetricTaxCheck?.reason ?? 'Review contract permissions before interacting.'}`
              : `${isVerifiedOfficial ? `Official ${result.authenticity.protocolName} contract. ` : ''}${
                  exitIsQuoteWarn
                    ? `${asymmetricTaxCheck?.reason ?? `Quote-only test showed asymmetric exit (${effectiveTaxRetention}% retained) — verify pool liquidity (not a confirmed bytecode lock).`} `
                    : exitIsHighTax
                      ? `${asymmetricTaxCheck!.reason} `
                      : canSell
                        ? `You can buy and sell normally (${sellRetentionPct}% retained in live exit test across ${liqText} liquidity). `
                        : `No live swap route returned right now (${liqText}). `
                }${tCap?.wrappedImmutableBurnOnly ? 'Supply is locked inside an immutable burn-only ProtectedTreasury.' : supplyLocked ? 'Supply is permanently locked.' : `Note: ${ownerLabel} still holds TreasuryCap (mint authority).`}${upgradeWarning}`;

            const execLayerLabel =
              vmDryRun.status === 'VALIDATOR_DRYRUN_PASS'
                ? 'VM PASS'
                : vmDryRun.status === 'VALIDATOR_DRYRUN_BLOCKED'
                  ? 'VM BLOCKED'
                  : result.report.honeypot.executionLayer ?? 'QUOTE_ONLY';
            pills = [
              {
                label: 'Can You Sell?',
                value: sellTested
                  ? `${
                      exitIsTrap
                        ? `Restricted (${effectiveTaxRetention}%)`
                        : exitIsQuoteWarn
                          ? `Quote Asymmetry (${effectiveTaxRetention}%)`
                          : exitIsHighTax
                            ? `High Drag (${effectiveTaxRetention}%)`
                            : canSell
                              ? `Yes (${sellRetentionPct}%)`
                              : 'No Route'
                    } · ${execLayerLabel}`
                  : 'Unquoted',
                tone:
                  vmDryRun.status === 'VALIDATOR_DRYRUN_BLOCKED' || exitIsTrap
                    ? 'risk'
                    : exitIsQuoteWarn || exitIsHighTax
                      ? 'warn'
                      : canSell
                        ? 'ok'
                        : sellTested
                          ? 'risk'
                          : 'neutral',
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

            // Reconcile top VerdictSummaryCard with impostor ticker check, late-arriving edge forensics & validator dry-run
            // so users never see green "SAFE" directly above a red "HIGH_RISK" verdict banner.
            const activeCoinType = result?.kind === 'coin' ? result.report.coinType : undefined;
            if (result?.kind === 'coin' && activeCoinType) {
              const imp = checkImpostorTicker(result.report.metadata?.symbol, activeCoinType);
              if (imp.isImpostor) {
                tone = 'risk';
                badge = 'AVOID — Impostor Ticker';
                explanation = `${imp.reason} Never trust a token by ticker symbol alone — verify the full 0x… coinType on SuiScan.`;
              }
            }

            if (vmDryRun.status === 'VALIDATOR_DRYRUN_BLOCKED') {
              tone = 'risk';
              badge = 'AVOID — Dry-Run Blocked';
              explanation += ` Validator dry-run failed: ${vmDryRun.note}`;
            } else if (edgeVerdict?.category === 'HIGH_RISK' && tone !== 'risk') {
              tone = 'risk';
              badge = 'AVOID — Review Risk Flags';
              if (edgeVerdict.flags.length > 0) {
                explanation += ` Risk flags: ${edgeVerdict.flags.join(' ')}`;
              }
            } else if (edgeVerdict?.category === 'CAUTION' && (tone === 'verified' || tone === 'tradeable')) {
              tone = 'caution';
              badge = 'CAUTION — Review Flags';
              if (edgeVerdict.flags.length > 0) {
                explanation += ` Caution flags: ${edgeVerdict.flags.join(' ')}`;
              }
            }

            if (asymmetricTaxCheck?.status === 'HONEYPOT_RISK') {
              if (asymmetricTaxCheck.basis === 'CONFIRMED_EXECUTION_RESTRICTION') {
                tone = 'risk';
                badge = 'AVOID — Confirmed Exit Restriction';
              } else if (tone !== 'risk') {
                tone = 'caution';
                badge = 'CAUTION — Quote Asymmetry (Quote-Only)';
              }
              if (!explanation.includes(asymmetricTaxCheck.reason)) explanation += ` ${asymmetricTaxCheck.reason}`;
            } else if (asymmetricTaxCheck?.status === 'HIGH_TAX') {
              if (tone !== 'risk') {
                tone = 'caution';
                badge = 'CAUTION — High Exit Drag (Quote-Only)';
              }
              if (!explanation.includes(asymmetricTaxCheck.reason)) explanation += ` ${asymmetricTaxCheck.reason}`;
            }

            if (lpConcentrationCheck?.concentrated) {
              if (lpConcentrationCheck.singleLpConcentrated && lpConcentrationCheck.severity === 'high') {
                if (tone !== 'risk') {
                  tone = 'risk';
                  badge = 'AVOID — Single-LP Pool Risk';
                }
              } else if (lpConcentrationCheck.creatorSupplyConcentrated && (tone === 'verified' || tone === 'tradeable')) {
                tone = 'caution';
                badge = 'CAUTION — Creator / Funded Supply';
              } else if (tone === 'verified' || tone === 'tradeable') {
                tone = 'caution';
                badge = 'CAUTION — Concentrated LP';
              }
              if (!explanation.includes(lpConcentrationCheck.reason)) explanation += ` ${lpConcentrationCheck.reason}`;
            }

            if ((tone === 'verified' || tone === 'tradeable') && !/^SAFE\b/i.test(badge)) {
              const attrIncomplete =
                edgeVerdict?.attributionStatus === 'INSUFFICIENT_ATTRIBUTION' ||
                enrichedHolderReport?.supplyBreakdown?.attributionConfidence === 'INSUFFICIENT' ||
                (Boolean(enrichedHolderReport?.live) && enrichedHolderReport?.supplyBasis === 'sample_only');
              if (attrIncomplete) {
                badge = `${badge} · Attribution Incomplete`;
                if (!explanation.includes('INSUFFICIENT ATTRIBUTION')) {
                  explanation += ' Note: Large holder entity attribution is incomplete or total supply is unverified — see Section C and warnings below.';
                }
              } else {
                badge = `SAFE — ${badge}`;
              }
            }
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
                      ? [
                          {
                            label: 'Compare All Quotes',
                            variant: 'accent' as const,
                            onClick: () => {
                              setPendingSwapCoinType(coinType);
                              setDistrict('deepbook');
                            },
                          },
                          ...(result.report.network === 'mainnet'
                            ? [{
                                label: vmDryRun.status === 'RUNNING' ? 'Simulating…' : 'Validator Dry-Run',
                                variant: 'secondary' as const,
                                onClick: () => void handleValidatorDryRun(),
                              }]
                            : []),
                        ]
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

      {/* Calm Plain-English Summary + Collapsible Technical Details & Proof (zero repetitive jargon walls!) */}
      {result?.kind === 'coin' && (() => {
        const tokenomicsRef = lookupPublishedTokenomics(result.report.coinType);
        const realRiskFlags = Array.from(new Set([...(edgeVerdict?.flags ?? []), ...integrityFlags]));
        const hasEnoughData = Boolean(
          edgeVerdict ||
          vmDryRun.status !== 'IDLE' ||
          realRiskFlags.length > 0 ||
          topCustodyProbe ||
          tokenomicsRef ||
          enrichedHolderReport?.live,
        );
        if (!hasEnoughData) return null;

        // Build one plain-English ownership breakdown line dynamically for ANY Sui coin
        const sb = enrichedHolderReport?.live ? enrichedHolderReport.supplyBreakdown : null;
        const isTotal = sb?.denominatorBasis === 'total_supply';
        const holderParts: string[] = [];
        if (sb && isTotal) {
          const catShare = (cat: SupplyCategory) => sb.categories.find((c) => c.category === cat);
          const cex = catShare('CEX_CUSTODY');
          const lp = catShare('DEX_LIQUIDITY_POOL');
          const tr = catShare('PROTOCOL_TREASURY');
          const lk = catShare('LOCKED_VESTING_CONTRACT');
          const dep = catShare('DEPLOYER_CREATOR');
          const team = catShare('TEAM_INSIDER');
          const unk = catShare('UNKNOWN_UNVERIFIED');
          const fmt1 = (n: number) => (n > 0 && n < 0.1 ? '<0.1%' : `${n.toFixed(1)}%`);

          if (cex && (cex.shareOfTotalSupplyPct ?? 0) >= 0.5) {
            const names = Array.from(
              new Set(
                (enrichedHolderReport?.holders ?? [])
                  .filter((h) => h.primaryCategory === 'CEX_CUSTODY' && h.exchangeName)
                  .map((h) => h.exchangeName!),
              ),
            ).slice(0, 3);
            holderParts.push(`${fmt1(cex.shareOfTotalSupplyPct!)} on exchanges${names.length ? ` (${names.join(', ')})` : ''}`);
          }
          if (lp && (lp.shareOfTotalSupplyPct ?? 0) >= 0.5) {
            holderParts.push(`${fmt1(lp.shareOfTotalSupplyPct!)} in DEX pools`);
          }
          if (tr && (tr.shareOfTotalSupplyPct ?? 0) >= 0.5) {
            holderParts.push(`${fmt1(tr.shareOfTotalSupplyPct!)} in treasury`);
          }
          if (lk && (lk.shareOfTotalSupplyPct ?? 0) >= 0.5) {
            holderParts.push(`${fmt1(lk.shareOfTotalSupplyPct!)} verified locked`);
          }
          const insiderPct = (dep?.shareOfTotalSupplyPct ?? 0) + (team?.shareOfTotalSupplyPct ?? 0);
          if (insiderPct >= 0.5) {
            holderParts.push(`${fmt1(insiderPct)} creator/team`);
          }
          if (unk && (unk.shareOfTotalSupplyPct ?? 0) >= 0.5) {
            const unkList = (enrichedHolderReport?.holders ?? []).filter(
              (h) => (h.primaryCategory ?? 'UNKNOWN_UNVERIFIED') === 'UNKNOWN_UNVERIFIED',
            );
            const topUnkPct = unkList[0]?.shareOfTotalSupplyPctOrNull ?? unkList[0]?.shareOfTotalSupplyPct ?? 0;
            if (topUnkPct >= 10 && unkList.length > 1) {
              const restPct = Math.max(0, (unk.shareOfTotalSupplyPct ?? 0) - topUnkPct);
              holderParts.push(
                `${fmt1(topUnkPct)} in one unlabelled wallet (no public name)${restPct >= 0.5 ? `, ${fmt1(restPct)} in ${unkList.length - 1} other unlabelled wallets` : ''}`,
              );
            } else {
              holderParts.push(
                `${fmt1(unk.shareOfTotalSupplyPct!)} unlabelled (${unkList.length} wallet${unkList.length === 1 ? '' : 's'})`,
              );
            }
          }
          if (sb.coverageOfTotalSupplyPct !== null && sb.coverageOfTotalSupplyPct < 99.5) {
            const rem = Math.max(0, 100 - sb.coverageOfTotalSupplyPct);
            const totalWallets = enrichedHolderReport?.indexedHolderCount;
            holderParts.push(
              `${fmt1(rem)} in smaller wallets${totalWallets && totalWallets > 100 ? ` (~${Math.max(1, Math.round((totalWallets - 50) / 1000))}k+ outside top 50)` : ' outside top 50'}`,
            );
          }
        }

        const verdictLabel =
          edgeVerdict?.category === 'HIGH_RISK'
            ? 'High risk'
            : edgeVerdict?.category === 'CAUTION'
              ? 'Review carefully'
              : edgeVerdict
                ? 'Looks tradeable'
                : null;
        const verdictStyle =
          edgeVerdict?.category === 'HIGH_RISK'
            ? { bg: 'var(--danger-bg)', fg: 'var(--danger)' }
            : edgeVerdict?.category === 'CAUTION'
              ? { bg: 'var(--warn-bg)', fg: 'var(--warn)' }
              : { bg: 'var(--ok-bg)', fg: 'var(--ok)' };
        const hasTechDetails = Boolean(
          (edgeVerdict?.warnings?.length ?? 0) > 0 ||
          topCustodyProbe ||
          tokenomicsRef ||
          (edgeVerdict?.advisories?.length ?? 0) > 0,
        );

        return (
        <div
          className="space-y-2 rounded-lg px-3.5 py-2.5 text-[11.5px]"
          style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}
        >
          {/* Compact 1-line status bar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {verdictLabel && (
                <span
                  className="rounded px-2 py-0.5 text-[10px] font-semibold"
                  style={{ background: verdictStyle.bg, color: verdictStyle.fg }}
                >
                  {verdictLabel}
                </span>
              )}
              {poolTape?.live && poolTape.tradesLive && poolTape.flowVerdict === 'BOT_HEAVY' && (
                <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Active trading bots ({poolTape.uniqueWallets} wallets) — normal for liquid coins.
                </span>
              )}
              {sb && !isTotal && (
                <span className="text-[11px]" style={{ color: 'var(--warn)' }}>
                  Total supply unavailable — percentages show top-50 sample only.
                </span>
              )}
              {vmDryRun.status !== 'IDLE' && (
                <span
                  className="tabular-mono text-[10.5px] font-medium"
                  style={{
                    color:
                      vmDryRun.status === 'VALIDATOR_DRYRUN_PASS'
                        ? 'var(--ok)'
                        : vmDryRun.status === 'VALIDATOR_DRYRUN_BLOCKED'
                          ? 'var(--danger)'
                          : 'var(--accent)',
                  }}
                >
                  {vmDryRun.status === 'VALIDATOR_DRYRUN_PASS' ? '✓ Dry-run passed' : vmDryRun.status === 'VALIDATOR_DRYRUN_BLOCKED' ? '✗ Dry-run blocked' : 'Simulating…'}
                </span>
              )}
            </div>
            {hasTechDetails && (
              <button
                type="button"
                onClick={() => setShowTechDetails((v) => !v)}
                className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10.5px] font-medium transition hover:opacity-80"
                style={{ color: 'var(--accent)' }}
              >
                {showTechDetails ? 'Hide technical details' : 'Technical details & proof'}
                {showTechDetails ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              </button>
            )}
          </div>

          {/* Plain-English Who Holds It line (works for EVERY Sui coin!) */}
          {holderParts.length > 0 && (
            <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              <strong style={{ color: 'var(--text-primary)' }}>Who holds it:</strong>{' '}
              {holderParts.join(' · ')}.
              {tokenomicsRef && (
                <>
                  {' '}
                  <a
                    href={tokenomicsRef.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 font-medium hover:underline"
                    style={{ color: 'var(--accent)' }}
                  >
                    {tokenomicsRef.protocolName} release schedule <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                </>
              )}
            </p>
          )}

          {/* Real Risk Flags only (never hidden!) */}
          {realRiskFlags.length > 0 && (
            <ul className="w-full list-disc space-y-0.5 pl-4 text-[11px]" style={{ color: 'var(--warn)' }}>
              {realRiskFlags.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          )}

          {/* Collapsed by default: all raw warnings, addresses, ED25519 check, schedule & caveats */}
          {showTechDetails && (
            <div className="space-y-2 border-t pt-2.5 text-[10.5px]" style={{ borderColor: 'var(--line)' }}>
              {edgeVerdict?.note && (
                <p style={{ color: 'var(--text-secondary)' }}>
                  <strong style={{ color: 'var(--text-primary)' }}>Check basis:</strong> {edgeVerdict.note}
                </p>
              )}
              {edgeVerdict?.warnings && edgeVerdict.warnings.length > 0 && (
                <div className="space-y-1.5">
                  {edgeVerdict.warnings.slice(0, 8).map((w) => (
                    <div
                      key={w.code}
                      className="rounded-md p-2 text-[10px]"
                      style={{
                        background: w.severity === 'high' ? 'var(--danger-bg)' : w.severity === 'medium' ? 'var(--warn-bg)' : 'var(--surface)',
                        border: '1px solid var(--line)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="rounded px-1 py-0.5 text-[8.5px] font-semibold uppercase"
                          style={{
                            background: 'var(--surface-inset)',
                            color: w.severity === 'high' ? 'var(--danger)' : w.severity === 'medium' ? 'var(--warn)' : 'var(--accent)',
                          }}
                        >
                          {w.severity}
                        </span>
                        <strong style={{ color: 'var(--text-primary)' }}>{w.whatWasDetected}</strong>
                      </div>
                      {w.addresses.length > 0 && (
                        <p className="mt-0.5 tabular-mono">
                          Addresses: {w.addresses.slice(0, 4).map((a) => `${a.slice(0, 6)}…${a.slice(-4)}`).join(', ')}
                          {w.addresses.length > 4 ? ` (+${w.addresses.length - 4})` : ''}
                        </p>
                      )}
                      <p className="mt-0.5">
                        <strong>Evidence:</strong> {w.supportingEvidence} · <strong>Unknown:</strong> {w.whatRemainsUnknown}
                      </p>
                    </div>
                  ))}
                </div>
              )}
              {topCustodyProbe && (
                <p className="leading-snug" style={{ color: 'var(--text-secondary)' }}>
                  <strong style={{ color: 'var(--text-primary)' }}>Largest holder custody check ({topCustodyProbe.address.slice(0, 8)}…{topCustodyProbe.address.slice(-6)}):</strong>{' '}
                  {topCustodyProbe.isMoveObject ? 'Move contract' : topCustodyProbe.sigScheme} — {topCustodyProbe.profileNote}
                </p>
              )}
              {tokenomicsRef && (
                <div className="space-y-0.5" style={{ color: 'var(--text-secondary)' }}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong style={{ color: 'var(--text-primary)' }}>
                      Published Release Schedule · {tokenomicsRef.protocolName} ({tokenomicsRef.maxSupplyLabel}, {tokenomicsRef.releaseHorizon})
                    </strong>
                    <a
                      href={tokenomicsRef.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 hover:underline"
                      style={{ color: 'var(--accent)' }}
                    >
                      {tokenomicsRef.sourceLabel} <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  </div>
                  <p>{tokenomicsRef.summary}</p>
                  <p style={{ color: 'var(--text-muted)' }}>
                    {tokenomicsRef.allocations.slice(0, 4).map((al) => `${al.category} ${al.sharePct}% (${al.schedule})`).join(' · ')}
                  </p>
                  <p className="text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
                    Published reference only — not an on-chain Move lock proof.
                  </p>
                </div>
              )}
              {vmDryRun.status !== 'IDLE' && (
                <p className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                  {vmDryRun.note}
                </p>
              )}
            </div>
          )}
        </div>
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
              buildOfficialDexSwapUrl('cetus', suiTok.coinType, rep.coinType, { fromSymbol: 'SUI', toSymbol: sym }),
              buildOfficialDexSwapUrl('aftermath', suiTok.coinType, rep.coinType, { fromSymbol: 'SUI', toSymbol: sym }),
              buildOfficialDexSwapUrl('flowx', suiTok.coinType, rep.coinType, { fromSymbol: 'SUI', toSymbol: sym }),
              buildOfficialDexSwapUrl('momentum', suiTok.coinType, rep.coinType, { fromSymbol: 'SUI', toSymbol: sym }),
            ]
          : [];
        const totalTxns = (mkt?.buys24h ?? 0) + (mkt?.sells24h ?? 0);
        const buyRatioPct = totalTxns > 0 ? Math.round(((mkt?.buys24h ?? 0) / totalTxns) * 100) : null;

        const totalDirectCash = directPools?.totalRealQuoteUsd ?? 0;
        const totalDirectPaper = directPools?.totalPaperTokenUsd ?? 0;
        const cashDenom = totalDirectCash + totalDirectPaper;
        const realCashPct = cashDenom > 0 ? (totalDirectCash / cashDenom) * 100 : 0;

        return (
          <div
            className="space-y-6 border-y py-6"
            style={{ borderColor: 'var(--line)' }}
          >
            <div className="flex flex-wrap items-end justify-between gap-6">
              <div className="flex min-w-0 items-center gap-4">
                <TokenAvatar symbol={sym} coinType={rep.coinType ?? undefined} iconUrl={mkt?.iconUrl} size={50} />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-3">
                    <h3 className="font-editorial text-[clamp(1.85rem,3vw,2.6rem)] leading-none" style={{ color: 'var(--text-primary)' }}>
                      {dedupeCoinName(rep)}
                    </h3>
                    <span className="eyebrow-label">
                      Sui {rep.network} · v{rep.packageInfo.version}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyCa(coinType)}
                    className="tabular-mono mt-1.5 inline-flex max-w-full items-center gap-1.5 text-[11px] hover:underline"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <span className="truncate">{coinType}</span>
                    {copiedCa ? <Check className="h-3 w-3 shrink-0" style={{ color: 'var(--ok)' }} /> : <Copy className="h-3 w-3 shrink-0" />}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {dexLinks.map((lnk) => (
                  <a
                    key={lnk.label}
                    href={lnk.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-secondary inline-flex h-8 items-center gap-1 px-3 text-[11.5px] font-medium"
                  >
                    {lnk.label} <ExternalLink className="h-3 w-3" />
                  </a>
                ))}
                {mkt?.topPairUrl && (
                  <a
                    href={mkt.topPairUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-secondary inline-flex h-8 items-center gap-1 px-3 text-[11.5px] font-medium"
                  >
                    DexScreener <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                <a
                  href={`https://suiscan.xyz/${rep.network}/object/${rep.packageId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-secondary inline-flex h-8 items-center gap-1 px-3 text-[11.5px] font-medium"
                >
                  SuiScan <ExternalLink className="h-3 w-3" />
                </a>
                <button
                  type="button"
                  onClick={() => setShareCardKind('coin')}
                  className="btn-primary inline-flex h-8 items-center gap-1.5 px-3 text-[11.5px] font-medium"
                >
                  Share Card
                </button>
              </div>
            </div>

            {/* Pillar 1: Adversarial Workers AI Move Contract Interrogation */}
            <AiInterrogationCard target={coinType} network={rep.network} holderAttribution={aiHolderAttribution} />

            {/* Thermal Core Liquidity Bar — Amber real cash vs. frosted paper side */}
            <ThermalCoreBar
              realCashPct={realCashPct}
              realLabel={
                directPools?.live && directPools.poolsFound > 0
                  ? `${formatUsdCompact(totalDirectCash)} real cash (SUI/USDC)`
                  : 'Real pool cash backing (direct validator scan)'
              }
              paperLabel={
                directPools?.live && directPools.poolsFound > 0
                  ? `${formatUsdCompact(totalDirectPaper)} paper token side`
                  : mkt?.found
                    ? `${formatUsdCompact(mkt.totalLiquidityUsd)} indexed liquidity`
                    : 'No active pools yet'
              }
            />

            {mkt?.found && (
              <HairlineLedger
                items={[
                  {
                    label: 'Live Price',
                    value: formatTokenPriceUsd(mkt.priceUsd),
                    hint: `1h ${mkt.priceChange1h >= 0 ? '+' : ''}${mkt.priceChange1h.toFixed(1)}% · 24h ${mkt.priceChange24h >= 0 ? '+' : ''}${mkt.priceChange24h.toFixed(1)}%`,
                  },
                  {
                    label: 'Aggregated Liq',
                    value: formatUsdCompact(mkt.totalLiquidityUsd),
                    tone: 'amber',
                    hint: `${mkt.pools.length} live pool(s)`,
                  },
                  {
                    label: '24h Volume',
                    value: formatUsdCompact(mkt.totalVolume24hUsd),
                  },
                  {
                    label: 'FDV',
                    value: formatUsdCompact(mkt.fdvUsd),
                  },
                  {
                    label: '24h Buy Pressure',
                    value: buyRatioPct !== null ? `${buyRatioPct}%` : '—',
                    tone: buyRatioPct === null ? undefined : buyRatioPct >= 50 ? 'ok' : 'danger',
                    hint: totalTxns > 0 ? `${mkt.buys24h} buys / ${mkt.sells24h} sells` : 'No 24h trades indexed',
                  },
                ]}
              />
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
                const tCapLocked = !tCap || tCap.ownerKind === 'Immutable' || tCap.wrappedImmutableBurnOnly === true;
                const rows: Array<{ label: string; value: string; sub: string; tone: 'ok' | 'warn' | 'risk' }> = [
                  {
                    label: 'TreasuryCap (Mint)',
                    value: !result.report.capQueryOk
                      ? 'Unverified'
                      : tCap?.wrappedImmutableBurnOnly
                        ? 'Locked (ProtectedTreasury)'
                        : tCapLocked
                          ? 'Locked Forever'
                          : `Held by ${tCap.ownerKind}`,
                    sub: tCap?.wrappedImmutableBurnOnly
                      ? `Burn-only wrapper ${tCap.ownerAddress?.slice(0, 10) ?? ''}… — zero minting possible.`
                      : tCapLocked
                        ? 'Fixed supply — zero minting possible.'
                        : 'Owner may mint additional coins.',
                    tone: !result.report.capQueryOk ? 'warn' : tCapLocked ? 'ok' : 'warn',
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
                        : poolTape.flowVerdict === 'BOT_HEAVY' || poolTape.flowVerdict === 'RATE_LIMITED'
                          ? 'var(--warn-bg)'
                          : poolTape.flowVerdict === 'NO_TRADES'
                            ? 'var(--surface-inset)'
                            : 'var(--ok-bg)',
                    color:
                      poolTape.flowVerdict === 'WASH_RISK'
                        ? 'var(--danger)'
                        : poolTape.flowVerdict === 'BOT_HEAVY' || poolTape.flowVerdict === 'RATE_LIMITED'
                          ? 'var(--warn)'
                          : poolTape.flowVerdict === 'NO_TRADES'
                            ? 'var(--text-muted)'
                            : 'var(--ok)',
                  }}
                >
                  {poolTape.flowVerdict === 'RATE_LIMITED'
                    ? 'TRADE TAPE RATE-LIMITED'
                    : poolTape.flowVerdict === 'NO_TRADES'
                      ? 'NO RECENT TRADES'
                      : poolTape.flowVerdict.replace('_', ' ')}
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

                {poolTape.tradesLive ? (
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div className="rounded-lg p-2.5" style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}>
                      <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Unique Traders</p>
                      <p className="tabular-mono text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {poolTape.uniqueWallets} <span className="text-[10px] font-normal" style={{ color: 'var(--text-muted)' }}>/ {poolTape.totalTrades} tx</span>
                      </p>
                    </div>
                    <div className="rounded-lg p-2.5" style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}>
                      <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {poolTape.flowVerdict === 'WASH_RISK' ? 'Ping-Pong Wash' : 'Two-Sided Bot/Arb'}
                      </p>
                      <p className="tabular-mono text-sm font-semibold" style={{ color: poolTape.flowVerdict === 'WASH_RISK' ? 'var(--danger)' : poolTape.pingPongVolumeSharePct >= 30 ? 'var(--warn)' : 'var(--ok)' }}>
                        {poolTape.pingPongVolumeSharePct}%
                      </p>
                    </div>
                    <div className="rounded-lg p-2.5" style={{ background: 'var(--surface-inset)', border: '1px solid var(--line)' }}>
                      <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {poolTape.flowVerdict === 'WASH_RISK' ? 'Sniper Bursts' : 'Same-Blk Bursts'}
                      </p>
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
                ) : (
                  <div
                    className="rounded-lg px-3 py-2 text-[11px]"
                    style={{ background: 'var(--warn-bg)', border: '1px solid var(--warn)', color: 'var(--text-primary)' }}
                  >
                    {poolTape.flowSummary}
                    {directPools?.live && directPools.poolsFound > 0
                      ? ` Direct validator pool X-ray remains live below (${directPools.poolsFound} pool(s) verified).`
                      : ''}
                  </div>
                )}

                <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>{poolTape.flowSummary}</p>

                {/* Scrollable Last 12 Executed Trades Tape */}
                {poolTape.recentTrades.length > 0 && (
                  <div className="overflow-x-auto rounded-lg" style={{ border: '1px solid var(--line)' }}>
                    <div className="min-w-[320px]">
                    <div
                      className="tabular-mono grid grid-cols-[44px_minmax(0,0.85fr)_minmax(0,1fr)_minmax(0,1fr)_22px] gap-2 px-2 py-1.5 text-[10px] uppercase sm:grid-cols-[54px_1fr_76px_1fr_24px] sm:px-2.5"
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
                          className="tabular-mono grid grid-cols-[44px_minmax(0,0.85fr)_minmax(0,1fr)_minmax(0,1fr)_22px] items-center gap-2 px-2 py-1.5 text-[10.5px] sm:grid-cols-[54px_1fr_76px_1fr_24px] sm:px-2.5"
                        >
                          <span className="font-semibold uppercase" style={{ color: tr.kind === 'buy' ? 'var(--ok)' : 'var(--danger)' }}>
                            {tr.kind}
                          </span>
                          <span className="truncate text-right" style={{ color: 'var(--text-primary)' }}>
                            {formatUsdCompact(tr.volumeUsd)}
                          </span>
                          <span className="truncate text-right" style={{ color: 'var(--text-secondary)' }}>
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
                  </div>
                )}
              </>
            )}
          </section>

          {/* SECTION C: Holder Attribution, Bubble Map & Supply Breakdown */}
          <section
            className="space-y-3 rounded-xl p-4"
            style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="inline-flex items-center gap-2 text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                <Network className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                C. Holder Attribution, Bubble Map &amp; Supply Breakdown
              </h4>
              {enrichedHolderReport?.live && (
                <span className="tabular-mono text-[10px]" style={{ color: enrichedHolderReport.deployerSharedFunderCount > 0 ? 'var(--warn)' : 'var(--text-muted)' }}>
                  {enrichedHolderReport.deployerSharedFunderCount} deployer-funded link(s) (heuristic)
                </span>
              )}
            </div>

            {holdersBusy && !enrichedHolderReport?.live ? (
              <p className="py-6 text-center text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                Loading indexed top holders, verifying entities &amp; checking deployer funding lineage…
              </p>
            ) : !enrichedHolderReport?.live ? (
              <p className="py-6 text-center text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                {holdersError ?? 'Holder distribution unavailable right now — try re-checking shortly.'}
              </p>
            ) : (
              <>
                <HolderBubbleClusterCanvas
                  report={enrichedHolderReport}
                  network={result.report.network}
                  onSelectAddress={(addr) => void runCheck(addr, result.report.network)}
                  height={250}
                />
                <HolderDistributionBar
                  report={enrichedHolderReport}
                  network={result.report.network}
                  onSelectAddress={(addr) => void runCheck(addr, result.report.network)}
                />
                <div className="divide-y pt-1 text-[11px]" style={{ borderColor: 'var(--line)' }}>
                  {enrichedHolderReport.holders.slice(0, 12).map((h) => {
                    const isTotal = enrichedHolderReport.supplyBasis === 'total_supply';
                    const pct = isTotal
                      ? (h.shareOfTotalSupplyPctOrNull !== undefined ? (h.shareOfTotalSupplyPctOrNull ?? 0) : h.shareOfTotalSupplyPct)
                      : h.shareOfSamplePct;
                    const cat: SupplyCategory = h.primaryCategory ?? 'UNKNOWN_UNVERIFIED';
                    const isCreatorOrTeam = cat === 'DEPLOYER_CREATOR' || cat === 'TEAM_INSIDER';
                    return (
                      <div key={h.address} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void runCheck(h.address, result.report.network)}
                            className="tabular-mono truncate text-left hover:underline"
                            style={{ color: isCreatorOrTeam ? 'var(--danger)' : h.isPool ? 'var(--accent)' : h.deployerCoFunded ? 'var(--warn)' : 'var(--text-primary)' }}
                          >
                            {h.entityLabel ?? h.providerLabel ?? h.suins ?? `${h.address.slice(0, 8)}…${h.address.slice(-6)}`}
                          </button>
                          <span
                            className="rounded px-1.5 py-0.5 text-[8.5px] font-semibold"
                            style={{
                              background: isCreatorOrTeam ? 'var(--danger-bg)' : h.isPool ? 'var(--accent-soft)' : 'var(--surface-inset)',
                              color: isCreatorOrTeam ? 'var(--danger)' : h.isPool ? 'var(--accent)' : 'var(--text-secondary)',
                              border: '1px solid var(--line)',
                            }}
                          >
                            {SUPPLY_CATEGORY_LABELS[cat]}
                          </span>
                          {h.verificationStatus && (
                            <span className="text-[9px]" style={{ color: 'var(--text-muted)' }}>
                              {h.verificationStatus.replace(/_/g, ' ')}
                            </span>
                          )}
                          {h.deployerCoFunded && h.proofTxDigest && (
                            <a
                              href={`https://suiscan.xyz/${result.report.network}/tx/${h.proofTxDigest}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[9px] font-semibold hover:underline"
                              style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}
                              title="Open heuristic funding proof transaction on SuiScan (does not prove common ownership)"
                            >
                              Funding Tx <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          )}
                        </div>
                        <span className="shrink-0 font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>
                          {h.balanceFormatted.toLocaleString(undefined, { maximumFractionDigits: 2 })} ({pct < 0.01 && pct > 0 ? '<0.01%' : `${pct.toFixed(2)}%`} {isTotal ? 'total' : 'sample'})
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
                          {row.ok
                            ? `${formatUsdCompact(row.outputUsd)} out (${row.retentionPct}%)`
                            : row.anomaly
                              ? 'Quote anomaly — decimal mismatch'
                              : 'Unquoted / Illiquid'}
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
                    E. Direct-Chain Pool Cash vs. Quoted Depth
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

      {/* WALLET VIEW: Mirror & AddressBalance Split + Token Holdings + Admin Permissions */}
      {result?.kind === 'wallet' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShareCardKind('wallet')}
              className="btn-primary inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[11.5px] font-medium"
            >
              Share Wallet Card (X / IG)
            </button>
          </div>
          <WalletMirrorCard address={result.rebate.address} network={result.rebate.network} />
          <CetusPositionsCard address={result.rebate.address} network={result.rebate.network} />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section
            className="space-y-3 rounded-xl p-4"
            style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
          >
            {(() => {
              const pricedHoldings = walletHoldings.filter((h) => h.valueUsd > 0);
              const unpricedHoldings = walletHoldings.filter((h) => h.valueUsd <= 0);
              const renderHoldingRow = (h: WalletHoldingRow) => (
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
                      {h.decimalsVerified ? '' : '~'}
                      {h.balanceFormatted.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                    </p>
                    {h.decimalsVerified ? (
                      h.valueUsd > 0 && (
                        <p className="text-[10.5px]" style={{ color: 'var(--ok)' }}>
                          {formatUsdCompact(h.valueUsd)}
                        </p>
                      )
                    ) : (
                      <p className="text-[10px]" style={{ color: 'var(--warn)' }}>
                        est. 9 dec · unverified
                      </p>
                    )}
                  </div>
                </div>
              );
              return (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="inline-flex items-center gap-2 text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                      <Wallet className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                      Wallet Token Holdings
                    </h4>
                    <span className="tabular-mono text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                      {holdingsBusy
                        ? 'Loading…'
                        : `${pricedHoldings.length} priced${unpricedHoldings.length > 0 ? ` · ${unpricedHoldings.length} unpriced` : ''}`}
                    </span>
                  </div>
                  {holdingsBusy ? (
                    <p className="py-4 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>Loading live balances and USD prices…</p>
                  ) : walletHoldings.length === 0 ? (
                    <p className="py-4 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>No non-zero token balances found.</p>
                  ) : (
                    <>
                      {pricedHoldings.length > 0 ? (
                        <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
                          {pricedHoldings.map(renderHoldingRow)}
                        </div>
                      ) : (
                        <p className="py-2 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                          No priced tokens found with active market liquidity.
                        </p>
                      )}
                      {unpricedHoldings.length > 0 && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => setShowUnpricedHoldings((v) => !v)}
                            className="inline-flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-[11px] font-medium transition hover:opacity-85"
                            style={{
                              background: 'var(--surface-inset)',
                              border: '1px solid var(--line)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            <span>Unpriced / Zero-Liquidity Tokens ({unpricedHoldings.length})</span>
                            <span>{showUnpricedHoldings ? 'Hide' : 'Show'}</span>
                          </button>
                          {showUnpricedHoldings && (
                            <div className="mt-1.5 divide-y" style={{ borderColor: 'var(--line)' }}>
                              {unpricedHoldings.map(renderHoldingRow)}
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </>
              );
            })()}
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
      <ArcticVerdictCardModal
        open={activeShareCardInput !== null}
        input={activeShareCardInput}
        onClose={() => setShareCardKind(null)}
      />
    </div>
  );
};
