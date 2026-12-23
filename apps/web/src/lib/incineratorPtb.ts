import { Transaction } from '@mysten/sui/transactions';
import { SuiGraphQLClient } from '@mysten/sui/graphql';
import { LOFI_FOUNDATION_TREASURY } from '@lofi-citadel/shared-types';
import { bytesToBase64 } from '@lofi-citadel/pqc-core';
import {
  mistToSui,
  type FragmentedCoinGroup,
  type SuiNetwork,
  type ZeroBalanceCoinItem,
} from '@lofi-citadel/sui-engine';
import { normalizeSuiAddress } from './walletStandard';
import { getSuiGraphqlUrl } from './suiTxBuilder';

/**
 * Atomic Sui Incinerator & Storage-Rebate PTB Builder (`incineratorPtb.ts`).
 *
 * Uses official `@mysten/sui` `Transaction` + live `SuiGraphQLClient.simulateTransaction`:
 *   1. `tx.mergeCoins(tx.gas, extraSuiCoins)` with largest SUI coin pinned as gas payment
 *      → destroys redundant `Coin<SUI>` objects and refunds **~99.99% storageRebate** directly!
 *   2. `tx.mergeCoins(primaryNonSui, extraNonSui)` for each fragmented token group
 *      → preserves 100% of token balance, destroys redundant objects, refunds **~99.99% rebate**!
 *   3. `0x2::coin::destroy_zero<T>` for empty 0-balance coin objects
 *      → permanently frees validator storage & refunds **~99.99% rebate**!
 *   4. Optional `transferObjects(..., 0x0)` ONLY for explicitly checked quarantine/spam items
 *      (clearly disclosed: `0 SUI rebate` on Sui because state remains at `0x0`).
 *   5. Optional clean-water legacy split (`1%–5%` of gross rebate) to Lofi Foundation Treasury.
 */

const DEAD_ADDRESS = '0x0000000000000000000000000000000000000000000000000000000000000000';
const MAX_MERGE_CHUNK = 100;

export interface IncineratorSelectionPlan {
  readonly zeroCoins: ZeroBalanceCoinItem[];
  readonly mergeGroups: FragmentedCoinGroup[];
  readonly quarantineObjectIds: string[];
  /** Optional percentage (0–5) of estimated gross rebate donated to Lofi Foundation clean water */
  readonly waterLegacyPct: number;
}

export interface IncineratorDryRunReceipt {
  readonly ok: boolean;
  readonly network: SuiNetwork;
  readonly tx?: Transaction;
  readonly txBytesB64: string;
  readonly commandCount: number;
  readonly deletedEstimate: number;
  readonly computationCostMist: string;
  readonly storageCostMist: string;
  readonly storageRebateMist: string;
  /** Signed net gain/loss in MIST: `storageRebate - (computationCost + storageCost)` */
  readonly netProfitMist: string;
  readonly netProfitSui: number;
  readonly storageRebateSui: number;
  readonly gasFeeGrossSui: number;
  readonly isProfitable: boolean;
  readonly balanceChanges: Array<{ owner: string; coinType: string; amount: string }>;
  readonly error?: string;
}

function chunkIds<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

