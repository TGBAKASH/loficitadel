import {
  evaluateAsymmetricTaxOrHoneypot,
  evaluateSingleLpConcentration,
} from '@lofi-citadel/sui-engine';

export interface TokenExitTaxInput {
  readonly honeypot: {
    readonly tested: boolean;
    readonly tokensBought: number;
    readonly retentionPct: number;
  };
  readonly hasActiveDenyCap: boolean;
  readonly exitCliff?: ReadonlyArray<{
    readonly usdSize: number;
    readonly ok: boolean;
    readonly outputUsd: number;
  }>;
}

/**
 * Pure adapter wiring `poolIntegrityGuard` Rule 8 (`evaluateAsymmetricTaxOrHoneypot`)
 * into the live token-check pipeline using already-fetched quotes & caps (zero extra network calls).
 */
export function evaluateTokenExitTax(input: TokenExitTaxInput): ReturnType<typeof evaluateAsymmetricTaxOrHoneypot> | null {
  if (
    input.honeypot.tested &&
    input.honeypot.tokensBought > 0 &&
    Number.isFinite(input.honeypot.retentionPct)
  ) {
    const retention = Math.max(0, input.honeypot.retentionPct);
    return evaluateAsymmetricTaxOrHoneypot({
      inputUsd: 100,
      buyOutUsd: 100,
      sellBackUsd: retention,
      hasActiveDenyCap: input.hasActiveDenyCap,
    });
  }

  const cliffRows = input.exitCliff ?? [];
  const cliffRef =
    cliffRows.find((r) => r.ok && r.usdSize === 250) ??
    cliffRows.find((r) => r.ok && r.usdSize > 0 && r.usdSize <= 250);
  if (cliffRef && Number.isFinite(cliffRef.outputUsd)) {
    return evaluateAsymmetricTaxOrHoneypot({
      inputUsd: cliffRef.usdSize,
      buyOutUsd: cliffRef.usdSize,
      sellBackUsd: Math.max(0, cliffRef.outputUsd),
      hasActiveDenyCap: input.hasActiveDenyCap,
    });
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
      readonly isDeployer: boolean;
      readonly deployerCoFunded: boolean;
      readonly shareOfTotalSupplyPct: number;
    }>;
  } | null;
}

/**
 * Pure adapter wiring `poolIntegrityGuard` Rule 9 (`evaluateSingleLpConcentration`)
 * into the live token-check pipeline using already-fetched direct pool LP counts
 * and verified total-supply creator cluster share (never inflating partial samples).
 */
export function evaluateTokenLpConcentration(
  input: TokenLpConcentrationInput,
): ReturnType<typeof evaluateSingleLpConcentration> | null {
  const topPool = input.directPools?.live ? input.directPools.pools[0] : undefined;
  const quoteUsdKnown =
    topPool !== undefined &&
    !(topPool.quoteSymbol === 'SUI' && input.directPools?.suiUsdUsed === 0);
  const topLpSharePct =
    topPool && quoteUsdKnown && topPool.lpPositionCount === 1 && topPool.quoteReserveUsd < 50_000
      ? 100
      : null;

  const creatorHolderSharePct =
    input.holderReport?.live && input.holderReport.supplyBasis === 'total_supply'
      ? Math.min(
          100,
          Number(
            input.holderReport.holders
              .filter((h) => !h.isPool && (h.isDeployer || h.deployerCoFunded))
              .reduce(
                (sum, h) =>
                  sum + (Number.isFinite(h.shareOfTotalSupplyPct) && h.shareOfTotalSupplyPct > 0 ? h.shareOfTotalSupplyPct : 0),
                0,
              )
              .toFixed(2),
          ),
        )
      : null;

  if (topLpSharePct === null && creatorHolderSharePct === null) return null;

  return evaluateSingleLpConcentration({
    topLpSharePct,
    creatorHolderSharePct,
  });
}
