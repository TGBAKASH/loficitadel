/**
 * Verified official Lofi Ecosystem Mainnet anchors, Foundation water-well GPS sites,
 * Walrus network endpoints, DeepBook v3 pool keys, and Arctic Swiss palette tokens.
 */

export const LOFI_PACKAGE_ID =
  '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503' as const;
export const LOFI_COIN_TYPE =
  '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI' as const;
export const LOFI_DECIMALS = 9 as const;
export const LOFI_TOTAL_SUPPLY = 1_000_000_000n;
export const LOFI_TOTAL_SUPPLY_RAW = 1_000_000_000_000_000_000n;

export const MYSTIC_YETI_PACKAGE_ID =
  '0xb07b09b016d28f989b6adda8069096da0c0a0ff6490f6e0866858c023b061bee' as const;
export const MYSTIC_YETI_NFT_TYPE =
  '0xb07b09b016d28f989b6adda8069096da0c0a0ff6490f6e0866858c023b061bee::mystic_yeti::MysticYeti' as const;
export const MYSTIC_YETI_TOTAL_SUPPLY = 5555 as const;

export const LOFI_FOUNDATION_TREASURY =
  '0xb1a99b2135e594ed62506352a79362a146dda11398cacb187cb42533b66ce69c' as const;

export const SUI_COIN_TYPE = '0x2::sui::SUI' as const;
export const SUI_COIN_TYPE_CANONICAL =
  '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI' as const;
export const SUI_DECIMALS = 9 as const;
export const MIST_PER_SUI = 1_000_000_000n;

/**
 * Normalizes any Sui Move coin type (`0x2::sui::SUI` or 64-hex padded form) to
 * canonical lowercase 64-hex package address + preserved module/struct casing.
 */
export function normalizeSuiCoinType(raw: string): string {
  const parts = raw.trim().split('::');
  if (parts.length !== 3) return raw.trim().toLowerCase();
  const hex = parts[0]!.replace(/^0x/i, '').toLowerCase();
  if (!/^[0-9a-f]{1,64}$/.test(hex)) return raw.trim().toLowerCase();
  return `0x${hex.padStart(64, '0')}::${parts[1]!.toLowerCase()}::${parts[2]!.toLowerCase()}`;
}

/** True iff `raw` is the exact canonical native Sui gas coin (never a fake `0xdead::sui::SUI`). */
export function isCanonicalSuiCoinType(raw: string): boolean {
  return normalizeSuiCoinType(raw) === normalizeSuiCoinType(SUI_COIN_TYPE_CANONICAL);
}

/** Converts canonical native SUI (`0x000...002::sui::SUI`) to short `0x2::sui::SUI` for DEX URLs. */
export function toShortSuiCoinType(raw: string): string {
  const trimmed = raw.trim();
  if (isCanonicalSuiCoinType(trimmed)) return SUI_COIN_TYPE;
  return trimmed;
}

export const USDC_MAINNET_TYPE =
  '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC' as const;
export const DEEP_MAINNET_TYPE =
  '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::DEEP' as const;

export const LOFI_OFFICIAL_LINKS = {
  website: 'https://www.lofitheyeti.com',
  hackathon: 'https://hackathon.lofitheyeti.com',
  partnerAlphaCity: 'https://alphacity.tech',
  twitter: 'https://x.com/lofitheyeti',
  tradeportMysticYetis:
    'https://www.tradeport.xyz/sui/collection/0xb07b09b016d28f989b6adda8069096da0c0a0ff6490f6e0866858c023b061bee%3A%3Amystic_yeti%3A%3AMysticYeti',
  suiMainnetExplorer: 'https://suiscan.xyz/mainnet',
  suiTestnetExplorer: 'https://suiscan.xyz/testnet',
} as const;

export const CITADEL_TESTNET_DEPLOYMENTS = {
  network: 'testnet',
  epoch: 1322,
  deployer: '0xf33a75cc150c87efdfb0c17c1df5ccc1c0f16c5024b59be2bdf242284b3ba8ff',
  packages: {
    citadel_core: {
      packageId: '0x116b99aef1f7f187ebe8d7a7a007befc6e1ba7f125aaa99407eec37f080fdba6',
      txDigest: '5Q67wmk1cobTpf4yZEjwM1Jwg7wHq184PysK19HJNDy6',
      upgradeCapId: '0x3dc1773547d6fb65254caa71b674b2c85813453b406aebee3aaa2f240ebd4cd0',
      adminCapId: '0x776b99e2ecfb5daa693dc12bc69fb4ad4a2723d86d8f7b46410c074c25daffb1',
      protocolConfigId: '0xfa684fe0696775dcb6e95b6c77bbc5883587541fe6235b7f05e58c90ef3e9d26',
    },
    aegis_vault: {
      packageId: '0x3d275c08ebc2536688222d801c9cae73a54a0cef1644e34d037a63e035f6d770',
      txDigest: '77uUh65vAmKvEggRPAmJquu1SXcCdwiK3pj9mUS8qYn',
      upgradeCapId: '0x5b643c0ca420bf4a8387d5150ff5b167c20de09068ca3db45d48374cd62357f1',
      registryAdminCapId: '0x5c5fa7fa04d41d726bba230faa1dc943f43f39a1e85106a9506ca31d31f86d47',
      threatRegistryId: '0xd67e23da3f79d917bbb391a93aec97d73e0f5e46257f7271c1da0c757b8284f3',
      demoPolicyVaultId: '0x51e639448410f28b8878b36804057e123476b84c82e69487b2d6163fd94254c9',
      demoPolicyVaultTxDigest: '56jTfWRyxzQFwS7A1YvetFmiYaWbZspwvPfZk3rjrPNB',
      demoDailyCapMist: '500000000',
      demoMaxSlippageBps: 150,
    },
    yeti_tribunal: {
      packageId: '0x7fff882917f0125c24c76a080180c74309ac71a1836628d15b227ede7c8b0f35',
      txDigest: 'ABBzsLwmu1Hg11j9pxniePEoXcciqcigbsEuRm4YnSwM',
      upgradeCapId: '0x5e0d3a75eec6a24ddad312d1ab3b2d4376f586a32614683787fa1cc83a2d5f70',
      registryAdminCapId: '0xff2974f8f61229bd8c669d6cecb2ccdfe8c6dfbc09697de4a9a5ac76e3ca959a',
      enclaveConfigId: '0x4c0982aa44ea490f7d8dad7259ebb9c806dc400e86e654a8d3f777212f212021',
      pcrStatus: 'ENCLAVE_READY_PCR_PENDING',
    },
  },
} as const;

