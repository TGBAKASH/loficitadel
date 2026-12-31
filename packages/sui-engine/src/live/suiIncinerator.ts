import { SUI_COIN_TYPE } from '@lofi-citadel/shared-types';
import type { SuiNetwork } from '../clients/dualNetwork.js';
import { getManyCoinMetadataLive, normalizeCoinTypeLookupKey } from '../transport/coinMetadataRegistry.js';
import { sharedSuiTransport } from '../transport/suiTransportPool.js';
import { verifyContractAuthenticity } from './protocolRegistry.js';

/**
 * Sui Incinerator & Storage-Rebate Reclaimer Engine (`suiIncinerator.ts`).
 *
 * Grounded 100% in official Sui Storage Fund docs & live Sui GraphQL reads via `sharedSuiTransport`:
 *   - Deleting / merging a `Coin<T>` refunds **99.99%** of its `storageRebate` deposit in MIST
 *     (0.01% retained by the Sui Storage Fund).
 *   - Calling `0x2::coin::destroy_zero<T>` deletes empty 0-balance coins & refunds ~99.99%.
 *   - Transferring an object to `0x0` ONLY hides clutter from wallets — on Sui the object still
 *     occupies validator state at `0x0`, so its rebate is **honestly `0` MIST**!
 *   - High-value / authority / domain / staking / Kiosk / LP objects are **strictly LOCKED**
 *     inside `protectedObjects` and can never be selected for burn or quarantine.
 */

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
  { re: /::(StakedWal|WithdrawStake|WithdrawRequest|StakeReceipt)(?:<|$)/i, reason: 'Staked WAL or pending staking withdrawal receipt.' },
  { re: /::(walrus_names|suins|name_service)::/i, reason: 'Registered SuiNS / Walrus domain name or NameCap.' },
  { re: /::(domain_registration|SubName|SuinsRegistration)(?:<|$)/i, reason: 'Registered domain name NFT.' },
  { re: /::[A-Za-z0-9_]*Key(?:<|$)/i, reason: 'Protocol obligation, lending, or access key.' },
  { re: /::[A-Za-z0-9_]*Position[A-Za-z0-9_]*(?:<|$)/i, reason: 'Active DeFi LP or lending position.' },
  { re: /::(BalanceManager|Obligation)(?:<|$)/i, reason: 'Active DeepBook BalanceManager or lending obligation.' },
  { re: /::(Blob|Storage|SharedBlob|Quilt)(?:<|$)/i, reason: 'Walrus storage allocation or archived blob object.' },
  { re: /::[A-Za-z0-9_]*(Ticket|Receipt|Voucher|Certificate|Pass|Badge|Nft|NFT)(?:<|$)/i, reason: 'Receipt, ticket, certificate, or NFT object.' },
  { re: /::(MysticYeti|PolicyVault|SwapIntent|StewardBadge|YetiPass)(?:<|$)/i, reason: 'Protected ecosystem NFT or protocol vault.' },
];

/**
 * Resolves shared `0x2::kiosk::Kiosk` objects referenced by owned `KioskOwnerCap.for`
 * using 1 batched Sui GraphQL `multiGetObjects` call (since shared Kiosks are never
 * returned by `address.objects` on Mainnet).
 */
export async function fetchSharedKioskObjectsForCaps(
  network: SuiNetwork,
  ownedObjects: readonly RawWalletObject[],
  gqlFn: <T>(net: SuiNetwork, query: string, vars: Record<string, unknown>) => Promise<{ data: T }> = (net, query, vars) =>
    sharedSuiTransport.graphql(net, query, vars, { timeoutMs: 7000 }),
): Promise<RawWalletObject[]> {
  const existingIds = new Set(ownedObjects.map((o) => normalizeHexPrefix(o.objectId).toLowerCase()));
  const kioskIds = Array.from(
    new Set(
      ownedObjects
        .filter((o) => /^0x0*2::kiosk::KioskOwnerCap\b/i.test(o.typeRepr) && typeof o.kioskCapForId === 'string')
        .map((o) => normalizeHexPrefix(o.kioskCapForId!).toLowerCase())
        .filter((id) => /^0x[0-9a-f]{1,64}$/.test(id) && !existingIds.has(id)),
    ),
  ).slice(0, 50);
  if (kioskIds.length === 0) return [];

  const query = `query SharedKiosks($keys: [ObjectKey!]!) {
    multiGetObjects(keys: $keys) {
      address
      version
      digest
      storageRebate
      asMoveObject {
        contents {
          type { repr }
          json
        }
      }
    }
  }`;
  try {
    const res = await gqlFn<{
      multiGetObjects?: Array<{
        address?: string;
        version?: number | string;
        digest?: string;
        storageRebate?: string | number | null;
        asMoveObject?: {
          contents?: {
            type?: { repr?: string };
            json?: { item_count?: string | number } | null;
          } | null;
        } | null;
      } | null>;
    }>(network, query, { keys: kioskIds.map((address) => ({ address })) });

    const out: RawWalletObject[] = [];
    for (const node of res.data?.multiGetObjects ?? []) {
      if (!node?.address) continue;
      const typeRepr = node.asMoveObject?.contents?.type?.repr ?? '';
      if (!/^0x0*2::kiosk::Kiosk\b/i.test(typeRepr)) continue;
      const rawItemCount = node.asMoveObject?.contents?.json?.item_count;
      const itemCount =
        rawItemCount !== undefined && rawItemCount !== null && /^\d+$/.test(String(rawItemCount))
          ? Number(rawItemCount)
          : null;
      out.push({
        objectId: node.address,
        version: Number(node.version ?? 0),
        digest: node.digest ?? '',
        storageRebateMist: String(node.storageRebate ?? '0'),
        typeRepr,
        kioskItemCount: itemCount,
      });
    }
    return out;
  } catch {
    return [];
  }
}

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
  readonly decimalsVerified?: boolean;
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

