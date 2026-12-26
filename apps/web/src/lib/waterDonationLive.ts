import { Transaction } from '@mysten/sui/transactions';
import {
  LOFI_FOUNDATION_TREASURY,
  LOFI_COIN_TYPE,
  SUI_COIN_TYPE,
  USDC_MAINNET_TYPE,
  FOUNDATION_SITES,
} from '@lofi-citadel/shared-types';
import { sharedSuiTransport } from '@lofi-citadel/sui-engine';

/**
 * Live Mainnet & Testnet Clean-Water Foundation Client (`waterDonationLive.ts`).
 *
 * Queries real incoming transactions to `LOFI_FOUNDATION_TREASURY` via Sui 2026 GraphQL
 * (`transactionBlocks(filter: { affectedAddress })`) so the Clean Water Ledger displays
 * genuine, verifiable on-chain donations with clickable Suiscan links — never invented rows.
 * Also builds direct non-custodial Mainnet donation PTBs (SUI, LOFI, or USDC) with zero lock-in.
 */

export interface VerifiedFoundationDonation {
  readonly digest: string;
  readonly sender: string;
  readonly timestampMs: number;
  readonly coinSymbol: 'SUI' | 'LOFI' | 'USDC';
  readonly rawAmount: string;
  readonly formattedAmount: string;
  readonly estimatedLiters: number;
  readonly explorerUrl: string;
  readonly network: 'mainnet' | 'testnet';
  readonly dataOrigin: 'LIVE_MAINNET' | 'LIVE_TESTNET';
}

export interface FoundationLiveSnapshot {
  readonly network: 'mainnet' | 'testnet';
  readonly treasuryAddress: string;
  readonly suiBalance: string;
  readonly lofiBalance: string;
  readonly usdcBalance: string;
  readonly suiPriceUsd: number;
  readonly lofiPriceUsd: number;
  readonly recentDonations: readonly VerifiedFoundationDonation[];
  readonly totalObservedSui: number;
  readonly fetchedAtIso: string;
  readonly dataOrigin: 'LIVE_MAINNET' | 'LIVE_TESTNET';
  readonly error?: string;
}

export const LITERS_PER_USD_EST = 425;

export function estimateWaterLitersFromLivePrices(
  symbol: 'SUI' | 'LOFI' | 'USDC',
  uiAmount: number,
  prices: { suiUsd?: number; lofiUsd?: number },
): number {
  if (!Number.isFinite(uiAmount) || uiAmount <= 0) return 0;
  if (symbol === 'USDC') return Math.round(uiAmount * LITERS_PER_USD_EST);
  if (symbol === 'SUI') {
    const px = prices.suiUsd ?? 0;
    return px > 0 ? Math.round(uiAmount * px * LITERS_PER_USD_EST) : 0;
  }
  const lofiPx = prices.lofiUsd ?? 0;
  return lofiPx > 0 ? Math.round(uiAmount * lofiPx * LITERS_PER_USD_EST) : 0;
}

interface GraphqlTxListResponse {
  address?: {
    balance?: { totalBalance?: string } | null;
    lofiBalance?: { totalBalance?: string } | null;
    usdcBalance?: { totalBalance?: string } | null;
  } | null;
  transactions?: {
    nodes?: Array<{
      digest?: string;
      sender?: { address?: string } | null;
      effects?: {
        timestamp?: string;
        balanceChanges?: {
          nodes?: Array<{
            owner?: { address?: string } | null;
            coinType?: { repr?: string } | null;
            amount?: string;
          }>;
        };
      } | null;
    }>;
  } | null;
}

function estimateLiters(
  symbol: 'SUI' | 'LOFI' | 'USDC',
  uiAmount: number,
  prices: { suiUsd?: number; lofiUsd?: number },
): number {
  return estimateWaterLitersFromLivePrices(symbol, uiAmount, prices);
}

