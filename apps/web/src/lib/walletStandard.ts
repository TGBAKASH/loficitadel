import { getWallets, type Wallet } from '@mysten/wallet-standard';

/**
 * Lightweight Sui Wallet Standard helper (`walletStandard.ts`).
 * Zero Radix/React-version bloat — discovers Slush, Sui Wallet, Phantom, Nightly, etc.
 * directly when installed, and gracefully falls back to Read-Only / Guest Sandbox!
 */

export interface DiscoveredSuiWallet {
  name: string;
  icon: string;
  wallet: Wallet;
}

export function discoverSuiWallets(): DiscoveredSuiWallet[] {
  if (typeof window === 'undefined') return [];
  try {
    const all = getWallets().get();
    return all
      .filter((w) =>
        w.chains.some((c) => c.startsWith('sui:')) ||
        'sui:signTransaction' in w.features ||
        'standard:connect' in w.features,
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

export async function connectSuiWallet(entry: DiscoveredSuiWallet): Promise<string | null> {
  const connectFeat = entry.wallet.features['standard:connect'] as
    | { connect: () => Promise<{ accounts: readonly { address: string }[] }> }
    | undefined;
  if (!connectFeat) return null;
  const res = await connectFeat.connect();
  return res.accounts[0]?.address ?? null;
}

const SUI_ADDR_RE = /^0x[0-9a-fA-F]{1,64}$/;

export function normalizeSuiAddress(address: string): string | null {
  const clean = address.trim().toLowerCase();
  if (!SUI_ADDR_RE.test(clean)) return null;
  return `0x${clean.slice(2).padStart(64, '0')}`;
}

export function isValidSuiAddress(address: string): boolean {
  return normalizeSuiAddress(address) !== null;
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
 * Pre-flight clear-signing guard defending against Bybit-style UI-spoofed / blind-signing requests.
 */
export function verifyClearSigningPayload(input: {
  expectedChain: `sui:${'mainnet' | 'testnet'}`;
  targetChain: string;
  txBytesB64: string;
  dryRunVerified: boolean;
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
 * Executes a Wallet Standard `sui:signAndExecuteTransaction` request ONLY after
 * passing the strict Clear Signing guard (`expectedChain === targetChain`, dry-run verified, valid base64).
 * Requires a real Wallet Standard `transactionObject` (e.g. `@mysten/sui` `Transaction`) when
 * submitting to browser wallets so raw BCS bytes are never disguised as `toJSON()`.
 */
export async function signAndExecuteSuiTransaction(params: {
  entry: DiscoveredSuiWallet;
  expectedChain: `sui:${'mainnet' | 'testnet'}`;
  targetChain: `sui:${'mainnet' | 'testnet'}`;
  txBytesB64: string;
  dryRunVerified: boolean;
  accountAddress: string;
  transactionObject?: { toJSON: () => Promise<string> };
}): Promise<{ ok: boolean; digest?: string; errors: string[] }> {
  const guard = verifyClearSigningPayload({
    expectedChain: params.expectedChain,
    targetChain: params.targetChain,
    txBytesB64: params.txBytesB64,
    dryRunVerified: params.dryRunVerified,
  });
  if (!guard.ok) return { ok: false, errors: guard.errors };
  if (!params.transactionObject) {
    return {
      ok: false,
      errors: ['Wallet Standard requires a built Transaction object (not raw base64 bytes) for signing.'],
    };
  }

  const feat = params.entry.wallet.features['sui:signAndExecuteTransaction'] as
    | {
        signAndExecuteTransaction: (input: {
          transaction: { toJSON: () => Promise<string> };
          account: { address: string };
          chain: string;
        }) => Promise<{ digest?: string }>;
      }
    | undefined;
  if (!feat) {
    return { ok: false, errors: ['Connected wallet does not implement sui:signAndExecuteTransaction.'] };
  }
  try {
    const res = await feat.signAndExecuteTransaction({
      transaction: params.transactionObject,
      account: { address: params.accountAddress },
      chain: params.targetChain,
    });
    return res.digest ? { ok: true, digest: res.digest, errors: [] } : { ok: false, errors: ['Wallet returned no transaction digest.'] };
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
  const gqlUrl =
    network === 'mainnet'
      ? 'https://graphql.mainnet.sui.io/graphql'
      : 'https://graphql.testnet.sui.io/graphql';
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), 6000);
  try {
    // Sui public fullnodes deprecated JSON-RPC (-32601) — query GraphQL directly.
    const res = await fetch(gqlUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        query: 'query($d: String!) { transaction(digest: $d) { effects { status } } }',
        variables: { d: digest.trim() },
      }),
    });
    if (!res.ok) return { status: 'pending', error: `HTTP ${res.status}` };
    const json = (await res.json()) as {
      errors?: Array<{ message?: string }>;
      data?: { transaction?: { effects?: { status?: string } } | null };
    };
    if (json.errors?.length) return { status: 'pending', error: json.errors[0]?.message ?? 'graphql_error' };
    const effStatus = json.data?.transaction?.effects?.status?.toUpperCase();
    if (effStatus === 'SUCCESS') return { status: 'success' };
    if (effStatus === 'FAILURE') return { status: 'failed', error: 'Transaction failed on-chain.' };
    return { status: 'pending' };
  } catch (err) {
    return { status: 'pending', error: err instanceof Error ? err.message : 'network_error' };
  } finally {
    globalThis.clearTimeout(timer);
  }
}