export interface WalletSuiBalanceBreakdown {
  readonly totalBalance?: string | number | null;
  readonly coinBalance?: string | number | null;
  readonly addressBalance?: string | number | null;
}

export interface WalletRebateReport {
  readonly live: boolean;
  readonly network: SuiNetwork;
  readonly address: string;
  readonly totalObjectsSampled: number;
  readonly hasMorePages: boolean;
  readonly suiTotalBalanceMist?: string;
  readonly suiCoinBalanceMist?: string;
  readonly suiAddressBalanceMist?: string;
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

function normalizeMistField(v: string | number | null | undefined): string | undefined {
  if (v === null || v === undefined) return undefined;
  const s = String(v).trim();
  return /^\d+$/.test(s) ? s : undefined;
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
  suiBalance?: WalletSuiBalanceBreakdown | null;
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
      decimalsVerified: isSuiType(coinType) || meta !== undefined,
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

  const suiTotalBalanceMist = normalizeMistField(input.suiBalance?.totalBalance);
  const suiCoinBalanceMist = normalizeMistField(input.suiBalance?.coinBalance);
  const suiAddressBalanceMist = normalizeMistField(input.suiBalance?.addressBalance);
  const hasAddressBalanceOnly =
    input.objects.length === 0 &&
    suiAddressBalanceMist !== undefined &&
    BigInt(suiAddressBalanceMist) > 0n;

  const summary =
    actionItems === 0
      ? hasAddressBalanceOnly
        ? `No Coin objects to reclaim — ${mistToSui(suiAddressBalanceMist).toFixed(4)} SUI lives in a Sui Address Balance (0 Coin objects, so no empty coins or storage rent deposits exist).`
        : `Clean wallet — 0 empty coins and 0 fragmented coins among ${input.objects.length} sampled objects.`
      : `Found ${zeroBalanceCoins.length} empty coin(s) + ${fragmentedCoins.reduce((a, g) => a + g.mergeCount, 0)} extra fragment(s) across ${fragmentedCoins.length} coin type(s) worth ~${mistToSui(reclaimableMist).toFixed(5)} SUI gross rebate.`;

  return {
    live: true,
    network: input.network,
    address: input.address,
    totalObjectsSampled: input.objects.length,
    hasMorePages: Boolean(input.hasMorePages),
    ...(suiTotalBalanceMist !== undefined ? { suiTotalBalanceMist } : {}),
    ...(suiCoinBalanceMist !== undefined ? { suiCoinBalanceMist } : {}),
    ...(suiAddressBalanceMist !== undefined ? { suiAddressBalanceMist } : {}),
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
  const res = await sharedSuiTransport.graphql<T>(network, query, variables, {
    timeoutMs,
    maxRetries: 1,
  });
  return res.data;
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

  const firstPageQuery = `query RebateScanFirst($addr: SuiAddress!, $after: String) {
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
    let suiBalance: WalletSuiBalanceBreakdown | null = null;
    let after: string | null = null;
    let hasMorePages = false;

    for (let page = 0; page < maxPages; page += 1) {
      const data: {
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
                json?: { balance?: string | number; item_count?: string | number; for?: string } | null;
              } | null;
            }>;
          };
        };
      } = await gql(network, page === 0 ? firstPageQuery : pageQuery, { addr: cleanAddr, after });

      if (page === 0 && data?.address?.balance) {
        suiBalance = data.address.balance;
      }

      const objs = data?.address?.objects;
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
      if (!hasMorePages || !after) break;
    }

    // Resolve shared Kiosk objects referenced by owned KioskOwnerCap.for in 1 batched query.
    const sharedKiosks = await fetchSharedKioskObjectsForCaps(network, rawObjects, async (net, q, vars) => ({
      data: await gql(net, q, vars),
    }));
    if (sharedKiosks.length > 0) {
      rawObjects.push(...sharedKiosks);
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
      try {
        const resolvedMap = await getManyCoinMetadataLive(metaList, network);
        for (const ct of metaList) {
          const hit = resolvedMap.get(normalizeCoinTypeLookupKey(ct));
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
      suiBalance,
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
