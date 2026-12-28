import { SuiGraphQLClient } from '@mysten/sui/graphql';
import { WalrusClient, type WriteBlobFlow } from '@mysten/walrus';
import {
  BlobIdSchema,
  SUI_GRAPHQL_ENDPOINTS,
  WALRUS_ENDPOINTS,
} from '@lofi-citadel/shared-types';
import { WalrusHttpClient, type WalrusFetchResult } from './walrusHttp.js';

/**
 * Hardened Dual-Mode Walrus Mainnet & Testnet SDK Client (`mainnetWalrusClient.ts`).
 *
 * - Reports `quorumVerified: true` ONLY when >= 2 independent aggregators return identical SHA-256 bytes!
 * - Enforces streaming byte caps (16 MB) and `redirect: 'error'` on secondary aggregator verification.
 */

export interface VerifiedDualFetchResult extends WalrusFetchResult {
  readonly sha256Hex: string;
  readonly quorumVerified: boolean;
  readonly secondAggregatorUsed?: string;
  readonly quorumNote: string;
}

export interface MainnetUploadTipQuote {
  readonly network: 'mainnet' | 'testnet';
  readonly relayUrl: string;
  readonly reachable: boolean;
  readonly tipConfig?: Record<string, unknown>;
  readonly error?: string;
}

const MAX_VERIFY_BYTES = 16 * 1024 * 1024;

async function readBoundedBytes(res: Response, maxBytes = MAX_VERIFY_BYTES): Promise<Uint8Array> {
  const declared = Number(res.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > maxBytes) {
    try { await res.body?.cancel(); } catch { /* ignore */ }
    throw new Error(`Secondary Walrus blob exceeds ${maxBytes} byte cap.`);
  }
  if (!res.body) {
    const ab = new Uint8Array(await res.arrayBuffer());
    if (ab.byteLength > maxBytes) throw new Error(`Secondary Walrus blob exceeds ${maxBytes} byte cap.`);
    return ab;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error(`Secondary Walrus blob exceeds ${maxBytes} byte cap.`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

async function sha256HexBytes(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export class DualWalrusClient {
  private readonly httpMainnet: WalrusHttpClient;
  private readonly httpTestnet: WalrusHttpClient;
  private mainnetSdk: WalrusClient | null = null;
  private testnetSdk: WalrusClient | null = null;

  constructor() {
    this.httpMainnet = new WalrusHttpClient({ network: 'mainnet' });
    this.httpTestnet = new WalrusHttpClient({ network: 'testnet' });
  }

  getSdkClient(network: 'mainnet' | 'testnet'): WalrusClient {
    if (network === 'mainnet' && this.mainnetSdk) return this.mainnetSdk;
    if (network === 'testnet' && this.testnetSdk) return this.testnetSdk;

    const gqlUrl = SUI_GRAPHQL_ENDPOINTS[network][0]!;
    const suiClient = new SuiGraphQLClient({ url: gqlUrl, network });
    const relayUrl =
      WALRUS_ENDPOINTS.find((ep) => ep.network === network && ep.role === 'relay')?.url ??
      'https://upload-relay.mainnet.walrus.space';

    const client = new WalrusClient({
      network,
      suiClient,
      ...(network === 'mainnet'
        ? {
            uploadRelay: {
              host: relayUrl,
              sendTip: { max: 5_000_000 }, // Cap relay tip at 0.005 SUI max
            },
          }
        : {}),
    });

    if (network === 'mainnet') this.mainnetSdk = client;
    else this.testnetSdk = client;
    return client;
  }

  async inspectUploadRelayTip(network: 'mainnet' | 'testnet' = 'mainnet'): Promise<MainnetUploadTipQuote> {
    const relayUrl =
      WALRUS_ENDPOINTS.find((ep) => ep.network === network && ep.role === 'relay')?.url ??
      'https://upload-relay.mainnet.walrus.space';
    try {
      const res = await fetch(`${relayUrl}/v1/tip-config`, {
        signal: AbortSignal.timeout(7000),
        redirect: 'manual',
      });
      if (res.status >= 300 && res.status < 400) {
        return { network, relayUrl, reachable: false, error: `HTTP ${res.status} redirect rejected` };
      }
      if (!res.ok) {
        return { network, relayUrl, reachable: false, error: `HTTP ${res.status}` };
      }
      const tipConfig = (await res.json()) as Record<string, unknown>;
      return { network, relayUrl, reachable: true, tipConfig };
    } catch (err) {
      return {
        network,
        relayUrl,
        reachable: false,
        error: err instanceof Error ? err.message : 'relay_unreachable',
      };
    }
  }

  createMainnetWriteFlow(blob: Uint8Array): WriteBlobFlow {
    if (blob.byteLength === 0) throw new Error('Cannot upload empty payload to Walrus Mainnet.');
    return this.getSdkClient('mainnet').writeBlobFlow({ blob });
  }

  async storeSponsoredTestnet(
    payload: Uint8Array,
    epochs = 5,
    contentType = 'application/octet-stream',
  ) {
    return this.httpTestnet.storeBlob(payload, epochs, contentType);
  }

  async fetchAndVerifyDual(
    blobId: string,
    network: 'mainnet' | 'testnet' = 'mainnet',
  ): Promise<VerifiedDualFetchResult> {
    BlobIdSchema.parse(blobId);
    const http = network === 'mainnet' ? this.httpMainnet : this.httpTestnet;
    const primary = await http.fetchBlob(blobId);
    const primaryHash = await sha256HexBytes(primary.bytes);

    const aggregators = WALRUS_ENDPOINTS.filter(
      (ep) => ep.network === network && ep.role === 'aggregator' && ep.url !== primary.endpointUsed,
    );

    for (const sec of aggregators) {
      try {
        const res = await fetch(`${sec.url}/v1/blobs/${encodeURIComponent(blobId)}`, {
          signal: AbortSignal.timeout(9000),
          redirect: 'manual',
        });
        if (res.status >= 300 && res.status < 400) continue;
        if (!res.ok) continue;
        const buf = await readBoundedBytes(res);
        const secHash = await sha256HexBytes(buf);
        const quorumVerified = secHash === primaryHash;
        return {
          ...primary,
          sha256Hex: primaryHash,
          quorumVerified,
          secondAggregatorUsed: sec.url,
          quorumNote: quorumVerified
            ? `2-of-2 aggregator SHA-256 match (${primary.endpointUsed} == ${sec.url})`
            : 'SHA-256 mismatch between aggregators!',
        };
      } catch {
        // Try next secondary aggregator
      }
    }

    // Never falsely claim quorumVerified: true when only 1 aggregator responded!
    return {
      ...primary,
      sha256Hex: primaryHash,
      quorumVerified: false,
      quorumNote: `Single aggregator only (${primary.endpointUsed}) — 2nd aggregator unavailable.`,
    };
  }
}

export const sharedDualWalrusClient = new DualWalrusClient();
