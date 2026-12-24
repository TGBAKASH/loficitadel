import { SUI_COIN_TYPE } from '@lofi-citadel/shared-types';
import type { SuiNetwork } from '../clients/dualNetwork.js';
import { verifyContractAuthenticity } from './protocolRegistry.js';

/**
 * Sui Incinerator & Storage-Rebate Reclaimer Engine (`suiIncinerator.ts`).
 *
 * Grounded 100% in official Sui Storage Fund docs & live Sui GraphQL reads:
 *   - Deleting / merging a `Coin<T>` refunds **99.99%** of its `storageRebate` deposit in MIST
 *     (0.01% retained by the Sui Storage Fund).
 *   - Calling `0x2::coin::destroy_zero<T>` deletes empty 0-balance coins & refunds ~99.99%.
 *   - Transferring an object to `0x0` ONLY hides clutter from wallets — on Sui the object still
 *     occupies validator state at `0x0`, so its rebate is **honestly `0` MIST**!
 *   - High-value / authority / domain / staking / Kiosk / LP objects are **strictly LOCKED**
 *     inside `protectedObjects` and can never be selected for burn or quarantine.
 */

const GRAPHQL_URL: Record<SuiNetwork, string> = {
  mainnet: 'https://graphql.mainnet.sui.io/graphql',
  testnet: 'https://graphql.testnet.sui.io/graphql',
};

export const REBATE_REFUND_BPS = 9999n;
export const BPS_DENOM = 10_000n;
const MIST_NUM = 1_000_000_000;

const HOMOGLYPH_RE = /[\u0400-\u04FF\u0370-\u03FF\u200B-\u200F\uFEFF]/;
const BAIT_WORDS_RE =
  /(airdrop|voucher|claim\s*now|free\s*sui|reward\s*box|bonus\s*token|\.xyz|\.top|\.vip|\.click|redeem\s*now|visit\s+http)/i;

const PROTECTED_PATTERNS: ReadonlyArray<{ re: RegExp; reason: string }> = [
  { re: /::UpgradeCap\b/i, reason: 'Controls package upgrades — losing it breaks contract governance.' },
  { re: /::TreasuryCap\b/i, reason: 'Controls coin mint/burn authority.' },
  { re: /::DenyCap/i, reason: 'Controls regulated coin freeze/pause list.' },
  { re: /::(AdminCap|MintCap|OwnerCap|NameCap|SuperAdmin|GovernanceCap|ManagerCap|[A-Za-z0-9_]*Cap)\b/i, reason: 'Privileged capability object.' },
  { re: /::package::Publisher\b/i, reason: 'Controls NFT Display & TransferPolicy branding.' },
  { re: /::kiosk::(Kiosk|KioskOwnerCap)\b/i, reason: 'Active Sui Kiosk or owner capability holding NFTs.' },
  { re: /::transfer_policy::TransferPolicy/i, reason: 'Active royalty / transfer policy.' },
  { re: /::staking_pool::StakedSui\b/i, reason: 'Staked SUI earning validator rewards.' },
  { re: /::(walrus_names|suins|name_service)::/i, reason: 'Registered SuiNS / Walrus domain name or NameCap.' },
  { re: /::(domain_registration|SubName)\b/i, reason: 'Registered domain name NFT.' },
  { re: /::(Position|LPPosition|LiquidityPosition|BalanceManager)\b/i, reason: 'Active DeFi LP position or DeepBook BalanceManager.' },
  { re: /::(MysticYeti|PolicyVault|SwapIntent|StewardBadge|YetiPass)\b/i, reason: 'Protected ecosystem NFT or protocol vault.' },
];

export interface RawWalletObject {
  readonly objectId: string;
  readonly version: number;
  readonly digest: string;
  readonly storageRebateMist: string;
  readonly typeRepr: string;
  readonly balanceRaw?: string | null;
  readonly kioskItemCount?: number | null;
  readonly kioskCapForId?: string | null;
}

