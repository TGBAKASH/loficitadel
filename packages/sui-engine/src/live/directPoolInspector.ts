import type { SuiNetwork } from '../clients/dualNetwork.js';
import { sharedSuiTransport } from '../transport/suiTransportPool.js';
import { padSuiHex64 } from './protocolRegistry.js';

/**
 * Glacier First-Party Direct-Chain CLMM Pool & Fake-Liquidity X-Ray (`directPoolInspector.ts`).
 *
 * Talks DIRECTLY to official Sui validators (`graphql.mainnet.sui.io`) — zero DexScreener
 * or GeckoTerminal dependency! Detects the #1 rug trap on Sui Concentrated Liquidity DEXes:
 *   - Scammer sets a tight tick so paper token reserves look like "$120K Liquidity",
 *     while the pool actually holds only "$800" of real withdrawable SUI/USDC cash
 *     and 1 single LP position that the dev can pull in 1 click!
 */

const SUI_NORM = padSuiHex64('0x2') + '::sui::SUI';
const USDC_MAINNET = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';

const POOL_STRUCT_PREFIXES: ReadonlyArray<{ dex: string; structType: string }> = [
  { dex: 'Cetus CLMM', structType: '0x1eabed72c53feb3805120a081dc15963c204dc8d091542592abaf7a35689b2fb::pool::Pool' },
  { dex: 'Bluefin Spot', structType: '0x3492c874c1e3b3e2984e8c41b589e642d4d0a5d6459e5a9cfc2d52fd7c89c267::pool::Pool' },
  { dex: 'Turbos CLMM', structType: '0x91bfbc386a41afcfd9b2533058d7e915a1d3829089cc268ff4333d54d6339ca1::pool::Pool' },
];

export interface DirectPoolXrayEntry {
  readonly poolId: string;
  readonly dex: string;
  readonly pairLabel: string;
  readonly quoteSymbol: 'SUI' | 'USDC';
  readonly tokenSideFirst: boolean;
  readonly tokenReserve: number;
  readonly quoteReserve: number;
  readonly quoteReserveUsd: number;
  readonly paperTokenSideUsd: number;
  readonly realCashSharePct: number;
  readonly spotPriceInQuote: number;
  readonly spotPriceUsd: number;
  readonly feeRateBps: number;
  readonly lpPositionCount: number | null;
  readonly isPaused: boolean;
  readonly riskVerdict: 'HEALTHY_DEPTH' | 'THIN_CASH' | 'SINGLE_LP_RUG_RISK' | 'PAUSED';
  readonly riskNote: string;
}

export interface DirectPoolSwapRow {
  readonly digest: string;
  readonly sender: string;
  readonly timestampIso: string;
  readonly deltaQuote: number;
  readonly quoteSymbol: string;
}

export interface DirectPoolXrayReport {
  readonly live: boolean;
  readonly network: SuiNetwork;
  readonly coinType: string;
  readonly suiUsdUsed: number;
  readonly poolsFound: number;
  readonly totalRealQuoteUsd: number;
  readonly totalPaperTokenUsd: number;
  readonly overallVerdict: 'REAL_DEPTH' | 'THIN_DEPTH' | 'FAKE_DEPTH_RISK' | 'NO_DIRECT_POOL';
  readonly pools: DirectPoolXrayEntry[];
  readonly recentOnChainSwaps: DirectPoolSwapRow[];
}

function normCoinFull(raw: string): string {
  const parts = raw.trim().split('::');
  if (parts.length !== 3) return raw.trim();
  return `${padSuiHex64(parts[0]!)}::${parts[1]!}::${parts[2]!}`;
}

function q64SqrtPriceToPrice(sqrtPriceRaw: string | number | undefined, decA: number, decB: number): number {
  if (!sqrtPriceRaw) return 0;
  try {
    const sp = Number(BigInt(String(sqrtPriceRaw))) / Math.pow(2, 64);
    if (!Number.isFinite(sp) || sp <= 0) return 0;
    return sp * sp * Math.pow(10, decA - decB);
  } catch {
    return 0;
  }
}

