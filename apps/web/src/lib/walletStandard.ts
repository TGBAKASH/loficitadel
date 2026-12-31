import { getWallets, type Wallet, type WalletAccount } from '@mysten/wallet-standard';
import { sha256 } from '@noble/hashes/sha2.js';
import { sharedSuiTransport } from '@lofi-citadel/sui-engine';

/**
 * Hardened Sui Wallet Standard helper (`walletStandard.ts`).
 * - Discovers Slush, Suiet, Nightly, OKX Wallet, Backpack, etc. directly via Wallet Standard.
 *   (Note: Phantom sunsetted Sui support on 2026-09-24.)
 * - Passes the REAL `WalletAccount` object (`publicKey`, `chains`, `features`) during signing.
 * - Supports both v2 `sui:signAndExecuteTransaction` and v1 `sui:signAndExecuteTransactionBlock`.
 * - Verifies wallet account ownership, declared chain membership, and optional SHA-256 byte equality.
 * - Subscribes to `standard:events` so account switches/disconnects inside extensions stay in sync.
 */

export interface DiscoveredSuiWallet {
  name: string;
  icon: string;
  wallet: Wallet;
}

const SUI_ADDR_RE = /^0x[0-9a-fA-F]{1,64}$/;

export function discoverSuiWallets(): DiscoveredSuiWallet[] {
  if (typeof window === 'undefined') return [];
  try {
    const all = getWallets().get();
    return all
      .filter((w) =>
        w.chains.some((c) => c.startsWith('sui:')) ||
        'sui:signTransaction' in w.features ||
        'sui:signAndExecuteTransaction' in w.features ||
        'sui:signAndExecuteTransactionBlock' in w.features,
      )
      .map((w) => ({
        name: w.name,
        icon: w.icon,
        wallet: w,
      }));
  } catch {
    return [];
  }
}

export function findConnectedWalletAccount(
  entry: DiscoveredSuiWallet | null | undefined,
  address: string | null | undefined,
): WalletAccount | null {
  if (!entry || !address) return null;
  const target = normalizeSuiAddress(address);
  if (!target) return null;
  for (const acct of entry.wallet.accounts ?? []) {
    if (normalizeSuiAddress(acct.address) === target) {
      return acct;
    }
  }
  return null;
}

export function subscribeWalletEvents(
  entry: DiscoveredSuiWallet,
  onChange: (accounts: readonly WalletAccount[], chains: readonly string[]) => void,
): () => void {
  const eventsFeat = entry.wallet.features['standard:events'] as
    | {
        on: (
          event: 'change',
          listener: (props: { accounts?: readonly WalletAccount[]; chains?: readonly string[] }) => void,
        ) => () => void;
      }
    | undefined;
  if (!eventsFeat?.on) return () => {};
  try {
    return eventsFeat.on('change', (props) => {
      onChange(props.accounts ?? entry.wallet.accounts, props.chains ?? entry.wallet.chains);
    });
  } catch {
    return () => {};
  }
}

export async function connectSuiWallet(entry: DiscoveredSuiWallet): Promise<string | null> {
  const connectFeat = entry.wallet.features['standard:connect'] as
    | { connect: () => Promise<{ accounts: readonly { address: string }[] }> }
    | undefined;
  if (!connectFeat) return null;
  const res = await connectFeat.connect();
  return res.accounts[0]?.address ?? null;
}

export function normalizeSuiAddress(address: string): string | null {
  const clean = address.trim().toLowerCase();
  if (!SUI_ADDR_RE.test(clean)) return null;
  return `0x${clean.slice(2).padStart(64, '0')}`;
}

export function isValidSuiAddress(address: string): boolean {
  return normalizeSuiAddress(address) !== null;
}

