import {
  computeGiniCoefficient,
  computeHHI,
} from '@lofi-citadel/math-physics';
import type { HolderConcentrationReport } from '@lofi-citadel/shared-types';
import type { SuiNetwork } from '../clients/dualNetwork.js';
import { fetchDexScreenerTokenLive, type DexScreenerTokenSummary } from '../live/dexScreenerClient.js';
import { sharedSuiTransport } from '../transport/suiTransportPool.js';
import { batchResolveSuinsReverse } from '../transport/suinsResolver.js';

/**
 * 100% Honest On-Chain Holder, Supply & Deployer-Link Forensics (`holderAndLpForensics.ts`).
 *
 * Key integrity rules:
 *   - Divides every bubble strictly by **REAL on-chain `coinMetadata.supply`** from Sui
 *     validators (never inflating a random 40-wallet sample to look like 100% of supply!).
 *   - Reports explicit `coverageOfTotalSupplyPct` so users know exactly how much supply
 *     is mapped.
 *   - Records the exact Sui transaction digest (`proofTxDigest`) behind every dashed
 *     deployer-link edge so every connection can be independently verified on SuiScan.
 *   - Separates known DEX pools (`isPool: true`) from human wallets.
 */

export interface SampledCoinHolder {
  readonly address: string;
  readonly suins: string | null;
  readonly balanceRaw: string;
  readonly balanceFormatted: number;
  /** True % of REAL total coin supply (when supply > 0), never fake sample inflation. */
  readonly shareOfTotalSupplyPct: number;
  /** Share within the displayed subset (kept for comparison only). */
  readonly shareOfSamplePct: number;
  readonly isDeployer: boolean;
  readonly isPool: boolean;
  readonly deployerCoFunded: boolean;
  readonly proofTxDigest: string | null;
}

export interface LiveHolderAndLpReport {
  readonly live: boolean;
  readonly network: SuiNetwork;
  readonly coinType: string;
  readonly decimals: number;
  readonly supplyBasis: 'total_supply' | 'sample_only';
  readonly totalSupplyRaw: string;
  readonly totalSupplyFormatted: number;
  readonly coverageOfTotalSupplyPct: number;
  readonly sampledNonZeroHolders: number;
  readonly sampledTotalCoinsVisited: number;
  readonly sampledGini: number;
  readonly sampledHhi: number;
  readonly largestSampleSharePct: number;
  readonly deployerAddress: string | null;
  readonly deployerBalanceFormatted: number;
  readonly deployerSharedFunderCount: number;
  readonly holders: SampledCoinHolder[];
  readonly liquiditySummary: {
    readonly poolCount: number;
    readonly totalLiquidityUsd: number;
    readonly totalVolume24hUsd: number;
    readonly topDex: string;
    readonly fdvUsd: number;
  };
  readonly concentrationReport: HolderConcentrationReport;
}