export function buildIncineratorPtb(plan: IncineratorSelectionPlan): {
  ok: true;
  tx: Transaction;
  commandCount: number;
  deletedEstimate: number;
  expectedGrossRebateMist: bigint;
} | { ok: false; error: string } {
  const totalSelected =
    plan.zeroCoins.length +
    plan.mergeGroups.reduce((acc, g) => acc + g.extraToMerge.length, 0) +
    plan.quarantineObjectIds.length;

  if (totalSelected === 0) {
    return { ok: false, error: 'Select at least one coin or object to clean.' };
  }

  const seenIds = new Set<string>();
  const tx = new Transaction();
  let commandCount = 0;
  let deletedEstimate = 0;
  let expectedGrossRebateMist = 0n;

  // 1. Fragmented SUI coins — pin largest SUI object as gas payment, merge extras into tx.gas
  const suiGroup = plan.mergeGroups.find((g) => g.isSui);
  if (suiGroup && suiGroup.extraToMerge.length > 0) {
    seenIds.add(suiGroup.primaryKeep.objectId.toLowerCase());
    if (suiGroup.primaryKeep.digest && suiGroup.primaryKeep.version > 0) {
      tx.setGasPayment([
        {
          objectId: suiGroup.primaryKeep.objectId,
          version: String(suiGroup.primaryKeep.version),
          digest: suiGroup.primaryKeep.digest,
        },
      ]);
    }
    const dedupedExtras = suiGroup.extraToMerge.filter((m) => {
      const k = m.objectId.toLowerCase();
      if (seenIds.has(k)) return false;
      seenIds.add(k);
      return true;
    });
    for (const batch of chunkIds(dedupedExtras, MAX_MERGE_CHUNK)) {
      tx.mergeCoins(
        tx.gas,
        batch.map((m) => tx.object(m.objectId)),
      );
      commandCount += 1;
      deletedEstimate += batch.length;
    }
    if (dedupedExtras.length > 0) {
      expectedGrossRebateMist += BigInt(suiGroup.estimatedRefundMist);
    }
  }

  // 2. Fragmented non-SUI Coin<T> groups
  for (const group of plan.mergeGroups) {
    if (group.isSui || group.extraToMerge.length === 0) continue;
    const keepKey = group.primaryKeep.objectId.toLowerCase();
    if (seenIds.has(keepKey)) continue;
    seenIds.add(keepKey);
    const dedupedExtras = group.extraToMerge.filter((m) => {
      const k = m.objectId.toLowerCase();
      if (seenIds.has(k)) return false;
      seenIds.add(k);
      return true;
    });
    if (dedupedExtras.length === 0) continue;
    for (const batch of chunkIds(dedupedExtras, MAX_MERGE_CHUNK)) {
      tx.mergeCoins(
        tx.object(group.primaryKeep.objectId),
        batch.map((m) => tx.object(m.objectId)),
      );
      commandCount += 1;
      deletedEstimate += batch.length;
    }
    expectedGrossRebateMist += BigInt(group.estimatedRefundMist);
  }

  // 3. Empty zero-balance Coin<T> -> 0x2::coin::destroy_zero<T> (true deletion & 99.99% rebate)
  for (const z of plan.zeroCoins) {
    const k = z.objectId.toLowerCase();
    if (seenIds.has(k)) continue;
    seenIds.add(k);
    tx.moveCall({
      target: '0x2::coin::destroy_zero',
      typeArguments: [z.coinType],
      arguments: [tx.object(z.objectId)],
    });
    commandCount += 1;
    deletedEstimate += 1;
    expectedGrossRebateMist += BigInt(z.estimatedRefundMist);
  }

  // 4. Optional spam / junk quarantine to 0x0 (explicitly disclosed: 0 SUI rebate!)
  const dedupedQuarantine = plan.quarantineObjectIds.filter((id) => {
    const k = id.toLowerCase();
    if (seenIds.has(k)) return false;
    seenIds.add(k);
    return true;
  });
  if (dedupedQuarantine.length > 0) {
    for (const batch of chunkIds(dedupedQuarantine, MAX_MERGE_CHUNK)) {
      tx.transferObjects(
        batch.map((id) => tx.object(id)),
        DEAD_ADDRESS,
      );
      commandCount += 1;
    }
  }

  // 5. Optional clean-water legacy split to verified Lofi Foundation Treasury
  const pct = Math.max(0, Math.min(5, Math.floor(plan.waterLegacyPct)));
  if (pct > 0 && expectedGrossRebateMist > 0n) {
    const donationMist = (expectedGrossRebateMist * BigInt(pct)) / 100n;
    if (donationMist > 0n) {
      const [gift] = tx.splitCoins(tx.gas, [donationMist]);
      tx.transferObjects([gift], LOFI_FOUNDATION_TREASURY);
      commandCount += 2;
    }
  }

  return {
    ok: true,
    tx,
    commandCount,
    deletedEstimate,
    expectedGrossRebateMist,
  };
}

