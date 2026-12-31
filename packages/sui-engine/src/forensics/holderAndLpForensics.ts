import {
  computeGiniCoefficient,
  computeHHI,
} from '@lofi-citadel/math-physics';
import type {
  HolderClusterMember,
  HolderClusterNode,
  HolderConcentrationReport,
} from '@lofi-citadel/shared-types';
import type { SuiNetwork } from '../clients/dualNetwork.js';
import { fetchDexScreenerTokenLive, type DexScreenerTokenSummary } from '../live/dexScreenerClient.js';
import {
  ALL_SUPPLY_CATEGORIES,
  SUPPLY_CATEGORY_LABELS,
  classifyProviderLabelHint,
  isCommonInfraTypeOrAddress,
  isVerifiableBurnAddress,
  lookupKnownSuiEntity,
  mapEntityKindToSupplyCategory,
  type ConfidenceLevel,
  type EntitySecondaryLabel,
  type SupplyCategory,
  type VerificationStatus,
} from '../live/entityRegistry.js';
import { padSuiHex64 } from '../live/protocolRegistry.js';
import { getCoinMetadataLive } from '../transport/coinMetadataRegistry.js';
import { sharedSuiTransport } from '../transport/suiTransportPool.js';
import { batchResolveSuinsReverse } from '../transport/suinsResolver.js';

/**
 * 100% Honest On-Chain Holder Attribution, Supply Accounting & CDES Forensics (`holderAndLpForensics.ts`).
 *
 * Key integrity rules:
 *   - Exact `BigInt` basis-point / ppm math against REAL on-chain `coinMetadata.supply`
 *     (never loses integer precision above 2^53-1 and never labels sample % as total supply %).
 *   - Preserves strict `< 100%` partial-sample transparency (even `99.999%` stays marked partial!).
 *   - Canonical 64-hex address deduplication prevents double-counting across duplicate rows or clusters.
 *   - Every canonical address contributes its balance to EXACTLY ONE of 12 primary supply categories
 *     (while allowing descriptive secondary labels).
 *   - Provider labels (`Tide` / `Inodra`) are preserved with honest `PROVIDER_LABELLED` provenance;
 *     claims of "locked", "vesting", "burn", or "LP" are NEVER accepted without on-chain verification.
 *   - Directional deployer funding verification (`SUI` outbound >= 0.02 SUI or direct non-DEX
 *     `Coin<T>` transfer in a tx containing NO swap/liquidity/bridge/stake MoveCall).
 */

export type WalletRelationshipLabel =
  | 'VERIFIED_ENTITY'
  | 'PROTOCOL_POOL_INFRA'
  | 'CREATOR_PUBLISHER'
  | 'DEPLOYER_FUNDED'
  | 'COORDINATED_CLUSTER_CANDIDATE'
  | 'BEHAVIOURALLY_SIMILAR'
  | 'INDEPENDENT_HOLDER'
  | 'UNKNOWN_UNATTRIBUTED';

export type WalletEvidenceTier =
  | 'DIRECTLY_VERIFIED'
  | 'STRONG_HEURISTIC'
  | 'CONTEXTUAL_WEAK'
  | 'INCONCLUSIVE';

export interface WalletRelationshipExplanation {
  readonly label: WalletRelationshipLabel;
  readonly evidenceTier: WalletEvidenceTier;
  readonly reasonSummary: string;
  readonly evidenceTxDigest: string | null;
  readonly assetType: string | null;
  readonly caveat: string;
}

export interface HolderBalanceParts {
  readonly wallet?: number;
  readonly lp?: number;
  readonly lending?: number;
  readonly staking?: number;
  readonly other?: number;
}

export interface HolderPoolDetails {
  readonly dex: string;
  readonly poolId: string;
  readonly lpPositionCount: number | null;
  readonly quoteReserveUsd: number | null;
  readonly isPaused: boolean;
  readonly verifiedOnChain: boolean;
  readonly withdrawalNote: string;
}

export interface HolderTreasuryDetails {
  readonly spendable: boolean | null;
  readonly controller: string | null;
  readonly multisigVerified: boolean | null;
  readonly note: string;
}

export interface HolderLockDetails {
  readonly verified: boolean;
  readonly mechanism: string | null;
  readonly beneficiary: string | null;
  readonly unlockSchedule: string | null;
  readonly adminPrivileges: string | null;
  readonly note: string;
}

export interface HolderDirectObjectInfo {
  readonly isMoveObject: boolean;
  readonly ownerKind: string | null;
  readonly objectType: string | null;
  readonly sigScheme?: 'MULTISIG' | 'ED25519' | 'SECP256K1' | 'SECP256R1' | 'ZKLOGIN' | 'PASSKEY' | 'UNKNOWN';
  readonly walletAgeDays?: number | null;
  readonly suiBalanceSui?: number | null;
}

export interface VerifiedPoolEvidence {
  readonly poolId: string;
  readonly dex: string;
  readonly coinType?: string | null;
  readonly verifiedOnChain: boolean;
  readonly lpPositionCount?: number | null;
  readonly quoteReserveUsd?: number | null;
  readonly isPaused?: boolean;
}

export interface SampledCoinHolder {
  readonly address: string;
  readonly suins: string | null;
  readonly entityLabel?: string | null;
  readonly coinType?: string;
  readonly balanceRaw: string;
  readonly balanceFormatted: number;
  /**
   * Numeric % of REAL total coin supply when `supplyBasis === 'total_supply'`.
   * Strictly `0` (NOT sample %) when total supply is unavailable — read `shareOfTotalSupplyPctOrNull`
   * to distinguish unknown supply from a true 0% share.
   */
  readonly shareOfTotalSupplyPct: number;
  /** Explicit nullable % of total supply (`null` when total supply is unavailable). */
  readonly shareOfTotalSupplyPctOrNull?: number | null;
  /** Share within the observed deduplicated holder set (explicitly distinct from total supply %). */
  readonly shareOfSamplePct: number;
  /** Exact alias of `shareOfSamplePct` over all deduplicated observed non-zero balances. */
  readonly shareOfObservedSamplePct?: number;
  readonly isDeployer: boolean;
  readonly isPool: boolean;
  readonly isVerifiedEntity?: boolean;
  /** Backwards-compatible alias strictly true ONLY for directional verified `DEPLOYER_FUNDED` wallets. */
  readonly deployerCoFunded: boolean;
  readonly proofTxDigest: string | null;
  readonly relationshipLabel: WalletRelationshipLabel;
  readonly evidenceTier: WalletEvidenceTier;
  readonly relationshipExplanation: WalletRelationshipExplanation;
  /** Explicit primary supply category (1 of 12, mutually exclusive for supply reconciliation). */
  readonly primaryCategory?: SupplyCategory;
  readonly secondaryLabels?: readonly EntitySecondaryLabel[];
  readonly verificationStatus?: VerificationStatus;
  readonly confidenceLevel?: ConfidenceLevel;
  readonly evidenceSource?: string;
  readonly evidenceRef?: string | null;
  readonly lastVerifiedCheckpoint?: number | null;
  readonly lastVerifiedAtIso?: string | null;
  readonly classificationReason?: string;
  readonly providerLabel?: string | null;
  readonly providerKind?: string | null;
  readonly balanceParts?: HolderBalanceParts | null;
  readonly isLockedVerified?: boolean;
  readonly isUnlockedControl?: boolean;
  readonly evidenceStale?: boolean;
  readonly poolDetails?: HolderPoolDetails | null;
  readonly treasuryDetails?: HolderTreasuryDetails | null;
  readonly lockDetails?: HolderLockDetails | null;
  readonly directObjectInfo?: HolderDirectObjectInfo | null;
  readonly exchangeName?: string | null;
}

export interface SupplyCategoryBreakdownRow {
  readonly category: SupplyCategory;
  readonly label: string;
  readonly addressCount: number;
  readonly addresses: string[];
  readonly balanceRaw: string;
  readonly balanceFormatted: number;
  /** Strictly `null` when total supply is unavailable. */
  readonly shareOfTotalSupplyPct: number | null;
  readonly shareOfObservedSamplePct: number;
  readonly verificationBreakdown: {
    readonly onchainVerifiedCount: number;
    readonly registryVerifiedCount: number;
    readonly providerLabelledCount: number;
    readonly heuristicCount: number;
    readonly unverifiedCount: number;
  };
}

export interface SupplyBreakdown {
  readonly denominatorBasis: 'total_supply' | 'observed_sample_only';
  readonly totalSupplyRaw: string | null;
  readonly totalSupplyFormatted: number | null;
  readonly circulatingSupplyRaw: string | null;
  readonly circulatingSupplyBasis: 'unavailable' | 'verified_excluded';
  readonly observedSupplyRaw: string;
  readonly observedSupplyFormatted: number;
  readonly classifiedSupplyRaw: string;
  readonly classifiedSupplyFormatted: number;
  readonly unclassifiedObservedRaw: string;
  readonly unclassifiedObservedFormatted: number;
  readonly unobservedRemainderRaw: string | null;
  readonly unobservedRemainderFormatted: number | null;
  readonly unknownAndUnattributedRaw: string | null;
  readonly unknownAndUnattributedFormatted: number | null;
  readonly coverageOfTotalSupplyPct: number | null;
  readonly classifiedPctOfTotalSupply: number | null;
  readonly classifiedPctOfObservedSample: number;
  readonly unexplainedPctOfTotalSupply: number | null;
  readonly isReconciled: boolean;
  readonly accountingAnomaly: boolean;
  readonly duplicateAddressesCollapsed: number;
  readonly attributionConfidence: 'HIGH' | 'MEDIUM' | 'LOW' | 'INSUFFICIENT';
  readonly attributionConfidenceReason: string;
  readonly categories: SupplyCategoryBreakdownRow[];
}

export interface LiveHolderAndLpReport {
  readonly live: boolean;
  readonly network: SuiNetwork;
  readonly coinType: string;
  readonly decimals: number;
  readonly supplyBasis: 'total_supply' | 'sample_only';
  readonly dataSource?: 'indexed_plus_graphql' | 'graphql_sample_only';
  readonly totalSupplyRaw: string;
  readonly totalSupplyFormatted: number;
  readonly indexedHolderCount?: number | null;
  readonly indexedTop10Pct?: number | null;
  readonly asOfCheckpoint?: number | null;
  readonly asOfTimestampIso?: string | null;
  readonly coverageOfTotalSupplyPct: number;
  /** Strictly true whenever supply is unknown OR `observedRaw < totalSupplyRaw` (even 99.999%!). */
  readonly isPartialSample: boolean;
  readonly sampledNonZeroHolders: number;
  readonly sampledTotalCoinsVisited: number;
  readonly sampledGini: number;
  readonly sampledHhi: number;
  readonly largestSampleSharePct: number;
  readonly deployerAddress: string | null;
  readonly deployerBalanceFormatted: number;
  readonly deployerSharedFunderCount: number;
  /** Direct creator holdings % of real supply (excluding pools/entities); 0 when supplyBasis='sample_only'. */
  readonly creatorDirectSupplyPct: number;
  /** Directional deployer-funded wallet holdings % (excluding pools/entities; heuristic); 0 when supplyBasis='sample_only'. */
  readonly deployerFundedSupplyPct: number;
  readonly duplicateAddressesCollapsed?: number;
  readonly supplyBreakdown?: SupplyBreakdown;
  readonly holders: SampledCoinHolder[];
  readonly liquiditySummary: {
    readonly poolCount: number;
    readonly totalLiquidityUsd: number;
    readonly totalVolume24hUsd: number;
    readonly topDex: string;
    readonly fdvUsd: number;
  };
  readonly concentrationReport: HolderConcentrationReport;
}

/** Minimum outbound SUI gas funding (0.02 SUI = 20,000,000 MIST) to defeat dust poisoning. */
export const MIN_DEPLOYER_SUI_FUNDING_MIST = 20_000_000n;
const MIN_RECIPIENT_SUI_RECEIPT_MIST = 10_000_000n;
const SUI_TYPE_NORM = '0x0000000000000000000000000000000000000000000000000000000000000002::sui::sui';
const DEX_OR_INFRA_FN_RE = /(swap|add_liquidity|remove_liquidity|create_pool|open_position|stake|unstake|claim|borrow|repay|deposit|withdraw|bridge|flash_loan|place_limit_order)/i;

const KNOWN_DEX_POOL_PACKAGES = new Set<string>([
  padSuiHex64('0x1eabed72c53feb3805120a081dc15963c204dc8d091542592abaf7a35689b2fb'), // Cetus CLMM
  padSuiHex64('0x2c8d603bc51326b8c13cef9dd07031a408a48dddb541963357661df5d3204809'), // DeepBook v3
  padSuiHex64('0x3492c874c1e3b3e2984e8c41b589e642d4d0a5d6459e5a9cfc2d52fd7c89c267'), // Bluefin Spot
  padSuiHex64('0x70285592c97965e811e0c6f98dccc3a9c2b4ad854b3594faab9597ada267b860'), // Momentum CLMM
  padSuiHex64('0x91bfbc386a41afcfd9b2533058d7e915a1d3829089cc268ff4333d54d6339ca1'), // Turbos CLMM
  padSuiHex64('0xefe170ec0be4d762196bedecd7a065816576198a6527c99282a2551aaa7da38c'), // Aftermath AMM
  padSuiHex64('0xba153169476e8c3114962261d1edc70de5ad9781b83cc617ecc8c192a191c00a'), // FlowX AMM
]);

const VERIFIED_LOCK_STRUCT_RE = /(::vesting::|::locker::|::timelock::|::linear_lock::|::cliff_lock::|::token_lock::)/i;
const VERIFIED_STAKING_STRUCT_RE = /(::staking::|::staking_pool::|::validator_set::|::rewards_pool::|::reward_distributor::)/i;
const VERIFIED_BRIDGE_STRUCT_RE = /(::bridge::|::token_bridge::|::escrow::)/i;

/** Evidence older than 24h for live holder snapshots or 90d for curated registries is flagged stale. */
export const STALE_LIVE_EVIDENCE_MS = 24 * 3_600_000;
export const STALE_REGISTRY_EVIDENCE_MS = 90 * 86_400_000;

/** BigInt-exact percentage (`raw * 10^(dp+2) / denom`) avoiding float loss above 2^53-1. */
export function bigIntSharePct(raw: bigint, denom: bigint, decimalsPlaces = 4): number {
  if (raw <= 0n || denom <= 0n) return 0;
  const scale = BigInt(10 ** (decimalsPlaces + 2));
  const scaled = (raw * scale) / denom;
  const pct = Number(scaled) / 10 ** decimalsPlaces;
  return Number.isFinite(pct) ? Math.min(100, Math.max(0, pct)) : 0;
}

