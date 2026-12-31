import { afterEach, describe, expect, it, vi } from 'vitest';
import { LOFI_COIN_TYPE, LOFI_FOUNDATION_TREASURY } from '@lofi-citadel/shared-types';
import {
  ALL_SUPPLY_CATEGORIES,
  classifyProviderLabelHint,
  isVerifiableBurnAddress,
} from '../../packages/sui-engine/src/live/entityRegistry.js';
import { padSuiHex64 } from '../../packages/sui-engine/src/live/protocolRegistry.js';
import {
  STALE_LIVE_EVIDENCE_MS,
  bigIntSharePct,
  buildExplainedClusters,
  classifySupplyHolder,
  enrichHolderReportWithExternalEvidence,
  inspectCoinHoldersAndLpLive,
  reconcileSupplyBreakdown,
  type SampledCoinHolder,
} from '../../packages/sui-engine/src/forensics/holderAndLpForensics.js';
import { sharedSuiTransport } from '../../packages/sui-engine/src/transport/suiTransportPool.js';
import {
  classifyForensicsServer,
  type ForensicsAttributionInput,
} from '../../packages/edge-intel/src/forensicsScoringServer.js';
import {
  evaluateTokenLpConcentration,
} from '../../apps/web/src/lib/tokenIntegrityRules.js';
import {
  buildEvidenceLedger,
  validateAttackHypotheses,
  type LiveCoinEvidence,
} from '../../apps/web/worker/aiOrchestratorEdge.js';
import worker, {
  _resetEdgeRateLimiterForTests,
  type Env,
} from '../../apps/web/worker/index.js';

const COIN_CT = '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::DEEP';
const CETUS_PKG = '0x1eabed72c53feb3805120a081dc15963c204dc8d091542592abaf7a35689b2fb';
const POOL_ADDR = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const DEPLOYER = '0xdddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd';
const UNKNOWN_1 = '0x9548232f9cebbc1eec56cfb25b99f61e17924b4908248c260c8d70100c59c70d';
const UNKNOWN_2 = '0x8cf2285fb2ae4a5dd23a0fd28dbd129917fcd59b04f6272ff2b5eb358349e5f2';
const CEX_1 = '0x60dd01bc037e2c1ea2aaf02187701f9f4453ba323338d2f2f521957065b0984d';
const CEX_2 = '0xc027db2ba285799cebe995dddb41d81102a1ca1d20bc4eebe42401c2b30b9bf7';
const LOCK_ADDR = '0x1111111111111111111111111111111111111111111111111111111111111111';
const TREASURY_ADDR = padSuiHex64(LOFI_FOUNDATION_TREASURY);
const DEAD_LIKE = '0x000000000000000000000000000000000000000000000000000000000000dead';
const ZERO_ADDR = '0x0000000000000000000000000000000000000000000000000000000000000000';

const TOTAL_10B = 10_000_000_000_000_000n; // 10B * 1e6

function makeHolder(overrides: Partial<SampledCoinHolder> & { address: string; balanceRaw: string }): SampledCoinHolder {
  const raw = BigInt(overrides.balanceRaw);
  const pct = bigIntSharePct(raw, TOTAL_10B, 4);
  return {
    suins: null,
    coinType: COIN_CT,
    balanceFormatted: Number(raw / 1_000_000n),
    shareOfTotalSupplyPct: pct,
    shareOfTotalSupplyPctOrNull: pct,
    shareOfSamplePct: 100,
    shareOfObservedSamplePct: 100,
    isDeployer: false,
    isPool: false,
    deployerCoFunded: false,
    proofTxDigest: null,
    relationshipLabel: 'UNKNOWN_UNATTRIBUTED',
    evidenceTier: 'INCONCLUSIVE',
    relationshipExplanation: {
      label: 'UNKNOWN_UNATTRIBUTED',
      evidenceTier: 'INCONCLUSIVE',
      reasonSummary: 'Test holder fixture',
      evidenceTxDigest: null,
      assetType: COIN_CT,
      caveat: 'Test caveat',
    },
    primaryCategory: 'UNKNOWN_UNVERIFIED',
    verificationStatus: 'UNVERIFIED',
    confidenceLevel: 'NONE',
    evidenceSource: 'Test Fixture',
    evidenceRef: null,
    classificationReason: 'Test fixture',
    ...overrides,
  };
}

function baseAttribution(overrides: Partial<ForensicsAttributionInput>): ForensicsAttributionInput {
  return {
    supplyBasis: 'total_supply',
    coverageOfTotalSupplyPct: 85,
    attributionConfidence: 'HIGH',
    categories: [],
    deployerUnlockedPct: 0,
    teamInsiderUnlockedPct: 0,
    unknownLargestSinglePct: 0,
    unknownCombinedTopPct: 0,
    deployerFundedHeuristicPct: 0,
    lpPoolPct: 0,
    treasuryPct: 0,
    lockedVerifiedPct: 0,
    lockedUnverifiedPct: 0,
    cexCustodyPct: 0,
    bridgeOrStakingPct: 0,
    burnPct: 0,
    protocolSystemPct: 0,
    lpHasSinglePositionRisk: false,
    treasurySpendableUnrestricted: false,
    hasStaleEvidenceOnLargeHolder: false,
    topLargeHolders: [],
    ...overrides,
  };
}

