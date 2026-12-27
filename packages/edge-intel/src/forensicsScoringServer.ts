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
  readonly confidenceLabel: 'HIGH' | 'PARTIAL_SAMPLE' | 'LIMITED';
  readonly note: string;
}

export function classifyForensicsServer(input: ForensicsScoreInput): ForensicsScoreVerdict {
  const flags: string[] = [];
  let severity = 0;

  if (input.sellBackRetentionPct !== null && input.sellBackRetentionPct < 55) {
    flags.push('Severe round-trip exit loss detected — high honeypot/tax risk.');
    severity += 3;
  } else if (input.sellBackRetentionPct !== null && input.sellBackRetentionPct < 92) {
    flags.push('Elevated round-trip swap slippage or transfer tax detected.');
    severity += 1;
  }

  if (input.hasActiveDenyCap) {
    flags.push('Active DenyCap allows wallet freezing or global transfer pause.');
    severity += 2;
  }
  if (input.hasMutableTreasuryCap) {
    flags.push('TreasuryCap is mutable — additional token supply may be minted.');
    severity += 1;
  }
  if (input.deployerCoFundedCount >= 2) {
    flags.push(`${input.deployerCoFundedCount} sampled holders have direct on-chain deployer funding links.`);
    severity += input.deployerCoFundedCount >= 4 ? 2 : 1;
  }
  if (input.largestNonPoolHolderPct >= 20) {
    flags.push('Single non-pool wallet holds >= 20% of supply.');
    severity += 2;
  }
  if (input.pingPongVolumeSharePct >= 35 || input.sameBlockBurstCount >= 6) {
    flags.push('Elevated wash-trade or automated bot-burst volume pattern observed.');
    severity += 1;
  }
  if (input.top3WalletVolumeSharePct >= 65) {
    flags.push('Top 3 wallets generate most of the observed recent pool volume.');
    severity += 1;
  }

  const confidenceLabel: ForensicsScoreVerdict['confidenceLabel'] =
    input.coverageOfTotalSupplyPct >= 80
      ? 'HIGH'
      : input.coverageOfTotalSupplyPct > 0
        ? 'PARTIAL_SAMPLE'
        : 'LIMITED';

  const category: ForensicsScoreVerdict['category'] =
    severity >= 3 ? 'HIGH_RISK' : severity >= 1 ? 'CAUTION' : 'TRADEABLE';

  return {
    category,
    flags,
    confidenceLabel,
    note:
      confidenceLabel === 'PARTIAL_SAMPLE'
        ? `Based on ${input.coverageOfTotalSupplyPct.toFixed(1)}% mapped supply sample — verify large transfers on SuiScan.`
        : 'Point-in-time on-chain evidence; not financial advice.',
  };
}
