import {
  evaluateAsymmetricTaxOrHoneypot,
  evaluateSingleLpConcentration,
} from '@lofi-citadel/sui-engine';

export interface TokenExitTaxResult {
  readonly status: 'OK' | 'HIGH_TAX' | 'HONEYPOT_RISK';
  readonly retentionPct: number | null;
  readonly reason: string;
  /** Distinguishes confirmed execution locks (DenyCap / validator dry-run abort) from quote-only route asymmetry. */
  readonly basis: 'CONFIRMED_EXECUTION_RESTRICTION' | 'QUOTE_ONLY_ASYMMETRY' | 'OK';
  readonly isQuoteOnly: boolean;
}

export interface TokenExitTaxInput {
  readonly honeypot: {
    readonly tested: boolean;
    readonly tokensBought: number;
    readonly retentionPct: number;
  };
  readonly hasActiveDenyCap: boolean;
  readonly vmDryRunBlocked?: boolean;
  readonly exitCliff?: ReadonlyArray<{
    readonly usdSize: number;
    readonly ok: boolean;
    readonly outputUsd: number;
  }>;
}

/**
 * Pure adapter wiring `poolIntegrityGuard` Rule 8 (`evaluateAsymmetricTaxOrHoneypot`)
 * into the live token-check pipeline using already-fetched quotes & caps (zero extra network calls).
 * Separates confirmed execution restrictions (`DenyCap` / validator dry-run abort) from quote-only asymmetry!
 */
export function evaluateTokenExitTax(input: TokenExitTaxInput): TokenExitTaxResult | null {
  const buildResult = (raw: ReturnType<typeof evaluateAsymmetricTaxOrHoneypot>): TokenExitTaxResult => {
    const confirmedLock = Boolean(input.vmDryRunBlocked);
    if (confirmedLock) {
      return {
        ...raw,
        status: 'HONEYPOT_RISK',
        basis: 'CONFIRMED_EXECUTION_RESTRICTION',
        isQuoteOnly: false,
        reason: `Confirmed validator dry-run execution restriction: ${raw.reason}`,
      };
    }
    if (raw.status === 'HONEYPOT_RISK') {
      return {
        ...raw,
        basis: input.hasActiveDenyCap ? 'CONFIRMED_EXECUTION_RESTRICTION' : 'QUOTE_ONLY_ASYMMETRY',
        isQuoteOnly: !input.hasActiveDenyCap,
        reason: input.hasActiveDenyCap
          ? raw.reason
          : `Quote-only asymmetry (not a confirmed bytecode lock): ${raw.reason}`,
      };
    }
    return {
      ...raw,
      basis: raw.status === 'OK' ? 'OK' : 'QUOTE_ONLY_ASYMMETRY',
      isQuoteOnly: true,
    };
  };

  if (
    input.honeypot.tested &&
    input.honeypot.tokensBought > 0 &&
    Number.isFinite(input.honeypot.retentionPct)
  ) {
    const retention = Math.max(0, input.honeypot.retentionPct);
    return buildResult(
      evaluateAsymmetricTaxOrHoneypot({
        inputUsd: 100,
        buyOutUsd: 100,
        sellBackUsd: retention,
        hasActiveDenyCap: input.hasActiveDenyCap,
      }),
    );
  }

  const cliffRows = input.exitCliff ?? [];
  const cliffRef =
    cliffRows.find((r) => r.ok && r.usdSize === 250) ??
    cliffRows.find((r) => r.ok && r.usdSize > 0 && r.usdSize <= 250);
  if (cliffRef && Number.isFinite(cliffRef.outputUsd)) {
    return buildResult(
      evaluateAsymmetricTaxOrHoneypot({
        inputUsd: cliffRef.usdSize,
        buyOutUsd: cliffRef.usdSize,
        sellBackUsd: Math.max(0, cliffRef.outputUsd),
        hasActiveDenyCap: input.hasActiveDenyCap,
      }),
    );
  }

  return null;
}

export interface TokenLpConcentrationInput {
  readonly directPools?: {
    readonly live: boolean;
    readonly suiUsdUsed?: number;
    readonly pools: ReadonlyArray<{
      readonly lpPositionCount: number | null;
      readonly quoteReserveUsd: number;
      readonly quoteSymbol?: 'SUI' | 'USDC';
    }>;
  } | null;
  readonly holderReport?: {
    readonly live: boolean;
    readonly supplyBasis: 'total_supply' | 'sample_only';
    readonly holders: ReadonlyArray<{
      readonly isPool: boolean;
      readonly isVerifiedEntity?: boolean;
      readonly isDeployer: boolean;
      readonly deployerCoFunded: boolean;
      readonly relationshipLabel?: string;
      readonly primaryCategory?: string;
      readonly isLockedVerified?: boolean;
      readonly isUnlockedControl?: boolean;
      readonly shareOfTotalSupplyPct: number;
      readonly shareOfTotalSupplyPctOrNull?: number | null;
    }>;
  } | null;
}

