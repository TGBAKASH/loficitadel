/**
 * Exact Zero-Dependency Fixed-Point Lending, Margin, Borrower Health &
 * Checkpoint-Pinned Supplier Concentration Math (`lendingFixedPointMath.ts`).
 *
 * Selectively ported from verified Move-matching pure `BigInt` math (zero `decimal.js` dep):
 *   1. Suilend WAD (1e18) fee-adjusted `u256`-floor reserve accounting (fixes SDK 19.0.1 drift)
 *   2. DeepBook Margin (1e9) `u64`-floor rates, impaired-debt branch, & withdrawal bucket limiter
 *   3. DeepBook `oracle.move` dual upward-rounding borrower health ratio & price shock simulator
 *   4. Checkpoint-pinned exact integer top-1 / top-5 supplier share concentration bounds
 */

export const YEAR_SECONDS = 31_536_000;
const WAD = 10n ** 18n;
const MARGIN_SCALE = 1_000_000_000n;
const MAX_U64 = (1n << 64n) - 1n;
const MAX_RATIO = 1_000_000_000_000n;

function assertUint(v: unknown, bits = 64): bigint {
  const s = (typeof v === 'number' && Number.isSafeInteger(v)) || typeof v === 'bigint' ? String(v) : v;
  if (typeof s !== 'string' || s.length > 78 || !/^(0|[1-9]\d*)$/.test(s)) {
    throw new Error('Invalid unsigned integer amount');
  }
  const n = BigInt(s);
  if (n >= 1n << BigInt(bits)) throw new Error(`Unsigned integer exceeds u${bits}`);
  return n;
}

function assertInt(v: unknown, min: number, max: number): number {
  const n = typeof v === 'string' && /^-?\d{1,16}$/.test(v) ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < min || n > max) {
    throw new Error('Invalid integer');
  }
  return n;
}

export function formatScaledUnitsBigInt(raw: bigint, decimals: number): string {
  const neg = raw < 0n;
  const abs = neg ? -raw : raw;
  const d = assertInt(decimals, 0, 38);
  const scale = 10n ** BigInt(d);
  const whole = abs / scale;
  const frac = d === 0 ? '' : (abs % scale).toString().padStart(d, '0').replace(/0+$/, '');
  const text = frac ? `${whole}.${frac}` : `${whole}`;
  return neg && abs !== 0n ? `-${text}` : text;
}

export function formatPercentBigInt(part: bigint, whole: bigint, precisionDigits = 4): string | undefined {
  if (whole <= 0n) return undefined;
  const scale = 10n ** BigInt(precisionDigits);
  const scaled = (part * 100n * scale) / whole;
  const intPart = scaled / scale;
  const fracPart = (scaled % scale).toString().padStart(precisionDigits, '0').replace(/0+$/, '');
  return fracPart ? `${intPart}.${fracPart}` : `${intPart}`;
}

/* -------------------------------------------------------------------------- */
/* 1. Suilend WAD (1e18) fee-adjusted Move u256-floor reserve accounting      */
/* -------------------------------------------------------------------------- */

const wMul = (a: bigint, b: bigint) => assertUint(a * b, 256) / WAD;
const wDiv = (a: bigint, b: bigint) => assertUint(a * WAD, 256) / b;
const wadFromBps = (bps: string) => assertUint(bps) * (WAD / 10_000n);

export interface SuilendReserveCurve {
  readonly utilizationPct: readonly number[];
  readonly borrowBps: readonly string[];
  readonly spreadBps: string;
}

export interface SuilendReserveState {
  readonly cash: string;
  readonly shares: string;
  readonly debtWad: string;
  readonly feesWad: string;
  readonly cumulativeRate: string;
  readonly updatedSeconds: number;
  readonly curve: SuilendReserveCurve;
}

