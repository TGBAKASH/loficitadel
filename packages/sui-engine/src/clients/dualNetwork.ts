import {
  ALLOWED_EXTERNAL_HOSTS,
  SUI_COIN_TYPE,
  SUI_GRAPHQL_ENDPOINTS,
  LOFI_COIN_TYPE,
  LOFI_PACKAGE_ID,
} from '@lofi-citadel/shared-types';
import { SuiTransportPool, sharedSuiTransport } from '../transport/suiTransportPool.js';
import { resolveSuinsForward } from '../transport/suinsResolver.js';

/**
 * Dual-Network 2026 Sui GraphQL & gRPC Client (`dualNetwork.ts`):
 * Replaces deprecated public JSON-RPC endpoints with pooled Sui GraphQL + gRPC-Web
 * while maintaining strict HTTPS host allowlisting, jittered retries, and telemetry.
 */

export type SuiNetwork = 'mainnet' | 'testnet';

export interface SuiRpcClientOptions {
  mainnetUrl?: string;
  testnetUrl?: string;
  timeoutMs?: number;
}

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
  private readonly pool: SuiTransportPool;
  private readonly stats = { requests: 0, errors: 0, lastLatencyMs: 0 };

  constructor(options: SuiRpcClientOptions = {}) {
    this.mainnetUrl = assertAllowedHost(options.mainnetUrl ?? SUI_GRAPHQL_ENDPOINTS.mainnet[0]);
    this.testnetUrl = assertAllowedHost(options.testnetUrl ?? SUI_GRAPHQL_ENDPOINTS.testnet[0]);
    this.timeoutMs = options.timeoutMs ?? 8000;
    this.pool =
      options.mainnetUrl || options.testnetUrl
        ? new SuiTransportPool({
            customMainnetGraphql: this.mainnetUrl,
            customTestnetGraphql: this.testnetUrl,
          })
        : sharedSuiTransport;
  }

  getRpcUrl(network: SuiNetwork): string {
    return network === 'mainnet' ? this.mainnetUrl : this.testnetUrl;
  }

  async graphqlCall<T>(
    network: SuiNetwork,
    query: string,
    variables: Record<string, unknown> = {},
  ): Promise<T> {
    this.stats.requests += 1;
    try {
      const res = await this.pool.graphql<T>(network, query, variables, {
        timeoutMs: this.timeoutMs,
      });
      this.stats.lastLatencyMs = res.latencyMs;
      return res.data;
    } catch (err) {
      this.stats.errors += 1;
      throw err;
    }
  }

  async getCoinBalance(owner: string, coinType: string = SUI_COIN_TYPE, network: SuiNetwork = 'mainnet') {
    const data = await this.graphqlCall<{
      address?: {
        balance?: { totalBalance?: string } | null;
        objects?: { nodes?: Array<{ address: string }> };
      } | null;
    }>(
      network,
      `query CoinBal($owner: SuiAddress!, $ct: String!, $objFilter: String!) {
        address(address: $owner) {
          balance(coinType: $ct) { totalBalance }
          objects(first: 20, filter: { type: $objFilter }) {
            nodes { address }
          }
        }
      }`,
      {
        owner: owner.trim(),
        ct: coinType.trim(),
        objFilter: `0x2::coin::Coin<${coinType.trim()}>`,
      },
    );
    return {
      totalBalance: data?.address?.balance?.totalBalance ?? '0',
      coinObjectCount: data?.address?.objects?.nodes?.length ?? 0,
    };
  }

  async getLofiBalance(owner: string) {
    return this.getCoinBalance(owner, LOFI_COIN_TYPE, 'mainnet');
  }

  async getNormalizedModules(packageId: string = LOFI_PACKAGE_ID, network: SuiNetwork = 'mainnet') {
    const data = await this.graphqlCall<{
      package?: {
        version?: number;
        modules?: {
          nodes?: Array<{
            name: string;
            structs?: { nodes?: Array<{ name: string; abilities?: string[] }> };
            functions?: { nodes?: Array<{ name: string; isEntry?: boolean; visibility?: string }> };
          }>;
        };
      } | null;
    }>(
      network,
      `query PkgMods($id: SuiAddress!) {
        package(address: $id) {
          version
          modules(first: 30) {
            nodes {
              name
              structs(first: 35) { nodes { name abilities } }
              functions(first: 45) { nodes { name isEntry visibility } }
            }
          }
        }
      }`,
      { id: packageId.trim() },
    );

    const out: Record<string, unknown> = {};
    for (const mod of data?.package?.modules?.nodes ?? []) {
      out[mod.name] = mod;
    }
    return out;
  }

  async resolveSuinsName(name: string, network: SuiNetwork = 'mainnet'): Promise<string | null> {
    return resolveSuinsForward(name, network);
  }

  async getLatestCheckpoint(network: SuiNetwork = 'mainnet'): Promise<number> {
    const data = await this.graphqlCall<{ checkpoint?: { sequenceNumber?: number } | null }>(
      network,
      `query LatestCp { checkpoint { sequenceNumber } }`,
    );
    return Number(data?.checkpoint?.sequenceNumber ?? 0);
  }

  getStats() {
    return { ...this.stats };
  }
}