export const TRADEPORT_COLLECTION_SNAPSHOT = {
  snapshotDate: '2026-12-22',
  supply: 5555,
  floorSui: 37.449,
  topBidSui: 25,
  listedCount: 321,
  listedPct: 5.8,
  allVolumeSui: 1960,
  verifiedUrl:
    'https://www.tradeport.xyz/sui/collection/0xb07b09b016d28f989b6adda8069096da0c0a0ff6490f6e0866858c023b061bee%3A%3Amystic_yeti%3A%3AMysticYeti',
} as const;

export interface OfficialWalrusEndpoint {
  readonly id: string;
  readonly network: 'mainnet' | 'testnet';
  readonly role: 'publisher' | 'aggregator' | 'relay';
  readonly url: string;
  readonly operator: string;
  readonly weight: number;
}

export const SUI_GRAPHQL_ENDPOINTS = {
  mainnet: [
    'https://graphql.mainnet.sui.io/graphql',
  ] as const,
  testnet: [
    'https://graphql.testnet.sui.io/graphql',
  ] as const,
} as const;

export const SUI_GRPC_ENDPOINTS = {
  mainnet: [
    'https://fullnode.mainnet.sui.io:443',
  ] as const,
  testnet: [
    'https://fullnode.testnet.sui.io:443',
  ] as const,
} as const;

export const WALRUS_ENDPOINTS: readonly OfficialWalrusEndpoint[] = [
  {
    id: 'testnet-nodesguru-pub',
    network: 'testnet',
    role: 'publisher',
    url: 'https://walrus-testnet-publisher.nodes.guru',
    operator: 'Nodes.Guru',
    weight: 1.0,
  },
  {
    id: 'testnet-mysten-pub',
    network: 'testnet',
    role: 'publisher',
    url: 'https://publisher.walrus-testnet.walrus.space',
    operator: 'Mysten Labs',
    weight: 0.95,
  },
  {
    id: 'testnet-staketab-pub',
    network: 'testnet',
    role: 'publisher',
    url: 'https://wal-publisher-testnet.staketab.org',
    operator: 'Staketab',
    weight: 0.9,
  },
  {
    id: 'testnet-nodesguru-agg',
    network: 'testnet',
    role: 'aggregator',
    url: 'https://walrus-testnet-aggregator.nodes.guru',
    operator: 'Nodes.Guru',
    weight: 1.0,
  },
  {
    id: 'testnet-mysten-agg',
    network: 'testnet',
    role: 'aggregator',
    url: 'https://aggregator.walrus-testnet.walrus.space',
    operator: 'Mysten Labs',
    weight: 0.95,
  },
  {
    id: 'testnet-staketab-agg',
    network: 'testnet',
    role: 'aggregator',
    url: 'https://wal-aggregator-testnet.staketab.org',
    operator: 'Staketab',
    weight: 0.9,
  },
  {
    id: 'mainnet-mysten-agg',
    network: 'mainnet',
    role: 'aggregator',
    url: 'https://aggregator.walrus-mainnet.walrus.space',
    operator: 'Mysten Labs',
    weight: 1.0,
  },
  {
    id: 'mainnet-staketab-agg',
    network: 'mainnet',
    role: 'aggregator',
    url: 'https://wal-aggregator-mainnet.staketab.org',
    operator: 'Staketab',
    weight: 0.95,
  },
  {
    id: 'mainnet-mysten-relay',
    network: 'mainnet',
    role: 'relay',
    url: 'https://upload-relay.mainnet.walrus.space',
    operator: 'Mysten Labs',
    weight: 1.0,
  },
  {
    id: 'mainnet-staketab-pub',
    network: 'mainnet',
    role: 'publisher',
    url: 'https://walrus-mainnet-publisher-1.staketab.org',
    operator: 'Staketab',
    weight: 0.9,
  },
] as const;

export interface OfficialDeepBookPool {
  readonly poolKey: string;
  readonly baseSymbol: string;
  readonly quoteSymbol: string;
  readonly baseType: string;
  readonly quoteType: string;
  readonly baseDecimals: number;
  readonly quoteDecimals: number;
  readonly tickSize: number;
  readonly lotSize: number;
  readonly minSize: number;
}

export const DEEPBOOK_POOLS: readonly OfficialDeepBookPool[] = [
  {
    poolKey: 'LOFI_SUI',
    baseSymbol: 'LOFI',
    quoteSymbol: 'SUI',
    baseType: LOFI_COIN_TYPE,
    quoteType: SUI_COIN_TYPE,
    baseDecimals: 9,
    quoteDecimals: 9,
    tickSize: 0.00001,
    lotSize: 10,
    minSize: 100,
  },
  {
    poolKey: 'DEEP_SUI',
    baseSymbol: 'DEEP',
    quoteSymbol: 'SUI',
    baseType: DEEP_MAINNET_TYPE,
    quoteType: SUI_COIN_TYPE,
    baseDecimals: 6,
    quoteDecimals: 9,
    tickSize: 0.00001,
    lotSize: 10,
    minSize: 100,
  },
  {
    poolKey: 'SUI_USDC',
    baseSymbol: 'SUI',
    quoteSymbol: 'USDC',
    baseType: SUI_COIN_TYPE,
    quoteType: USDC_MAINNET_TYPE,
    baseDecimals: 9,
    quoteDecimals: 6,
    tickSize: 0.0001,
    lotSize: 0.1,
    minSize: 1,
  },
] as const;

export interface FoundationWellAnchor {
  readonly id: string;
  readonly country: string;
  readonly region: string;
  readonly lat: number;
  readonly lon: number;
  readonly facilities: number;
  readonly dailyLiters: number;
  readonly residentsServed: number;
  readonly solarPowered: boolean;
  readonly status: 'operational' | 'expanding' | 'education';
  readonly summary: string;
}

export const FOUNDATION_BENCHMARKS = {
  totalRaisedUsd: 230_000,
  livesImpacted: 25_000,
  solarFacilities: 6,
  totalDailyLiters: 65_000,
  totalWellsBuilt: 12,
  waterSplitMinBps: 100,
  waterSplitMaxBps: 500,
  waterSplitDefaultBps: 200,
} as const;