function normCoinLower64(raw: string): string {
  const parts = raw.trim().split('::');
  if (parts.length !== 3) return raw.trim().toLowerCase();
  return `${padSuiHex64(parts[0]!)}::${parts[1]!.toLowerCase()}::${parts[2]!.toLowerCase()}`;
}

function rawToFloatSafe(raw: bigint, decimals: number): number {
  if (raw <= 0n) return 0;
  const d = Math.max(0, Math.min(18, decimals));
  const divisor = 10n ** BigInt(d);
  const whole = raw / divisor;
  const frac = raw % divisor;
  const fracStr = frac.toString().padStart(d, '0').slice(0, 4);
  const val = Number(`${whole.toString()}${d > 0 ? `.${fracStr}` : ''}`);
  return Number.isFinite(val) ? Number(val.toFixed(4)) : 0;
}

function checkStale(iso: string | null | undefined, thresholdMs: number, nowMs: number): boolean {
  if (!iso) return false;
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return false;
  return nowMs - parsed > thresholdMs;
}

function downgradeConfidence(c: ConfidenceLevel): ConfidenceLevel {
  if (c === 'HIGH') return 'MEDIUM';
  if (c === 'MEDIUM') return 'LOW';
  return c;
}

export interface DeployerTxLike {
  digest?: string;
  effects?: {
    status?: string;
    balanceChanges?: {
      nodes?: Array<{
        owner?: { address?: string };
        coinType?: { repr?: string };
        amount?: string;
      }>;
    };
  };
  kind?: {
    __typename?: string;
    commands?: {
      nodes?: Array<{
        __typename?: string;
        function?: {
          name?: string;
          module?: {
            name?: string;
            package?: { address?: string };
          };
        };
      }>;
    };
  };
}

export interface DeployerFundingLink {
  readonly txDigest: string;
  readonly assetType: string;
  readonly reason: string;
}

/**
 * Pure directional deployer funding extractor (exported for CDES negative/positive test matrix).
 * Rejects DEX swaps, liquidity seeding, bridges, staking, known infra, and <0.02 SUI dust.
 */
export function extractDirectionalDeployerFundingLinks(params: {
  deployerAddress: string;
  targetCoinType: string;
  txs: readonly DeployerTxLike[];
  poolAddresses?: ReadonlySet<string>;
}): Map<string, DeployerFundingLink> {
  const links = new Map<string, DeployerFundingLink>();
  const cleanDeployer = padSuiHex64(params.deployerAddress);
  const targetNorm = normCoinLower64(params.targetCoinType);
  const poolNorms = new Set<string>(
    Array.from(params.poolAddresses ?? []).map((p) => padSuiHex64(p)),
  );

  for (const tx of params.txs) {
    const digest = typeof tx?.digest === 'string' ? tx.digest.trim() : '';
    if (!digest) continue;
    if (tx.effects?.status && tx.effects.status.toUpperCase() !== 'SUCCESS') continue;

    // Exclude any tx calling DEX, liquidity, bridge, staking, claim, or known protocol packages
    const cmds = tx.kind?.commands?.nodes ?? [];
    const touchesInfraCall = cmds.some((cmd) => {
      if (cmd?.__typename && cmd.__typename !== 'MoveCallCommand') return false;
      const pkg = cmd?.function?.module?.package?.address;
      const fnName = cmd?.function?.name;
      if (pkg && isCommonInfraTypeOrAddress(pkg)) return true;
      if (typeof fnName === 'string' && DEX_OR_INFRA_FN_RE.test(fnName)) return true;
      return false;
    });
    if (touchesInfraCall) continue;

    const bcs = tx.effects?.balanceChanges?.nodes ?? [];
    let depSuiDelta = 0n;
    let depTokenDelta = 0n;
    for (const bc of bcs) {
      const addr = bc.owner?.address ? padSuiHex64(bc.owner.address) : '';
      if (addr !== cleanDeployer) continue;
      const ctNorm = bc.coinType?.repr ? normCoinLower64(bc.coinType.repr) : '';
      let amt = 0n;
      try {
        amt = BigInt(String(bc.amount ?? '0'));
      } catch {
        continue;
      }
      if (ctNorm === SUI_TYPE_NORM) depSuiDelta += amt;
      else if (ctNorm === targetNorm) depTokenDelta += amt;
    }

    const depSentGas = depSuiDelta <= -MIN_DEPLOYER_SUI_FUNDING_MIST;
    const depSentToken = depTokenDelta < 0n;
    if (!depSentGas && !depSentToken) continue;

    for (const bc of bcs) {
      const rawAddr = bc.owner?.address?.trim().toLowerCase() ?? '';
      if (!rawAddr || !/^0x[0-9a-f]{1,64}$/.test(rawAddr)) continue;
      const normAddr = padSuiHex64(rawAddr);
      if (normAddr === cleanDeployer || links.has(normAddr)) continue;
      if (poolNorms.has(normAddr) || isCommonInfraTypeOrAddress(normAddr)) continue;

      const ctNorm = bc.coinType?.repr ? normCoinLower64(bc.coinType.repr) : '';
      let amt = 0n;
      try {
        amt = BigInt(String(bc.amount ?? '0'));
      } catch {
        continue;
      }
      if (amt <= 0n) continue;

      if (depSentToken && ctNorm === targetNorm) {
        links.set(normAddr, {
          txDigest: digest,
          assetType: params.targetCoinType,
          reason: `Direct off-market token transfer from creator in tx ${digest.slice(0, 10)}…`,
        });
      } else if (depSentGas && ctNorm === SUI_TYPE_NORM && amt >= MIN_RECIPIENT_SUI_RECEIPT_MIST) {
        links.set(normAddr, {
          txDigest: digest,
          assetType: '0x2::sui::SUI',
          reason: `Direct SUI gas funding (>=0.01 SUI received) from creator in tx ${digest.slice(0, 10)}…`,
        });
      }
    }
  }
  return links;
}

export interface ClassifySupplyHolderInput {
  readonly address: string;
  readonly coinType?: string;
  readonly isDeployer: boolean;
  readonly isPool: boolean;
  readonly deployerKnown: boolean;
  readonly isLaunchpadFactory?: boolean;
  readonly fundingLink?: DeployerFundingLink | null;
  readonly coordinatedCluster?: boolean;
  readonly behaviourTag?: string | null;
  readonly shareOfTotalSupplyPct?: number | null;
  readonly verifiedPoolInfo?: VerifiedPoolEvidence | null;
  readonly directObjectInfo?: HolderDirectObjectInfo | null;
  readonly lockEvidence?: HolderLockDetails | null;
  readonly treasuryEvidence?: (HolderTreasuryDetails & { verified: boolean; label?: string; source?: string; ref?: string }) | null;
  readonly teamInsiderEvidence?: {
    readonly verified: boolean;
    readonly source: string;
    readonly ref?: string | null;
    readonly unlocked?: boolean;
    readonly reason: string;
  } | null;
  readonly burnEvidence?: { readonly verifiedInaccessible: boolean; readonly ref?: string | null } | null;
  readonly providerLabel?: string | null;
  readonly providerName?: string | null;
  readonly providerKind?: string | null;
  readonly providerSource?: string | null;
  readonly balanceParts?: HolderBalanceParts | null;
  readonly lastVerifiedCheckpoint?: number | null;
  readonly lastVerifiedAtIso?: string | null;
  readonly nowMs?: number;
}

export interface ClassifiedSupplyHolderResult {
  readonly label: WalletRelationshipLabel;
  readonly evidenceTier: WalletEvidenceTier;
  readonly explanation: WalletRelationshipExplanation;
  readonly entityLabel: string | null;
  readonly isVerifiedEntity: boolean;
  readonly isPoolNormalized: boolean;
  readonly primaryCategory: SupplyCategory;
  readonly secondaryLabels: EntitySecondaryLabel[];
  readonly verificationStatus: VerificationStatus;
  readonly confidenceLevel: ConfidenceLevel;
  readonly evidenceSource: string;
  readonly evidenceRef: string | null;
  readonly lastVerifiedCheckpoint: number | null;
  readonly lastVerifiedAtIso: string | null;
  readonly classificationReason: string;
  readonly isLockedVerified: boolean;
  readonly isUnlockedControl: boolean;
  readonly evidenceStale: boolean;
  readonly poolDetails: HolderPoolDetails | null;
  readonly treasuryDetails: HolderTreasuryDetails | null;
  readonly lockDetails: HolderLockDetails | null;
  readonly exchangeName: string | null;
}

function objectTypeMatchesCoin(objectType: string | null | undefined, coinType: string | undefined): boolean {
  if (!objectType || !coinType) return false;
  const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const normCt = normCoinLower64(coinType);
  const rawCt = coinType.trim().toLowerCase();
  const objLower = objectType.toLowerCase();
  // Enforce type-argument delimiter boundaries so `::deep::DEEP` never matches `::deep::DEEP_FAKE`
  const normRe = new RegExp(`(?:^|[<,\\s])${escaped(normCt)}(?:$|[>,\\s])`);
  const rawRe = new RegExp(`(?:^|[<,\\s])${escaped(rawCt)}(?:$|[>,\\s])`);
  return normRe.test(objLower) || rawRe.test(objLower);
}

/**
 * Rich 12-category evidence-based holder classifier (pure, deterministic, zero hallucination).
 * Never treats provider "locked"/"burn"/"LP" labels as verified on-chain facts.
 * Never treats common funding or proximity alone as proof of common ownership.
 */