export interface EmptyKioskItem {
  readonly kioskId: string;
  readonly kioskCapId: string;
  readonly storageRebateMist: string;
  readonly estimatedRefundSui: number;
}

export interface CoinMetaLite {
  readonly symbol: string;
  readonly name: string;
  readonly decimals: number;
  readonly description: string;
}

export interface ZeroBalanceCoinItem {
  readonly objectId: string;
  readonly version: number;
  readonly digest: string;
  readonly coinType: string;
  readonly symbol: string;
  readonly storageRebateMist: string;
  readonly estimatedRefundMist: string;
  readonly estimatedRefundSui: number;
}

export interface FragmentedCoinMember {
  readonly objectId: string;
  readonly version: number;
  readonly digest: string;
  readonly balanceRaw: string;
  readonly storageRebateMist: string;
  readonly estimatedRefundMist: string;
}

export interface FragmentedCoinGroup {
  readonly coinType: string;
  readonly symbol: string;
  readonly decimals: number;
  readonly isSui: boolean;
  readonly totalCoins: number;
  readonly mergeCount: number;
  readonly totalBalanceRaw: string;
  readonly formattedBalance: number;
  readonly primaryKeep: FragmentedCoinMember;
  readonly extraToMerge: FragmentedCoinMember[];
  readonly totalRebateLockedMist: string;
  readonly estimatedRefundMist: string;
  readonly estimatedRefundSui: number;
  readonly suspicious: boolean;
  readonly suspiciousReason?: string;
}

export interface SuspiciousJunkItem {
  readonly objectId: string;
  readonly version: number;
  readonly digest: string;
  readonly typeRepr: string;
  readonly displayLabel: string;
  readonly isCoin: boolean;
  readonly coinType?: string;
  readonly balanceRaw?: string;
  readonly reason: string;
  /** Transferring to 0x0 does NOT delete state on Sui, so rebate is honestly 0. */
  readonly rebateOnQuarantineMist: '0';
  readonly storageRebateLockedMist: string;
}

export interface ProtectedObjectItem {
  readonly objectId: string;
  readonly typeRepr: string;
  readonly shortType: string;
  readonly storageRebateMist: string;
  readonly reason: string;
}

export interface OtherDisposableItem {
  readonly objectId: string;
  readonly version: number;
  readonly digest: string;
  readonly typeRepr: string;
  readonly shortType: string;
  readonly storageRebateMist: string;
  readonly rebateOnQuarantineMist: '0';
}

export interface WalletRebateReport {
  readonly live: boolean;
  readonly network: SuiNetwork;
  readonly address: string;
  readonly totalObjectsSampled: number;
  readonly hasMorePages: boolean;
  readonly zeroBalanceCoins: ZeroBalanceCoinItem[];
  readonly fragmentedCoins: FragmentedCoinGroup[];
  readonly suspiciousJunk: SuspiciousJunkItem[];
  readonly protectedObjects: ProtectedObjectItem[];
  readonly emptyKiosks: EmptyKioskItem[];
  readonly otherObjects: OtherDisposableItem[];
  readonly totalLockedRebateMist: string;
  readonly totalLockedRebateSui: number;
  readonly reclaimableRebateMist: string;
  readonly reclaimableRebateSui: number;
  readonly estimatedComputeGasMist: string;
  readonly netEstimatedRebateMist: string;
  readonly netEstimatedRebateSui: number;
  readonly summary: string;
  readonly scannedAtMs: number;
  readonly latencyMs: number;
  readonly error?: string;
}

export function normalizeHexPrefix(addrOrType: string): string {
  const m = /^0x([0-9a-fA-F]+)(.*)$/.exec(addrOrType.trim());
  if (!m) return addrOrType.trim();
  const stripped = m[1]!.toLowerCase().replace(/^0+/, '') || '0';
  return `0x${stripped}${m[2] ?? ''}`;
}

export function extractCoinType(fullType: string): string | null {
  const m = /^0x0*2::coin::Coin<(.+)>$/i.exec(fullType.trim());
  if (!m) return null;
  return normalizeHexPrefix(m[1]!.trim());
}