export const FOUNDATION_SITES: readonly FoundationWellAnchor[] = [
  {
    id: 'pk-thar',
    country: 'Pakistan',
    region: 'Tharparkar Solar Water Hub',
    lat: 24.8777,
    lon: 69.8006,
    facilities: 4,
    dailyLiters: 38_000,
    residentsServed: 11_400,
    solarPowered: true,
    status: 'operational',
    summary: 'Primary solar borehole array with dual stainless filtration tanks, UV sterilization, and gravity tap stands.',
  },
  {
    id: 'ng-kano',
    country: 'Nigeria',
    region: 'Kano Community Boreholes',
    lat: 12.0022,
    lon: 8.592,
    facilities: 3,
    dailyLiters: 11_500,
    residentsServed: 5_200,
    solarPowered: true,
    status: 'operational',
    summary: 'Solar-assisted hand-pump replacement wells serving peri-urban schools and maternal clinics.',
  },
  {
    id: 'gh-tamale',
    country: 'Ghana',
    region: 'Northern Region Clean Well Cluster',
    lat: 9.4034,
    lon: -0.8424,
    facilities: 2,
    dailyLiters: 7_500,
    residentsServed: 3_600,
    solarPowered: true,
    status: 'operational',
    summary: 'Elevated clean water storage supplying rural farming cooperatives with gravity-fed brass taps.',
  },
  {
    id: 'ne-maradi',
    country: 'Niger',
    region: 'Maradi Arid Relief Wells',
    lat: 13.5,
    lon: 7.1017,
    facilities: 2,
    dailyLiters: 6_000,
    residentsServed: 3_100,
    solarPowered: false,
    status: 'expanding',
    summary: 'Deep-aquifer reinforced wells engineered for drought resilience and community maintenance training.',
  },
  {
    id: 'pr-sanjuan',
    country: 'Puerto Rico',
    region: 'Blockchain & Water Resilience Hub',
    lat: 18.4655,
    lon: -66.1057,
    facilities: 1,
    dailyLiters: 2_000,
    residentsServed: 1_700,
    solarPowered: true,
    status: 'education',
    summary: 'Spanish-language blockchain education program paired with emergency solar filtration resilience.',
  },
] as const;

export const MYSTIC_YETI_TIERS = ['Tier 1', 'Tier 2', 'Tier 3', 'Tier 4', 'Mystic Yeti'] as const;
export type MysticYetiTier = (typeof MYSTIC_YETI_TIERS)[number];

export const MYSTIC_YETI_TIER_WEIGHTS: Record<
  MysticYetiTier,
  { count: number; sharePct: number; xpMultiplier: number; accent: string; description: string }
> = {
  'Tier 1': {
    count: 2127,
    sharePct: 38.29,
    xpMultiplier: 1.0,
    accent: '#38BDF8',
    description: 'Core Mystic Yetis with classic white spiky fur & crisp face pads.',
  },
  'Tier 2': {
    count: 1875,
    sharePct: 33.75,
    xpMultiplier: 1.4,
    accent: '#2DD4BF',
    description: 'Distinctive eyes, outfits, and seasonal headgear pairings.',
  },
  'Tier 3': {
    count: 1000,
    sharePct: 18.0,
    xpMultiplier: 2.0,
    accent: '#60A5FA',
    description: 'Rare aura backgrounds, iconic mouths & cross-ecosystem accessories.',
  },
  'Tier 4': {
    count: 346,
    sharePct: 6.23,
    xpMultiplier: 3.0,
    accent: '#818CF8',
    description: 'Elite trait synergy such as Glitch, Water, Flame & rare masks.',
  },
  'Mystic Yeti': {
    count: 207,
    sharePct: 3.73,
    xpMultiplier: 5.0,
    accent: '#F59E0B',
    description: 'Hand-crafted 1/1 custom characters (0.02% each on TradePort).',
  },
};

export const YETI_PASS_LORE_RANKS = ['Initiated', 'Scout', 'Guardian', 'Legend', 'Mythic'] as const;
export type YetiPassLoreRank = (typeof YETI_PASS_LORE_RANKS)[number];

export const YETI_ARCHETYPE_IDS = [
  'classic_dp',
  'liquid_water',
  'volcanic_inferno',
  'obsidian_magma',
  'glitch_snowboard',
  'cryo_crystal',
  'gold_outline',
  'xray_spectral',
  'royal_sovereign',
  'mariner_deep',
  'nightcrawler',
  'paladin_gold',
] as const;
export type YetiArchetypeId = (typeof YETI_ARCHETYPE_IDS)[number];

export const YETI_FACE_PAD_IDS = ['blue', 'pink', 'purple', 'cyan', 'crimson', 'obsidian', 'gold'] as const;
export type YetiFacePadId = (typeof YETI_FACE_PAD_IDS)[number];

export const YETI_FACE_PAD_HEX: Record<YetiFacePadId, { label: string; hex: string; lipHex: string; sharePct: number }> = {
  blue: { label: 'Blue', hex: '#4D7EAF', lipHex: '#6393C4', sharePct: 31.34 },
  pink: { label: 'Pink', hex: '#D978A4', lipHex: '#EC93BB', sharePct: 31.86 },
  purple: { label: 'Purple', hex: '#8868C4', lipHex: '#A184D9', sharePct: 32.1 },
  cyan: { label: 'Cryo Cyan', hex: '#28A8C8', lipHex: '#4EC2DE', sharePct: 1.8 },
  crimson: { label: 'Magma Red', hex: '#B93E3B', lipHex: '#D85A56', sharePct: 1.2 },
  obsidian: { label: 'Void Slate', hex: '#1A2330', lipHex: '#2F3E52', sharePct: 0.9 },
  gold: { label: 'Solar Gold', hex: '#CFA032', lipHex: '#E8BC52', sharePct: 0.8 },
};

export const YETI_MOUTH_TRAITS = ['diamond_grillz', 'smirk_chill', 'ice_breath', 'zipper', 'bone_mouth'] as const;
export type YetiMouthTrait = (typeof YETI_MOUTH_TRAITS)[number];

