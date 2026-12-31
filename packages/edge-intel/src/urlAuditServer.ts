/**
 * Server-Only Zero-Trust URL Phishing, RDAP, CT & Blocklist Engine (`urlAuditServer.ts`).
 *
 * Lives strictly inside `@lofi-citadel/edge-intel` so scammers inspecting browser
 * DevTools (`apps/web/dist/`) can NEVER read domain-lure regexes, TLD lists,
 * typosquat thresholds, or internal scoring deltas to evade detection!
 *
 * Returns **categorical verdicts + verifiable public proof links** — never raw
 * `scoreDelta` weights or legacy `A+/F` grades.
 */
import { getMystenDomainLists, matchesDomainSet } from './blocklistSync.js';

interface TrustedDomainSpec {
  readonly domain: string;
  readonly label: string;
  readonly category: 'sui' | 'lofi' | 'dex' | 'wallet' | 'storage' | 'lending' | 'nft';
}

const TRUSTED_SUI_DOMAINS: readonly TrustedDomainSpec[] = [
  { domain: 'sui.io', label: 'Sui Official', category: 'sui' },
  { domain: 'docs.sui.io', label: 'Sui Docs', category: 'sui' },
  { domain: 'suiscan.xyz', label: 'SuiScan Explorer', category: 'sui' },
  { domain: 'suivision.xyz', label: 'SuiVision Explorer', category: 'sui' },
  { domain: 'suins.io', label: 'SuiNS', category: 'sui' },
  { domain: 'lofitheyeti.com', label: 'Lofi The Yeti', category: 'lofi' },
  { domain: 'lofifoundation.com', label: 'Lofi Foundation', category: 'lofi' },
  { domain: 'donate.lofifoundation.com', label: 'Lofi Foundation Donations', category: 'lofi' },
  { domain: 'hackathon.lofitheyeti.com', label: 'CLAY Hackathon', category: 'lofi' },
  { domain: 'loficitadel.tgbakash64.workers.dev', label: 'GLACIER', category: 'lofi' },
  { domain: 'walrus.space', label: 'Walrus Protocol', category: 'storage' },
  { domain: 'walrus.xyz', label: 'Walrus Protocol', category: 'storage' },
  { domain: 'cetus.zone', label: 'Cetus DEX', category: 'dex' },
  { domain: 'aftermath.finance', label: 'Aftermath Finance', category: 'dex' },
  { domain: 'deepbook.tech', label: 'DeepBook v3', category: 'dex' },
  { domain: 'turbos.finance', label: 'Turbos Finance', category: 'dex' },
  { domain: 'bluefin.io', label: 'Bluefin', category: 'dex' },
  { domain: 'flowx.finance', label: 'FlowX Finance', category: 'dex' },
  { domain: 'mmt.finance', label: 'Momentum Finance', category: 'dex' },
  { domain: 'slush.app', label: 'Slush Wallet', category: 'wallet' },
  { domain: 'phantom.app', label: 'Phantom Wallet', category: 'wallet' },
  { domain: 'nightly.app', label: 'Nightly Wallet', category: 'wallet' },
  { domain: 'tradeport.xyz', label: 'TradePort NFT', category: 'nft' },
  { domain: 'suilend.fi', label: 'Suilend', category: 'lending' },
  { domain: 'navi.ag', label: 'NAVI Protocol', category: 'lending' },
  { domain: 'scallop.io', label: 'Scallop', category: 'lending' },
  { domain: 'haedal.xyz', label: 'Haedal', category: 'lending' },
] as const;

const RISKY_TLDS = new Set([
  'zip', 'mov', 'top', 'click', 'vip', 'tk', 'ml', 'ga', 'cf', 'gq',
  'cfd', 'sbs', 'icu', 'shop', 'buzz', 'rest', 'cam', 'monster', 'loan', 'work',
]);

const SHORTENERS = new Set([
  'bit.ly', 'tinyurl.com', 't.co', 'cutt.ly', 'rb.gy', 'is.gd', 'shorturl.at', 'goo.su',
]);

const BRAND_ALIASES = [
  'sui', 'lofi', 'cetus', 'walrus', 'deepbook', 'turbos', 'bluefin', 'flowx',
  'aftermath', 'scallop', 'suilend', 'navi', 'haedal', 'suins', 'slush',
] as const;

