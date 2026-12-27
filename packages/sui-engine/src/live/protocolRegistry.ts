import {
  DEEP_MAINNET_TYPE,
  LOFI_COIN_TYPE,
  LOFI_PACKAGE_ID,
  SUI_COIN_TYPE,
  USDC_MAINNET_TYPE,
  isCanonicalSuiCoinType,
  toShortSuiCoinType,
} from '@lofi-citadel/shared-types';

/**
 * Verified Official Sui Protocol & Contract Registry (`protocolRegistry.ts`).
 *
 * Prevents false-positive scam flags on legitimate Walrus, Lofi, SuiNS, DeepBook,
 * and DEX objects/vouchers by matching **normalized original package IDs** — NEVER
 * flagging an object solely because its name contains words like "voucher" or "airdrop"!
 *
 * Per Sui Move rules, object type strings (`0x<pkg>::module::Struct`) remain pinned to
 * the package's **original** ID even after upgrades, so normalizing to lowercase
 * 64-hex padded form guarantees accurate matching across all upgrades.
 */

export interface OfficialProtocolEntry {
  readonly id: string;
  readonly name: string;
  readonly category: 'token' | 'storage' | 'dex' | 'defi' | 'naming' | 'infra';
  readonly officialUrl: string;
  readonly packageIds: readonly string[];
  readonly keywords: readonly string[];
}

export function padSuiHex64(raw: string): string {
  const m = /^0x([0-9a-fA-F]{1,64})$/.exec(raw.trim());
  if (!m) return raw.trim().toLowerCase();
  return `0x${m[1]!.toLowerCase().padStart(64, '0')}`;
}

export function safeHttpsUrl(raw?: string | null): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

export function extractPackageIdFromTypeOrId(raw: string): string {
  const trimmed = raw.trim();
  const base = trimmed.split('<')[0] ?? trimmed;
  const pkg = base.split('::')[0] ?? base;
  return padSuiHex64(pkg);
}

