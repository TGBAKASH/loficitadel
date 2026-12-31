import { LOFI_COIN_TYPE, LOFI_FOUNDATION_TREASURY, SUI_COIN_TYPE } from '@lofi-citadel/shared-types';
import { padSuiHex64 } from './protocolRegistry.js';

/**
 * Open-Source Curated Sui Entity & Supply-Classification Registry (`entityRegistry.ts`).
 *
 * Single source of truth mapping verified public Sui addresses & package IDs to explicit
 * primary supply categories, verification statuses, confidence levels, and on-chain references.
 * Zero paid API dependency — strictly verified public protocol addresses.
 */

export type KnownEntityKind =
  | 'treasury'
  | 'system'
  | 'dex'
  | 'storage'
  | 'defi'
  | 'naming'
  | 'bridge'
  | 'launchpad'
  | 'cex'
  | 'staking'
  | 'vesting'
  | 'burn';

/**
 * Explicit 12 primary supply accounting categories (mutually exclusive for supply totals).
 * Every canonical address contributes its BigInt balance to EXACTLY ONE primary category.
 */
export type SupplyCategory =
  | 'INDIVIDUAL_PUBLIC_HOLDER'
  | 'DEPLOYER_CREATOR'
  | 'TEAM_INSIDER'
  | 'DEX_LIQUIDITY_POOL'
  | 'PROTOCOL_TREASURY'
  | 'LOCKED_VESTING_CONTRACT'
  | 'CEX_CUSTODY'
  | 'BRIDGE_ESCROW'
  | 'STAKING_REWARD_CONTRACT'
  | 'BURN_DEAD_ADDRESS'
  | 'PROTOCOL_SYSTEM_CONTRACT'
  | 'UNKNOWN_UNVERIFIED';

export const ALL_SUPPLY_CATEGORIES: readonly SupplyCategory[] = [
  'INDIVIDUAL_PUBLIC_HOLDER',
  'DEPLOYER_CREATOR',
  'TEAM_INSIDER',
  'DEX_LIQUIDITY_POOL',
  'PROTOCOL_TREASURY',
  'LOCKED_VESTING_CONTRACT',
  'CEX_CUSTODY',
  'BRIDGE_ESCROW',
  'STAKING_REWARD_CONTRACT',
  'BURN_DEAD_ADDRESS',
  'PROTOCOL_SYSTEM_CONTRACT',
  'UNKNOWN_UNVERIFIED',
] as const;

export const SUPPLY_CATEGORY_LABELS: Readonly<Record<SupplyCategory, string>> = {
  INDIVIDUAL_PUBLIC_HOLDER: 'Individual / Public Holder',
  DEPLOYER_CREATOR: 'Deployer / Creator',
  TEAM_INSIDER: 'Team / Insider',
  DEX_LIQUIDITY_POOL: 'DEX Liquidity Pool',
  PROTOCOL_TREASURY: 'Protocol Treasury',
  LOCKED_VESTING_CONTRACT: 'Locked / Vesting Contract',
  CEX_CUSTODY: 'CEX Custody',
  BRIDGE_ESCROW: 'Bridge Escrow',
  STAKING_REWARD_CONTRACT: 'Staking / Reward Contract',
  BURN_DEAD_ADDRESS: 'Burn / Dead Address',
  PROTOCOL_SYSTEM_CONTRACT: 'Protocol / System Contract',
  UNKNOWN_UNVERIFIED: 'Unknown / Unverified',
};

export type VerificationStatus =
  | 'ONCHAIN_VERIFIED'
  | 'REGISTRY_VERIFIED'
  | 'PROVIDER_LABELLED'
  | 'HEURISTIC_INFERRED'
  | 'UNVERIFIED';

export type ConfidenceLevel = 'HIGH' | 'MEDIUM' | 'LOW' | 'NONE';