export function classifySupplyHolder(input: ClassifySupplyHolderInput): ClassifiedSupplyHolderResult {
  const nowMs = input.nowMs ?? Date.now();
  const normAddr = padSuiHex64(input.address);
  const secondary: EntitySecondaryLabel[] = [];
  const obj = input.directObjectInfo ?? null;
  const provHint = classifyProviderLabelHint(input.providerLabel);

  // Add honest descriptive secondary labels from balance breakdown & object inspection
  if (obj?.isMoveObject) {
    secondary.push('MOVE_CONTRACT');
    if (obj.ownerKind === 'Immutable') secondary.push('IMMUTABLE_CONTRACT');
    if (obj.ownerKind === 'Shared') secondary.push('SHARED_OBJECT');
  } else if (obj?.sigScheme === 'MULTISIG') {
    secondary.push('MULTISIG_CONTROLLED');
  } else if (obj?.sigScheme === 'ED25519' || obj?.sigScheme === 'SECP256K1' || obj?.sigScheme === 'SECP256R1') {
    secondary.push('EOA_CONTROLLED');
  }
  if (input.balanceParts?.lp && input.balanceParts.lp > 0) secondary.push('HAS_LP_POSITION');
  if (input.balanceParts?.lending && input.balanceParts.lending > 0) secondary.push('HAS_LENDING_POSITION');
  if (input.balanceParts?.staking && input.balanceParts.staking > 0) secondary.push('HAS_STAKING_POSITION');

  const finalize = (res: Omit<ClassifiedSupplyHolderResult, 'secondaryLabels' | 'evidenceStale' | 'confidenceLevel' | 'lastVerifiedCheckpoint' | 'lastVerifiedAtIso' | 'isPoolNormalized'> & {
    isPoolNormalized?: boolean;
    extraSecondary?: EntitySecondaryLabel[];
    confidence: ConfidenceLevel;
    staleThresholdMs?: number;
  }): ClassifiedSupplyHolderResult => {
    const mergedSec = Array.from(new Set<EntitySecondaryLabel>([...secondary, ...(res.extraSecondary ?? [])]));
    const stale = checkStale(input.lastVerifiedAtIso, res.staleThresholdMs ?? STALE_LIVE_EVIDENCE_MS, nowMs);
    if (stale && !mergedSec.includes('STALE_EVIDENCE')) mergedSec.push('STALE_EVIDENCE');
    const finalConf = stale ? downgradeConfidence(res.confidence) : res.confidence;
    return {
      label: res.label,
      evidenceTier: res.evidenceTier,
      explanation: res.explanation,
      entityLabel: res.entityLabel,
      isVerifiedEntity: res.isVerifiedEntity,
      isPoolNormalized: res.isPoolNormalized ?? false,
      primaryCategory: res.primaryCategory,
      secondaryLabels: mergedSec,
      verificationStatus: res.verificationStatus,
      confidenceLevel: finalConf,
      evidenceSource: res.evidenceSource,
      evidenceRef: res.evidenceRef,
      lastVerifiedCheckpoint: input.lastVerifiedCheckpoint ?? null,
      lastVerifiedAtIso: input.lastVerifiedAtIso ?? null,
      classificationReason: stale
        ? `${res.classificationReason} (Evidence timestamp is stale — re-verify current state.)`
        : res.classificationReason,
      isLockedVerified: res.isLockedVerified,
      isUnlockedControl: res.isUnlockedControl,
      evidenceStale: stale,
      poolDetails: res.poolDetails,
      treasuryDetails: res.treasuryDetails,
      lockDetails: res.lockDetails,
      exchangeName: res.exchangeName,
    };
  };

  // 1. Verifiable Burn / Dead Address
  const burnCheck = isVerifiableBurnAddress(normAddr, {
    verifiedInaccessible: input.burnEvidence?.verifiedInaccessible,
    ownerKind: obj?.ownerKind,
  });
  if (burnCheck.verified) {
    return finalize({
      label: 'VERIFIED_ENTITY',
      evidenceTier: 'DIRECTLY_VERIFIED',
      entityLabel: 'Verified Burn / Dead Address',
      isVerifiedEntity: true,
      isPoolNormalized: false,
      primaryCategory: 'BURN_DEAD_ADDRESS',
      extraSecondary: ['IMMUTABLE_CONTRACT'],
      verificationStatus: 'ONCHAIN_VERIFIED',
      confidence: 'HIGH',
      evidenceSource: 'On-Chain Inaccessibility Proof',
      evidenceRef: input.burnEvidence?.ref ?? burnCheck.ref,
      classificationReason: burnCheck.reason,
      isLockedVerified: false,
      isUnlockedControl: false,
      poolDetails: null,
      treasuryDetails: null,
      lockDetails: null,
      exchangeName: null,
      explanation: {
        label: 'VERIFIED_ENTITY',
        evidenceTier: 'DIRECTLY_VERIFIED',
        reasonSummary: burnCheck.reason,
        evidenceTxDigest: null,
        assetType: input.coinType ?? null,
        caveat: 'Only addresses with verifiable inaccessibility count as burned supply.',
      },
    });
  }

  // 2. Verified DEX Liquidity Pool (confirmed via directPools Move struct OR verified pool registry matching coinType)
  const objTypePkg = obj?.objectType ? padSuiHex64(obj.objectType.split('<')[0]!.split('::')[0]!) : '';
  const isDirectPoolMoveStruct = Boolean(
    obj?.isMoveObject &&
    obj.objectType &&
    KNOWN_DEX_POOL_PACKAGES.has(objTypePkg) &&
    /::pool::Pool</i.test(obj.objectType) &&
    (!input.coinType || objectTypeMatchesCoin(obj.objectType, input.coinType)),
  );
  const unverifiedPoolProbedAndRejected = Boolean(
    input.verifiedPoolInfo &&
    !input.verifiedPoolInfo.verifiedOnChain &&
    obj !== null &&
    !isDirectPoolMoveStruct,
  );
  if ((input.verifiedPoolInfo && !unverifiedPoolProbedAndRejected) || isDirectPoolMoveStruct) {
    const p = input.verifiedPoolInfo;
    const onChainVerified = Boolean(p?.verifiedOnChain || isDirectPoolMoveStruct);
    const dexLabel = p?.dex ?? lookupKnownSuiEntity(objTypePkg)?.label ?? 'Verified DEX Pool';
    const lpCount = p?.lpPositionCount ?? null;
    const singleLpWarn = lpCount !== null && lpCount <= 1;
    const withdrawalNote = p?.isPaused
      ? 'Pool is PAUSED on-chain — swaps/withdrawals may be restricted.'
      : singleLpWarn
        ? `Only ${lpCount} LP position controls this pool — verify withdrawal privileges separately.`
        : onChainVerified
          ? 'Actual pool liquidity, LP distribution, and withdrawal privileges are assessed separately from holder concentration.'
          : 'Matched third-party DEX pair listing only — on-chain pool struct & LP privileges not yet verified.';
    return finalize({
      label: 'PROTOCOL_POOL_INFRA',
      evidenceTier: onChainVerified ? 'DIRECTLY_VERIFIED' : 'STRONG_HEURISTIC',
      entityLabel: `${dexLabel} Pool`,
      isVerifiedEntity: onChainVerified,
      isPoolNormalized: true,
      primaryCategory: 'DEX_LIQUIDITY_POOL',
      extraSecondary: [onChainVerified ? 'LP_POOL_ONCHAIN_VERIFIED' : 'LP_POOL_REGISTRY_VERIFIED', 'COMMON_INFRA'],
      verificationStatus: onChainVerified ? 'ONCHAIN_VERIFIED' : 'PROVIDER_LABELLED',
      confidence: onChainVerified ? 'HIGH' : 'LOW',
      evidenceSource: onChainVerified ? 'Sui GraphQL (Verified Pool Object)' : 'DexScreener Pair Listing (Unverified On-Chain)',
      evidenceRef: p?.poolId ?? normAddr,
      classificationReason: onChainVerified
        ? `Confirmed on-chain ${dexLabel} pool Move object holding ${input.coinType ? 'matching coinType' : 'liquidity'} reserves.`
        : `Matched third-party ${dexLabel} pair address; on-chain Move pool object verification pending.`,
      isLockedVerified: false,
      isUnlockedControl: false,
      poolDetails: {
        dex: dexLabel,
        poolId: p?.poolId ?? normAddr,
        lpPositionCount: lpCount,
        quoteReserveUsd: p?.quoteReserveUsd ?? null,
        isPaused: Boolean(p?.isPaused),
        verifiedOnChain: onChainVerified,
        withdrawalNote,
      },
      treasuryDetails: null,
      lockDetails: null,
      exchangeName: null,
      explanation: {
        label: 'PROTOCOL_POOL_INFRA',
        evidenceTier: onChainVerified ? 'DIRECTLY_VERIFIED' : 'STRONG_HEURISTIC',
        reasonSummary: `${dexLabel} liquidity pool (${onChainVerified ? 'on-chain Move pool object' : 'unverified pair listing'}).`,
        evidenceTxDigest: null,
        assetType: input.coinType ?? null,
        caveat: withdrawalNote,
      },
    });
  }

  // 3. Verified Lock / Vesting Contract (NEVER accepts provider label alone!)
  const isVerifiedLockStruct = Boolean(
    obj?.isMoveObject &&
    obj.objectType &&
    VERIFIED_LOCK_STRUCT_RE.test(obj.objectType) &&
    (!input.coinType || objectTypeMatchesCoin(obj.objectType, input.coinType)),
  );
  if (input.lockEvidence?.verified === true || isVerifiedLockStruct) {
    const l = input.lockEvidence;
    const hasVerifiedSchedule = Boolean(l?.unlockSchedule);
    const hasAdminPriv = Boolean(l?.adminPrivileges && !/none|immutable/i.test(l.adminPrivileges));
    return finalize({
      label: 'VERIFIED_ENTITY',
      evidenceTier: 'DIRECTLY_VERIFIED',
      entityLabel: l?.mechanism ? `Lock: ${l.mechanism}` : 'On-Chain Lock / Vesting Contract',
      isVerifiedEntity: true,
      isPoolNormalized: false,
      primaryCategory: 'LOCKED_VESTING_CONTRACT',
      extraSecondary: [
        hasVerifiedSchedule ? 'UNLOCK_SCHEDULE_VERIFIED' : 'UNLOCK_SCHEDULE_UNVERIFIED',
        ...(hasAdminPriv ? ['ADMIN_WITHDRAWABLE' as const] : []),
      ],
      verificationStatus: 'ONCHAIN_VERIFIED',
      confidence: l?.verified && hasVerifiedSchedule ? 'HIGH' : 'MEDIUM',
      evidenceSource: l?.verified ? 'On-Chain Lock / Vesting Verification' : 'Sui GraphQL (Move Lock Object)',
      evidenceRef: obj?.objectType ?? normAddr,
      classificationReason:
        l?.note ??
        `Move contract object (${obj?.objectType?.split('::').slice(-2).join('::') ?? 'lock'}) detected on-chain. Unlock schedule and admin override privileges must still be reviewed.`,
      isLockedVerified: Boolean(l?.verified || isVerifiedLockStruct),
      isUnlockedControl: hasAdminPriv,
      poolDetails: null,
      treasuryDetails: null,
      lockDetails: l ?? {
        verified: true,
        mechanism: obj?.objectType?.split('::').slice(-2).join('::') ?? null,
        beneficiary: null,
        unlockSchedule: null,
        adminPrivileges: 'Not verified — inspect contract bytecode for admin/cancel functions.',
        note: 'Move vesting/lock object confirmed on-chain; unlock schedule details unavailable from generic object header.',
      },
      exchangeName: null,
      explanation: {
        label: 'VERIFIED_ENTITY',
        evidenceTier: 'DIRECTLY_VERIFIED',
        reasonSummary: l?.mechanism ? `Verified lock/vesting contract (${l.mechanism}).` : 'Verified on-chain lock/vesting Move object.',
        evidenceTxDigest: null,
        assetType: input.coinType ?? null,
        caveat: l?.adminPrivileges ? `Admin privileges: ${l.adminPrivileges}` : 'Review unlock schedule and admin cancel/upgrade rights separately.',
      },
    });
  }

  // Lookup curated entity registry (honors coinType scoping when present)
  const ent = lookupKnownSuiEntity(normAddr, { coinType: input.coinType });
  const entCategory = ent ? (ent.primaryCategory ?? mapEntityKindToSupplyCategory(ent.kind)) : null;

  // 4. Verified Bridge Escrow
  if (
    entCategory === 'BRIDGE_ESCROW' ||
    (obj?.isMoveObject && obj.objectType && VERIFIED_BRIDGE_STRUCT_RE.test(obj.objectType))
  ) {
    return finalize({
      label: 'PROTOCOL_POOL_INFRA',
      evidenceTier: 'DIRECTLY_VERIFIED',
      entityLabel: ent?.label ?? 'Bridge Escrow Contract',
      isVerifiedEntity: true,
      isPoolNormalized: true,
      primaryCategory: 'BRIDGE_ESCROW',
      extraSecondary: [...(ent?.secondaryLabels ?? ['COMMON_INFRA'])],
      verificationStatus: ent ? 'REGISTRY_VERIFIED' : 'ONCHAIN_VERIFIED',
      confidence: 'HIGH',
      evidenceSource: ent?.evidenceSource ?? 'Sui GraphQL (Move Bridge Object)',
      evidenceRef: ent?.evidenceRef ?? obj?.objectType ?? normAddr,
      classificationReason: ent?.explanation ?? 'Verified bridge escrow contract holding cross-chain assets separate from individual holder concentration.',
      isLockedVerified: false,
      isUnlockedControl: false,
      poolDetails: null,
      treasuryDetails: null,
      lockDetails: null,
      exchangeName: null,
      explanation: {
        label: 'PROTOCOL_POOL_INFRA',
        evidenceTier: 'DIRECTLY_VERIFIED',
        reasonSummary: ent?.label ? `Verified bridge escrow: ${ent.label}` : 'Verified bridge escrow Move contract.',
        evidenceTxDigest: null,
        assetType: input.coinType ?? null,
        caveat: 'Bridged assets are kept separate from individual holder concentration; bridge security is a separate risk.',
      },
    });
  }

  // 5. Verified Staking / Reward Contract
  if (
    entCategory === 'STAKING_REWARD_CONTRACT' ||
    (obj?.isMoveObject && obj.objectType && VERIFIED_STAKING_STRUCT_RE.test(obj.objectType))
  ) {
    return finalize({
      label: 'PROTOCOL_POOL_INFRA',
      evidenceTier: 'DIRECTLY_VERIFIED',
      entityLabel: ent?.label ?? 'Staking / Reward Contract',
      isVerifiedEntity: true,
      isPoolNormalized: true,
      primaryCategory: 'STAKING_REWARD_CONTRACT',
      extraSecondary: [...(ent?.secondaryLabels ?? ['COMMON_INFRA'])],
      verificationStatus: ent ? 'REGISTRY_VERIFIED' : 'ONCHAIN_VERIFIED',
      confidence: 'HIGH',
      evidenceSource: ent?.evidenceSource ?? 'Sui GraphQL (Move Staking Object)',
      evidenceRef: ent?.evidenceRef ?? obj?.objectType ?? normAddr,
      classificationReason: ent?.explanation ?? 'On-chain staking or reward distribution contract.',
      isLockedVerified: false,
      isUnlockedControl: false,
      poolDetails: null,
      treasuryDetails: null,
      lockDetails: null,
      exchangeName: null,
      explanation: {
        label: 'PROTOCOL_POOL_INFRA',
        evidenceTier: 'DIRECTLY_VERIFIED',
        reasonSummary: ent?.label ? `Staking/reward contract: ${ent.label}` : 'On-chain staking/reward Move contract.',
        evidenceTxDigest: null,
        assetType: input.coinType ?? null,
        caveat: 'Separate from individual ownership; inspect reward emission & unstake rules separately.',
      },
    });
  }

  // 6. Verified Protocol Treasury (explicit authority & spending risk caveat!)
  if (entCategory === 'PROTOCOL_TREASURY' || input.treasuryEvidence?.verified === true) {
    const tr = input.treasuryEvidence;
    const tDetails: HolderTreasuryDetails = tr
      ? {
          spendable: tr.spendable,
          controller: tr.controller,
          multisigVerified: tr.multisigVerified,
          note: tr.note,
        }
      : {
          spendable: null,
          controller: ent?.label ?? null,
          multisigVerified: obj?.sigScheme === 'MULTISIG' ? true : null,
          note: 'Curated treasury address — spending authority, signer threshold, and governance restrictions are NOT automatically proven safe and must be verified on-chain.',
        };
    return finalize({
      label: 'VERIFIED_ENTITY',
      evidenceTier: 'DIRECTLY_VERIFIED',
      entityLabel: tr?.label ?? ent?.label ?? 'Protocol Treasury',
      isVerifiedEntity: true,
      isPoolNormalized: false,
      primaryCategory: 'PROTOCOL_TREASURY',
      extraSecondary: [
        ...(ent?.secondaryLabels ?? []),
        ...(tDetails.multisigVerified === true ? ['MULTISIG_CONTROLLED' as const] : ['TREASURY_SPENDABLE_UNVERIFIED' as const]),
      ],
      verificationStatus: tr?.verified ? 'ONCHAIN_VERIFIED' : 'REGISTRY_VERIFIED',
      confidence: tr?.verified ? 'HIGH' : 'MEDIUM',
      evidenceSource: tr?.source ?? ent?.evidenceSource ?? 'GLACIER Entity Registry',
      evidenceRef: tr?.ref ?? ent?.evidenceRef ?? normAddr,
      staleThresholdMs: tr?.verified ? STALE_LIVE_EVIDENCE_MS : STALE_REGISTRY_EVIDENCE_MS,
      classificationReason: ent?.explanation ?? tDetails.note,
      isLockedVerified: false,
      isUnlockedControl: tDetails.spendable === true && tDetails.multisigVerified !== true,
      poolDetails: null,
      treasuryDetails: tDetails,
      lockDetails: null,
      exchangeName: null,
      explanation: {
        label: 'VERIFIED_ENTITY',
        evidenceTier: 'DIRECTLY_VERIFIED',
        reasonSummary: `Verified protocol treasury: ${tr?.label ?? ent?.label ?? normAddr.slice(0, 10)}`,
        evidenceTxDigest: null,
        assetType: input.coinType ?? null,
        caveat: tDetails.note,
      },
    });
  }

  // 7. Verified Protocol / System Contract (or legacy `isPool: true` with verified registry entry)
  if (ent && ent.isCommonInfra) {
    return finalize({
      label: 'PROTOCOL_POOL_INFRA',
      evidenceTier: 'DIRECTLY_VERIFIED',
      entityLabel: ent.label,
      isVerifiedEntity: true,
      isPoolNormalized: true,
      primaryCategory: 'PROTOCOL_SYSTEM_CONTRACT',
      extraSecondary: [...(ent.secondaryLabels ?? ['COMMON_INFRA'])],
      verificationStatus: 'REGISTRY_VERIFIED',
      confidence: 'HIGH',
      evidenceSource: ent.evidenceSource ?? 'GLACIER Entity Registry',
      evidenceRef: ent.evidenceRef ?? normAddr,
      staleThresholdMs: STALE_REGISTRY_EVIDENCE_MS,
      classificationReason: ent.explanation ?? `Known protocol infrastructure: ${ent.label}`,
      isLockedVerified: false,
      isUnlockedControl: false,
      poolDetails: null,
      treasuryDetails: null,
      lockDetails: null,
      exchangeName: null,
      explanation: {
        label: 'PROTOCOL_POOL_INFRA',
        evidenceTier: 'DIRECTLY_VERIFIED',
        reasonSummary: `Known protocol infrastructure: ${ent.label}`,
        evidenceTxDigest: null,
        assetType: input.coinType ?? null,
        caveat: 'Common infrastructure is excluded from insider clustering.',
      },
    });
  }
  if (input.isPool && !unverifiedPoolProbedAndRejected) {
    // Callers that set `isPool: true` without passing `verifiedPoolInfo` (e.g. legacy test fixtures or dexMarket pairAddress fallback)
    return finalize({
      label: 'PROTOCOL_POOL_INFRA',
      evidenceTier: 'DIRECTLY_VERIFIED',
      entityLabel: 'DEX Pool / Vault',
      isVerifiedEntity: false,
      isPoolNormalized: true,
      primaryCategory: 'DEX_LIQUIDITY_POOL',
      extraSecondary: ['LP_POOL_REGISTRY_VERIFIED', 'COMMON_INFRA'],
      verificationStatus: 'REGISTRY_VERIFIED',
      confidence: 'MEDIUM',
      evidenceSource: 'DEX Pool Address Match',
      evidenceRef: normAddr,
      classificationReason: 'Address matched a listed DEX pool address; verify Move pool struct & withdrawal rights on-chain.',
      isLockedVerified: false,
      isUnlockedControl: false,
      poolDetails: {
        dex: 'DEX Pool',
        poolId: normAddr,
        lpPositionCount: null,
        quoteReserveUsd: null,
        isPaused: false,
        verifiedOnChain: false,
        withdrawalNote: 'Matched by pool address only; verify on-chain pool object and LP privileges.',
      },
      treasuryDetails: null,
      lockDetails: null,
      exchangeName: null,
      explanation: {
        label: 'PROTOCOL_POOL_INFRA',
        evidenceTier: 'DIRECTLY_VERIFIED',
        reasonSummary: 'Known AMM pool vault or protocol address.',
        evidenceTxDigest: null,
        assetType: input.coinType ?? null,
        caveat: 'Common infrastructure is excluded from insider clustering; verify LP ownership separately.',
      },
    });
  }

  // 8. Verified or Provider-Labelled Centralized Exchange Custody
  if (entCategory === 'CEX_CUSTODY' || provHint?.category === 'CEX_CUSTODY') {
    const isRegistry = entCategory === 'CEX_CUSTODY';
    const labelText = ent?.label ?? input.providerLabel ?? 'Exchange Custody';
    const sourceText = ent?.evidenceSource ?? input.providerSource ?? 'Indexer Provider Label';
    return finalize({
      label: 'VERIFIED_ENTITY',
      evidenceTier: isRegistry ? 'DIRECTLY_VERIFIED' : 'STRONG_HEURISTIC',
      entityLabel: labelText,
      isVerifiedEntity: isRegistry,
      isPoolNormalized: false,
      primaryCategory: 'CEX_CUSTODY',
      extraSecondary: [...(ent?.secondaryLabels ?? []), ...(provHint?.secondaryLabels ?? [])],
      verificationStatus: isRegistry ? 'REGISTRY_VERIFIED' : 'PROVIDER_LABELLED',
      confidence: isRegistry ? 'HIGH' : 'MEDIUM',
      evidenceSource: sourceText,
      evidenceRef: ent?.evidenceRef ?? normAddr,
      staleThresholdMs: isRegistry ? STALE_REGISTRY_EVIDENCE_MS : STALE_LIVE_EVIDENCE_MS,
      classificationReason:
        ent?.explanation ??
        provHint?.explanation ??
        `Exchange custody label "${labelText}" from ${sourceText}. Represents pooled exchange custody, not one individual's ownership.`,
      isLockedVerified: false,
      isUnlockedControl: false,
      poolDetails: null,
      treasuryDetails: null,
      lockDetails: null,
      exchangeName: provHint?.exchangeName ?? labelText.split(' ')[0] ?? null,
      explanation: {
        label: 'VERIFIED_ENTITY',
        evidenceTier: isRegistry ? 'DIRECTLY_VERIFIED' : 'STRONG_HEURISTIC',
        reasonSummary: `${isRegistry ? 'Verified' : 'Provider-labelled'} exchange custody: ${labelText} (${sourceText}).`,
        evidenceTxDigest: null,
        assetType: input.coinType ?? null,
        caveat: 'Exchange wallets hold pooled customer balances — Glacier does not know individual customer ownership.',
      },
    });
  }

  // 9. Verified Deployer / Creator
  if (input.isDeployer && !input.isLaunchpadFactory) {
    return finalize({
      label: 'CREATOR_PUBLISHER',
      evidenceTier: 'DIRECTLY_VERIFIED',
      entityLabel: null,
      isVerifiedEntity: false,
      primaryCategory: 'DEPLOYER_CREATOR',
      verificationStatus: 'ONCHAIN_VERIFIED',
      confidence: 'HIGH',
      evidenceSource: 'On-Chain Package Publish / Cap Owner',
      evidenceRef: normAddr,
      classificationReason: 'On-chain publisher or active cap owner for this coin package (unlocked unless a verified lock contract is proven separately).',
      isLockedVerified: false,
      isUnlockedControl: true,
      poolDetails: null,
      treasuryDetails: null,
      lockDetails: null,
      exchangeName: null,
      explanation: {
        label: 'CREATOR_PUBLISHER',
        evidenceTier: 'DIRECTLY_VERIFIED',
        reasonSummary: 'On-chain publisher or active cap owner for this coin package.',
        evidenceTxDigest: null,
        assetType: input.coinType ?? null,
        caveat: 'Verify whether creator balance is disclosed, earmarked, or subject to an off-chain lock; unlocked large creator holdings carry concentration risk.',
      },
    });
  }

  // 10. Verified Team / Insider (explicit on-chain/registry evidence — NOT funding heuristic alone!)
  if (input.teamInsiderEvidence?.verified) {
    const ti = input.teamInsiderEvidence;
    return finalize({
      label: 'CREATOR_PUBLISHER',
      evidenceTier: 'DIRECTLY_VERIFIED',
      entityLabel: 'Verified Team / Insider',
      isVerifiedEntity: false,
      primaryCategory: 'TEAM_INSIDER',
      verificationStatus: 'REGISTRY_VERIFIED',
      confidence: 'HIGH',
      evidenceSource: ti.source,
      evidenceRef: ti.ref ?? normAddr,
      classificationReason: ti.reason,
      isLockedVerified: false,
      isUnlockedControl: ti.unlocked !== false,
      poolDetails: null,
      treasuryDetails: null,
      lockDetails: null,
      exchangeName: null,
      explanation: {
        label: 'CREATOR_PUBLISHER',
        evidenceTier: 'DIRECTLY_VERIFIED',
        reasonSummary: ti.reason,
        evidenceTxDigest: null,
        assetType: input.coinType ?? null,
        caveat: 'Verified team/insider allocation; unlocked share contributes to insider concentration review.',
      },
    });
  }

  // 11. Heuristic Deployer-Funded Wallet (stays UNKNOWN_UNVERIFIED primary category! Common funding != proven common ownership)
  if (input.fundingLink) {
    return finalize({
      label: 'DEPLOYER_FUNDED',
      evidenceTier: 'STRONG_HEURISTIC',
      entityLabel: null,
      isVerifiedEntity: false,
      primaryCategory: 'UNKNOWN_UNVERIFIED',
      extraSecondary: ['DEPLOYER_FUNDED_HEURISTIC'],
      verificationStatus: 'HEURISTIC_INFERRED',
      confidence: 'LOW',
      evidenceSource: 'On-Chain Deployer Funding Lineage',
      evidenceRef: input.fundingLink.txDigest,
      classificationReason: `${input.fundingLink.reason} Common funding alone does NOT prove common ownership.`,
      isLockedVerified: false,
      isUnlockedControl: false,
      poolDetails: null,
      treasuryDetails: null,
      lockDetails: null,
      exchangeName: null,
      explanation: {
        label: 'DEPLOYER_FUNDED',
        evidenceTier: 'STRONG_HEURISTIC',
        reasonSummary: input.fundingLink.reason,
        evidenceTxDigest: input.fundingLink.txDigest,
        assetType: input.fundingLink.assetType,
        caveat: 'Heuristic funding/transfer link; does not prove single-person ownership or control.',
      },
    });
  }

  // 12. Coordinated Cluster Candidate / Behaviourally Similar (heuristics never prove ownership!)
  if (input.coordinatedCluster) {
    return finalize({
      label: 'COORDINATED_CLUSTER_CANDIDATE',
      evidenceTier: 'STRONG_HEURISTIC',
      entityLabel: null,
      isVerifiedEntity: false,
      primaryCategory: 'UNKNOWN_UNVERIFIED',
      extraSecondary: ['COORDINATED_CLUSTER_HEURISTIC'],
      verificationStatus: 'HEURISTIC_INFERRED',
      confidence: 'LOW',
      evidenceSource: 'Heuristic Funding Pattern',
      evidenceRef: null,
      classificationReason: 'Shares a non-infrastructure funding pattern with another holder; not verified common ownership.',
      isLockedVerified: false,
      isUnlockedControl: false,
      poolDetails: null,
      treasuryDetails: null,
      lockDetails: null,
      exchangeName: null,
      explanation: {
        label: 'COORDINATED_CLUSTER_CANDIDATE',
        evidenceTier: 'STRONG_HEURISTIC',
        reasonSummary: 'Shares a non-infrastructure funding pattern with another holder.',
        evidenceTxDigest: null,
        assetType: null,
        caveat: 'Heuristic candidate only — never treated as verified common ownership.',
      },
    });
  }

  if (input.behaviourTag) {
    return finalize({
      label: 'BEHAVIOURALLY_SIMILAR',
      evidenceTier: 'CONTEXTUAL_WEAK',
      entityLabel: null,
      isVerifiedEntity: false,
      primaryCategory: 'UNKNOWN_UNVERIFIED',
      verificationStatus: 'HEURISTIC_INFERRED',
      confidence: 'LOW',
      evidenceSource: 'Behavioral Heuristic',
      evidenceRef: null,
      classificationReason: `Behavioral profile: ${input.behaviourTag}. Similar behavior alone never links wallets into an ownership cluster.`,
      isLockedVerified: false,
      isUnlockedControl: false,
      poolDetails: null,
      treasuryDetails: null,
      lockDetails: null,
      exchangeName: null,
      explanation: {
        label: 'BEHAVIOURALLY_SIMILAR',
        evidenceTier: 'CONTEXTUAL_WEAK',
        reasonSummary: `Behavioral profile: ${input.behaviourTag}`,
        evidenceTxDigest: null,
        assetType: null,
        caveat: 'Similar behavior alone never links wallets into an ownership cluster.',
      },
    });
  }

  // Unverified provider tag ("locked" / "vesting" / "LP" / "burn") MUST remain UNKNOWN_UNVERIFIED!
  if (provHint && provHint.category === 'UNKNOWN_UNVERIFIED') {
    return finalize({
      label: 'UNKNOWN_UNATTRIBUTED',
      evidenceTier: 'INCONCLUSIVE',
      entityLabel: null,
      isVerifiedEntity: false,
      primaryCategory: 'UNKNOWN_UNVERIFIED',
      extraSecondary: provHint.secondaryLabels,
      verificationStatus: 'UNVERIFIED',
      confidence: 'NONE',
      evidenceSource: input.providerSource ?? 'Indexer Provider Label (Unverified Claim)',
      evidenceRef: normAddr,
      classificationReason: provHint.explanation,
      isLockedVerified: false,
      isUnlockedControl: false,
      poolDetails: null,
      treasuryDetails: null,
      lockDetails: provHint.secondaryLabels.includes('PROVIDER_TAG_LOCKED_UNVERIFIED')
        ? {
            verified: false,
            mechanism: null,
            beneficiary: null,
            unlockSchedule: null,
            adminPrivileges: null,
            note: provHint.explanation,
          }
        : null,
      exchangeName: null,
      explanation: {
        label: 'UNKNOWN_UNATTRIBUTED',
        evidenceTier: 'INCONCLUSIVE',
        reasonSummary: provHint.explanation,
        evidenceTxDigest: null,
        assetType: input.coinType ?? null,
        caveat: 'Unverified provider label — Glacier does not assume it is locked, burned, safe, or malicious.',
      },
    });
  }

  // Unattributed Move contract (neither matched pool, lock, bridge, staking, nor known entity)
  if (obj?.isMoveObject) {
    const shortType = obj.objectType?.split('::').slice(-2).join('::') ?? 'Move Object';
    return finalize({
      label: 'UNKNOWN_UNATTRIBUTED',
      evidenceTier: 'INCONCLUSIVE',
      entityLabel: `Unverified Contract (${shortType})`,
      isVerifiedEntity: false,
      primaryCategory: 'UNKNOWN_UNVERIFIED',
      verificationStatus: 'UNVERIFIED',
      confidence: 'LOW',
      evidenceSource: 'Sui GraphQL (Unclassified Move Object)',
      evidenceRef: obj.objectType ?? normAddr,
      classificationReason: `On-chain Move object (${shortType}, ${obj.ownerKind ?? 'Object'}) — contract purpose is not in GLACIER's verified registries.`,
      isLockedVerified: false,
      isUnlockedControl: false,
      poolDetails: null,
      treasuryDetails: null,
      lockDetails: null,
      exchangeName: null,
      explanation: {
        label: 'UNKNOWN_UNATTRIBUTED',
        evidenceTier: 'INCONCLUSIVE',
        reasonSummary: `Unclassified Move object (${shortType}).`,
        evidenceTxDigest: null,
        assetType: input.coinType ?? null,
        caveat: 'Not silently treated as safe, LP, treasury, or malicious.',
      },
    });
  }

  // Unknown creator / launchpad factory -> UNKNOWN_UNVERIFIED
  if (!input.deployerKnown || input.isLaunchpadFactory) {
    return finalize({
      label: 'UNKNOWN_UNATTRIBUTED',
      evidenceTier: 'INCONCLUSIVE',
      entityLabel: null,
      isVerifiedEntity: false,
      primaryCategory: 'UNKNOWN_UNVERIFIED',
      verificationStatus: 'UNVERIFIED',
      confidence: 'NONE',
      evidenceSource: 'None (Unattributed)',
      evidenceRef: null,
      classificationReason: input.isLaunchpadFactory
        ? 'Published via launchpad factory — individual creator funding lineage and holder entity identity unavailable.'
        : 'Creator address unavailable and no verified entity label found — holder identity unknown.',
      isLockedVerified: false,
      isUnlockedControl: false,
      poolDetails: null,
      treasuryDetails: null,
      lockDetails: null,
      exchangeName: null,
      explanation: {
        label: 'UNKNOWN_UNATTRIBUTED',
        evidenceTier: 'INCONCLUSIVE',
        reasonSummary: input.isLaunchpadFactory
          ? 'Published via launchpad factory — individual creator funding lineage unavailable.'
          : 'Creator address unavailable — funding lineage not evaluated.',
        evidenceTxDigest: null,
        assetType: null,
        caveat: 'Insufficient evidence to classify this address as safe, dangerous, LP, treasury, or individual.',
      },
    });
  }

  // Unlabeled address with NO verified entity, object, pool, lock, burn, or provider label
  // stays honestly UNKNOWN_UNVERIFIED regardless of balance size. Never silently brand
  // an unlabelled wallet (<5% or >=5%) as an Individual / Public Holder (could be CEX, vault,
  // treasury, or team wallet when labels are missing or unindexed).
  const hasKnownTotal = typeof input.shareOfTotalSupplyPct === 'number' && Number.isFinite(input.shareOfTotalSupplyPct);
  return finalize({
    label: 'INDEPENDENT_HOLDER',
    evidenceTier: 'INCONCLUSIVE',
    entityLabel: null,
    isVerifiedEntity: false,
    primaryCategory: 'UNKNOWN_UNVERIFIED',
    verificationStatus: 'UNVERIFIED',
    confidence: 'NONE',
    evidenceSource:
      hasKnownTotal && (input.shareOfTotalSupplyPct ?? 0) >= 5
        ? 'On-Chain Balance Only (Unattributed Large Holder)'
        : 'On-Chain Balance & Bounded Creator Lineage Check',
    evidenceRef: null,
    classificationReason: hasKnownTotal
      ? `Unlabeled address holds ${input.shareOfTotalSupplyPct!.toFixed(2)}% of total supply. No verified entity label, Move contract proof, or direct link in creator's oldest 15 outbound txs — beneficial owner remains unverified.`
      : 'No verified entity label, Move contract proof, or direct SUI gas / off-market token transfer found in creator oldest 15 outbound txs — beneficial owner remains unverified.',
    isLockedVerified: false,
    isUnlockedControl: false,
    poolDetails: null,
    treasuryDetails: null,
    lockDetails: null,
    exchangeName: null,
    explanation: {
      label: 'INDEPENDENT_HOLDER',
      evidenceTier: 'INCONCLUSIVE',
      reasonSummary: 'No verified entity label or direct deployer funding link in oldest 15 creator outbound txs; beneficial entity remains unverified.',
      evidenceTxDigest: null,
      assetType: null,
      caveat: 'Unlabeled addresses could be exchange custody, treasury, institutional MPC, vesting wallet, or individual holders — bounded to oldest 15 creator outbound txs.',
    },
  });
}

