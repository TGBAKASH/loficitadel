/**
 * Official MystenLabs `wallet_blocklist` Synchronizer (`blocklistSync.ts`).
 *
 * Server-only (inside `@lofi-citadel/edge-intel`).
 * Pulls Mysten Labs' official allowlist & blocklist JSONs with bounded timeout,
 * max payload guard, and 5-minute in-memory edge cache. Never follows untrusted redirects.
 */

export interface MystenDomainLists {
  readonly fetchedAtMs: number;
  readonly allowlist: Set<string>;
  readonly blocklist: Set<string>;
  readonly live: boolean;
}

const ALLOWLIST_URL =
  'https://raw.githubusercontent.com/MystenLabs/wallet_blocklist/main/allowlists/domain-list.json';
const BLOCKLIST_URL =
  'https://raw.githubusercontent.com/MystenLabs/wallet_blocklist/main/blocklists/domain-list.json';
const CACHE_TTL_MS = 300_000;
const FETCH_TIMEOUT_MS = 4_500;
const MAX_LIST_BYTES = 512 * 1024;

let cachedLists: MystenDomainLists | null = null;
let inflight: Promise<MystenDomainLists> | null = null;

function parseDomainArray(raw: unknown): Set<string> {
  const out = new Set<string>();
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object'
      ? (raw as { allowlist?: unknown[]; blocklist?: unknown[]; domains?: unknown[] }).blocklist ??
        (raw as { allowlist?: unknown[] }).allowlist ??
        (raw as { domains?: unknown[] }).domains ??
        []
      : [];
  if (!Array.isArray(list)) return out;
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const cleaned = item.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0] ?? '';
    if (cleaned && /^[a-z0-9.-]+$/.test(cleaned)) {
      out.add(cleaned);
    }
  }
  return out;
}

async function fetchJsonBounded(url: string): Promise<unknown | null> {
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      redirect: 'manual',
    });
    if (!res.ok) return null;
    const declaredLen = Number(res.headers.get('content-length') ?? '0');
    if (Number.isFinite(declaredLen) && declaredLen > MAX_LIST_BYTES) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    const text = await res.text();
    if (text.length > MAX_LIST_BYTES) return null;
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export async function getMystenDomainLists(forceRefresh = false): Promise<MystenDomainLists> {
  if (!forceRefresh && cachedLists && Date.now() - cachedLists.fetchedAtMs < CACHE_TTL_MS) {
    return cachedLists;
  }
  if (inflight) return inflight;

  inflight = (async () => {
    const [allowRaw, blockRaw] = await Promise.all([
      fetchJsonBounded(ALLOWLIST_URL),
      fetchJsonBounded(BLOCKLIST_URL),
    ]);
    const allowlist = parseDomainArray(allowRaw);
    const blocklist = parseDomainArray(blockRaw);
    const live = allowlist.size > 0 || blocklist.size > 0;
    const result: MystenDomainLists = {
      fetchedAtMs: Date.now(),
      allowlist: live ? allowlist : (cachedLists?.allowlist ?? new Set()),
      blocklist: live ? blocklist : (cachedLists?.blocklist ?? new Set()),
      live,
    };
    cachedLists = result;
    return result;
  })().finally(() => {
    inflight = null;
  });

  return inflight;
}

export function matchesDomainSet(hostname: string, set: ReadonlySet<string>): boolean {
  const clean = hostname.toLowerCase().replace(/\.$/, '');
  if (set.has(clean)) return true;
  const parts = clean.split('.');
  for (let i = 1; i < parts.length - 1; i += 1) {
    if (set.has(parts.slice(i).join('.'))) return true;
  }
  return false;
}