export type EntitySecondaryLabel =
  | 'EXCHANGE_HOT_WALLET'
  | 'EXCHANGE_COLD_WALLET'
  | 'EXCHANGE_DEPOSIT'
  | 'MULTISIG_CONTROLLED'
  | 'EOA_CONTROLLED'
  | 'IMMUTABLE_CONTRACT'
  | 'SHARED_OBJECT'
  | 'MOVE_CONTRACT'
  | 'UNLOCK_SCHEDULE_VERIFIED'
  | 'UNLOCK_SCHEDULE_UNVERIFIED'
  | 'ADMIN_WITHDRAWABLE'
  | 'TREASURY_SPENDABLE_UNVERIFIED'
  | 'DEPLOYER_FUNDED_HEURISTIC'
  | 'COORDINATED_CLUSTER_HEURISTIC'
  | 'LP_POOL_ONCHAIN_VERIFIED'
  | 'LP_POOL_REGISTRY_VERIFIED'
  | 'HAS_LP_POSITION'
  | 'HAS_LENDING_POSITION'
  | 'HAS_STAKING_POSITION'
  | 'PROVIDER_TAG_LOCKED_UNVERIFIED'
  | 'PROVIDER_TAG_LP_UNVERIFIED'
  | 'PROVIDER_TAG_BURN_UNVERIFIED'
  | 'ZERO_BALANCE_ANCHOR'
  | 'STALE_EVIDENCE'
  | 'COMMON_INFRA';

export interface KnownSuiEntity {
  readonly address: string;
  readonly label: string;
  readonly kind: KnownEntityKind;
  readonly verified: boolean;
  /** True for routers, AMMs, bridges, lending protocols, system packages, and launchpad factories. */
  readonly isCommonInfra?: boolean;
  readonly primaryCategory?: SupplyCategory;
  readonly secondaryLabels?: readonly EntitySecondaryLabel[];
  readonly evidenceSource?: string;
  readonly evidenceRef?: string;
  readonly lastVerifiedAt?: string;
  readonly explanation?: string;
  /** Optional coinType scope so coin-specific treasuries/vesting are not misapplied to unrelated coins. */
  readonly coinTypes?: readonly string[];
}

export const ZERO_BURN_ADDRESS_SUI =
  '0x0000000000000000000000000000000000000000000000000000000000000000';

export function mapEntityKindToSupplyCategory(kind: KnownEntityKind): SupplyCategory {
  switch (kind) {
    case 'treasury':
      return 'PROTOCOL_TREASURY';
    case 'dex':
    case 'system':
    case 'storage':
    case 'defi':
    case 'naming':
    case 'launchpad':
      return 'PROTOCOL_SYSTEM_CONTRACT';
    case 'bridge':
      return 'BRIDGE_ESCROW';
    case 'cex':
      return 'CEX_CUSTODY';
    case 'staking':
      return 'STAKING_REWARD_CONTRACT';
    case 'vesting':
      return 'LOCKED_VESTING_CONTRACT';
    case 'burn':
      return 'BURN_DEAD_ADDRESS';
  }
}