/**
 * Backwards-compatible pure CDES 8-label classifier wrapper (exported for existing tests).
 */
export function classifyHolderRelationship(input: {
  address: string;
  isDeployer: boolean;
  isPool: boolean;
  deployerKnown: boolean;
  isLaunchpadFactory?: boolean;
  fundingLink?: DeployerFundingLink | null;
  coordinatedCluster?: boolean;
  behaviourTag?: string | null;
}): {
  label: WalletRelationshipLabel;
  evidenceTier: WalletEvidenceTier;
  explanation: WalletRelationshipExplanation;
  entityLabel: string | null;
  isVerifiedEntity: boolean;
  primaryCategory: SupplyCategory;
  verificationStatus: VerificationStatus;
  confidenceLevel: ConfidenceLevel;
} {
  const res = classifySupplyHolder(input);
  return {
    label: res.label,
    evidenceTier: res.evidenceTier,
    explanation: res.explanation,
    entityLabel: res.entityLabel,
    isVerifiedEntity: res.isVerifiedEntity,
    primaryCategory: res.primaryCategory,
    verificationStatus: res.verificationStatus,
    confidenceLevel: res.confidenceLevel,
  };
}

/**
 * Reconciles observed holder rows into the 12 mutually exclusive primary supply categories
 * using exact `BigInt` math and canonical 64-hex deduplication (zero double counting!).
 */