export interface TokenLpConcentrationResult {
  readonly concentrated: boolean;
  readonly severity: 'low' | 'mid' | 'high';
  readonly reason: string;
  readonly singleLpConcentrated: boolean;
  readonly creatorSupplyConcentrated: boolean;
  readonly basis: 'LP_POSITION' | 'CREATOR_SUPPLY' | 'BOTH' | 'NONE';
  readonly creatorSupplyPct: number | null;
}

/**
 * Pure adapter wiring `poolIntegrityGuard` Rule 9 (`evaluateSingleLpConcentration`)
 * into the live token-check pipeline. Explicitly separates:
 *   - LP Position Concentration (`SINGLE_LP_CONCENTRATION` from direct pool `lpPositionCount === 1`)
 *   - Creator / Deployer-Funded Supply Concentration (excluding pools, infrastructure, and verified entities!)
 */
export function evaluateTokenLpConcentration(
  input: TokenLpConcentrationInput,
): TokenLpConcentrationResult | null {
  const topPool = input.directPools?.live ? input.directPools.pools[0] : undefined;
  const quoteUsdKnown =
    topPool !== undefined &&
    !(topPool.quoteSymbol === 'SUI' && input.directPools?.suiUsdUsed === 0);
  const topLpSharePct =
    topPool && quoteUsdKnown && topPool.lpPositionCount === 1 && topPool.quoteReserveUsd < 50_000
      ? 100
      : null;

  const NON_INSIDER_CATEGORIES = new Set<string>([
    'DEX_LIQUIDITY_POOL',
    'PROTOCOL_TREASURY',
    'LOCKED_VESTING_CONTRACT',
    'CEX_CUSTODY',
    'BRIDGE_ESCROW',
    'STAKING_REWARD_CONTRACT',
    'BURN_DEAD_ADDRESS',
    'PROTOCOL_SYSTEM_CONTRACT',
    'INDIVIDUAL_PUBLIC_HOLDER',
  ]);

  const creatorHolderSharePct =
    input.holderReport?.live && input.holderReport.supplyBasis === 'total_supply'
      ? Math.min(
          100,
          Number(
            input.holderReport.holders
              .filter((h) => {
                if (h.primaryCategory && NON_INSIDER_CATEGORIES.has(h.primaryCategory)) return false;
                if (h.isLockedVerified === true) return false;
                if (h.isPool || h.isVerifiedEntity) return false;
                if (
                  h.relationshipLabel === 'PROTOCOL_POOL_INFRA' ||
                  h.relationshipLabel === 'VERIFIED_ENTITY'
                ) {
                  return false;
                }
                if (h.primaryCategory === 'DEPLOYER_CREATOR' || h.primaryCategory === 'TEAM_INSIDER') {
                  return h.isUnlockedControl !== false;
                }
                return (
                  h.relationshipLabel === 'CREATOR_PUBLISHER' ||
                  h.relationshipLabel === 'DEPLOYER_FUNDED' ||
                  (!h.relationshipLabel && (h.isDeployer || h.deployerCoFunded))
                );
              })
              .reduce((sum, h) => {
                const pct =
                  h.shareOfTotalSupplyPctOrNull !== undefined
                    ? (h.shareOfTotalSupplyPctOrNull ?? 0)
                    : h.shareOfTotalSupplyPct;
                return sum + (Number.isFinite(pct) && pct > 0 ? pct : 0);
              }, 0)
              .toFixed(2),
          ),
        )
      : null;

  if (topLpSharePct === null && creatorHolderSharePct === null) return null;

  const base = evaluateSingleLpConcentration({
    topLpSharePct,
    creatorHolderSharePct,
  });
  const singleLpConcentrated = topLpSharePct !== null && topLpSharePct >= 60;
  const creatorSupplyConcentrated = creatorHolderSharePct !== null && creatorHolderSharePct >= 20;
  const basis: TokenLpConcentrationResult['basis'] =
    singleLpConcentrated && creatorSupplyConcentrated
      ? 'BOTH'
      : singleLpConcentrated
        ? 'LP_POSITION'
        : creatorSupplyConcentrated
          ? 'CREATOR_SUPPLY'
          : 'NONE';
  const distinctReason =
    singleLpConcentrated && creatorSupplyConcentrated
      ? `Single-LP pool control (1 LP position) AND ${creatorHolderSharePct!.toFixed(1)}% creator/deployer-funded supply (heuristic).`
      : singleLpConcentrated
        ? 'Single-LP pool: 1 LP position controls pool liquidity.'
        : creatorSupplyConcentrated
          ? `Creator / deployer-funded supply holds ${creatorHolderSharePct!.toFixed(1)}% of total supply (heuristic — distinct from LP count).`
          : base.reason;
  return {
    ...base,
    reason: distinctReason,
    singleLpConcentrated,
    creatorSupplyConcentrated,
    basis,
    creatorSupplyPct: creatorHolderSharePct,
  };
}