export const KNOWN_SUI_ENTITIES: readonly KnownSuiEntity[] = [
  {
    address: padSuiHex64('0x0000000000000000000000000000000000000000000000000000000000000001'),
    label: 'Move Stdlib',
    kind: 'system',
    verified: true,
    isCommonInfra: true,
    primaryCategory: 'PROTOCOL_SYSTEM_CONTRACT',
    secondaryLabels: ['COMMON_INFRA', 'IMMUTABLE_CONTRACT'],
    evidenceSource: 'Sui Framework Specification',
    evidenceRef: '0x0000000000000000000000000000000000000000000000000000000000000001',
    lastVerifiedAt: '2026-12-31',
    explanation: 'Canonical Sui Move standard library package address.',
  },
  {
    address: padSuiHex64(SUI_COIN_TYPE.split('::')[0]!),
    label: 'Sui Framework (0x2)',
    kind: 'system',
    verified: true,
    isCommonInfra: true,
    primaryCategory: 'PROTOCOL_SYSTEM_CONTRACT',
    secondaryLabels: ['COMMON_INFRA', 'IMMUTABLE_CONTRACT'],
    evidenceSource: 'Sui Framework Specification',
    evidenceRef: '0x0000000000000000000000000000000000000000000000000000000000000002',
    lastVerifiedAt: '2026-12-31',
    explanation: 'Canonical Sui Framework package address.',
  },
  {
    address: padSuiHex64('0x0000000000000000000000000000000000000000000000000000000000000003'),
    label: 'Sui System (0x3)',
    kind: 'system',
    verified: true,
    isCommonInfra: true,
    primaryCategory: 'PROTOCOL_SYSTEM_CONTRACT',
    secondaryLabels: ['COMMON_INFRA'],
    evidenceSource: 'Sui Framework Specification',
    evidenceRef: '0x0000000000000000000000000000000000000000000000000000000000000003',
    lastVerifiedAt: '2026-12-31',
    explanation: 'Canonical Sui System governance & staking framework address.',
  },
  {
    address: padSuiHex64('0x0000000000000000000000000000000000000000000000000000000000000006'),
    label: 'Sui Clock (0x6)',
    kind: 'system',
    verified: true,
    isCommonInfra: true,
    primaryCategory: 'PROTOCOL_SYSTEM_CONTRACT',
    secondaryLabels: ['COMMON_INFRA', 'SHARED_OBJECT'],
    evidenceSource: 'Sui Framework Specification',
    evidenceRef: '0x0000000000000000000000000000000000000000000000000000000000000006',
    lastVerifiedAt: '2026-12-31',
    explanation: 'Canonical Sui shared Clock singleton object.',
  },
  {
    address: padSuiHex64('0x000000000000000000000000000000000000000000000000000000000000000b'),
    label: 'Sui Bridge (0xb)',
    kind: 'bridge',
    verified: true,
    isCommonInfra: true,
    primaryCategory: 'BRIDGE_ESCROW',
    secondaryLabels: ['COMMON_INFRA', 'SHARED_OBJECT'],
    evidenceSource: 'Sui Native Bridge Specification',
    evidenceRef: '0x000000000000000000000000000000000000000000000000000000000000000b',
    lastVerifiedAt: '2026-12-31',
    explanation: 'Canonical Sui native bridge object holding bridged escrow state.',
  },
  {
    address: padSuiHex64(LOFI_FOUNDATION_TREASURY),
    label: 'Lofi Foundation Treasury',
    kind: 'treasury',
    verified: true,
    isCommonInfra: false,
    primaryCategory: 'PROTOCOL_TREASURY',
    secondaryLabels: ['TREASURY_SPENDABLE_UNVERIFIED'],
    coinTypes: [LOFI_COIN_TYPE],
    evidenceSource: 'GLACIER Project Registry (shared-types LOFI_FOUNDATION_TREASURY)',
    evidenceRef: padSuiHex64(LOFI_FOUNDATION_TREASURY),
    lastVerifiedAt: '2026-12-31',
    explanation: 'Curated Lofi Foundation treasury address for $LOFI. Spending authority/multisig policy must still be reviewed separately on-chain.',
  },
  {
    address: padSuiHex64('0x1eabed72c53feb3805120a081dc15963c204dc8d091542592abaf7a35689b2fb'),
    label: 'Cetus CLMM Core',
    kind: 'dex',
    verified: true,
    isCommonInfra: true,
    primaryCategory: 'PROTOCOL_SYSTEM_CONTRACT',
    secondaryLabels: ['COMMON_INFRA'],
    evidenceSource: 'Cetus Protocol Official Deployment',
    evidenceRef: '0x1eabed72c53feb3805120a081dc15963c204dc8d091542592abaf7a35689b2fb',
    lastVerifiedAt: '2026-12-31',
    explanation: 'Cetus CLMM core package ID (not a single AMM pool reserve object).',
  },
  {
    address: padSuiHex64('0x2c8d603bc51326b8c13cef9dd07031a408a48dddb541963357661df5d3204809'),
    label: 'DeepBook v3 Core',
    kind: 'dex',
    verified: true,
    isCommonInfra: true,
    primaryCategory: 'PROTOCOL_SYSTEM_CONTRACT',
    secondaryLabels: ['COMMON_INFRA'],
    evidenceSource: 'DeepBook v3 Official Deployment',
    evidenceRef: '0x2c8d603bc51326b8c13cef9dd07031a408a48dddb541963357661df5d3204809',
    lastVerifiedAt: '2026-12-31',
    explanation: 'DeepBook v3 core order-book package ID.',
  },
  {
    address: padSuiHex64('0x91bfbc386a41afcfd9b2533058d7e915a1d3829089cc268ff4333d54d6339ca1'),
    label: 'Turbos CLMM Core',
    kind: 'dex',
    verified: true,
    isCommonInfra: true,
    primaryCategory: 'PROTOCOL_SYSTEM_CONTRACT',
    secondaryLabels: ['COMMON_INFRA'],
    evidenceSource: 'Turbos Finance Official Deployment',
    evidenceRef: '0x91bfbc386a41afcfd9b2533058d7e915a1d3829089cc268ff4333d54d6339ca1',
    lastVerifiedAt: '2026-12-31',
    explanation: 'Turbos CLMM core package ID (protocol winding down; withdrawals remain open).',
  },
  {
    address: padSuiHex64('0x3492c874c1e3b3e2984e8c41b589e642d4d0a5d6459e5a9cfc2d52fd7c89c267'),
    label: 'Bluefin Spot Core',
    kind: 'dex',
    verified: true,
    isCommonInfra: true,
    primaryCategory: 'PROTOCOL_SYSTEM_CONTRACT',
    secondaryLabels: ['COMMON_INFRA'],
    evidenceSource: 'Bluefin Official Deployment',
    evidenceRef: '0x3492c874c1e3b3e2984e8c41b589e642d4d0a5d6459e5a9cfc2d52fd7c89c267',
    lastVerifiedAt: '2026-12-31',
    explanation: 'Bluefin Spot CLMM core package ID.',
  },
  {
    address: padSuiHex64('0x70285592c97965e811e0c6f98dccc3a9c2b4ad854b3594faab9597ada267b860'),
    label: 'Momentum CLMM Core',
    kind: 'dex',
    verified: true,
    isCommonInfra: true,
    primaryCategory: 'PROTOCOL_SYSTEM_CONTRACT',
    secondaryLabels: ['COMMON_INFRA'],
    evidenceSource: 'Momentum Official Deployment',
    evidenceRef: '0x70285592c97965e811e0c6f98dccc3a9c2b4ad854b3594faab9597ada267b860',
    lastVerifiedAt: '2026-12-31',
    explanation: 'Momentum CLMM core package ID.',
  },
  {
    address: padSuiHex64('0xefe170ec0be4d762196bedecd7a065816576198a6527c99282a2551aaa7da38c'),
    label: 'Aftermath AMM Core',
    kind: 'dex',
    verified: true,
    isCommonInfra: true,
    primaryCategory: 'PROTOCOL_SYSTEM_CONTRACT',
    secondaryLabels: ['COMMON_INFRA'],
    evidenceSource: 'Aftermath Official Deployment',
    evidenceRef: '0xefe170ec0be4d762196bedecd7a065816576198a6527c99282a2551aaa7da38c',
    lastVerifiedAt: '2026-12-31',
    explanation: 'Aftermath AMM core package ID.',
  },
  {
    address: padSuiHex64('0xba153169476e8c3114962261d1edc70de5ad9781b83cc617ecc8c192a191c00a'),
    label: 'FlowX AMM Core',
    kind: 'dex',
    verified: true,
    isCommonInfra: true,
    primaryCategory: 'PROTOCOL_SYSTEM_CONTRACT',
    secondaryLabels: ['COMMON_INFRA'],
    evidenceSource: 'FlowX Official Deployment',
    evidenceRef: '0xba153169476e8c3114962261d1edc70de5ad9781b83cc617ecc8c192a191c00a',
    lastVerifiedAt: '2026-12-31',
    explanation: 'FlowX AMM core package ID.',
  },
  {
    address: padSuiHex64('0xd22b24490e0bae52676651b4f56660a5ff8022a2576e0089f79b3c88d44e08f0'),
    label: 'SuiNS Core',
    kind: 'naming',
    verified: true,
    isCommonInfra: true,
    primaryCategory: 'PROTOCOL_SYSTEM_CONTRACT',
    secondaryLabels: ['COMMON_INFRA'],
    evidenceSource: 'SuiNS Official Deployment',
    evidenceRef: '0xd22b24490e0bae52676651b4f56660a5ff8022a2576e0089f79b3c88d44e08f0',
    lastVerifiedAt: '2026-12-31',
    explanation: 'SuiNS naming service core package ID.',
  },
  {
    address: padSuiHex64('0xfdc88f7d7cf30afab2f82e8380d11ee8f70efb90e863d1de8616fae1bb09ea77'),
    label: 'Walrus System',
    kind: 'storage',
    verified: true,
    isCommonInfra: true,
    primaryCategory: 'PROTOCOL_SYSTEM_CONTRACT',
    secondaryLabels: ['COMMON_INFRA'],
    evidenceSource: 'Walrus Official Deployment',
    evidenceRef: '0xfdc88f7d7cf30afab2f82e8380d11ee8f70efb90e863d1de8616fae1bb09ea77',
    lastVerifiedAt: '2026-12-31',
    explanation: 'Walrus decentralized storage core package ID.',
  },
  {
    address: padSuiHex64('0xf95b06141ed4a174f239417323bde3f209b972f5930d8521ea38a52aff3a6ddf'),
    label: 'Suilend Core',
    kind: 'defi',
    verified: true,
    isCommonInfra: true,
    primaryCategory: 'PROTOCOL_SYSTEM_CONTRACT',
    secondaryLabels: ['COMMON_INFRA'],
    evidenceSource: 'Suilend Official Deployment',
    evidenceRef: '0xf95b06141ed4a174f239417323bde3f209b972f5930d8521ea38a52aff3a6ddf',
    lastVerifiedAt: '2026-12-31',
    explanation: 'Suilend lending protocol core package ID.',
  },
  {
    address: padSuiHex64('0xd899cf7d2b5db716bd2cf55599fb0d5ee38a3061e7b6bb6eebf73fa5bc4c81ca'),
    label: 'NAVI Lending Core',
    kind: 'defi',
    verified: true,
    isCommonInfra: true,
    primaryCategory: 'PROTOCOL_SYSTEM_CONTRACT',
    secondaryLabels: ['COMMON_INFRA'],
    evidenceSource: 'NAVI Official Deployment',
    evidenceRef: '0xd899cf7d2b5db716bd2cf55599fb0d5ee38a3061e7b6bb6eebf73fa5bc4c81ca',
    lastVerifiedAt: '2026-12-31',
    explanation: 'NAVI lending protocol core package ID.',
  },
  {
    address: padSuiHex64('0x7016aae72cfc67f2fadf55769c0a7dd54291a583b63051a5ed71081cce836ac6'),
    label: 'Scallop Protocol Core',
    kind: 'defi',
    verified: true,
    isCommonInfra: true,
    primaryCategory: 'PROTOCOL_SYSTEM_CONTRACT',
    secondaryLabels: ['COMMON_INFRA'],
    evidenceSource: 'Scallop Official Deployment',
    evidenceRef: '0x7016aae72cfc67f2fadf55769c0a7dd54291a583b63051a5ed71081cce836ac6',
    lastVerifiedAt: '2026-12-31',
    explanation: 'Scallop lending protocol core package ID.',
  },
  {
    address: padSuiHex64('0xce7ff77a83ea0cb6fd39bd8748e2ec89a3f41e8efdc3f4eb123e0ca37b184db2'),
    label: 'Bucket Protocol Core',
    kind: 'defi',
    verified: true,
    isCommonInfra: true,
    primaryCategory: 'PROTOCOL_SYSTEM_CONTRACT',
    secondaryLabels: ['COMMON_INFRA'],
    evidenceSource: 'Bucket Protocol Official Deployment',
    evidenceRef: '0xce7ff77a83ea0cb6fd39bd8748e2ec89a3f41e8efdc3f4eb123e0ca37b184db2',
    lastVerifiedAt: '2026-12-31',
    explanation: 'Bucket Protocol core package ID.',
  },
  {
    address: padSuiHex64('0x5306f64e312b581766351c07af79c72fcb1cd25147157fdc2f8ad76de9a3fb6a'),
    label: 'Wormhole Core Bridge',
    kind: 'bridge',
    verified: true,
    isCommonInfra: true,
    primaryCategory: 'BRIDGE_ESCROW',
    secondaryLabels: ['COMMON_INFRA'],
    evidenceSource: 'Wormhole Official Deployment',
    evidenceRef: '0x5306f64e312b581766351c07af79c72fcb1cd25147157fdc2f8ad76de9a3fb6a',
    lastVerifiedAt: '2026-12-31',
    explanation: 'Wormhole Core Bridge package address on Sui Mainnet.',
  },
  {
    address: padSuiHex64('0x26efee2b51c911237888e5dc6702868abca3c7ac12c53f76ef8eba069769471d'),
    label: 'Wormhole Token Bridge',
    kind: 'bridge',
    verified: true,
    isCommonInfra: true,
    primaryCategory: 'BRIDGE_ESCROW',
    secondaryLabels: ['COMMON_INFRA'],
    evidenceSource: 'Wormhole Official Deployment',
    evidenceRef: '0x26efee2b51c911237888e5dc6702868abca3c7ac12c53f76ef8eba069769471d',
    lastVerifiedAt: '2026-12-31',
    explanation: 'Wormhole Token Bridge escrow package address on Sui Mainnet.',
  },
];

