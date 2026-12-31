/**
 * Official MystenLabs `wallet_blocklist` 4-List Synchronizer (`blocklistSync.ts`).
 *
 * Server-only (inside `@lofi-citadel/edge-intel`).
 * Pulls ALL 4 official Mysten Labs blocklists + domain allowlist with bounded timeout,
 * `5 MB` validated payload guard (fixing the previous `512 KB` silent truncation that
 * dropped `1.34 MB` `domain-list.json`!), and `15-minute` isolate cache.
 * Never follows untrusted redirects (`redirect: 'manual'` + explicit `3xx` rejection).
 */

export interface MystenDomainLists {
  readonly fetchedAtMs: number;
  readonly allowlist: Set<string>;
  readonly blocklist: Set<string>;
  readonly live: boolean;
}

export interface MystenAllBlocklists extends MystenDomainLists {
  readonly objects: Set<string>;
  readonly packages: Set<string>;
  readonly coins: Set<string>;
}

export interface MystenBlocklistCheckInput {
  readonly domains?: readonly string[];
  readonly objects?: readonly string[];
  readonly packages?: readonly string[];
  readonly coins?: readonly string[];
}

export interface MystenBlocklistCheckResult {
  readonly live: boolean;
  readonly fetchedAtMs: number;
  readonly counts: {
    readonly domains: number;
    readonly allowlist: number;
    readonly objects: number;
    readonly packages: number;
    readonly coins: number;
  };
  readonly matched: {
    readonly domains: string[];
    readonly objects: string[];
    readonly packages: string[];
    readonly coins: string[];
  };
  readonly anyBlocked: boolean;
}

const BASE = 'https://raw.githubusercontent.com/MystenLabs/wallet_blocklist/main';
const ALLOWLIST_URL = `${BASE}/allowlists/domain-list.json`;
const DOMAIN_BLOCKLIST_URL = `${BASE}/blocklists/domain-list.json`;
const OBJECT_BLOCKLIST_URL = `${BASE}/blocklists/object-list.json`;
const PACKAGE_BLOCKLIST_URL = `${BASE}/blocklists/package-list.json`;
const COIN_BLOCKLIST_URL = `${BASE}/blocklists/coin-list.json`;

const CACHE_TTL_MS = 900_000; // 15 minutes
const FETCH_TIMEOUT_MS = 10_000;
const MAX_LIST_BYTES = 10 * 1024 * 1024; // 10 MB (handles 6.94 MB object-list.json + 1.34 MB domain-list.json)

let cachedAll: MystenAllBlocklists | null = null;
let inflightAll: Promise<MystenAllBlocklists> | null = null;

function extractListArray(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === 'object') {
    const rec = raw as {
      blocklist?: unknown[];
      allowlist?: unknown[];
      domains?: unknown[];
      objects?: unknown[];
      packages?: unknown[];
      coins?: unknown[];
    };
    return (
      rec.blocklist ??
      rec.allowlist ??
      rec.domains ??
      rec.objects ??
      rec.packages ??
      rec.coins ??
      []
    );
  }
  return [];
}

export function parseDomainArray(raw: unknown): Set<string> {
  const out = new Set<string>();
  for (const item of extractListArray(raw)) {
    if (typeof item !== 'string') continue;
    const cleaned = item.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0] ?? '';
    if (cleaned && /^[a-z0-9.-]+$/.test(cleaned)) {
      out.add(cleaned);
    }
  }
  return out;
}

export function normalizeHexKey(raw: string): string {
  const m = /^0x([0-9a-fA-F]{1,64})$/.exec(raw.trim());
  if (!m) return raw.trim().toLowerCase();
  return `0x${m[1]!.toLowerCase().padStart(64, '0')}`;
}

export function normalizeCoinTypeKey(raw: string): string {
  const parts = raw.trim().split('::');
  if (parts.length !== 3) return raw.trim().toLowerCase();
  return `${normalizeHexKey(parts[0]!)}::${parts[1]!.toLowerCase()}::${parts[2]!.toLowerCase()}`;
}

export function parseHexSet(raw: unknown): Set<string> {
  const out = new Set<string>();
  for (const item of extractListArray(raw)) {
    if (typeof item !== 'string') continue;
    const clean = item.trim();
    if (/^0x[0-9a-fA-F]{1,64}$/.test(clean)) {
      out.add(normalizeHexKey(clean));
    } else if (clean.includes('::')) {
      // Mysten's object-list.json stores `0x<pkg>::<mod>::<Struct>` type strings!
      out.add(normalizeCoinTypeKey(clean));
    }
  }
  return out;
}

export function parseCoinTypeSet(raw: unknown): Set<string> {
  const out = new Set<string>();
  for (const item of extractListArray(raw)) {
    if (typeof item !== 'string') continue;
    const clean = item.trim();
    if (clean.includes('::')) {
      out.add(normalizeCoinTypeKey(clean));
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
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    if (!res.ok) return null;
    const declaredLen = Number(res.headers.get('content-length') ?? '0');
    if (Number.isFinite(declaredLen) && declaredLen > MAX_LIST_BYTES) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    if (!res.body) {
      const text = await res.text();
      if (new TextEncoder().encode(text).byteLength > MAX_LIST_BYTES) return null;
      return JSON.parse(text) as unknown;
    }
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_LIST_BYTES) {
          await reader.cancel().catch(() => {});
          return null;
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const merged = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) {
      merged.set(c, off);
      off += c.byteLength;
    }
    return JSON.parse(new TextDecoder().decode(merged)) as unknown;
  } catch {
    return null;
  }
}