export const YETI_EYE_TRAITS = ['chill_oval', 'snow_goggles', 'third_eye', 'matrix_shades', 'energy_scouter', 'cosmic_glow'] as const;
export type YetiEyeTrait = (typeof YETI_EYE_TRAITS)[number];

export const YETI_HEADGEAR_TRAITS = [
  'horns_only',
  'crown_frost',
  'diving_helm',
  'faceted_mask',
  'headphones_vibe',
  'paladin_helm',
  'none',
] as const;
export type YetiHeadGearTrait = (typeof YETI_HEADGEAR_TRAITS)[number];

export const YETI_BACK_TRAITS = [
  'none',
  'lofi_snowboard',
  'royal_cape',
  'walrus_tee',
  'aurora_wings',
  'solar_vest',
  'iced_sui_chain',
  'sui_tea_mug',
  'cryo_staff',
] as const;
export type YetiBackTrait = (typeof YETI_BACK_TRAITS)[number];

export const YETI_AURA_TRAITS = [
  'none',
  'aurora_borealis',
  'frozen_mandala',
  'blue_flames',
  'green_candles',
  'crescent_moon',
  'sunburst_gold',
] as const;
export type YetiAuraTrait = (typeof YETI_AURA_TRAITS)[number];

export const YETI_RENDER_STYLES = ['comic_cel', 'pbr'] as const;
export type YetiRenderStyle = (typeof YETI_RENDER_STYLES)[number];

export const YETI_ANIMATION_ACTIONS = [
  'idle_breathe',
  'grillz_flex',
  'vibe_coder_lean',
  'snowboard_stance',
  'meditate_think',
  'shield_alert',
  'celebrate_water',
  'strike_combo',
] as const;
export type YetiAnimationAction = (typeof YETI_ANIMATION_ACTIONS)[number];

export interface YetiLoadoutState {
  archetypeId: YetiArchetypeId;
  facePad: YetiFacePadId;
  mouth: YetiMouthTrait;
  eyes: YetiEyeTrait;
  headGear: YetiHeadGearTrait;
  backGear: YetiBackTrait;
  aura: YetiAuraTrait;
  renderStyle: YetiRenderStyle;
  action: YetiAnimationAction;
  editionLabel?: string;
}

export interface YetiArchetypeSpec {
  readonly id: YetiArchetypeId;
  readonly name: string;
  readonly inspirationTag: string;
  readonly tier: MysticYetiTier;
  readonly furHex: string;
  readonly accentHex: string;
  readonly outlineHex: string;
  readonly defaultFacePad: YetiFacePadId;
  readonly defaultMouth: YetiMouthTrait;
  readonly defaultEyes: YetiEyeTrait;
  readonly defaultHeadGear: YetiHeadGearTrait;
  readonly defaultBackGear: YetiBackTrait;
  readonly defaultAura: YetiAuraTrait;
  readonly defaultAction: YetiAnimationAction;
  readonly shaderMode: number;
  readonly bossUnlockedByDefault: boolean;
  readonly summary: string;
  readonly stats: { stamina: number; speed: number; intelligence: number };
}

