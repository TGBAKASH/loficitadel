/**
 * Thin Public URL Audit Client & Offline Syntax Checker (`urlSafetyScanner.ts`).
 *
 * ANTI-REVERSE-ENGINEERING DESIGN:
 *   All proprietary phishing rule lists (`TRUSTED_SUI_DOMAINS`, `RISKY_TLDS`,
 *   `BRAND_ALIASES`, typosquat/lure regexes, internal weights), live IANA RDAP
 *   domain-age lookups, Certificate Transparency checks, and official
 *   `MystenLabs/wallet_blocklist` syncing live strictly SERVER-SIDE inside
 *   `@lofi-citadel/edge-intel` (Cloudflare Worker `/api/edge/intel/url-audit`).
 *
 *   Browser code only keeps zero-secret structural URI syntax checks labeled
 *   `OFFLINE_SYNTAX_ONLY` for instant pre-flight feedback when no Worker is attached.
 */

export interface UrlCheckFinding {
  readonly id: string;
  readonly severity: 'pass' | 'warn' | 'fail';
  readonly title: string;
  readonly detail: string;
  readonly proofUrl?: string;
}

export interface UrlSafetyReport {
  readonly rawInput: string;
  readonly normalizedUrl: string;
  readonly hostname: string;
  readonly registeredDomain: string;
  readonly isOfficialTrusted: boolean;
  readonly matchedOfficialLabel?: string;
  readonly verdict: 'OFFICIAL' | 'LOOKS_CLEAN' | 'CAUTION' | 'PHISHING_RISK';
  readonly recommendation: string;
  readonly compromisedFrontendGuard?: string;
  readonly intelSources?: {
    readonly ruleEngine: 'EDGE_SERVER_V2' | 'OFFLINE_SYNTAX_ONLY';
    readonly mystenBlocklist: 'LIVE_HIT' | 'LIVE_CLEAR' | 'UNAVAILABLE';
    readonly rdapDomainAgeDays: number | null;
    readonly rdapRegisteredIso: string | null;
    readonly ctCertAgeDays: number | null;
    readonly ctProofUrl: string | null;
  };
  readonly findings: UrlCheckFinding[];
}

const GUARD_NOTICE =
  'Even on official domains, DNS/CDN hijacks can serve tampered scripts — verify high-value unsigned transactions inside Pre-Sign Firewall before signing.';

function extractRootDomainBasic(hostname: string): string {
  const clean = hostname.toLowerCase().replace(/\.$/, '');
  const parts = clean.split('.');
  if (parts.length <= 2) return clean;
  return parts.slice(-2).join('.');
}

/**
 * Minimal offline client-side syntax check ONLY (no brand lists, no TLD lists,
 * no scoring weights). Always prefer `auditWebsiteUrlViaEdge()` in production!
 */
