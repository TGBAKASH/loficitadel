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
 * Honesty note (`2026-12-28`): Contains 42 protocol entries — **24** with live Sui
 * Mainnet GraphQL-verified `packageIds` and **18** keyword/URL-only entries (left empty
 * rather than guessing hex IDs). `HBTC` and `STBTC` coin types also remain unverified.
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
  { id: 'suilend', name: 'Suilend', category: 'defi', officialUrl: 'https://suilend.fi', packageIds: [padSuiHex64('0xf95b06141ed4a174f239417323bde3f209b972f5930d8521ea38a52aff3a6ddf')], keywords: ['suilend', 'send'] },
  { id: 'springsui', name: 'SpringSui (sSUI)', category: 'defi', officialUrl: 'https://springsui.com', packageIds: [padSuiHex64('0x83556891f4a0f233ce7b05cfe7f957d4020492a34f5405b2cb9377d060bef4fe')], keywords: ['springsui', 'ssui'] },
  { id: 'steamm', name: 'Steamm', category: 'dex', officialUrl: 'https://steamm.fi', packageIds: [], keywords: ['steamm'] },
  { id: 'fluid', name: 'Fluid Lending', category: 'defi', officialUrl: 'https://fluid.io', packageIds: [], keywords: ['fluid'] },
  { id: 'navi', name: 'NAVI Protocol', category: 'defi', officialUrl: 'https://naviprotocol.io', packageIds: [padSuiHex64('0xd899cf7d2b5db716bd2cf55599fb0d5ee38a3061e7b6bb6eebf73fa5bc4c81ca')], keywords: ['navi'] },
  { id: 'volo', name: 'Volo (vSUI)', category: 'defi', officialUrl: 'https://volo.fi', packageIds: [padSuiHex64('0x549e8b69270defbfafd4f94e17ec44cdbdd99820b33bda2278dea3b9a32d3f55')], keywords: ['volo', 'vsui'] },
  { id: 'current', name: 'Current Finance', category: 'defi', officialUrl: 'https://current.finance', packageIds: [], keywords: ['current'] },
  { id: 'avalon', name: 'Avalon Sui Lending', category: 'defi', officialUrl: 'https://avalonfinance.xyz', packageIds: [], keywords: ['avalon'] },
  { id: 'scallop', name: 'Scallop Protocol', category: 'defi', officialUrl: 'https://scallop.io', packageIds: [padSuiHex64('0x7016aae72cfc67f2fadf55769c0a7dd54291a583b63051a5ed71081cce836ac6')], keywords: ['scallop', 'sca'] },
  { id: 'bucket', name: 'Bucket Protocol V2', category: 'defi', officialUrl: 'https://bucketprotocol.io', packageIds: [padSuiHex64('0xce7ff77a83ea0cb6fd39bd8748e2ec89a3f41e8efdc3f4eb123e0ca37b184db2')], keywords: ['bucket', 'buck'] },
  { id: 'haedal', name: 'Haedal Protocol (haSUI)', category: 'defi', officialUrl: 'https://haedal.xyz', packageIds: [padSuiHex64('0xbde4ba4c2e274a60ce15c1cfff9e5c42e41654ac8b6d906a57efa4bd3c29f47d')], keywords: ['haedal', 'hasui'] },
  { id: 'ember', name: 'Ember RWA', category: 'defi', officialUrl: 'https://ember.so', packageIds: [], keywords: ['ember'] },
  { id: 'r25', name: 'R25 RWA', category: 'defi', officialUrl: 'https://r25.io', packageIds: [], keywords: ['r25'] },
  {
    id: 'magma',
    name: 'Magma Finance',
    category: 'dex',
    officialUrl: 'https://app.magmafinance.io',
    packageIds: [
      padSuiHex64('0xc7f4524aad685d7a334b559aea1a1464287a2a62d571243be1877ef53e2a916b'),
      padSuiHex64('0x9f854b3ad20f8161ec0886f15f4a1752bf75d22261556f14cc8d3a1c5d50e529'),
    ],
    keywords: ['magma'],
  },
  { id: 'kriya', name: 'Kriya DEX', category: 'dex', officialUrl: 'https://app.kriya.finance', packageIds: [padSuiHex64('0xa0eba10b173538c8fecca1dff298e488402cc9ff374f8a12ca7758eebe830b66')], keywords: ['kriya'] },
  { id: '7k', name: '7K Aggregator', category: 'dex', officialUrl: 'https://7k.ag', packageIds: [], keywords: ['7k'] },
  { id: 'seal', name: 'Mysten Seal', category: 'infra', officialUrl: 'https://seal.mystenlabs.com', packageIds: [], keywords: ['seal'] },
  { id: 'ika', name: 'Ika dWallets', category: 'infra', officialUrl: 'https://ika.xyz', packageIds: [padSuiHex64('0x7262fb2f7a3a14c888c438a3cd9b912469a58cf60f367352c46584262e8299aa')], keywords: ['ika'] },
  { id: 'hashi', name: 'Hashi (hBTC)', category: 'defi', officialUrl: 'https://hashi.btc', packageIds: [], keywords: ['hashi', 'hbtc'] },
  { id: 'movepump', name: 'MovePump', category: 'dex', officialUrl: 'https://movepump.com', packageIds: [], keywords: ['movepump'] },
  { id: 'memez', name: 'Memez.gg', category: 'dex', officialUrl: 'https://memez.gg', packageIds: [], keywords: ['memez'] },
  { id: 'blastfun', name: 'Blast.fun', category: 'dex', officialUrl: 'https://blast.fun', packageIds: [], keywords: ['blastfun'] },
  { id: 'astros', name: 'Astros Perps', category: 'dex', officialUrl: 'https://astros.ag', packageIds: [], keywords: ['astros'] },
  { id: 'diptrade', name: 'DipTrade', category: 'dex', officialUrl: 'https://diptrade.io', packageIds: [], keywords: ['diptrade'] },
  { id: 'pyth', name: 'Pyth Oracle', category: 'infra', officialUrl: 'https://pyth.network', packageIds: [], keywords: ['pyth'] },
  {
    id: 'switchboard',
    name: 'Switchboard Oracle',
    category: 'infra',
    officialUrl: 'https://switchboard.xyz',
    packageIds: [
      padSuiHex64('0xe6717fb7c9d44706bf8ce8a651e25c0a7902d32cb0ff40c0976251ce8ac25655'),
    ],
    keywords: ['switchboard'],
  },
  {
    id: 'alphafi',
    name: 'AlphaFi Vaults',
    category: 'defi',
    officialUrl: 'https://alphafi.xyz',
    packageIds: [
      padSuiHex64('0xfe3afec26c59e874f3c1d60b8203cb3852d2bb2aa415df9548b8d688e6683f93'),
    ],
    keywords: ['alphafi'],
  },
  { id: 'typus', name: 'Typus Finance', category: 'defi', officialUrl: 'https://typus.finance', packageIds: [], keywords: ['typus'] },
  { id: 'kai', name: 'Kai Finance', category: 'defi', officialUrl: 'https://kai.finance', packageIds: [], keywords: ['kai'] },
  { id: 'nemo', name: 'Nemo Protocol', category: 'defi', officialUrl: 'https://nemo.io', packageIds: [], keywords: ['nemo'] },
] as const;