export const YETI_ARCHETYPES: readonly YetiArchetypeSpec[] = [
  {
    id: 'classic_dp',
    name: 'Classic DP Grillz',
    inspirationTag: '@lofitheyeti Official DP',
    tier: 'Tier 1',
    furHex: '#F5F9FF',
    accentHex: '#4D7EAF',
    outlineHex: '#0A1019',
    defaultFacePad: 'blue',
    defaultMouth: 'diamond_grillz',
    defaultEyes: 'chill_oval',
    defaultHeadGear: 'horns_only',
    defaultBackGear: 'none',
    defaultAura: 'none',
    defaultAction: 'grillz_flex',
    shaderMode: 0,
    bossUnlockedByDefault: true,
    summary: 'Pure spiky white fur, steel-blue face pad, heavy-lidded chill eyes & rainbow diamond grillz.',
    stats: { stamina: 99.9, speed: 99.9, intelligence: 99.9 },
  },
  {
    id: 'liquid_water',
    name: 'Liquid Water',
    inspirationTag: 'Mystic #17 Tribute',
    tier: 'Mystic Yeti',
    furHex: '#59C8F5',
    accentHex: '#2DD4BF',
    outlineHex: '#082032',
    defaultFacePad: 'cyan',
    defaultMouth: 'smirk_chill',
    defaultEyes: 'cosmic_glow',
    defaultHeadGear: 'horns_only',
    defaultBackGear: 'iced_sui_chain',
    defaultAura: 'aurora_borealis',
    defaultAction: 'celebrate_water',
    shaderMode: 1,
    bossUnlockedByDefault: true,
    summary: 'Translucent splashing cryo-water fur with animated caustic ripples & iced Sui-drop pendant.',
    stats: { stamina: 96, speed: 98, intelligence: 94 },
  },
  {
    id: 'volcanic_inferno',
    name: 'Volcanic Inferno',
    inspirationTag: 'Mystic #3930 + X Post',
    tier: 'Mystic Yeti',
    furHex: '#F97316',
    accentHex: '#FBBF24',
    outlineHex: '#3B0E04',
    defaultFacePad: 'gold',
    defaultMouth: 'smirk_chill',
    defaultEyes: 'cosmic_glow',
    defaultHeadGear: 'horns_only',
    defaultBackGear: 'none',
    defaultAura: 'blue_flames',
    defaultAction: 'strike_combo',
    shaderMode: 2,
    bossUnlockedByDefault: true,
    summary: 'Blazing orange-gold living flame body with rising ember sparks and jagged fire crown.',
    stats: { stamina: 94, speed: 95, intelligence: 88 },
  },
  {
    id: 'obsidian_magma',
    name: 'Obsidian Magma',
    inspirationTag: 'Mystic #1630 Tribute',
    tier: 'Mystic Yeti',
    furHex: '#181C24',
    accentHex: '#EF4444',
    outlineHex: '#05070B',
    defaultFacePad: 'crimson',
    defaultMouth: 'diamond_grillz',
    defaultEyes: 'energy_scouter',
    defaultHeadGear: 'horns_only',
    defaultBackGear: 'none',
    defaultAura: 'blue_flames',
    defaultAction: 'shield_alert',
    shaderMode: 3,
    bossUnlockedByDefault: true,
    summary: 'Cracked dark charcoal obsidian plates pulsing with molten volcanic voronoi veins.',
    stats: { stamina: 99, speed: 89, intelligence: 92 },
  },
  {
    id: 'glitch_snowboard',
    name: 'Glitch Snowboard',
    inspirationTag: 'Tier 4 #3565 + X Post',
    tier: 'Tier 4',
    furHex: '#11151E',
    accentHex: '#38BDF8',
    outlineHex: '#05070B',
    defaultFacePad: 'cyan',
    defaultMouth: 'zipper',
    defaultEyes: 'matrix_shades',
    defaultHeadGear: 'faceted_mask',
    defaultBackGear: 'lofi_snowboard',
    defaultAura: 'green_candles',
    defaultAction: 'snowboard_stance',
    shaderMode: 4,
    bossUnlockedByDefault: true,
    summary: 'Pitch-black shaggy fur fractured by RGB pixel-glitch blocks & strapped Lofi Snowboard.',
    stats: { stamina: 92, speed: 100, intelligence: 96 },
  },
  {
    id: 'cryo_crystal',
    name: 'Cryo Crystal',
    inspirationTag: 'Mystic #2384 Tribute',
    tier: 'Mystic Yeti',
    furHex: '#BAE6FD',
    accentHex: '#7DD3FC',
    outlineHex: '#0C2D48',
    defaultFacePad: 'blue',
    defaultMouth: 'ice_breath',
    defaultEyes: 'chill_oval',
    defaultHeadGear: 'crown_frost',
    defaultBackGear: 'cryo_staff',
    defaultAura: 'frozen_mandala',
    defaultAction: 'meditate_think',
    shaderMode: 5,
    bossUnlockedByDefault: true,
    summary: 'Faceted glacial ice form with Beer-Lambert internal frost fractures & hovering shards.',
    stats: { stamina: 95, speed: 87, intelligence: 99 },
  },
  {
    id: 'gold_outline',
    name: 'Gold Outline Void',
    inspirationTag: 'Mystic #3545 Tribute',
    tier: 'Mystic Yeti',
    furHex: '#05070B',
    accentHex: '#F59E0B',
    outlineHex: '#F59E0B',
    defaultFacePad: 'obsidian',
    defaultMouth: 'smirk_chill',
    defaultEyes: 'cosmic_glow',
    defaultHeadGear: 'horns_only',
    defaultBackGear: 'none',
    defaultAura: 'sunburst_gold',
    defaultAction: 'vibe_coder_lean',
    shaderMode: 6,
    bossUnlockedByDefault: true,
    summary: 'Pure void silhouette edged in razor-crisp metallic gold Fresnel rim light.',
    stats: { stamina: 99.9, speed: 97, intelligence: 100 },
  },
  {
    id: 'xray_spectral',
    name: 'X-Ray Spectral',
    inspirationTag: 'Mystic #3080 Tribute',
    tier: 'Mystic Yeti',
    furHex: '#38BDF8',
    accentHex: '#A5F3FC',
    outlineHex: '#0A2540',
    defaultFacePad: 'cyan',
    defaultMouth: 'bone_mouth',
    defaultEyes: 'cosmic_glow',
    defaultHeadGear: 'none',
    defaultBackGear: 'none',
    defaultAura: 'frozen_mandala',
    defaultAction: 'meditate_think',
    shaderMode: 7,
    bossUnlockedByDefault: true,
    summary: 'Translucent cyan X-ray shell revealing the sculpted internal skull, spine & ribcage.',
    stats: { stamina: 88, speed: 94, intelligence: 100 },
  },
  {
    id: 'royal_sovereign',
    name: 'Royal Sovereign',
    inspirationTag: 'Mystic #3569 Tribute',
    tier: 'Mystic Yeti',
    furHex: '#EEF3F9',
    accentHex: '#F59E0B',
    outlineHex: '#18141E',
    defaultFacePad: 'blue',
    defaultMouth: 'smirk_chill',
    defaultEyes: 'chill_oval',
    defaultHeadGear: 'crown_frost',
    defaultBackGear: 'royal_cape',
    defaultAura: 'sunburst_gold',
    defaultAction: 'idle_breathe',
    shaderMode: 0,
    bossUnlockedByDefault: true,
    summary: 'Silver-white fur, jeweled gold crown, crimson ermine cape & steaming SUI TEA mug.',
    stats: { stamina: 97, speed: 90, intelligence: 97 },
  },
  {
    id: 'mariner_deep',
    name: 'Deep-Sea Mariner',
    inspirationTag: 'Mystic #282 Tribute',
    tier: 'Mystic Yeti',
    furHex: '#2C7A8C',
    accentHex: '#CFA24B',
    outlineHex: '#071F26',
    defaultFacePad: 'cyan',
    defaultMouth: 'smirk_chill',
    defaultEyes: 'snow_goggles',
    defaultHeadGear: 'diving_helm',
    defaultBackGear: 'none',
    defaultAura: 'aurora_borealis',
    defaultAction: 'idle_breathe',
    shaderMode: 1,
    bossUnlockedByDefault: true,
    summary: 'Vintage brass diving helm & deep ocean teal coat protecting clean-water wells.',
    stats: { stamina: 98, speed: 84, intelligence: 93 },
  },
  {
    id: 'nightcrawler',
    name: 'Nightcrawler',
    inspirationTag: 'Mystic #2216 Tribute',
    tier: 'Mystic Yeti',
    furHex: '#1B2542',
    accentHex: '#38BDF8',
    outlineHex: '#050912',
    defaultFacePad: 'purple',
    defaultMouth: 'zipper',
    defaultEyes: 'third_eye',
    defaultHeadGear: 'horns_only',
    defaultBackGear: 'aurora_wings',
    defaultAura: 'crescent_moon',
    defaultAction: 'shield_alert',
    shaderMode: 0,
    bossUnlockedByDefault: true,
    summary: 'Midnight indigo shadow-split fur with crescent moon halo & glowing cyan horns.',
    stats: { stamina: 93, speed: 99, intelligence: 95 },
  },
  {
    id: 'paladin_gold',
    name: 'Paladin Gold',
    inspirationTag: 'Mystic #4796 Tribute',
    tier: 'Mystic Yeti',
    furHex: '#FAF6EE',
    accentHex: '#F59E0B',
    outlineHex: '#291D06',
    defaultFacePad: 'gold',
    defaultMouth: 'smirk_chill',
    defaultEyes: 'chill_oval',
    defaultHeadGear: 'paladin_helm',
    defaultBackGear: 'solar_vest',
    defaultAura: 'sunburst_gold',
    defaultAction: 'celebrate_water',
    shaderMode: 0,
    bossUnlockedByDefault: true,
    summary: 'Winged gold paladin helm, solar armor trim & radiant clean-energy sunburst.',
    stats: { stamina: 100, speed: 91, intelligence: 96 },
  },
] as const;