export function isSuiType(coinType: string): boolean {
  return normalizeHexPrefix(coinType).toLowerCase() === normalizeHexPrefix(SUI_COIN_TYPE).toLowerCase();
}

export function shortTypeName(fullType: string): string {
  const base = fullType.split('<')[0] ?? fullType;
  const parts = base.split('::');
  return parts.length >= 2 ? `${parts[parts.length - 2]}::${parts[parts.length - 1]}` : parts[parts.length - 1] ?? fullType;
}

export function mistToSui(mist: bigint | string): number {
  const val = typeof mist === 'bigint' ? mist : BigInt(mist || '0');
  return Number((Number(val) / MIST_NUM).toFixed(6));
}

export function refundMist9999(rebateMist: bigint): bigint {
  if (rebateMist <= 0n) return 0n;
  return (rebateMist * REBATE_REFUND_BPS) / BPS_DENOM;
}

function detectSuspicious(typeRepr: string, displayText: string): string | null {
  const auth = verifyContractAuthenticity(typeRepr, displayText);
  if (auth.status === 'verified_official') return null;
  if (auth.status === 'impersonator_suspect') return auth.reason;
  if (HOMOGLYPH_RE.test(displayText)) return 'Contains hidden or look-alike Unicode (homoglyph phishing).';
  if (BAIT_WORDS_RE.test(displayText) && /(https?:\/\/|\.xyz|\.top|\.vip|\.click)/i.test(displayText)) {
    return 'Contains phishing URL or lure domain from an unverified contract.';
  }
  return null;
}

function findProtectionReason(typeRepr: string): string | null {
  for (const p of PROTECTED_PATTERNS) {
    if (p.re.test(typeRepr)) return p.reason;
  }
  return null;
}

/**
 * Pure deterministic classifier & exact BigInt MIST rebate calculator (unit-testable!).
 */