const ENTITY_MAP = new Map<string, KnownSuiEntity>(KNOWN_SUI_ENTITIES.map((e) => [e.address, e]));
const INFRA_STRUCT_RE = /(::pool::|::vault::|::reserve::|::treasury::|::vesting::|::escrow::|::locker::|::lock::|::clmm|::dlmm|::orderbook|::balance_manager|::kiosk::|::bridge::|::staking::|::validator)/i;

const KNOWN_CEX_NAME_RE =
  /\b(binance|okx|bybit|coinbase|kraken|kucoin|bitget|gate(?:\.io)?|mexc|upbit|bithumb|htx|huobi|crypto\.com|gemini|robinhood|bitfinex|bitstamp|okcoin|backpack|crypto com)\b/i;
const CEX_CUSTODY_QUALIFIER_RE = /\b(hot\s*wallet|cold\s*wallet|warm\s*wallet|deposit|custody|exchange|treasury|withdrawal|reserve)\b/i;
const LOCK_LABEL_RE = /\b(lock(?:ed)?|vest(?:ing|ed)?|timelock|cliff|escrow\s*lock)\b/i;
const LP_LABEL_RE = /\b(liquidity\s*pool|amm\s*pool|\blp\b|clmm\s*pool|dlmm\s*pool)\b/i;
const BURN_LABEL_RE = /\b(burn(?:ed)?|dead\s*address|0xdead|null\s*address)\b/i;