export function sha256Hex(bytes: Uint8Array): string {
  const digest = sha256(bytes);
  let hex = '';
  for (let i = 0; i < digest.length; i += 1) {
    hex += digest[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Detects vanity prefix+suffix address-poisoning swaps (e.g. clipboard clipper
 * substituting an attacker address sharing first-4 & last-4 hex characters).
 */
export function detectAddressPoisoning(expectedAddress: string, candidateAddress: string): {
  suspicious: boolean;
  reason?: string;
} {
  const exp = normalizeSuiAddress(expectedAddress);
  const cand = normalizeSuiAddress(candidateAddress);
  if (!exp || !cand) return { suspicious: true, reason: 'Invalid Sui address format.' };
  if (exp === cand) return { suspicious: false };
  if (exp.slice(0, 6) === cand.slice(0, 6) && exp.slice(-4) === cand.slice(-4)) {
    return {
      suspicious: true,
      reason: 'Vanity prefix/suffix match with different full address (possible address poisoning or clipper).',
    };
  }
  return { suspicious: true, reason: 'Recipient address does not match expected address.' };
}

/**
 * Pre-flight clear-signing guard defending against Bybit/WazirX-style UI-spoofed / blind-signing requests.
 */
export function verifyClearSigningPayload(input: {
  expectedChain: `sui:${'mainnet' | 'testnet'}`;
  targetChain: string;
  txBytesB64: string;
  dryRunVerified: boolean;
  expectedTxBytesSha256?: string;
  actualTxBytesSha256?: string;
}): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (input.targetChain !== input.expectedChain) {
    errors.push(`Chain mismatch: expected ${input.expectedChain}, got ${input.targetChain}.`);
  }
  if (!input.dryRunVerified) {
    errors.push('Blind signing blocked: complete PTB dry-run balance-diff inspection first.');
  }
  if (!input.txBytesB64 || input.txBytesB64.length < 16 || !/^[A-Za-z0-9+/=]+$/.test(input.txBytesB64)) {
    errors.push('Malformed transaction payload bytes.');
  }
  if (
    input.expectedTxBytesSha256 &&
    (!input.actualTxBytesSha256 || input.expectedTxBytesSha256 !== input.actualTxBytesSha256)
  ) {
    errors.push('Transaction bytes changed after dry-run simulation — re-simulate before signing.');
  }
  return { ok: errors.length === 0, errors };
}

export async function disconnectSuiWallet(entry: DiscoveredSuiWallet): Promise<void> {
  const discFeat = entry.wallet.features['standard:disconnect'] as
    | { disconnect: () => Promise<void> }
    | undefined;
  if (discFeat) {
    await discFeat.disconnect();
  }
}

export interface WalletTxHistoryRecord {
  id: string;
  network: 'mainnet' | 'testnet' | 'sandbox';
  kind: 'dry_run_sim' | 'wallet_tx';
  label: string;
  digest?: string;
  status: 'simulated' | 'pending' | 'success' | 'failed';
  createdAtMs: number;
  error?: string;
}

export function detectWalletChains(entry: DiscoveredSuiWallet): string[] {
  return entry.wallet.chains.filter((c) => c.startsWith('sui:'));
}

/**
 * Executes a Wallet Standard `sui:signAndExecuteTransaction` (v2) or
 * `sui:signAndExecuteTransactionBlock` (v1) request ONLY after passing:
 *   1. Strict Clear Signing guard (chain, dry-run verified, base64, optional SHA-256 byte equality)
 *   2. Exact connected `WalletAccount` lookup in `entry.wallet.accounts`
 *   3. Wallet declared chain compatibility check (when wallet declares Sui chains)
 */
export async function signAndExecuteSuiTransaction(params: {
  entry: DiscoveredSuiWallet;
  expectedChain: `sui:${'mainnet' | 'testnet'}`;
  targetChain: `sui:${'mainnet' | 'testnet'}`;
  txBytesB64: string;
  dryRunVerified: boolean;
  accountAddress: string;
  expectedTxBytesSha256?: string;
  actualTxBytesSha256?: string;
  transactionObject?: { toJSON: () => Promise<string> };
}): Promise<{ ok: boolean; digest?: string; errors: string[] }> {
  const guard = verifyClearSigningPayload({
    expectedChain: params.expectedChain,
    targetChain: params.targetChain,
    txBytesB64: params.txBytesB64,
    dryRunVerified: params.dryRunVerified,
    expectedTxBytesSha256: params.expectedTxBytesSha256,
    actualTxBytesSha256: params.actualTxBytesSha256,
  });
  if (!guard.ok) return { ok: false, errors: guard.errors };
  if (!params.transactionObject) {
    return {
      ok: false,
      errors: ['Wallet Standard requires a built Transaction object (not raw base64 bytes) for signing.'],
    };
  }

  const realAccount = findConnectedWalletAccount(params.entry, params.accountAddress);
  if (!realAccount) {
    return {
      ok: false,
      errors: [`Account ${params.accountAddress.slice(0, 8)}… is not connected in ${params.entry.name}. Connect it first.`],
    };
  }

  const declaredSuiChains = detectWalletChains(params.entry);
  if (declaredSuiChains.length > 0 && !declaredSuiChains.includes(params.targetChain)) {
    return {
      ok: false,
      errors: [`${params.entry.name} does not expose ${params.targetChain} (declared: ${declaredSuiChains.join(', ')}). Switch network inside your wallet.`],
    };
  }
  const accountSuiChains = (realAccount.chains ?? []).filter((c) => c.startsWith('sui:'));
  if (accountSuiChains.length > 0 && !accountSuiChains.includes(params.targetChain)) {
    return {
      ok: false,
      errors: [
        `Account in ${params.entry.name} is active on ${accountSuiChains.join(', ')}, not ${params.targetChain}. Please switch your wallet to Sui Mainnet and retry.`,
      ],
    };
  }

  const v2Feat = params.entry.wallet.features['sui:signAndExecuteTransaction'] as
    | {
        signAndExecuteTransaction: (input: {
          transaction: { toJSON: () => Promise<string> };
          account: WalletAccount;
          chain: string;
        }) => Promise<{ digest?: string }>;
      }
    | undefined;

  const v1Feat = params.entry.wallet.features['sui:signAndExecuteTransactionBlock'] as
    | {
        signAndExecuteTransactionBlock: (input: {
          transactionBlock: { toJSON: () => Promise<string> };
          account: WalletAccount;
          chain: string;
        }) => Promise<{ digest?: string }>;
      }
    | undefined;

  if (!v2Feat && !v1Feat) {
    return {
      ok: false,
      errors: ['Connected wallet does not implement sui:signAndExecuteTransaction or v1 fallback.'],
    };
  }

  try {
    const res = v2Feat
      ? await v2Feat.signAndExecuteTransaction({
          transaction: params.transactionObject,
          account: realAccount,
          chain: params.targetChain,
        })
      : await v1Feat!.signAndExecuteTransactionBlock({
          transactionBlock: params.transactionObject,
          account: realAccount,
          chain: params.targetChain,
        });
    return res.digest
      ? { ok: true, digest: res.digest, errors: [] }
      : { ok: false, errors: ['Wallet returned no transaction digest.'] };
  } catch (err) {
    return { ok: false, errors: [err instanceof Error ? err.message : 'Wallet signature rejected.'] };
  }
}

export async function pollSuiTxStatusLive(
  digest: string,
  network: 'mainnet' | 'testnet',
): Promise<{ status: 'success' | 'failed' | 'pending'; error?: string }> {
  if (!/^[A-Za-z0-9]{20,64}$/.test(digest.trim())) {
    return { status: 'failed', error: 'Invalid Sui transaction digest format.' };
  }
  try {
    // Sui public fullnodes deprecated JSON-RPC (-32601) — query pooled GraphQL transport.
    const res = await sharedSuiTransport.graphql<{
      transaction?: { effects?: { status?: string } } | null;
    }>(
      network,
      'query($d: String!) { transaction(digest: $d) { effects { status } } }',
      { d: digest.trim() },
      { timeoutMs: 6000, maxRetries: 1 },
    );
    const effStatus = res.data?.transaction?.effects?.status?.toUpperCase();
    if (effStatus === 'SUCCESS') return { status: 'success' };
    if (effStatus === 'FAILURE') return { status: 'failed', error: 'Transaction failed on-chain.' };
    return { status: 'pending' };
  } catch (err) {
    return { status: 'pending', error: err instanceof Error ? err.message : 'network_error' };
  }
}