export const OFFICIAL_SUI_PROTOCOLS: readonly OfficialProtocolEntry[] = [
  {
    id: 'sui',
    name: 'Sui Native',
    category: 'infra',
    officialUrl: 'https://sui.io',
    packageIds: [padSuiHex64(SUI_COIN_TYPE.split('::')[0]!)],
    keywords: ['sui'],
  },
  {
    id: 'lofi',
    name: 'Lofi The Yeti',
    category: 'token',
    officialUrl: 'https://www.lofitheyeti.com',
    packageIds: [
      padSuiHex64(LOFI_PACKAGE_ID),
      padSuiHex64(LOFI_COIN_TYPE.split('::')[0]!),
    ],
    keywords: ['lofi'],
  },
  {
    id: 'walrus',
    name: 'Walrus Protocol',
    category: 'storage',
    officialUrl: 'https://www.walrus.xyz',
    packageIds: [
      padSuiHex64('0x356a26eb9e012a68958082340d4c4116e7f55615cf27affcff209cf0ae544f59'),
      padSuiHex64('0xfdc88f7d7cf30afab2f82e8380d11ee8f70efb90e863d1de8616fae1bb09ea77'),
      padSuiHex64('0xd84704c17fc870b8764832c535aa6b11f21a95cd6f5bb38a9b07d2cf42220c66'),
    ],
    keywords: ['walrus', 'walrus_names', 'wal'],
  },
  {
    id: 'deepbook',
    name: 'DeepBook v3',
    category: 'dex',
    officialUrl: 'https://deepbook.tech',
    packageIds: [
      padSuiHex64(DEEP_MAINNET_TYPE.split('::')[0]!),
      padSuiHex64('0x2c8d603bc51326b8c13cef9dd07031a408a48dddb541963357661df5d3204809'),
    ],
    keywords: ['deepbook', 'deep'],
  },
  {
    id: 'usdc',
    name: 'Circle USDC',
    category: 'token',
    officialUrl: 'https://www.circle.com/usdc',
    packageIds: [padSuiHex64(USDC_MAINNET_TYPE.split('::')[0]!)],
    keywords: ['usdc'],
  },
  {
    id: 'cetus',
    name: 'Cetus Protocol',
    category: 'dex',
    officialUrl: 'https://app.cetus.zone',
    packageIds: [
      padSuiHex64('0x06864a6f921804860930db6ddbe2e16acdf8504495ea7481637a1c8b9a8fe54b'),
      padSuiHex64('0x1eabed72c53feb3805120a081dc15963c204dc8d091542592abaf7a35689b2fb'),
    ],
    keywords: ['cetus'],
  },
  {
    id: 'bluefin',
    name: 'Bluefin',
    category: 'dex',
    officialUrl: 'https://trade.bluefin.io',
    packageIds: [
      padSuiHex64('0xe1b45a0e641b9955a20aa0ad1c1f4ad86aad8afb07296d4085e349a50e90bdca'),
      padSuiHex64('0x3492c874c1e3b3e2984e8c41b589e642d4d0a5d6459e5a9cfc2d52fd7c89c267'),
    ],
    keywords: ['bluefin', 'blue'],
  },
  {
    id: 'turbos',
    name: 'Turbos Finance',
    category: 'dex',
    officialUrl: 'https://app.turbos.finance',
    packageIds: [
      padSuiHex64('0x5d1f47ea69bb0de31c313d7acf89b890db8991ea8f17c6c4553e4a696827c8e5'),
      padSuiHex64('0x91bfbc386a41afcfd9b2533058d7e915a1d3829089cc268ff4333d54d6339ca1'),
    ],
    keywords: ['turbos'],
  },
  {
    id: 'aftermath',
    name: 'Aftermath Finance',
    category: 'dex',
    officialUrl: 'https://aftermath.finance/trade',
    packageIds: [
      padSuiHex64('0xf325ce1300e8dac124071d3152c5c5ee6174914f8bc2161e88329cf579246efc'),
    ],
    keywords: ['aftermath', 'afsui'],
  },
  {
    id: 'flowx',
    name: 'FlowX Finance',
    category: 'dex',
    officialUrl: 'https://flowx.finance/swap',
    packageIds: [
      padSuiHex64('0xba153169476e8c3114962261d1edc70de5ad9781b83cc617ecc8c1923191cae0'),
    ],
    keywords: ['flowx'],
  },
  {
    id: 'suins',
    name: 'SuiNS',
    category: 'naming',
    officialUrl: 'https://suins.io',
    packageIds: [
      padSuiHex64('0xd22b24490e0bae52676651b4f56660a5ff8022a2576e0089f79b3c88d44e08f0'),
      padSuiHex64('0x5145494a5f5100e645e4b0aa950fa6b68f614e8c59e17bc5ded3495123a79178'),
    ],
    keywords: ['suins', 'name_service'],
  },
  {
    id: 'momentum',
    name: 'Momentum Finance',
    category: 'dex',
    officialUrl: 'https://app.mmt.finance/trade',
    packageIds: [
      padSuiHex64('0x70285592c97965e811e0c6f98dccc3a9c2b4ad854b3594faab9597ada267b860'),
    ],
    keywords: ['momentum', 'mmt'],
  },
] as const;

export const OFFICIAL_DEX_URLS: Record<string, string> = {
  cetus_meta: 'https://app.cetus.zone/swap',
  cetus: 'https://app.cetus.zone/swap',
  turbos: 'https://app.turbos.finance/#/trade',
  bluefin: 'https://trade.bluefin.io/swap',
  deepbook: 'https://deepbook.tech',
  flowx: 'https://flowx.finance/swap',
  aftermath_sor: 'https://aftermath.finance/trade',
  aftermath: 'https://aftermath.finance/trade',
  momentum: 'https://app.mmt.finance/trade',
  magma: 'https://app.magmafinance.io/swap',
};