export const DEFAULT_YETI_LOADOUT: YetiLoadoutState = {
  archetypeId: 'classic_dp',
  facePad: 'blue',
  mouth: 'diamond_grillz',
  eyes: 'chill_oval',
  headGear: 'horns_only',
  backGear: 'none',
  aura: 'none',
  renderStyle: 'comic_cel',
  action: 'grillz_flex',
  editionLabel: 'CLASSIC DP',
};

export interface BuilderCardPreset {
  readonly id:
    | 'vibe_coder'
    | 'tenx_engineer'
    | 'ai_whisperer'
    | 'last_minute_shipper'
    | 'pq_guardian'
    | 'rug_hunter'
    | 'clean_water_hero';
  readonly title: string;
  readonly tag: string;
  readonly borderHex: string;
  readonly bgHex: string;
  readonly statA: { label: string; defaultValue: number };
  readonly statB: { label: string; defaultValue: number };
  readonly recommendedAction: YetiAnimationAction;
  readonly recommendedArchetype: YetiArchetypeId;
  readonly recommendedHeadGear: YetiHeadGearTrait;
}

export const BUILDER_CARD_PRESETS: readonly BuilderCardPreset[] = [
  {
    id: 'vibe_coder',
    title: 'The Vibe Coder',
    tag: 'CLAY',
    borderHex: '#4D7EAF',
    bgHex: '#8EAED4',
    statA: { label: 'CREATIVITY', defaultValue: 99 },
    statB: { label: 'DEBUGGING', defaultValue: 12 },
    recommendedAction: 'vibe_coder_lean',
    recommendedArchetype: 'classic_dp',
    recommendedHeadGear: 'headphones_vibe',
  },
  {
    id: 'tenx_engineer',
    title: 'The 10x Engineer',
    tag: 'CLAY',
    borderHex: '#D97706',
    bgHex: '#EA580C',
    statA: { label: 'SPEED', defaultValue: 100 },
    statB: { label: 'SLEEP', defaultValue: 0 },
    recommendedAction: 'strike_combo',
    recommendedArchetype: 'gold_outline',
    recommendedHeadGear: 'horns_only',
  },
  {
    id: 'ai_whisperer',
    title: 'The AI Whisperer',
    tag: 'CLAY',
    borderHex: '#15803D',
    bgHex: '#16A34A',
    statA: { label: 'PROMPTS', defaultValue: 99 },
    statB: { label: 'PATIENCE', defaultValue: 4 },
    recommendedAction: 'meditate_think',
    recommendedArchetype: 'xray_spectral',
    recommendedHeadGear: 'none',
  },
  {
    id: 'last_minute_shipper',
    title: 'The Last Minute Shipper',
    tag: 'CLAY',
    borderHex: '#B91C1C',
    bgHex: '#DC2626',
    statA: { label: 'PRESSURE', defaultValue: 100 },
    statB: { label: 'PLANNING', defaultValue: 2 },
    recommendedAction: 'snowboard_stance',
    recommendedArchetype: 'volcanic_inferno',
    recommendedHeadGear: 'horns_only',
  },
  {
    id: 'pq_guardian',
    title: 'The PQ Guardian',
    tag: 'AEGIS',
    borderHex: '#0284C7',
    bgHex: '#0E3A5C',
    statA: { label: 'ML-DSA-65', defaultValue: 100 },
    statB: { label: 'EXPOSURE', defaultValue: 14 },
    recommendedAction: 'shield_alert',
    recommendedArchetype: 'cryo_crystal',
    recommendedHeadGear: 'crown_frost',
  },
  {
    id: 'rug_hunter',
    title: 'The Rug Hunter',
    tag: 'SHIELD',
    borderHex: '#E11D48',
    bgHex: '#3A111A',
    statA: { label: 'VETOS', defaultValue: 98 },
    statB: { label: 'MERCY', defaultValue: 0 },
    recommendedAction: 'shield_alert',
    recommendedArchetype: 'obsidian_magma',
    recommendedHeadGear: 'faceted_mask',
  },
  {
    id: 'clean_water_hero',
    title: 'The Clean-Water Hero',
    tag: 'WELL',
    borderHex: '#0D9488',
    bgHex: '#0E4A4B',
    statA: { label: 'LITERS', defaultValue: 99 },
    statB: { label: 'SOLAR', defaultValue: 100 },
    recommendedAction: 'celebrate_water',
    recommendedArchetype: 'liquid_water',
    recommendedHeadGear: 'diving_helm',
  },
] as const;

export const MYSTIC_SAMPLE_PRESETS: ReadonlyArray<{
  edition: number;
  label: string;
  tier: MysticYetiTier;
  archetypeId: YetiArchetypeId;
  note: string;
}> = [
  { edition: 17, label: 'Mystic #17 — Liquid Water', tier: 'Mystic Yeti', archetypeId: 'liquid_water', note: 'Rank #1 custom water yeti' },
  { edition: 282, label: 'Mystic #282 — Deep-Sea Mariner', tier: 'Mystic Yeti', archetypeId: 'mariner_deep', note: 'Vintage brass diving helm 1/1' },
  { edition: 1630, label: 'Mystic #1630 — Obsidian Magma', tier: 'Mystic Yeti', archetypeId: 'obsidian_magma', note: 'Cracked molten magma 1/1' },
  { edition: 2216, label: 'Mystic #2216 — Nightcrawler', tier: 'Mystic Yeti', archetypeId: 'nightcrawler', note: 'Shadow-split moon guardian 1/1' },
  { edition: 2384, label: 'Mystic #2384 — Cryo Crystal', tier: 'Mystic Yeti', archetypeId: 'cryo_crystal', note: 'Refracting glacial ice 1/1' },
  { edition: 3080, label: 'Mystic #3080 — X-Ray Spectral', tier: 'Mystic Yeti', archetypeId: 'xray_spectral', note: 'Translucent skull & ribcage 1/1' },
  { edition: 3545, label: 'Mystic #3545 — Gold Outline Void', tier: 'Mystic Yeti', archetypeId: 'gold_outline', note: 'Void interior w/ gold rim 1/1' },
  { edition: 3565, label: 'Tier 4 #3565 — Glitch Snowboard', tier: 'Tier 4', archetypeId: 'glitch_snowboard', note: 'RGB glitch + Lofi snowboard' },
  { edition: 3569, label: 'Mystic #3569 — Royal Sovereign', tier: 'Mystic Yeti', archetypeId: 'royal_sovereign', note: 'Crown + cape + SUI TEA mug 1/1' },
  { edition: 3930, label: 'Mystic #3930 — Volcanic Inferno', tier: 'Mystic Yeti', archetypeId: 'volcanic_inferno', note: 'Living solar flame yeti 1/1' },
  { edition: 4796, label: 'Mystic #4796 — Paladin Gold', tier: 'Mystic Yeti', archetypeId: 'paladin_gold', note: 'Winged gold helm 1/1' },
] as const;

