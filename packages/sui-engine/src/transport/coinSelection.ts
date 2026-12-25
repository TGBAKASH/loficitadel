import { SUI_COIN_TYPE } from '@lofi-citadel/shared-types';
import type { SuiNetwork } from '../clients/dualNetwork.js';
import { normalizeCoinTypeLookupKey } from './coinMetadataRegistry.js';
import { sharedSuiTransport } from './suiTransportPool.js';

/**
 * SIP-58 Unified Coin & Address-Balance Selector (`coinSelection.ts`).
 *
 * Fetches paginated `0x2::coin::Coin<T>` objects plus total `Address.balance(coinType)`
 * directly from Sui GraphQL so PTBs select exact object IDs (or SIP-58 withdrawal
 * balances) without failing on split coin wallets or bloating gas objects.
 */

export interface OwnedCoinObject {
  readonly objectId: string;
  readonly version: string;
  readonly digest: string;
  readonly coinType: string;
  readonly balanceRaw: bigint;
  readonly storageRebateMist: bigint;
}

export interface WalletCoinInventory {
  readonly address: string;
  readonly network: SuiNetwork;
  readonly totalBalanceByType: Map<string, bigint>;
  /** Maps lowercased lookup key -> exact on-chain Move struct casing (`::suipump::SUIPUMP`). */
  readonly coinTypeByKey: Map<string, string>;
  readonly coinsByType: Map<string, OwnedCoinObject[]>;
  readonly totalObjectsRead: number;
  readonly truncated: boolean;
}

export interface CoinSelectionPlan {
  readonly sufficient: boolean;
  readonly coinType: string;
  readonly requiredRaw: bigint;
  readonly totalSelectedRaw: bigint;
  readonly selectedCoins: OwnedCoinObject[];
  readonly totalWalletBalanceRaw: bigint;
  readonly needsSip58Withdraw: boolean;
}

export async function fetchWalletCoinInventory(
  address: string,
  network: SuiNetwork = 'mainnet',
  options?: { coinTypeFilter?: string; maxPages?: number },
): Promise<WalletCoinInventory> {
  const cleanAddr = address.trim();
  const maxPages = Math.max(1, Math.min(20, options?.maxPages ?? 8));
  const totalBalanceByType = new Map<string, bigint>();
  const coinTypeByKey = new Map<string, string>();
  const coinsByType = new Map<string, OwnedCoinObject[]>();
  let totalObjectsRead = 0;
  let truncated = false;

  // Fetch aggregate balances (includes both owned Coin<T> + SIP-58 address balance)
  try {
    const balRes = await sharedSuiTransport.graphql<{
      address?: {
        balances?: { nodes?: Array<{ coinType?: { repr?: string }; totalBalance?: string }> };
      };
    }>(
      network,
      `query InvBal($addr: SuiAddress!) {
        address(address: $addr) {
          balances(first: 50) {
            nodes { coinType { repr } totalBalance }
          }
        }
      }`,
      { addr: cleanAddr },
    );
    for (const node of balRes.data?.address?.balances?.nodes ?? []) {
      const repr = node.coinType?.repr;
      if (!repr) continue;
      const lookup = normalizeCoinTypeLookupKey(repr);
      totalBalanceByType.set(lookup, BigInt(node.totalBalance ?? '0'));
      coinTypeByKey.set(lookup, repr.trim());
    }
  } catch {
    // non-fatal, fallback below to summing Coin objects
  }

  const filterClause = options?.coinTypeFilter
    ? `, filter: { type: "${options.coinTypeFilter}" }`
    : `, filter: { type: "0x2::coin::Coin" }`;

  let after: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const objRes: {
      data: {
        address?: {
          objects?: {
            pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
            nodes?: Array<{
              address: string;
              version?: number | string;
              digest?: string;
              storageRebate?: string | number | null;
              contents?: {
                type?: { repr?: string };
                json?: { balance?: string | number } | null;
              } | null;
            }>;
          };
        };
      };
    } = await sharedSuiTransport.graphql(
      network,
      `query InvCoins($addr: SuiAddress!, $after: String) {
        address(address: $addr) {
          objects(first: 50, after: $after${filterClause}) {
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
      }`,
      { addr: cleanAddr, after },
    );

    const nodes = objRes.data?.address?.objects?.nodes ?? [];
    for (const n of nodes) {
      const repr = n.contents?.type?.repr ?? '';
      const innerMatch = /^0x0*2::coin::Coin<(.+)>$/i.exec(repr.trim());
      if (!innerMatch) continue;
      const coinType = innerMatch[1]!.trim();
      const key = normalizeCoinTypeLookupKey(coinType);
      if (!coinTypeByKey.has(key)) coinTypeByKey.set(key, coinType);
      const bal = BigInt(n.contents?.json?.balance ?? '0');
      const coin: OwnedCoinObject = {
        objectId: n.address,
        version: String(n.version ?? '0'),
        digest: n.digest ?? '',
        coinType,
        balanceRaw: bal,
        storageRebateMist: BigInt(n.storageRebate ?? '0'),
      };
      const list = coinsByType.get(key) ?? [];
      list.push(coin);
      coinsByType.set(key, list);
      totalObjectsRead += 1;
    }

    const pageInfo = objRes.data?.address?.objects?.pageInfo;
    if (!pageInfo?.hasNextPage || !pageInfo.endCursor) {
      truncated = false;
      break;
    }
    after = pageInfo.endCursor;
    if (page === maxPages - 1) truncated = true;
  }

  for (const list of coinsByType.values()) {
    list.sort((a, b) => (b.balanceRaw > a.balanceRaw ? 1 : b.balanceRaw < a.balanceRaw ? -1 : 0));
  }

  return {
    address: cleanAddr,
    network,
    totalBalanceByType,
    coinTypeByKey,
    coinsByType,
    totalObjectsRead,
    truncated,
  };
}

