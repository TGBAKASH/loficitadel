/**
 * Zero-Trust Website URL Phishing, Punycode & Look-Alike Scanner (`urlSafetyScanner.ts`).
 *
 * 100% client-side, SSRF-free! NEVER fetches attacker URLs — inspects structure,
 * Unicode/punycode homoglyphs, Levenshtein typosquats against verified Sui ecosystem
 * domains, fake subdomain lures, credential-masking `@`, raw IPv4/IPv6 hosts,
 * dangerous schemes (`javascript:`, `data:`), shorteners, risky TLDs, and phishing paths.
 */

export interface TrustedDomainSpec {
  readonly domain: string;
  readonly label: string;
  readonly category: 'sui' | 'lofi' | 'dex' | 'wallet' | 'storage' | 'lending' | 'nft';
}

export const TRUSTED_SUI_DOMAINS: readonly TrustedDomainSpec[] = [
  { domain: 'sui.io', label: 'Sui Official', category: 'sui' },
  { domain: 'docs.sui.io', label: 'Sui Docs', category: 'sui' },
  { domain: 'suiscan.xyz', label: 'SuiScan Explorer', category: 'sui' },
  { domain: 'suivision.xyz', label: 'SuiVision Explorer', category: 'sui' },
  { domain: 'suins.io', label: 'SuiNS', category: 'sui' },
  { domain: 'lofitheyeti.com', label: 'Lofi The Yeti', category: 'lofi' },
  { domain: 'lofifoundation.com', label: 'Lofi Foundation', category: 'lofi' },
  { domain: 'donate.lofifoundation.com', label: 'Lofi Foundation Donations', category: 'lofi' },
  { domain: 'hackathon.lofitheyeti.com', label: 'CLAY Hackathon', category: 'lofi' },
  { domain: 'loficitadel.tgbakash64.workers.dev', label: 'LOFI CITADEL', category: 'lofi' },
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

const PHISH_PATH_RE =
  /(claim|airdrop|seed|mnemonic|recovery|drainer|connect-?wallet|verify-?wallet|reward|bonus|free-?sui|urgent|support-?ticket|unlock-?account)/i;

const NON_ASCII_RE = /[^\u0020-\u007E]/;

export interface UrlCheckFinding {
  readonly id: string;
  readonly severity: 'pass' | 'warn' | 'fail';
  readonly title: string;
  readonly detail: string;
  readonly scoreDelta: number;
}

export interface UrlSafetyReport {
  readonly rawInput: string;
  readonly normalizedUrl: string;
  readonly hostname: string;
  readonly registeredDomain: string;
  readonly isOfficialTrusted: boolean;
  readonly matchedOfficialLabel?: string;
  readonly score: number;
  readonly grade: 'A+' | 'A' | 'B' | 'C' | 'D' | 'F';
  readonly verdict: 'OFFICIAL' | 'LOOKS_CLEAN' | 'CAUTION' | 'PHISHING_RISK';
  readonly recommendation: string;
  readonly findings: UrlCheckFinding[];
}

function getRegisteredDomain(hostname: string): string {
  const clean = hostname.toLowerCase().replace(/\.$/, '');
  const parts = clean.split('.');
  if (parts.length <= 2) return clean;
  // Handle workers.dev / pages.dev / github.io / walrus.site multi-label public suffixes honestly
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

function gradeFromScore(score: number): UrlSafetyReport['grade'] {
  if (score >= 95) return 'A+';
  if (score >= 85) return 'A';
  if (score >= 70) return 'B';
  if (score >= 55) return 'C';
  if (score >= 40) return 'D';
  return 'F';
}

export function scanWebsiteUrlSafety(rawInput: string): UrlSafetyReport {
  const trimmed = rawInput.trim();
  const findings: UrlCheckFinding[] = [];
  let score = 100;

  // 1. Dangerous non-web schemes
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
        score: 0,
        grade: 'F',
        verdict: 'PHISHING_RISK',
        recommendation: 'STOP — Never open javascript:, data:, file:, or blob: links pasted from strangers.',
        findings: [
          {
            id: 'unsafe-scheme',
            severity: 'fail',
            title: `Blocked Dangerous Scheme (${scheme}:)`,
            detail: 'Only https:// websites should ever connect to a crypto wallet.',
            scoreDelta: -100,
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
      score: 10,
      grade: 'F',
      verdict: 'PHISHING_RISK',
      recommendation: 'Invalid URL syntax — double check before clicking.',
      findings: [
        {
          id: 'invalid-url',
          severity: 'fail',
          title: 'Malformed URL',
          detail: 'Could not parse hostname safely.',
          scoreDelta: -90,
        },
      ],
    };
  }

  const hostname = parsed.hostname.toLowerCase();
  const regDomain = getRegisteredDomain(hostname);
  const tld = hostname.split('.').pop() ?? '';

  // 2. Credential-masking `@` trick (`https://cetus.zone@evil.com`)
  if (parsed.username || parsed.password || trimmed.includes('@')) {
    score -= 65;
    findings.push({
      id: 'at-trick',
      severity: 'fail',
      title: 'Credential / `@` Authority Spoofing',
      detail: `URL contains "@" — browsers actually connect to "${hostname}", ignoring everything before "@".`,
      scoreDelta: -65,
    });
  }

  // 3. HTTP downgrade check
  if (parsed.protocol === 'http:') {
    score -= 22;
    findings.push({
      id: 'insecure-http',
      severity: 'warn',
      title: 'Unencrypted HTTP Connection',
      detail: 'Traffic is not TLS-encrypted — vulnerable to tampering or spoofed scripts.',
      scoreDelta: -22,
    });
  } else {
    findings.push({
      id: 'https-ok',
      severity: 'pass',
      title: 'HTTPS Scheme Present',
      detail: 'Uses encrypted TLS transport (still verify the exact domain below).',
      scoreDelta: 0,
    });
  }

  // 4. Official trusted Sui domain check (exact host OR clean subdomain) — still checks phishing path keywords!
  const officialHit = TRUSTED_SUI_DOMAINS.find(
    (t) => hostname === t.domain || hostname.endsWith(`.${t.domain}`),
  );
  if (officialHit && !parsed.username && !trimmed.includes('@') && !NON_ASCII_RE.test(trimmed)) {
    const pathCheck = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    if (PHISH_PATH_RE.test(pathCheck)) {
      score -= 22;
      findings.push({
        id: 'phish-path',
        severity: 'warn',
        title: 'Suspicious Path / Query Keywords',
        detail: `Contains phishing-prone terms inside "${pathCheck.slice(0, 60)}" — verify exact route before connecting.`,
        scoreDelta: -22,
      });
    }
    findings.push({
      id: 'official-match',
      severity: 'pass',
      title: `Verified Ecosystem Domain (${officialHit.label})`,
      detail: `"${hostname}" matches known official domain "${officialHit.domain}".`,
      scoreDelta: 0,
    });
    return {
      rawInput: trimmed,
      normalizedUrl: parsed.href,
      hostname,
      registeredDomain: regDomain,
      isOfficialTrusted: true,
      matchedOfficialLabel: officialHit.label,
      score: Math.max(0, Math.min(100, score)),
      grade: gradeFromScore(score),
      verdict: score >= 85 ? 'OFFICIAL' : 'CAUTION',
      recommendation:
        score >= 85
          ? `Matches official ${officialHit.label} domain — still inspect every wallet popup before signing.`
          : 'Matches official domain name, but review flagged URL warning above (e.g. HTTP or path parameters).',
      findings,
    };
  }

  // 5. Punycode / IDN homoglyph attack (`xn--...` or Cyrillic/Greek inside raw string)
  if (hostname.includes('xn--') || NON_ASCII_RE.test(trimmed)) {
    score -= 55;
    findings.push({
      id: 'punycode-homoglyph',
      severity: 'fail',
      title: 'Punycode / Look-Alike Unicode Domain',
      detail: `Detected non-ASCII or punycode encoding in "${hostname}" — classic brand-spoofing phish.`,
      scoreDelta: -55,
    });
  }

  // 6. Raw IP address host (`http://185.x.x.x/...`)
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.startsWith('[')) {
    score -= 45;
    findings.push({
      id: 'raw-ip-host',
      severity: 'fail',
      title: 'Raw IP Address Host',
      detail: 'Legitimate Sui dApps do not ask users to connect wallets to bare IP addresses.',
      scoreDelta: -45,
    });
  }

  // 7. Shortener obfuscation
  if (SHORTENERS.has(hostname) || SHORTENERS.has(regDomain)) {
    score -= 28;
    findings.push({
      id: 'url-shortener',
      severity: 'warn',
      title: 'Hidden Destination (URL Shortener)',
      detail: `"${hostname}" hides the true landing domain. Never connect a wallet from a shortened link.`,
      scoreDelta: -28,
    });
  }

  // 8. Brand impersonation: fake subdomain (`cetus.zone.evil.xyz`) OR typosquat (`cetus-claim.xyz`, `cetus.z0ne`)
  let impersonatedLabel: string | null = null;
  for (const trusted of TRUSTED_SUI_DOMAINS) {
    const trustedBase = trusted.domain.split('.')[0]!;
    const regBase = regDomain.split('.')[0]!;
    if (hostname !== trusted.domain && !hostname.endsWith(`.${trusted.domain}`)) {
      if (hostname.includes(trusted.domain)) {
        score -= 50;
        impersonatedLabel = trusted.label;
        findings.push({
          id: `fake-subdomain-${trustedBase}`,
          severity: 'fail',
          title: `Fake Subdomain Spoofing ${trusted.label}`,
          detail: `"${trusted.domain}" appears inside attacker-controlled domain "${regDomain}".`,
          scoreDelta: -50,
        });
        break;
      }
      if (trustedBase.length >= 4 && regBase.length >= 4) {
        const dist = levenshtein(regBase, trustedBase);
        if (dist > 0 && dist <= 2) {
          score -= 45;
          impersonatedLabel = trusted.label;
          findings.push({
            id: `typosquat-${trustedBase}`,
            severity: 'fail',
            title: `Typosquat Alert: Mimics ${trusted.label}`,
            detail: `"${regDomain}" is only ${dist} edit(s) away from official "${trusted.domain}".`,
            scoreDelta: -45,
          });
          break;
        }
        const hasBrandToken =
          trustedBase.length >= 4 &&
          (regBase.includes(trustedBase) ||
            regBase.split('-').some((seg) => seg === trustedBase));
        const hasSpoofWord =
          /(claim|airdrop|app|bonus|wallet|free|zone|finance|swap|dex|reward|verify|bridge|portal|vault|official|mint|stake|support|sync|connect)/.test(
            regBase,
          );
        const isHyphenatedBrandClone = regBase.includes('-') && hasBrandToken;
        if (hasBrandToken && (hasSpoofWord || isHyphenatedBrandClone || RISKY_TLDS.has(tld))) {
          score -= 48;
          impersonatedLabel = trusted.label;
          findings.push({
            id: `brand-lure-${trustedBase}`,
            severity: 'fail',
            title: `Brand Lure Domain (${trusted.label})`,
            detail: `"${regDomain}" mimics "${trusted.domain}" using an unofficial root domain.`,
            scoreDelta: -48,
          });
          break;
        }
      }
    }
  }

  // 8b. Exact hyphenated short/alias brand clones (`sui-wallet.top`, `lofi-claim.xyz`, `lofi-airdrop.site`)
  if (!impersonatedLabel) {
    const BRAND_ALIASES = ['sui', 'lofi', 'cetus', 'walrus', 'deepbook', 'turbos', 'bluefin', 'flowx', 'aftermath', 'scallop', 'suilend', 'navi', 'haedal', 'suins', 'slush'];
    const regBase = regDomain.split('.')[0] ?? '';
    const segments = regBase.split('-');
    const hasSpoofWord =
      /(claim|airdrop|bonus|wallet|free|zone|finance|swap|dex|reward|verify|bridge|portal|vault|official|mint|stake|support|sync|connect|refund|drop|gift|app)/.test(
        regBase,
      );
    const matchedAlias = BRAND_ALIASES.find(
      (alias) =>
        (segments.includes(alias) && (segments.length >= 2 || hasSpoofWord || RISKY_TLDS.has(tld))) ||
        (alias.length >= 4 && regBase.includes(alias) && hasSpoofWord),
    );
    if (matchedAlias) {
      score -= 52;
      impersonatedLabel = matchedAlias.toUpperCase();
      findings.push({
        id: `brand-alias-${matchedAlias}`,
        severity: 'fail',
        title: `Brand Lure Domain (${impersonatedLabel})`,
        detail: `"${regDomain}" uses "${matchedAlias}" on an unofficial domain with phishing-style naming.`,
        scoreDelta: -52,
      });
    }
  }

  // 9. Risky TLD check (excluding known official domains like suiscan.xyz/tradeport.xyz already returned above)
  if (RISKY_TLDS.has(tld)) {
    score -= 18;
    findings.push({
      id: 'risky-tld',
      severity: 'warn',
      title: `High-Abuse TLD (.${tld})`,
      detail: `Unverified .${tld} domains are heavily used for temporary crypto drainers.`,
      scoreDelta: -18,
    });
  }

  // 10. Phishing path/query lure keywords
  const pathAndQuery = `${parsed.pathname}${parsed.search}${parsed.hash}`;
  if (PHISH_PATH_RE.test(pathAndQuery)) {
    score -= 22;
    findings.push({
      id: 'phish-path',
      severity: 'warn',
      title: 'Suspicious Path / Query Keywords',
      detail: `Contains phishing-prone terms inside "${pathAndQuery.slice(0, 60)}".`,
      scoreDelta: -22,
    });
  }

  // 11. Excessively deep subdomain chain (`a.b.c.d.evil.com`)
  if (hostname.split('.').length >= 5) {
    score -= 15;
    findings.push({
      id: 'deep-subdomains',
      severity: 'warn',
      title: 'Deep Subdomain Nesting',
      detail: `${hostname.split('.').length} hostname labels can hide the true root domain on mobile.`,
      scoreDelta: -15,
    });
  }

  if (findings.every((f) => f.severity === 'pass')) {
    findings.push({
      id: 'unlisted-domain',
      severity: 'warn',
      title: 'Unlisted Third-Party Domain',
      detail: `"${regDomain}" is not on the curated official Sui allowlist — confirm from official X/GitHub before signing.`,
      scoreDelta: -12,
    });
    score -= 12;
  }

  const finalScore = Math.max(0, Math.min(100, score));
  const verdict: UrlSafetyReport['verdict'] =
    finalScore < 50 || impersonatedLabel
      ? 'PHISHING_RISK'
      : finalScore < 80
        ? 'CAUTION'
        : 'LOOKS_CLEAN';

  return {
    rawInput: trimmed,
    normalizedUrl: parsed.href,
    hostname,
    registeredDomain: regDomain,
    isOfficialTrusted: false,
    score: finalScore,
    grade: gradeFromScore(finalScore),
    verdict,
    recommendation:
      verdict === 'PHISHING_RISK'
        ? 'DO NOT CONNECT YOUR WALLET — high probability phishing or impersonation site.'
        : verdict === 'CAUTION'
          ? 'Verify this exact root domain via the project’s official X/Discord before signing anything.'
          : 'No obvious spoofing indicators found, though this domain is outside our core allowlist.',
    findings,
  };
}