const PHISH_PATH_RE =
  /(claim|airdrop|seed|mnemonic|recovery|drainer|connect-?wallet|verify-?wallet|reward|bonus|free-?sui|urgent|support-?ticket|unlock-?account)/i;
const SPOOF_WORD_RE =
  /(claim|airdrop|bonus|wallet|free|zone|finance|swap|dex|reward|verify|bridge|portal|vault|official|mint|stake|support|sync|connect|refund|drop|gift|app)/;
const NON_ASCII_RE = /[^\u0020-\u007E]/;

export interface ServerUrlFinding {
  readonly id: string;
  readonly severity: 'pass' | 'warn' | 'fail';
  readonly title: string;
  readonly detail: string;
  readonly proofUrl?: string;
}

export interface ServerUrlAuditResult {
  readonly rawInput: string;
  readonly normalizedUrl: string;
  readonly hostname: string;
  readonly registeredDomain: string;
  readonly isOfficialTrusted: boolean;
  readonly matchedOfficialLabel?: string;
  readonly verdict: 'OFFICIAL' | 'LOOKS_CLEAN' | 'CAUTION' | 'PHISHING_RISK';
  readonly recommendation: string;
  readonly compromisedFrontendGuard: string;
  readonly intelSources: {
    readonly ruleEngine: 'EDGE_SERVER_V2';
    readonly mystenBlocklist: 'LIVE_HIT' | 'LIVE_CLEAR' | 'UNAVAILABLE';
    readonly rdapDomainAgeDays: number | null;
    readonly rdapRegisteredIso: string | null;
    readonly ctCertAgeDays: number | null;
    readonly ctProofUrl: string | null;
  };
  readonly findings: ServerUrlFinding[];
}

function getRegisteredDomain(hostname: string): string {
  const clean = hostname.toLowerCase().replace(/\.$/, '');
  const parts = clean.split('.');
  if (parts.length <= 2) return clean;
  const last2 = parts.slice(-2).join('.');
  if (
    last2 === 'workers.dev' ||
    last2 === 'pages.dev' ||
    last2 === 'github.io' ||
    last2 === 'vercel.app' ||
    last2 === 'netlify.app' ||
    last2 === 'walrus.site'
  ) {
    return parts.slice(-3).join('.');
  }
  return last2;
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i]![0] = i;
  for (let j = 0; j <= n; j += 1) dp[0]![j] = j;
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i]![j] = Math.min(dp[i - 1]![j]! + 1, dp[i]![j - 1]! + 1, dp[i - 1]![j - 1]! + cost);
    }
  }
  return dp[m]![n]!;
}

const GUARD_MESSAGE =
  'Even on official domains, DNS/CDN hijacks can serve tampered scripts — always verify high-value unsigned transactions inside GLACIER Pre-Sign Firewall before signing.';

function isBlockedOrRebindingHost(rawHostname: string): boolean {
  const h = rawHostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  return (
    !h ||
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h.endsWith('.localtest.me') ||
    h.endsWith('.nip.io') ||
    h.endsWith('.sslip.io') ||
    h.endsWith('.xip.io') ||
    h === 'metadata.google.internal' ||
    /^169\.254\./.test(h) ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(h) ||
    h.includes(':')
  );
}

function isSafePublicHttpsUrl(raw: string): URL | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:') return null;
    if (isBlockedOrRebindingHost(u.hostname)) {
      return null;
    }
    return u;
  } catch {
    return null;
  }
}

async function readBoundedText(res: Response, maxBytes: number): Promise<string | null> {
  const declaredLen = Number(res.headers.get('content-length') ?? '0');
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    await res.body?.cancel().catch(() => {});
    return null;
  }
  if (!res.body) {
    const text = await res.text();
    return text.length > maxBytes ? null : text;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(merged);
}