export interface ProviderLabelClassificationHint {
  readonly category: SupplyCategory;
  readonly secondaryLabels: EntitySecondaryLabel[];
  readonly confidence: ConfidenceLevel;
  readonly exchangeName: string | null;
  readonly explanation: string;
}

/**
 * Classifies third-party indexer labels conservatively without overstating on-chain proof:
 *   - Recognized exchange custody labels map to `CEX_CUSTODY` with `PROVIDER_LABELLED` status.
 *   - Provider labels claiming "locked"/"vesting", "LP", or "burn" are NEVER accepted as
 *     verified on-chain facts — they attach `*_UNVERIFIED` secondary tags and stay `UNKNOWN_UNVERIFIED`.
 */
export function classifyProviderLabelHint(
  label: string | null | undefined,
): ProviderLabelClassificationHint | null {
  const clean = typeof label === 'string' ? label.trim() : '';
  if (!clean) return null;

  const cexMatch = KNOWN_CEX_NAME_RE.exec(clean);
  if (cexMatch && (CEX_CUSTODY_QUALIFIER_RE.test(clean) || /\bwallet\s*\d+\b/i.test(clean))) {
    const secondary: EntitySecondaryLabel[] = [];
    if (/\bhot\s*wallet\b/i.test(clean)) secondary.push('EXCHANGE_HOT_WALLET');
    if (/\bcold\s*wallet\b/i.test(clean)) secondary.push('EXCHANGE_COLD_WALLET');
    if (/\bdeposit\b/i.test(clean)) secondary.push('EXCHANGE_DEPOSIT');
    const alsoClaimsLock = LOCK_LABEL_RE.test(clean);
    const alsoClaimsBurn = BURN_LABEL_RE.test(clean);
    const alsoClaimsLp = LP_LABEL_RE.test(clean);
    if (alsoClaimsLock) {
      secondary.push('PROVIDER_TAG_LOCKED_UNVERIFIED', 'UNLOCK_SCHEDULE_UNVERIFIED');
    }
    if (alsoClaimsBurn) secondary.push('PROVIDER_TAG_BURN_UNVERIFIED');
    if (alsoClaimsLp) secondary.push('PROVIDER_TAG_LP_UNVERIFIED');
    const rawName = cexMatch[1]!;
    const exchangeName = rawName.toUpperCase() === 'OKX'
      ? 'OKX'
      : rawName.toUpperCase() === 'MEXC'
        ? 'MEXC'
        : rawName.toUpperCase() === 'HTX'
          ? 'HTX'
          : rawName.toLowerCase() === 'kucoin'
            ? 'KuCoin'
            : rawName.charAt(0).toUpperCase() + rawName.slice(1).toLowerCase();
    return {
      category: 'CEX_CUSTODY',
      secondaryLabels: secondary,
      confidence: 'MEDIUM',
      exchangeName,
      explanation: `Provider-labelled exchange custody ("${clean}"). Represents pooled exchange customer custody, not one individual's beneficial ownership.${alsoClaimsLock ? ' Lock/vesting claim in label is NOT verified on-chain.' : ''}`,
    };
  }

  if (LOCK_LABEL_RE.test(clean)) {
    return {
      category: 'UNKNOWN_UNVERIFIED',
      secondaryLabels: ['PROVIDER_TAG_LOCKED_UNVERIFIED', 'UNLOCK_SCHEDULE_UNVERIFIED'],
      confidence: 'NONE',
      exchangeName: null,
      explanation: `Third-party label says "${clean}", but no on-chain lock/vesting contract was verified. Do not treat as locked supply without verifiable contract proof.`,
    };
  }

  if (BURN_LABEL_RE.test(clean)) {
    return {
      category: 'UNKNOWN_UNVERIFIED',
      secondaryLabels: ['PROVIDER_TAG_BURN_UNVERIFIED'],
      confidence: 'NONE',
      exchangeName: null,
      explanation: `Third-party label says "${clean}", but permanent inaccessibility was not verified on-chain.`,
    };
  }

  if (LP_LABEL_RE.test(clean)) {
    return {
      category: 'UNKNOWN_UNVERIFIED',
      secondaryLabels: ['PROVIDER_TAG_LP_UNVERIFIED'],
      confidence: 'NONE',
      exchangeName: null,
      explanation: `Third-party label says "${clean}", but matching DEX pool object structure and token balance were not verified on-chain.`,
    };
  }

  return null;
}