export function scanWebsiteUrlSafety(rawInput: string): UrlSafetyReport {
  const trimmed = rawInput.trim();
  const findings: UrlCheckFinding[] = [];

  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(trimmed);
  if (schemeMatch) {
    const scheme = schemeMatch[1]!.toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') {
      return {
        rawInput: trimmed,
        normalizedUrl: trimmed,
        hostname: '(unsafe scheme)',
        registeredDomain: '',
        isOfficialTrusted: false,
        verdict: 'PHISHING_RISK',
        recommendation: 'STOP — Only https:// websites should ever connect to a crypto wallet.',
        compromisedFrontendGuard: GUARD_NOTICE,
        intelSources: {
          ruleEngine: 'OFFLINE_SYNTAX_ONLY',
          mystenBlocklist: 'UNAVAILABLE',
          rdapDomainAgeDays: null,
          rdapRegisteredIso: null,
          ctCertAgeDays: null,
          ctProofUrl: null,
        },
        findings: [
          {
            id: 'unsafe-scheme',
            severity: 'fail',
            title: `Blocked Dangerous Scheme (${scheme}:)`,
            detail: 'Non-HTTP URI schemes cannot be safely opened for wallet connections.',
          },
        ],
      };
    }
  }

  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      rawInput: trimmed,
      normalizedUrl: trimmed,
      hostname: '(invalid)',
      registeredDomain: '',
      isOfficialTrusted: false,
      verdict: 'PHISHING_RISK',
      recommendation: 'Invalid URL syntax — double check before clicking.',
      compromisedFrontendGuard: GUARD_NOTICE,
      intelSources: {
        ruleEngine: 'OFFLINE_SYNTAX_ONLY',
        mystenBlocklist: 'UNAVAILABLE',
        rdapDomainAgeDays: null,
        rdapRegisteredIso: null,
        ctCertAgeDays: null,
        ctProofUrl: null,
      },
      findings: [
        {
          id: 'invalid-url',
          severity: 'fail',
          title: 'Malformed URL',
          detail: 'Could not parse hostname safely.',
        },
      ],
    };
  }

  const hostname = parsed.hostname.toLowerCase();
  const root = extractRootDomainBasic(hostname);
  let highRisk = false;
  let caution = false;

  if (parsed.username || parsed.password || trimmed.includes('@')) {
    highRisk = true;
    findings.push({
      id: 'authority-at',
      severity: 'fail',
      title: 'Credential / `@` Authority Spoofing',
      detail: `Browsers connect to "${hostname}", ignoring text before "@".`,
    });
  }
  if (hostname.includes('xn--') || /[^\u0020-\u007E]/.test(trimmed)) {
    highRisk = true;
    findings.push({
      id: 'unicode-host',
      severity: 'fail',
      title: 'Punycode / Non-ASCII Hostname',
      detail: 'Non-ASCII characters in URLs are commonly used for look-alike domain spoofing.',
    });
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.startsWith('[')) {
    highRisk = true;
    findings.push({
      id: 'raw-ip',
      severity: 'fail',
      title: 'Raw IP Address Host',
      detail: 'Legitimate Sui dApps use registered HTTPS domains, not bare IP addresses.',
    });
  }
  if (parsed.protocol === 'http:') {
    caution = true;
    findings.push({
      id: 'http-insecure',
      severity: 'warn',
      title: 'Unencrypted HTTP Connection',
      detail: 'Traffic lacks TLS encryption.',
    });
  } else {
    findings.push({
      id: 'https-ok',
      severity: 'pass',
      title: 'HTTPS Scheme Present',
      detail: 'Still verify the domain via the live edge audit endpoint before connecting.',
    });
  }

  if (!highRisk && !caution) {
    caution = true;
    findings.push({
      id: 'offline-syntax-only',
      severity: 'warn',
      title: 'Offline Syntax Check Only',
      detail: 'Full brand-impersonation, RDAP age, CT certificate, and MystenLabs blocklist checks run on the GLACIER edge server.',
    });
  }

  const verdict: UrlSafetyReport['verdict'] = highRisk ? 'PHISHING_RISK' : 'CAUTION';
  return {
    rawInput: trimmed,
    normalizedUrl: parsed.href,
    hostname,
    registeredDomain: root,
    isOfficialTrusted: false,
    verdict,
    recommendation: highRisk
      ? 'DO NOT CONNECT YOUR WALLET — severe structural spoofing indicator detected.'
      : 'Connect to the live GLACIER edge audit before trusting this domain.',
    compromisedFrontendGuard: GUARD_NOTICE,
    intelSources: {
      ruleEngine: 'OFFLINE_SYNTAX_ONLY',
      mystenBlocklist: 'UNAVAILABLE',
      rdapDomainAgeDays: null,
      rdapRegisteredIso: null,
      ctCertAgeDays: null,
      ctProofUrl: null,
    },
    findings,
  };
}

/**
 * Calls server-side `@lofi-citadel/edge-intel` via `/api/edge/intel/url-audit`.
 * Falls back cleanly to `OFFLINE_SYNTAX_ONLY` when running without the Edge Worker.
 */
export async function auditWebsiteUrlViaEdge(
  rawUrl: string,
  options: { endpointBase?: string; signal?: AbortSignal } = {},
): Promise<UrlSafetyReport> {
  const base = options.endpointBase ?? '';
  try {
    const res = await fetch(`${base}/api/edge/intel/url-audit?url=${encodeURIComponent(rawUrl.trim())}`, {
      headers: { Accept: 'application/json' },
      signal: options.signal ?? AbortSignal.timeout(7_000),
    });
    if (res.ok) {
      return (await res.json()) as UrlSafetyReport;
    }
  } catch {
    // Graceful fallback in local Vite-only dev without wrangler worker attached
  }
  return scanWebsiteUrlSafety(rawUrl);
}