export interface CanonicalAssetClassification {
  readonly symbol: string;
  readonly status: 'OFFICIAL_NATIVE' | 'BRIDGED_VERIFIED' | 'LOOKALIKE_WARNING' | 'UNCLASSIFIED';
  readonly badge: string;
  readonly detail: string;
}

const CANONICAL_STABLES_AND_BTC: ReadonlyArray<{
  symbol: string;
  exactCoinTypes: readonly string[];
  kind: 'OFFICIAL_NATIVE' | 'BRIDGED_VERIFIED';
  issuer: string;
}> = [
  { symbol: 'USDC', exactCoinTypes: [padSuiHex64('0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7') + '::usdc::usdc'], kind: 'OFFICIAL_NATIVE', issuer: 'Circle Native CCTP' },
  { symbol: 'WUSDC', exactCoinTypes: [padSuiHex64('0x5d4b302506645c37ff133b98c4b50a5ae14841659738d6d733d59d0d217a93bf') + '::coin::coin'], kind: 'BRIDGED_VERIFIED', issuer: 'Wormhole Bridged' },
  { symbol: 'USDT', exactCoinTypes: [padSuiHex64('0xc060006111016b8a020ad5b33834984a437aaa7d3c74c18e09a95d48aceab08c') + '::coin::coin'], kind: 'BRIDGED_VERIFIED', issuer: 'Wormhole Bridged' },
  { symbol: 'USDSUI', exactCoinTypes: [padSuiHex64('0x44f838219cf67b058f3b37907b655f226153c18e33dfcd0da559a844fea9b1c1') + '::usdsui::usdsui'], kind: 'OFFICIAL_NATIVE', issuer: 'Sui Native USDSUI' },
  { symbol: 'AUSD', exactCoinTypes: [padSuiHex64('0x2053d08c1e2bd02791056171aab0fd12bd7cd7efad2ab8f6b9c8902f14df2ff2') + '::ausd::ausd'], kind: 'OFFICIAL_NATIVE', issuer: 'Agora AUSD' },
  { symbol: 'SUIUSDE', exactCoinTypes: [padSuiHex64('0x41d587e5336f1c86cad50d38a7136db99333bb9bda91cea4ba69115defeb1402') + '::sui_usde::sui_usde'], kind: 'OFFICIAL_NATIVE', issuer: 'Ethena SuiUSDe' },
  { symbol: 'BUCK', exactCoinTypes: [padSuiHex64('0xce7ff77a83ea0cb6fd39bd8748e2ec89a3f41e8efdc3f4eb123e0ca37b184db2') + '::buck::buck'], kind: 'OFFICIAL_NATIVE', issuer: 'Bucket Protocol' },
  { symbol: 'XBTC', exactCoinTypes: [padSuiHex64('0x876a4b7bce8aeaef60464c11f4026903e9afacab79b9b142686158aa86560b50') + '::xbtc::xbtc'], kind: 'BRIDGED_VERIFIED', issuer: 'OKX Wrapped xBTC' },
  { symbol: 'LBTC', exactCoinTypes: [padSuiHex64('0x3e8e9423d80e1774a7ca128fccd8bf5f1f7753be658c5e645929037f7c819040') + '::lbtc::lbtc'], kind: 'BRIDGED_VERIFIED', issuer: 'Lombard LBTC' },
  { symbol: 'HBTC', exactCoinTypes: [], kind: 'BRIDGED_VERIFIED', issuer: 'Hashi hBTC' },
  { symbol: 'STBTC', exactCoinTypes: [], kind: 'BRIDGED_VERIFIED', issuer: 'Lorenzo stBTC' },
];

