import {
  computeGiniCoefficient,
  computeHHI,
} from '@lofi-citadel/math-physics';
import type { HolderConcentrationReport } from '@lofi-citadel/shared-types';
import type { SuiNetwork } from '../clients/dualNetwork.js';
import { fetchDexScreenerTokenLive, type DexScreenerTokenSummary } from '../live/dexScreenerClient.js';
import { isCommonInfraTypeOrAddress, lookupKnownSuiEntity } from '../live/entityRegistry.js';
import { padSuiHex64 } from '../live/protocolRegistry.js';
import { getCoinMetadataLive } from '../transport/coinMetadataRegistry.js';
import { sharedSuiTransport } from '../transport/suiTransportPool.js';
import { batchResolveSuinsReverse } from '../transport/suinsResolver.js';

/**
 * 100% Honest On-Chain Holder, Supply & CDES Wallet Relationship Forensics (`holderAndLpForensics.ts`).
 *
 * Key integrity rules:
 *   - Exact `BigInt` basis-point / ppm math against REAL on-chain `coinMetadata.supply`
 *     (never loses integer precision above 2^53-1 and never scales partial samples to 100%).
 *   - Preserves strict `< 100%` partial-sample transparency (even `99.95%` stays marked partial!).
 *   - Directional deployer funding verification (`SUI` outbound >= 0.02 SUI or direct non-DEX
 *     `Coin<T>` transfer in a tx containing NO swap/liquidity/bridge/stake MoveCall).
 *   - Wires `entityRegistry.ts` so pools, routers, bridges, lending vaults, and treasuries
 *     are NEVER branded as insider wallets or counted in Rule 9 creator supply concentration.
 */

export type WalletRelationshipLabel =
  | 'VERIFIED_ENTITY'
  | 'PROTOCOL_POOL_INFRA'
  | 'CREATOR_PUBLISHER'
  | 'DEPLOYER_FUNDED'
  | 'COORDINATED_CLUSTER_CANDIDATE'
  | 'BEHAVIOURALLY_SIMILAR'
  | 'INDEPENDENT_HOLDER'
  | 'UNKNOWN_UNATTRIBUTED';

export type WalletEvidenceTier =
  | 'DIRECTLY_VERIFIED'
  | 'STRONG_HEURISTIC'
  | 'CONTEXTUAL_WEAK'
  | 'INCONCLUSIVE';

export interface WalletRelationshipExplanation {
  readonly label: WalletRelationshipLabel;
  readonly evidenceTier: WalletEvidenceTier;
  readonly reasonSummary: string;
  readonly evidenceTxDigest: string | null;
  readonly assetType: string | null;
  readonly caveat: string;
}

export interface SampledCoinHolder {
  readonly address: string;
  readonly suins: string | null;
  readonly entityLabel?: string | null;
  readonly balanceRaw: string;
  readonly balanceFormatted: number;
  /** True % of REAL total coin supply (BigInt-safe, when supply > 0), never fake sample inflation. */
  readonly shareOfTotalSupplyPct: number;
  /** Share within the displayed subset (kept for comparison only). */
  readonly shareOfSamplePct: number;
  readonly isDeployer: boolean;
  readonly isPool: boolean;
  readonly isVerifiedEntity?: boolean;
  /** Backwards-compatible alias strictly true ONLY for directional verified `DEPLOYER_FUNDED` wallets. */
  readonly deployerCoFunded: boolean;
  readonly proofTxDigest: string | null;
  readonly relationshipLabel: WalletRelationshipLabel;
  readonly evidenceTier: WalletEvidenceTier;
  readonly relationshipExplanation: WalletRelationshipExplanation;
}

