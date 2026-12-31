/**
 * Server-Only Forensics Anomaly Scoring (`forensicsScoringServer.ts`).
 *
 * Keeps proprietary threshold tuning inside Cloudflare Workers V8 isolates
 * and returns categorical verdicts + structured honest evidence warnings.
 *
 * Core rule (Phase 5):
 *   A large percentage of supply held at an address or cluster NEVER automatically
 *   means dangerous ownership concentration or UNSAFE / DO NOT TRADE.
 *   Risk scoring distinguishes verified LP pools, treasuries, verified locks,
 *   exchange custody, bridge/staking/protocol contracts, burn addresses,
 *   verified unlocked deployer/team holdings, and unknown/unverified addresses.
 *
 * Note on thresholds:
 *   Reuses the repository's documented `poolIntegrityGuard.ts` Rule 9 bands
 *   (>= 20% elevated / >= 40% high concentration) for verified unlocked
 *   deployer/team holdings — never applied blindly to non-insider entities.
 */

export interface ForensicsCategoryMetric {
  readonly category: string;
  readonly sharePctOfTotalSupply: number | null;
  readonly sharePctOfObservedSample: number;
  readonly addressCount: number;
  readonly addresses?: readonly string[];
  readonly verificationStatus?: string;
  readonly hasUnlockedControl?: boolean;
  readonly hasVerifiedLock?: boolean;
  readonly multisigVerified?: boolean | null;
  readonly spendable?: boolean | null;
  readonly staleEvidence?: boolean;
}

export interface ForensicsLargeHolderEvidence {
  readonly address: string;
  readonly sharePct: number | null;
  readonly primaryCategory: string;
  readonly verificationStatus: string;
  readonly evidenceSource: string;
  readonly evidenceRef?: string | null;
  readonly reason: string;
}

export interface ForensicsAttributionInput {
  readonly supplyBasis: 'total_supply' | 'sample_only';
  readonly coverageOfTotalSupplyPct: number | null;
  readonly attributionConfidence: 'HIGH' | 'MEDIUM' | 'LOW' | 'INSUFFICIENT';
  readonly categories: readonly ForensicsCategoryMetric[];
  readonly deployerUnlockedPct?: number | null;
  readonly teamInsiderUnlockedPct?: number | null;
  readonly unknownLargestSinglePct?: number | null;
  readonly unknownCombinedTopPct?: number | null;
  readonly deployerFundedHeuristicPct?: number | null;
  readonly deployerFundedAddresses?: readonly string[];
  readonly lpPoolPct?: number | null;
  readonly treasuryPct?: number | null;
  readonly lockedVerifiedPct?: number | null;
  readonly lockedUnverifiedPct?: number | null;
  readonly lockedUnverifiedAddresses?: readonly string[];
  readonly cexCustodyPct?: number | null;
  readonly bridgeOrStakingPct?: number | null;
  readonly burnPct?: number | null;
  readonly protocolSystemPct?: number | null;
  readonly lpHasSinglePositionRisk?: boolean;
  readonly treasurySpendableUnrestricted?: boolean;
  readonly treasuryAuthorityUnverified?: boolean;
  readonly hasStaleEvidenceOnLargeHolder?: boolean;
  readonly topLargeHolders?: readonly ForensicsLargeHolderEvidence[];
}

export interface ForensicsScoreInput {
  readonly coverageOfTotalSupplyPct: number;
  readonly largestNonPoolHolderPct: number;
  readonly deployerCoFundedCount: number;
  readonly pingPongVolumeSharePct: number;
  readonly top3WalletVolumeSharePct: number;
  readonly sameBlockBurstCount: number;
  readonly uniqueTradeWallets?: number;
  readonly sampledTradeCount?: number;
  readonly hasActiveDenyCap: boolean;
  readonly hasMutableTreasuryCap: boolean;
  readonly sellBackRetentionPct: number | null;
  /** Structured 12-category supply attribution (preferred over legacy scalar). */
  readonly attribution?: ForensicsAttributionInput;
}

