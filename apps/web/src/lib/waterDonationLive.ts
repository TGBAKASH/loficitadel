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
  readonly recentDonations: readonly VerifiedFoundationDonation[];
  readonly totalObservedSui: number;
  readonly fetchedAtIso: string;
  readonly dataOrigin: 'LIVE_MAINNET' | 'LIVE_TESTNET';
  readonly error?: string;
}

const LITERS_PER_SUI_EST = 850;
const LITERS_PER_USD_EST = 425;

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

function estimateLiters(symbol: 'SUI' | 'LOFI' | 'USDC', uiAmount: number): number {
  if (!Number.isFinite(uiAmount) || uiAmount <= 0) return 0;
  if (symbol === 'SUI') return Math.round(uiAmount * LITERS_PER_SUI_EST);
  if (symbol === 'USDC') return Math.round(uiAmount * LITERS_PER_USD_EST);
  return Math.round(uiAmount * 2.1); // Conservative ~0.005 USD/LOFI reference benchmark
}

export async function fetchLiveFoundationLedger(
  network: 'mainnet' | 'testnet' = 'mainnet',
  limit = 16,
): Promise<FoundationLiveSnapshot> {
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
          estimatedLiters: estimateLiters(symbol, uiAmt),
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
    // Select live user coins of target type via GraphQL
    const q = `query UserCoins($owner: SuiAddress!, $type: String!) {
      address(address: $owner) {
        objects(first: 20, filter: { type: $type }) {
          nodes {
            address
            version
            digest
            contents { json }
          }
        }
      }
    }`;
    const res = await sharedSuiTransport.graphql<{
      address?: {
        objects?: {
          nodes?: Array<{
            address: string;
            version: string | number;
            digest: string;
            contents?: { json?: { balance?: string } } | null;
          }>;
        } | null;
      } | null;
    }>(network, q, { owner: args.senderAddress, type: `0x2::coin::Coin<${coinType}>` });

    const coins = (res.data.address?.objects?.nodes ?? []).filter((c) => BigInt(c.contents?.json?.balance ?? '0') > 0n);
    const totalAvail = coins.reduce((acc, c) => acc + BigInt(c.contents?.json?.balance ?? '0'), 0n);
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
    estimatedLiters: estimateLiters(args.coinSymbol, args.amountUi),
    siteLabel: site ? `${site.region} (${site.country})` : 'Global Clean Water',
  };
}