export async function fetchLiveFoundationLedger(
  network: 'mainnet' | 'testnet' = 'mainnet',
  limit = 16,
  livePrices?: { suiUsd?: number; lofiUsd?: number },
): Promise<FoundationLiveSnapshot> {
  const suiPriceUsd = livePrices?.suiUsd && livePrices.suiUsd > 0 ? livePrices.suiUsd : 0;
  const lofiPriceUsd = livePrices?.lofiUsd && livePrices.lofiUsd > 0 ? livePrices.lofiUsd : 0;
  const query = `query FoundationLedger(
    $treasury: SuiAddress!,
    $suiType: String!,
    $lofiType: String!,
    $usdcType: String!,
    $limit: Int!
  ) {
    address(address: $treasury) {
      balance(coinType: $suiType) { totalBalance }
      lofiBalance: balance(coinType: $lofiType) { totalBalance }
      usdcBalance: balance(coinType: $usdcType) { totalBalance }
    }
    transactions(last: $limit, filter: { affectedAddress: $treasury }) {
      nodes {
        digest
        sender { address }
        effects {
          timestamp
          balanceChanges {
            nodes {
              owner { address }
              coinType { repr }
              amount
            }
          }
        }
      }
    }
  }`;

  try {
    const res = await sharedSuiTransport.graphql<GraphqlTxListResponse>(
      network,
      query,
      {
        treasury: LOFI_FOUNDATION_TREASURY,
        suiType: SUI_COIN_TYPE,
        lofiType: LOFI_COIN_TYPE,
        usdcType: USDC_MAINNET_TYPE,
        limit: Math.min(25, Math.max(4, limit)),
      },
      { timeoutMs: 9000 },
    );
    const data = res.data;

    const suiMist = BigInt(data.address?.balance?.totalBalance ?? '0');
    const lofiRaw = BigInt(data.address?.lofiBalance?.totalBalance ?? '0');
    const usdcRaw = BigInt(data.address?.usdcBalance?.totalBalance ?? '0');

    const recentDonations: VerifiedFoundationDonation[] = [];
    let totalObservedSui = 0;

    const nodes = [...(data.transactions?.nodes ?? [])].reverse();
    for (const tx of nodes) {
      const digest = tx.digest ?? '';
      const sender = tx.sender?.address ?? '';
      if (!digest || !sender || sender.toLowerCase() === LOFI_FOUNDATION_TREASURY.toLowerCase()) continue;

      const changes = tx.effects?.balanceChanges?.nodes ?? [];
      for (const ch of changes) {
        if (ch.owner?.address?.toLowerCase() !== LOFI_FOUNDATION_TREASURY.toLowerCase()) continue;
        const rawAmt = BigInt(ch.amount ?? '0');
        if (rawAmt <= 0n) continue;

        const coinRepr = ch.coinType?.repr ?? '';
        let symbol: 'SUI' | 'LOFI' | 'USDC' = 'SUI';
        let decimals = 9;
        if (coinRepr === LOFI_COIN_TYPE) {
          symbol = 'LOFI';
          decimals = 9;
        } else if (coinRepr === USDC_MAINNET_TYPE) {
          symbol = 'USDC';
          decimals = 6;
        } else if (coinRepr !== SUI_COIN_TYPE) {
          continue;
        }

        const uiAmt = Number(rawAmt) / Math.pow(10, decimals);
        if (symbol === 'SUI') totalObservedSui += uiAmt;

        recentDonations.push({
          digest,
          sender,
          timestampMs: tx.effects?.timestamp ? Date.parse(tx.effects.timestamp) : Date.now(),
          coinSymbol: symbol,
          rawAmount: rawAmt.toString(),
          formattedAmount: `${uiAmt.toFixed(uiAmt >= 1 ? 2 : 4)} ${symbol}`,
          estimatedLiters: estimateLiters(symbol, uiAmt, { suiUsd: suiPriceUsd, lofiUsd: lofiPriceUsd }),
          explorerUrl: `https://suiscan.xyz/${network}/tx/${digest}`,
          network,
          dataOrigin: network === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET',
        });
      }
    }

    return {
      network,
      treasuryAddress: LOFI_FOUNDATION_TREASURY,
      suiBalance: (Number(suiMist) / 1e9).toFixed(4),
      lofiBalance: (Number(lofiRaw) / 1e9).toLocaleString(undefined, { maximumFractionDigits: 2 }),
      usdcBalance: (Number(usdcRaw) / 1e6).toFixed(2),
      suiPriceUsd,
      lofiPriceUsd,
      recentDonations,
      totalObservedSui,
      fetchedAtIso: new Date().toISOString(),
      dataOrigin: network === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET',
    };
  } catch (err) {
    return {
      network,
      treasuryAddress: LOFI_FOUNDATION_TREASURY,
      suiBalance: '0.0000',
      lofiBalance: '0',
      usdcBalance: '0.00',
      suiPriceUsd,
      lofiPriceUsd,
      recentDonations: [],
      totalObservedSui: 0,
      fetchedAtIso: new Date().toISOString(),
      dataOrigin: network === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET',
      error: err instanceof Error ? err.message : 'foundation_ledger_fetch_failed',
    };
  }
}