export interface ForensicsStructuredWarning {
  readonly code:
    | 'HONEYPOT_EXIT_LOSS'
    | 'ELEVATED_EXIT_DRAG'
    | 'ACTIVE_DENY_CAP'
    | 'MUTABLE_TREASURY_CAP'
    | 'DEPLOYER_FUNDED_CLUSTER'
    | 'WASH_VOLUME_PATTERN'
    | 'TWO_SIDED_ARB_BOT_FLOW'
    | 'DEPLOYER_UNLOCKED_CONCENTRATION'
    | 'TEAM_INSIDER_UNLOCKED_CONCENTRATION'
    | 'UNKNOWN_LARGE_HOLDER'
    | 'UNVERIFIED_LOCK_CLAIM'
    | 'TREASURY_AUTHORITY_REVIEW'
    | 'LP_CONTROL_REVIEW'
    | 'CEX_CUSTODY_NOTE'
    | 'LOCKED_SUPPLY_NOTE'
    | 'BRIDGE_STAKING_NOTE'
    | 'STALE_EVIDENCE'
    | 'PARTIAL_SUPPLY_COVERAGE'
    | 'TOTAL_SUPPLY_UNAVAILABLE'
    | 'SINGLE_POOL_ARB_CONCENTRATION';
  readonly severity: 'high' | 'medium' | 'info';
  readonly whatWasDetected: string;
  readonly addresses: string[];
  readonly supplyPct: number | null;
  readonly supplyBasis: 'total_supply' | 'sample_only';
  readonly classification: string;
  readonly supportingEvidence: string;
  readonly whatRemainsUnknown: string;
  readonly riskImpact: string;
}

export interface ForensicsScoreVerdict {
  readonly category: 'TRADEABLE' | 'CAUTION' | 'HIGH_RISK';
  readonly flags: string[];
  /** Non-accusatory informational notes (e.g., LP, treasury, CEX custody, verified locks, arb volume, or unattributed large holder context). */
  readonly advisories: string[];
  readonly warnings: ForensicsStructuredWarning[];
  readonly confidenceLabel: 'HIGH' | 'PARTIAL_SAMPLE' | 'LIMITED';
  readonly attributionStatus: 'VERIFIED' | 'PARTIAL_ATTRIBUTION' | 'INSUFFICIENT_ATTRIBUTION';
  readonly note: string;
}

function addrsFor(
  attribution: ForensicsAttributionInput,
  categories: readonly string[],
): string[] {
  const out = new Set<string>();
  for (const c of attribution.categories) {
    if (!categories.includes(c.category)) continue;
    for (const a of c.addresses ?? []) out.add(a);
  }
  return Array.from(out).slice(0, 10);
}

function evidenceSummaryFor(
  attribution: ForensicsAttributionInput,
  categories: readonly string[],
): string {
  const hits = (attribution.topLargeHolders ?? []).filter((h) => categories.includes(h.primaryCategory));
  if (hits.length === 0) return 'No additional on-chain reference supplied.';
  return hits
    .slice(0, 3)
    .map(
      (h) =>
        `${h.address.slice(0, 8)}…${h.address.slice(-4)}: ${h.evidenceSource}${h.evidenceRef ? ` (${h.evidenceRef.slice(0, 14)})` : ''} [${h.verificationStatus}]`,
    )
    .join('; ');
}