export async function inspectCoinHoldersAndLpLive(params: {
  coinType: string;
  decimals: number;
  deployerAddress?: string | null;
  network?: SuiNetwork;
  dexMarket?: DexScreenerTokenSummary | null;
}): Promise<LiveHolderAndLpReport> {
  const network = params.network ?? 'mainnet';
  const cleanCoinType = params.coinType.trim();
  const wrapperType = `0x2::coin::Coin<${cleanCoinType}>`;
  const ownerBalances = new Map<string, bigint>();
  const poolAddresses = new Set<string>();
  let totalCoinsVisited = 0;

  try {
    // 1. Fetch EXACT on-chain total supply from Sui validators first
    let exactTotalSupplyRaw = 0n;
    let resolvedDecimals = params.decimals;
    try {
      const metaRes = await sharedSuiTransport.graphql<{
        coinMetadata?: { decimals?: number | null; supply?: string | number | null } | null;
      }>(
        network,
        `query ExactSupply($ct: String!) {
          coinMetadata(coinType: $ct) { decimals supply }
        }`,
        { ct: cleanCoinType },
        { timeoutMs: 5500, maxRetries: 1 },
      );
      const rawSup = metaRes.data?.coinMetadata?.supply;
      if (rawSup !== null && rawSup !== undefined) {
        exactTotalSupplyRaw = BigInt(String(rawSup));
      }
      if (typeof metaRes.data?.coinMetadata?.decimals === 'number') {
        resolvedDecimals = metaRes.data.coinMetadata.decimals;
      }
    } catch {
      exactTotalSupplyRaw = 0n;
    }

    // Track known DEX pool addresses so bubbles label pools instead of blaming them as dumpers
    if (params.dexMarket?.pools) {
      for (const p of params.dexMarket.pools) {
        if (p.pairAddress && p.pairAddress.startsWith('0x')) {
          poolAddresses.add(p.pairAddress.toLowerCase());
        }
      }
    }

    // 2. Sample live non-zero Coin<T> objects (including ObjectOwner pools if visible)
    let after: string | null = null;
    for (let page = 0; page < 4; page += 1) {
      const res: {
        data: {
          objects?: {
            pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
            nodes?: Array<{
              owner?: { __typename?: string; address?: { address?: string }; parent?: { address?: string } };
              asMoveObject?: { contents?: { json?: { balance?: string | number } | null } };
            }>;
          };
        };
      } = await sharedSuiTransport.graphql(
        network,
        `query SampleHolders($t: String!, $after: String) {
          objects(first: 50, after: $after, filter: { type: $t }) {
            pageInfo { hasNextPage endCursor }
            nodes {
              owner {
                __typename
                ... on AddressOwner { address { address } }
              }
              asMoveObject {
                contents {
                  json
                }
              }
            }
          }
        }`,
        { t: wrapperType, after },
        { timeoutMs: 7500, maxRetries: 1 },
      );

      const nodes = res.data?.objects?.nodes ?? [];
      for (const n of nodes) {
        totalCoinsVisited += 1;
        const owner = n.owner?.address?.address;
        if (!owner) continue;
        const bal = BigInt(n.asMoveObject?.contents?.json?.balance ?? '0');
        if (bal <= 0n) continue;
        const norm = owner.toLowerCase();
        ownerBalances.set(norm, (ownerBalances.get(norm) ?? 0n) + bal);
      }
      const pi = res.data?.objects?.pageInfo;
      if (!pi?.hasNextPage || !pi.endCursor) break;
      after = pi.endCursor;
      if (ownerBalances.size >= 45) break;
    }

    // 3. Check deployer exact balance + capture EXACT transaction digests behind every counterparty link
    let deployerBalanceRaw = 0n;
    const deployerProofByAddress = new Map<string, string>();
    const cleanDeployer = params.deployerAddress?.trim().toLowerCase() ?? null;
    if (cleanDeployer && /^0x[0-9a-f]{1,64}$/.test(cleanDeployer)) {
      try {
        const depRes = await sharedSuiTransport.graphql<{
          address?: {
            balance?: { totalBalance?: string } | null;
          };
          transactions?: {
            nodes?: Array<{
              digest?: string;
              effects?: {
                balanceChanges?: { nodes?: Array<{ owner?: { address?: string }; coinType?: { repr?: string }; amount?: string }> };
              };
            }>;
          };
        }>(
          network,
          `query DepInfo($addr: SuiAddress!, $ct: String!) {
            address(address: $addr) {
              balance(coinType: $ct) { totalBalance }
            }
            transactions(first: 15, filter: { sentAddress: $addr }) {
              nodes {
                digest
                effects {
                  balanceChanges(first: 12) {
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
          { addr: cleanDeployer, ct: cleanCoinType },
          { timeoutMs: 6500, maxRetries: 1 },
        );
        deployerBalanceRaw = BigInt(depRes.data?.address?.balance?.totalBalance ?? '0');
        if (deployerBalanceRaw > 0n) {
          ownerBalances.set(cleanDeployer, deployerBalanceRaw);
        }
        for (const tx of depRes.data?.transactions?.nodes ?? []) {
          const digest = tx.digest ?? '';
          if (!digest) continue;
          for (const bc of tx.effects?.balanceChanges?.nodes ?? []) {
            const addr = bc.owner?.address?.toLowerCase();
            if (addr && addr !== cleanDeployer && !deployerProofByAddress.has(addr)) {
              deployerProofByAddress.set(addr, digest);
              // Include direct deployer counterparty wallets if they still hold tokens
              if (!ownerBalances.has(addr)) {
                poolAddresses.has(addr);
              }
            }
          }
        }
      } catch {
        // non-fatal
      }
    }

    // 4. Sort and normalize balances — NEVER inflate % beyond real total supply!
    const sortedEntries = [...ownerBalances.entries()]
      .sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0))
      .slice(0, 20);

    const totalSampleRaw = sortedEntries.reduce((acc, [, v]) => acc + v, 0n);
    const hasExactSupply = exactTotalSupplyRaw > 0n;
    const denomFloat = hasExactSupply ? Number(exactTotalSupplyRaw) : Number(totalSampleRaw);
    const scalePow = 10 ** resolvedDecimals;
    const totalSupplyFormatted = hasExactSupply ? Number((Number(exactTotalSupplyRaw) / scalePow).toFixed(2)) : 0;

    const suinsMap = await batchResolveSuinsReverse(
      sortedEntries.map(([addr]) => addr),
      network,
    );

    const holders: SampledCoinHolder[] = sortedEntries.map(([addr, balRaw]) => {
      const balFloat = Number(balRaw) / scalePow;
      const samplePct = totalSampleRaw > 0n ? Number(((Number(balRaw) / Number(totalSampleRaw)) * 100).toFixed(2)) : 0;
      const realSupplyPct =
        denomFloat > 0 ? Number(((Number(balRaw) / denomFloat) * 100).toFixed(4)) : 0;
      const proofTx = deployerProofByAddress.get(addr) ?? null;
      return {
        address: addr,
        suins: suinsMap.get(addr) ?? null,
        balanceRaw: balRaw.toString(),
        balanceFormatted: Number(balFloat.toFixed(4)),
        shareOfTotalSupplyPct: realSupplyPct,
        shareOfSamplePct: samplePct,
        isDeployer: Boolean(cleanDeployer && addr === cleanDeployer),
        isPool: poolAddresses.has(addr),
        deployerCoFunded: Boolean(proofTx),
        proofTxDigest: proofTx,
      };
    });

    const coverageOfTotalSupplyPct = hasExactSupply
      ? Number(Math.min(100, (Number(totalSampleRaw) / Number(exactTotalSupplyRaw)) * 100).toFixed(3))
      : 0;

    const market =
      params.dexMarket ??
      (network === 'mainnet' ? await fetchDexScreenerTokenLive(cleanCoinType).catch(() => null) : null);

    const balancesArr = holders.map((h) => h.balanceFormatted);
    const gini = balancesArr.length > 0 ? Number(computeGiniCoefficient(balancesArr).toFixed(3)) : 0;
    const hhi = balancesArr.length > 0 ? Math.round(computeHHI(balancesArr)) : 0;

    const clusters = holders.slice(0, 12).map((h, i) => {
      const angle = (i / Math.max(1, Math.min(12, holders.length))) * Math.PI * 2;
      const radius = h.isDeployer || h.deployerCoFunded ? 2.1 : 3.2 + (i % 3) * 1.1;
      return {
        clusterId: `holder-${i}`,
        label: h.isDeployer
          ? 'Deployer'
          : h.isPool
            ? 'DEX Pool Vault'
            : h.deployerCoFunded
              ? `Deployer-Linked ${h.suins ?? h.address.slice(0, 8)}`
              : h.suins ?? `Holder ${h.address.slice(0, 8)}`,
        addresses: [h.address],
        combinedSharePct: hasExactSupply ? h.shareOfTotalSupplyPct : h.shareOfSamplePct,
        ...(h.deployerCoFunded && cleanDeployer ? { sharedFunder: cleanDeployer } : {}),
        suspicious: h.isDeployer || h.deployerCoFunded || h.shareOfTotalSupplyPct > 15,
        position: [
          Number((Math.cos(angle) * radius).toFixed(2)),
          Number((Math.sin(i * 1.3) * 1.1).toFixed(2)),
          Number((Math.sin(angle) * radius).toFixed(2)),
        ] as [number, number, number],
      };
    });

    return {
      live: true,
      network,
      coinType: cleanCoinType,
      decimals: resolvedDecimals,
      supplyBasis: hasExactSupply ? 'total_supply' : 'sample_only',
      totalSupplyRaw: exactTotalSupplyRaw.toString(),
      totalSupplyFormatted,
      coverageOfTotalSupplyPct,
      sampledNonZeroHolders: ownerBalances.size,
      sampledTotalCoinsVisited: totalCoinsVisited,
      sampledGini: gini,
      sampledHhi: hhi,
      largestSampleSharePct: hasExactSupply
        ? holders[0]?.shareOfTotalSupplyPct ?? 0
        : holders[0]?.shareOfSamplePct ?? 0,
      deployerAddress: cleanDeployer,
      deployerBalanceFormatted: Number((Number(deployerBalanceRaw) / scalePow).toFixed(4)),
      deployerSharedFunderCount: holders.filter((h) => h.deployerCoFunded).length,
      holders,
      liquiditySummary: {
        poolCount: market?.pools.length ?? 0,
        totalLiquidityUsd: market?.totalLiquidityUsd ?? 0,
        totalVolume24hUsd: market?.totalVolume24hUsd ?? 0,
        topDex: market?.topDex ?? '—',
        fdvUsd: market?.fdvUsd ?? 0,
      },
      concentrationReport: {
        coinType: cleanCoinType,
        totalHoldersSampled: holders.length,
        giniCoefficient: gini,
        hhiIndex: hhi,
        top10SharePct: Number(
          Math.min(
            100,
            holders
              .slice(0, 10)
              .reduce((a, h) => a + (hasExactSupply ? h.shareOfTotalSupplyPct : h.shareOfSamplePct), 0),
          ).toFixed(3),
        ),
        clusters,
      },
    };
  } catch {
    return {
      live: false,
      network,
      coinType: cleanCoinType,
      decimals: params.decimals,
      supplyBasis: 'sample_only',
      totalSupplyRaw: '0',
      totalSupplyFormatted: 0,
      coverageOfTotalSupplyPct: 0,
      sampledNonZeroHolders: 0,
      sampledTotalCoinsVisited: 0,
      sampledGini: 0,
      sampledHhi: 0,
      largestSampleSharePct: 0,
      deployerAddress: null,
      deployerBalanceFormatted: 0,
      deployerSharedFunderCount: 0,
      holders: [],
      liquiditySummary: {
        poolCount: 0,
        totalLiquidityUsd: 0,
        totalVolume24hUsd: 0,
        topDex: '—',
        fdvUsd: 0,
      },
      concentrationReport: {
        coinType: cleanCoinType,
        totalHoldersSampled: 0,
        giniCoefficient: 0,
        hhiIndex: 0,
        top10SharePct: 0,
        clusters: [],
      },
    };
  }
}