export function reconcileSupplyBreakdown(params: {
  holders: readonly SampledCoinHolder[];
  totalSupplyRaw: bigint;
  decimals: number;
  circulatingSupplyRaw?: bigint | null;
  duplicateAddressesCollapsed?: number;
}): SupplyBreakdown {
  const hasExactSupply = params.totalSupplyRaw > 0n;
  let dupes = params.duplicateAddressesCollapsed ?? 0;

  // Deduplicate by canonical padded 64-hex address so no balance can EVER be counted twice!
  const dedupedByAddr = new Map<string, SampledCoinHolder>();
  for (const h of params.holders) {
    const key = padSuiHex64(h.address);
    const existing = dedupedByAddr.get(key);
    if (existing) {
      dupes += 1;
      // Keep the record with larger balance / richer verification, never sum duplicate snapshot rows
      let existRaw = 0n;
      let nextRaw = 0n;
      try { existRaw = BigInt(existing.balanceRaw); } catch { existRaw = 0n; }
      try { nextRaw = BigInt(h.balanceRaw); } catch { nextRaw = 0n; }
      if (nextRaw > existRaw) dedupedByAddr.set(key, h);
      continue;
    }
    dedupedByAddr.set(key, h);
  }

  const buckets = new Map<SupplyCategory, {
    addresses: string[];
    balanceRaw: bigint;
    onchainVerifiedCount: number;
    registryVerifiedCount: number;
    providerLabelledCount: number;
    heuristicCount: number;
    unverifiedCount: number;
  }>();
  for (const cat of ALL_SUPPLY_CATEGORIES) {
    buckets.set(cat, {
      addresses: [],
      balanceRaw: 0n,
      onchainVerifiedCount: 0,
      registryVerifiedCount: 0,
      providerLabelledCount: 0,
      heuristicCount: 0,
      unverifiedCount: 0,
    });
  }

  let observedRaw = 0n;
  for (const h of dedupedByAddr.values()) {
    let raw = 0n;
    try { raw = BigInt(h.balanceRaw); } catch { raw = 0n; }
    if (raw <= 0n) continue;
    const cat: SupplyCategory = h.primaryCategory ?? (
      h.isPool ? 'DEX_LIQUIDITY_POOL' :
      h.isDeployer ? 'DEPLOYER_CREATOR' :
      'UNKNOWN_UNVERIFIED'
    );
    const bucket = buckets.get(cat) ?? buckets.get('UNKNOWN_UNVERIFIED')!;
    bucket.addresses.push(h.address);
    bucket.balanceRaw += raw;
    observedRaw += raw;
    const vs = h.verificationStatus ?? 'UNVERIFIED';
    if (vs === 'ONCHAIN_VERIFIED') bucket.onchainVerifiedCount += 1;
    else if (vs === 'REGISTRY_VERIFIED') bucket.registryVerifiedCount += 1;
    else if (vs === 'PROVIDER_LABELLED') bucket.providerLabelledCount += 1;
    else if (vs === 'HEURISTIC_INFERRED') bucket.heuristicCount += 1;
    else bucket.unverifiedCount += 1;
  }

  const unclassifiedObservedRaw = buckets.get('UNKNOWN_UNVERIFIED')!.balanceRaw;
  const classifiedSupplyRaw = observedRaw - unclassifiedObservedRaw;
  const accountingAnomaly = hasExactSupply && observedRaw > params.totalSupplyRaw;
  const unobservedRemainderRaw = hasExactSupply && !accountingAnomaly ? params.totalSupplyRaw - observedRaw : null;
  const unknownAndUnattributedRaw =
    unobservedRemainderRaw !== null ? unclassifiedObservedRaw + unobservedRemainderRaw : null;

  const categories: SupplyCategoryBreakdownRow[] = ALL_SUPPLY_CATEGORIES.map((cat) => {
    const b = buckets.get(cat)!;
    return {
      category: cat,
      label: SUPPLY_CATEGORY_LABELS[cat],
      addressCount: b.addresses.length,
      addresses: b.addresses,
      balanceRaw: b.balanceRaw.toString(),
      balanceFormatted: rawToFloatSafe(b.balanceRaw, params.decimals),
      shareOfTotalSupplyPct: hasExactSupply ? bigIntSharePct(b.balanceRaw, params.totalSupplyRaw, 4) : null,
      shareOfObservedSamplePct: bigIntSharePct(b.balanceRaw, observedRaw, 2),
      verificationBreakdown: {
        onchainVerifiedCount: b.onchainVerifiedCount,
        registryVerifiedCount: b.registryVerifiedCount,
        providerLabelledCount: b.providerLabelledCount,
        heuristicCount: b.heuristicCount,
        unverifiedCount: b.unverifiedCount,
      },
    };
  });

  // Mathematical reconciliation check (zero double-counting!)
  const sumCategoriesRaw = categories.reduce((acc, c) => acc + BigInt(c.balanceRaw), 0n);
  const isReconciled = hasExactSupply
    ? !accountingAnomaly && sumCategoriesRaw + (unobservedRemainderRaw ?? 0n) === params.totalSupplyRaw
    : sumCategoriesRaw === observedRaw;

  const rawCoveragePct = hasExactSupply ? bigIntSharePct(observedRaw, params.totalSupplyRaw, 3) : null;
  const coverageOfTotalSupplyPct =
    rawCoveragePct !== null && observedRaw < params.totalSupplyRaw && rawCoveragePct >= 100
      ? 99.999
      : rawCoveragePct;
  const classifiedPctOfTotalSupply = hasExactSupply
    ? bigIntSharePct(classifiedSupplyRaw, params.totalSupplyRaw, 3)
    : null;
  const unexplainedPctOfTotalSupply =
    unknownAndUnattributedRaw !== null && hasExactSupply
      ? bigIntSharePct(unknownAndUnattributedRaw, params.totalSupplyRaw, 3)
      : null;
  const classifiedPctOfObservedSample = bigIntSharePct(classifiedSupplyRaw, observedRaw, 2);

  // Honest attribution confidence based on coverage, unknown share & staleness
  const safeTotalPct = (h: SampledCoinHolder): number | null => {
    if (!hasExactSupply) return null;
    return h.shareOfTotalSupplyPctOrNull !== undefined
      ? h.shareOfTotalSupplyPctOrNull
      : h.shareOfTotalSupplyPct;
  };
  const hasLargeUnknown = Array.from(dedupedByAddr.values()).some((h) => {
    const pct = safeTotalPct(h);
    return (h.primaryCategory ?? 'UNKNOWN_UNVERIFIED') === 'UNKNOWN_UNVERIFIED' && pct !== null && pct >= 20;
  });
  const hasStaleLarge = Array.from(dedupedByAddr.values()).some((h) => {
    const pct = safeTotalPct(h);
    return Boolean(h.evidenceStale) && pct !== null && pct >= 10;
  });

  let attributionConfidence: SupplyBreakdown['attributionConfidence'] = 'HIGH';
  let attributionConfidenceReason = 'Total supply verified with high coverage and attributed large holders.';
  if (!hasExactSupply) {
    attributionConfidence = 'INSUFFICIENT';
    attributionConfidenceReason = 'Total supply is unavailable — percentages reflect only the observed sample set.';
  } else if (accountingAnomaly) {
    attributionConfidence = 'INSUFFICIENT';
    attributionConfidenceReason = 'Observed balances exceed reported total supply — possible stale supply snapshot.';
  } else if (hasLargeUnknown) {
    attributionConfidence = 'INSUFFICIENT';
    attributionConfidenceReason = 'One or more large holders (>=20% of total supply) remain UNKNOWN / UNVERIFIED.';
  } else if ((coverageOfTotalSupplyPct ?? 0) < 30 || (unexplainedPctOfTotalSupply ?? 100) >= 70) {
    attributionConfidence = 'LOW';
    attributionConfidenceReason = `Only ${(coverageOfTotalSupplyPct ?? 0).toFixed(1)}% of total supply is mapped in the observed holder set.`;
  } else if (hasStaleLarge || (coverageOfTotalSupplyPct ?? 0) < 80 || (unclassifiedObservedRaw * 100n) / params.totalSupplyRaw >= 25n) {
    attributionConfidence = 'MEDIUM';
    attributionConfidenceReason = hasStaleLarge
      ? 'Large holder attribution uses stale evidence timestamp — re-verify live state.'
      : `Partial coverage (${(coverageOfTotalSupplyPct ?? 0).toFixed(1)}% mapped) or substantial unclassified observed holders.`;
  }

  return {
    denominatorBasis: hasExactSupply ? 'total_supply' : 'observed_sample_only',
    totalSupplyRaw: hasExactSupply ? params.totalSupplyRaw.toString() : null,
    totalSupplyFormatted: hasExactSupply ? rawToFloatSafe(params.totalSupplyRaw, params.decimals) : null,
    circulatingSupplyRaw: params.circulatingSupplyRaw && params.circulatingSupplyRaw > 0n
      ? params.circulatingSupplyRaw.toString()
      : null,
    circulatingSupplyBasis: params.circulatingSupplyRaw && params.circulatingSupplyRaw > 0n
      ? 'verified_excluded'
      : 'unavailable',
    observedSupplyRaw: observedRaw.toString(),
    observedSupplyFormatted: rawToFloatSafe(observedRaw, params.decimals),
    classifiedSupplyRaw: classifiedSupplyRaw.toString(),
    classifiedSupplyFormatted: rawToFloatSafe(classifiedSupplyRaw, params.decimals),
    unclassifiedObservedRaw: unclassifiedObservedRaw.toString(),
    unclassifiedObservedFormatted: rawToFloatSafe(unclassifiedObservedRaw, params.decimals),
    unobservedRemainderRaw: unobservedRemainderRaw !== null ? unobservedRemainderRaw.toString() : null,
    unobservedRemainderFormatted: unobservedRemainderRaw !== null ? rawToFloatSafe(unobservedRemainderRaw, params.decimals) : null,
    unknownAndUnattributedRaw: unknownAndUnattributedRaw !== null ? unknownAndUnattributedRaw.toString() : null,
    unknownAndUnattributedFormatted: unknownAndUnattributedRaw !== null ? rawToFloatSafe(unknownAndUnattributedRaw, params.decimals) : null,
    coverageOfTotalSupplyPct,
    classifiedPctOfTotalSupply,
    classifiedPctOfObservedSample,
    unexplainedPctOfTotalSupply,
    isReconciled,
    accountingAnomaly,
    duplicateAddressesCollapsed: dupes,
    attributionConfidence,
    attributionConfidenceReason,
    categories,
  };
}