/**
 * Canonicalizes a trading pair label so reversed quotes (`SUI/USDC` vs `USDC / SUI`)
 * and fee suffixes (`0.25%`) collapse to one deduplication key (`SUI/USDC`).
 */
export function canonicalizePairKey(rawPair: string): string {
  const clean = rawPair.replace(/\s+\d+(\.\d+)?%$/, '').replace(/\s+/g, '').toUpperCase();
  const parts = clean.split('/').filter(Boolean);
  return parts.length === 2 ? parts.sort().join('/') : clean;
}

export interface CoinShareCardVerdictInput {
  readonly hasActiveDenyCap: boolean;
  readonly honeypot: {
    readonly tested: boolean;
    readonly tokensBought: number;
    readonly retentionPct: number;
    readonly verdict: string;
  };
  readonly packageModuleCount: number;
  readonly authenticityStatus: string;
  readonly asymmetricTaxCheck: {
    readonly status: 'OK' | 'HIGH_TAX' | 'HONEYPOT_RISK';
    readonly retentionPct: number | null;
    readonly basis?: 'CONFIRMED_EXECUTION_RESTRICTION' | 'QUOTE_ONLY_ASYMMETRY' | 'OK';
    readonly isQuoteOnly?: boolean;
  } | null;
  readonly lpConcentrationCheck: {
    readonly severity: 'low' | 'mid' | 'high';
    readonly singleLpConcentrated?: boolean;
    readonly creatorSupplyConcentrated?: boolean;
  } | null;
  readonly vmDryRunStatus: 'IDLE' | 'RUNNING' | 'VALIDATOR_DRYRUN_PASS' | 'VALIDATOR_DRYRUN_BLOCKED';
  readonly edgeVerdictCategory?: string | null;
}

/**
 * Single source of truth for reactive coin Share Card verdict & exit retention %.
 * Strictly separates confirmed execution restrictions from quote-only asymmetry, and
 * LP concentration from heuristic creator token-supply concentration.
 */
export function deriveCoinShareCardVerdict(input: CoinShareCardVerdictInput): {
  verdict: 'AVOID' | 'UNVERIFIED' | 'CAUTION' | 'CHECKED';
  exitRetentionPct: number | null;
} {
  const exitRetentionPct =
    input.honeypot.tested &&
    input.honeypot.tokensBought > 0 &&
    Number.isFinite(input.honeypot.retentionPct)
      ? input.honeypot.retentionPct
      : (input.asymmetricTaxCheck?.retentionPct ?? null);

  const confirmedExecutionBlock =
    input.vmDryRunStatus === 'VALIDATOR_DRYRUN_BLOCKED' ||
    input.asymmetricTaxCheck?.basis === 'CONFIRMED_EXECUTION_RESTRICTION';

  const singleLpHighRisk =
    Boolean(input.lpConcentrationCheck?.singleLpConcentrated) &&
    input.lpConcentrationCheck?.severity === 'high';

  if (
    input.hasActiveDenyCap ||
    confirmedExecutionBlock ||
    singleLpHighRisk ||
    input.authenticityStatus === 'impersonator_suspect' ||
    input.edgeVerdictCategory === 'HIGH_RISK'
  ) {
    return { verdict: 'AVOID', exitRetentionPct };
  }
  if (input.packageModuleCount === 0) {
    return { verdict: 'UNVERIFIED', exitRetentionPct };
  }
  if (
    input.edgeVerdictCategory === 'CAUTION' ||
    input.honeypot.verdict === 'HONEYPOT_RISK' ||
    input.asymmetricTaxCheck?.status === 'HONEYPOT_RISK' ||
    input.asymmetricTaxCheck?.status === 'HIGH_TAX' ||
    input.lpConcentrationCheck?.severity === 'high' ||
    input.lpConcentrationCheck?.severity === 'mid'
  ) {
    return { verdict: 'CAUTION', exitRetentionPct };
  }
  return { verdict: 'CHECKED', exitRetentionPct };
}