async function fetchRdapSafely(startUrl: string): Promise<Response | null> {
  let currentUrl: string | null = startUrl;
  for (let hop = 0; hop < 3 && currentUrl; hop += 1) {
    const validated = isSafePublicHttpsUrl(currentUrl);
    if (!validated) return null;
    const res = await fetch(validated.href, {
      headers: { Accept: 'application/rdap+json, application/json' },
      signal: AbortSignal.timeout(4_000),
      redirect: 'manual',
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      await res.body?.cancel().catch(() => {});
      if (!loc) return null;
      currentUrl = new URL(loc, validated.href).href;
      continue;
    }
    return res;
  }
  return null;
}

async function lookupRdapDomainAge(regDomain: string): Promise<{ ageDays: number | null; registeredIso: string | null }> {
  if (!/^[a-z0-9-]+\.[a-z]{2,}$/i.test(regDomain)) {
    return { ageDays: null, registeredIso: null };
  }
  try {
    // Queries authoritative IANA RDAP ONLY with validated HTTPS hops — never touches untrusted target host!
    const res = await fetchRdapSafely(`https://rdap.org/domain/${encodeURIComponent(regDomain)}`);
    if (!res || !res.ok) return { ageDays: null, registeredIso: null };
    const text = await readBoundedText(res, 256 * 1024);
    if (!text) return { ageDays: null, registeredIso: null };
    const json = JSON.parse(text) as { events?: Array<{ eventAction?: string; eventDate?: string }> };
    const regEvent = (json.events ?? []).find(
      (ev) => typeof ev.eventAction === 'string' && ev.eventAction.toLowerCase() === 'registration',
    );
    if (!regEvent?.eventDate) return { ageDays: null, registeredIso: null };
    const ms = Date.parse(regEvent.eventDate);
    if (!Number.isFinite(ms)) return { ageDays: null, registeredIso: null };
    const ageDays = Math.max(0, Math.floor((Date.now() - ms) / 86_400_000));
    return { ageDays, registeredIso: new Date(ms).toISOString() };
  } catch {
    return { ageDays: null, registeredIso: null };
  }
}

async function lookupCtCertRecency(regDomain: string): Promise<{ ageDays: number | null; proofUrl: string | null }> {
  if (!/^[a-z0-9-]+\.[a-z]{2,}$/i.test(regDomain)) {
    return { ageDays: null, proofUrl: null };
  }
  const proofUrl = `https://crt.sh/?q=${encodeURIComponent(regDomain)}`;
  try {
    const res = await fetch(`https://crt.sh/?q=${encodeURIComponent(regDomain)}&output=json`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(3_500),
      redirect: 'manual',
    });
    if (!res.ok) return { ageDays: null, proofUrl };
    const text = await readBoundedText(res, 512 * 1024);
    if (!text) return { ageDays: null, proofUrl };
    const rows = JSON.parse(text) as Array<{ not_before?: string }>;
    if (!Array.isArray(rows) || rows.length === 0) return { ageDays: null, proofUrl };
    let earliest = Infinity;
    for (const r of rows.slice(0, 80)) {
      if (!r?.not_before) continue;
      const ms = Date.parse(r.not_before);
      if (Number.isFinite(ms) && ms < earliest) earliest = ms;
    }
    if (!Number.isFinite(earliest)) return { ageDays: null, proofUrl };
    const ageDays = Math.max(0, Math.floor((Date.now() - earliest) / 86_400_000));
    return { ageDays, proofUrl };
  } catch {
    return { ageDays: null, proofUrl };
  }
}

/**
 * Deterministic rule evaluation (sync, zero network calls — used by unit tests and
 * merged with live RDAP / CT / Mysten blocklist lookups in `auditWebsiteUrlServer`).
 */