export function classifyWalletObjectsForRebate(input: {
  address: string;
  network: SuiNetwork;
  objects: RawWalletObject[];
  coinMetaMap?: Record<string, CoinMetaLite>;
  hasMorePages?: boolean;
  latencyMs?: number;
}): WalletRebateReport {
  const metaMap = input.coinMetaMap ?? {};
  const zeroBalanceCoins: ZeroBalanceCoinItem[] = [];
  const suspiciousJunk: SuspiciousJunkItem[] = [];
  const protectedObjects: ProtectedObjectItem[] = [];
  const emptyKiosks: EmptyKioskItem[] = [];
  const otherObjects: OtherDisposableItem[] = [];

  // Map empty 0x2::kiosk::Kiosk + matching 0x2::kiosk::KioskOwnerCap before main loop
  const kioskCapByKioskId = new Map<string, RawWalletObject>();
  const emptyKioskIds = new Set<string>();
  const emptyKioskCapIds = new Set<string>();
  for (const obj of input.objects) {
    if (/^0x0*2::kiosk::KioskOwnerCap\b/i.test(obj.typeRepr) && obj.kioskCapForId) {
      kioskCapByKioskId.set(normalizeHexPrefix(obj.kioskCapForId).toLowerCase(), obj);
    }
  }
  for (const obj of input.objects) {
    if (/^0x0*2::kiosk::Kiosk\b/i.test(obj.typeRepr) && obj.kioskItemCount === 0) {
      const capObj = kioskCapByKioskId.get(normalizeHexPrefix(obj.objectId).toLowerCase());
      if (capObj) {
        const combinedRebate = BigInt(obj.storageRebateMist || '0') + BigInt(capObj.storageRebateMist || '0');
        const refundMist = refundMist9999(combinedRebate);
        emptyKiosks.push({
          kioskId: obj.objectId,
          kioskCapId: capObj.objectId,
          storageRebateMist: combinedRebate.toString(),
          estimatedRefundSui: mistToSui(refundMist),
        });
        emptyKioskIds.add(obj.objectId.toLowerCase());
        emptyKioskCapIds.add(capObj.objectId.toLowerCase());
      }
    }
  }

  const coinBuckets = new Map<string, FragmentedCoinMember[]>();
  let totalLockedMist = 0n;

  for (const obj of input.objects) {
    const rebate = BigInt(obj.storageRebateMist || '0');
    totalLockedMist += rebate;
    const objIdLow = obj.objectId.toLowerCase();
    if (emptyKioskIds.has(objIdLow) || emptyKioskCapIds.has(objIdLow)) {
      continue;
    }

    const coinType = extractCoinType(obj.typeRepr);
    if (coinType) {
      const meta = metaMap[coinType];
      const symbol = meta?.symbol ?? (coinType.split('::').pop() ?? 'COIN');
      const balRaw = BigInt(obj.balanceRaw ?? '0');

      if (balRaw === 0n) {
        const refund = refundMist9999(rebate);
        zeroBalanceCoins.push({
          objectId: obj.objectId,
          version: obj.version,
          digest: obj.digest,
          coinType,
          symbol,
          storageRebateMist: rebate.toString(),
          estimatedRefundMist: refund.toString(),
          estimatedRefundSui: mistToSui(refund),
        });
        continue;
      }

      const susText = `${symbol} ${meta?.name ?? ''} ${meta?.description ?? ''} ${coinType}`;
      const susReason = isSuiType(coinType) ? null : detectSuspicious(coinType, susText);
      if (susReason) {
        suspiciousJunk.push({
          objectId: obj.objectId,
          version: obj.version,
          digest: obj.digest,
          typeRepr: obj.typeRepr,
          displayLabel: `${symbol} (${meta?.name ?? 'Suspicious Coin'})`,
          isCoin: true,
          coinType,
          balanceRaw: balRaw.toString(),
          reason: susReason,
          rebateOnQuarantineMist: '0',
          storageRebateLockedMist: rebate.toString(),
        });
        continue;
      }

      const bucket = coinBuckets.get(coinType) ?? [];
      bucket.push({
        objectId: obj.objectId,
        version: obj.version,
        digest: obj.digest,
        balanceRaw: balRaw.toString(),
        storageRebateMist: rebate.toString(),
        estimatedRefundMist: refundMist9999(rebate).toString(),
      });
      coinBuckets.set(coinType, bucket);
      continue;
    }

    const protReason = findProtectionReason(obj.typeRepr);
    if (protReason) {
      protectedObjects.push({
        objectId: obj.objectId,
        typeRepr: obj.typeRepr,
        shortType: shortTypeName(obj.typeRepr),
        storageRebateMist: rebate.toString(),
        reason: protReason,
      });
      continue;
    }

    const objSus = detectSuspicious(obj.typeRepr, shortTypeName(obj.typeRepr));
    if (objSus) {
      suspiciousJunk.push({
        objectId: obj.objectId,
        version: obj.version,
        digest: obj.digest,
        typeRepr: obj.typeRepr,
        displayLabel: shortTypeName(obj.typeRepr),
        isCoin: false,
        reason: objSus,
        rebateOnQuarantineMist: '0',
        storageRebateLockedMist: rebate.toString(),
      });
      continue;
    }

    otherObjects.push({
      objectId: obj.objectId,
      version: obj.version,
      digest: obj.digest,
      typeRepr: obj.typeRepr,
      shortType: shortTypeName(obj.typeRepr),
      storageRebateMist: rebate.toString(),
      rebateOnQuarantineMist: '0',
    });
  }

  const fragmentedCoins: FragmentedCoinGroup[] = [];
  for (const [coinType, members] of coinBuckets.entries()) {
    if (members.length < 2) continue;
    const sorted = [...members].sort((a, b) => {
      const diff = BigInt(b.balanceRaw) - BigInt(a.balanceRaw);
      return diff > 0n ? 1 : diff < 0n ? -1 : 0;
    });
    const primaryKeep = sorted[0]!;
    const extraToMerge = sorted.slice(1);
    const totalBal = sorted.reduce((acc, m) => acc + BigInt(m.balanceRaw), 0n);
    const locked = sorted.reduce((acc, m) => acc + BigInt(m.storageRebateMist), 0n);
    const refund = extraToMerge.reduce((acc, m) => acc + BigInt(m.estimatedRefundMist), 0n);
    const meta = metaMap[coinType];
    const decimals = isSuiType(coinType) ? 9 : (meta?.decimals ?? 9);
    const symbol = isSuiType(coinType) ? 'SUI' : (meta?.symbol ?? coinType.split('::').pop() ?? 'COIN');
    const susReason = isSuiType(coinType)
      ? null
      : detectSuspicious(coinType, `${symbol} ${meta?.name ?? ''} ${meta?.description ?? ''}`);

    fragmentedCoins.push({
      coinType,
      symbol,
      decimals,
      isSui: isSuiType(coinType),
      totalCoins: sorted.length,
      mergeCount: extraToMerge.length,
      totalBalanceRaw: totalBal.toString(),
      formattedBalance: Number(totalBal) / 10 ** decimals,
      primaryKeep,
      extraToMerge,
      totalRebateLockedMist: locked.toString(),
      estimatedRefundMist: refund.toString(),
      estimatedRefundSui: mistToSui(refund),
      suspicious: Boolean(susReason),
      suspiciousReason: susReason ?? undefined,
    });
  }

  fragmentedCoins.sort((a, b) => {
    const diff = BigInt(b.estimatedRefundMist) - BigInt(a.estimatedRefundMist);
    return diff > 0n ? 1 : diff < 0n ? -1 : 0;
  });

  const zeroRefundMist = zeroBalanceCoins.reduce((acc, z) => acc + BigInt(z.estimatedRefundMist), 0n);
  const mergeRefundMist = fragmentedCoins.reduce((acc, g) => acc + BigInt(g.estimatedRefundMist), 0n);
  const reclaimableMist = zeroRefundMist + mergeRefundMist;

  const actionItems =
    zeroBalanceCoins.length + fragmentedCoins.reduce((acc, g) => acc + g.mergeCount, 0);
  // Conservative client-side compute gas estimate before live validator dry-run overrides it
  const estimatedComputeGasMist = actionItems > 0 ? 1_200_000n : 0n;
  const netMist = reclaimableMist > estimatedComputeGasMist ? reclaimableMist - estimatedComputeGasMist : 0n;

  const summary =
    actionItems === 0
      ? `Clean wallet — 0 empty coins and 0 fragmented coins among ${input.objects.length} sampled objects.`
      : `Found ${zeroBalanceCoins.length} empty coin(s) + ${fragmentedCoins.reduce((a, g) => a + g.mergeCount, 0)} extra fragment(s) across ${fragmentedCoins.length} coin type(s) worth ~${mistToSui(reclaimableMist).toFixed(5)} SUI gross rebate.`;

  return {
    live: true,
    network: input.network,
    address: input.address,
    totalObjectsSampled: input.objects.length,
    hasMorePages: Boolean(input.hasMorePages),
    zeroBalanceCoins,
    fragmentedCoins,
    suspiciousJunk,
    protectedObjects,
    emptyKiosks,
    otherObjects,
    totalLockedRebateMist: totalLockedMist.toString(),
    totalLockedRebateSui: mistToSui(totalLockedMist),
    reclaimableRebateMist: reclaimableMist.toString(),
    reclaimableRebateSui: mistToSui(reclaimableMist),
    estimatedComputeGasMist: estimatedComputeGasMist.toString(),
    netEstimatedRebateMist: netMist.toString(),
    netEstimatedRebateSui: mistToSui(netMist),
    summary,
    scannedAtMs: Date.now(),
    latencyMs: Math.max(1, input.latencyMs ?? 1),
  };
}