export function suilendReserveRates(curve: SuilendReserveCurve, utilizationWad: string) {
  const u = assertUint(utilizationWad, 256);
  const spread = wadFromBps(curve.spreadBps);
  const { utilizationPct: x, borrowBps: y } = curve;
  if (u > WAD || spread > WAD || x.length < 2 || x.length > 101 || x.length !== y.length || x[0] !== 0 || x.at(-1) !== 100) {
    throw new Error('Invalid Suilend interest curve');
  }
  let left = 0n;
  let apr = wadFromBps(y[0]!);
  let borrow: bigint | undefined;
  for (let i = 1; i < x.length; i += 1) {
    const right = BigInt(assertInt(x[i], 1, 100)) * (WAD / 100n);
    const next = wadFromBps(y[i]!);
    if (right <= left || next < apr) throw new Error('Non-monotonic Suilend curve');
    if (borrow === undefined && u <= right) {
      borrow = apr + wMul(wDiv(u - left, right - left), next - apr);
    }
    left = right;
    apr = next;
  }
  if (borrow === undefined) throw new Error('Missing Suilend rate');
  return { borrowApr: borrow.toString(), supplyApr: wMul(wMul(WAD - spread, borrow), u).toString() };
}

function compoundWad(rate: bigint, seconds: number): bigint {
  let base = WAD + rate / BigInt(YEAR_SECONDS);
  let result = WAD;
  for (let n = seconds; n > 0; n = Math.floor(n / 2)) {
    if (n % 2 === 1) result = wMul(result, base);
    base = wMul(base, base);
  }
  return result;
}

export function suilendReserveMetrics(r: SuilendReserveState, clockMs: number) {
  const atSec = Math.floor(assertInt(clockMs, 1000, Number.MAX_SAFE_INTEGER) / 1000);
  const elapsed = atSec - assertInt(r.updatedSeconds, 1, atSec);
  const cash = assertUint(r.cash) * WAD;
  const shares = assertUint(r.shares);
  const debt = assertUint(r.debtWad, 256);
  const fees = assertUint(r.feesWad, 256);
  const index = assertUint(r.cumulativeRate, 256);
  if (fees > cash || index < WAD) throw new Error('Inconsistent Suilend accounting');
  const supply = assertUint(cash + debt, 256) - fees;
  if (shares === 0n && supply !== 0n) throw new Error('Missing Suilend shares');
  const utilization = supply === 0n ? 0n : wDiv(debt, supply);
  const rates = suilendReserveRates(r.curve, utilization.toString());
  const factor = compoundWad(BigInt(rates.borrowApr), elapsed);
  const interest = wMul(debt, factor - WAD);
  const spread = wMul(interest, wadFromBps(r.curve.spreadBps));
  const accruedDebt = assertUint(debt + interest, 256);
  const accruedFees = assertUint(fees + spread, 256);
  const accruedSupply = assertUint(cash + accruedDebt, 256) - accruedFees;
  return {
    ...rates,
    utilization: utilization.toString(),
    interestWad: interest.toString(),
    spreadWad: spread.toString(),
    accruedDebtWad: accruedDebt.toString(),
    accruedFeesWad: accruedFees.toString(),
    accruedSupplyWad: accruedSupply.toString(),
    accruedRate: wMul(index, factor).toString(),
    shareRatio: (shares === 0n ? WAD : wDiv(accruedSupply, shares * WAD)).toString(),
  };
}

/* -------------------------------------------------------------------------- */
/* 2. DeepBook Margin (1e9) u64-floor rates & withdrawal limiter              */
/* -------------------------------------------------------------------------- */

const mMul = (a: bigint, b: bigint) => assertUint((a * b) / MARGIN_SCALE);
const mDiv = (a: bigint, b: bigint) => assertUint((a * MARGIN_SCALE) / b);
const mMin = (a: bigint, b: bigint) => (a < b ? a : b);
const mFrac = (v: unknown) => {
  const n = assertUint(v);
  if (n > MARGIN_SCALE) throw new Error('Fraction exceeds 1.0');
  return n;
};
const YEAR_MS = BigInt(YEAR_SECONDS) * 1_000n;

