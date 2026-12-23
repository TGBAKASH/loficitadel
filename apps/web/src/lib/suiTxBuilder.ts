import { Transaction } from '@mysten/sui/transactions';
import { SuiGraphQLClient } from '@mysten/sui/graphql';
import { bytesToBase64 } from '@lofi-citadel/pqc-core';
import {
  detectAddressPoisoning,
  normalizeSuiAddress,
  signAndExecuteSuiTransaction,
  type DiscoveredSuiWallet,
} from './walletStandard';

/**
 * Real `@mysten/sui` v3.2 PTB Transaction Builder & GraphQL Dry-Run Firewall (`suiTxBuilder.ts`).
 * Uses `SuiGraphQLClient` (live 2026 transport; public JSON-RPC fullnodes are deprecated).
 * Builds authentic Sui programmable transactions, simulates them via GraphQL
 * for human-readable balance-diff inspection, and hands the real `Transaction` instance
 * to `signAndExecuteSuiTransaction` ONLY after explicit Clear Signing verification.
 */

export interface DryRunSummary {
  ok: boolean;
  network: 'mainnet' | 'testnet';
  txBytesB64: string;
  gasComputationMist: string;
  gasStorageMist: string;
  netGasMist: string;
  balanceChanges: Array<{ owner: string; coinType: string; amount: string }>;
  error?: string;
}

export function getSuiGraphqlUrl(network: 'mainnet' | 'testnet'): string {
  return network === 'mainnet'
    ? 'https://graphql.mainnet.sui.io/graphql'
    : 'https://graphql.testnet.sui.io/graphql';
}

export function buildSuiDonationTx(params: {
  recipient: string;
  expectedRecipient: string;
  amountMist: bigint;
}): { ok: true; tx: Transaction } | { ok: false; error: string } {
  if (params.amountMist <= 0n) {
    return { ok: false, error: 'Donation amount must be greater than 0 MIST.' };
  }
  const poison = detectAddressPoisoning(params.expectedRecipient, params.recipient);
  if (poison.suspicious) {
    return { ok: false, error: poison.reason ?? 'Recipient failed anti-poisoning check.' };
  }
  const cleanRecipient = normalizeSuiAddress(params.recipient);
  if (!cleanRecipient) {
    return { ok: false, error: 'Invalid Sui recipient address.' };
  }
  const tx = new Transaction();
  const [coin] = tx.splitCoins(tx.gas, [params.amountMist]);
  tx.transferObjects([coin], cleanRecipient);
  return { ok: true, tx };
}

export function buildMoveCallTx(params: {
  packageId: string;
  module: string;
  fn: string;
  typeArguments?: string[];
  pureArgs?: string[];
}): { ok: true; tx: Transaction } | { ok: false; error: string } {
  const pkg = normalizeSuiAddress(params.packageId);
  if (!pkg) return { ok: false, error: 'Invalid Move package ID.' };
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(params.module) || !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(params.fn)) {
    return { ok: false, error: 'Invalid Move module or function identifier.' };
  }
  const tx = new Transaction();
  tx.moveCall({
    target: `${pkg}::${params.module}::${params.fn}`,
    typeArguments: params.typeArguments ?? [],
    arguments: (params.pureArgs ?? []).map((v) => tx.pure.string(v)),
  });
  return { ok: true, tx };
}

export async function dryRunSuiTransaction(
  tx: Transaction,
  senderAddress: string,
  network: 'mainnet' | 'testnet',
): Promise<DryRunSummary> {
  const cleanSender = normalizeSuiAddress(senderAddress);
  if (!cleanSender) {
    return {
      ok: false,
      network,
      txBytesB64: '',
      gasComputationMist: '0',
      gasStorageMist: '0',
      netGasMist: '0',
      balanceChanges: [],
      error: 'Invalid sender address.',
    };
  }
  try {
    tx.setSender(cleanSender);
    const client = new SuiGraphQLClient({ url: getSuiGraphqlUrl(network), network });
    const bytes = await tx.build({ client });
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
    const ok = sim.$kind === 'Transaction' && txData.effects?.status.success !== false;
    return {
      ok,
      network,
      txBytesB64: b64,
      gasComputationMist: comp.toString(),
      gasStorageMist: stor.toString(),
      netGasMist: (comp + stor - reb).toString(),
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
      gasComputationMist: '0',
      gasStorageMist: '0',
      netGasMist: '0',
      balanceChanges: [],
      error: err instanceof Error ? err.message : 'dry_run_failed',
    };
  }
}

export async function clearSignAndSubmitBuiltTx(params: {
  entry: DiscoveredSuiWallet;
  network: 'mainnet' | 'testnet';
  tx: Transaction;
  dryRun: DryRunSummary;
  accountAddress: string;
}) {
  return signAndExecuteSuiTransaction({
    entry: params.entry,
    expectedChain: `sui:${params.network}`,
    targetChain: `sui:${params.network}`,
    txBytesB64: params.dryRun.txBytesB64,
    dryRunVerified: params.dryRun.ok && params.dryRun.txBytesB64.length >= 16,
    accountAddress: params.accountAddress,
    transactionObject: params.tx,
  });
}
