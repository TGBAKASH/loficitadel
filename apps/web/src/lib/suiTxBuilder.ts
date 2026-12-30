import { Transaction } from '@mysten/sui/transactions';
import { bytesToBase64 } from '@lofi-citadel/pqc-core';
import { sharedSuiTransport } from '@lofi-citadel/sui-engine';
import {
  detectAddressPoisoning,
  normalizeSuiAddress,
  sha256Hex,
  signAndExecuteSuiTransaction,
  type DiscoveredSuiWallet,
} from './walletStandard';

/**
 * Real `@mysten/sui` v3.2 PTB Transaction Builder & GraphQL Dry-Run Firewall (`suiTxBuilder.ts`).
 * - Simulates via Sui GraphQL `simulateTransaction`
 * - Pins `txBytesSha256` from the exact simulated bytes
 * - Re-verifies `tx.getData().sender === accountAddress` AND SHA-256 byte equality before signing
 */

export interface DryRunSummary {
  ok: boolean;
  network: 'mainnet' | 'testnet';
  txBytesB64: string;
  txBytesSha256: string;
  senderAddress: string;
  gasComputationMist: string;
  gasStorageMist: string;
  netGasMist: string;
  balanceChanges: Array<{ owner: string; coinType: string; amount: string }>;
  objectTypes?: Record<string, string>;
  error?: string;
}

export function getSuiGraphqlUrl(network: 'mainnet' | 'testnet'): string {
  return sharedSuiTransport.getActiveGraphqlUrl(network);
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
  allowedPackageIds?: readonly string[];
  typeArguments?: string[];
  pureArgs?: string[];
}): { ok: true; tx: Transaction } | { ok: false; error: string } {
  const pkg = normalizeSuiAddress(params.packageId);
  if (!pkg) return { ok: false, error: 'Invalid Move package ID.' };
  if (params.allowedPackageIds && params.allowedPackageIds.length > 0) {
    const normAllowed = params.allowedPackageIds.map((id) => normalizeSuiAddress(id)).filter(Boolean);
    if (!normAllowed.includes(pkg)) {
      return { ok: false, error: `Package ${pkg.slice(0, 10)}… is not in the allowed Move package list.` };
    }
  }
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
      txBytesSha256: '',
      senderAddress: '',
      gasComputationMist: '0',
      gasStorageMist: '0',
      netGasMist: '0',
      balanceChanges: [],
      error: 'Invalid sender address.',
    };
  }
  try {
    tx.setSender(cleanSender);
    const client = sharedSuiTransport.getGraphQLClient(network);
    const bytes = await tx.build({ client });
    const b64 = bytesToBase64(bytes);
    const digestHex = sha256Hex(bytes);
    const sim = await client.simulateTransaction({
      transaction: bytes,
      include: { effects: true, balanceChanges: true, objectTypes: true },
    });
    const txData = sim.$kind === 'Transaction' ? sim.Transaction : sim.FailedTransaction;
    const gas = txData.effects?.gasUsed;
    const comp = BigInt(gas?.computationCost ?? '0');
    const stor = BigInt(gas?.storageCost ?? '0');
    const reb = BigInt(gas?.storageRebate ?? '0');
    const ok = sim.$kind === 'Transaction' && txData.effects?.status.success !== false;
    const rawObjectTypes = (txData as { objectTypes?: Record<string, string> }).objectTypes;
    return {
      ok,
      network,
      txBytesB64: b64,
      txBytesSha256: digestHex,
      senderAddress: cleanSender,
      gasComputationMist: comp.toString(),
      gasStorageMist: stor.toString(),
      netGasMist: (comp + stor - reb).toString(),
      balanceChanges: (txData.balanceChanges ?? []).map((bc) => ({
        owner: bc.address,
        coinType: bc.coinType,
        amount: bc.amount,
      })),
      ...(rawObjectTypes && typeof rawObjectTypes === 'object' ? { objectTypes: rawObjectTypes } : {}),
      error: ok ? undefined : (txData.effects?.status.error?.message ?? 'simulation_failed'),
    };
  } catch (err) {
    return {
      ok: false,
      network,
      txBytesB64: '',
      txBytesSha256: '',
      senderAddress: cleanSender,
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
  const normAccount = normalizeSuiAddress(params.accountAddress);
  const normTxSender = normalizeSuiAddress(params.tx.getData().sender ?? '');
  if (!normAccount || !normTxSender || normAccount !== normTxSender) {
    return {
      ok: false,
      errors: [
        `Sender mismatch: transaction was built for ${normTxSender ? `${normTxSender.slice(0, 8)}…` : 'unset'}, connected account is ${normAccount ? `${normAccount.slice(0, 8)}…` : 'invalid'}. Re-simulate before signing.`,
      ],
    };
  }
  if (params.dryRun.senderAddress && normalizeSuiAddress(params.dryRun.senderAddress) !== normAccount) {
    return {
      ok: false,
      errors: ['Dry-run simulation belongs to a different wallet address. Re-simulate before signing.'],
    };
  }

  let actualSha256 = '';
  try {
    const client = sharedSuiTransport.getGraphQLClient(params.network);
    const rebuilt = await params.tx.build({ client });
    actualSha256 = sha256Hex(rebuilt);
  } catch (err) {
    return {
      ok: false,
      errors: [err instanceof Error ? err.message : 'Could not re-verify transaction bytes before signing.'],
    };
  }

  return signAndExecuteSuiTransaction({
    entry: params.entry,
    expectedChain: `sui:${params.network}`,
    targetChain: `sui:${params.network}`,
    txBytesB64: params.dryRun.txBytesB64,
    dryRunVerified: params.dryRun.ok && params.dryRun.txBytesB64.length >= 16,
    accountAddress: params.accountAddress,
    expectedTxBytesSha256: params.dryRun.txBytesSha256,
    actualTxBytesSha256: actualSha256,
    transactionObject: params.tx,
  });
}