export function classifyForensicsServer(input: ForensicsScoreInput): ForensicsScoreVerdict {
  const flags: string[] = [];
  const advisories: string[] = [];
  const warnings: ForensicsStructuredWarning[] = [];
  let severity = 0;
  let hasHardRiskSignal = false;

  const attr = input.attribution;
  const supplyBasis: 'total_supply' | 'sample_only' =
    attr?.supplyBasis ?? (input.coverageOfTotalSupplyPct > 0 ? 'total_supply' : 'sample_only');

  // --- Non-concentration contract, exit, and market integrity signals ---
  if (input.sellBackRetentionPct !== null && input.sellBackRetentionPct < 55) {
    const msg = 'Severe round-trip exit loss detected — high honeypot/tax risk.';
    flags.push(msg);
    warnings.push({
      code: 'HONEYPOT_EXIT_LOSS',
      severity: 'high',
      whatWasDetected: `Round-trip sell quote retains only ${input.sellBackRetentionPct.toFixed(1)}%.`,
      addresses: [],
      supplyPct: null,
      supplyBasis,
      classification: 'Exit / Liquidity Restriction',
      supportingEvidence: `Live round-trip quote retention ${input.sellBackRetentionPct.toFixed(1)}% (<55%).`,
      whatRemainsUnknown: 'Quote asymmetry alone does not prove bytecode lock without validator dry-run.',
      riskImpact: 'High risk signal (+3 severity): severe loss on exit.',
    });
    severity += 3;
    hasHardRiskSignal = true;
  } else if (input.sellBackRetentionPct !== null && input.sellBackRetentionPct < 92) {
    const msg = 'Elevated round-trip swap slippage or transfer tax detected.';
    flags.push(msg);
    warnings.push({
      code: 'ELEVATED_EXIT_DRAG',
      severity: 'medium',
      whatWasDetected: `Round-trip sell quote retains ${input.sellBackRetentionPct.toFixed(1)}%.`,
      addresses: [],
      supplyPct: null,
      supplyBasis,
      classification: 'Exit Drag / Slippage',
      supportingEvidence: `Live round-trip quote retention ${input.sellBackRetentionPct.toFixed(1)}% (<92%).`,
      whatRemainsUnknown: 'Could be thin liquidity, fee tier, or transfer tax.',
      riskImpact: 'Elevated exit cost (+1 severity).',
    });
    severity += 1;
    hasHardRiskSignal = true;
  }

  if (input.hasActiveDenyCap) {
    const msg = 'Active DenyCap allows wallet freezing or global transfer pause.';
    flags.push(msg);
    warnings.push({
      code: 'ACTIVE_DENY_CAP',
      severity: 'high',
      whatWasDetected: msg,
      addresses: [],
      supplyPct: null,
      supplyBasis,
      classification: 'Contract Privilege',
      supportingEvidence: 'Non-immutable 0x2::coin::DenyCap or DenyCapV2 detected on-chain.',
      whatRemainsUnknown: 'Governance process or off-chain compliance policy controlling the cap.',
      riskImpact: 'High risk privilege (+2 severity): issuer can block transfers.',
    });
    severity += 2;
    hasHardRiskSignal = true;
  }

  if (input.hasMutableTreasuryCap) {
    const msg = 'TreasuryCap is mutable — additional token supply may be minted.';
    flags.push(msg);
    warnings.push({
      code: 'MUTABLE_TREASURY_CAP',
      severity: 'medium',
      whatWasDetected: msg,
      addresses: [],
      supplyPct: null,
      supplyBasis,
      classification: 'Contract Privilege',
      supportingEvidence: 'Non-immutable, non-burn-only 0x2::coin::TreasuryCap detected on-chain.',
      whatRemainsUnknown: 'Whether cap owner enforces an off-chain multisig or minting policy.',
      riskImpact: 'Dilution risk (+1 severity): supply is not permanently capped on-chain.',
    });
    severity += 1;
    hasHardRiskSignal = true;
  }

  if (input.deployerCoFundedCount >= 2) {
    const msg = `${input.deployerCoFundedCount} sampled holders have direct on-chain deployer funding links.`;
    flags.push(msg);
    warnings.push({
      code: 'DEPLOYER_FUNDED_CLUSTER',
      severity: input.deployerCoFundedCount >= 4 ? 'high' : 'medium',
      whatWasDetected: msg,
      addresses: attr?.deployerFundedAddresses ? Array.from(new Set(attr.deployerFundedAddresses)).slice(0, 10) : [],
      supplyPct: attr?.deployerFundedHeuristicPct ?? null,
      supplyBasis,
      classification: 'Heuristic Funding Lineage (NOT proven common ownership)',
      supportingEvidence: 'Direct non-DEX SUI gas or off-market token transfer from package publisher.',
      whatRemainsUnknown: 'Common funding does NOT prove the creator still controls these wallets.',
      riskImpact: `Heuristic coordination signal (+${input.deployerCoFundedCount >= 4 ? 2 : 1} severity).`,
    });
    severity += input.deployerCoFundedCount >= 4 ? 2 : 1;
    hasHardRiskSignal = true;
  }

  // Distinguish concentrated wash loops from normal two-sided MM/arbitrage vault bots on liquid multi-wallet pools.
  const isBroadArbBotFlow =
    typeof input.uniqueTradeWallets === 'number' &&
    input.uniqueTradeWallets >= 12 &&
    input.top3WalletVolumeSharePct < 75 &&
    input.sameBlockBurstCount < 6;
  if (input.pingPongVolumeSharePct >= 35 || input.sameBlockBurstCount >= 6) {
    if (isBroadArbBotFlow) {
      const arbNote = `Two-sided automated bot/arbitrage volume (${input.pingPongVolumeSharePct.toFixed(1)}%) spans ${input.uniqueTradeWallets} unique wallets (top 3 hold ${input.top3WalletVolumeSharePct.toFixed(1)}%) — common for market-making/arbitrage bots on liquid pools and not proof of wash trading.`;
      advisories.push(arbNote);
      warnings.push({
        code: 'TWO_SIDED_ARB_BOT_FLOW',
        severity: 'info',
        whatWasDetected: arbNote,
        addresses: [],
        supplyPct: null,
        supplyBasis,
        classification: 'Market Activity Context (Two-Sided Bot/Arb)',
        supportingEvidence: `${input.uniqueTradeWallets} unique wallets across ${input.sampledTradeCount ?? 'recent'} sampled trades · two-sided share ${input.pingPongVolumeSharePct.toFixed(1)}% · same-block bursts ${input.sameBlockBurstCount}.`,
        whatRemainsUnknown: 'Individual bot operator identities (flash-swap/vault arbitrage vs market making).',
        riskImpact: 'Informational only — no CAUTION penalty applied on broad multi-wallet pools.',
      });
    } else {
      const msg = 'Elevated wash-trade or automated bot-burst volume pattern observed.';
      flags.push(msg);
      warnings.push({
        code: 'WASH_VOLUME_PATTERN',
        severity: 'medium',
        whatWasDetected: msg,
        addresses: [],
        supplyPct: null,
        supplyBasis,
        classification: 'Market Activity Pattern',
        supportingEvidence: `Ping-pong volume share ${input.pingPongVolumeSharePct.toFixed(1)}% · top-3 share ${input.top3WalletVolumeSharePct.toFixed(1)}% · unique wallets ${input.uniqueTradeWallets ?? 'unspecified'} · same-block bursts ${input.sameBlockBurstCount}.`,
        whatRemainsUnknown: 'Whether automated bots are benign arbitrageurs or artificial volume.',
        riskImpact: 'Volume integrity warning (+1 severity).',
      });
      severity += 1;
      hasHardRiskSignal = true;
    }
  }

  // --- Structured Holder Attribution & Supply Reconciliation Evaluation ---
  let attributionStatus: ForensicsScoreVerdict['attributionStatus'] = 'VERIFIED';

  if (attr) {
    if (attr.supplyBasis === 'sample_only') {
      attributionStatus = 'INSUFFICIENT_ATTRIBUTION';
      const msg = 'Total on-chain supply is unavailable — holder percentages reflect ONLY the observed sample and must not be read as total-supply concentration.';
      advisories.push(msg);
      warnings.push({
        code: 'TOTAL_SUPPLY_UNAVAILABLE',
        severity: 'medium',
        whatWasDetected: 'Could not verify total token supply from on-chain metadata.',
        addresses: [],
        supplyPct: null,
        supplyBasis: 'sample_only',
        classification: 'Sample Coverage Limitation',
        supportingEvidence: 'coinMetadata.supply missing or zero.',
        whatRemainsUnknown: 'True total-supply share of every holder cannot be calculated.',
        riskImpact: 'Attribution confidence reduced to INSUFFICIENT; no total-supply concentration flag triggered.',
      });
    } else {
      // 1. Verified unlocked DEPLOYER_CREATOR / TEAM_INSIDER concentration (Rule 9 documented bands: 20% / 40%)
      const depPct = Math.max(0, attr.deployerUnlockedPct ?? 0);
      const teamPct = Math.max(0, attr.teamInsiderUnlockedPct ?? 0);
      const insiderUnlockedCombined = depPct + teamPct;

      if (insiderUnlockedCombined >= 20) {
        const isHigh = insiderUnlockedCombined >= 40;
        const insiderCats = [
          ...(depPct > 0 ? ['DEPLOYER_CREATOR'] : []),
          ...(teamPct > 0 ? ['TEAM_INSIDER'] : []),
        ];
        const addrs = addrsFor(attr, insiderCats);
        const msg = `Verified unlocked ${depPct > 0 && teamPct > 0 ? 'deployer + team/insider' : depPct > 0 ? 'deployer/creator' : 'team/insider'} addresses hold ${insiderUnlockedCombined.toFixed(1)}% of total supply.`;
        flags.push(msg);
        warnings.push({
          code: depPct >= teamPct ? 'DEPLOYER_UNLOCKED_CONCENTRATION' : 'TEAM_INSIDER_UNLOCKED_CONCENTRATION',
          severity: isHigh ? 'high' : 'medium',
          whatWasDetected: msg,
          addresses: addrs,
          supplyPct: Number(insiderUnlockedCombined.toFixed(2)),
          supplyBasis: 'total_supply',
          classification: insiderCats.join(' + '),
          supportingEvidence: evidenceSummaryFor(attr, insiderCats),
          whatRemainsUnknown: 'Whether any off-chain legal lockup, vesting agreement, or multisig policy restricts selling.',
          riskImpact: isHigh
            ? 'Serious concentration risk (+2 severity; escalates to HIGH_RISK when paired with contract/exit/funding risks).'
            : 'Elevated insider concentration (+1 severity).',
        });
        severity += isHigh ? 2 : 1;
        hasHardRiskSignal = true;
      }

      // 2. Unverified lock claim (provider label claims locked, but NO on-chain lock contract verified!)
      const unverifiedLockPct = Math.max(0, attr.lockedUnverifiedPct ?? 0);
      if (unverifiedLockPct >= 10) {
        const msg = `${unverifiedLockPct.toFixed(1)}% of supply carries an unverified "locked/vesting" label without on-chain lock proof — NOT treated as locked.`;
        advisories.push(msg);
        if (attributionStatus === 'VERIFIED') attributionStatus = 'PARTIAL_ATTRIBUTION';
        warnings.push({
          code: 'UNVERIFIED_LOCK_CLAIM',
          severity: 'medium',
          whatWasDetected: msg,
          addresses: attr.lockedUnverifiedAddresses ? Array.from(new Set(attr.lockedUnverifiedAddresses)).slice(0, 10) : [],
          supplyPct: Number(unverifiedLockPct.toFixed(2)),
          supplyBasis: 'total_supply',
          classification: 'UNKNOWN_UNVERIFIED (Unverified Lock Claim)',
          supportingEvidence: 'Third-party label claims lock/vesting, but no verified Move lock mechanism was found on-chain.',
          whatRemainsUnknown: 'Unlock schedule, beneficiary rights, and whether funds can move immediately.',
          riskImpact: 'Reduces attribution confidence; balance stays classified as UNKNOWN rather than locked.',
        });
      }

      // 3. Verified DEX Liquidity Pool (NOT insider concentration; separate LP/withdrawal assessment!)
      const lpPct = Math.max(0, attr.lpPoolPct ?? 0);
      if (lpPct >= 10) {
        const lpMsg = attr.lpHasSinglePositionRisk
          ? `${lpPct.toFixed(1)}% of supply sits in verified DEX liquidity pool(s), but a single LP position controls pool liquidity — verify withdrawal privileges.`
          : `${lpPct.toFixed(1)}% of supply sits in verified DEX liquidity pool(s) (excluded from individual/insider concentration).`;
        if (attr.lpHasSinglePositionRisk) {
          flags.push(lpMsg);
          severity += 1;
          hasHardRiskSignal = true;
        } else {
          advisories.push(lpMsg);
        }
        warnings.push({
          code: 'LP_CONTROL_REVIEW',
          severity: attr.lpHasSinglePositionRisk ? 'medium' : 'info',
          whatWasDetected: lpMsg,
          addresses: addrsFor(attr, ['DEX_LIQUIDITY_POOL']),
          supplyPct: Number(lpPct.toFixed(2)),
          supplyBasis: 'total_supply',
          classification: 'DEX_LIQUIDITY_POOL',
          supportingEvidence: evidenceSummaryFor(attr, ['DEX_LIQUIDITY_POOL']),
          whatRemainsUnknown: 'Off-chain ownership of LP NFT positions and future withdrawal timing.',
          riskImpact: attr.lpHasSinglePositionRisk
            ? 'Separate LP withdrawal risk flagged (+1 severity).'
            : 'No insider concentration penalty applied; liquidity depth & LP control reviewed separately.',
        });
      }

      // 4. Verified Protocol Treasury (NOT automatically safe OR dangerous — review authority & spendability!)
      const trPct = Math.max(0, attr.treasuryPct ?? 0);
      if (trPct >= 10) {
        const unrestricted = attr.treasurySpendableUnrestricted === true;
        const authorityUnverified = attr.treasuryAuthorityUnverified === true;
        const trMsg = unrestricted
          ? `${trPct.toFixed(1)}% sits in a protocol treasury whose spending authority is spendable without verified multisig protection.`
          : authorityUnverified
            ? `${trPct.toFixed(1)}% sits in a protocol treasury (excluded from individual ownership; spending authority and multisig status are UNVERIFIED on-chain).`
            : `${trPct.toFixed(1)}% sits in a protocol treasury (excluded from individual ownership; spending authority & governance still apply).`;
        advisories.push(trMsg);
        warnings.push({
          code: 'TREASURY_AUTHORITY_REVIEW',
          severity: unrestricted ? 'medium' : 'info',
          whatWasDetected: trMsg,
          addresses: addrsFor(attr, ['PROTOCOL_TREASURY']),
          supplyPct: Number(trPct.toFixed(2)),
          supplyBasis: 'total_supply',
          classification: 'PROTOCOL_TREASURY',
          supportingEvidence: evidenceSummaryFor(attr, ['PROTOCOL_TREASURY']),
          whatRemainsUnknown: authorityUnverified
            ? 'Whether treasury funds can be spent immediately, exact controller/multisig threshold, and governance restrictions.'
            : 'Exact signer threshold, governance approval requirements, and spending cadence.',
          riskImpact: unrestricted
            ? 'Authority review recommended (treasury is not assumed permanently safe).'
            : authorityUnverified
              ? 'Excluded from insider concentration, but authority/multisig controls remain unverified.'
              : 'Excluded from insider concentration; treasury governance remains a separate review item.',
        });
      }

      // 5. Verified Locked / Vesting Supply (separate unlock schedule & admin review!)
      const lockedPct = Math.max(0, attr.lockedVerifiedPct ?? 0);
      if (lockedPct >= 10) {
        const msg = `${lockedPct.toFixed(1)}% is held in verified on-chain lock/vesting contract(s) (excluded from circulating/insider ownership).`;
        advisories.push(msg);
        warnings.push({
          code: 'LOCKED_SUPPLY_NOTE',
          severity: 'info',
          whatWasDetected: msg,
          addresses: addrsFor(attr, ['LOCKED_VESTING_CONTRACT']),
          supplyPct: Number(lockedPct.toFixed(2)),
          supplyBasis: 'total_supply',
          classification: 'LOCKED_VESTING_CONTRACT',
          supportingEvidence: evidenceSummaryFor(attr, ['LOCKED_VESTING_CONTRACT']),
          whatRemainsUnknown: 'Review unlock schedule, cliff dates, beneficiary list, and admin override privileges.',
          riskImpact: 'No automatic concentration penalty applied; unlock schedule remains relevant to supply overhang.',
        });
      }

      // 6. Centralized Exchange Custody (pooled customer balances, NOT one individual!)
      const cexPct = Math.max(0, attr.cexCustodyPct ?? 0);
      if (cexPct >= 10) {
        const msg = `${cexPct.toFixed(1)}% is attributed to centralized exchange custody wallet(s) — pooled customer funds, not one individual's ownership.`;
        advisories.push(msg);
        warnings.push({
          code: 'CEX_CUSTODY_NOTE',
          severity: 'info',
          whatWasDetected: msg,
          addresses: addrsFor(attr, ['CEX_CUSTODY']),
          supplyPct: Number(cexPct.toFixed(2)),
          supplyBasis: 'total_supply',
          classification: 'CEX_CUSTODY',
          supportingEvidence: evidenceSummaryFor(attr, ['CEX_CUSTODY']),
          whatRemainsUnknown: 'Individual exchange customer balances are off-chain and not visible to Glacier.',
          riskImpact: 'Excluded from single-owner concentration penalties; custodial label depends on provider accuracy.',
        });
      }

      // 7. Bridge Escrow / Staking / Reward Contracts
      const bridgeStakePct = Math.max(0, attr.bridgeOrStakingPct ?? 0);
      if (bridgeStakePct >= 10) {
        const msg = `${bridgeStakePct.toFixed(1)}% sits in verified bridge escrow or staking/reward contract(s).`;
        advisories.push(msg);
        warnings.push({
          code: 'BRIDGE_STAKING_NOTE',
          severity: 'info',
          whatWasDetected: msg,
          addresses: addrsFor(attr, ['BRIDGE_ESCROW', 'STAKING_REWARD_CONTRACT']),
          supplyPct: Number(bridgeStakePct.toFixed(2)),
          supplyBasis: 'total_supply',
          classification: 'BRIDGE_ESCROW / STAKING_REWARD_CONTRACT',
          supportingEvidence: evidenceSummaryFor(attr, ['BRIDGE_ESCROW', 'STAKING_REWARD_CONTRACT']),
          whatRemainsUnknown: 'Bridge custodian security and staking emission/unstake rules are separate assessments.',
          riskImpact: 'Excluded from individual holder concentration.',
        });
      }

      // 8. Unknown / Unverified large single holder OR combined top unknown wallets (>= 20% rule)
      // NEVER silently ignored, NEVER fabricated as safe, and NEVER blindly flagged AVOID solely on %!
      const unkSingle = Math.max(0, attr.unknownLargestSinglePct ?? 0);
      const unkCombined = Math.max(0, attr.unknownCombinedTopPct ?? 0);
      const effectiveUnk = Math.max(unkSingle, unkCombined);
      if (effectiveUnk >= 20) {
        attributionStatus = 'INSUFFICIENT_ATTRIBUTION';
        const isSingle = unkSingle >= 20;
        const msg = isSingle && unkCombined > unkSingle + 0.05
          ? `UNKNOWN / INSUFFICIENT ATTRIBUTION: Largest unattributed address holds ${unkSingle.toFixed(1)}% of total supply (${unkCombined.toFixed(1)}% combined across top unattributed wallets — entity identities not verified on-chain).`
          : isSingle
            ? `UNKNOWN / INSUFFICIENT ATTRIBUTION: Largest unattributed address holds ${unkSingle.toFixed(1)}% of total supply (entity identity not verified on-chain).`
            : `UNKNOWN / INSUFFICIENT ATTRIBUTION: Multiple unattributed addresses combined hold ${unkCombined.toFixed(1)}% of total supply (entity identities not verified on-chain).`;
        if (hasHardRiskSignal) {
          flags.push(msg);
        } else {
          advisories.push(msg);
        }
        warnings.push({
          code: 'UNKNOWN_LARGE_HOLDER',
          severity: 'medium',
          whatWasDetected: msg,
          addresses: addrsFor(attr, ['UNKNOWN_UNVERIFIED']),
          supplyPct: Number(effectiveUnk.toFixed(2)),
          supplyBasis: 'total_supply',
          classification: 'UNKNOWN_UNVERIFIED',
          supportingEvidence: evidenceSummaryFor(attr, ['UNKNOWN_UNVERIFIED']),
          whatRemainsUnknown: 'Whether the balance belongs to protocol treasury, vesting/custody, an exchange cold wallet, institutional MPC, or an individual whale.',
          riskImpact: 'Materially reduces attribution confidence (INSUFFICIENT_ATTRIBUTION). Percentage alone does not prove malicious control or safety.',
        });
      }

      // 9. Stale evidence warning on large holder
      if (attr.hasStaleEvidenceOnLargeHolder) {
        if (attributionStatus === 'VERIFIED') attributionStatus = 'PARTIAL_ATTRIBUTION';
        const msg = 'Attribution for one or more large holders relies on stale evidence — re-verify current on-chain state.';
        advisories.push(msg);
        warnings.push({
          code: 'STALE_EVIDENCE',
          severity: 'medium',
          whatWasDetected: msg,
          addresses: addrsFor(attr, attr.categories.filter((c) => c.staleEvidence).map((c) => c.category)),
          supplyPct: null,
          supplyBasis: 'total_supply',
          classification: 'Stale Evidence',
          supportingEvidence: 'Last verified timestamp exceeded freshness threshold.',
          whatRemainsUnknown: 'Current custody, lock status, or owner changes since last checkpoint.',
          riskImpact: 'Reduces confidence level.',
        });
      }

      // 10. Partial coverage check
      const cov = attr.coverageOfTotalSupplyPct ?? input.coverageOfTotalSupplyPct;
      if (cov < 80 && attributionStatus === 'VERIFIED') {
        attributionStatus = 'PARTIAL_ATTRIBUTION';
      }
      if (cov < 80) {
        warnings.push({
          code: 'PARTIAL_SUPPLY_COVERAGE',
          severity: 'info',
          whatWasDetected: `Observed holder set maps ${cov.toFixed(1)}% of total supply (${(100 - cov).toFixed(1)}% unobserved remainder).`,
          addresses: [],
          supplyPct: Number((100 - cov).toFixed(2)),
          supplyBasis: 'total_supply',
          classification: 'UNOBSERVED_REMAINDER',
          supportingEvidence: 'Bounded holder query / top-50 indexer window.',
          whatRemainsUnknown: 'Ownership breakdown of remaining unobserved wallets.',
          riskImpact: 'Limits confidence label to PARTIAL_SAMPLE.',
        });
      }

      if (attr.attributionConfidence === 'INSUFFICIENT') {
        attributionStatus = 'INSUFFICIENT_ATTRIBUTION';
      } else if (attr.attributionConfidence === 'LOW' && attributionStatus === 'VERIFIED') {
        attributionStatus = 'PARTIAL_ATTRIBUTION';
      }
    }
  } else {
    // Legacy scalar compatibility path (when caller omits structured `attribution`).
    if (input.largestNonPoolHolderPct >= 20) {
      const concentrationNote = `Largest unlabeled non-pool address holds ${input.largestNonPoolHolderPct.toFixed(1)}% of supply (may be protocol treasury, vesting/locked allocation, CEX custody, or whale — verify on SuiScan).`;
      if (hasHardRiskSignal) {
        flags.push(concentrationNote);
        severity += 1;
      } else {
        advisories.push(concentrationNote);
      }
      attributionStatus = 'INSUFFICIENT_ATTRIBUTION';
      warnings.push({
        code: 'UNKNOWN_LARGE_HOLDER',
        severity: 'medium',
        whatWasDetected: concentrationNote,
        addresses: [],
        supplyPct: input.largestNonPoolHolderPct,
        supplyBasis,
        classification: 'UNKNOWN_UNVERIFIED (legacy scalar — entity breakdown unavailable)',
        supportingEvidence: 'Legacy scalar largestNonPoolHolderPct input without structured attribution.',
        whatRemainsUnknown: 'Entity category (LP, treasury, lock, CEX, team, or individual) was not provided.',
        riskImpact: hasHardRiskSignal ? 'Compounds existing contract/exit/funding risk (+1 severity).' : 'Informational advisory only; no standalone HIGH_RISK verdict.',
      });
    }
  }

  if (input.top3WalletVolumeSharePct >= 65) {
    const arbMsg = 'Top 3 wallets drive most observed recent swaps on this single pool (common with DEX router/arbitrage flow on small samples).';
    advisories.push(arbMsg);
    warnings.push({
      code: 'SINGLE_POOL_ARB_CONCENTRATION',
      severity: 'info',
      whatWasDetected: arbMsg,
      addresses: [],
      supplyPct: null,
      supplyBasis,
      classification: 'Market Activity Context',
      supportingEvidence: `Top 3 wallets represent ${input.top3WalletVolumeSharePct.toFixed(1)}% of observed single-pool swap volume.`,
      whatRemainsUnknown: 'Whether volume is organic retail routing or concentrated market-making.',
      riskImpact: 'Informational only — no penalty applied on its own.',
    });
  }

  const effectiveCov = attr?.coverageOfTotalSupplyPct ?? input.coverageOfTotalSupplyPct;
  const confidenceLabel: ForensicsScoreVerdict['confidenceLabel'] =
    supplyBasis === 'sample_only' || effectiveCov === null || effectiveCov <= 0
      ? 'LIMITED'
      : effectiveCov >= 80 && attributionStatus === 'VERIFIED'
        ? 'HIGH'
        : effectiveCov > 0
          ? 'PARTIAL_SAMPLE'
          : 'LIMITED';

  const category: ForensicsScoreVerdict['category'] =
    hasHardRiskSignal && severity >= 3
      ? 'HIGH_RISK'
      : severity >= 1
        ? 'CAUTION'
        : 'TRADEABLE';

  const note =
    supplyBasis === 'sample_only'
      ? 'Total supply unverified — percentages reflect observed sample only.'
      : attributionStatus === 'INSUFFICIENT_ATTRIBUTION'
        ? `Insufficient attribution for large holder(s) (based on ${(effectiveCov ?? 0).toFixed(1)}% mapped supply sample) — verify entity identities before assuming safe or unsafe.`
        : confidenceLabel === 'PARTIAL_SAMPLE'
          ? `Based on ${(effectiveCov ?? 0).toFixed(1)}% mapped supply sample — verify large transfers on SuiScan.`
          : 'Point-in-time on-chain evidence; not financial advice.';

  return {
    category,
    flags,
    advisories,
    warnings,
    confidenceLabel,
    attributionStatus,
    note,
  };
}