export interface DeepBookMarginCurve {
  readonly base: string;
  readonly slope: string;
  readonly optimal: string;
  readonly excess: string;
  readonly spread: string;
}

export interface DeepBookMarginState {
  readonly supply: string;
  readonly borrow: string;
  readonly supplyShares: string;
  readonly borrowShares: string;
  readonly updatedAt: number;
  readonly cash: string;
  readonly supplyCap: string;
  readonly maxUtilization: string;
  readonly minBorrow: string;
  readonly curve: DeepBookMarginCurve;
  readonly limiter: {
    readonly enabled: boolean;
    readonly available: string;
    readonly capacity: string;
    readonly refillPerMs: string;
    readonly updatedAt: number;
  };
}

export function deepbookMarginRate(curve: DeepBookMarginCurve, utilization: string) {
  const u = mFrac(utilization);
  const k = mFrac(curve.optimal);
  const base = assertUint(curve.base);
  const slope = assertUint(curve.slope);
  const excess = assertUint(curve.excess);
  const borrow = assertUint(base + mMul(mMin(k, u), slope) + mMul(u > k ? u - k : 0n, excess));
  return {
    borrowApr: borrow.toString(),
    supplyApr: mMul(mMul(borrow, u), MARGIN_SCALE - mFrac(curve.spread)).toString(),
  };
}

export function deepbookMarginMetrics(state: DeepBookMarginState, atMs: number) {
  assertInt(atMs, 1, Number.MAX_SAFE_INTEGER);
  const elapsed = BigInt(atMs - assertInt(state.updatedAt, 1, atMs));
  const s = assertUint(state.supply);
  const b = assertUint(state.borrow);
  const ss = assertUint(state.supplyShares);
  const bs = assertUint(state.borrowShares);
  const cash = assertUint(state.cash);
  const max = mFrac(state.maxUtilization);
  const k = mFrac(state.curve.optimal);
  const spread = mFrac(state.curve.spread);
  assertUint(state.supplyCap);
  assertUint(state.minBorrow);
  if (max < k || (b > 0n && bs === 0n)) throw new Error('Inconsistent margin state');
  const utilization = b === 0n ? 0n : b >= s ? MARGIN_SCALE : mDiv(b, s);
  const rates = deepbookMarginRate(state.curve, utilization.toString());
  const rate = assertUint(rates.borrowApr);
  // Impaired pool (debt >= supply) uses full-debt supply APR floor matching Move.
  const supplyApr =
    b < s ? rates.supplyApr : s === 0n ? '0' : mMin(MAX_U64, (mMul(rate, MARGIN_SCALE - spread) * b) / s).toString();
  const interest = mMul(mMul(b, rate), mDiv(elapsed, YEAR_MS));
  const fee = mMul(interest, spread);
  const currentSupply = assertUint(s + interest) - fee;
  const currentBorrow = assertUint(b + interest);
  const l = state.limiter;
  if (typeof l.enabled !== 'boolean') throw new Error('Missing withdrawal limiter');
  const refillMs = BigInt(atMs - assertInt(l.updatedAt, 1, atMs));
  const capacity = assertUint(l.capacity);
  const available = assertUint(l.available);
  const refill = assertUint(l.refillPerMs);
  if (available > capacity) throw new Error('Invalid withdrawal bucket');
  const bucket = l.enabled ? mMin(capacity, available + refill * refillMs) : MAX_U64;
  return {
    utilization: utilization.toString(),
    borrowApr: rates.borrowApr,
    supplyApr,
    interest: interest.toString(),
    protocolFee: fee.toString(),
    accruedSupply: currentSupply.toString(),
    accruedBorrow: currentBorrow.toString(),
    supplyRatio: (ss === 0n ? MARGIN_SCALE : mDiv(currentSupply, ss)).toString(),
    borrowRatio: (bs === 0n ? MARGIN_SCALE : mDiv(currentBorrow, bs)).toString(),
    withdrawalLimit: l.enabled ? bucket.toString() : undefined,
    withdrawalRoom: mMin(bucket, cash).toString(),
    aboveOptimal: utilization > k,
    aboveMaximum: utilization >= max && b > 0n,
    impaired: b > s,
  };
}

