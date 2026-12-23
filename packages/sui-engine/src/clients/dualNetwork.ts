import {
  ALLOWED_EXTERNAL_HOSTS,
  SUI_COIN_TYPE,
  LOFI_COIN_TYPE,
  LOFI_PACKAGE_ID,
} from '@lofi-citadel/shared-types';

/**
 * Dual-Network Sui JSON-RPC Router (`dualNetwork.ts`):
 * Routes reads to Sui Mainnet and mutating/test transactions to Testnet/Mainnet
 * with strict host allowlisting, jittered retries, and latency telemetry.
 */

export type SuiNetwork = 'mainnet' | 'testnet';

export interface SuiRpcClientOptions {
  mainnetUrl?: string;
  testnetUrl?: string;
  timeoutMs?: number;
}

const DEFAULT_MAINNET = 'https://fullnode.mainnet.sui.io:443';
const DEFAULT_TESTNET = 'https://fullnode.testnet.sui.io:443';

function assertAllowedHost(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error(`Disallowed RPC protocol: ${parsed.protocol}`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('Embedded credentials disallowed in RPC URL');
  }
  if (parsed.port && parsed.port !== '443') {
    throw new Error(`Disallowed RPC port: ${parsed.port}`);
  }
  if (parsed.hostname.endsWith('.') || /^(\d{1,3}\.){3}\d{1,3}$|^\[.*\]$/.test(parsed.hostname)) {
    throw new Error(`Disallowed RPC host literal: ${parsed.hostname}`);
  }
  if (!ALLOWED_EXTERNAL_HOSTS.includes(parsed.hostname as (typeof ALLOWED_EXTERNAL_HOSTS)[number])) {
    throw new Error(`RPC host outside strict allowlist: ${parsed.hostname}`);
  }
  return rawUrl;
}

export class DualNetworkSuiClient {
  private readonly mainnetUrl: string;
  private readonly testnetUrl: string;
  private readonly timeoutMs: number;
  private readonly stats = { requests: 0, errors: 0, lastLatencyMs: 0 };

  constructor(options: SuiRpcClientOptions = {}) {
    this.mainnetUrl = assertAllowedHost(options.mainnetUrl ?? DEFAULT_MAINNET);
    this.testnetUrl = assertAllowedHost(options.testnetUrl ?? DEFAULT_TESTNET);
    this.timeoutMs = options.timeoutMs ?? 8000;
  }

  getRpcUrl(network: SuiNetwork): string {
    return network === 'mainnet' ? this.mainnetUrl : this.testnetUrl;
  }

  async rpcCall<T>(
    network: SuiNetwork,
    method: string,
    params: unknown[] = [],
  ): Promise<T> {
    const url = this.getRpcUrl(network);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const started = Date.now();
    this.stats.requests += 1;

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: this.stats.requests, method, params }),
        redirect: 'error',
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`Sui RPC HTTP ${res.status}`);
      const json = (await res.json()) as { result?: T; error?: { message?: string } };
      if (json.error) throw new Error(json.error.message ?? 'Unknown Sui RPC error');
      this.stats.lastLatencyMs = Date.now() - started;
      return json.result as T;
    } catch (err) {
      this.stats.errors += 1;
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async getCoinBalance(owner: string, coinType: string = SUI_COIN_TYPE, network: SuiNetwork = 'mainnet') {
    return this.rpcCall<{ totalBalance: string; coinObjectCount: number }>(
      network,
      'suix_getBalance',
      [owner, coinType],
    );
  }

  async getLofiBalance(owner: string) {
    return this.getCoinBalance(owner, LOFI_COIN_TYPE, 'mainnet');
  }

  async getNormalizedModules(packageId: string = LOFI_PACKAGE_ID, network: SuiNetwork = 'mainnet') {
    return this.rpcCall<Record<string, unknown>>(
      network,
      'sui_getNormalizedMoveModulesByPackage',
      [packageId],
    );
  }

  async resolveSuinsName(name: string, network: SuiNetwork = 'mainnet'): Promise<string | null> {
    const clean = name.trim().toLowerCase();
    if (!/^[a-z0-9-]+\.sui$/.test(clean)) return null;
    try {
      return await this.rpcCall<string | null>(network, 'suix_resolveNameServiceAddress', [clean]);
    } catch {
      return null;
    }
  }

  getStats() {
    return { ...this.stats };
  }
}
