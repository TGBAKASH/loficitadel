import { ASSETS, type AssetId } from './types.js';

const BASE_UNIT = /^\d+$/;
export const MAX_U64 = (1n << 64n) - 1n;

export function parseAmount(value: string): bigint | null {
  if (typeof value !== 'string' || !BASE_UNIT.test(value)) return null;
  try {
    return BigInt(value);
  } catch {
    return null;
  }
}

export function maxAmount(a: string, b: string): string {
  const x = parseAmount(a);
  const y = parseAmount(b);
  if (x === null || y === null) {
    throw new Error(`Invalid base-unit amount in maxAmount: "${x === null ? a : b}"`);
  }
  return (x >= y ? x : y).toString();
}

export function minAmount(a: string, b: string): string {
  const x = parseAmount(a);
  const y = parseAmount(b);
  if (x === null || y === null) {
    throw new Error(`Invalid base-unit amount in minAmount: "${x === null ? a : b}"`);
  }
  return (x <= y ? x : y).toString();
}

export function addAmounts(a: string, b: string): string {
  const x = parseAmount(a);
  const y = parseAmount(b);
  if (x === null || y === null) {
    throw new Error(`Invalid base-unit amount in addAmounts: "${x === null ? a : b}"`);
  }
  return (x + y).toString();
}

export function amountToFloat(value: string, decimals: number): number {
  const parsed = parseAmount(value);
  if (parsed === null) {
    throw new Error(`Invalid base-unit amount in amountToFloat: "${value}"`);
  }
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw new Error(`Invalid decimals in amountToFloat: "${decimals}"`);
  }
  return Number(parsed) / 10 ** decimals;
}

export function decimalsFor(asset: AssetId): number {
  return ASSETS[asset]?.decimals ?? 9;
}

export function formatAmount(value: string, asset: AssetId): string {
  const parsed = parseAmount(value.startsWith('-') ? value.slice(1) : value);
  if (parsed === null) return value;
  if (!Object.hasOwn(ASSETS, asset)) return `${value} base units`;
  const decimals = decimalsFor(asset);
  const scale = 10n ** BigInt(decimals);
  const whole = parsed / scale;
  const frac = (parsed % scale).toString().padStart(decimals, '0').replace(/0+$/, '');
  const text = frac.length > 0 ? `${whole}.${frac}` : `${whole}`;
  return parsed !== 0n && value.startsWith('-') ? `-${text}` : text;
}

/** Convert a decimal input to one Move u64. Aggregates can still exceed u64. */
export function toBaseUnits(input: string, asset: AssetId): string | null {
  if (!Object.hasOwn(ASSETS, asset)) return null;
  const decimals = decimalsFor(asset);
  const trimmed = input.trim();
  if (!/^\d*(\.\d*)?$/.test(trimmed) || trimmed === '' || trimmed === '.') return null;
  const [whole = '0', frac = ''] = trimmed.split('.');
  if (frac.length > decimals) return null;
  const padded = frac.padEnd(decimals, '0');
  const combined = `${whole}${padded}`.replace(/^0+(?=\d)/, '');
  return combined.length <= 20 && BigInt(combined) <= MAX_U64 ? combined : null;
}