export function deepbookSupplierValue(
  state: DeepBookMarginState,
  metrics: ReturnType<typeof deepbookMarginMetrics>,
  shares: string,
) {
  const n = assertUint(shares);
  const total = assertUint(state.supplyShares);
  if (n === 0n || n > total) throw new Error('Supply shares out of range');
  const amount = mMul(n, assertUint(metrics.supplyRatio));
  return {
    shares: n.toString(),
    amount: amount.toString(),
    storedAmount: mMul(n, mDiv(assertUint(state.supply), total)).toString(),
    withdrawalRoom: mMin(amount, assertUint(metrics.withdrawalRoom)).toString(),
  };
}

export function deepbookDebtValue(
  state: DeepBookMarginState,
  metrics: ReturnType<typeof deepbookMarginMetrics>,
  shares: string,
): string {
  const n = assertUint(shares);
  if (n > assertUint(state.borrowShares)) throw new Error('Borrow shares out of range');
  return assertUint((n * assertUint(metrics.borrowRatio) + MARGIN_SCALE - 1n) / MARGIN_SCALE).toString();
}

/* -------------------------------------------------------------------------- */
/* 3. DeepBook `oracle.move` dual upward-rounding borrower health             */
/* -------------------------------------------------------------------------- */

const upDiv = (n: bigint, d: bigint) => (n + d - 1n) / d;
const tenPow = (n: number) => 10n ** BigInt(assertInt(n, 0, 38));

export interface OraclePriceReading {
  readonly raw: string;
  readonly decimals: number;
}

export interface BorrowerHealthInput {
  readonly assets: readonly [{ readonly decimals: number }, { readonly decimals: number }];
  readonly debtSide: 0 | 1;
  readonly balances: readonly [string, string];
  readonly debts: readonly [string, string];
  readonly threshold: string;
}

function oracleToUsd(amount: bigint, assetDecimals: number, reading: OraclePriceReading): bigint {
  const price = assertUint(reading.raw);
  if (price === 0n) throw new Error('Missing oracle price');
  const priced = upDiv(assertUint(amount * price, 128), tenPow(reading.decimals));
  return assertUint(upDiv(assertUint(priced * tenPow(10), 128), tenPow(10 + assetDecimals - 9)));
}

function oracleFromUsd(usd: bigint, assetDecimals: number, reading: OraclePriceReading): bigint {
  const n = assertUint(usd * tenPow(10 + assetDecimals + reading.decimals - 9), 128);
  return assertUint(upDiv(upDiv(n, assertUint(reading.raw)), tenPow(10)));
}

export function deepbookBorrowerValue(
  input: BorrowerHealthInput,
  prices: readonly [OraclePriceReading, OraclePriceReading],
) {
  const i = input.debtSide;
  const j = i === 0 ? 1 : 0;
  const debt = assertUint(input.debts[i]);
  const limit = assertUint(input.threshold);
  if (debt === 0n || assertUint(input.debts[j]) !== 0n || limit === 0n || limit > MAX_RATIO) {
    throw new Error('Invalid debt or threshold');
  }
  const same = assertUint(input.balances[i]);
  const other = assertUint(input.balances[j]);
  const held = oracleToUsd(same, input.assets[i].decimals, prices[i]);
  const converted = oracleToUsd(other, input.assets[j].decimals, prices[j]);
  const assets = assertUint(same + oracleFromUsd(converted, input.assets[i].decimals, prices[i]));
  const thresholdValue = assertUint((debt * MAX_RATIO) / MARGIN_SCALE);
  const ratio = assets >= thresholdValue ? MAX_RATIO : (assets * MARGIN_SCALE) / debt;
  return {
    ratio: ratio.toString(),
    below: ratio < limit,
    atLimit: ratio === limit,
    capped: ratio === MAX_RATIO,
    distance: (ratio - limit).toString(),
    assetsInDebtUnits: assets.toString(),
    assetsUsd: formatScaledUnitsBigInt(held + converted, 9),
    debtUsd: formatScaledUnitsBigInt(oracleToUsd(debt, input.assets[i].decimals, prices[i]), 9),
  };
}

