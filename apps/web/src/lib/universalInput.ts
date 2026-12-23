import { isLikelyTxDigest } from '@lofi-citadel/sui-engine';

/**
 * Universal Input Classifier & `?scan=` Shareable Deep-Link Helper (`universalInput.ts`).
 */

export type UniversalInputKind = 'url' | 'coin_type' | 'tx_digest' | 'hex_id' | 'empty' | 'unknown';

export function classifyUniversalInput(raw: string): UniversalInputKind {
  const s = raw.trim();
  if (!s) return 'empty';
  if (/^(https?|javascript|data|file|blob):/i.test(s)) return 'url';
  if (/^0x[0-9a-fA-F]{1,64}::[A-Za-z_][A-Za-z0-9_]*::[A-Za-z_][A-Za-z0-9_]*$/.test(s)) return 'coin_type';
  if (/^0x[0-9a-fA-F]{4,64}$/.test(s)) return 'hex_id';
  if (isLikelyTxDigest(s)) return 'tx_digest';
  if (/^(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}(?:[:/?#]|$)/.test(s) || s.includes('xn--')) return 'url';
  return 'unknown';
}

export function buildShareableScanUrl(target: string): string {
  if (typeof window === 'undefined') return `?scan=${encodeURIComponent(target)}`;
  const url = new URL(window.location.href);
  url.searchParams.set('scan', target.trim());
  return url.toString();
}

export function readInitialScanParam(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = new URLSearchParams(window.location.search).get('scan');
    return val?.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}
