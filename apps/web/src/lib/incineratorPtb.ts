import { Transaction } from '@mysten/sui/transactions';
import { SuiGraphQLClient } from '@mysten/sui/graphql';
import { LOFI_FOUNDATION_TREASURY, SUI_COIN_TYPE } from '@lofi-citadel/shared-types';
import { bytesToBase64 } from '@lofi-citadel/pqc-core';
import {
  AFTERMATH_TX_V1_URL,
  AFTERMATH_ROUTER_URL,
  mistToSui,
  type EmptyKioskItem,
  type FragmentedCoinGroup,
  type SuiNetwork,
  type ZeroBalanceCoinItem,
} from '@lofi-citadel/sui-engine';
import { normalizeSuiAddress } from './walletStandard';
import { getSuiGraphqlUrl } from './suiTxBuilder';
import { solveSuiGasCoins } from './gasReservationSolver';

/**
 * Atomic Sui Incinerator v2 & Multi-Batch Storage-Rebate PTB Engine (`incineratorPtb.ts`).
 *
 * Improvements over v1:
 *   - Uses `solveSuiGasCoins` so wallets with many small SUI fragments never fail `InsufficientGas`.
 *   - Auto-chunks huge selections (`> 380` commands or `> 500` object inputs) into sequential
 *     clean batches via `buildIncineratorBatches` & `dryRunIncineratorBatches` so large
 *     wallets never hit Sui's 1,024-command limit.
 *   - Clean water legacy split (`waterLegacyPct`) defaults cleanly to **`0` (0%)** opt-in.
 *   - Includes `buildDustSweepToSuiPtb` for optionally swapping non-suspicious micro-balances to SUI!
 */

const DEAD_ADDRESS = '0x0000000000000000000000000000000000000000000000000000000000000000';
const MAX_MERGE_CHUNK = 100;
const MAX_COMMANDS_PER_BATCH = 360;

export interface IncineratorSelectionPlan {
  readonly zeroCoins: ZeroBalanceCoinItem[];
  readonly mergeGroups: FragmentedCoinGroup[];
  readonly quarantineObjectIds: string[];
  readonly emptyKiosks?: EmptyKioskItem[];
  readonly ownerAddress?: string;
  /** Optional percentage (0–5, default 0) of estimated gross rebate donated to Lofi Foundation clean water */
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
  readonly netProfitMist: string;
  readonly netProfitSui: number;
  readonly storageRebateSui: number;
  readonly gasFeeGrossSui: number;
  readonly isProfitable: boolean;
  readonly balanceChanges: Array<{ owner: string; coinType: string; amount: string }>;
  readonly error?: string;
}

export interface IncineratorBatchDryRunSummary {
  readonly batches: IncineratorDryRunReceipt[];
  readonly totalBatches: number;
  readonly totalDeletedEstimate: number;
  readonly totalNetProfitSui: number;
  readonly totalStorageRebateSui: number;
  readonly totalGasGrossSui: number;
  readonly allOk: boolean;
}

function chunkIds<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

/**
 * Splits large Incinerator plans cleanly into <360-command PTB plans with zero ID overlap.
 */