export function evaluateUrlRulesServer(rawInput: string): {
  internalRiskScore: number;
  impersonatedLabel: string | null;
  result: Omit<ServerUrlAuditResult, 'intelSources'>;
} {
  const trimmed = rawInput.trim();
  const findings: ServerUrlFinding[] = [];
  let internalScore = 100;

  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(trimmed);
  if (schemeMatch) {
    const scheme = schemeMatch[1]!.toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') {
      return {
        internalRiskScore: 0,
        impersonatedLabel: null,
        result: {
          rawInput: trimmed,
          normalizedUrl: trimmed,
          hostname: '(unsafe scheme)',
          registeredDomain: '',
          isOfficialTrusted: false,
          verdict: 'PHISHING_RISK',
          recommendation: 'STOP — Never open javascript:, data:, file:, or blob: links from strangers.',
          compromisedFrontendGuard: GUARD_MESSAGE,
          findings: [
            {
              id: 'unsafe-scheme',
              severity: 'fail',
              title: `Blocked Dangerous Scheme (${scheme}:)`,
              detail: 'Only https:// websites should ever connect to a crypto wallet.',
            },
          ],
        },
      };
    }
  }

  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      internalRiskScore: 10,
      impersonatedLabel: null,
      result: {
        rawInput: trimmed,
        normalizedUrl: trimmed,
        hostname: '(invalid)',
        registeredDomain: '',
        isOfficialTrusted: false,
        verdict: 'PHISHING_RISK',
        recommendation: 'Invalid URL syntax — double check before clicking.',
        compromisedFrontendGuard: GUARD_MESSAGE,
        findings: [
          {
            id: 'invalid-url',
            severity: 'fail',
            title: 'Malformed URL',
            detail: 'Could not parse hostname safely.',
          },
        ],
      },
    };
  }

  const hostname = parsed.hostname.toLowerCase();
  const regDomain = getRegisteredDomain(hostname);
  const tld = hostname.split('.').pop() ?? '';

  if (parsed.username || parsed.password || trimmed.includes('@')) {
    internalScore -= 65;
    findings.push({
      id: 'authority-spoof',
      severity: 'fail',
      title: 'Credential / `@` Authority Spoofing',
      detail: `URL contains "@" — browsers actually connect to "${hostname}", ignoring text before "@".`,
    });
  }

  if (parsed.protocol === 'http:') {
    internalScore -= 22;
    findings.push({
      id: 'insecure-transport',
      severity: 'warn',
      title: 'Unencrypted HTTP Connection',
      detail: 'Traffic is not TLS-encrypted — vulnerable to tampering or spoofed scripts.',
    });
  } else {
    findings.push({
      id: 'tls-present',
      severity: 'pass',
      title: 'HTTPS Scheme Present',
      detail: 'Uses encrypted TLS transport (still verify the exact domain below).',
    });
  }

  const officialHit = TRUSTED_SUI_DOMAINS.find(
    (t) => hostname === t.domain || hostname.endsWith(`.${t.domain}`),
  );
  if (officialHit && !parsed.username && !trimmed.includes('@') && !NON_ASCII_RE.test(trimmed)) {
    const pathCheck = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    if (PHISH_PATH_RE.test(pathCheck)) {
      internalScore -= 22;
      findings.push({
        id: 'route-lure',
        severity: 'warn',
        title: 'Suspicious Path / Query Keywords',
        detail: `Contains phishing-prone terms inside "${pathCheck.slice(0, 60)}" — verify exact route before connecting.`,
      });
    }
    findings.push({
      id: 'allowlist-match',
      severity: 'pass',
      title: `Verified Ecosystem Domain (${officialHit.label})`,
      detail: `"${hostname}" matches known official domain "${officialHit.domain}".`,
    });
    const verdict: ServerUrlAuditResult['verdict'] = internalScore >= 85 ? 'OFFICIAL' : 'CAUTION';
    return {
      internalRiskScore: Math.max(0, Math.min(100, internalScore)),
      impersonatedLabel: null,
      result: {
        rawInput: trimmed,
        normalizedUrl: parsed.href,
        hostname,
        registeredDomain: regDomain,
        isOfficialTrusted: true,
        matchedOfficialLabel: officialHit.label,
        verdict,
        recommendation:
          verdict === 'OFFICIAL'
            ? `Matches official ${officialHit.label} domain — still inspect every wallet popup before signing.`
            : 'Matches official domain name, but review the flagged path/protocol warning above.',
        compromisedFrontendGuard: GUARD_MESSAGE,
        findings,
      },
    };
  }

  if (hostname.includes('xn--') || NON_ASCII_RE.test(trimmed)) {
    internalScore -= 55;
    findings.push({
      id: 'unicode-spoof',
      severity: 'fail',
      title: 'Punycode / Look-Alike Unicode Domain',
      detail: `Detected non-ASCII or punycode encoding in "${hostname}" — classic brand-spoofing phish.`,
    });
  }

  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.startsWith('[')) {
    internalScore -= 45;
    findings.push({
      id: 'bare-ip',
      severity: 'fail',
      title: 'Raw IP Address Host',
      detail: 'Legitimate Sui dApps do not ask users to connect wallets to bare IP addresses.',
    });
  }

  if (SHORTENERS.has(hostname) || SHORTENERS.has(regDomain)) {
    internalScore -= 28;
    findings.push({
      id: 'url-shortener',
      severity: 'warn',
      title: 'Hidden Destination (URL Shortener)',
      detail: `"${hostname}" hides the true landing domain. Never connect a wallet from a shortened link.`,
    });
  }

  let impersonatedLabel: string | null = null;
  for (const trusted of TRUSTED_SUI_DOMAINS) {
    const trustedBase = trusted.domain.split('.')[0]!;
    const regBase = regDomain.split('.')[0]!;
    if (hostname !== trusted.domain && !hostname.endsWith(`.${trusted.domain}`)) {
      if (hostname.includes(trusted.domain)) {
        internalScore -= 50;
        impersonatedLabel = trusted.label;
        findings.push({
          id: 'subdomain-spoof',
          severity: 'fail',
          title: `Fake Subdomain Spoofing ${trusted.label}`,
          detail: `"${trusted.domain}" appears inside attacker-controlled domain "${regDomain}".`,
        });
        break;
      }
      if (trustedBase.length >= 4 && regBase.length >= 4) {
        const dist = levenshtein(regBase, trustedBase);
        if (dist > 0 && dist <= 2) {
          internalScore -= 45;
          impersonatedLabel = trusted.label;
          findings.push({
            id: 'typosquat-alert',
            severity: 'fail',
            title: `Typosquat Alert: Mimics ${trusted.label}`,
            detail: `"${regDomain}" is only ${dist} edit(s) away from official "${trusted.domain}".`,
          });
          break;
        }
        const hasBrandToken =
          regBase.includes(trustedBase) || regBase.split('-').some((seg) => seg === trustedBase);
        const isHyphenatedBrandClone = regBase.includes('-') && hasBrandToken;
        if (hasBrandToken && (SPOOF_WORD_RE.test(regBase) || isHyphenatedBrandClone || RISKY_TLDS.has(tld))) {
          internalScore -= 48;
          impersonatedLabel = trusted.label;
          findings.push({
            id: 'brand-clone',
            severity: 'fail',
            title: `Brand Lure Domain (${trusted.label})`,
            detail: `"${regDomain}" mimics "${trusted.domain}" using an unofficial root domain.`,
          });
          break;
        }
      }
    }
  }

  if (!impersonatedLabel) {
    const regBase = regDomain.split('.')[0] ?? '';
    const segments = regBase.split('-');
    const matchedAlias = BRAND_ALIASES.find(
      (alias) =>
        (segments.includes(alias) && (segments.length >= 2 || SPOOF_WORD_RE.test(regBase) || RISKY_TLDS.has(tld))) ||
        (alias.length >= 4 && regBase.includes(alias) && SPOOF_WORD_RE.test(regBase)),
    );
    if (matchedAlias) {
      internalScore -= 52;
      impersonatedLabel = matchedAlias.toUpperCase();
      findings.push({
        id: 'alias-lure',
        severity: 'fail',
        title: `Brand Lure Domain (${impersonatedLabel})`,
        detail: `"${regDomain}" uses "${matchedAlias}" on an unofficial domain with phishing-style naming.`,
      });
    }
  }

  if (RISKY_TLDS.has(tld)) {
    internalScore -= 18;
    findings.push({
      id: 'tld-risk',
      severity: 'warn',
      title: `High-Abuse TLD (.${tld})`,
      detail: `Unverified .${tld} domains are heavily used for temporary crypto drainers.`,
    });
  }

  const pathAndQuery = `${parsed.pathname}${parsed.search}${parsed.hash}`;
  if (PHISH_PATH_RE.test(pathAndQuery)) {
    internalScore -= 22;
    findings.push({
      id: 'path-risk',
      severity: 'warn',
      title: 'Suspicious Path / Query Keywords',
      detail: `Contains phishing-prone terms inside "${pathAndQuery.slice(0, 60)}".`,
    });
  }

  if (isBlockedOrRebindingHost(hostname)) {
    internalScore -= 35;
    findings.push({
      id: 'local-or-rebinding-host',
      severity: 'warn',
      title: 'Local, IP, or DNS-Rebinding Host',
      detail: `"${hostname}" is a literal IP, local/internal host, or DNS-rebinding alias — verify legitimacy before connecting a wallet.`,
    });
  }

  if (hostname.split('.').length >= 5) {
    internalScore -= 15;
    findings.push({
      id: 'deep-labels',
      severity: 'warn',
      title: 'Deep Subdomain Nesting',
      detail: `${hostname.split('.').length} hostname labels can hide the true root domain on mobile.`,
    });
  }

  if (findings.every((f) => f.severity === 'pass')) {
    internalScore -= 12;
    findings.push({
      id: 'unlisted-domain',
      severity: 'warn',
      title: 'Unlisted Third-Party Domain',
      detail: `"${regDomain}" is not on the curated official Sui allowlist — confirm via official channels before signing.`,
    });
  }

  const finalScore = Math.max(0, Math.min(100, internalScore));
  const verdict: ServerUrlAuditResult['verdict'] =
    finalScore < 50 || impersonatedLabel
      ? 'PHISHING_RISK'
      : finalScore < 80
        ? 'CAUTION'
        : 'LOOKS_CLEAN';

  return {
    internalRiskScore: finalScore,
    impersonatedLabel,
    result: {
      rawInput: trimmed,
      normalizedUrl: parsed.href,
      hostname,
      registeredDomain: regDomain,
      isOfficialTrusted: false,
      verdict,
      recommendation:
        verdict === 'PHISHING_RISK'
          ? 'DO NOT CONNECT YOUR WALLET — high probability phishing or impersonation site.'
          : verdict === 'CAUTION'
            ? 'Verify this exact root domain via the project’s official X/Discord before signing anything.'
            : 'No obvious spoofing indicators found — still verify registration age and tx dry-run before signing.',
      compromisedFrontendGuard: GUARD_MESSAGE,
      findings,
    },
  };
}