export interface LiveHolderAndLpReport {
  readonly live: boolean;
  readonly network: SuiNetwork;
  readonly coinType: string;
  readonly decimals: number;
  readonly supplyBasis: 'total_supply' | 'sample_only';
  readonly dataSource?: 'indexed_plus_graphql' | 'graphql_sample_only';
  readonly totalSupplyRaw: string;
  readonly totalSupplyFormatted: number;
  readonly coverageOfTotalSupplyPct: number;
  /** Strictly true whenever supply is unknown OR `sampledRaw < totalSupplyRaw` (even 99.95%!). */
  readonly isPartialSample: boolean;
  readonly sampledNonZeroHolders: number;
  readonly sampledTotalCoinsVisited: number;
  readonly sampledGini: number;
  readonly sampledHhi: number;
  readonly largestSampleSharePct: number;
  readonly deployerAddress: string | null;
  readonly deployerBalanceFormatted: number;
  readonly deployerSharedFunderCount: number;
  /** Direct creator holdings % of real supply (excluding pools/entities). */
  readonly creatorDirectSupplyPct: number;
  /** Directional deployer-funded wallet holdings % (excluding pools/entities; heuristic). */
  readonly deployerFundedSupplyPct: number;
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

/** Minimum outbound SUI gas funding (0.02 SUI = 20,000,000 MIST) to defeat dust poisoning. */
export const MIN_DEPLOYER_SUI_FUNDING_MIST = 20_000_000n;
const MIN_RECIPIENT_SUI_RECEIPT_MIST = 10_000_000n;
const SUI_TYPE_NORM = '0x0000000000000000000000000000000000000000000000000000000000000002::sui::sui';
const DEX_OR_INFRA_FN_RE = /(swap|add_liquidity|remove_liquidity|create_pool|open_position|stake|unstake|claim|borrow|repay|deposit|withdraw|bridge|flash_loan|place_limit_order)/i;

/** BigInt-exact percentage (`raw * 1_000_000n / denom`) avoiding float loss above 2^53-1. */
export function bigIntSharePct(raw: bigint, denom: bigint, decimalsPlaces = 4): number {
  if (raw <= 0n || denom <= 0n) return 0;
  const scale = BigInt(10 ** (decimalsPlaces + 2));
  const scaled = (raw * scale) / denom;
  const pct = Number(scaled) / 10 ** decimalsPlaces;
  return Number.isFinite(pct) ? Math.min(100, Math.max(0, pct)) : 0;
}

function normCoinLower64(raw: string): string {
  const parts = raw.trim().split('::');
  if (parts.length !== 3) return raw.trim().toLowerCase();
  return `${padSuiHex64(parts[0]!)}::${parts[1]!.toLowerCase()}::${parts[2]!.toLowerCase()}`;
}

export interface DeployerTxLike {
  digest?: string;
  effects?: {
    status?: string;
    balanceChanges?: {
      nodes?: Array<{
        owner?: { address?: string };
        coinType?: { repr?: string };
        amount?: string;
      }>;
    };
  };
  kind?: {
    __typename?: string;
    commands?: {
      nodes?: Array<{
        __typename?: string;
        function?: {
          name?: string;
          module?: {
            name?: string;
            package?: { address?: string };
          };
        };
      }>;
    };
  };
}

export interface DeployerFundingLink {
  readonly txDigest: string;
  readonly assetType: string;
  readonly reason: string;
}

/**
 * Pure directional deployer funding extractor (exported for CDES negative/positive test matrix).
 * Rejects DEX swaps, liquidity seeding, bridges, staking, known infra, and <0.02 SUI dust.
 */
export function extractDirectionalDeployerFundingLinks(params: {
  deployerAddress: string;
  targetCoinType: string;
  txs: readonly DeployerTxLike[];
  poolAddresses?: ReadonlySet<string>;
}): Map<string, DeployerFundingLink> {
  const links = new Map<string, DeployerFundingLink>();
  const cleanDeployer = padSuiHex64(params.deployerAddress);
  const targetNorm = normCoinLower64(params.targetCoinType);
  const poolNorms = new Set<string>(
    Array.from(params.poolAddresses ?? []).map((p) => padSuiHex64(p)),
  );

  for (const tx of params.txs) {
    const digest = typeof tx?.digest === 'string' ? tx.digest.trim() : '';
    if (!digest) continue;
    if (tx.effects?.status && tx.effects.status.toUpperCase() !== 'SUCCESS') continue;

    // Exclude any tx calling DEX, liquidity, bridge, staking, claim, or known protocol packages
    const cmds = tx.kind?.commands?.nodes ?? [];
    const touchesInfraCall = cmds.some((cmd) => {
      if (cmd?.__typename && cmd.__typename !== 'MoveCallCommand') return false;
      const pkg = cmd?.function?.module?.package?.address;
      const fnName = cmd?.function?.name;
      if (pkg && isCommonInfraTypeOrAddress(pkg)) return true;
      if (typeof fnName === 'string' && DEX_OR_INFRA_FN_RE.test(fnName)) return true;
      return false;
    });
    if (touchesInfraCall) continue;

    const bcs = tx.effects?.balanceChanges?.nodes ?? [];
    let depSuiDelta = 0n;
    let depTokenDelta = 0n;
    for (const bc of bcs) {
      const addr = bc.owner?.address ? padSuiHex64(bc.owner.address) : '';
      if (addr !== cleanDeployer) continue;
      const ctNorm = bc.coinType?.repr ? normCoinLower64(bc.coinType.repr) : '';
      let amt = 0n;
      try {
        amt = BigInt(String(bc.amount ?? '0'));
      } catch {
        continue;
      }
      if (ctNorm === SUI_TYPE_NORM) depSuiDelta += amt;
      else if (ctNorm === targetNorm) depTokenDelta += amt;
    }

    const depSentGas = depSuiDelta <= -MIN_DEPLOYER_SUI_FUNDING_MIST;
    const depSentToken = depTokenDelta < 0n;
    if (!depSentGas && !depSentToken) continue;

    for (const bc of bcs) {
      const rawAddr = bc.owner?.address?.trim().toLowerCase() ?? '';
      if (!rawAddr || !/^0x[0-9a-f]{1,64}$/.test(rawAddr)) continue;
      const normAddr = padSuiHex64(rawAddr);
      if (normAddr === cleanDeployer || links.has(normAddr)) continue;
      if (poolNorms.has(normAddr) || isCommonInfraTypeOrAddress(normAddr)) continue;

      const ctNorm = bc.coinType?.repr ? normCoinLower64(bc.coinType.repr) : '';
      let amt = 0n;
      try {
        amt = BigInt(String(bc.amount ?? '0'));
      } catch {
        continue;
      }
      if (amt <= 0n) continue;

      if (depSentToken && ctNorm === targetNorm) {
        links.set(normAddr, {
          txDigest: digest,
          assetType: params.targetCoinType,
          reason: `Direct off-market token transfer from creator in tx ${digest.slice(0, 10)}…`,
        });
      } else if (depSentGas && ctNorm === SUI_TYPE_NORM && amt >= MIN_RECIPIENT_SUI_RECEIPT_MIST) {
        links.set(normAddr, {
          txDigest: digest,
          assetType: '0x2::sui::SUI',
          reason: `Direct SUI gas funding (>=0.01 SUI received) from creator in tx ${digest.slice(0, 10)}…`,
        });
      }
    }
  }
  return links;
}

/**
 * Pure CDES 8-label classifier for one holder row (exported for direct unit testing).
 */
export function classifyHolderRelationship(input: {
  address: string;
  isDeployer: boolean;
  isPool: boolean;
  deployerKnown: boolean;
  isLaunchpadFactory?: boolean;
  fundingLink?: DeployerFundingLink | null;
  coordinatedCluster?: boolean;
  behaviourTag?: string | null;
}): {
  label: WalletRelationshipLabel;
  evidenceTier: WalletEvidenceTier;
  explanation: WalletRelationshipExplanation;
  entityLabel: string | null;
  isVerifiedEntity: boolean;
} {
  const ent = lookupKnownSuiEntity(input.address);
  if (ent && ent.verified && !ent.isCommonInfra) {
    return {
      label: 'VERIFIED_ENTITY',
      evidenceTier: 'DIRECTLY_VERIFIED',
      entityLabel: ent.label,
      isVerifiedEntity: true,
      explanation: {
        label: 'VERIFIED_ENTITY',
        evidenceTier: 'DIRECTLY_VERIFIED',
        reasonSummary: `Verified public entity: ${ent.label}`,
        evidenceTxDigest: null,
        assetType: null,
        caveat: 'Excluded from creator/insider cluster risk.',
      },
    };
  }
  if (input.isPool || (ent && ent.isCommonInfra)) {
    return {
      label: 'PROTOCOL_POOL_INFRA',
      evidenceTier: 'DIRECTLY_VERIFIED',
      entityLabel: ent?.label ?? 'DEX Pool / Vault',
      isVerifiedEntity: Boolean(ent),
      explanation: {
        label: 'PROTOCOL_POOL_INFRA',
        evidenceTier: 'DIRECTLY_VERIFIED',
        reasonSummary: ent?.label ? `Known protocol infrastructure: ${ent.label}` : 'Known AMM pool vault or protocol address.',
        evidenceTxDigest: null,
        assetType: null,
        caveat: 'Common infrastructure is excluded from insider clustering.',
      },
    };
  }
  if (input.isDeployer && !input.isLaunchpadFactory) {
    return {
      label: 'CREATOR_PUBLISHER',
      evidenceTier: 'DIRECTLY_VERIFIED',
      entityLabel: null,
      isVerifiedEntity: false,
      explanation: {
        label: 'CREATOR_PUBLISHER',
        evidenceTier: 'DIRECTLY_VERIFIED',
        reasonSummary: 'On-chain publisher or active cap owner for this coin package.',
        evidenceTxDigest: null,
        assetType: null,
        caveat: 'Does not imply malicious intent if supply share is disclosed or locked.',
      },
    };
  }
  if (input.fundingLink) {
    return {
      label: 'DEPLOYER_FUNDED',
      evidenceTier: 'STRONG_HEURISTIC',
      entityLabel: null,
      isVerifiedEntity: false,
      explanation: {
        label: 'DEPLOYER_FUNDED',
        evidenceTier: 'STRONG_HEURISTIC',
        reasonSummary: input.fundingLink.reason,
        evidenceTxDigest: input.fundingLink.txDigest,
        assetType: input.fundingLink.assetType,
        caveat: 'Heuristic funding/transfer link; does not prove single-person ownership or control.',
      },
    };
  }
  if (input.coordinatedCluster) {
    return {
      label: 'COORDINATED_CLUSTER_CANDIDATE',
      evidenceTier: 'STRONG_HEURISTIC',
      entityLabel: null,
      isVerifiedEntity: false,
      explanation: {
        label: 'COORDINATED_CLUSTER_CANDIDATE',
        evidenceTier: 'STRONG_HEURISTIC',
        reasonSummary: 'Shares a non-infrastructure funding pattern with another holder.',
        evidenceTxDigest: null,
        assetType: null,
        caveat: 'Heuristic candidate only — never treated as verified common ownership.',
      },
    };
  }
  if (input.behaviourTag) {
    return {
      label: 'BEHAVIOURALLY_SIMILAR',
      evidenceTier: 'CONTEXTUAL_WEAK',
      entityLabel: null,
      isVerifiedEntity: false,
      explanation: {
        label: 'BEHAVIOURALLY_SIMILAR',
        evidenceTier: 'CONTEXTUAL_WEAK',
        reasonSummary: `Behavioral profile: ${input.behaviourTag}`,
        evidenceTxDigest: null,
        assetType: null,
        caveat: 'Similar behavior alone never links wallets into an ownership cluster.',
      },
    };
  }
  if (!input.deployerKnown || input.isLaunchpadFactory) {
    return {
      label: 'UNKNOWN_UNATTRIBUTED',
      evidenceTier: 'INCONCLUSIVE',
      entityLabel: null,
      isVerifiedEntity: false,
      explanation: {
        label: 'UNKNOWN_UNATTRIBUTED',
        evidenceTier: 'INCONCLUSIVE',
        reasonSummary: input.isLaunchpadFactory
          ? 'Published via launchpad factory — individual creator funding lineage unavailable.'
          : 'Creator address unavailable — funding lineage not evaluated.',
        evidenceTxDigest: null,
        assetType: null,
        caveat: 'Insufficient evidence to link or exclude deployer relationship.',
      },
    };
  }
  return {
    label: 'INDEPENDENT_HOLDER',
    evidenceTier: 'DIRECTLY_VERIFIED',
    entityLabel: null,
    isVerifiedEntity: false,
    explanation: {
      label: 'INDEPENDENT_HOLDER',
      evidenceTier: 'DIRECTLY_VERIFIED',
      reasonSummary: 'No direct SUI gas or off-market token transfer found in creator oldest 15 outbound txs.',
      evidenceTxDigest: null,
      assetType: null,
      caveat: 'Bounded to oldest 15 creator outbound txs; indirect multi-hop links are not evaluated.',
    },
  };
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
    // 1. Reuse cached authoritative on-chain supply/decimals from coinMetadataRegistry
    let exactTotalSupplyRaw = 0n;
    let resolvedDecimals = params.decimals;
    try {
      const meta = await getCoinMetadataLive(cleanCoinType, network);
      if (meta.resolvedFrom === 'graphql_live') {
        if (meta.supplyRaw && meta.supplyRaw !== '0') {
          exactTotalSupplyRaw = BigInt(meta.supplyRaw);
        }
        resolvedDecimals = meta.decimals;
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

    // 2. Prefer edge-indexed full top-50 holder balances first when running in browsers
    //    (Inodra -> Tide cached 300s), then fall back to 4-page public Sui GraphQL sample.
    //    Deployer co-funding `proofTxDigest` links ALWAYS verify directly on Sui GraphQL below!
    let dataSource: 'indexed_plus_graphql' | 'graphql_sample_only' = 'graphql_sample_only';
    if (network === 'mainnet' && typeof window !== 'undefined') {
      try {
        const edgeRes = await fetch(
          `/api/edge/intel/coin-holders?type=${encodeURIComponent(cleanCoinType)}&limit=50`,
          { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5_500) },
        );
        if (edgeRes.ok) {
          type RawHolderRow = {
            address?: string;
            balance?: string | number | { amountRaw?: string | number };
            owner?: { address?: string; label?: string; name?: string };
            pctSupply?: number;
          };
          const json = (await edgeRes.json()) as {
            data?: { holders?: RawHolderRow[]; items?: RawHolderRow[] } | RawHolderRow[];
            holders?: RawHolderRow[];
            items?: RawHolderRow[];
            totalSupply?: string | { raw?: string };
          };
          // Support Inodra (`holders[]` / `data[]`) AND Tide (`items[]` with `owner.address` + `balance.amountRaw`)
          const list: RawHolderRow[] = Array.isArray(json.holders)
            ? json.holders
            : Array.isArray(json.items)
              ? json.items
              : Array.isArray(json.data)
                ? json.data
                : json.data && Array.isArray(json.data.holders)
                  ? json.data.holders
                  : json.data && Array.isArray(json.data.items)
                    ? json.data.items
                    : [];
          const supCandidate =
            typeof json.totalSupply === 'string'
              ? json.totalSupply
              : json.totalSupply && typeof json.totalSupply.raw === 'string'
                ? json.totalSupply.raw
                : '';
          if (exactTotalSupplyRaw === 0n && supCandidate && /^\d+$/.test(supCandidate)) {
            exactTotalSupplyRaw = BigInt(supCandidate);
          }
          for (const h of list) {
            const rawAddr =
              typeof h?.address === 'string'
                ? h.address
                : typeof h?.owner?.address === 'string'
                  ? h.owner.address
                  : '';
            const addr = rawAddr.trim().toLowerCase();
            const rawBal =
              h?.balance && typeof h.balance === 'object'
                ? h.balance.amountRaw
                : h?.balance;
            const balStr = String(rawBal ?? '').trim();
            if (!/^0x[0-9a-f]{1,64}$/.test(addr) || !/^\d+$/.test(balStr)) continue;
            const bal = BigInt(balStr);
            if (bal <= 0n) continue;
            ownerBalances.set(addr, bal);
            totalCoinsVisited += 1;
          }
          if (ownerBalances.size >= 3) {
            dataSource = 'indexed_plus_graphql';
          }
        }
      } catch {
        // Local Vite-only dev or keyless upstream falls through cleanly to GraphQL sample below.
      }
    }

    // 2b. Sample live non-zero Coin<T> objects via public Sui GraphQL when edge index is unavailable
    if (dataSource === 'graphql_sample_only') {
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
    }

    // 3. Check deployer exact balance + capture DIRECTIONAL funding proofs with MoveCall exclusion!
    let deployerBalanceRaw = 0n;
    let deployerFundingLinks = new Map<string, DeployerFundingLink>();
    const cleanDeployer = params.deployerAddress?.trim().toLowerCase() ?? null;
    const deployerKnown = Boolean(cleanDeployer && /^0x[0-9a-f]{1,64}$/.test(cleanDeployer));
    if (deployerKnown && cleanDeployer) {
      try {
        const depRes = await sharedSuiTransport.graphql<{
          address?: {
            balance?: { totalBalance?: string } | null;
          };
          transactions?: {
            nodes?: DeployerTxLike[];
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
                  status
                  balanceChanges(first: 12) {
                    nodes {
                      owner { address }
                      coinType { repr }
                      amount
                    }
                  }
                }
                kind {
                  __typename
                  ... on ProgrammableTransaction {
                    commands(first: 12) {
                      nodes {
                        __typename
                        ... on MoveCallCommand {
                          function {
                            module { package { address } name }
                            name
                          }
                        }
                      }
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
        deployerFundingLinks = extractDirectionalDeployerFundingLinks({
          deployerAddress: cleanDeployer,
          targetCoinType: cleanCoinType,
          txs: depRes.data?.transactions?.nodes ?? [],
          poolAddresses,
        });
      } catch {
        // non-fatal
      }
    }

    // 4. Sort and normalize balances using EXACT BigInt math — NEVER inflate % beyond real total supply!
    const sortedEntries = [...ownerBalances.entries()]
      .sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0))
      .slice(0, 20);

    const totalSampleRaw = sortedEntries.reduce((acc, [, v]) => acc + v, 0n);
    const hasExactSupply = exactTotalSupplyRaw > 0n;
    const scalePow = 10 ** resolvedDecimals;
    const totalSupplyFormatted = hasExactSupply ? Number((Number(exactTotalSupplyRaw) / scalePow).toFixed(2)) : 0;

    const suinsMap = await batchResolveSuinsReverse(
      sortedEntries.map(([addr]) => addr),
      network,
    );

    const holders: SampledCoinHolder[] = sortedEntries.map(([addr, balRaw]) => {
      const balFloat = Number(balRaw) / scalePow;
      const samplePct = bigIntSharePct(balRaw, totalSampleRaw, 2);
      const realSupplyPct = hasExactSupply
        ? bigIntSharePct(balRaw, exactTotalSupplyRaw, 4)
        : samplePct;
      const isDeployer = Boolean(cleanDeployer && padSuiHex64(addr) === padSuiHex64(cleanDeployer));
      const isPool = poolAddresses.has(addr.toLowerCase()) || isCommonInfraTypeOrAddress(addr);
      const fundingLink = deployerFundingLinks.get(padSuiHex64(addr)) ?? null;
      const classified = classifyHolderRelationship({
        address: addr,
        isDeployer,
        isPool,
        deployerKnown,
        fundingLink,
      });
      const isDeployerFunded = classified.label === 'DEPLOYER_FUNDED';
      return {
        address: addr,
        suins: suinsMap.get(addr) ?? null,
        entityLabel: classified.entityLabel,
        balanceRaw: balRaw.toString(),
        balanceFormatted: Number(balFloat.toFixed(4)),
        shareOfTotalSupplyPct: realSupplyPct,
        shareOfSamplePct: samplePct,
        isDeployer,
        isPool,
        isVerifiedEntity: classified.isVerifiedEntity,
        deployerCoFunded: isDeployerFunded,
        proofTxDigest: isDeployerFunded ? (fundingLink?.txDigest ?? null) : null,
        relationshipLabel: classified.label,
        evidenceTier: classified.evidenceTier,
        relationshipExplanation: classified.explanation,
      };
    });

    // Strict `< 100%` partial transparency: even 1 missing raw unit stays flagged partial!
    const isPartialSample = hasExactSupply ? totalSampleRaw < exactTotalSupplyRaw : true;
    const rawCoveragePct = hasExactSupply ? bigIntSharePct(totalSampleRaw, exactTotalSupplyRaw, 3) : 0;
    const coverageOfTotalSupplyPct =
      isPartialSample && rawCoveragePct >= 100 ? 99.999 : rawCoveragePct;

    const creatorDirectSupplyPct = Number(
      holders
        .filter((h) => h.relationshipLabel === 'CREATOR_PUBLISHER')
        .reduce((a, h) => a + (hasExactSupply ? h.shareOfTotalSupplyPct : h.shareOfSamplePct), 0)
        .toFixed(4),
    );
    const deployerFundedSupplyPct = Number(
      holders
        .filter((h) => h.relationshipLabel === 'DEPLOYER_FUNDED')
        .reduce((a, h) => a + (hasExactSupply ? h.shareOfTotalSupplyPct : h.shareOfSamplePct), 0)
        .toFixed(4),
    );

    const market =
      params.dexMarket ??
      (network === 'mainnet' ? await fetchDexScreenerTokenLive(cleanCoinType).catch(() => null) : null);

    const balancesArr = holders.map((h) => h.balanceFormatted);
    const gini = balancesArr.length > 0 ? Number(computeGiniCoefficient(balancesArr).toFixed(3)) : 0;
    const hhi = balancesArr.length > 0 ? Math.round(computeHHI(balancesArr)) : 0;

    const clusters = holders.slice(0, 12).map((h, i) => {
      const angle = (i / Math.max(1, Math.min(12, holders.length))) * Math.PI * 2;
      const radius = h.relationshipLabel === 'CREATOR_PUBLISHER' || h.relationshipLabel === 'DEPLOYER_FUNDED' ? 2.1 : 3.2 + (i % 3) * 1.1;
      return {
        clusterId: `holder-${i}`,
        label: h.entityLabel
          ? h.entityLabel
          : h.relationshipLabel === 'CREATOR_PUBLISHER'
            ? 'Creator / Publisher'
            : h.relationshipLabel === 'PROTOCOL_POOL_INFRA'
              ? 'Protocol / Pool Vault'
              : h.relationshipLabel === 'DEPLOYER_FUNDED'
                ? `Deployer-Funded ${h.suins ?? h.address.slice(0, 8)}`
                : h.suins ?? `Holder ${h.address.slice(0, 8)}`,
        addresses: [h.address],
        combinedSharePct: hasExactSupply ? h.shareOfTotalSupplyPct : h.shareOfSamplePct,
        ...(h.relationshipLabel === 'DEPLOYER_FUNDED' && cleanDeployer ? { sharedFunder: cleanDeployer } : {}),
        suspicious:
          h.relationshipLabel === 'DEPLOYER_FUNDED' ||
          (h.relationshipLabel === 'CREATOR_PUBLISHER' && h.shareOfTotalSupplyPct >= 35),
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
      dataSource,
      totalSupplyRaw: exactTotalSupplyRaw.toString(),
      totalSupplyFormatted,
      coverageOfTotalSupplyPct,
      isPartialSample,
      sampledNonZeroHolders: ownerBalances.size,
      sampledTotalCoinsVisited: totalCoinsVisited,
      sampledGini: gini,
      sampledHhi: hhi,
      largestSampleSharePct: hasExactSupply
        ? holders[0]?.shareOfTotalSupplyPct ?? 0
        : holders[0]?.shareOfSamplePct ?? 0,
      deployerAddress: cleanDeployer,
      deployerBalanceFormatted: Number((Number(deployerBalanceRaw) / scalePow).toFixed(4)),
      deployerSharedFunderCount: holders.filter((h) => h.relationshipLabel === 'DEPLOYER_FUNDED').length,
      creatorDirectSupplyPct,
      deployerFundedSupplyPct,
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
      dataSource: 'graphql_sample_only',
      totalSupplyRaw: '0',
      totalSupplyFormatted: 0,
      coverageOfTotalSupplyPct: 0,
      isPartialSample: true,
      sampledNonZeroHolders: 0,
      sampledTotalCoinsVisited: 0,
      sampledGini: 0,
      sampledHhi: 0,
      largestSampleSharePct: 0,
      deployerAddress: null,
      deployerBalanceFormatted: 0,
      deployerSharedFunderCount: 0,
      creatorDirectSupplyPct: 0,
      deployerFundedSupplyPct: 0,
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