/**
 * Simulates the real atomic PTB directly against Sui GraphQL (`simulateTransaction`)
 * returning **validator-computed `storageRebate` MIST & exact net SUI profit/loss**!
 */
export async function dryRunIncineratorPtb(
  plan: IncineratorSelectionPlan,
  senderAddress: string,
  network: SuiNetwork,
): Promise<IncineratorDryRunReceipt> {
  const cleanSender = normalizeSuiAddress(senderAddress);
  if (!cleanSender) {
    return {
      ok: false,
      network,
      txBytesB64: '',
      commandCount: 0,
      deletedEstimate: 0,
      computationCostMist: '0',
      storageCostMist: '0',
      storageRebateMist: '0',
      netProfitMist: '0',
      netProfitSui: 0,
      storageRebateSui: 0,
      gasFeeGrossSui: 0,
      isProfitable: false,
      balanceChanges: [],
      error: 'Invalid Sui wallet address.',
    };
  }

  const built = buildIncineratorPtb(plan);
  if (!built.ok) {
    return {
      ok: false,
      network,
      txBytesB64: '',
      commandCount: 0,
      deletedEstimate: 0,
      computationCostMist: '0',
      storageCostMist: '0',
      storageRebateMist: '0',
      netProfitMist: '0',
      netProfitSui: 0,
      storageRebateSui: 0,
      gasFeeGrossSui: 0,
      isProfitable: false,
      balanceChanges: [],
      error: built.error,
    };
  }

  try {
    built.tx.setSender(cleanSender);
    const client = new SuiGraphQLClient({ url: getSuiGraphqlUrl(network), network });
    const bytes = await built.tx.build({ client });
    const b64 = bytesToBase64(bytes);
    const sim = await client.simulateTransaction({
      transaction: bytes,
      include: { effects: true, balanceChanges: true },
    });

    const txData = sim.$kind === 'Transaction' ? sim.Transaction : sim.FailedTransaction;
    const gas = txData.effects?.gasUsed;
    const comp = BigInt(gas?.computationCost ?? '0');
    const stor = BigInt(gas?.storageCost ?? '0');
    const reb = BigInt(gas?.storageRebate ?? '0');
    const netProfit = reb - (comp + stor);
    const ok = sim.$kind === 'Transaction' && txData.effects?.status.success !== false;

    return {
      ok,
      network,
      tx: built.tx,
      txBytesB64: b64,
      commandCount: built.commandCount,
      deletedEstimate: built.deletedEstimate,
      computationCostMist: comp.toString(),
      storageCostMist: stor.toString(),
      storageRebateMist: reb.toString(),
      netProfitMist: netProfit.toString(),
      netProfitSui: mistToSui(netProfit),
      storageRebateSui: mistToSui(reb),
      gasFeeGrossSui: mistToSui(comp + stor),
      isProfitable: ok && netProfit > 0n,
      balanceChanges: (txData.balanceChanges ?? []).map((bc) => ({
        owner: bc.address,
        coinType: bc.coinType,
        amount: bc.amount,
      })),
      error: ok ? undefined : (txData.effects?.status.error?.message ?? 'simulation_failed'),
    };
  } catch (err) {
    return {
      ok: false,
      network,
      txBytesB64: '',
      commandCount: built.commandCount,
      deletedEstimate: built.deletedEstimate,
      computationCostMist: '0',
      storageCostMist: '0',
      storageRebateMist: '0',
      netProfitMist: '0',
      netProfitSui: 0,
      storageRebateSui: 0,
      gasFeeGrossSui: 0,
      isProfitable: false,
      balanceChanges: [],
      error: err instanceof Error ? err.message : 'dry_run_failed',
    };
  }
}