/**
 * Pure greedy + smallest-oversize coin selector:
 *  - Avoids needlessly splitting/merging when a single coin covers `requiredRaw` cleanly.
 *  - Otherwise accumulates largest coins first, merging dust tail if exact equality helps.
 */
export function selectCoinsForAmount(
  inventory: WalletCoinInventory,
  coinType: string,
  requiredRaw: bigint,
  reserveSuiGasMist = 0n,
): CoinSelectionPlan {
  const key = normalizeCoinTypeLookupKey(coinType);
  const available = inventory.coinsByType.get(key) ?? [];
  const totalCoinSum = available.reduce((acc, c) => acc + c.balanceRaw, 0n);
  const aggregateTotal = inventory.totalBalanceByType.get(key) ?? totalCoinSum;
  const effectiveTarget =
    normalizeCoinTypeLookupKey(coinType) === normalizeCoinTypeLookupKey(SUI_COIN_TYPE)
      ? requiredRaw + reserveSuiGasMist
      : requiredRaw;

  if (effectiveTarget <= 0n || available.length === 0) {
    return {
      sufficient: aggregateTotal >= effectiveTarget,
      coinType,
      requiredRaw: effectiveTarget,
      totalSelectedRaw: 0n,
      selectedCoins: [],
      totalWalletBalanceRaw: aggregateTotal,
      needsSip58Withdraw: available.length === 0 && aggregateTotal >= effectiveTarget,
    };
  }

  // Prefer single smallest coin that >= effectiveTarget to avoid fragmenting or exhausting gas object limits
  const singleFit = [...available].reverse().find((c) => c.balanceRaw >= effectiveTarget);
  if (singleFit) {
    return {
      sufficient: true,
      coinType,
      requiredRaw: effectiveTarget,
      totalSelectedRaw: singleFit.balanceRaw,
      selectedCoins: [singleFit],
      totalWalletBalanceRaw: aggregateTotal,
      needsSip58Withdraw: false,
    };
  }

  const chosen: OwnedCoinObject[] = [];
  let sum = 0n;
  for (const c of available) {
    chosen.push(c);
    sum += c.balanceRaw;
    if (sum >= effectiveTarget) break;
  }

  return {
    sufficient: sum >= effectiveTarget || aggregateTotal >= effectiveTarget,
    coinType,
    requiredRaw: effectiveTarget,
    totalSelectedRaw: sum,
    selectedCoins: chosen,
    totalWalletBalanceRaw: aggregateTotal,
    needsSip58Withdraw: sum < effectiveTarget && aggregateTotal >= effectiveTarget,
  };
}