export function chunkIncineratorPlan(plan: IncineratorSelectionPlan): IncineratorSelectionPlan[] {
  const seen = new Set<string>();
  const dedupedZeros = plan.zeroCoins.filter((z) => {
    const k = z.objectId.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  const batches: Array<{
    zeroCoins: ZeroBalanceCoinItem[];
    mergeGroups: FragmentedCoinGroup[];
    quarantineObjectIds: string[];
    cmdEst: number;
  }> = [];

  const getActiveBatch = (neededCmds: number) => {
    let last = batches[batches.length - 1];
    if (!last || last.cmdEst + neededCmds > MAX_COMMANDS_PER_BATCH) {
      last = { zeroCoins: [], mergeGroups: [], quarantineObjectIds: [], cmdEst: 0 };
      batches.push(last);
    }
    return last;
  };

  for (const g of plan.mergeGroups) {
    if (g.extraToMerge.length === 0) continue;
    const needed = Math.ceil(g.extraToMerge.length / MAX_MERGE_CHUNK);
    const b = getActiveBatch(needed);
    b.mergeGroups.push(g);
    b.cmdEst += needed;
    seen.add(g.primaryKeep.objectId.toLowerCase());
    g.extraToMerge.forEach((m) => seen.add(m.objectId.toLowerCase()));
  }

  for (const z of dedupedZeros) {
    const b = getActiveBatch(1);
    b.zeroCoins.push(z);
    b.cmdEst += 1;
  }

  const dedupedQuarantine = plan.quarantineObjectIds.filter((id) => {
    const k = id.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  for (const qChunk of chunkIds(dedupedQuarantine, MAX_MERGE_CHUNK)) {
    const b = getActiveBatch(1);
    b.quarantineObjectIds.push(...qChunk);
    b.cmdEst += 1;
  }

  if (batches.length === 0 && (plan.emptyKiosks?.length ?? 0) > 0) {
    batches.push({
      zeroCoins: [],
      mergeGroups: [],
      quarantineObjectIds: [],
      cmdEst: plan.emptyKiosks!.length * 2,
    });
  }

  return batches.map((b, idx) => ({
    zeroCoins: b.zeroCoins,
    mergeGroups: b.mergeGroups,
    quarantineObjectIds: b.quarantineObjectIds,
    emptyKiosks: idx === 0 ? plan.emptyKiosks : undefined,
    ownerAddress: plan.ownerAddress,
    // Apply water split only once (batch 0) so multi-batch cleanups never over-donate
    waterLegacyPct: idx === 0 ? plan.waterLegacyPct : 0,
  }));
}

export function buildIncineratorPtb(plan: IncineratorSelectionPlan):
  | {
      ok: true;
      tx: Transaction;
      commandCount: number;
      deletedEstimate: number;
      expectedGrossRebateMist: bigint;
    }
  | { ok: false; error: string } {
  const emptyKiosks = plan.emptyKiosks ?? [];
  const totalSelected =
    plan.zeroCoins.length +
    plan.mergeGroups.reduce((acc, g) => acc + g.extraToMerge.length, 0) +
    plan.quarantineObjectIds.length +
    emptyKiosks.length;

  if (totalSelected === 0) {
    return { ok: false, error: 'Select at least one coin or object to clean.' };
  }

  const seenIds = new Set<string>();
  const tx = new Transaction();
  let commandCount = 0;
  let deletedEstimate = 0;
  let expectedGrossRebateMist = 0n;

  // 1. Fragmented SUI coins — multi-coin gas reservation solver ensures enough SUI gas, merges all remainder
  const suiGroup = plan.mergeGroups.find((g) => g.isSui);
  if (suiGroup && suiGroup.extraToMerge.length > 0) {
    const solved = solveSuiGasCoins(suiGroup.primaryKeep, suiGroup.extraToMerge, 25_000_000n);
    if (solved.gasPaymentCoins.length > 0) {
      tx.setGasPayment(
        solved.gasPaymentCoins.map((c) => ({
          objectId: c.objectId,
          version: String(c.version),
          digest: c.digest,
        })),
      );
    }
    for (const gp of solved.gasPaymentCoins) {
      seenIds.add(gp.objectId.toLowerCase());
    }
    const dedupedExtras = solved.mergeIntoGasCoins.filter((m) => {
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
    if (dedupedExtras.length > 0 || solved.gasPaymentCoins.length > 1) {
      expectedGrossRebateMist += BigInt(suiGroup.estimatedRefundMist);
      // Multiple gasPayment coins are also automatically smashed together by Sui gas execution!
      if (solved.gasPaymentCoins.length > 1) {
        deletedEstimate += solved.gasPaymentCoins.length - 1;
      }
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

  // 3. Empty zero-balance Coin<T> -> 0x2::coin::destroy_zero<T>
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

  // 4. Optional spam / junk quarantine to 0x0 (0 SUI rebate)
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

  // 4b. Empty personal Kiosks (item_count === 0 + matching KioskOwnerCap) -> 0x2::kiosk::close_and_withdraw
  const ownerNorm = plan.ownerAddress ? normalizeSuiAddress(plan.ownerAddress) : null;
  for (const ek of emptyKiosks) {
    if (!ownerNorm) break;
    const kKey = ek.kioskId.toLowerCase();
    const cKey = ek.kioskCapId.toLowerCase();
    if (seenIds.has(kKey) || seenIds.has(cKey)) continue;
    seenIds.add(kKey);
    seenIds.add(cKey);
    const [withdrawnCoin] = tx.moveCall({
      target: '0x2::kiosk::close_and_withdraw',
      arguments: [tx.object(ek.kioskId), tx.object(ek.kioskCapId)],
    });
    if (withdrawnCoin) tx.transferObjects([withdrawnCoin], ownerNorm);
    commandCount += 2;
    deletedEstimate += 2;
    expectedGrossRebateMist += BigInt(ek.storageRebateMist);
  }

  // 5. Optional opt-in clean-water legacy split (0% default; max 5%)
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

  const built = buildIncineratorPtb({
    ...plan,
    ownerAddress: cleanSender,
  });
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

export async function dryRunIncineratorBatches(
  plan: IncineratorSelectionPlan,
  senderAddress: string,
  network: SuiNetwork,
): Promise<IncineratorBatchDryRunSummary> {
  const chunks = chunkIncineratorPlan(plan);
  if (chunks.length === 0) {
    const single = await dryRunIncineratorPtb(plan, senderAddress, network);
    return {
      batches: [single],
      totalBatches: 1,
      totalDeletedEstimate: single.deletedEstimate,
      totalNetProfitSui: single.netProfitSui,
      totalStorageRebateSui: single.storageRebateSui,
      totalGasGrossSui: single.gasFeeGrossSui,
      allOk: single.ok,
    };
  }

  const results: IncineratorDryRunReceipt[] = [];
  for (const chunk of chunks) {
    results.push(await dryRunIncineratorPtb(chunk, senderAddress, network));
  }

  return {
    batches: results,
    totalBatches: results.length,
    totalDeletedEstimate: results.reduce((a, b) => a + b.deletedEstimate, 0),
    totalNetProfitSui: Number(results.reduce((a, b) => a + b.netProfitSui, 0).toFixed(6)),
    totalStorageRebateSui: Number(results.reduce((a, b) => a + b.storageRebateSui, 0).toFixed(6)),
    totalGasGrossSui: Number(results.reduce((a, b) => a + b.gasFeeGrossSui, 0).toFixed(6)),
    allOk: results.every((b) => b.ok),
  };
}

/**
 * Atomic Dust-to-SUI Sweep PTB Builder (`buildDustSweepToSuiPtb`):
 * Quotes swapping a selected dust `Coin<T>` balance into native `SUI` via Aftermath v1
 * so users reclaim both token market value AND 99.99% storage rebate in a single PTB!
 */
export async function buildDustSweepToSuiPtb(params: {
  walletAddress: string;
  coinType: string;
  totalBalanceRaw: string;
  slippageDecimal?: number;
}): Promise<{
  ok: boolean;
  tx?: Transaction;
  txBytesB64: string;
  expectedSuiOut: number;
  error?: string;
}> {
  const cleanAddr = normalizeSuiAddress(params.walletAddress);
  if (!cleanAddr) {
    return { ok: false, txBytesB64: '', expectedSuiOut: 0, error: 'Invalid Sui address.' };
  }
  try {
    const routeRes = await fetch(AFTERMATH_ROUTER_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        coinInType: params.coinType,
        coinOutType: SUI_COIN_TYPE,
        coinInAmount: params.totalBalanceRaw,
      }),
      signal: AbortSignal.timeout(7000),
    });
    if (!routeRes.ok) throw new Error(`Aftermath route HTTP ${routeRes.status}`);
    const route = (await routeRes.json()) as { coinOut?: { amount?: string } };
    const outClean = String(route.coinOut?.amount ?? '0').replace(/n$/i, '');
    const outMist = /^\d+$/.test(outClean) ? BigInt(outClean) : 0n;
    if (outMist <= 0n) {
      return { ok: false, txBytesB64: '', expectedSuiOut: 0, error: 'No liquid DEX route for this dust token.' };
    }

    const txRes = await fetch(AFTERMATH_TX_V1_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        walletAddress: cleanAddr,
        completeRoute: route,
        slippage: params.slippageDecimal ?? 0.02,
        isSponsoredTx: false,
      }),
      signal: AbortSignal.timeout(7500),
    });
    if (!txRes.ok) throw new Error(`Aftermath tx build HTTP ${txRes.status}`);
    const txJson = (await txRes.json()) as { txKind?: string };
    if (!txJson.txKind) throw new Error('Missing txKind');

    const tx = Transaction.fromKind(txJson.txKind);
    tx.setSender(cleanAddr);
    const client = new SuiGraphQLClient({ url: getSuiGraphqlUrl('mainnet'), network: 'mainnet' });
    const bytes = await tx.build({ client });
    return {
      ok: true,
      tx,
      txBytesB64: bytesToBase64(bytes),
      expectedSuiOut: Number((Number(outMist) / 1e9).toFixed(6)),
    };
  } catch (err) {
    return {
      ok: false,
      txBytesB64: '',
      expectedSuiOut: 0,
      error: err instanceof Error ? err.message : 'Dust sweep build failed.',
    };
  }
}