const KNOWN_DEX_SYMBOL_BY_SHORT_TYPE: Readonly<Record<string, string>> = {
  [SUI_COIN_TYPE.toLowerCase()]: 'SUI',
  [USDC_MAINNET_TYPE.toLowerCase()]: 'USDC',
  [DEEP_MAINNET_TYPE.toLowerCase()]: 'DEEP',
  [LOFI_COIN_TYPE.toLowerCase()]: 'LOFI',
  '0x356a26eb9e012a68958082340d4c4116e7f55615cf27affcff209cf0ae544f59::wal::wal': 'WAL',
  '0x06864a6f921804860930db6ddbe2e16acdf8504495ea7481637a1c8b9a8fe54b::cetus::cetus': 'CETUS',
  '0xc060006111016b8a020ad5b33834984a437aaa7d3c74c18e09a95d48aceab08c::coin::coin': 'USDT',
  '0xfa7ac3951fdca92c5200d468d31a365eb03b2be9936fde615e69f0c1274ad3a0::blub::blub': 'BLUB',
  '0x8993129d72e733985f7f1a00396cbd055bad6f817fee36576ce483c8bbb8b87b::sudeng::sudeng': 'HIPPO',
};

function resolveVenueCoinParam(coinType: string, mode: 'short_type' | 'symbol_or_type', fallbackSymbol?: string): string {
  const short = toShortSuiCoinType(coinType);
  if (mode === 'short_type') return short;
  if (isCanonicalSuiCoinType(short)) return 'SUI';
  const known = KNOWN_DEX_SYMBOL_BY_SHORT_TYPE[short.toLowerCase()];
  if (known) return known;
  if (fallbackSymbol && /^[A-Za-z0-9]{1,12}$/.test(fallbackSymbol.trim())) {
    return fallbackSymbol.trim().toUpperCase();
  }
  return short;
}

/**
 * Builds pre-filled Official DEX deep-links using each venue's real URL format
 * (short `0x2::sui::SUI`, unencoded `::` for Turbos hash router, and ticker slugs
 * for Aftermath/Bluefin/FlowX) so users never land on wrong default `USDC -> SUI` pairs.
 */
export function buildOfficialDexSwapUrl(
  venueId: string,
  fromCoinType: string,
  toCoinType: string,
  opts?: { fromSymbol?: string; toSymbol?: string },
): { label: string; url: string } {
  const fromShort = toShortSuiCoinType(fromCoinType);
  const toShort = toShortSuiCoinType(toCoinType);
  const fromSlug = resolveVenueCoinParam(fromShort, 'symbol_or_type', opts?.fromSymbol);
  const toSlug = resolveVenueCoinParam(toShort, 'symbol_or_type', opts?.toSymbol);
  const fromKnown = isCanonicalSuiCoinType(fromShort) ? 'SUI' : KNOWN_DEX_SYMBOL_BY_SHORT_TYPE[fromShort.toLowerCase()];
  const toKnown = isCanonicalSuiCoinType(toShort) ? 'SUI' : KNOWN_DEX_SYMBOL_BY_SHORT_TYPE[toShort.toLowerCase()];
  const v = venueId.trim().toLowerCase();

  if (v.includes('deepbook')) {
    return {
      label: 'DeepBook v3',
      url: 'https://deepbook.tech',
    };
  }
  if (v.includes('aftermath')) {
    return {
      label: 'Aftermath',
      url: `https://aftermath.finance/trade?from=${fromKnown ?? encodeURIComponent(fromShort)}&to=${toKnown ?? encodeURIComponent(toShort)}`,
    };
  }
  if (v.includes('turbos')) {
    // Keep raw `::` inside hash query — Turbos SPA fails to parse `%3A%3A`.
    return {
      label: 'Turbos',
      url: `https://app.turbos.finance/#/trade?input=${fromShort}&output=${toShort}`,
    };
  }
  if (v.includes('bluefin')) {
    return {
      label: 'Bluefin',
      url:
        fromKnown && toKnown
          ? `https://trade.bluefin.io/swap/${fromKnown}-${toKnown}`
          : `https://trade.bluefin.io/swap/${encodeURIComponent(fromShort)}-${encodeURIComponent(toShort)}`,
    };
  }
  if (v.includes('flowx')) {
    return {
      label: 'FlowX',
      url:
        fromKnown && toKnown
          ? `https://flowx.finance/swap/${fromKnown}-${toKnown}`
          : `https://flowx.finance/swap?coinIn=${encodeURIComponent(fromShort)}&coinOut=${encodeURIComponent(toShort)}`,
    };
  }
  if (v.includes('momentum') || v.includes('mmt')) {
    return {
      label: 'Momentum',
      url: 'https://app.mmt.finance/trade',
    };
  }
  if (v.includes('magma')) {
    return {
      label: 'Magma',
      url: 'https://app.magmafinance.io/swap',
    };
  }
  // Cetus web router uses `/swap/<shortFromCoinType>/<shortToCoinType>` with unencoded `::`
  // (query params like `?from=&to=` are stripped back to default USDC -> SUI).
  void fromSlug;
  void toSlug;
  return {
    label: 'Cetus',
    url: `https://app.cetus.zone/swap/${fromShort}/${toShort}`,
  };
}