function baseCleanScoreInput(attribution: ForensicsAttributionInput) {
  return {
    coverageOfTotalSupplyPct: attribution.coverageOfTotalSupplyPct ?? 0,
    largestNonPoolHolderPct: 44, // Intentionally set to 44 to prove old scalar rule does NOT blindly fire!
    deployerCoFundedCount: 0,
    pingPongVolumeSharePct: 0,
    top3WalletVolumeSharePct: 20,
    sameBlockBurstCount: 0,
    hasActiveDenyCap: false,
    hasMutableTreasuryCap: false,
    sellBackRetentionPct: 99.6,
    attribution,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('GLACIER Holder Attribution — 14 Mandatory Failure Cases & Supply Reconciliation', () => {
  it('Case 1: 44% verified LP balance is NOT insider risk; separate LP withdrawal review applies', () => {
    const cls = classifySupplyHolder({
      address: POOL_ADDR,
      coinType: COIN_CT,
      isDeployer: false,
      isPool: false,
      deployerKnown: true,
      shareOfTotalSupplyPct: 44,
      verifiedPoolInfo: { poolId: POOL_ADDR, dex: 'Cetus CLMM', verifiedOnChain: true, lpPositionCount: 18, quoteReserveUsd: 250_000 },
    });
    expect(cls.primaryCategory).toBe('DEX_LIQUIDITY_POOL');
    expect(cls.verificationStatus).toBe('ONCHAIN_VERIFIED');

    const verdict = classifyForensicsServer(baseCleanScoreInput(baseAttribution({
      lpPoolPct: 44,
      categories: [{ category: 'DEX_LIQUIDITY_POOL', sharePctOfTotalSupply: 44, sharePctOfObservedSample: 44, addressCount: 1, addresses: [POOL_ADDR] }],
    })));
    expect(verdict.category).toBe('TRADEABLE');
    expect(verdict.flags).toEqual([]);
    expect(verdict.warnings.some((w) => w.code === 'LP_CONTROL_REVIEW' && w.severity === 'info')).toBe(true);

    // Separate single-LP withdrawal risk IS still flagged!
    const singleLpVerdict = classifyForensicsServer(baseCleanScoreInput(baseAttribution({
      lpPoolPct: 44,
      lpHasSinglePositionRisk: true,
      categories: [{ category: 'DEX_LIQUIDITY_POOL', sharePctOfTotalSupply: 44, sharePctOfObservedSample: 44, addressCount: 1, addresses: [POOL_ADDR] }],
    })));
    expect(singleLpVerdict.category).toBe('CAUTION');
    expect(singleLpVerdict.warnings.some((w) => w.code === 'LP_CONTROL_REVIEW' && w.severity === 'medium')).toBe(true);
  });

  it('Case 2: 44% verified treasury balance is scoped by coinType, NOT insider risk, and flags authority/spending review', () => {
    const clsLofi = classifySupplyHolder({
      address: TREASURY_ADDR,
      coinType: LOFI_COIN_TYPE,
      isDeployer: false,
      isPool: false,
      deployerKnown: true,
      shareOfTotalSupplyPct: 44,
    });
    expect(clsLofi.primaryCategory).toBe('PROTOCOL_TREASURY');
    expect(clsLofi.verificationStatus).toBe('REGISTRY_VERIFIED');
    expect(clsLofi.treasuryDetails?.note).toMatch(/NOT automatically proven safe/i);

    // Must NOT mislabel Lofi Foundation Treasury as $DEEP's protocol treasury!
    const clsDeep = classifySupplyHolder({
      address: TREASURY_ADDR,
      coinType: COIN_CT,
      isDeployer: false,
      isPool: false,
      deployerKnown: true,
      shareOfTotalSupplyPct: 44,
    });
    expect(clsDeep.primaryCategory).toBe('UNKNOWN_UNVERIFIED');

    const verdict = classifyForensicsServer(baseCleanScoreInput(baseAttribution({
      treasuryPct: 44,
      treasurySpendableUnrestricted: true,
      categories: [{ category: 'PROTOCOL_TREASURY', sharePctOfTotalSupply: 44, sharePctOfObservedSample: 44, addressCount: 1, addresses: [TREASURY_ADDR] }],
    })));
    expect(verdict.category).toBe('TRADEABLE');
    expect(verdict.warnings.some((w) => w.code === 'TREASURY_AUTHORITY_REVIEW' && w.severity === 'medium')).toBe(true);

    // Unverified treasury authority/multisig explicitly says UNVERIFIED
    const unverifiedAuth = classifyForensicsServer(baseCleanScoreInput(baseAttribution({
      treasuryPct: 44,
      treasuryAuthorityUnverified: true,
      categories: [{ category: 'PROTOCOL_TREASURY', sharePctOfTotalSupply: 44, sharePctOfObservedSample: 44, addressCount: 1, addresses: [TREASURY_ADDR] }],
    })));
    expect(unverifiedAuth.warnings.find((w) => w.code === 'TREASURY_AUTHORITY_REVIEW')?.whatWasDetected).toMatch(/UNVERIFIED on-chain/i);
  });

  it('Case 3: 44% verified locked/vesting allocation is excluded from insider risk with schedule/admin review', () => {
    const cls = classifySupplyHolder({
      address: LOCK_ADDR,
      coinType: COIN_CT,
      isDeployer: false,
      isPool: false,
      deployerKnown: true,
      shareOfTotalSupplyPct: 44,
      lockEvidence: {
        verified: true,
        mechanism: 'LinearVesting<DEEP>',
        beneficiary: 'Ecosystem Foundation',
        unlockSchedule: '72m linear after 12m cliff',
        adminPrivileges: 'None (immutable)',
        note: 'Verified immutable vesting contract.',
      },
    });
    expect(cls.primaryCategory).toBe('LOCKED_VESTING_CONTRACT');
    expect(cls.isLockedVerified).toBe(true);
    expect(cls.isUnlockedControl).toBe(false);

    const verdict = classifyForensicsServer(baseCleanScoreInput(baseAttribution({
      lockedVerifiedPct: 44,
      categories: [{ category: 'LOCKED_VESTING_CONTRACT', sharePctOfTotalSupply: 44, sharePctOfObservedSample: 44, addressCount: 1, addresses: [LOCK_ADDR] }],
    })));
    expect(verdict.category).toBe('TRADEABLE');
    expect(verdict.flags).toEqual([]);
    expect(verdict.warnings.some((w) => w.code === 'LOCKED_SUPPLY_NOTE')).toBe(true);
  });

  it('Case 4: 44% centralized exchange custody balance is classified as pooled custody (not 1 person)', () => {
    const cls = classifySupplyHolder({
      address: CEX_1,
      coinType: COIN_CT,
      isDeployer: false,
      isPool: false,
      deployerKnown: true,
      shareOfTotalSupplyPct: 44,
      providerLabel: 'Binance Hot Wallet 20',
      providerSource: 'Tide Indexer',
    });
    expect(cls.primaryCategory).toBe('CEX_CUSTODY');
    expect(cls.verificationStatus).toBe('PROVIDER_LABELLED');
    expect(cls.confidenceLevel).toBe('MEDIUM');
    expect(cls.secondaryLabels).toContain('EXCHANGE_HOT_WALLET');
    expect(cls.classificationReason).toMatch(/pooled exchange customer custody/i);

    const verdict = classifyForensicsServer(baseCleanScoreInput(baseAttribution({
      cexCustodyPct: 44,
      categories: [{ category: 'CEX_CUSTODY', sharePctOfTotalSupply: 44, sharePctOfObservedSample: 44, addressCount: 1, addresses: [CEX_1] }],
    })));
    expect(verdict.category).toBe('TRADEABLE');
    expect(verdict.flags).toEqual([]);
    expect(verdict.warnings.some((w) => w.code === 'CEX_CUSTODY_NOTE')).toBe(true);
  });

  it('Case 5: 44% verified deployer-controlled unlocked balance remains a serious concentration risk', () => {
    const cls = classifySupplyHolder({
      address: DEPLOYER,
      coinType: COIN_CT,
      isDeployer: true,
      isPool: false,
      deployerKnown: true,
      shareOfTotalSupplyPct: 44,
    });
    expect(cls.primaryCategory).toBe('DEPLOYER_CREATOR');
    expect(cls.isUnlockedControl).toBe(true);

    const standalone = classifyForensicsServer(baseCleanScoreInput(baseAttribution({
      deployerUnlockedPct: 44,
      categories: [{ category: 'DEPLOYER_CREATOR', sharePctOfTotalSupply: 44, sharePctOfObservedSample: 44, addressCount: 1, addresses: [DEPLOYER] }],
    })));
    expect(standalone.category).toBe('CAUTION');
    expect(standalone.warnings.some((w) => w.code === 'DEPLOYER_UNLOCKED_CONCENTRATION' && w.severity === 'high')).toBe(true);

    // Paired with mutable TreasuryCap it escalates to HIGH_RISK!
    const compounded = classifyForensicsServer({
      ...baseCleanScoreInput(baseAttribution({
        deployerUnlockedPct: 44,
        categories: [{ category: 'DEPLOYER_CREATOR', sharePctOfTotalSupply: 44, sharePctOfObservedSample: 44, addressCount: 1, addresses: [DEPLOYER] }],
      })),
      hasMutableTreasuryCap: true,
    });
    expect(compounded.category).toBe('HIGH_RISK');
  });

  it('Case 6: 44% completely unknown balance stays UNKNOWN / INSUFFICIENT ATTRIBUTION (neither safe nor false HIGH_RISK)', () => {
    const cls = classifySupplyHolder({
      address: UNKNOWN_1,
      coinType: COIN_CT,
      isDeployer: false,
      isPool: false,
      deployerKnown: true,
      shareOfTotalSupplyPct: 44.61,
    });
    // Must NOT be falsely called INDIVIDUAL_PUBLIC_HOLDER, LP, treasury, or locked!
    expect(cls.primaryCategory).toBe('UNKNOWN_UNVERIFIED');
    expect(cls.verificationStatus).toBe('UNVERIFIED');

    const verdict = classifyForensicsServer(baseCleanScoreInput(baseAttribution({
      coverageOfTotalSupplyPct: 78.6,
      attributionConfidence: 'INSUFFICIENT',
      unknownLargestSinglePct: 44.61,
      unknownCombinedTopPct: 55,
      categories: [{ category: 'UNKNOWN_UNVERIFIED', sharePctOfTotalSupply: 44.61, sharePctOfObservedSample: 56, addressCount: 1, addresses: [UNKNOWN_1] }],
    })));
    expect(verdict.category).toBe('TRADEABLE');
    expect(verdict.attributionStatus).toBe('INSUFFICIENT_ATTRIBUTION');
    expect(verdict.confidenceLabel).toBe('PARTIAL_SAMPLE');
    expect(verdict.warnings.some((w) => w.code === 'UNKNOWN_LARGE_HOLDER' && w.addresses.includes(UNKNOWN_1))).toBe(true);
  });

  it('Case 7: Six unknown wallets combining to 44% trigger UNKNOWN / INSUFFICIENT ATTRIBUTION warning', () => {
    const sixAddrs = Array.from({ length: 6 }, (_, i) => `0x${String(i + 10).padStart(64, '0')}`);
    const verdict = classifyForensicsServer(baseCleanScoreInput(baseAttribution({
      coverageOfTotalSupplyPct: 82,
      attributionConfidence: 'MEDIUM',
      unknownLargestSinglePct: 8,
      unknownCombinedTopPct: 44,
      categories: [{ category: 'UNKNOWN_UNVERIFIED', sharePctOfTotalSupply: 44, sharePctOfObservedSample: 53, addressCount: 6, addresses: sixAddrs }],
    })));
    expect(verdict.attributionStatus).toBe('INSUFFICIENT_ATTRIBUTION');
    const unk = verdict.warnings.find((w) => w.code === 'UNKNOWN_LARGE_HOLDER');
    expect(unk).toBeDefined();
    expect(unk!.supplyPct).toBe(44);
    expect(unk!.addresses.length).toBe(6);
  });

  it('Case 8: Mixed-classification cluster flags isMixedClassification and keeps each member category distinct', () => {
    const hPool = makeHolder({ address: POOL_ADDR, balanceRaw: '2000000000000000', primaryCategory: 'DEX_LIQUIDITY_POOL', verificationStatus: 'ONCHAIN_VERIFIED', isPool: true });
    const hCex = makeHolder({ address: CEX_1, balanceRaw: '1400000000000000', primaryCategory: 'CEX_CUSTODY', verificationStatus: 'PROVIDER_LABELLED' });
    const hUnk = makeHolder({ address: UNKNOWN_1, balanceRaw: '1000000000000000', primaryCategory: 'UNKNOWN_UNVERIFIED', verificationStatus: 'UNVERIFIED' });

    const clusters = buildExplainedClusters({
      holders: [hPool, hCex, hUnk],
      totalSupplyRaw: TOTAL_10B,
      observedSupplyRaw: 4_400_000_000_000_000n,
      deployerAddress: DEPLOYER,
      explicitGroups: [{
        clusterId: 'mixed-test',
        label: 'Mixed Graph Neighborhood',
        addresses: [POOL_ADDR, CEX_1, UNKNOWN_1],
        relationshipBasis: 'Shared recent transfer hop',
        provesWhat: 'Funds moved across these addresses in sequence.',
        doesNotProveWhat: 'Does NOT prove common beneficial ownership.',
      }],
    });
    const mixed = clusters.find((c) => c.clusterId === 'mixed-test');
    expect(mixed).toBeDefined();
    expect(mixed!.isMixedClassification).toBe(true);
    expect(mixed!.commonOwnershipProven).toBe(false);
    expect(mixed!.combinedSharePct).toBeCloseTo(44, 3);
    expect(mixed!.members?.map((m) => m.primaryCategory)).toEqual(['DEX_LIQUIDITY_POOL', 'CEX_CUSTODY', 'UNKNOWN_UNVERIFIED']);
    expect(mixed!.suspicious).toBe(false);
  });

  it('Case 9: Strict partial coverage (<100% including 99.999%) stays partial', () => {
    const almostAll = 9_999_999_000_000_000n;
    const h = makeHolder({ address: POOL_ADDR, balanceRaw: almostAll.toString(), primaryCategory: 'DEX_LIQUIDITY_POOL', verificationStatus: 'ONCHAIN_VERIFIED' });
    const sb = reconcileSupplyBreakdown({ holders: [h], totalSupplyRaw: TOTAL_10B, decimals: 6 });
    expect(sb.isReconciled).toBe(true);
    expect(sb.coverageOfTotalSupplyPct).toBeLessThan(100);
    expect(BigInt(sb.unobservedRemainderRaw!)).toBe(1_000_000_000n);
  });

  it('Case 10 & 12: Missing total supply yields sample_only — NEVER misrepresented as total supply concentration', () => {
    const h = makeHolder({
      address: UNKNOWN_1,
      balanceRaw: '850000000000',
      shareOfTotalSupplyPct: 0,
      shareOfTotalSupplyPctOrNull: null,
      shareOfSamplePct: 85,
      shareOfObservedSamplePct: 85,
    });
    const sb = reconcileSupplyBreakdown({ holders: [h], totalSupplyRaw: 0n, decimals: 6 });
    expect(sb.denominatorBasis).toBe('observed_sample_only');
    expect(sb.totalSupplyRaw).toBeNull();
    expect(sb.coverageOfTotalSupplyPct).toBeNull();
    expect(sb.attributionConfidence).toBe('INSUFFICIENT');
    expect(sb.categories.every((c) => c.shareOfTotalSupplyPct === null)).toBe(true);

    const verdict = classifyForensicsServer(baseCleanScoreInput(baseAttribution({
      supplyBasis: 'sample_only',
      coverageOfTotalSupplyPct: null,
      attributionConfidence: 'INSUFFICIENT',
    })));
    expect(verdict.attributionStatus).toBe('INSUFFICIENT_ATTRIBUTION');
    expect(verdict.confidenceLabel).toBe('LIMITED');
    expect(verdict.warnings.some((w) => w.code === 'TOTAL_SUPPLY_UNAVAILABLE')).toBe(true);
    expect(verdict.warnings.some((w) => w.code === 'DEPLOYER_UNLOCKED_CONCENTRATION')).toBe(false);

    // tokenIntegrityRules also refuses sample_only!
    expect(evaluateTokenLpConcentration({
      directPools: null,
      holderReport: {
        live: true,
        supplyBasis: 'sample_only',
        holders: [{ isPool: false, isDeployer: true, deployerCoFunded: false, primaryCategory: 'DEPLOYER_CREATOR', shareOfTotalSupplyPct: 90, shareOfTotalSupplyPctOrNull: null }],
      },
    })).toBeNull();
  });

  it('Case 11: Duplicate addresses (padded vs unpadded) and overlapping clusters never double-count balances', () => {
    const shortAddr = '0x2';
    const paddedAddr = padSuiHex64('0x2');
    const h1 = makeHolder({ address: shortAddr, balanceRaw: '1000000000000000', primaryCategory: 'PROTOCOL_SYSTEM_CONTRACT' });
    const h2 = makeHolder({ address: paddedAddr, balanceRaw: '1000000000000000', primaryCategory: 'PROTOCOL_SYSTEM_CONTRACT' });
    const h3 = makeHolder({ address: CEX_1, balanceRaw: '2000000000000000', primaryCategory: 'CEX_CUSTODY' });

    const sb = reconcileSupplyBreakdown({ holders: [h1, h2, h3], totalSupplyRaw: TOTAL_10B, decimals: 6 });
    expect(sb.duplicateAddressesCollapsed).toBe(1);
    expect(sb.isReconciled).toBe(true);
    expect(BigInt(sb.observedSupplyRaw)).toBe(3_000_000_000_000_000n);
    expect(BigInt(sb.unobservedRemainderRaw!)).toBe(7_000_000_000_000_000n);
    expect(sb.categories.length).toBe(ALL_SUPPLY_CATEGORIES.length);

    // BigInt precision above 2^53 - 1
    const maxU64 = 18_446_744_073_709_551_615n;
    const partA = maxU64 - 1n;
    const partB = 1n;
    const bigSb = reconcileSupplyBreakdown({
      holders: [
        makeHolder({ address: CEX_1, balanceRaw: partA.toString(), primaryCategory: 'CEX_CUSTODY' }),
        makeHolder({ address: CEX_2, balanceRaw: partB.toString(), primaryCategory: 'CEX_CUSTODY' }),
      ],
      totalSupplyRaw: maxU64,
      decimals: 9,
    });
    expect(bigSb.isReconciled).toBe(true);
    expect(bigSb.observedSupplyRaw).toBe(maxU64.toString());

    // Accounting anomaly when observed > reported total supply
    const anom = reconcileSupplyBreakdown({
      holders: [makeHolder({ address: CEX_1, balanceRaw: '11000000000000000' })],
      totalSupplyRaw: TOTAL_10B,
      decimals: 6,
    });
    expect(anom.accountingAnomaly).toBe(true);
    expect(anom.isReconciled).toBe(false);
    expect(anom.attributionConfidence).toBe('INSUFFICIENT');

    // Overlapping clusters: shared address appears in both clusters without double-counting total supply
    const overlapClusters = buildExplainedClusters({
      holders: [h2, h3],
      totalSupplyRaw: TOTAL_10B,
      observedSupplyRaw: 3_000_000_000_000_000n,
      deployerAddress: DEPLOYER,
      explicitGroups: [
        { clusterId: 'g-a', label: 'Group A', addresses: [paddedAddr, CEX_1], relationshipBasis: 'Edge A', provesWhat: 'Edge A', doesNotProveWhat: 'Ownership' },
        { clusterId: 'g-b', label: 'Group B', addresses: [paddedAddr], relationshipBasis: 'Edge B', provesWhat: 'Edge B', doesNotProveWhat: 'Ownership' },
      ],
    });
    expect(overlapClusters.find((c) => c.clusterId === 'g-a')?.addresses).toContain(paddedAddr);
    expect(overlapClusters.find((c) => c.clusterId === 'g-b')?.addresses).toContain(paddedAddr);
    expect(BigInt(sb.observedSupplyRaw)).toBe(3_000_000_000_000_000n); // still 30%, NOT 40%!
  });

  it('Case 13: Provider label claiming "Locked" / "Vesting" without on-chain lock contract stays UNKNOWN_UNVERIFIED', () => {
    const hint = classifyProviderLabelHint('Team Locked Vesting Wallet');
    expect(hint?.category).toBe('UNKNOWN_UNVERIFIED');
    expect(hint?.secondaryLabels).toContain('PROVIDER_TAG_LOCKED_UNVERIFIED');

    const cls = classifySupplyHolder({
      address: UNKNOWN_2,
      coinType: COIN_CT,
      isDeployer: false,
      isPool: false,
      deployerKnown: true,
      shareOfTotalSupplyPct: 44,
      providerLabel: 'Ecosystem Locked Vesting',
      providerSource: 'Third-Party Tag',
    });
    expect(cls.primaryCategory).toBe('UNKNOWN_UNVERIFIED');
    expect(cls.isLockedVerified).toBe(false);
    expect(cls.lockDetails?.verified).toBe(false);

    const verdict = classifyForensicsServer(baseCleanScoreInput(baseAttribution({
      lockedUnverifiedPct: 44,
      unknownLargestSinglePct: 44,
      categories: [{ category: 'UNKNOWN_UNVERIFIED', sharePctOfTotalSupply: 44, sharePctOfObservedSample: 100, addressCount: 1, addresses: [UNKNOWN_2] }],
    })));
    expect(verdict.warnings.some((w) => w.code === 'UNVERIFIED_LOCK_CLAIM')).toBe(true);
    expect(verdict.attributionStatus).toBe('INSUFFICIENT_ATTRIBUTION');
  });

  it('Case 14: Stale evidence downgrades confidence and emits STALE_EVIDENCE warning', () => {
    const nowMs = Date.parse('2026-12-31T12:00:00Z');
    const staleIso = new Date(nowMs - STALE_LIVE_EVIDENCE_MS - 3_600_000).toISOString();
    const cls = classifySupplyHolder({
      address: CEX_1,
      coinType: COIN_CT,
      isDeployer: false,
      isPool: false,
      deployerKnown: true,
      shareOfTotalSupplyPct: 22,
      providerLabel: 'Bybit Hot Wallet 1',
      providerSource: 'Tide Indexer',
      lastVerifiedAtIso: staleIso,
      nowMs,
    });
    expect(cls.evidenceStale).toBe(true);
    expect(cls.secondaryLabels).toContain('STALE_EVIDENCE');
    expect(cls.confidenceLevel).toBe('LOW'); // downgraded from MEDIUM

    const verdict = classifyForensicsServer(baseCleanScoreInput(baseAttribution({
      cexCustodyPct: 22,
      hasStaleEvidenceOnLargeHolder: true,
      categories: [{ category: 'CEX_CUSTODY', sharePctOfTotalSupply: 22, sharePctOfObservedSample: 100, addressCount: 1, addresses: [CEX_1], staleEvidence: true }],
    })));
    expect(verdict.warnings.some((w) => w.code === 'STALE_EVIDENCE')).toBe(true);
    expect(verdict.attributionStatus).toBe('PARTIAL_ATTRIBUTION');
  });

  it('Burn address verification rejects 0xdead / low-activity EOAs and only accepts verifiable inaccessibility', () => {
    expect(isVerifiableBurnAddress(ZERO_ADDR).verified).toBe(true);
    expect(isVerifiableBurnAddress(DEAD_LIKE).verified).toBe(false);
    expect(isVerifiableBurnAddress(UNKNOWN_1).verified).toBe(false);
    expect(isVerifiableBurnAddress(UNKNOWN_1, { verifiedInaccessible: true, ownerKind: 'Immutable' }).verified).toBe(true);
    expect(classifyProviderLabelHint('Community Burn Address')?.category).toBe('UNKNOWN_UNVERIFIED');
  });

  it('Live Tide schema adapter preserves owner.label, parts, asOf checkpoint, and ranks > 20 without truncating CEX wallets', async () => {
    vi.stubGlobal('window', { location: { origin: 'https://loficitadel.tgbakash64.workers.dev' } });
    vi.spyOn(sharedSuiTransport, 'graphql').mockImplementation(async (_net, query) => {
      if (query.includes('coinMetadata')) {
        return { data: { coinMetadata: { symbol: 'DEEP', name: 'DeepBook', decimals: 6, description: '', iconUrl: '', supply: TOTAL_10B.toString() } }, latencyMs: 5, endpointUrl: 'mock' } as never;
      }
      if (query.includes('ProbeHolderObjs')) {
        return {
          data: {
            o0: null,
            o1: { owner: { __typename: 'Shared' }, asMoveObject: { contents: { type: { repr: `${CETUS_PKG}::pool::Pool<${COIN_CT}, 0x2::sui::SUI>` } } } },
          },
          latencyMs: 5,
          endpointUrl: 'mock',
        } as never;
      }
      return { data: {}, latencyMs: 5, endpointUrl: 'mock' } as never;
    });

    const fillerItems = Array.from({ length: 24 }, (_, i) => ({
      rank: i + 3,
      owner: {
        address: `0x${String(i + 100).padStart(64, '0')}`,
        name: null,
        label: i === 22 ? 'Gate Hot Wallet 1' : null,
      },
      balance: { amountRaw: '10000000000000' },
      kind: 'wallet',
      parts: { wallet: 10000000 },
    }));

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/api/edge/intel/coin-holders')) {
        return new Response(
          JSON.stringify({
            coinType: COIN_CT,
            holderCount: 93788,
            top10Pct: 67.75,
            asOf: { checkpoint: 361917373, timestamp: new Date().toISOString() },
            items: [
              { rank: 1, owner: { address: UNKNOWN_1, label: null, name: null }, balance: { amountRaw: '4461000000000000' }, kind: 'wallet', parts: { wallet: 4461000000 } },
              { rank: 2, owner: { address: POOL_ADDR, label: null, name: null }, balance: { amountRaw: '300000000000000' }, kind: 'contract' },
              ...fillerItems,
              { rank: 27, owner: { address: UNKNOWN_1, label: null, name: null }, balance: { amountRaw: '4461000000000000' }, kind: 'wallet' }, // duplicate row!
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }));

    const rep = await inspectCoinHoldersAndLpLive({ coinType: COIN_CT, decimals: 6, network: 'mainnet' });
    expect(rep.live).toBe(true);
    expect(rep.asOfCheckpoint).toBe(361917373);
    expect(rep.indexedHolderCount).toBe(93788);
    expect(rep.duplicateAddressesCollapsed).toBe(1);
    expect(rep.supplyBreakdown?.isReconciled).toBe(true);
    expect(rep.holders.find((h) => h.address === UNKNOWN_1)?.primaryCategory).toBe('UNKNOWN_UNVERIFIED');
    expect(rep.holders.find((h) => h.address === POOL_ADDR)?.primaryCategory).toBe('DEX_LIQUIDITY_POOL');
    expect(rep.holders.find((h) => h.providerLabel === 'Gate Hot Wallet 1')?.primaryCategory).toBe('CEX_CUSTODY');

    // Late enrichment via directPools upgrades pool details cleanly
    const enriched = enrichHolderReportWithExternalEvidence(rep, {
      verifiedPools: [{ poolId: POOL_ADDR, dex: 'Cetus CLMM', verifiedOnChain: true, lpPositionCount: 12, quoteReserveUsd: 100_000 }],
    });
    expect(enriched.holders.find((h) => h.address === POOL_ADDR)?.poolDetails?.lpPositionCount).toBe(12);
  });

  it('AI evidence ledger consumes structured holder attribution (ATTR-*) and rejects hallucinated claims', () => {
    const ev: LiveCoinEvidence = {
      target: COIN_CT,
      packageId: COIN_CT.split('::')[0]!,
      symbol: 'DEEP',
      name: 'DeepBook',
      description: '',
      injectionDetected: false,
      mystenBlocked: false,
      caps: [],
      hasActiveDenyCap: false,
      hasMutableTreasuryCap: false,
      packageVersion: 1,
      modulesTruncated: false,
      sampledModuleCount: 4,
      mutableGetterFns: [],
      publicFlashWithoutReceiptFns: [],
      unauthedOracleMutatorFns: [],
      vaultAccountingMutatorFns: [],
      coinDrainRiskFns: [],
      adminEmergencyWithdrawFns: [],
      unauthedCoinDrainFns: [],
      liquidityUsd: 1_500_000,
      priceUsd: 0.01,
      volume24hUsd: 250_000,
      holderAttribution: {
        supplyBasis: 'total_supply',
        coverageOfTotalSupplyPct: 78.6,
        attributionStatus: 'INSUFFICIENT_ATTRIBUTION',
        attributionConfidence: 'INSUFFICIENT',
        categories: [
          { category: 'UNKNOWN_UNVERIFIED', sharePctOfTotalSupply: 44.61, sharePctOfObservedSample: 56.7, addressCount: 1 },
          { category: 'CEX_CUSTODY', sharePctOfTotalSupply: 3.9, sharePctOfObservedSample: 5.0, addressCount: 9 },
        ],
        topWarnings: [
          {
            code: 'UNKNOWN_LARGE_HOLDER',
            severity: 'medium',
            whatWasDetected: 'Largest unattributed address holds 44.6% of total supply.',
            classification: 'UNKNOWN_UNVERIFIED',
            supportingEvidence: 'No entity label verified.',
            whatRemainsUnknown: 'Beneficial owner identity.',
          },
        ],
      },
    };
    const ledger = buildEvidenceLedger(ev);
    expect(ledger.some((l) => l.id === 'ATTR-1' && l.citation.includes('44.61%'))).toBe(true);
    const validated = validateAttackHypotheses(
      [
        { evidenceId: 'ATTR-1', vector: 'Unattributed Supply', citation: '44.61% of total supply', scenario: 'Identity remains unknown.', severity: 'medium' },
        { evidenceId: 'FAKE-99', vector: 'Made Up Rug', citation: '100% insider', scenario: 'Invented label', severity: 'high' },
      ],
      ledger,
    );
    expect(validated.length).toBe(1);
    expect(validated[0]?.evidenceId).toBe('ATTR-1');
  });

  it('tokenIntegrityRules excludes verified LP, treasury, locked, CEX, bridge, staking, and burn from creator concentration', () => {
    const res = evaluateTokenLpConcentration({
      directPools: null,
      holderReport: {
        live: true,
        supplyBasis: 'total_supply',
        holders: [
          { isPool: true, isDeployer: false, deployerCoFunded: false, primaryCategory: 'DEX_LIQUIDITY_POOL', shareOfTotalSupplyPct: 44 },
          { isPool: false, isDeployer: false, deployerCoFunded: false, primaryCategory: 'PROTOCOL_TREASURY', shareOfTotalSupplyPct: 20 },
          { isPool: false, isDeployer: false, deployerCoFunded: false, primaryCategory: 'LOCKED_VESTING_CONTRACT', isLockedVerified: true, shareOfTotalSupplyPct: 15 },
          { isPool: false, isDeployer: false, deployerCoFunded: false, primaryCategory: 'CEX_CUSTODY', shareOfTotalSupplyPct: 10 },
          { isPool: false, isDeployer: false, deployerCoFunded: false, primaryCategory: 'BRIDGE_ESCROW', shareOfTotalSupplyPct: 3 },
          { isPool: false, isDeployer: false, deployerCoFunded: false, primaryCategory: 'STAKING_REWARD_CONTRACT', shareOfTotalSupplyPct: 3 },
          { isPool: false, isDeployer: false, deployerCoFunded: false, primaryCategory: 'BURN_DEAD_ADDRESS', shareOfTotalSupplyPct: 2 },
        ],
      },
    });
    expect(res?.creatorSupplyConcentrated).toBe(false);
    expect(res?.creatorSupplyPct).toBe(0);

    // Explicit shareOfTotalSupplyPctOrNull: null MUST NOT fall back to shareOfTotalSupplyPct
    const nullCheck = evaluateTokenLpConcentration({
      directPools: null,
      holderReport: {
        live: true,
        supplyBasis: 'total_supply',
        holders: [
          { isPool: false, isDeployer: true, deployerCoFunded: false, primaryCategory: 'DEPLOYER_CREATOR', shareOfTotalSupplyPct: 45, shareOfTotalSupplyPctOrNull: null },
        ],
      },
    });
    expect(nullCheck?.creatorSupplyPct).toBe(0);
    expect(nullCheck?.creatorSupplyConcentrated).toBe(false);
  });

  it('Round 2 regressions: CEX+lock label tag, DEEP_FAKE pool boundary, probed fake pool downgrade, and enrich preservation', () => {
    // 1. Combined CEX custody qualifier + "Locked" label keeps CEX_CUSTODY AND flags unverified lock claim;
    //    bare exchange name + "Locked Staking" (no custody qualifier) stays conservatively UNKNOWN_UNVERIFIED.
    const cexHotLock = classifyProviderLabelHint('Binance Hot Wallet (Locked)');
    expect(cexHotLock?.category).toBe('CEX_CUSTODY');
    expect(cexHotLock?.secondaryLabels).toContain('PROVIDER_TAG_LOCKED_UNVERIFIED');
    expect(cexHotLock?.secondaryLabels).toContain('UNLOCK_SCHEDULE_UNVERIFIED');
    expect(cexHotLock?.explanation).toMatch(/NOT verified on-chain/i);

    const cexLockNoQualifier = classifyProviderLabelHint('Binance Locked Staking');
    expect(cexLockNoQualifier?.category).toBe('UNKNOWN_UNVERIFIED');
    expect(cexLockNoQualifier?.secondaryLabels).toContain('PROVIDER_TAG_LOCKED_UNVERIFIED');

    // 2. DEEP_FAKE Move pool struct MUST NOT classify holder as a DEEP LP pool
    const fakeCoinPool = classifySupplyHolder({
      address: POOL_ADDR,
      coinType: COIN_CT,
      isDeployer: false,
      isPool: false,
      deployerKnown: true,
      directObjectInfo: {
        isMoveObject: true,
        ownerKind: 'Shared',
        objectType: `${CETUS_PKG}::pool::Pool<${COIN_CT}_FAKE, 0x2::sui::SUI>`,
      },
    });
    expect(fakeCoinPool.primaryCategory).toBe('UNKNOWN_UNVERIFIED');

    // 3. Unverified DexScreener pair address probed as non-Move EOA is downgraded to UNKNOWN_UNVERIFIED
    const spoofedPair = classifySupplyHolder({
      address: UNKNOWN_1,
      coinType: COIN_CT,
      isDeployer: false,
      isPool: true,
      deployerKnown: true,
      shareOfTotalSupplyPct: 25,
      verifiedPoolInfo: { poolId: UNKNOWN_1, dex: 'DexScreener Pair', coinType: COIN_CT, verifiedOnChain: false },
      directObjectInfo: { isMoveObject: false, ownerKind: null, objectType: null },
    });
    expect(spoofedPair.primaryCategory).toBe('UNKNOWN_UNVERIFIED');
    expect(spoofedPair.isPoolNormalized).toBe(false);

    // 4. enrichHolderReportWithExternalEvidence deduplicates rows & preserves verified lock evidence
    const lockedHolder = makeHolder({
      address: LOCK_ADDR,
      balanceRaw: '3000000000000000',
      primaryCategory: 'LOCKED_VESTING_CONTRACT',
      verificationStatus: 'ONCHAIN_VERIFIED',
      isLockedVerified: true,
      lockDetails: {
        verified: true,
        mechanism: 'LinearVesting<DEEP>',
        beneficiary: 'Foundation',
        unlockSchedule: '48m linear',
        adminPrivileges: 'None',
        note: 'Verified immutable lock.',
      },
    });
    const dupPool = makeHolder({ address: POOL_ADDR, balanceRaw: '1000000000000000', primaryCategory: 'UNKNOWN_UNVERIFIED' });
    const enriched = enrichHolderReportWithExternalEvidence(
      {
        live: true,
        network: 'mainnet',
        coinType: COIN_CT,
        decimals: 6,
        supplyBasis: 'total_supply',
        totalSupplyRaw: TOTAL_10B.toString(),
        totalSupplyFormatted: 10_000_000_000,
        coverageOfTotalSupplyPct: 40,
        isPartialSample: true,
        sampledNonZeroHolders: 2,
        sampledTotalCoinsVisited: 2,
        sampledGini: 0.25,
        sampledHhi: 3000,
        largestSampleSharePct: 30,
        deployerAddress: DEPLOYER,
        deployerBalanceFormatted: 0,
        deployerSharedFunderCount: 0,
        creatorDirectSupplyPct: 0,
        deployerFundedSupplyPct: 0,
        holders: [lockedHolder, dupPool, dupPool],
        liquiditySummary: { poolCount: 0, totalLiquidityUsd: 0, totalVolume24hUsd: 0, topDex: '—', fdvUsd: 0 },
        concentrationReport: { coinType: COIN_CT, totalHoldersSampled: 2, giniCoefficient: 0.25, hhiIndex: 3000, top10SharePct: 40, clusters: [] },
      },
      {
        verifiedPools: [{ poolId: POOL_ADDR, dex: 'Cetus CLMM', verifiedOnChain: true, lpPositionCount: 5 }],
        custodyProbes: new Map([[padSuiHex64(LOCK_ADDR), { isMoveObject: true, ownerKind: 'Shared', objectType: null }]]),
      },
    );
    expect(enriched.holders.length).toBe(2);
    expect(enriched.supplyBreakdown?.duplicateAddressesCollapsed).toBe(1);
    expect(BigInt(enriched.supplyBreakdown!.observedSupplyRaw)).toBe(4_000_000_000_000_000n);
    expect(enriched.holders.find((h) => h.address === LOCK_ADDR)?.primaryCategory).toBe('LOCKED_VESTING_CONTRACT');
    expect(enriched.holders.find((h) => h.address === LOCK_ADDR)?.lockDetails?.unlockSchedule).toBe('48m linear');
    expect(enriched.holders.find((h) => h.address === POOL_ADDR)?.primaryCategory).toBe('DEX_LIQUIDITY_POOL');
  });

  it('Round 2 regressions: warnings never blame unrelated unknown addresses & AI accepts ATTR-* UNKNOWN citations', () => {
    const verdict = classifyForensicsServer({
      ...baseCleanScoreInput(baseAttribution({
        unknownLargestSinglePct: 44.61,
        deployerFundedHeuristicPct: 12,
        deployerFundedAddresses: [CEX_2],
        lockedUnverifiedPct: 15,
        lockedUnverifiedAddresses: [DEAD_LIKE],
        categories: [{ category: 'UNKNOWN_UNVERIFIED', sharePctOfTotalSupply: 71.61, sharePctOfObservedSample: 100, addressCount: 3, addresses: [UNKNOWN_1, CEX_2, DEAD_LIKE] }],
      })),
      deployerCoFundedCount: 2,
    });
    expect(verdict.warnings.find((w) => w.code === 'DEPLOYER_FUNDED_CLUSTER')?.addresses).toEqual([CEX_2]);
    expect(verdict.warnings.find((w) => w.code === 'UNVERIFIED_LOCK_CLAIM')?.addresses).toEqual([DEAD_LIKE]);

    // validateAttackHypotheses MUST accept ATTR-* citing "UNKNOWN / INSUFFICIENT ATTRIBUTION" while rejecting "none" and fake IDs
    const ledger = buildEvidenceLedger({
      target: COIN_CT,
      packageId: COIN_CT.split('::')[0]!,
      symbol: 'DEEP',
      name: 'DeepBook',
      description: '',
      injectionDetected: false,
      mystenBlocked: false,
      caps: [],
      hasActiveDenyCap: false,
      hasMutableTreasuryCap: false,
      packageVersion: 1,
      modulesTruncated: false,
      sampledModuleCount: 4,
      mutableGetterFns: [],
      publicFlashWithoutReceiptFns: [],
      unauthedOracleMutatorFns: [],
      vaultAccountingMutatorFns: [],
      coinDrainRiskFns: [],
      adminEmergencyWithdrawFns: [],
      unauthedCoinDrainFns: [],
      liquidityUsd: 1_500_000,
      priceUsd: 0.01,
      volume24hUsd: 250_000,
      holderAttribution: {
        supplyBasis: 'total_supply',
        coverageOfTotalSupplyPct: 78.6,
        attributionStatus: 'INSUFFICIENT_ATTRIBUTION',
        topWarnings: [{
          code: 'UNKNOWN_LARGE_HOLDER',
          severity: 'medium',
          whatWasDetected: '44.61% unattributed holder.',
          classification: 'UNKNOWN / INSUFFICIENT ATTRIBUTION',
          supportingEvidence: 'No entity label verified.',
          whatRemainsUnknown: 'Beneficial owner identity.',
        }],
      },
    });
    const attrItem = ledger.find((l) => l.kind === 'attribution')!;
    const out = validateAttackHypotheses(
      [
        { evidenceId: attrItem.id, vector: 'Unknown Large Holder', citation: 'UNKNOWN / INSUFFICIENT ATTRIBUTION', scenario: 'Owner unknown.', severity: 'medium' },
        { evidenceId: attrItem.id, vector: 'Bad Placeholder', citation: 'none', scenario: 'Should drop.', severity: 'medium' },
        { evidenceId: 'FAKE-99', vector: 'Fake', citation: '44%', scenario: 'Should drop.', severity: 'high' },
      ],
      ledger,
    );
    expect(out.length).toBe(1);
    expect(out[0]?.evidenceId).toBe(attrItem.id);
  });

  it('Worker HTTP integration: /api/edge/intel/forensics-score & /api/edge/ai/interrogate attribution paths', async () => {
    _resetEdgeRateLimiterForTests();
    const env: Env = { ASSETS: { fetch: async () => new Response('ok', { status: 200 }) } };

    // 1. 44% verified LP via Worker HTTP endpoint
    const lpRes = await worker.fetch(
      new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/intel/forensics-score', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(baseCleanScoreInput(baseAttribution({
          lpPoolPct: 44,
          categories: [{ category: 'DEX_LIQUIDITY_POOL', sharePctOfTotalSupply: 44, sharePctOfObservedSample: 44, addressCount: 1, addresses: [POOL_ADDR, 'not-an-addr'] }],
          deployerFundedAddresses: [CEX_2, 'bad!'],
          lockedUnverifiedAddresses: [DEAD_LIKE],
          treasuryAuthorityUnverified: true,
        }))),
      }),
      env,
    );
    expect(lpRes.status).toBe(200);
    const lpJson = (await lpRes.json()) as { category: string; warnings: Array<{ code: string; addresses: string[] }> };
    expect(lpJson.category).toBe('TRADEABLE');
    expect(lpJson.warnings.find((w) => w.code === 'LP_CONTROL_REVIEW')?.addresses).toEqual([POOL_ADDR]);

    // 2. 44% unknown via Worker HTTP endpoint + malformed numbers clamped safely
    const unkRes = await worker.fetch(
      new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/intel/forensics-score', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          coverageOfTotalSupplyPct: 78.6,
          largestNonPoolHolderPct: 44.61,
          deployerCoFundedCount: 0,
          pingPongVolumeSharePct: 0,
          top3WalletVolumeSharePct: 20,
          sameBlockBurstCount: 0,
          hasActiveDenyCap: false,
          hasMutableTreasuryCap: false,
          sellBackRetentionPct: 99,
          attribution: {
            supplyBasis: 'total_supply',
            coverageOfTotalSupplyPct: 180, // out-of-range -> clamped to 100
            attributionConfidence: 'BOGUS', // -> INSUFFICIENT
            unknownLargestSinglePct: 44.61,
            categories: [{ category: 'UNKNOWN_UNVERIFIED', sharePctOfTotalSupply: 44.61, sharePctOfObservedSample: 55, addressCount: 1, addresses: [UNKNOWN_1] }],
          },
        }),
      }),
      env,
    );
    expect(unkRes.status).toBe(200);
    const unkJson = (await unkRes.json()) as { category: string; attributionStatus: string };
    expect(unkJson.category).toBe('TRADEABLE');
    expect(unkJson.attributionStatus).toBe('INSUFFICIENT_ATTRIBUTION');

    // 3. Oversized > 32 KB body rejected with 413
    const bigRes = await worker.fetch(
      new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/intel/forensics-score', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pad: 'x'.repeat(33_000) }),
      }),
      env,
    );
    expect(bigRes.status).toBe(413);

    // 4. /api/edge/ai/interrogate passes holderAttribution into ATTR-* ledger and disables cache
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const u = String(input);
      if (u.includes('graphql.mainnet.sui.io')) {
        return new Response(
          JSON.stringify({
            data: {
              coinMetadata: { name: 'DeepBook', symbol: 'DEEP', description: '' },
              treasury: { nodes: [] },
              deny: { nodes: [] },
              denyV2: { nodes: [] },
              object: {
                version: 1,
                asMovePackage: {
                  modules: {
                    pageInfo: { hasNextPage: false },
                    nodes: [{ name: 'deep', structs: { nodes: [] }, functions: { nodes: [] } }],
                  },
                },
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    const aiRes = await worker.fetch(
      new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/ai/interrogate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target: COIN_CT,
          network: 'mainnet',
          holderAttribution: {
            supplyBasis: 'total_supply',
            coverageOfTotalSupplyPct: 78.6,
            attributionStatus: 'INSUFFICIENT_ATTRIBUTION',
            categories: [{ category: 'UNKNOWN_UNVERIFIED', sharePctOfTotalSupply: 44.61, sharePctOfObservedSample: 56.7, addressCount: 1 }],
            topWarnings: [{
              code: 'UNKNOWN_LARGE_HOLDER',
              severity: 'medium',
              whatWasDetected: '44.61% unattributed holder.',
              classification: 'UNKNOWN_UNVERIFIED',
              supportingEvidence: 'No verified label.',
              whatRemainsUnknown: 'Beneficial owner.',
            }],
          },
        }),
      }),
      env,
    );
    fetchSpy.mockRestore();
    expect(aiRes.status).toBe(200);
    expect(aiRes.headers.get('Cache-Control')).toBe('no-store');
    const aiJson = (await aiRes.json()) as {
      ok: boolean;
      evidenceLedger: Array<{ id: string; citation: string }>;
      attackHypotheses: Array<{ evidenceId?: string }>;
    };
    expect(aiJson.ok).toBe(true);
    expect(aiJson.evidenceLedger.some((l) => l.id === 'ATTR-1' && l.citation.includes('44.61%'))).toBe(true);
    expect(aiJson.attackHypotheses.some((h) => h.evidenceId?.startsWith('ATTR-'))).toBe(true);
  });

  it('GraphQL fallback: ObjectOwner hints, >50 owners sample_only reconciliation & probed fake DexScreener pair', async () => {
    vi.spyOn(sharedSuiTransport, 'graphql').mockImplementation(async (_net, query) => {
      if (query.includes('coinMetadata')) {
        // Total supply unavailable -> sample_only
        return { data: { coinMetadata: { symbol: 'TEST', name: 'Test', decimals: 6, description: '', iconUrl: '', supply: '0' } }, latencyMs: 5, endpointUrl: 'mock' } as never;
      }
      if (query.includes('SampleHolders')) {
        const nodes = Array.from({ length: 55 }, (_, i) => ({
          address: `0x${String(i + 500).padStart(64, '0')}`,
          owner: i === 0
            ? { __typename: 'ObjectOwner', address: { address: `0x${String(i + 100).padStart(64, '0')}` } }
            : i === 1
              ? { __typename: 'Shared', initialSharedVersion: '1' } // no address -> skipped safely
              : { __typename: 'AddressOwner', address: { address: `0x${String(i + 100).padStart(64, '0')}` } },
          asMoveObject: { contents: { json: { balance: String((60 - i) * 1_000_000) } } },
        }));
        return { data: { objects: { pageInfo: { hasNextPage: false, endCursor: null }, nodes } }, latencyMs: 5, endpointUrl: 'mock' } as never;
      }
      if (query.includes('ProbeHolderObjs')) {
        return {
          data: {
            o0: { owner: { __typename: 'Shared' }, asMoveObject: { contents: { type: { repr: '0x9999::custom::Vault' } } } },
            o1: null, // fake DexScreener pair probed as non-Move EOA!
          },
          latencyMs: 5,
          endpointUrl: 'mock',
        } as never;
      }
      return { data: {}, latencyMs: 5, endpointUrl: 'mock' } as never;
    });

    const fakeDexPairAddr = `0x${String(102).padStart(64, '0')}`;
    const rep = await inspectCoinHoldersAndLpLive({
      coinType: '0x9999999999999999999999999999999999999999999999999999999999999999::test::TEST',
      decimals: 6,
      network: 'mainnet',
      dexMarket: {
        found: true,
        coinType: '0x9999999999999999999999999999999999999999999999999999999999999999::test::TEST',
        symbol: 'TEST',
        name: 'Test',
        priceUsd: 1,
        fdvUsd: 100,
        marketCapUsd: 100,
        totalLiquidityUsd: 1000,
        totalVolume24hUsd: 100,
        priceChange24hPct: 0,
        topDex: 'cetus',
        topPoolAddress: fakeDexPairAddr,
        pools: [{ pairAddress: fakeDexPairAddr, dexId: 'cetus', baseSymbol: 'TEST', quoteSymbol: 'SUI', priceUsd: 1, liquidityUsd: 1000, volume24hUsd: 100, fdvUsd: 100, marketCapUsd: 100, priceChange24hPct: 0, txns24hBuys: 1, txns24hSells: 1, url: '' }],
      },
    });
    expect(rep.live).toBe(true);
    expect(rep.supplyBasis).toBe('sample_only');
    expect(rep.isPartialSample).toBe(true);
    expect(rep.holders.length).toBe(50);
    // Consistent denominator across displayed top-50 set (sums very close to 100%, never shrunk by ranks 51-54)
    const sumSamplePct = rep.holders.reduce((a, h) => a + h.shareOfSamplePct, 0);
    expect(sumSamplePct).toBeGreaterThan(99);
    expect(sumSamplePct).toBeLessThanOrEqual(100);
    // ObjectOwner recorded as Move object (unknown custom struct, NOT falsely labeled LP/safe)
    expect(rep.holders[0]?.directObjectInfo?.isMoveObject).toBe(true);
    expect(rep.holders[0]?.primaryCategory).toBe('UNKNOWN_UNVERIFIED');
    // Unverified DexScreener pair probed as null MUST be downgraded to UNKNOWN_UNVERIFIED!
    expect(rep.holders.find((h) => h.address === fakeDexPairAddr)?.primaryCategory).toBe('UNKNOWN_UNVERIFIED');
    expect(rep.holders.find((h) => h.address === fakeDexPairAddr)?.isPool).toBe(false);
    // Explicit null total-supply share on every row
    expect(rep.holders.every((h) => h.shareOfTotalSupplyPctOrNull === null && h.shareOfTotalSupplyPct === 0)).toBe(true);
  });

  it('Systemic live regressions: Inodra+Tide label merge, unlabeled <5% stays UNKNOWN, broad arb bots avoid false CAUTION, and warning % matches text', async () => {
    // 1. Unlabeled <5% wallet stays UNKNOWN_UNVERIFIED (never silently Individual / Public Holder!)
    const smallUnk = classifySupplyHolder({
      address: CEX_2,
      coinType: COIN_CT,
      isDeployer: false,
      isPool: false,
      deployerKnown: true,
      shareOfTotalSupplyPct: 1.66,
    });
    expect(smallUnk.primaryCategory).toBe('UNKNOWN_UNVERIFIED');
    expect(smallUnk.verificationStatus).toBe('UNVERIFIED');
    expect(smallUnk.confidenceLevel).toBe('NONE');
    expect(smallUnk.evidenceTier).toBe('INCONCLUSIVE');

    // 2. Broad multi-wallet two-sided bot/arb pool (e.g. DEEP / CETUS) -> TRADEABLE + TWO_SIDED_ARB_BOT_FLOW (info), NOT CAUTION!
    const broadArb = classifyForensicsServer({
      ...baseCleanScoreInput(baseAttribution({
        unknownLargestSinglePct: 44.61,
        unknownCombinedTopPct: 60.06,
        categories: [{ category: 'UNKNOWN_UNVERIFIED', sharePctOfTotalSupply: 60.06, sharePctOfObservedSample: 76.4, addressCount: 3, addresses: [UNKNOWN_1, UNKNOWN_2] }],
      })),
      pingPongVolumeSharePct: 85.3,
      top3WalletVolumeSharePct: 61.2,
      sameBlockBurstCount: 4,
      uniqueTradeWallets: 47,
      sampledTradeCount: 300,
    });
    expect(broadArb.category).toBe('TRADEABLE');
    expect(broadArb.warnings.some((w) => w.code === 'WASH_VOLUME_PATTERN')).toBe(false);
    expect(broadArb.warnings.some((w) => w.code === 'TWO_SIDED_ARB_BOT_FLOW' && w.severity === 'info')).toBe(true);
    // Warning text explicitly reconciles single 44.6% AND combined 60.1% matching supplyPct=60.06
    const unkW = broadArb.warnings.find((w) => w.code === 'UNKNOWN_LARGE_HOLDER');
    expect(unkW?.supplyPct).toBe(60.06);
    expect(unkW?.whatWasDetected).toMatch(/44\.6%.*60\.1% combined/i);

    // 3. Concentrated wash ring (<= 11 unique wallets, high top3) STILL flags WASH_VOLUME_PATTERN -> CAUTION!
    const realWash = classifyForensicsServer({
      ...baseCleanScoreInput(baseAttribution({})),
      pingPongVolumeSharePct: 85.3,
      top3WalletVolumeSharePct: 88,
      sameBlockBurstCount: 4,
      uniqueTradeWallets: 3,
      sampledTradeCount: 50,
    });
    expect(realWash.category).toBe('CAUTION');
    expect(realWash.warnings.some((w) => w.code === 'WASH_VOLUME_PATTERN')).toBe(true);

    // 4. Worker /api/edge/intel/coin-holders merges Tide labels onto Inodra balances AND survives Tide 404
    _resetEdgeRateLimiterForTests();
    const envWithInodra: Env = {
      ASSETS: { fetch: async () => new Response('ok', { status: 200 }) },
      INODRA_API_KEY: 'test-key-not-real',
    };
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const u = String(input);
      if (u.includes('inodra.com')) {
        return new Response(
          JSON.stringify({
            data: {
              coinType: COIN_CT,
              holderCount: 87301,
              holders: [
                { address: UNKNOWN_1, balance: '4444643252125954' },
                { address: CEX_1, balance: '165147206111863' },
              ],
            },
            checkpoint: 361923059,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (u.includes('tide.ad') && decodeURIComponent(u).includes('deep::DEEP')) {
        return new Response(
          JSON.stringify({
            top10Pct: 67.75,
            asOf: { checkpoint: 361923050, timestamp: '2026-12-31T11:40:00.000Z' },
            items: [
              { rank: 1, owner: { address: UNKNOWN_1, label: null, name: null }, kind: 'wallet' },
              { rank: 2, owner: { address: CEX_1, label: 'Bybit Hot Wallet 1', name: null }, kind: 'wallet' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (u.includes('tide.ad')) {
        return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const mergedRes = await worker.fetch(
      new Request(`https://loficitadel.tgbakash64.workers.dev/api/edge/intel/coin-holders?type=${encodeURIComponent(COIN_CT)}&limit=50`),
      envWithInodra,
    );
    expect(mergedRes.status).toBe(200);
    const mergedJson = (await mergedRes.json()) as {
      labelProvider?: string;
      data: { holderCount: number; holders: Array<{ address: string; label?: string; labelSource?: string }> };
    };
    expect(mergedJson.labelProvider).toBe('tide');
    expect(mergedJson.data.holderCount).toBe(87301);
    const cexRow = mergedJson.data.holders.find((h) => h.address === CEX_1);
    expect(cexRow?.label).toBe('Bybit Hot Wallet 1');
    expect(cexRow?.labelSource).toBe('tide_merged');

    // Tide 404 (like BLUE) gracefully returns Inodra balances without failing or inventing labels
    const blueCt = '0xe1b45a0e641b9955a20aa0ad1c9f4ad8158a1072e9f7b111600f065997d1564a::blue::BLUE';
    const fallbackRes = await worker.fetch(
      new Request(`https://loficitadel.tgbakash64.workers.dev/api/edge/intel/coin-holders?type=${encodeURIComponent(blueCt)}&limit=50`),
      envWithInodra,
    );
    expect(fallbackRes.status).toBe(200);
    const fbJson = (await fallbackRes.json()) as { data: { holders: Array<{ label?: string }> } };
    expect(fbJson.data.holders[0]?.label).toBeUndefined();
    fetchSpy.mockRestore();
  });
});