/**
 * Full server-side URL intelligence audit: deterministic rules + official
 * `MystenLabs/wallet_blocklist` + authoritative IANA RDAP age + CT cert recency.
 * Zero connections ever made to the untrusted target host!
 */
export async function auditWebsiteUrlServer(
  rawInput: string,
  options: { liveIntel?: boolean } = {},
): Promise<ServerUrlAuditResult> {
  const evaluated = evaluateUrlRulesServer(rawInput);
  const { result } = evaluated;
  let internalScore = evaluated.internalRiskScore;
  const findings = [...result.findings];

  if (!options.liveIntel || !result.registeredDomain) {
    return {
      ...result,
      findings,
      intelSources: {
        ruleEngine: 'EDGE_SERVER_V2',
        mystenBlocklist: 'UNAVAILABLE',
        rdapDomainAgeDays: null,
        rdapRegisteredIso: null,
        ctCertAgeDays: null,
        ctProofUrl: null,
      },
    };
  }

  const [lists, rdap, ct] = await Promise.all([
    getMystenDomainLists(),
    result.isOfficialTrusted ? Promise.resolve({ ageDays: null, registeredIso: null }) : lookupRdapDomainAge(result.registeredDomain),
    result.isOfficialTrusted ? Promise.resolve({ ageDays: null, proofUrl: `https://crt.sh/?q=${encodeURIComponent(result.registeredDomain)}` }) : lookupCtCertRecency(result.registeredDomain),
  ]);

  const hasUserInfoOrNonAscii = rawInput.includes('@') || NON_ASCII_RE.test(rawInput);
  let blocklistStatus: ServerUrlAuditResult['intelSources']['mystenBlocklist'] = 'UNAVAILABLE';
  let forcedRisk = false;
  let forcedOfficial = result.isOfficialTrusted && !hasUserInfoOrNonAscii;

  if (lists.live) {
    if (matchesDomainSet(result.hostname, lists.blocklist)) {
      blocklistStatus = 'LIVE_HIT';
      forcedRisk = true;
      forcedOfficial = false;
      internalScore = 0;
      findings.unshift({
        id: 'mysten-blocklist-hit',
        severity: 'fail',
        title: 'Listed on Official MystenLabs Wallet Blocklist',
        detail: `"${result.hostname}" appears directly on MystenLabs/wallet_blocklist.`,
        proofUrl: 'https://github.com/MystenLabs/wallet_blocklist',
      });
    } else if (matchesDomainSet(result.hostname, lists.allowlist) && !hasUserInfoOrNonAscii) {
      blocklistStatus = 'LIVE_CLEAR';
      forcedOfficial = true;
      findings.push({
        id: 'mysten-allowlist-match',
        severity: 'pass',
        title: 'Matched Official MystenLabs Allowlist',
        detail: `"${result.hostname}" is present in MystenLabs/wallet_blocklist allowlist.`,
        proofUrl: 'https://github.com/MystenLabs/wallet_blocklist',
      });
    } else {
      blocklistStatus = 'LIVE_CLEAR';
    }
  }

  if (rdap.ageDays !== null) {
    const rdapProof = `https://rdap.org/domain/${encodeURIComponent(result.registeredDomain)}`;
    if (rdap.ageDays < 7) {
      internalScore -= 45;
      forcedRisk = true;
      findings.push({
        id: 'rdap-ultra-new',
        severity: 'fail',
        title: `Brand-New Domain (${rdap.ageDays} day${rdap.ageDays === 1 ? '' : 's'} old)`,
        detail: `Registered ${rdap.registeredIso?.slice(0, 10) ?? 'recently'} via IANA RDAP — extreme drainer risk.`,
        proofUrl: rdapProof,
      });
    } else if (rdap.ageDays < 30) {
      internalScore -= 25;
      findings.push({
        id: 'rdap-young',
        severity: 'warn',
        title: `Recently Registered Domain (${rdap.ageDays} days old)`,
        detail: `Registered ${rdap.registeredIso?.slice(0, 10) ?? 'recently'} via IANA RDAP — treat with caution.`,
        proofUrl: rdapProof,
      });
    } else {
      findings.push({
        id: 'rdap-aged',
        severity: 'pass',
        title: `Established Domain Age (${rdap.ageDays.toLocaleString()} days)`,
        detail: `Registered ${rdap.registeredIso?.slice(0, 10) ?? ''} per IANA RDAP.`,
        proofUrl: rdapProof,
      });
    }
  }

  if (ct.ageDays !== null && ct.ageDays < 7) {
    internalScore -= 18;
    findings.push({
      id: 'ct-fresh-cert',
      severity: 'warn',
      title: `Fresh TLS Certificate (${ct.ageDays} day${ct.ageDays === 1 ? '' : 's'} old)`,
      detail: 'First Certificate Transparency log entry is less than 7 days old.',
      ...(ct.proofUrl ? { proofUrl: ct.proofUrl } : {}),
    });
  }

  const finalVerdict: ServerUrlAuditResult['verdict'] = forcedRisk
    ? 'PHISHING_RISK'
    : forcedOfficial && internalScore >= 85
      ? 'OFFICIAL'
      : evaluated.impersonatedLabel || internalScore < 50
        ? 'PHISHING_RISK'
        : internalScore < 80
          ? 'CAUTION'
          : 'LOOKS_CLEAN';

  return {
    ...result,
    isOfficialTrusted: forcedOfficial && finalVerdict === 'OFFICIAL',
    verdict: finalVerdict,
    recommendation:
      finalVerdict === 'PHISHING_RISK'
        ? 'DO NOT CONNECT YOUR WALLET — verified blocklist hit, brand impersonation, or newly created drainer pattern.'
        : finalVerdict === 'OFFICIAL'
          ? `Verified official domain${result.matchedOfficialLabel ? ` (${result.matchedOfficialLabel})` : ''} — still verify transaction outflows before signing.`
          : finalVerdict === 'CAUTION'
            ? 'Review the domain-age, certificate, or path warnings above before interacting.'
            : 'No spoofing or blocklist hits found across live feeds — still verify transactions via Pre-Sign Firewall.',
    findings,
    intelSources: {
      ruleEngine: 'EDGE_SERVER_V2',
      mystenBlocklist: blocklistStatus,
      rdapDomainAgeDays: rdap.ageDays,
      rdapRegisteredIso: rdap.registeredIso,
      ctCertAgeDays: ct.ageDays,
      ctProofUrl: ct.proofUrl,
    },
  };
}