export interface ContractAuthenticityResult {
  readonly status: 'verified_official' | 'impersonator_suspect' | 'unverified';
  readonly protocolName?: string;
  readonly officialUrl?: string;
  readonly packageId: string;
  readonly reason: string;
}

const HOMOGLYPH_ONLY_RE = /[\u0400-\u04FF\u0370-\u03FF\u200B-\u200F\uFEFF]/;

/**
 * Verifies a Sui object type or package ID against the Official Protocol Registry.
 * - Exact original-package-ID match → `verified_official` (even if name says "voucher" or "airdrop").
 * - Homoglyph Unicode spoofing → `impersonator_suspect`.
 * - Claims a protected brand name (e.g. `walrus`, `lofi`, `suins`) from a DIFFERENT package ID
 *   AND carries lure phrasing → `impersonator_suspect`.
 * - Everything else → `unverified` (neutral, inspect on SuiScan).
 */
export function verifyContractAuthenticity(
  typeOrPackageId: string,
  displayText = '',
): ContractAuthenticityResult {
  const pkgId = extractPackageIdFromTypeOrId(typeOrPackageId);

  for (const proto of OFFICIAL_SUI_PROTOCOLS) {
    if (proto.packageIds.includes(pkgId)) {
      return {
        status: 'verified_official',
        protocolName: proto.name,
        officialUrl: proto.officialUrl,
        packageId: pkgId,
        reason: `Matches official ${proto.name} package ID on Sui.`,
      };
    }
  }

  // Known SuiNS / Walrus module path check from untrusted package
  if (HOMOGLYPH_ONLY_RE.test(displayText) || HOMOGLYPH_ONLY_RE.test(typeOrPackageId)) {
    return {
      status: 'impersonator_suspect',
      packageId: pkgId,
      reason: 'Contains look-alike Unicode / homoglyph characters.',
    };
  }

  const combined = `${typeOrPackageId} ${displayText}`.toLowerCase();
  for (const proto of OFFICIAL_SUI_PROTOCOLS) {
    // Use strict word-boundary match so "sui" never matches inside "asui.io"
    // and "wal" never matches inside "wallet" or "walnut".
    const mentionsBrand = proto.keywords.some((kw) => {
      if (kw.length < 3 || kw === 'sui') return false;
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`\\b${escaped}\\b`, 'i').test(combined);
    });
    if (mentionsBrand && /\b(voucher|airdrop|claim|reward|free|gift)\b/i.test(combined)) {
      return {
        status: 'impersonator_suspect',
        protocolName: proto.name,
        officialUrl: proto.officialUrl,
        packageId: pkgId,
        reason: `Uses "${proto.name}" name with claim/airdrop text from an unrecognized contract (${pkgId.slice(0, 10)}…).`,
      };
    }
  }

  return {
    status: 'unverified',
    packageId: pkgId,
    reason: 'Not in the built-in official protocol list — verify contract on SuiScan before interacting.',
  };
}