function holderToClusterMember(h: SampledCoinHolder, edgeReason: string): HolderClusterMember {
  return {
    address: h.address,
    balanceRaw: h.balanceRaw,
    balanceFormatted: h.balanceFormatted,
    shareOfTotalSupplyPct: h.shareOfTotalSupplyPctOrNull ?? null,
    shareOfObservedSamplePct: h.shareOfObservedSamplePct ?? h.shareOfSamplePct,
    primaryCategory: h.primaryCategory ?? 'UNKNOWN_UNVERIFIED',
    verificationStatus: h.verificationStatus ?? 'UNVERIFIED',
    confidenceLevel: h.confidenceLevel ?? 'NONE',
    evidenceSource: h.evidenceSource ?? 'None',
    evidenceRef: h.evidenceRef ?? null,
    edgeReason,
  };
}

/**
 * Builds explainable holder clusters where:
 *   - Related addresses share an explicit relationship edge (deployer funding, verified exchange custody, etc.).
 *   - Each cluster reports deduplicated aggregate balance + EVERY individual member and category.
 *   - Mixed-classification clusters are explicitly tagged `isMixedClassification: true`.
 *   - `commonOwnershipProven` is strictly `false` unless cryptographically verified on-chain.
 */
export function buildExplainedClusters(params: {
  holders: readonly SampledCoinHolder[];
  totalSupplyRaw: bigint;
  observedSupplyRaw: bigint;
  deployerAddress: string | null;
  explicitGroups?: ReadonlyArray<{
    clusterId: string;
    label: string;
    addresses: readonly string[];
    relationshipBasis: string;
    provesWhat: string;
    doesNotProveWhat: string;
    sharedFunder?: string;
    commonOwnershipProven?: boolean;
  }>;
}): HolderClusterNode[] {
  const hasExactSupply = params.totalSupplyRaw > 0n;
  const byNormAddr = new Map<string, SampledCoinHolder>();
  for (const h of params.holders) {
    const key = padSuiHex64(h.address);
    if (!byNormAddr.has(key)) byNormAddr.set(key, h);
  }

  const makeNode = (
    idx: number,
    totalCount: number,
    spec: {
      clusterId: string;
      label: string;
      members: SampledCoinHolder[];
      edgeReasons: Map<string, string>;
      relationshipBasis: string;
      provesWhat: string;
      doesNotProveWhat: string;
      sharedFunder?: string;
      suspicious: boolean;
      commonOwnershipProven: boolean;
    },
  ): HolderClusterNode => {
    // Deduplicate members by canonical address before summing aggregate share!
    const unique = new Map<string, SampledCoinHolder>();
    for (const m of spec.members) {
      const k = padSuiHex64(m.address);
      if (!unique.has(k)) unique.set(k, m);
    }
    const list = Array.from(unique.values());
    const combinedRaw = list.reduce((acc, m) => {
      try { return acc + BigInt(m.balanceRaw); } catch { return acc; }
    }, 0n);
    const totalPct = hasExactSupply ? bigIntSharePct(combinedRaw, params.totalSupplyRaw, 4) : null;
    const samplePct = bigIntSharePct(combinedRaw, params.observedSupplyRaw, 2);
    const cats = new Set(list.map((m) => m.primaryCategory ?? 'UNKNOWN_UNVERIFIED'));
    const angle = (idx / Math.max(1, totalCount)) * Math.PI * 2;
    const radius = spec.suspicious ? 2.1 : 3.2 + (idx % 3) * 1.1;

    return {
      clusterId: spec.clusterId,
      label: spec.label,
      addresses: list.map((m) => m.address),
      combinedSharePct: totalPct ?? samplePct,
      denominatorBasis: hasExactSupply ? 'total_supply' : 'sample_only',
      shareOfTotalSupplyPct: totalPct,
      shareOfObservedSamplePct: samplePct,
      ...(spec.sharedFunder ? { sharedFunder: spec.sharedFunder } : {}),
      suspicious: spec.suspicious,
      isMixedClassification: cats.size > 1,
      commonOwnershipProven: spec.commonOwnershipProven,
      relationshipBasis: spec.relationshipBasis,
      provesWhat: spec.provesWhat,
      doesNotProveWhat: spec.doesNotProveWhat,
      members: list.map((m) =>
        holderToClusterMember(m, spec.edgeReasons.get(padSuiHex64(m.address)) ?? spec.relationshipBasis),
      ),
      position: [
        Number((Math.cos(angle) * radius).toFixed(2)),
        Number((Math.sin(idx * 1.3) * 1.1).toFixed(2)),
        Number((Math.sin(angle) * radius).toFixed(2)),
      ],
    };
  };

  const specs: Array<Parameters<typeof makeNode>[2]> = [];
  const clusteredAddrs = new Set<string>();

  // 1. Explicit caller-supplied relationship groups (used in mixed-cluster & overlapping-cluster tests/adapters)
  for (const g of params.explicitGroups ?? []) {
    const members: SampledCoinHolder[] = [];
    const reasons = new Map<string, string>();
    for (const a of g.addresses) {
      const k = padSuiHex64(a);
      const h = byNormAddr.get(k);
      if (h) {
        members.push(h);
        reasons.set(k, g.relationshipBasis);
        clusteredAddrs.add(k);
      }
    }
    if (members.length > 0) {
      const cats = new Set(members.map((m) => m.primaryCategory ?? 'UNKNOWN_UNVERIFIED'));
      specs.push({
        clusterId: g.clusterId,
        label: g.label,
        members,
        edgeReasons: reasons,
        relationshipBasis: g.relationshipBasis,
        provesWhat: g.provesWhat,
        doesNotProveWhat: g.doesNotProveWhat,
        sharedFunder: g.sharedFunder,
        suspicious:
          members.some((m) => m.relationshipLabel === 'DEPLOYER_FUNDED') &&
          cats.size === 1,
        commonOwnershipProven: Boolean(g.commonOwnershipProven),
      });
    }
  }

  // 2. Group deployer-funded wallets with explicit proof tx digests (never marks common ownership proven!)
  const funded = params.holders.filter((h) => h.relationshipLabel === 'DEPLOYER_FUNDED' && !clusteredAddrs.has(padSuiHex64(h.address)));
  if (funded.length >= 2) {
    const reasons = new Map<string, string>();
    funded.forEach((h) => {
      const k = padSuiHex64(h.address);
      clusteredAddrs.add(k);
      reasons.set(k, h.proofTxDigest ? `Direct deployer funding tx ${h.proofTxDigest.slice(0, 10)}…` : 'Directional deployer funding link');
    });
    specs.push({
      clusterId: 'cluster-deployer-funded',
      label: `Deployer-Funded Group (${funded.length} wallets · Heuristic)`,
      members: funded,
      edgeReasons: reasons,
      relationshipBasis: 'Direct SUI gas or off-market token transfer from creator package publisher',
      provesWhat: 'Proves the creator wallet sent funds directly to each listed address in a non-DEX transaction.',
      doesNotProveWhat: 'Does NOT prove the creator still controls those wallets or that they share one beneficial owner.',
      sharedFunder: params.deployerAddress ?? undefined,
      suspicious: true,
      commonOwnershipProven: false,
    });
  }

  // 3. Group provider-labelled / verified CEX wallets by exchange name (informational custody group)
  const cexByName = new Map<string, SampledCoinHolder[]>();
  for (const h of params.holders) {
    if (h.primaryCategory !== 'CEX_CUSTODY' || !h.exchangeName) continue;
    if (clusteredAddrs.has(padSuiHex64(h.address))) continue;
    const list = cexByName.get(h.exchangeName) ?? [];
    list.push(h);
    cexByName.set(h.exchangeName, list);
  }
  for (const [exch, list] of cexByName.entries()) {
    if (list.length < 2) continue;
    const reasons = new Map<string, string>();
    list.forEach((h) => {
      const k = padSuiHex64(h.address);
      clusteredAddrs.add(k);
      reasons.set(k, h.providerLabel ?? `${exch} custody`);
    });
    specs.push({
      clusterId: `cluster-cex-${exch.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
      label: `${exch} Custody (${list.length} wallets)`,
      members: list,
      edgeReasons: reasons,
      relationshipBasis: `Matched exchange custody attribution (${exch})`,
      provesWhat: `Indicates these addresses are labelled as ${exch} custody wallets by ${list[0]!.evidenceSource ?? 'provider'}.`,
      doesNotProveWhat: 'Does NOT represent one individual owner — exchanges custody pooled customer balances.',
      suspicious: false,
      commonOwnershipProven: false,
    });
  }

  // 4. Individual unclustered top entries (up to 12 total nodes)
  for (const h of byNormAddr.values()) {
    if (specs.length >= 12) break;
    const k = padSuiHex64(h.address);
    if (clusteredAddrs.has(k)) continue;
    const cat = h.primaryCategory ?? 'UNKNOWN_UNVERIFIED';
    const isCreator = cat === 'DEPLOYER_CREATOR' || cat === 'TEAM_INSIDER';
    const pctTotal = h.shareOfTotalSupplyPctOrNull !== undefined
      ? h.shareOfTotalSupplyPctOrNull
      : (hasExactSupply ? h.shareOfTotalSupplyPct : null);
    specs.push({
      clusterId: `holder-${specs.length}`,
      label: h.entityLabel
        ? h.entityLabel
        : isCreator
          ? 'Creator / Publisher'
          : cat === 'DEX_LIQUIDITY_POOL'
            ? 'DEX Liquidity Pool'
            : h.relationshipLabel === 'DEPLOYER_FUNDED'
              ? `Deployer-Funded ${h.suins ?? h.address.slice(0, 8)}`
              : h.suins ?? `Holder ${h.address.slice(0, 8)}`,
      members: [h],
      edgeReasons: new Map([[k, h.classificationReason ?? h.relationshipExplanation.reasonSummary]]),
      relationshipBasis: 'Single address (no proven cluster edge)',
      provesWhat: h.classificationReason ?? h.relationshipExplanation.reasonSummary,
      doesNotProveWhat: 'Single-address balance alone does not prove beneficial ownership or malicious intent.',
      ...(h.relationshipLabel === 'DEPLOYER_FUNDED' && params.deployerAddress ? { sharedFunder: params.deployerAddress } : {}),
      suspicious:
        h.relationshipLabel === 'DEPLOYER_FUNDED' ||
        (isCreator && h.isUnlockedControl !== false && pctTotal !== null && pctTotal >= 40),
      commonOwnershipProven: false,
    });
  }

  return specs.map((spec, i) => makeNode(i, specs.length, spec));
}

/**
 * Pure post-enrichment helper allowing UI/orchestrators to apply late-arriving
 * on-chain `directPools` and `custodyProbes` evidence without firing duplicate network calls.
 */
export function enrichHolderReportWithExternalEvidence(
  report: LiveHolderAndLpReport,
  evidence: {
    verifiedPools?: readonly VerifiedPoolEvidence[];
    custodyProbes?: ReadonlyMap<string, HolderDirectObjectInfo>;
    nowMs?: number;
  },
): LiveHolderAndLpReport {
  if (!report.live || report.holders.length === 0) return report;
  const poolMap = new Map<string, VerifiedPoolEvidence>();
  for (const p of evidence.verifiedPools ?? []) {
    if (p.poolId && /^0x[0-9a-fA-F]{1,64}$/.test(p.poolId)) {
      poolMap.set(padSuiHex64(p.poolId), p);
    }
  }
  const hasAnyPool = poolMap.size > 0;
  const hasAnyProbe = Boolean(evidence.custodyProbes && evidence.custodyProbes.size > 0);
  if (!hasAnyPool && !hasAnyProbe) return report;

  const hasExactSupply = report.supplyBasis === 'total_supply' && /^\d+$/.test(report.totalSupplyRaw) && BigInt(report.totalSupplyRaw) > 0n;
  const totalSupplyRaw = hasExactSupply ? BigInt(report.totalSupplyRaw) : 0n;

  // Deduplicate by canonical padded address before summing observedSupplyRaw or reclassifying
  let extraDupes = 0;
  const deduped = new Map<string, SampledCoinHolder>();
  for (const h of report.holders) {
    const k = padSuiHex64(h.address);
    const prev = deduped.get(k);
    if (prev) {
      extraDupes += 1;
      let prevRaw = 0n;
      let nextRaw = 0n;
      try { prevRaw = BigInt(prev.balanceRaw); } catch { prevRaw = 0n; }
      try { nextRaw = BigInt(h.balanceRaw); } catch { nextRaw = 0n; }
      if (nextRaw > prevRaw) deduped.set(k, h);
      continue;
    }
    deduped.set(k, h);
  }
  const uniqueHolders = Array.from(deduped.values());
  const observedSupplyRaw = uniqueHolders.reduce((acc, h) => {
    try { return acc + BigInt(h.balanceRaw); } catch { return acc; }
  }, 0n);

  const holders = uniqueHolders.map((h) => {
    const k = padSuiHex64(h.address);
    const poolInfo = poolMap.get(k) ?? null;
    const probeInfo = evidence.custodyProbes?.get(k) ?? h.directObjectInfo ?? null;
    if (!poolInfo && !evidence.custodyProbes?.get(k)) return h;
    const fundingLink = h.proofTxDigest
      ? { txDigest: h.proofTxDigest, assetType: report.coinType, reason: h.relationshipExplanation.reasonSummary }
      : null;
    const totalPctForCls = hasExactSupply
      ? (h.shareOfTotalSupplyPctOrNull !== undefined ? h.shareOfTotalSupplyPctOrNull : h.shareOfTotalSupplyPct)
      : null;
    const cls = classifySupplyHolder({
      address: h.address,
      coinType: report.coinType,
      isDeployer: h.isDeployer,
      isPool: h.isPool || Boolean(poolInfo),
      deployerKnown: Boolean(report.deployerAddress),
      fundingLink,
      shareOfTotalSupplyPct: totalPctForCls,
      verifiedPoolInfo: poolInfo,
      directObjectInfo: probeInfo,
      lockEvidence: h.lockDetails?.verified ? h.lockDetails : null,
      treasuryEvidence: h.primaryCategory === 'PROTOCOL_TREASURY' && h.treasuryDetails
        ? {
            ...h.treasuryDetails,
            verified: h.verificationStatus === 'ONCHAIN_VERIFIED',
            label: h.entityLabel ?? undefined,
            source: h.evidenceSource,
            ref: h.evidenceRef ?? undefined,
          }
        : null,
      teamInsiderEvidence: h.primaryCategory === 'TEAM_INSIDER'
        ? {
            verified: true,
            source: h.evidenceSource ?? 'Registry',
            ref: h.evidenceRef ?? null,
            unlocked: h.isUnlockedControl !== false,
            reason: h.classificationReason ?? h.relationshipExplanation.reasonSummary,
          }
        : null,
      burnEvidence: h.primaryCategory === 'BURN_DEAD_ADDRESS'
        ? { verifiedInaccessible: true, ref: h.evidenceRef ?? null }
        : null,
      providerLabel: h.providerLabel,
      providerKind: h.providerKind,
      providerSource: h.providerLabel ? h.evidenceSource : null,
      balanceParts: h.balanceParts,
      lastVerifiedCheckpoint: h.lastVerifiedCheckpoint,
      lastVerifiedAtIso: h.lastVerifiedAtIso,
      nowMs: evidence.nowMs,
    });
    return {
      ...h,
      entityLabel: cls.entityLabel,
      isPool: cls.isPoolNormalized,
      isVerifiedEntity: cls.isVerifiedEntity,
      relationshipLabel: cls.label,
      evidenceTier: cls.evidenceTier,
      relationshipExplanation: cls.explanation,
      primaryCategory: cls.primaryCategory,
      secondaryLabels: cls.secondaryLabels,
      verificationStatus: cls.verificationStatus,
      confidenceLevel: cls.confidenceLevel,
      evidenceSource: cls.evidenceSource,
      evidenceRef: cls.evidenceRef,
      classificationReason: cls.classificationReason,
      isLockedVerified: cls.isLockedVerified,
      isUnlockedControl: cls.isUnlockedControl,
      evidenceStale: cls.evidenceStale,
      poolDetails: cls.poolDetails,
      treasuryDetails: cls.treasuryDetails,
      lockDetails: cls.lockDetails,
      directObjectInfo: probeInfo,
      exchangeName: cls.exchangeName,
    };
  });

  const supplyBreakdown = reconcileSupplyBreakdown({
    holders,
    totalSupplyRaw,
    decimals: report.decimals,
    duplicateAddressesCollapsed: (report.duplicateAddressesCollapsed ?? 0) + extraDupes,
  });

  const clusters = buildExplainedClusters({
    holders,
    totalSupplyRaw,
    observedSupplyRaw,
    deployerAddress: report.deployerAddress,
  });

  const creatorDirectSupplyPct = hasExactSupply
    ? Number(
        holders
          .filter((h) => h.primaryCategory === 'DEPLOYER_CREATOR')
          .reduce((a, h) => a + (h.shareOfTotalSupplyPctOrNull ?? 0), 0)
          .toFixed(4),
      )
    : 0;
  const deployerFundedSupplyPct = hasExactSupply
    ? Number(
        holders
          .filter((h) => h.relationshipLabel === 'DEPLOYER_FUNDED')
          .reduce((a, h) => a + (h.shareOfTotalSupplyPctOrNull ?? 0), 0)
          .toFixed(4),
      )
    : 0;

  return {
    ...report,
    holders,
    creatorDirectSupplyPct,
    deployerFundedSupplyPct,
    supplyBreakdown,
    concentrationReport: {
      ...report.concentrationReport,
      clusters,
    },
  };
}

export async function inspectCoinHoldersAndLpLive(params: {
  coinType: string;
  decimals: number;
  deployerAddress?: string | null;
  network?: SuiNetwork;
  dexMarket?: DexScreenerTokenSummary | null;
  verifiedPools?: readonly VerifiedPoolEvidence[];
}): Promise<LiveHolderAndLpReport> {
  const network = params.network ?? 'mainnet';
  const cleanCoinType = params.coinType.trim();
  const wrapperType = `0x2::coin::Coin<${cleanCoinType}>`;

  // Canonical 64-hex keyed maps so duplicate padded/short addresses NEVER double-count
  const ownerBalances = new Map<string, bigint>();
  const ownerProviderMeta = new Map<
    string,
    { label: string | null; name: string | null; kind: string | null; parts: HolderBalanceParts | null; source: string }
  >();
  const ownerObjectHint = new Map<string, HolderDirectObjectInfo>();
  const poolInfoMap = new Map<string, VerifiedPoolEvidence>();
  const poolAddresses = new Set<string>();
  let totalCoinsVisited = 0;
  let duplicateAddressesCollapsed = 0;
  let indexedHolderCount: number | null = null;
  let indexedTop10Pct: number | null = null;
  let asOfCheckpoint: number | null = null;
  let asOfTimestampIso: string | null = null;

  try {
    // 1. Reuse cached authoritative on-chain supply/decimals from coinMetadataRegistry
    let exactTotalSupplyRaw = 0n;
    let resolvedDecimals = params.decimals;
    try {
      const meta = await getCoinMetadataLive(cleanCoinType, network);
      if (meta.resolvedFrom === 'graphql_live') {
        if (meta.supplyRaw && /^\d+$/.test(meta.supplyRaw) && meta.supplyRaw !== '0') {
          exactTotalSupplyRaw = BigInt(meta.supplyRaw);
        }
        resolvedDecimals = meta.decimals;
      }
    } catch {
      exactTotalSupplyRaw = 0n;
    }

    // Track known DEX pool addresses from DexScreener AND direct on-chain pool inspector
    if (params.dexMarket?.pools) {
      for (const p of params.dexMarket.pools) {
        if (p.pairAddress && /^0x[0-9a-fA-F]{1,64}$/.test(p.pairAddress)) {
          const normP = padSuiHex64(p.pairAddress);
          poolAddresses.add(normP);
          poolInfoMap.set(normP, {
            poolId: normP,
            dex: p.dexId || 'DEX',
            coinType: cleanCoinType,
            verifiedOnChain: false,
            quoteReserveUsd: p.liquidityUsd ? p.liquidityUsd / 2 : null,
          });
        }
      }
    }
    for (const vp of params.verifiedPools ?? []) {
      if (vp.poolId && /^0x[0-9a-fA-F]{1,64}$/.test(vp.poolId)) {
        const normP = padSuiHex64(vp.poolId);
        poolAddresses.add(normP);
        poolInfoMap.set(normP, vp);
      }
    }

    // 2. Prefer edge-indexed full top-50 holder balances first when running in browsers
    //    (Inodra -> Tide cached 300s), preserving provider labels, kinds, parts, and asOf checkpoint!
    let dataSource: 'indexed_plus_graphql' | 'graphql_sample_only' = 'graphql_sample_only';
    if (network === 'mainnet' && typeof window !== 'undefined') {
      try {
        const edgeRes = await fetch(
          `/api/edge/intel/coin-holders?type=${encodeURIComponent(cleanCoinType)}&limit=50`,
          { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5_500) },
        );
        if (edgeRes.ok) {
          type RawHolderRow = {
            address?: string;
            label?: string | null;
            name?: string | null;
            kind?: string | null;
            labelSource?: string | null;
            parts?: HolderBalanceParts | null;
            balance?: string | number | { amountRaw?: string | number };
            owner?: { address?: string; label?: string | null; name?: string | null };
            pctSupply?: number;
          };
          const json = (await edgeRes.json()) as {
            data?: { holders?: RawHolderRow[]; items?: RawHolderRow[]; holderCount?: number } | RawHolderRow[];
            holders?: RawHolderRow[];
            items?: RawHolderRow[];
            holderCount?: number;
            top10Pct?: number;
            checkpoint?: number;
            coverage?: { lastCheckpoint?: number; lastTimestamp?: string };
            labelProvider?: string;
            labelAsOf?: { checkpoint?: number; timestamp?: string };
            asOf?: { checkpoint?: number; timestamp?: string };
            totalSupply?: string | { raw?: string };
          };
          const isTideShape = Array.isArray(json.items) || Boolean(json.asOf);
          const providerSource = isTideShape ? 'Tide Indexer' : 'Inodra Indexer';
          const resolvedHolderCount =
            typeof json.holderCount === 'number' && Number.isFinite(json.holderCount)
              ? json.holderCount
              : json.data && !Array.isArray(json.data) && typeof json.data.holderCount === 'number' && Number.isFinite(json.data.holderCount)
                ? json.data.holderCount
                : null;
          if (resolvedHolderCount !== null) {
            indexedHolderCount = resolvedHolderCount;
          }
          if (typeof json.top10Pct === 'number' && Number.isFinite(json.top10Pct)) {
            indexedTop10Pct = json.top10Pct;
          }
          const resolvedCp =
            typeof json.asOf?.checkpoint === 'number' && Number.isFinite(json.asOf.checkpoint)
              ? json.asOf.checkpoint
              : typeof json.checkpoint === 'number' && Number.isFinite(json.checkpoint)
                ? json.checkpoint
                : typeof json.coverage?.lastCheckpoint === 'number' && Number.isFinite(json.coverage.lastCheckpoint)
                  ? json.coverage.lastCheckpoint
                  : null;
          if (resolvedCp !== null) {
            asOfCheckpoint = resolvedCp;
          }
          const resolvedTs =
            typeof json.asOf?.timestamp === 'string' && json.asOf.timestamp.trim()
              ? json.asOf.timestamp.trim()
              : typeof json.coverage?.lastTimestamp === 'string' && json.coverage.lastTimestamp.trim()
                ? json.coverage.lastTimestamp.trim()
                : null;
          if (resolvedTs !== null) {
            asOfTimestampIso = resolvedTs;
          }

          const list: RawHolderRow[] = Array.isArray(json.holders)
            ? json.holders
            : Array.isArray(json.items)
              ? json.items
              : Array.isArray(json.data)
                ? json.data
                : json.data && Array.isArray(json.data.holders)
                  ? json.data.holders
                  : json.data && Array.isArray(json.data.items)
                    ? json.data.items
                    : [];
          const supCandidate =
            typeof json.totalSupply === 'string'
              ? json.totalSupply
              : json.totalSupply && typeof json.totalSupply.raw === 'string'
                ? json.totalSupply.raw
                : '';
          if (exactTotalSupplyRaw === 0n && supCandidate && /^\d+$/.test(supCandidate)) {
            exactTotalSupplyRaw = BigInt(supCandidate);
          }

          const seenIndexed = new Set<string>();
          for (const h of list) {
            const rawAddr =
              typeof h?.address === 'string'
                ? h.address
                : typeof h?.owner?.address === 'string'
                  ? h.owner.address
                  : '';
            const rawBal =
              h?.balance && typeof h.balance === 'object'
                ? h.balance.amountRaw
                : h?.balance;
            const balStr = String(rawBal ?? '').trim();
            if (!/^0x[0-9a-fA-F]{1,64}$/.test(rawAddr.trim()) || !/^\d+$/.test(balStr)) continue;
            const normAddr = padSuiHex64(rawAddr.trim());
            const bal = BigInt(balStr);
            if (bal <= 0n) continue;
            if (seenIndexed.has(normAddr)) {
              duplicateAddressesCollapsed += 1;
              const prev = ownerBalances.get(normAddr) ?? 0n;
              if (bal > prev) ownerBalances.set(normAddr, bal);
            } else {
              seenIndexed.add(normAddr);
              ownerBalances.set(normAddr, bal);
              totalCoinsVisited += 1;
            }
            const provLabel = (h.owner?.label ?? h.label ?? null);
            const provName = (h.owner?.name ?? h.name ?? null);
            const provKind = (h.kind ?? null);
            const parts = h.parts && typeof h.parts === 'object' ? h.parts : null;
            const rowSource =
              h.labelSource === 'tide_merged'
                ? 'Tide Indexer (label) + Inodra Indexer (balance)'
                : providerSource;
            if (provLabel || provName || provKind || parts) {
              ownerProviderMeta.set(normAddr, {
                label: typeof provLabel === 'string' && provLabel.trim() ? provLabel.trim() : null,
                name: typeof provName === 'string' && provName.trim() ? provName.trim() : null,
                kind: typeof provKind === 'string' && provKind.trim() ? provKind.trim() : null,
                parts,
                source: rowSource,
              });
            }
          }
          if (ownerBalances.size >= 3) {
            dataSource = 'indexed_plus_graphql';
          }
        }
      } catch {
        // Local Vite-only dev or keyless upstream falls through cleanly to GraphQL sample below.
      }
    }

    // 2b. Sample live non-zero Coin<T> objects via public Sui GraphQL when edge index is unavailable
    if (dataSource === 'graphql_sample_only') {
      let after: string | null = null;
      const seenCoinObjectIds = new Set<string>();
      for (let page = 0; page < 4; page += 1) {
        const res: {
          data: {
            objects?: {
              pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
              nodes?: Array<{
                address?: string;
                owner?: {
                  __typename?: string;
                  address?: { address?: string };
                  initialSharedVersion?: string | number;
                };
                asMoveObject?: { contents?: { json?: { balance?: string | number } | null } };
              }>;
            };
          };
        } = await sharedSuiTransport.graphql(
          network,
          `query SampleHolders($t: String!, $after: String) {
            objects(first: 50, after: $after, filter: { type: $t }) {
              pageInfo { hasNextPage endCursor }
              nodes {
                address
                owner {
                  __typename
                  ... on AddressOwner { address { address } }
                  ... on ObjectOwner { address { address } }
                  ... on Shared { initialSharedVersion }
                }
                asMoveObject {
                  contents {
                    json
                  }
                }
              }
            }
          }`,
          { t: wrapperType, after },
          { timeoutMs: 7500, maxRetries: 1 },
        );

        const nodes = res.data?.objects?.nodes ?? [];
        for (const n of nodes) {
          totalCoinsVisited += 1;
          if (n.address) {
            const objNorm = padSuiHex64(n.address);
            if (seenCoinObjectIds.has(objNorm)) {
              duplicateAddressesCollapsed += 1;
              continue;
            }
            seenCoinObjectIds.add(objNorm);
          }
          const ownerAddr = n.owner?.address?.address;
          if (!ownerAddr || !/^0x[0-9a-fA-F]{1,64}$/.test(ownerAddr)) continue;
          let bal = 0n;
          try { bal = BigInt(n.asMoveObject?.contents?.json?.balance ?? '0'); } catch { continue; }
          if (bal <= 0n) continue;
          const norm = padSuiHex64(ownerAddr);
          ownerBalances.set(norm, (ownerBalances.get(norm) ?? 0n) + bal);
          if (n.owner?.__typename === 'ObjectOwner') {
            ownerObjectHint.set(norm, {
              isMoveObject: true,
              ownerKind: 'ObjectOwner',
              objectType: null,
            });
          }
        }
        const pi = res.data?.objects?.pageInfo;
        if (!pi?.hasNextPage || !pi.endCursor) break;
        after = pi.endCursor;
        if (ownerBalances.size >= 45) break;
      }
      if (!asOfTimestampIso) asOfTimestampIso = new Date().toISOString();
    }

    // 3. Check deployer exact balance + capture DIRECTIONAL funding proofs with MoveCall exclusion!
    let deployerBalanceRaw = 0n;
    let deployerFundingLinks = new Map<string, DeployerFundingLink>();
    const cleanDeployer =
      params.deployerAddress && /^0x[0-9a-fA-F]{1,64}$/.test(params.deployerAddress.trim())
        ? padSuiHex64(params.deployerAddress.trim())
        : null;
    const deployerKnown = Boolean(cleanDeployer);
    if (deployerKnown && cleanDeployer) {
      try {
        const depRes = await sharedSuiTransport.graphql<{
          address?: {
            balance?: { totalBalance?: string } | null;
          };
          transactions?: {
            nodes?: DeployerTxLike[];
          };
        }>(
          network,
          `query DepInfo($addr: SuiAddress!, $ct: String!) {
            address(address: $addr) {
              balance(coinType: $ct) { totalBalance }
            }
            transactions(first: 15, filter: { sentAddress: $addr }) {
              nodes {
                digest
                effects {
                  status
                  balanceChanges(first: 12) {
                    nodes {
                      owner { address }
                      coinType { repr }
                      amount
                    }
                  }
                }
                kind {
                  __typename
                  ... on ProgrammableTransaction {
                    commands(first: 12) {
                      nodes {
                        __typename
                        ... on MoveCallCommand {
                          function {
                            module { package { address } name }
                            name
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }`,
          { addr: cleanDeployer, ct: cleanCoinType },
          { timeoutMs: 6500, maxRetries: 1 },
        );
        deployerBalanceRaw = BigInt(depRes.data?.address?.balance?.totalBalance ?? '0');
        const prevDepBal = ownerBalances.get(cleanDeployer) ?? 0n;
        if (deployerBalanceRaw > 0n && (dataSource === 'graphql_sample_only' || deployerBalanceRaw > prevDepBal)) {
          ownerBalances.set(cleanDeployer, deployerBalanceRaw);
        }
        deployerFundingLinks = extractDirectionalDeployerFundingLinks({
          deployerAddress: cleanDeployer,
          targetCoinType: cleanCoinType,
          txs: depRes.data?.transactions?.nodes ?? [],
          poolAddresses,
        });
      } catch {
        // non-fatal
      }
    }

    // 4. Sort ALL deduplicated observed holders; keep consistent denominator over displayed top-50 set
    const allSorted = [...ownerBalances.entries()].sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0));
    // Keep up to 50 deduplicated holders so ranks 21-50 (often CEX wallets & secondary pools) aren't truncated!
    const displayLimit = 50;
    const displayedEntries = allSorted.slice(0, displayLimit);
    const displayedTotalRaw = displayedEntries.reduce((acc, [, v]) => acc + v, 0n);

    const hasExactSupply = exactTotalSupplyRaw > 0n;
    const totalSupplyFormatted = hasExactSupply ? rawToFloatSafe(exactTotalSupplyRaw, resolvedDecimals) : 0;

    // 4b. Lightweight batched Move-object check for top <= 5 unverified large holders (including unverified DexScreener pairs!)
    const probeTargets = displayedEntries
      .filter(([addr, balRaw]) => {
        if (poolInfoMap.get(addr)?.verifiedOnChain || lookupKnownSuiEntity(addr, { coinType: cleanCoinType })) return false;
        const provMeta = ownerProviderMeta.get(addr);
        if (classifyProviderLabelHint(provMeta?.label)?.category === 'CEX_CUSTODY') return false;
        if (hasExactSupply) return bigIntSharePct(balRaw, exactTotalSupplyRaw, 2) >= 2;
        return true;
      })
      .slice(0, 5)
      .map(([addr]) => addr);

    if (probeTargets.length > 0) {
      try {
        const varDecls = probeTargets.map((_, i) => `$o${i}: SuiAddress!`).join(', ');
        const aliasFields = probeTargets
          .map((_, i) => `o${i}: object(address: $o${i}) { owner { __typename } asMoveObject { contents { type { repr } } } }`)
          .join('\n');
        const vars: Record<string, unknown> = {};
        probeTargets.forEach((a, i) => { vars[`o${i}`] = a; });
        const objRes = await sharedSuiTransport.graphql<
          Record<string, { owner?: { __typename?: string }; asMoveObject?: { contents?: { type?: { repr?: string } } } } | null>
        >(
          network,
          `query ProbeHolderObjs(${varDecls}) {\n${aliasFields}\n}`,
          vars,
          { timeoutMs: 4500, maxRetries: 0 },
        );
        probeTargets.forEach((addr, i) => {
          const slot = objRes.data?.[`o${i}`];
          if (slot) {
            ownerObjectHint.set(addr, {
              isMoveObject: true,
              ownerKind: slot.owner?.__typename ?? null,
              objectType: slot.asMoveObject?.contents?.type?.repr ?? null,
            });
          } else if (slot === null) {
            // Explicitly probed and confirmed NOT a Move object (EOA / address)
            ownerObjectHint.set(addr, {
              isMoveObject: false,
              ownerKind: null,
              objectType: null,
            });
          }
        });
      } catch {
        // non-fatal: leaves holders honestly unattributed if object probe times out
      }
    }

    const suinsMap = await batchResolveSuinsReverse(
      displayedEntries.map(([addr]) => addr),
      network,
    );

    const holders: SampledCoinHolder[] = displayedEntries.map(([addr, balRaw]) => {
      const balFloat = rawToFloatSafe(balRaw, resolvedDecimals);
      const samplePct = bigIntSharePct(balRaw, displayedTotalRaw, 2);
      const realSupplyPctOrNull = hasExactSupply
        ? bigIntSharePct(balRaw, exactTotalSupplyRaw, 4)
        : null;
      const isDeployer = Boolean(cleanDeployer && addr === cleanDeployer);
      const isPool = poolAddresses.has(addr);
      const fundingLink = deployerFundingLinks.get(addr) ?? null;
      const provMeta = ownerProviderMeta.get(addr) ?? null;
      const objHint = ownerObjectHint.get(addr) ?? null;

      const classified = classifySupplyHolder({
        address: addr,
        coinType: cleanCoinType,
        isDeployer,
        isPool,
        deployerKnown,
        fundingLink,
        shareOfTotalSupplyPct: realSupplyPctOrNull,
        verifiedPoolInfo: poolInfoMap.get(addr) ?? null,
        directObjectInfo: objHint,
        providerLabel: provMeta?.label ?? null,
        providerName: provMeta?.name ?? null,
        providerKind: provMeta?.kind ?? null,
        providerSource: provMeta?.source ?? null,
        balanceParts: provMeta?.parts ?? null,
        lastVerifiedCheckpoint: asOfCheckpoint,
        lastVerifiedAtIso: asOfTimestampIso,
      });

      const isDeployerFunded = classified.label === 'DEPLOYER_FUNDED';
      return {
        address: addr,
        suins: suinsMap.get(addr) ?? provMeta?.name ?? null,
        entityLabel: classified.entityLabel,
        coinType: cleanCoinType,
        balanceRaw: balRaw.toString(),
        balanceFormatted: balFloat,
        // NEVER substitute samplePct into shareOfTotalSupplyPct when total supply is unavailable!
        shareOfTotalSupplyPct: realSupplyPctOrNull ?? 0,
        shareOfTotalSupplyPctOrNull: realSupplyPctOrNull,
        shareOfSamplePct: samplePct,
        shareOfObservedSamplePct: samplePct,
        isDeployer,
        isPool: classified.isPoolNormalized,
        isVerifiedEntity: classified.isVerifiedEntity,
        deployerCoFunded: isDeployerFunded,
        proofTxDigest: isDeployerFunded ? (fundingLink?.txDigest ?? null) : null,
        relationshipLabel: classified.label,
        evidenceTier: classified.evidenceTier,
        relationshipExplanation: classified.explanation,
        primaryCategory: classified.primaryCategory,
        secondaryLabels: classified.secondaryLabels,
        verificationStatus: classified.verificationStatus,
        confidenceLevel: classified.confidenceLevel,
        evidenceSource: classified.evidenceSource,
        evidenceRef: classified.evidenceRef,
        lastVerifiedCheckpoint: classified.lastVerifiedCheckpoint,
        lastVerifiedAtIso: classified.lastVerifiedAtIso,
        classificationReason: classified.classificationReason,
        providerLabel: provMeta?.label ?? null,
        providerKind: provMeta?.kind ?? null,
        balanceParts: provMeta?.parts ?? null,
        isLockedVerified: classified.isLockedVerified,
        isUnlockedControl: classified.isUnlockedControl,
        evidenceStale: classified.evidenceStale,
        poolDetails: classified.poolDetails,
        treasuryDetails: classified.treasuryDetails,
        lockDetails: classified.lockDetails,
        directObjectInfo: objHint,
        exchangeName: classified.exchangeName,
      };
    });

    // Strict `< 100%` partial transparency: even 1 missing raw unit stays flagged partial!
    const isPartialSample = hasExactSupply ? displayedTotalRaw < exactTotalSupplyRaw : true;
    const rawCoveragePct = hasExactSupply ? bigIntSharePct(displayedTotalRaw, exactTotalSupplyRaw, 3) : 0;
    const coverageOfTotalSupplyPct =
      isPartialSample && rawCoveragePct >= 100 ? 99.999 : rawCoveragePct;

    const supplyBreakdown = reconcileSupplyBreakdown({
      holders,
      totalSupplyRaw: exactTotalSupplyRaw,
      decimals: resolvedDecimals,
      duplicateAddressesCollapsed,
    });

    const creatorDirectSupplyPct = hasExactSupply
      ? Number(
          holders
            .filter((h) => h.primaryCategory === 'DEPLOYER_CREATOR')
            .reduce((a, h) => a + (h.shareOfTotalSupplyPctOrNull ?? 0), 0)
            .toFixed(4),
        )
      : 0;
    const deployerFundedSupplyPct = hasExactSupply
      ? Number(
          holders
            .filter((h) => h.relationshipLabel === 'DEPLOYER_FUNDED')
            .reduce((a, h) => a + (h.shareOfTotalSupplyPctOrNull ?? 0), 0)
            .toFixed(4),
        )
      : 0;

    const market =
      params.dexMarket ??
      (network === 'mainnet' ? await fetchDexScreenerTokenLive(cleanCoinType).catch(() => null) : null);

    const balancesArr = holders.map((h) => h.balanceFormatted);
    const gini = balancesArr.length > 0 ? Number(computeGiniCoefficient(balancesArr).toFixed(3)) : 0;
    const hhi = balancesArr.length > 0 ? Math.round(computeHHI(balancesArr)) : 0;

    const clusters = buildExplainedClusters({
      holders,
      totalSupplyRaw: exactTotalSupplyRaw,
      observedSupplyRaw: displayedTotalRaw,
      deployerAddress: cleanDeployer,
    });

    return {
      live: true,
      network,
      coinType: cleanCoinType,
      decimals: resolvedDecimals,
      supplyBasis: hasExactSupply ? 'total_supply' : 'sample_only',
      dataSource,
      totalSupplyRaw: exactTotalSupplyRaw.toString(),
      totalSupplyFormatted,
      indexedHolderCount,
      indexedTop10Pct,
      asOfCheckpoint,
      asOfTimestampIso,
      coverageOfTotalSupplyPct,
      isPartialSample,
      sampledNonZeroHolders: ownerBalances.size,
      sampledTotalCoinsVisited: totalCoinsVisited,
      sampledGini: gini,
      sampledHhi: hhi,
      largestSampleSharePct: hasExactSupply
        ? holders[0]?.shareOfTotalSupplyPctOrNull ?? 0
        : holders[0]?.shareOfSamplePct ?? 0,
      deployerAddress: cleanDeployer,
      deployerBalanceFormatted: rawToFloatSafe(deployerBalanceRaw, resolvedDecimals),
      deployerSharedFunderCount: holders.filter((h) => h.relationshipLabel === 'DEPLOYER_FUNDED').length,
      creatorDirectSupplyPct,
      deployerFundedSupplyPct,
      duplicateAddressesCollapsed,
      supplyBreakdown,
      holders,
      liquiditySummary: {
        poolCount: market?.pools.length ?? 0,
        totalLiquidityUsd: market?.totalLiquidityUsd ?? 0,
        totalVolume24hUsd: market?.totalVolume24hUsd ?? 0,
        topDex: market?.topDex ?? '—',
        fdvUsd: market?.fdvUsd ?? 0,
      },
      concentrationReport: {
        coinType: cleanCoinType,
        totalHoldersSampled: holders.length,
        giniCoefficient: gini,
        hhiIndex: hhi,
        top10SharePct: Number(
          Math.min(
            100,
            holders
              .slice(0, 10)
              .reduce(
                (a, h) => a + (hasExactSupply ? (h.shareOfTotalSupplyPctOrNull ?? 0) : h.shareOfSamplePct),
                0,
              ),
          ).toFixed(3),
        ),
        clusters,
      },
    };
  } catch {
    return {
      live: false,
      network,
      coinType: cleanCoinType,
      decimals: params.decimals,
      supplyBasis: 'sample_only',
      dataSource: 'graphql_sample_only',
      totalSupplyRaw: '0',
      totalSupplyFormatted: 0,
      indexedHolderCount: null,
      indexedTop10Pct: null,
      asOfCheckpoint: null,
      asOfTimestampIso: null,
      coverageOfTotalSupplyPct: 0,
      isPartialSample: true,
      sampledNonZeroHolders: 0,
      sampledTotalCoinsVisited: 0,
      sampledGini: 0,
      sampledHhi: 0,
      largestSampleSharePct: 0,
      deployerAddress: null,
      deployerBalanceFormatted: 0,
      deployerSharedFunderCount: 0,
      creatorDirectSupplyPct: 0,
      deployerFundedSupplyPct: 0,
      duplicateAddressesCollapsed: 0,
      holders: [],
      liquiditySummary: {
        poolCount: 0,
        totalLiquidityUsd: 0,
        totalVolume24hUsd: 0,
        topDex: '—',
        fdvUsd: 0,
      },
      concentrationReport: {
        coinType: cleanCoinType,
        totalHoldersSampled: 0,
        giniCoefficient: 0,
        hhiIndex: 0,
        top10SharePct: 0,
        clusters: [],
      },
    };
  }
}