async function gql<T>(
  network: SuiNetwork,
  query: string,
  variables: Record<string, unknown>,
  timeoutMs = 10_000,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(GRAPHQL_URL[network], {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Sui GraphQL HTTP ${res.status}`);
    const json = (await res.json()) as { data?: T; errors?: Array<{ message?: string }> };
    if (json.errors?.length && !json.data) {
      throw new Error(json.errors[0]?.message ?? 'GraphQL query failed');
    }
    return json.data as T;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Live paginated Sui GraphQL scanner for the Incinerator & Storage-Rebate Reclaimer.
 * Works read-only on ANY public `0x...` address (zero wallet connection, zero API keys).
 */
export async function scanWalletRebatesLive(
  address: string,
  network: SuiNetwork = 'mainnet',
  options?: { maxPages?: number },
): Promise<WalletRebateReport> {
  const started = Date.now();
  const cleanAddr = address.trim();
  const maxPages = Math.max(1, Math.min(8, options?.maxPages ?? 6));

  const pageQuery = `query RebateScan($addr: SuiAddress!, $after: String) {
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
    let after: string | null = null;
    let hasMorePages = false;

    for (let page = 0; page < maxPages; page += 1) {
      const data: {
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
      } = await gql(network, pageQuery, { addr: cleanAddr, after });

      const objs = data?.address?.objects;
      const nodes = objs?.nodes ?? [];
      for (const n of nodes) {
        const typeRepr = n.contents?.type?.repr ?? 'unknown::Unknown';
        const rawBal = n.contents?.json?.balance;
        rawObjects.push({
          objectId: n.address,
          version: Number(n.version ?? 0),
          digest: n.digest ?? '',
          storageRebateMist: String(n.storageRebate ?? '0'),
          typeRepr,
          balanceRaw: rawBal !== undefined && rawBal !== null ? String(rawBal) : null,
        });
      }
      hasMorePages = Boolean(objs?.pageInfo?.hasNextPage);
      after = objs?.pageInfo?.endCursor ?? null;
      if (!hasMorePages || !after) break;
    }

    // Best-effort metadata lookup for distinct coin types (up to 16 coins)
    const distinctCoinTypes = new Set<string>();
    for (const o of rawObjects) {
      const ct = extractCoinType(o.typeRepr);
      if (ct && !isSuiType(ct) && distinctCoinTypes.size < 16) {
        distinctCoinTypes.add(ct);
      }
    }

    const coinMetaMap: Record<string, CoinMetaLite> = {
      [normalizeHexPrefix(SUI_COIN_TYPE)]: {
        symbol: 'SUI',
        name: 'Sui',
        decimals: 9,
        description: 'Native Sui gas token',
      },
    };

    const metaList = [...distinctCoinTypes];
    if (metaList.length > 0) {
      const metaFields = metaList
        .map(
          (_, i) =>
            `m${i}: coinMetadata(coinType: $t${i}) { symbol name decimals description }`,
        )
        .join('\n');
      const metaVarsDecl = metaList.map((_, i) => `$t${i}: String!`).join(', ');
      const metaVars: Record<string, unknown> = {};
      metaList.forEach((ct, i) => {
        metaVars[`t${i}`] = ct;
      });
      const metaQuery = `query CoinMetas(${metaVarsDecl}) { ${metaFields} }`;
      try {
        const metaData = await gql<Record<string, { symbol?: string; name?: string; decimals?: number; description?: string } | null>>(
          network,
          metaQuery,
          metaVars,
          6500,
        );
        metaList.forEach((ct, i) => {
          const hit = metaData?.[`m${i}`];
          if (hit) {
            coinMetaMap[ct] = {
              symbol: hit.symbol ?? ct.split('::').pop() ?? 'COIN',
              name: hit.name ?? hit.symbol ?? 'Token',
              decimals: typeof hit.decimals === 'number' ? hit.decimals : 9,
              description: hit.description ?? '',
            };
          }
        });
      } catch {
        // Non-fatal: fallback cleanly to coinType suffix symbol
      }
    }

    return classifyWalletObjectsForRebate({
      address: cleanAddr,
      network,
      objects: rawObjects,
      coinMetaMap,
      hasMorePages,
      latencyMs: Date.now() - started,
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
