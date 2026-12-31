import type { SuiNetwork } from '../clients/dualNetwork.js';
import {
  classifyWalletObjectsForRebate,
  extractCoinType,
  fetchSharedKioskObjectsForCaps,
  isSuiType,
  normalizeHexPrefix,
  type CoinMetaLite,
  type RawWalletObject,
  type WalletRebateReport,
  type WalletSuiBalanceBreakdown,
} from '../live/suiIncinerator.js';
import { getManyCoinMetadataLive } from '../transport/coinMetadataRegistry.js';
import { sharedSuiTransport } from '../transport/suiTransportPool.js';

/**
 * Streaming Full-Wallet Rebate & Object Scanner (`walletObjectStreamer.ts`).
 *
 * Upgrades Incinerator v1 (`maxPages=6`, 16-coin cap) to paginate up to `50` pages
 * (`2,500` objects), emitting real-time incremental `onProgress` callbacks and
 * resolving metadata for ALL distinct coin types via chunked GraphQL batching!
 */

export interface WalletScanProgress {
  readonly page: number;
  readonly maxPages: number;
  readonly scannedObjects: number;
  readonly hasMorePages: boolean;
  readonly partialReport?: WalletRebateReport;
}

interface RebateStreamGqlResponse {
  address?: {
    balance?: WalletSuiBalanceBreakdown | null;
    objects?: {
      pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
      nodes?: Array<{
        address: string;
        version?: number | string;
        digest?: string;
        storageRebate?: string | number | null;
        contents?: {
          type?: { repr?: string };
          json?: {
            balance?: string | number;
            item_count?: string | number;
            for?: string;
          } | null;
        } | null;
      }>;
    };
  };
}

export async function streamWalletRebatesLive(
  address: string,
  network: SuiNetwork = 'mainnet',
  options?: {
    maxPages?: number;
    signal?: AbortSignal;
    onProgress?: (progress: WalletScanProgress) => void;
  },
): Promise<WalletRebateReport> {
  const started = Date.now();
  const cleanAddr = address.trim();
  const maxPages = Math.max(1, Math.min(50, options?.maxPages ?? 30));

  const firstPageQuery = `query RebateStreamFirst($addr: SuiAddress!, $after: String) {
    address(address: $addr) {
      balance(coinType: "0x2::sui::SUI") {
        totalBalance
        coinBalance
        addressBalance
      }
      objects(first: 50, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          address
          version
          digest
          storageRebate
          contents {
            type { repr }
            json
          }
        }
      }
    }
  }`;

  const pageQuery = `query RebateStream($addr: SuiAddress!, $after: String) {
    address(address: $addr) {
      objects(first: 50, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          address
          version
          digest
          storageRebate
          contents {
            type { repr }
            json
          }
        }
      }
    }
  }`;

  try {
    const rawObjects: RawWalletObject[] = [];
    let suiBalance: WalletSuiBalanceBreakdown | null = null;
    let after: string | null = null;
    let hasMorePages = false;

    for (let page = 0; page < maxPages; page += 1) {
      if (options?.signal?.aborted) {
        throw new Error('Scan aborted');
      }
      const res: { data: RebateStreamGqlResponse } = await sharedSuiTransport.graphql<RebateStreamGqlResponse>(
        network,
        page === 0 ? firstPageQuery : pageQuery,
        { addr: cleanAddr, after },
        { timeoutMs: 8500, signal: options?.signal },
      );

      if (page === 0 && res.data?.address?.balance) {
        suiBalance = res.data.address.balance;
      }

      const objs = res.data?.address?.objects;
      const nodes = objs?.nodes ?? [];
      for (const n of nodes) {
        const typeRepr = n.contents?.type?.repr ?? 'unknown::Unknown';
        const rawBal = n.contents?.json?.balance;
        const rawItemCount = n.contents?.json?.item_count;
        const rawFor = n.contents?.json?.for;
        rawObjects.push({
          objectId: n.address,
          version: Number(n.version ?? 0),
          digest: n.digest ?? '',
          storageRebateMist: String(n.storageRebate ?? '0'),
          typeRepr,
          balanceRaw: rawBal !== undefined && rawBal !== null ? String(rawBal) : null,
          kioskItemCount:
            rawItemCount !== undefined && rawItemCount !== null && /^\d+$/.test(String(rawItemCount))
              ? Number(rawItemCount)
              : null,
          kioskCapForId: typeof rawFor === 'string' ? rawFor : null,
        });
      }

      hasMorePages = Boolean(objs?.pageInfo?.hasNextPage);
      after = objs?.pageInfo?.endCursor ?? null;

      options?.onProgress?.({
        page: page + 1,
        maxPages,
        scannedObjects: rawObjects.length,
        hasMorePages,
      });

      if (!hasMorePages || !after) break;
    }

    // Resolve shared 0x2::kiosk::Kiosk objects referenced by owned KioskOwnerCap.for in 1 batched query.
    const sharedKiosks = await fetchSharedKioskObjectsForCaps(network, rawObjects);
    if (sharedKiosks.length > 0) {
      rawObjects.push(...sharedKiosks);
    }

    const distinctCoinTypes = new Set<string>();
    for (const o of rawObjects) {
      const ct = extractCoinType(o.typeRepr);
      if (ct && !isSuiType(ct)) {
        distinctCoinTypes.add(ct);
      }
    }

    const coinMetaMap: Record<string, CoinMetaLite> = {
      [normalizeHexPrefix('0x2::sui::SUI')]: {
        symbol: 'SUI',
        name: 'Sui',
        decimals: 9,
        description: 'Native Sui gas token',
      },
    };

    if (distinctCoinTypes.size > 0) {
      const resolvedMap = await getManyCoinMetadataLive([...distinctCoinTypes], network);
      for (const ct of distinctCoinTypes) {
        const hit = [...resolvedMap.values()].find(
          (v) => normalizeHexPrefix(v.coinType).toLowerCase() === normalizeHexPrefix(ct).toLowerCase(),
        );
        if (
          hit &&
          (hit.resolvedFrom === 'graphql_live' || hit.resolvedFrom === 'seed') &&
          Number.isInteger(hit.decimals) &&
          hit.decimals >= 0 &&
          hit.decimals <= 18
        ) {
          coinMetaMap[ct] = {
            symbol: hit.symbol,
            name: hit.name,
            decimals: hit.decimals,
            description: hit.description,
          };
        }
      }
    }

    return classifyWalletObjectsForRebate({
      address: cleanAddr,
      network,
      objects: rawObjects,
      coinMetaMap,
      hasMorePages,
      suiBalance,
      latencyMs: Math.max(1, Date.now() - started),
    });
  } catch (err) {
    return {
      live: false,
      network,
      address: cleanAddr,
      totalObjectsSampled: 0,
      hasMorePages: false,
      zeroBalanceCoins: [],
      fragmentedCoins: [],
      suspiciousJunk: [],
      protectedObjects: [],
      emptyKiosks: [],
      otherObjects: [],
      totalLockedRebateMist: '0',
      totalLockedRebateSui: 0,
      reclaimableRebateMist: '0',
      reclaimableRebateSui: 0,
      estimatedComputeGasMist: '0',
      netEstimatedRebateMist: '0',
      netEstimatedRebateSui: 0,
      summary: err instanceof Error ? err.message : 'Sui GraphQL unreachable',
      scannedAtMs: Date.now(),
      latencyMs: Math.max(1, Date.now() - started),
      error: err instanceof Error ? err.message : 'Sui GraphQL unreachable',
    };
  }
}
