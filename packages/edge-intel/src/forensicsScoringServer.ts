/**
 * Server-Only Forensics Anomaly Scoring (`forensicsScoringServer.ts`).
 *
 * Keeps proprietary threshold tuning inside Cloudflare Workers V8 isolates
 * and returns categorical verdicts + plain evidence strings (zero raw weights).
 */

export interface ForensicsScoreInput {
  readonly coverageOfTotalSupplyPct: number;
  readonly largestNonPoolHolderPct: number;
  readonly deployerCoFundedCount: number;
  readonly pingPongVolumeSharePct: number;
  readonly top3WalletVolumeSharePct: number;
  readonly sameBlockBurstCount: number;
  readonly hasActiveDenyCap: boolean;
  readonly hasMutableTreasuryCap: boolean;
  readonly sellBackRetentionPct: number | null;
}

export interface ForensicsScoreVerdict {
  readonly category: 'TRADEABLE' | 'CAUTION' | 'HIGH_RISK';
  readonly flags: string[];
  /** Non-accusatory informational notes (e.g., large unlabeled treasury/vesting/CEX holder or single-pool arb volume on an otherwise clean immutable token). */
  readonly advisories: string[];
  readonly confidenceLabel: 'HIGH' | 'PARTIAL_SAMPLE' | 'LIMITED';
  readonly note: string;
}

export function classifyForensicsServer(input: ForensicsScoreInput): ForensicsScoreVerdict {
  const flags: string[] = [];
  const advisories: string[] = [];
  let severity = 0;
  let hasHardRiskSignal = false;

  if (input.sellBackRetentionPct !== null && input.sellBackRetentionPct < 55) {
    flags.push('Severe round-trip exit loss detected — high honeypot/tax risk.');
    severity += 3;
    hasHardRiskSignal = true;
  } else if (input.sellBackRetentionPct !== null && input.sellBackRetentionPct < 92) {
    flags.push('Elevated round-trip swap slippage or transfer tax detected.');
    severity += 1;
    hasHardRiskSignal = true;
  }

  if (input.hasActiveDenyCap) {
    flags.push('Active DenyCap allows wallet freezing or global transfer pause.');
    severity += 2;
    hasHardRiskSignal = true;
  }
  if (input.hasMutableTreasuryCap) {
    flags.push('TreasuryCap is mutable — additional token supply may be minted.');
    severity += 1;
    hasHardRiskSignal = true;
  }
  if (input.deployerCoFundedCount >= 2) {
    flags.push(`${input.deployerCoFundedCount} sampled holders have direct on-chain deployer funding links.`);
    severity += input.deployerCoFundedCount >= 4 ? 2 : 1;
    hasHardRiskSignal = true;
  }
  if (input.pingPongVolumeSharePct >= 35 || input.sameBlockBurstCount >= 6) {
    flags.push('Elevated wash-trade or automated bot-burst volume pattern observed.');
    severity += 1;
    hasHardRiskSignal = true;
  }
  if (input.largestNonPoolHolderPct >= 20) {
    const concentrationNote = `Largest unlabeled non-pool address holds ${input.largestNonPoolHolderPct.toFixed(1)}% of supply (may be protocol treasury, vesting/locked allocation, CEX custody, or whale — verify on SuiScan).`;
    if (hasHardRiskSignal) {
      // Compounds real risk ONLY when hard contract/exit/funding/wash risk exists!
      flags.push(concentrationNote);
      severity += 1;
    } else {
      // Clean immutable, no-DenyCap, deep-exit token with 0 deployer-funded links:
      // show as neutral informational advisory rather than alarming CAUTION — Review Flags!
      advisories.push(concentrationNote);
    }
  }
  if (input.top3WalletVolumeSharePct >= 65) {
    advisories.push(
      'Top 3 wallets drive most observed recent swaps on this single pool (common with DEX router/arbitrage flow on small samples).',
    );
  }

  const confidenceLabel: ForensicsScoreVerdict['confidenceLabel'] =
    input.coverageOfTotalSupplyPct >= 80
      ? 'HIGH'
      : input.coverageOfTotalSupplyPct > 0
        ? 'PARTIAL_SAMPLE'
        : 'LIMITED';

  const category: ForensicsScoreVerdict['category'] =
    hasHardRiskSignal && severity >= 3
      ? 'HIGH_RISK'
      : severity >= 1
        ? 'CAUTION'
        : 'TRADEABLE';

  return {
    category,
    flags,
    advisories,
    confidenceLabel,
    note:
      confidenceLabel === 'PARTIAL_SAMPLE'
        ? `Based on ${input.coverageOfTotalSupplyPct.toFixed(1)}% mapped supply sample — verify large transfers on SuiScan.`
        : 'Point-in-time on-chain evidence; not financial advice.',
  };
}