export async function getMystenAllBlocklists(
  forceRefresh = false,
  opts?: { includeObjects?: boolean },
): Promise<MystenAllBlocklists> {
  const wantObjects = opts?.includeObjects !== false;
  if (
    !forceRefresh &&
    cachedAll &&
    Date.now() - cachedAll.fetchedAtMs < CACHE_TTL_MS &&
    (!wantObjects || cachedAll.objects.size > 0)
  ) {
    return cachedAll;
  }
  if (inflightAll && wantObjects) return inflightAll;

  // Incremental optimization: if domain/pkg/coin lists are already fresh and ONLY objects are missing, fetch objects alone.
  const onlyMissingObjects =
    !forceRefresh &&
    wantObjects &&
    cachedAll !== null &&
    Date.now() - cachedAll.fetchedAtMs < CACHE_TTL_MS &&
    cachedAll.objects.size === 0;

  const runner = (async () => {
    const [allowRaw, domainRaw, objRaw, pkgRaw, coinRaw] = onlyMissingObjects
      ? [null, null, await fetchJsonBounded(OBJECT_BLOCKLIST_URL), null, null]
      : await Promise.all([
          fetchJsonBounded(ALLOWLIST_URL),
          fetchJsonBounded(DOMAIN_BLOCKLIST_URL),
          wantObjects ? fetchJsonBounded(OBJECT_BLOCKLIST_URL) : Promise.resolve(null),
          fetchJsonBounded(PACKAGE_BLOCKLIST_URL),
          fetchJsonBounded(COIN_BLOCKLIST_URL),
        ]);

    const allowlist = allowRaw ? parseDomainArray(allowRaw) : (cachedAll?.allowlist ?? new Set<string>());
    const blocklist = domainRaw ? parseDomainArray(domainRaw) : (cachedAll?.blocklist ?? new Set<string>());
    const objects = objRaw ? parseHexSet(objRaw) : (cachedAll?.objects ?? new Set<string>());
    const packages = pkgRaw ? parseHexSet(pkgRaw) : (cachedAll?.packages ?? new Set<string>());
    const coins = coinRaw ? parseCoinTypeSet(coinRaw) : (cachedAll?.coins ?? new Set<string>());
    const live = Boolean(allowRaw || domainRaw || objRaw || pkgRaw || coinRaw);

    const result: MystenAllBlocklists = {
      fetchedAtMs: Date.now(),
      allowlist,
      blocklist,
      objects,
      packages,
      coins,
      live,
    };
    cachedAll = result;
    return result;
  })();

  if (wantObjects) {
    inflightAll = runner.finally(() => {
      inflightAll = null;
    });
    return inflightAll;
  }
  return runner;
}

export async function getMystenDomainLists(forceRefresh = false): Promise<MystenDomainLists> {
  const all = await getMystenAllBlocklists(forceRefresh, { includeObjects: false });
  return {
    fetchedAtMs: all.fetchedAtMs,
    allowlist: all.allowlist,
    blocklist: all.blocklist,
    live: all.live,
  };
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

export function evaluateMystenBlocklistsSync(
  lists: MystenAllBlocklists,
  input: MystenBlocklistCheckInput,
): MystenBlocklistCheckResult {
  const matchedDomains: string[] = [];
  for (const d of (input.domains ?? []).slice(0, 100)) {
    const clean = String(d ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0] ?? '';
    if (clean && matchesDomainSet(clean, lists.blocklist)) matchedDomains.push(clean);
  }
  const matchedObjects: string[] = [];
  for (const o of (input.objects ?? []).slice(0, 500)) {
    const rawStr = String(o ?? '').trim();
    if (!rawStr) continue;
    const clean = rawStr.includes('::') ? normalizeCoinTypeKey(rawStr) : normalizeHexKey(rawStr);
    if (clean && lists.objects.has(clean)) matchedObjects.push(rawStr);
  }
  const matchedPackages: string[] = [];
  for (const p of (input.packages ?? []).slice(0, 200)) {
    const clean = normalizeHexKey(String(p ?? ''));
    if (clean && lists.packages.has(clean)) matchedPackages.push(clean);
  }
  const matchedCoins: string[] = [];
  for (const c of (input.coins ?? []).slice(0, 200)) {
    const clean = normalizeCoinTypeKey(String(c ?? ''));
    if (clean && lists.coins.has(clean)) matchedCoins.push(clean);
  }

  return {
    live: lists.live,
    fetchedAtMs: lists.fetchedAtMs,
    counts: {
      domains: lists.blocklist.size,
      allowlist: lists.allowlist.size,
      objects: lists.objects.size,
      packages: lists.packages.size,
      coins: lists.coins.size,
    },
    matched: {
      domains: matchedDomains,
      objects: matchedObjects,
      packages: matchedPackages,
      coins: matchedCoins,
    },
    anyBlocked:
      matchedDomains.length > 0 ||
      matchedObjects.length > 0 ||
      matchedPackages.length > 0 ||
      matchedCoins.length > 0,
  };
}

export async function checkMystenBlocklists(
  input: MystenBlocklistCheckInput,
): Promise<MystenBlocklistCheckResult> {
  const includeObjects = Array.isArray(input.objects) && input.objects.length > 0;
  const lists = await getMystenAllBlocklists(false, { includeObjects });
  return evaluateMystenBlocklistsSync(lists, input);
}