export function getArchetypeSpec(id: YetiArchetypeId): YetiArchetypeSpec {
  return YETI_ARCHETYPES.find((a) => a.id === id) ?? YETI_ARCHETYPES[0]!;
}

export const CITADEL_PALETTE = {
  abyssalSlate: '#05090F',
  smokedAcrylic: 'rgba(11, 18, 29, 0.74)',
  hairlineBorder: 'rgba(186, 220, 255, 0.14)',
  glacialPorcelain: '#EDF4FC',
  telemetrySlate: '#7B95B5',
  iceCobalt: '#38BDF8',
  cleanAqua: '#2DD4BF',
  mysticGold: '#F59E0B',
  riskRose: '#F43F5E',
} as const;

export const CITADEL_DISTRICTS = [
  'sanctuary',
  'squad',
  'walrus',
  'vault',
  'deepbook',
  'shield',
  'wellspring',
  'flurry',
  'trials',
  'sdk',
  'ops',
  'info',
] as const;
export type CitadelDistrictId = (typeof CITADEL_DISTRICTS)[number];

export const SQUAD_AGENT_IDS = ['glacier', 'sentinel', 'router', 'archivist', 'ripple'] as const;
export type SquadAgentId = (typeof SQUAD_AGENT_IDS)[number];

export interface SquadAgentSpec {
  readonly id: SquadAgentId;
  readonly codename: string;
  readonly role: string;
  readonly colorHex: string;
  readonly badge: string;
  readonly motto: string;
  readonly canVeto: boolean;
  readonly homeAngleDeg: number;
  readonly archetypeId: YetiArchetypeId;
  readonly cardTitle: string;
  readonly statLabel: string;
  readonly statValue: string;
}

export const SQUAD_AGENTS: readonly SquadAgentSpec[] = [
  {
    id: 'glacier',
    codename: 'GLACIER',
    role: 'Lead Coordinator',
    colorHex: '#38BDF8',
    badge: 'LEAD',
    motto: 'Splits your mission into parallel lanes and calls the final verdict.',
    canVeto: false,
    homeAngleDeg: 270,
    archetypeId: 'classic_dp',
    cardTitle: 'The Vibe Lead',
    statLabel: 'DISPATCH',
    statValue: '99.9',
  },
  {
    id: 'sentinel',
    codename: 'SENTINEL',
    role: 'Rug Hunter',
    colorHex: '#F43F5E',
    badge: 'VETO',
    motto: 'Audits Move caps, whale clusters, and phishing lures — blocks unsafe swaps.',
    canVeto: true,
    homeAngleDeg: 342,
    archetypeId: 'obsidian_magma',
    cardTitle: 'The Rug Hunter',
    statLabel: 'VETO POWER',
    statValue: 'MAX',
  },
  {
    id: 'router',
    codename: 'ROUTER',
    role: 'Liquidity Scout',
    colorHex: '#F59E0B',
    badge: 'DEFI',
    motto: 'Benchmarks DeepBook v3 vs DEX routes, slippage, dust swaps & duel EV.',
    canVeto: false,
    homeAngleDeg: 54,
    archetypeId: 'gold_outline',
    cardTitle: 'The 10x Router',
    statLabel: 'SPEED',
    statValue: '100',
  },
  {
    id: 'archivist',
    codename: 'ARCHIVIST',
    role: 'Proof Keeper',
    colorHex: '#EDF4FC',
    badge: 'PROOF',
    motto: 'Hashes evidence, checks GF(256) durability & pins Mission Crystals to Walrus.',
    canVeto: false,
    homeAngleDeg: 126,
    archetypeId: 'xray_spectral',
    cardTitle: 'The PQ Keeper',
    statLabel: 'ML-DSA-65',
    statValue: 'FIPS',
  },
  {
    id: 'ripple',
    codename: 'RIPPLE',
    role: 'Impact & Creator',
    colorHex: '#2DD4BF',
    badge: 'WATER',
    motto: 'Converts fees into clean-water liters and frames shareable 4K Flurry cards.',
    canVeto: false,
    homeAngleDeg: 198,
    archetypeId: 'liquid_water',
    cardTitle: 'The Clean-Water Hero',
    statLabel: 'WELLS',
    statValue: '65K/D',
  },
] as const;

export type SquadMissionPresetId =
  | 'check_before_ape'
  | 'quantum_audit'
  | 'red_team'
  | 'glow_up_wallet'
  | 'make_me_viral'
  | 'coach_my_duel'
  | 'custom';

export type NetworkMode = 'mainnet' | 'testnet' | 'sandbox';
export type DataOriginBadge =
  | 'LIVE_MAINNET'
  | 'LIVE_TESTNET'
  | 'CLIENT_REAL_CRYPTO'
  | 'LOCAL_SANDBOX'
  | 'SIMULATED_RED_TEAM';
export type PqcPosture = 'classical' | 'hybrid_mldsa65' | 'cold_slhdsa';

