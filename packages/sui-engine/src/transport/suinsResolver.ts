import type { SuiNetwork } from '../clients/dualNetwork.js';
import { sharedSuiTransport } from './suiTransportPool.js';

/**
 * Native 2026 SuiNS Forward & Reverse GraphQL Resolver (`suinsResolver.ts`).
 * Uses `nameRecord(name)` and `address(address) { defaultNameRecord { domain } }`
 * with 5-minute TTL LRU caching (zero deprecated JSON-RPC `suix_resolveNameServiceAddress`).
 */

export interface SuinsResolution {
  readonly domain: string;
  readonly address: string;
  readonly network: SuiNetwork;
  readonly cachedAtMs: number;
}

const SUINS_NAME_RE = /^[a-z0-9-]{2,64}(\.[a-z0-9-]+)*\.sui$/;
const SUI_HEX_RE = /^0x[0-9a-fA-F]{1,64}$/;
const CACHE_TTL_MS = 5 * 60_000;

const forwardCache = new Map<string, { at: number; value: string | null }>();
const reverseCache = new Map<string, { at: number; value: string | null }>();

export function isSuinsName(raw: string): boolean {
  return SUINS_NAME_RE.test(raw.trim().toLowerCase());
}

export function normalizeHex64(address: string): string {
  const clean = address.trim().toLowerCase();
  if (!SUI_HEX_RE.test(clean)) return clean;
  return `0x${clean.slice(2).padStart(64, '0')}`;
}

export async function resolveSuinsForward(
  domain: string,
  network: SuiNetwork = 'mainnet',
): Promise<string | null> {
  const clean = domain.trim().toLowerCase();
  if (!isSuinsName(clean)) return null;

  const cacheKey = `${network}:${clean}`;
  const cached = forwardCache.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.value;
  }

  try {
    const res = await sharedSuiTransport.graphql<{
      nameRecord?: { target?: { address?: string | null } | null } | null;
      address?: { address?: string | null } | null;
    }>(
      network,
      `query ResolveSuins($name: String!) {
        nameRecord(name: $name) {
          target { address }
        }
        address(name: $name) {
          address
        }
      }`,
      { name: clean },
      { timeoutMs: 5500, maxRetries: 1 },
    );
    const addr = res.data?.nameRecord?.target?.address ?? res.data?.address?.address ?? null;
    const normalized = addr ? normalizeHex64(addr) : null;
    forwardCache.set(cacheKey, { at: Date.now(), value: normalized });
    if (normalized) {
      reverseCache.set(`${network}:${normalized}`, { at: Date.now(), value: clean });
    }
    return normalized;
  } catch {
    return null;
  }
}

export async function resolveSuinsReverse(
  address: string,
  network: SuiNetwork = 'mainnet',
): Promise<string | null> {
  const trimmed = address.trim();
  if (!SUI_HEX_RE.test(trimmed)) return null;
  const norm = normalizeHex64(trimmed);
  const cacheKey = `${network}:${norm}`;
  const cached = reverseCache.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.value;
  }

  try {
    const res = await sharedSuiTransport.graphql<{
      address?: { defaultNameRecord?: { domain?: string | null } | null } | null;
    }>(
      network,
      `query ReverseSuins($addr: SuiAddress!) {
        address(address: $addr) {
          defaultNameRecord { domain }
        }
      }`,
      { addr: norm },
      { timeoutMs: 5500, maxRetries: 1 },
    );
    const domain = res.data?.address?.defaultNameRecord?.domain ?? null;
    reverseCache.set(cacheKey, { at: Date.now(), value: domain });
    return domain;
  } catch {
    return null;
  }
}

/**
 * Resolves either a `.sui` domain name OR a raw `0x...` address into a canonical 64-hex Sui address.
 */
export async function resolveAddressOrSuins(
  input: string,
  network: SuiNetwork = 'mainnet',
): Promise<{ address: string | null; suins: string | null }> {
  const clean = input.trim();
  if (isSuinsName(clean)) {
    const resolved = await resolveSuinsForward(clean, network);
    return { address: resolved, suins: clean.toLowerCase() };
  }
  if (SUI_HEX_RE.test(clean)) {
    const norm = normalizeHex64(clean);
    const suins = await resolveSuinsReverse(norm, network);
    return { address: norm, suins };
  }
  return { address: null, suins: null };
}

/**
 * Batch-resolves default `.sui` reverse names for a list of addresses (e.g. top-holders table)
 * in a single GraphQL request.
 */
export async function batchResolveSuinsReverse(
  addresses: readonly string[],
  network: SuiNetwork = 'mainnet',
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const now = Date.now();
  const missing: string[] = [];

  for (const raw of addresses) {
    if (!SUI_HEX_RE.test(raw.trim())) continue;
    const norm = normalizeHex64(raw);
    const hit = reverseCache.get(`${network}:${norm}`);
    if (hit && now - hit.at < CACHE_TTL_MS) {
      if (hit.value) out.set(norm, hit.value);
    } else if (!missing.includes(norm) && missing.length < 24) {
      missing.push(norm);
    }
  }

  if (missing.length === 0) return out;

  const decl = missing.map((_, i) => `$a${i}: SuiAddress!`).join(', ');
  const body = missing
    .map((_, i) => `r${i}: address(address: $a${i}) { defaultNameRecord { domain } }`)
    .join('\n');
  const vars: Record<string, unknown> = {};
  missing.forEach((a, i) => {
    vars[`a${i}`] = a;
  });

  try {
    const res = await sharedSuiTransport.graphql<Record<string, { defaultNameRecord?: { domain?: string } | null } | null>>(
      network,
      `query BatchRevSuins(${decl}) { ${body} }`,
      vars,
      { timeoutMs: 6500, maxRetries: 1 },
    );
    missing.forEach((addr, i) => {
      const dom = res.data?.[`r${i}`]?.defaultNameRecord?.domain ?? null;
      reverseCache.set(`${network}:${addr}`, { at: Date.now(), value: dom });
      if (dom) out.set(addr, dom);
    });
  } catch {
    // Non-fatal: table continues showing shortened 0x addresses cleanly
  }
  return out;
}

export function clearSuinsCache(): void {
  forwardCache.clear();
  reverseCache.clear();
}