export function deepbookBorrowerShock(
  input: BorrowerHealthInput,
  prices: readonly [OraclePriceReading, OraclePriceReading],
  basePercentChange: number,
) {
  const change = assertInt(basePercentChange, -90, 100);
  const shockedBaseRaw = assertUint((assertUint(prices[0].raw) * BigInt(100 + change)) / 100n).toString();
  return deepbookBorrowerValue(input, [{ ...prices[0], raw: shockedBaseRaw }, prices[1]]);
}

/* -------------------------------------------------------------------------- */
/* 4. Exact Integer Supplier Share Concentration Bounds                       */
/* -------------------------------------------------------------------------- */

export interface SupplierConcentrationInput {
  readonly entries: number;
  readonly scanned: number;
  readonly active: number;
  readonly total: string;
  readonly observed: string;
  readonly largest: readonly string[];
  readonly scanLimit?: number;
}

const descBigInt = (a: bigint, b: bigint) => (a === b ? 0 : a > b ? -1 : 1);

export function computeSupplierConcentration(s: SupplierConcentrationInput) {
  const scanLimit = s.scanLimit ?? 6_400;
  const size = assertInt(s.entries, 0, Number.MAX_SAFE_INTEGER);
  const scanned = assertInt(s.scanned, 0, Math.min(size, scanLimit));
  const active = assertInt(s.active, 0, scanned);
  const total = assertUint(s.total);
  const observed = assertUint(s.observed);
  if (s.largest.length !== Math.min(active, 5) || observed > total || (scanned === size && observed !== total)) {
    throw new Error('Inconsistent supplier share evidence');
  }
  const leaders = s.largest.map((v) => assertUint(v));
  if (leaders.some((v, i) => v === 0n || (i > 0 && leaders[i - 1]! < v))) {
    throw new Error('Supplier leaders must be strictly positive and descending');
  }
  const leaderSum = leaders.reduce((acc, v) => acc + v, 0n);
  const other = BigInt(active - leaders.length);
  const rest = observed - leaderSum;
  if (rest < other || rest > other * (leaders.at(-1) ?? 0n)) {
    throw new Error('Inconsistent residual supplier shares');
  }
  const unseen = BigInt(size - scanned);
  const remaining = total - observed;
  const flat =
    unseen === 0n
      ? []
      : Array.from({ length: Math.min(5, size - scanned) }, (_, i) => remaining / unseen + (BigInt(i) < remaining % unseen ? 1n : 0n));
  const low = [...leaders, ...flat].sort(descBigInt);
  const high = [...leaders, remaining].sort(descBigInt);
  const bounds = (k: number) => {
    const min = low.slice(0, k).reduce((acc, v) => acc + v, 0n);
    const max = high.slice(0, k).reduce((acc, v) => acc + v, 0n);
    return {
      min: min.toString(),
      max: max.toString(),
      minPct: formatPercentBigInt(min, total),
      maxPct: formatPercentBigInt(max, total),
    };
  };
  return {
    complete: scanned === size,
    coveragePct: formatPercentBigInt(observed, total),
    more: scanned < size && scanned < scanLimit,
    largest: bounds(1),
    topFive: bounds(5),
  };
}