export interface DirectWaterDonationBuildArgs {
  senderAddress: string;
  amountUi: number;
  coinSymbol: 'SUI' | 'LOFI' | 'USDC';
  siteId?: string;
  livePrices?: { suiUsd?: number; lofiUsd?: number };
}

/**
 * Builds a clean, non-custodial Mainnet or Testnet PTB sending user-chosen SUI/LOFI/USDC
 * directly to the verified Lofi Foundation treasury (`0xb1a99b21...69c`).
 */
export async function buildDirectWaterDonationPtb(
  args: DirectWaterDonationBuildArgs,
  network: 'mainnet' | 'testnet' = 'mainnet',
): Promise<{ tx: Transaction; rawAmount: string; coinType: string; estimatedLiters: number; siteLabel: string }> {
  if (!Number.isFinite(args.amountUi) || args.amountUi <= 0) {
    throw new Error('Donation amount must be greater than zero.');
  }

  const tx = new Transaction();
  tx.setSender(args.senderAddress);

  const site = FOUNDATION_SITES.find((s) => s.id === args.siteId) ?? FOUNDATION_SITES[0];
  const decimals = args.coinSymbol === 'USDC' ? 6 : 9;
  const rawAmount = BigInt(Math.max(1, Math.round(args.amountUi * Math.pow(10, decimals))));
  const coinType =
    args.coinSymbol === 'SUI'
      ? SUI_COIN_TYPE
      : args.coinSymbol === 'LOFI'
        ? LOFI_COIN_TYPE
        : USDC_MAINNET_TYPE;

  if (args.coinSymbol === 'SUI') {
    const [splitCoin] = tx.splitCoins(tx.gas, [tx.pure.u64(rawAmount)]);
    tx.transferObjects([splitCoin], tx.pure.address(LOFI_FOUNDATION_TREASURY));
  } else {
    // Paginate live user coins of target type via GraphQL (supports wallets holding >20 splits).
    const q = `query UserCoins($owner: SuiAddress!, $type: String!, $cursor: String) {
      address(address: $owner) {
        objects(first: 50, after: $cursor, filter: { type: $type }) {
          pageInfo { hasNextPage endCursor }
          nodes {
            address
            version
            digest
            contents { json }
          }
        }
      }
    }`;
    const allNodes: Array<{
      address: string;
      version: string | number;
      digest: string;
      contents?: { json?: { balance?: string } } | null;
    }> = [];
    let cursor: string | null = null;
    let totalAvail = 0n;
    for (let page = 0; page < 5; page += 1) {
      const res: {
        data: {
          address?: {
            objects?: {
              pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
              nodes?: Array<{
                address: string;
                version: string | number;
                digest: string;
                contents?: { json?: { balance?: string } } | null;
              }>;
            } | null;
          } | null;
        };
      } = await sharedSuiTransport.graphql(network, q, {
        owner: args.senderAddress,
        type: `0x2::coin::Coin<${coinType}>`,
        cursor,
      });
      const objs = res.data.address?.objects;
      const batch = (objs?.nodes ?? []).filter((c) => BigInt(c.contents?.json?.balance ?? '0') > 0n);
      for (const c of batch) {
        allNodes.push(c);
        totalAvail += BigInt(c.contents?.json?.balance ?? '0');
      }
      if (totalAvail >= rawAmount || !objs?.pageInfo?.hasNextPage || !objs.pageInfo.endCursor) break;
      cursor = objs.pageInfo.endCursor;
    }

    const coins = allNodes;
    if (totalAvail < rawAmount || coins.length === 0) {
      throw new Error(`Insufficient ${args.coinSymbol} balance in wallet for this donation.`);
    }

    const refs = coins.map((c) => tx.objectRef({ objectId: c.address, version: String(c.version), digest: c.digest }));
    const primary = refs[0]!;
    if (refs.length > 1) tx.mergeCoins(primary, refs.slice(1));
    const [splitCoin] = tx.splitCoins(primary, [tx.pure.u64(rawAmount)]);
    tx.transferObjects([splitCoin!], tx.pure.address(LOFI_FOUNDATION_TREASURY));
  }

  return {
    tx,
    rawAmount: rawAmount.toString(),
    coinType,
    estimatedLiters: estimateLiters(args.coinSymbol, args.amountUi, args.livePrices ?? {}),
    siteLabel: site ? `${site.region} (${site.country})` : 'Global Clean Water',
  };
}
