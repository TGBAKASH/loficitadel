import { Transaction } from '@mysten/sui/transactions';
import { SuiGraphQLClient } from '@mysten/sui/graphql';
import { normalizeStructTag } from '@lofi-citadel/ptb-checker';
import { LOFI_FOUNDATION_TREASURY, SUI_COIN_TYPE } from '@lofi-citadel/shared-types';
import { bytesToBase64 } from '@lofi-citadel/pqc-core';
import {
  AFTERMATH_TX_V1_URL,
  AFTERMATH_ROUTER_URL,
  fetchWalletCoinInventory,
  mistToSui,
  normalizeCoinTypeLookupKey,
  sharedSuiTransport,
  verifyAftermathTxCommandsAndMinOut,
  type EmptyKioskItem,
  type FragmentedCoinGroup,
  type OwnedCoinObject,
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

export interface GasCoinRef {
  readonly objectId: string;
  readonly version: string;
  readonly digest: string;
  readonly balanceRaw: bigint;
}

export interface IncineratorSelectionPlan {
  readonly zeroCoins: ZeroBalanceCoinItem[];
  readonly mergeGroups: FragmentedCoinGroup[];
  readonly quarantineObjectIds: string[];
  readonly emptyKiosks?: EmptyKioskItem[];
  readonly ownerAddress?: string;
  /** Optional explicit non-zero Coin<SUI> gas objects (prevents DuplicateObjectRef on destroy_zero<SUI>) */
  readonly explicitGasCoins?: GasCoinRef[];
  /** Optional percentage (0–5, default 0) of estimated gross rebate donated to Lofi Foundation clean water */
  readonly waterLegacyPct: number;
}

export interface SkippedIncineratorObject {
  readonly objectId: string;
  readonly label: string;
  readonly reason: string;
}

export interface IsolatedIncineratorDryRunResult {
  readonly receipt: IncineratorDryRunReceipt;
  readonly skippedObjects: SkippedIncineratorObject[];
}

export function isSuiCoinType(coinType: string): boolean {
  const norm = normalizeCoinTypeLookupKey(coinType);
  return norm === normalizeCoinTypeLookupKey(SUI_COIN_TYPE) || norm === '0x2::sui::sui';
}

/**
 * Tight validator-derived gas budget for low-SUI wallets (e.g. 0.005-0.02 SUI balance).
 * Adds 2M MIST safety margin over simulated computation + storage cost, bounded cleanly.
 */
export function computeTightGasBudget(computationCostMist: bigint, storageCostMist: bigint): bigint {
  const derived = computationCostMist + storageCostMist + 2_000_000n;
  if (derived < 3_000_000n) return 3_000_000n;
  if (derived > 50_000_000n) return 50_000_000n;
  return derived;
}

/**
 * Selects strictly non-zero Coin<SUI> gas payment objects NOT appearing anywhere in `excludedIds`.
 * Guarantees `destroy_zero<SUI>` can NEVER collide with wallet/SDK auto-selected gas (`DuplicateObjectRef`).
 */
export function pickNonZeroGasPayment(
  candidates: ReadonlyArray<GasCoinRef>,
  excludedIds: ReadonlySet<string>,
  maxCoins = 4,
): GasCoinRef[] {
  return candidates
    .filter((c) => c.balanceRaw > 0n && !excludedIds.has(c.objectId.toLowerCase()))
    .sort((a, b) => (b.balanceRaw > a.balanceRaw ? 1 : b.balanceRaw < a.balanceRaw ? -1 : 0))
    .slice(0, maxCoins);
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
    // Never reuse batch 0's explicitGasCoins refs in batch 1+ (object versions mutate after batch 0 executes!).
    explicitGasCoins: idx === 0 ? plan.explicitGasCoins : undefined,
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
  let gasPinned = false;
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
      gasPinned = true;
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

  // 1b. Explicit non-zero SUI gas pinning when destroying 0-balance Coin<SUI> without a SUI merge group
  // Prevents DuplicateObjectRef collisions with wallet/SDK auto-selected gas objects on Mainnet!
  const destroysZeroSui = plan.zeroCoins.some((z) => isSuiCoinType(z.coinType));
  if (!gasPinned && destroysZeroSui && (plan.explicitGasCoins?.length ?? 0) > 0) {
    const zeroSuiIds = new Set(plan.zeroCoins.map((z) => z.objectId.toLowerCase()));
    const safeGas = pickNonZeroGasPayment(plan.explicitGasCoins!, zeroSuiIds);
    if (safeGas.length > 0) {
      tx.setGasPayment(
        safeGas.map((c) => ({
          objectId: c.objectId,
          version: String(c.version),
          digest: c.digest,
        })),
      );
      for (const gp of safeGas) seenIds.add(gp.objectId.toLowerCase());
      gasPinned = true;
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

  // 4. Optional spam / junk quarantine to 0x0 (0 SUI rebate) — refuse empty/malformed IDs
  const protectedCapIds = new Set(
    (plan.emptyKiosks ?? []).map((ek) => ek.kioskCapId.toLowerCase()),
  );
  const dedupedQuarantine = plan.quarantineObjectIds.filter((id) => {
    const k = id.toLowerCase();
    if (!/^0x[0-9a-f]{1,64}$/.test(k)) return false;
    if (seenIds.has(k) || protectedCapIds.has(k)) return false;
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
    // Match live Sui Mainnet protocolConfigs storage_rebate_rate = 9999 bps (99.99%)!
    expectedGrossRebateMist += (BigInt(ek.storageRebateMist) * 9999n) / 10000n;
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

  // Fetch non-zero Coin<SUI> gas refs if destroying 0-balance SUI without a SUI merge group
  let explicitGasCoins = plan.explicitGasCoins;
  const needsZeroSuiGasPin =
    plan.zeroCoins.some((z) => isSuiCoinType(z.coinType)) &&
    !plan.mergeGroups.some((g) => g.isSui && g.extraToMerge.length > 0) &&
    !(explicitGasCoins && explicitGasCoins.length > 0);

  if (needsZeroSuiGasPin) {
    try {
      const inv = await fetchWalletCoinInventory(cleanSender, network, {
        coinTypeFilter: SUI_COIN_TYPE,
        maxPages: 2,
      });
      const suiObjs: OwnedCoinObject[] =
        inv.coinsByType.get(normalizeCoinTypeLookupKey(SUI_COIN_TYPE)) ?? [];
      explicitGasCoins = suiObjs.map((c) => ({
        objectId: c.objectId,
        version: c.version,
        digest: c.digest,
        balanceRaw: c.balanceRaw,
      }));
    } catch {
      // non-fatal; proceed with default RPC gas estimation
    }
  }

  const built = buildIncineratorPtb({
    ...plan,
    explicitGasCoins,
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

    // Pin tight validator-derived gas budget so low-SUI wallets (0.005–0.02 SUI) succeed!
    if (ok) {
      built.tx.setGasBudget(computeTightGasBudget(comp, stor));
    }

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
  simulateFn: (
    p: IncineratorSelectionPlan,
    addr: string,
    net: SuiNetwork,
  ) => Promise<IncineratorDryRunReceipt> = dryRunIncineratorPtb,
): Promise<IncineratorBatchDryRunSummary & { skippedObjects: SkippedIncineratorObject[] }> {
  const chunks = chunkIncineratorPlan(plan);
  if (chunks.length === 0) {
    const isolated = await dryRunIncineratorWithIsolation(plan, senderAddress, network, simulateFn);
    const ok = isolated.receipt.ok;
    return {
      batches: [isolated.receipt],
      skippedObjects: isolated.skippedObjects,
      totalBatches: 1,
      totalDeletedEstimate: ok ? isolated.receipt.deletedEstimate : 0,
      totalNetProfitSui: ok ? isolated.receipt.netProfitSui : 0,
      totalStorageRebateSui: ok ? isolated.receipt.storageRebateSui : 0,
      totalGasGrossSui: ok ? isolated.receipt.gasFeeGrossSui : 0,
      allOk: ok,
    };
  }

  const results: IncineratorDryRunReceipt[] = [];
  const skippedAll: SkippedIncineratorObject[] = [];
  for (const chunk of chunks) {
    const isolated = await dryRunIncineratorWithIsolation(chunk, senderAddress, network, simulateFn);
    results.push(isolated.receipt);
    skippedAll.push(...isolated.skippedObjects);
  }

  const okBatches = results.filter((b) => b.ok);
  return {
    batches: results,
    skippedObjects: skippedAll,
    totalBatches: results.length,
    totalDeletedEstimate: okBatches.reduce((a, b) => a + b.deletedEstimate, 0),
    totalNetProfitSui: Number(okBatches.reduce((a, b) => a + b.netProfitSui, 0).toFixed(6)),
    totalStorageRebateSui: Number(okBatches.reduce((a, b) => a + b.storageRebateSui, 0).toFixed(6)),
    totalGasGrossSui: Number(okBatches.reduce((a, b) => a + b.gasFeeGrossSui, 0).toFixed(6)),
    allOk: results.every((b) => b.ok),
  };
}

/**
 * Fault-Isolating Bisection (`dryRunIncineratorWithIsolation`):
 * If a batch fails simulation due to a frozen DenyList/regulated coin or restricted object,
 * bisects the candidate items to isolate and skip ONLY the offending object(s), returning
 * a clean verified profitable PTB for everything else!
 */
export async function dryRunIncineratorWithIsolation(
  plan: IncineratorSelectionPlan,
  senderAddress: string,
  network: SuiNetwork,
  simulateFn: (
    p: IncineratorSelectionPlan,
    addr: string,
    net: SuiNetwork,
  ) => Promise<IncineratorDryRunReceipt> = dryRunIncineratorPtb,
): Promise<IsolatedIncineratorDryRunResult> {
  const initial = await simulateFn(plan, senderAddress, network);
  if (initial.ok) {
    return { receipt: initial, skippedObjects: [] };
  }

  // Only bisect if there are multiple items worth isolating
  const skippedObjects: SkippedIncineratorObject[] = [];
  const totalItems =
    plan.zeroCoins.length +
    plan.mergeGroups.length +
    plan.quarantineObjectIds.length +
    (plan.emptyKiosks?.length ?? 0);
  if (totalItems <= 1) {
    return { receipt: initial, skippedObjects };
  }

  const bisectZeroCoins = async (coins: ZeroBalanceCoinItem[]): Promise<ZeroBalanceCoinItem[]> => {
    if (coins.length === 0) return [];
    const test = await simulateFn(
      { zeroCoins: coins, mergeGroups: [], quarantineObjectIds: [], waterLegacyPct: 0, explicitGasCoins: plan.explicitGasCoins },
      senderAddress,
      network,
    );
    if (test.ok) return coins;
    if (coins.length === 1) {
      skippedObjects.push({
        objectId: coins[0]!.objectId,
        label: coins[0]!.symbol,
        reason: test.error ?? 'Frozen or restricted object (e.g. DenyList)',
      });
      return [];
    }
    const mid = Math.floor(coins.length / 2);
    const left = await bisectZeroCoins(coins.slice(0, mid));
    const right = await bisectZeroCoins(coins.slice(mid));
    return [...left, ...right];
  };

  const validMergeGroups: FragmentedCoinGroup[] = [];
  for (const g of plan.mergeGroups) {
    const test = await simulateFn(
      { zeroCoins: [], mergeGroups: [g], quarantineObjectIds: [], waterLegacyPct: 0, explicitGasCoins: plan.explicitGasCoins },
      senderAddress,
      network,
    );
    if (test.ok) validMergeGroups.push(g);
    else {
      skippedObjects.push({
        objectId: g.primaryKeep.objectId,
        label: `${g.symbol} group`,
        reason: test.error ?? 'Coin group restricted or frozen',
      });
    }
  }

  const bisectKiosks = async (kiosks: NonNullable<IncineratorSelectionPlan['emptyKiosks']>): Promise<NonNullable<IncineratorSelectionPlan['emptyKiosks']>> => {
    if (kiosks.length === 0) return [];
    const test = await simulateFn(
      { zeroCoins: [], mergeGroups: [], quarantineObjectIds: [], emptyKiosks: kiosks, waterLegacyPct: 0, explicitGasCoins: plan.explicitGasCoins },
      senderAddress,
      network,
    );
    if (test.ok) return kiosks;
    if (kiosks.length === 1) {
      skippedObjects.push({
        objectId: kiosks[0]!.kioskId,
        label: 'Empty Kiosk',
        reason: test.error ?? 'Kiosk cannot be closed (may still contain items or dynamic fields)',
      });
      return [];
    }
    const mid = Math.floor(kiosks.length / 2);
    const left = await bisectKiosks(kiosks.slice(0, mid));
    const right = await bisectKiosks(kiosks.slice(mid));
    return [...left, ...right];
  };

  const bisectQuarantine = async (ids: string[]): Promise<string[]> => {
    if (ids.length === 0) return [];
    const test = await simulateFn(
      { zeroCoins: [], mergeGroups: [], quarantineObjectIds: ids, waterLegacyPct: 0, explicitGasCoins: plan.explicitGasCoins },
      senderAddress,
      network,
    );
    if (test.ok) return ids;
    if (ids.length === 1) {
      skippedObjects.push({
        objectId: ids[0]!,
        label: `Spam ${ids[0]!.slice(0, 10)}…`,
        reason: test.error ?? 'Object is non-transferable (key-only) or locked',
      });
      return [];
    }
    const mid = Math.floor(ids.length / 2);
    const left = await bisectQuarantine(ids.slice(0, mid));
    const right = await bisectQuarantine(ids.slice(mid));
    return [...left, ...right];
  };

  const validZeroCoins = await bisectZeroCoins(plan.zeroCoins);
  const validEmptyKiosks = await bisectKiosks(plan.emptyKiosks ?? []);
  const validQuarantineIds = await bisectQuarantine(plan.quarantineObjectIds);
  const cleanPlan: IncineratorSelectionPlan = {
    ...plan,
    zeroCoins: validZeroCoins,
    mergeGroups: validMergeGroups,
    emptyKiosks: validEmptyKiosks,
    quarantineObjectIds: validQuarantineIds,
  };
  const finalReceipt = await simulateFn(cleanPlan, senderAddress, network);
  return { receipt: finalReceipt, skippedObjects };
}

async function readBoundedRouterJson(res: Response, maxBytes = 1024 * 1024): Promise<unknown> {
  const len = Number(res.headers.get('content-length') ?? '0');
  if (Number.isFinite(len) && len > maxBytes) {
    throw new Error('Router payload exceeded safety cap.');
  }
  if (!res.body) {
    const text = await res.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) throw new Error('Router payload exceeded safety cap.');
    return JSON.parse(text);
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error('Router payload exceeded safety cap.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    merged.set(c, off);
    off += c.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(merged));
}

/**
 * Atomic Dust-to-SUI Sweep PTB Builder (`buildDustSweepToSuiPtb`):
 * Quotes swapping a selected dust `Coin<T>` balance into native `SUI` via Aftermath v1
 * so users reclaim both token market value AND 99.99% storage rebate in a single PTB!
 * Verified end-to-end via `verifyAftermathTxCommandsAndMinOut` (canonical BCS + intent checks).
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
  const normCoinType = normalizeStructTag(params.coinType, { lowercaseIdentifiers: false });
  if (!normCoinType) {
    return { ok: false, txBytesB64: '', expectedSuiOut: 0, error: 'Invalid coin type tag.' };
  }
  const cleanBalRaw = params.totalBalanceRaw.trim();
  if (!/^[1-9]\d*$/.test(cleanBalRaw)) {
    return { ok: false, txBytesB64: '', expectedSuiOut: 0, error: 'Invalid dust balance amount.' };
  }
  try {
    const routeRes = await fetch(AFTERMATH_ROUTER_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        coinInType: normCoinType,
        coinOutType: SUI_COIN_TYPE,
        coinInAmount: cleanBalRaw,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(7000),
    });
    if (!routeRes.ok) throw new Error(`Aftermath route HTTP ${routeRes.status}`);
    const route = (await readBoundedRouterJson(routeRes)) as { coinOut?: { amount?: string } };
    const outClean = String(route.coinOut?.amount ?? '0').replace(/n$/i, '');
    const outMist = /^\d+$/.test(outClean) ? BigInt(outClean) : 0n;
    if (outMist <= 0n) {
      return { ok: false, txBytesB64: '', expectedSuiOut: 0, error: 'No liquid DEX route for this dust token.' };
    }

    const rawSlip = typeof params.slippageDecimal === 'number' && Number.isFinite(params.slippageDecimal)
      ? params.slippageDecimal
      : 0.02;
    const safeSlippage = Math.max(0.005, Math.min(0.05, rawSlip));
    const txRes = await fetch(AFTERMATH_TX_V1_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        walletAddress: cleanAddr,
        completeRoute: route,
        slippage: safeSlippage,
        isSponsoredTx: false,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(7500),
    });
    if (!txRes.ok) throw new Error(`Aftermath tx build HTTP ${txRes.status}`);
    const txJson = (await readBoundedRouterJson(txRes)) as { txKind?: string };
    if (!txJson.txKind) throw new Error('Missing txKind');

    const tx = Transaction.fromKind(txJson.txKind);
    tx.setSender(cleanAddr);
    const client = new SuiGraphQLClient({ url: getSuiGraphqlUrl('mainnet'), network: 'mainnet' });
    const bytes = await tx.build({ client });
    const sim = await sharedSuiTransport.simulateRawTransaction('mainnet', bytes);
    if (!sim.success) {
      return {
        ok: false,
        txBytesB64: '',
        expectedSuiOut: 0,
        error: sim.error ?? 'Dust sweep simulation failed.',
      };
    }
    const minOutMist = (outMist * BigInt(Math.round((1 - safeSlippage) * 10_000))) / 10_000n;
    const guardError = verifyAftermathTxCommandsAndMinOut({
      builtBytes: bytes,
      tx,
      senderAddress: cleanAddr,
      fromCoinType: params.coinType,
      toCoinType: SUI_COIN_TYPE,
      toDecimals: 9,
      minOutRaw: minOutMist,
      maxFromSpendRaw: BigInt(cleanBalRaw),
      allowWaterTreasury: false,
      sim,
    });
    if (guardError) {
      return {
        ok: false,
        txBytesB64: '',
        expectedSuiOut: 0,
        error: guardError,
      };
    }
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