export interface ThreatCrystalRecord {
  readonly id: string;
  readonly walrusBlobId: string;
  readonly packageId: string;
  readonly family: 'denycap_freeze' | 'mint_trap' | 'homoglyph_bait' | 'whale_cluster' | 'drain_ptb' | 'prompt_injection';
  readonly severity: 'low' | 'medium' | 'high' | 'critical';
  readonly title: string;
  readonly evidenceSummary: string;
  readonly deterministicProof: boolean;
  readonly parentBlobId?: string;
  readonly sha256Hex: string;
  readonly mlDsaSigB64?: string;
  readonly signerPubKeyB64?: string;
  readonly verified: boolean;
  readonly disputeVotes?: number;
  readonly quarantined?: boolean;
  readonly network: NetworkMode;
  readonly createdAtMs: number;
}

export type SquadAgentStatus = 'waiting' | 'working' | 'needs_you' | 'veto' | 'verified';

export interface SquadPost {
  readonly id: string;
  readonly stepIndex: number;
  readonly from: SquadAgentId;
  readonly to: SquadAgentId | 'all' | 'user';
  readonly kind: 'dispatch' | 'finding' | 'challenge' | 'veto' | 'proof' | 'verdict';
  readonly status: SquadAgentStatus;
  readonly headline: string;
  readonly summarySimple: string;
  readonly summaryPro: string;
  readonly toolName: string;
  readonly durationMs: number;
  readonly xmlWrapped: boolean;
  readonly evidence?: ReadonlyArray<{ label: string; value: string; tone?: 'ice' | 'aqua' | 'gold' | 'rose' }>;
  readonly timestampMs: number;
  readonly prevHashHex?: string;
  readonly postHashHex?: string;
  readonly sigAlg?: 'ML-DSA-65';
  readonly signatureB64?: string;
  readonly pubKeyB64?: string;
}

export interface SquadMissionResult {
  readonly missionId: string;
  readonly preset: SquadMissionPresetId;
  readonly title: string;
  readonly targetLabel: string;
  readonly verdict: 'SAFE' | 'CAUTION' | 'AVOID' | 'READY';
  readonly vetoed: boolean;
  readonly vetoReason?: string;
  readonly summarySimple: string;
  readonly summaryPro: string;
  readonly posts: readonly SquadPost[];
  readonly dagSha256: string;
  readonly walrusBlobId: string;
  readonly recommendedAction?: {
    label: string;
    district: CitadelDistrictId;
    kind: 'open_firewall' | 'pin_walrus' | 'open_flurry' | 'open_trials' | 'open_wellspring';
  };
  readonly source: 'fastapi_live' | 'deterministic_local' | 'mainnet_live' | 'testnet_live';
  readonly dataOrigin?: DataOriginBadge;
  readonly chainAlgorithm?: 'ML-DSA-65';
  readonly agentPubKeyB64?: string;
  readonly integrityValid?: boolean;
}

export interface YetiEquippedProps {
  crown: boolean;
  walrusHelm: boolean;
  cryoStaff: boolean;
  solarVest: boolean;
  auroraWings: boolean;
}

export interface DemoPersona {
  readonly id: 'explorer' | 'collector' | 'quant';
  readonly label: string;
  readonly roleSummary: string;
  readonly address: string;
  readonly suins: string;
  readonly lofiBalance: number;
  readonly suiBalance: number;
  readonly mysticCount: number;
  readonly donatedSui: number;
  readonly recommendedDistrict: CitadelDistrictId;
  readonly mode: 'simple' | 'pro';
}

export const DEMO_PERSONAS: readonly DemoPersona[] = [
  {
    id: 'explorer',
    label: 'Arctic Visitor',
    roleSummary: 'Zero-wallet newcomer exploring clean water wells, Walrus crystals & AI guide',
    address: '0x000000000000000000000000000000000000000000000000000000000000d330',
    suins: 'guest-yeti.sui',
    lofiBalance: 25_000,
    suiBalance: 42.5,
    mysticCount: 0,
    donatedSui: 12,
    recommendedDistrict: 'wellspring',
    mode: 'simple',
  },
  {
    id: 'collector',
    label: 'Mystic Holder',
    roleSummary: 'Collector holding Tier 1–4 & 1/1 Mystic Yetis unlocking YetiPass XP & Flurry Cards',
    address: '0x000000000000000000000000000000000000000000000000000000000000c011',
    suins: 'glacier-sage.sui',
    lofiBalance: 480_000,
    suiBalance: 615.0,
    mysticCount: 4,
    donatedSui: 185,
    recommendedDistrict: 'vault',
    mode: 'simple',
  },
  {
    id: 'quant',
    label: 'Citadel Quant',
    roleSummary: 'Pro trader/auditor analyzing DeepBook depth canyons, Move caps & Red Stuff shards',
    address: '0x0000000000000000000000000000000000000000000000000000000000009a17',
    suins: 'deep-frost.sui',
    lofiBalance: 3_250_000,
    suiBalance: 4_820.0,
    mysticCount: 9,
    donatedSui: 1_240,
    recommendedDistrict: 'deepbook',
    mode: 'pro',
  },
] as const;

export const ALLOWED_EXTERNAL_HOSTS = [
  'graphql.mainnet.sui.io',
  'graphql.testnet.sui.io',
  'fullnode.mainnet.sui.io',
  'fullnode.testnet.sui.io',
  'sui-mainnet.mystenlabs.com',
  'sui-testnet.mystenlabs.com',
  'deepbook-indexer.mainnet.mystenlabs.com',
  'deepbook-indexer.testnet.mystenlabs.com',
  'publisher.walrus-testnet.walrus.space',
  'aggregator.walrus-testnet.walrus.space',
  'wal-publisher-testnet.staketab.org',
  'wal-aggregator-testnet.staketab.org',
  'publisher.walrus.space',
  'aggregator.walrus.space',
  'aggregator.walrus-mainnet.walrus.space',
  'wal-aggregator-mainnet.staketab.org',
  'walrus-mainnet-publisher-1.staketab.org',
  'upload-relay.mainnet.walrus.space',
  'walrus-testnet-publisher.nodes.guru',
  'walrus-testnet-aggregator.nodes.guru',
  'api-sui.cetus.zone',
  'aftermath.finance',
  'api.dexscreener.com',
  'api.tide.ad',
  'graphql.tide.ad',
  'mainnet-api.inodra.com',
  'open-api.naviprotocol.io',
] as const;

export const SUPPORTED_LOCALES = ['en', 'es', 'zh', 'ko'] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];
