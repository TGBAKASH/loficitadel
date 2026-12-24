import type { FragmentedCoinMember } from '@lofi-citadel/sui-engine';

/**
 * Multi-Coin Sui Gas Payment Solver (`gasReservationSolver.ts`).
 *
 * Prevents pre-execution `InsufficientGas` aborts when a wallet holds fragmented SUI coins
 * where the single largest coin alone has less than `requiredGasReserveMist` before merging:
 *   - Pins enough valid gas-payment coins (`objectId`, `version`, `digest`) so total gas
 *     payment balance >= `targetReserveMist`.
 *   - Leaves remaining SUI fragment coins outside `gasPayment` so `tx.mergeCoins(tx.gas, extras)`
 *     merges and destroys every extra SUI coin object cleanly!
 */

export interface SolvedSuiGasSplit {
  readonly gasPaymentCoins: FragmentedCoinMember[];
  readonly mergeIntoGasCoins: FragmentedCoinMember[];
  readonly totalGasBalanceMist: bigint;
}

export function solveSuiGasCoins(
  primaryKeep: FragmentedCoinMember,
  extraCandidates: readonly FragmentedCoinMember[],
  targetReserveMist = 25_000_000n,
): SolvedSuiGasSplit {
  const validAll = [primaryKeep, ...extraCandidates].filter(
    (m) => Boolean(m.objectId) && Boolean(m.digest) && m.version > 0,
  );
  if (validAll.length === 0) {
    return {
      gasPaymentCoins: [],
      mergeIntoGasCoins: [...extraCandidates],
      totalGasBalanceMist: 0n,
    };
  }

  // Largest first so minimum coin count is consumed by Sui's gas payment vector
  const sorted = [...validAll].sort((a, b) => {
    const ba = BigInt(a.balanceRaw || '0');
    const bb = BigInt(b.balanceRaw || '0');
    return bb > ba ? 1 : bb < ba ? -1 : 0;
  });

  const gasPaymentCoins: FragmentedCoinMember[] = [];
  const mergeIntoGasCoins: FragmentedCoinMember[] = [];
  let accumulated = 0n;

  for (const coin of sorted) {
    const bal = BigInt(coin.balanceRaw || '0');
    if (gasPaymentCoins.length === 0 || (accumulated < targetReserveMist && gasPaymentCoins.length < 16)) {
      gasPaymentCoins.push(coin);
      accumulated += bal;
    } else {
      mergeIntoGasCoins.push(coin);
    }
  }

  // Preserve any candidate lacking digest/version solely in merge list if not already picked
  const pickedIds = new Set(gasPaymentCoins.map((c) => c.objectId.toLowerCase()));
  for (const c of extraCandidates) {
    const idLower = c.objectId.toLowerCase();
    if (!pickedIds.has(idLower) && !mergeIntoGasCoins.some((m) => m.objectId.toLowerCase() === idLower)) {
      mergeIntoGasCoins.push(c);
    }
  }

  return {
    gasPaymentCoins,
    mergeIntoGasCoins,
    totalGasBalanceMist: accumulated,
  };
}