/**
 * Only classifies an address as burned when inaccessibility is verifiable:
 *   - Exact canonical Sui zero address (no valid signature preimage exists), OR
 *   - Explicit verified on-chain inaccessibility proof (`verifiedInaccessible: true`).
 * Never treats `0xdead...`, low-activity wallets, or unverified labels as burned.
 */
export function isVerifiableBurnAddress(
  rawAddress: string | null | undefined,
  evidence?: { verifiedInaccessible?: boolean; ownerKind?: string | null } | null,
): { verified: boolean; ref: string | null; reason: string } {
  if (!rawAddress || typeof rawAddress !== 'string') {
    return { verified: false, ref: null, reason: 'Address missing.' };
  }
  const clean = rawAddress.trim();
  if (/^0x[0-9a-fA-F]{1,64}$/.test(clean) && padSuiHex64(clean) === ZERO_BURN_ADDRESS_SUI) {
    return {
      verified: true,
      ref: ZERO_BURN_ADDRESS_SUI,
      reason: 'Canonical zero address (0x0…0000) has no feasible signature key preimage on Sui.',
    };
  }
  if (evidence?.verifiedInaccessible === true) {
    return {
      verified: true,
      ref: padSuiHex64(clean),
      reason: `On-chain object/address verified permanently inaccessible${evidence.ownerKind ? ` (${evidence.ownerKind})` : ''}.`,
    };
  }
  return { verified: false, ref: null, reason: 'Inaccessibility not verified on-chain.' };
}

