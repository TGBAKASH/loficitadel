import { LOFI_FOUNDATION_TREASURY } from '@lofi-citadel/shared-types';

/**
 * Typed Citadel Move PTB Descriptor Builders & Non-Custodial Dry-Run Firewall Helper.
 * Produces structured MoveCall blueprints (zero raw custody keys on server).
 */

export interface MoveCallBlueprint {
  target: string;
  typeArguments: string[];
  argumentsSummary: Record<string, string | number | boolean>;
  network: 'testnet' | 'mainnet';
  descriptionSimple: string;
}

export function buildAnchorBlobCall(
  packageId: string,
  blobId: string,
  contentKind: number,
  network: 'testnet' | 'mainnet' = 'testnet',
): MoveCallBlueprint {
  return {
    target: `${packageId}::blob_proof::anchor_blob`,
    typeArguments: [],
    argumentsSummary: { blobId, contentKind },
    network,
    descriptionSimple: 'Records a permanent cryptographic proof of this Walrus crystal on Sui.',
  };
}

export function buildDonateWaterCall(
  packageId: string,
  amountSui: number,
  siteId: string,
  network: 'testnet' | 'mainnet' = 'testnet',
): MoveCallBlueprint {
  return {
    target: `${packageId}::steward_badge::donate_and_mint_badge`,
    typeArguments: [],
    argumentsSummary: {
      treasury: LOFI_FOUNDATION_TREASURY,
      amountMist: Math.round(amountSui * 1e9),
      siteId,
    },
    network,
    descriptionSimple: `Routes ${amountSui} SUI directly to Lofi Foundation clean-water treasury and mints your WaterStewardBadge.`,
  };
}

export function buildCreateTrialCall(
  packageId: string,
  stakeSui: number,
  commitmentHex: string,
  network: 'testnet' | 'mainnet' = 'testnet',
): MoveCallBlueprint {
  return {
    target: `${packageId}::arena::create_trial`,
    typeArguments: [],
    argumentsSummary: { stakeMist: Math.round(stakeSui * 1e9), commitmentHex },
    network,
    descriptionSimple: `Escrows ${stakeSui} SUI and seals your hidden elemental stance commitment.`,
  };
}

export function formatLofiAmount(rawMist: bigint | string, maxDecimals = 2): string {
  const big = typeof rawMist === 'bigint' ? rawMist : BigInt(rawMist || '0');
  const whole = big / 1_000_000_000n;
  const frac = (big % 1_000_000_000n).toString().padStart(9, '0').slice(0, maxDecimals);
  return `${whole.toLocaleString('en-US')}${maxDecimals > 0 ? `.${frac}` : ''}`;
}