export async function inspectDirectOnChainPoolsLive(params: {
  coinType: string;
  decimals: number;
  suiUsd: number;
  network?: SuiNetwork;
}): Promise<DirectPoolXrayReport> {
  const network = params.network ?? 'mainnet';
  const coinFull = normCoinFull(params.coinType);
  const suiUsd = Number.isFinite(params.suiUsd) && params.suiUsd > 0 ? params.suiUsd : 0;
  const quoteTargets: ReadonlyArray<{ sym: 'SUI' | 'USDC'; coinType: string; dec: number; usd: number }> = [
    { sym: 'SUI', coinType: SUI_NORM, dec: 9, usd: suiUsd },
    { sym: 'USDC', coinType: USDC_MAINNET, dec: 6, usd: 1 },
  ];

  const found: DirectPoolXrayEntry[] = [];

  const queries: Array<{ dex: string; quote: (typeof quoteTargets)[number]; fullType: string; tokenFirst: boolean }> = [];
  for (const proto of POOL_STRUCT_PREFIXES) {
    for (const q of quoteTargets) {
      if (coinFull.toLowerCase() === q.coinType.toLowerCase()) continue;
      queries.push({ dex: proto.dex, quote: q, fullType: `${proto.structType}<${coinFull}, ${q.coinType}>`, tokenFirst: true });
      queries.push({ dex: proto.dex, quote: q, fullType: `${proto.structType}<${q.coinType}, ${coinFull}>`, tokenFirst: false });
    }
  }

  try {
    // Collapse all 12 DEX x pair-order lookups into ONE single aliased GraphQL query
    // (12x fewer HTTP round trips and zero burst rate-limiting on public Sui validators).
    const varDecls = queries.map((_, i) => `$t${i}: String!`).join(', ');
    const aliasFields = queries
      .map(
        (_, i) =>
          `p${i}: objects(first: 5, filter: { type: $t${i} }) { nodes { address asMoveObject { contents { json } } } }`,
      )
      .join('\n');
    const vars: Record<string, unknown> = {};
    queries.forEach((item, i) => {
      vars[`t${i}`] = item.fullType;
    });

    type PoolNode = {
      address?: string;
      asMoveObject?: {
        contents?: {
          json?: {
            coin_a?: string | number;
            coin_b?: string | number;
            fee_rate?: string | number;
            current_sqrt_price?: string | number;
            is_pause?: boolean;
            is_paused?: boolean;
            position_manager?: { positions?: { size?: string | number } };
            positions_count?: string | number;
          };
        };
      };
    };

    let responses: Array<{ item: (typeof queries)[number]; nodes: PoolNode[] }> = [];
    if (queries.length > 0) {
      const res = await sharedSuiTransport.graphql<Record<string, { nodes?: PoolNode[] } | undefined>>(
        network,
        `query DirectPoolsBatch(${varDecls}) {\n${aliasFields}\n}`,
        vars,
        { timeoutMs: 7000, maxRetries: 1 },
      );
      responses = queries.map((item, i) => ({
        item,
        nodes: res.data?.[`p${i}`]?.nodes ?? [],
      }));
    }

    const seenIds = new Set<string>();
    for (const { item, nodes } of responses) {
      for (const n of nodes) {
        const poolId = n.address;
        const j = n.asMoveObject?.contents?.json;
        if (!poolId || !j || seenIds.has(poolId.toLowerCase())) continue;
        seenIds.add(poolId.toLowerCase());

        const rawA = Number(j.coin_a ?? 0) || 0;
        const rawB = Number(j.coin_b ?? 0) || 0;
        const decA = item.tokenFirst ? params.decimals : item.quote.dec;
        const decB = item.tokenFirst ? item.quote.dec : params.decimals;
        const resA = rawA / Math.pow(10, decA);
        const resB = rawB / Math.pow(10, decB);
        const tokenReserve = item.tokenFirst ? resA : resB;
        const quoteReserve = item.tokenFirst ? resB : resA;

        // Ignore completely dead dust pools
        if (quoteReserve < 0.1 && tokenReserve < 1) continue;

        const priceBperA = q64SqrtPriceToPrice(j.current_sqrt_price, decA, decB);
        const spotPriceInQuote =
          priceBperA > 0
            ? item.tokenFirst
              ? priceBperA
              : 1 / priceBperA
            : quoteReserve > 0 && tokenReserve > 0
              ? quoteReserve / tokenReserve
              : 0;

        const quoteReserveUsd = quoteReserve * item.quote.usd;
        const spotPriceUsd = spotPriceInQuote * item.quote.usd;
        const paperTokenSideUsd = tokenReserve * spotPriceUsd;
        const totalCombined = quoteReserveUsd + paperTokenSideUsd;
        const realCashSharePct =
          totalCombined > 0 ? Number(((quoteReserveUsd / totalCombined) * 100).toFixed(1)) : 0;

        const rawLpSize = j.position_manager?.positions?.size ?? j.positions_count;
        const lpPositionCount =
          rawLpSize !== undefined && rawLpSize !== null ? Number(rawLpSize) : null;
        const isPaused = Boolean(j.is_pause ?? j.is_paused);
        const feeRaw = Number(j.fee_rate ?? 0) || 0;
        // Cetus fee_rate is in millionths (20000 = 200 bps = 2.00%)
        const feeRateBps = feeRaw > 0 ? Number((feeRaw / 100).toFixed(2)) : 0;

        let riskVerdict: DirectPoolXrayEntry['riskVerdict'] = 'HEALTHY_DEPTH';
        let riskNote =
          item.quote.usd > 0
            ? `Balanced on-chain reserves with ${quoteReserve.toFixed(1)} ${item.quote.sym} real exit cash.`
            : `On-chain reserves show ${quoteReserve.toFixed(1)} ${item.quote.sym} (${item.quote.sym} USD price unavailable — USD depth thresholds skipped).`;
        if (isPaused) {
          riskVerdict = 'PAUSED';
          riskNote = 'Pool is PAUSED on-chain — swaps/exits are currently frozen.';
        } else if (
          lpPositionCount !== null &&
          lpPositionCount <= 1 &&
          item.quote.usd > 0 &&
          quoteReserveUsd < 50_000
        ) {
          riskVerdict = 'SINGLE_LP_RUG_RISK';
          riskNote = `Only ${lpPositionCount} LP position controls this pool — a single owner can remove all cash in 1 transaction.`;
        } else if (item.quote.usd > 0 && (realCashSharePct < 20 || quoteReserveUsd < 1000)) {
          riskVerdict = 'THIN_CASH';
          riskNote = `One-sided / thin pool: real ${item.quote.sym} cash is only ${realCashSharePct}% of visible reserves.`;
        }

        found.push({
          poolId,
          dex: item.dex,
          pairLabel: `Token / ${item.quote.sym}`,
          quoteSymbol: item.quote.sym,
          tokenSideFirst: item.tokenFirst,
          tokenReserve,
          quoteReserve,
          quoteReserveUsd,
          paperTokenSideUsd,
          realCashSharePct,
          spotPriceInQuote,
          spotPriceUsd,
          feeRateBps,
          lpPositionCount,
          isPaused,
          riskVerdict,
          riskNote,
        });
      }
    }

    found.sort((a, b) => b.quoteReserveUsd - a.quoteReserveUsd);
    const totalRealQuoteUsd = found.reduce((acc, p) => acc + p.quoteReserveUsd, 0);
    const totalPaperTokenUsd = found.reduce((acc, p) => acc + p.paperTokenSideUsd, 0);

    // Fetch direct on-chain recent tx activity on the biggest pool (works even when GeckoTerminal is down!)
    const recentOnChainSwaps: DirectPoolSwapRow[] = [];
    if (found[0]) {
      const top = found[0];
      try {
        const txRes = await sharedSuiTransport.graphql<{
          transactions?: {
            nodes?: Array<{
              digest?: string;
              sender?: { address?: string };
              effects?: {
                timestamp?: string;
                balanceChanges?: {
                  nodes?: Array<{ owner?: { address?: string }; coinType?: { repr?: string }; amount?: string }>;
                };
              };
            }>;
          };
        }>(
          network,
          `query DirectPoolTx($obj: SuiAddress!) {
            transactions(last: 12, filter: { affectedObject: $obj }) {
              nodes {
                digest
                sender { address }
                effects {
                  timestamp
                  balanceChanges(first: 8) {
                    nodes {
                      owner { address }
                      coinType { repr }
                      amount
                    }
                  }
                }
              }
            }
          }`,
          { obj: top.poolId },
          { timeoutMs: 5000, maxRetries: 0 },
        );
        const quoteLower = top.quoteSymbol === 'SUI' ? '::sui::sui' : '::usdc::usdc';
        const qDec = top.quoteSymbol === 'SUI' ? 9 : 6;
        for (const tx of txRes.data?.transactions?.nodes ?? []) {
          if (!tx.digest) continue;
          const sender = tx.sender?.address ?? '';
          const matchBc = (tx.effects?.balanceChanges?.nodes ?? []).find(
            (b) =>
              b.owner?.address?.toLowerCase() === sender.toLowerCase() &&
              (b.coinType?.repr ?? '').toLowerCase().endsWith(quoteLower),
          );
          const deltaQuote = matchBc ? Number(matchBc.amount ?? 0) / Math.pow(10, qDec) : 0;
          recentOnChainSwaps.push({
            digest: tx.digest,
            sender,
            timestampIso: tx.effects?.timestamp ?? '',
            deltaQuote,
            quoteSymbol: top.quoteSymbol,
          });
        }
        recentOnChainSwaps.reverse();
      } catch {
        // non-fatal
      }
    }

    let overallVerdict: DirectPoolXrayReport['overallVerdict'] = 'NO_DIRECT_POOL';
    if (found.length > 0) {
      const cashRatio = totalRealQuoteUsd / Math.max(1, totalRealQuoteUsd + totalPaperTokenUsd);
      if (found.some((p) => p.riskVerdict === 'SINGLE_LP_RUG_RISK' && p.poolId === found[0]?.poolId) || cashRatio < 0.15) {
        overallVerdict = 'FAKE_DEPTH_RISK';
      } else if (totalRealQuoteUsd < 2500 || cashRatio < 0.3) {
        overallVerdict = 'THIN_DEPTH';
      } else {
        overallVerdict = 'REAL_DEPTH';
      }
    }

    return {
      live: true,
      network,
      coinType: coinFull,
      suiUsdUsed: suiUsd,
      poolsFound: found.length,
      totalRealQuoteUsd,
      totalPaperTokenUsd,
      overallVerdict,
      pools: found.slice(0, 8),
      recentOnChainSwaps,
    };
  } catch {
    return {
      live: false,
      network,
      coinType: coinFull,
      suiUsdUsed: suiUsd,
      poolsFound: 0,
      totalRealQuoteUsd: 0,
      totalPaperTokenUsd: 0,
      overallVerdict: 'NO_DIRECT_POOL',
      pools: [],
      recentOnChainSwaps: [],
    };
  }
}