export function lookupKnownSuiEntity(
  rawAddressOrType: string | null | undefined,
  options?: { coinType?: string | null },
): KnownSuiEntity | null {
  if (!rawAddressOrType || typeof rawAddressOrType !== 'string') return null;
  const pkg = rawAddressOrType.trim().split('<')[0]?.split('::')[0] ?? rawAddressOrType;
  if (!/^0x[0-9a-fA-F]{1,64}$/.test(pkg)) return null;
  const hit = ENTITY_MAP.get(padSuiHex64(pkg)) ?? null;
  if (!hit) return null;
  if (hit.coinTypes && hit.coinTypes.length > 0 && options?.coinType) {
    const normCt = options.coinType.trim().toLowerCase();
    const scopedMatch = hit.coinTypes.some((c) => c.toLowerCase() === normCt);
    if (!scopedMatch) return null;
  }
  return hit;
}

export function isCommonInfraTypeOrAddress(
  rawAddress: string | null | undefined,
  ownerStructType?: string | null,
): boolean {
  const ent = lookupKnownSuiEntity(rawAddress);
  if (ent && (ent.isCommonInfra || ent.kind === 'treasury')) return true;
  if (ownerStructType) {
    const typeEnt = lookupKnownSuiEntity(ownerStructType);
    if (typeEnt && (typeEnt.isCommonInfra || typeEnt.kind === 'treasury')) return true;
    if (INFRA_STRUCT_RE.test(ownerStructType)) return true;
  }
  return false;
}
