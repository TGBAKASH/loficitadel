import { LOFI_FOUNDATION_TREASURY, SUI_COIN_TYPE } from '@lofi-citadel/shared-types';
import { padSuiHex64 } from './protocolRegistry.js';

/**
 * Open-Source Curated Sui Entity Registry (`entityRegistry.ts`).
 *
 * Maps well-known public Sui addresses & package IDs to human-readable labels
 * inside Pre-Sign Firewall previews, Bubble Maps, and AI Contract Interrogation.
 * Zero paid API dependency — strictly verified public protocol addresses.
 */

export interface KnownSuiEntity {
  readonly address: string;
  readonly label: string;
  readonly kind: 'treasury' | 'system' | 'dex' | 'storage' | 'defi' | 'naming';
  readonly verified: boolean;
}

export const KNOWN_SUI_ENTITIES: readonly KnownSuiEntity[] = [
  { address: padSuiHex64('0x0000000000000000000000000000000000000000000000000000000000000001'), label: 'Move Stdlib', kind: 'system', verified: true },
  { address: padSuiHex64(SUI_COIN_TYPE.split('::')[0]!), label: 'Sui Framework (0x2)', kind: 'system', verified: true },
  { address: padSuiHex64('0x0000000000000000000000000000000000000000000000000000000000000003'), label: 'Sui System (0x3)', kind: 'system', verified: true },
  { address: padSuiHex64(LOFI_FOUNDATION_TREASURY), label: 'Lofi Foundation Treasury', kind: 'treasury', verified: true },
  { address: padSuiHex64('0x1eabed72c53feb3805120a081dc15963c204dc8d091542592abaf7a35689b2fb'), label: 'Cetus CLMM Core', kind: 'dex', verified: true },
  { address: padSuiHex64('0x2c8d603bc51326b8c13cef9dd07031a408a48dddb541963357661df5d3204809'), label: 'DeepBook v3 Core', kind: 'dex', verified: true },
  { address: padSuiHex64('0x91bfbc386a41afcfd9b2533058d7e915a1d3829089cc268ff4333d54d6339ca1'), label: 'Turbos CLMM Core', kind: 'dex', verified: true },
  { address: padSuiHex64('0x3492c874c1e3b3e2984e8c41b589e642d4d0a5d6459e5a9cfc2d52fd7c89c267'), label: 'Bluefin Spot Core', kind: 'dex', verified: true },
  { address: padSuiHex64('0x70285592c97965e811e0c6f98dccc3a9c2b4ad854b3594faab9597ada267b860'), label: 'Momentum CLMM Core', kind: 'dex', verified: true },
  { address: padSuiHex64('0xd22b24490e0bae52676651b4f56660a5ff8022a2576e0089f79b3c88d44e08f0'), label: 'SuiNS Core', kind: 'naming', verified: true },
  { address: padSuiHex64('0xfdc88f7d7cf30afab2f82e8380d11ee8f70efb90e863d1de8616fae1bb09ea77'), label: 'Walrus System', kind: 'storage', verified: true },
  { address: padSuiHex64('0xf95b06141ed4a174f239417323bde3f209b972f5930d8521ea38a52aff3a6ddf'), label: 'Suilend Core', kind: 'defi', verified: true },
  { address: padSuiHex64('0xd899cf7d2b5db716bd2cf55599fb0d5ee38a3061e7b6bb6eebf73fa5bc4c81ca'), label: 'NAVI Lending Core', kind: 'defi', verified: true },
  { address: padSuiHex64('0x7016aae72cfc67f2fadf55769c0a7dd54291a583b63051a5ed71081cce836ac6'), label: 'Scallop Protocol Core', kind: 'defi', verified: true },
  { address: padSuiHex64('0xce7ff77a83ea0cb6fd39bd8748e2ec89a3f41e8efdc3f4eb123e0ca37b184db2'), label: 'Bucket Protocol Core', kind: 'defi', verified: true },
];

const ENTITY_MAP = new Map<string, KnownSuiEntity>(KNOWN_SUI_ENTITIES.map((e) => [e.address, e]));

export function lookupKnownSuiEntity(rawAddressOrType: string): KnownSuiEntity | null {
  const pkg = rawAddressOrType.trim().split('<')[0]?.split('::')[0] ?? rawAddressOrType;
  return ENTITY_MAP.get(padSuiHex64(pkg)) ?? null;
}