export function classifyCanonicalAsset(coinType: string, claimedSymbol?: string): CanonicalAssetClassification {
  const parts = coinType.trim().split('::');
  const norm = parts.length === 3 ? `${padSuiHex64(parts[0]!)}::${parts[1]!.toLowerCase()}::${parts[2]!.toLowerCase()}` : coinType.trim().toLowerCase();
  const sym = (claimedSymbol ?? parts[2] ?? '').trim().toUpperCase();

  for (const entry of CANONICAL_STABLES_AND_BTC) {
    if (entry.exactCoinTypes.includes(norm)) {
      return {
        symbol: entry.symbol,
        status: entry.kind,
        badge: entry.kind === 'OFFICIAL_NATIVE' ? 'Official Native' : `Bridged (${entry.issuer})`,
        detail: `Exact 64-hex canonical coinType verified as ${entry.issuer}.`,
      };
    }
  }
  const claimedMatch = CANONICAL_STABLES_AND_BTC.find((e) => e.symbol === sym && e.exactCoinTypes.length > 0);
  if (claimedMatch) {
    return {
      symbol: sym,
      status: 'LOOKALIKE_WARNING',
      badge: 'Lookalike Warning',
      detail: `Claims symbol ${sym}, but package ID does NOT match official ${claimedMatch.issuer}!`,
    };
  }
  return {
    symbol: sym,
    status: 'UNCLASSIFIED',
    badge: '',
    detail: '',
  };
}

export function detectLaunchpadOrigin(coinTypeOrModule: string, description = ''): 'MovePump' | 'Blast.fun' | 'Memez.gg' | null {
  const hay = `${coinTypeOrModule} ${description}`.toLowerCase();
  if (hay.includes('movepump')) return 'MovePump';
  if (hay.includes('blastfun') || hay.includes('blast.fun')) return 'Blast.fun';
  if (hay.includes('memez')) return 'Memez.gg';
  return null;
}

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
