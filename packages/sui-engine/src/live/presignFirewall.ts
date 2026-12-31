import {
  CANONICAL_SUI_TYPE,
  PTB_MAX_BYTES,
  SENSITIVE_CAP_RE,
  decodePtb,
  isCanonicalNativeSuiTypeTag,
  isNonCoinStructType,
  normalizeHexAddress64,
  normalizeStructTag,
} from '@lofi-citadel/ptb-checker';
import type { SuiNetwork } from '../clients/dualNetwork.js';
import { getCoinMetadataLive } from '../transport/coinMetadataRegistry.js';
import { sharedSuiTransport, type SimulatedObjectChange } from '../transport/suiTransportPool.js';

const CANONICAL_SUI_LOWER = normalizeStructTag(CANONICAL_SUI_TYPE, { lowercaseIdentifiers: true })!;
const MAX_PRICE_RESPONSE_BYTES = 512 * 1024;
const MAX_VALID_DECIMALS = 18;

/**
 * Hardened Glacier Pre-Sign Transaction Blast-Radius Firewall (`presignFirewall.ts`).
 *
 * Accepts raw Base64 unsigned BCS transaction bytes (<= 128 KB, aligned with
 * `@lofi-citadel/ptb-checker` & Worker `/api/edge/v1/ptb-dryrun`) and performs:
 *   1. Bounded canonical BCS `TransactionData::V1` framing & round-trip decoding
 *      (`0xac` coin-reservation trailer rejection + all 8 Cap/Publisher checks)
 *   2. Direct validator simulation via `sharedSuiTransport.simulateRawTransaction`
 *   3. Decimal-normalized, USD-proportional anti-bait check (fails closed when
 *      USD pricing is missing/stale or incoming USD << outgoing USD — NEVER `SAFE`!)
 *   4. Chunked CoinMetadata resolution with explicit `partialInspection` flag
 */

export interface FirewallBalanceDelta {
  readonly owner: string;
  readonly coinType: string;
  readonly symbol: string;
  readonly amountRaw: string;
  readonly amountApprox: number;
  readonly decimalsVerified: boolean;
  readonly usdPrice?: number;
  readonly usdValueApprox?: number;
  readonly direction: 'IN' | 'OUT' | 'NET_ZERO';
}

export interface PresignFirewallReport {
  readonly live: boolean;
  readonly network: SuiNetwork;
  readonly simulationSuccess: boolean;
  readonly verdict: 'SAFE' | 'CAUTION' | 'HIGH_RISK' | 'FAILED';
  readonly headline: string;
  readonly plainEnglish: string[];
  readonly netGasSui: number;
  readonly balanceDeltas: FirewallBalanceDelta[];
  readonly partialInspection?: boolean;
  readonly capHits?: string[];
  readonly bcsIssues?: string[];
  readonly error?: string;
  readonly latencyMs: number;
}

const MAX_TX_BASE64_CHARS = Math.ceil((PTB_MAX_BYTES * 4) / 3) + 16;
const MAX_COIN_METADATA_TYPES = 64;
const METADATA_CHUNK_SIZE = 6;
const MAX_USD_PRICE_AGE_SEC = 10 * 60;
const MIN_FAIR_IN_TO_OUT_RATIO = 0.85;

const HIGH_VALUE_NON_COIN_RE =
  /(StakedSui|StakedWal|WithdrawStake|Position|Obligation|SuinsRegistration|MysticYeti|KioskOwnerCap|Receipt|Ticket|Blob|Storage|NFT)/i;
const KIOSK_OWNER_CAP_TYPE_RE = /^0x0*2::kiosk::KioskOwnerCap$/i;

function isCanonicalKioskCloseCall(decodedMoveCalls: ReadonlyArray<{ packageId: string; module: string; function: string }>): boolean {
  return decodedMoveCalls.some((mc) => {
    const pkg = normalizeHexAddress64(mc.packageId);
    return pkg === '0x0000000000000000000000000000000000000000000000000000000000000002' &&
      mc.module === 'kiosk' &&
      mc.function === 'close_and_withdraw';
  });
}

function classifyNonCoinObjectExits(params: {
  objectChanges?: readonly SimulatedObjectChange[];
  senderFilter: string;
  externalTransfers: number;
  netSuiMist: bigint;
  isKioskClose: boolean;
}): Array<{ objectId: string; objectType: string; reason: string; severe: boolean }> {
  if (!Array.isArray(params.objectChanges) || params.objectChanges.length === 0) return [];
  const exits: Array<{ objectId: string; objectType: string; reason: string; severe: boolean }> = [];
  for (const oc of params.objectChanges) {
    if (oc.inputState !== 'Exists') continue;
    const inOwner = oc.inputOwner;
    if (!inOwner || (inOwner.kind !== 'AddressOwner' && inOwner.kind !== 'ConsensusAddressOwner')) continue;
    if (normalizeHexAddress64(inOwner.address ?? '') !== params.senderFilter) continue;
    if (!isNonCoinStructType(oc.objectType)) continue;

    const outOwner = oc.outputOwner;
    const deleted = oc.idOperation === 'Deleted' || oc.outputState === 'DoesNotExist';
    const transferredAway =
      Boolean(outOwner) &&
      (outOwner!.kind === 'AddressOwner' || outOwner!.kind === 'ConsensusAddressOwner') &&
      normalizeHexAddress64(outOwner!.address ?? '') !== params.senderFilter;
    const wrapped = outOwner?.kind === 'ObjectOwner';
    const shared = outOwner?.kind === 'Shared';
    const frozen = outOwner?.kind === 'Immutable';
    if (!deleted && !transferredAway && !wrapped && !shared && !frozen) continue;

    const normType = normalizeStructTag(oc.objectType, { lowercaseIdentifiers: false }) ?? oc.objectType;
    // Exempt legitimate KioskOwnerCap burn strictly when SUI net delta >= 0 and no external transfer exists.
    if (
      deleted &&
      KIOSK_OWNER_CAP_TYPE_RE.test(normType) &&
      params.externalTransfers === 0 &&
      params.netSuiMist >= 0n &&
      params.isKioskClose
    ) {
      continue;
    }

    const reason = deleted
      ? 'deleted'
      : wrapped
        ? 'wrapped'
        : shared
          ? 'shared'
          : frozen
            ? 'frozen'
            : `transferred to ${(outOwner?.address ?? 'external').slice(0, 10)}…`;
    const isHighValue = SENSITIVE_CAP_RE.test(oc.objectType) || HIGH_VALUE_NON_COIN_RE.test(oc.objectType);
    const severe = isHighValue || transferredAway || wrapped || shared || frozen || !oc.objectType;
    exits.push({ objectId: oc.objectId, objectType: oc.objectType || 'unknown object', reason, severe });
  }
  return exits;
}

const VERIFIED_MAJOR_COINS = new Set<string>([
  '0x0000000000000000000000000000000000000000000000000000000000000002::sui::sui',
  '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::usdc',
  '0x5d4b302506645c37ff133b98c4b50a5ae14841659738d6d733d59d0d217a93bf::coin::coin',
  '0x375f70cf2ae4c00bf37117d0c85a2c71545e6ee05c4a5c7d282cd66a4504b068::usdt::usdt',
  '0xc060006111016b8a020ad5b33834984a437aaa7d3c74c18e09a95d48aceab08c::coin::coin',
  '0x44f838219cf67b058f3b37907b655f226153c18e33dfcd0da559a844fea9b1c1::usdsui::usdsui',
  '0x2053d08c1e2bd02791056171aab0fd12bd7cd7efad2ab8f6b9c8902f14df2ff2::ausd::ausd',
  '0x41d587e5336f1c86cad50d38a7136db99333bb9bda91cea4ba69115defeb1402::sui_usde::sui_usde',
  '0xce7ff77a83ea0cb6fd39bd8748e2ec89a3f41e8efdc3f4eb123e0ca37b184db2::buck::buck',
  '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::lofi::lofi',
  '0x06864a6f921804860930db6ddbe2e16acdf8504495ea7481637a1c8b9a8fe54b::cetus::cetus',
  '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::deep',
  '0x356a26eb9e012a68958082340d4c4116e7f55615cf27affcff209cf0ae544f59::wal::wal',
  '0xe1b45a0e641b9955a20aa0ad1c1f4ad86aad8afb07296d4085e349a50e90bdca::blue::blue',
  '0x5145494a5f5100e645e4b0aa950fa6b68f614e8c59e17bc5ded3495123a79178::ns::ns',
  '0x7016aae72cfc67f2fadf55769c0a7dd54291a583b63051a5ed71081cce836ac6::sca::sca',
  '0xb45fcfcc2cc07ce0702cc2d229621e046c906ef14d9b25e8e4d25f6e8763fef7::send::send',
  '0xbde4ba4c2e274a60ce15c1cfff9e5c42e41654ac8b6d906a57efa4bd3c29f47d::hasui::hasui',
  '0xf325ce1300e8dac124071d3152c5c5ee6174914f8bc2161e88329cf579246efc::afsui::afsui',
  '0xfa7ac3951fdca92c5200d468d31a365eb03b2be9936fde615e69f0c1274ad3a0::blub::blub',
  '0x8993129d72e733985f7f1a00396cbd055bad6f817fee36576ce483c8bbb8b87b::sudeng::sudeng',
  '0x76cb819b01abed502bee8a702b4c2d547532c12f25001c9dea795a5e631c26f1::fud::fud',
]);

const KNOWN_DECIMALS: Readonly<Record<string, { symbol: string; decimals: number }>> = {
  '0x0000000000000000000000000000000000000000000000000000000000000002::sui::sui': { symbol: 'SUI', decimals: 9 },
  '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::usdc': { symbol: 'USDC', decimals: 6 },
  '0x5d4b302506645c37ff133b98c4b50a5ae14841659738d6d733d59d0d217a93bf::coin::coin': { symbol: 'WUSDC', decimals: 6 },
  '0x375f70cf2ae4c00bf37117d0c85a2c71545e6ee05c4a5c7d282cd66a4504b068::usdt::usdt': { symbol: 'USDT', decimals: 6 },
  '0xc060006111016b8a020ad5b33834984a437aaa7d3c74c18e09a95d48aceab08c::coin::coin': { symbol: 'WUSDT', decimals: 6 },
  '0x44f838219cf67b058f3b37907b655f226153c18e33dfcd0da559a844fea9b1c1::usdsui::usdsui': { symbol: 'USDSUI', decimals: 6 },
  '0x2053d08c1e2bd02791056171aab0fd12bd7cd7efad2ab8f6b9c8902f14df2ff2::ausd::ausd': { symbol: 'AUSD', decimals: 6 },
  '0x41d587e5336f1c86cad50d38a7136db99333bb9bda91cea4ba69115defeb1402::sui_usde::sui_usde': { symbol: 'SUIUSDE', decimals: 6 },
  '0xce7ff77a83ea0cb6fd39bd8748e2ec89a3f41e8efdc3f4eb123e0ca37b184db2::buck::buck': { symbol: 'BUCK', decimals: 9 },
  '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::lofi::lofi': { symbol: 'LOFI', decimals: 9 },
  '0x06864a6f921804860930db6ddbe2e16acdf8504495ea7481637a1c8b9a8fe54b::cetus::cetus': { symbol: 'CETUS', decimals: 9 },
  '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::deep': { symbol: 'DEEP', decimals: 6 },
  '0x356a26eb9e012a68958082340d4c4116e7f55615cf27affcff209cf0ae544f59::wal::wal': { symbol: 'WAL', decimals: 9 },
  '0xe1b45a0e641b9955a20aa0ad1c1f4ad86aad8afb07296d4085e349a50e90bdca::blue::blue': { symbol: 'BLUE', decimals: 9 },
  '0x5145494a5f5100e645e4b0aa950fa6b68f614e8c59e17bc5ded3495123a79178::ns::ns': { symbol: 'NS', decimals: 6 },
  '0x7016aae72cfc67f2fadf55769c0a7dd54291a583b63051a5ed71081cce836ac6::sca::sca': { symbol: 'SCA', decimals: 9 },
  '0xb45fcfcc2cc07ce0702cc2d229621e046c906ef14d9b25e8e4d25f6e8763fef7::send::send': { symbol: 'SEND', decimals: 6 },
  '0xbde4ba4c2e274a60ce15c1cfff9e5c42e41654ac8b6d906a57efa4bd3c29f47d::hasui::hasui': { symbol: 'HASUI', decimals: 9 },
  '0xf325ce1300e8dac124071d3152c5c5ee6174914f8bc2161e88329cf579246efc::afsui::afsui': { symbol: 'AFSUI', decimals: 9 },
  '0xfa7ac3951fdca92c5200d468d31a365eb03b2be9936fde615e69f0c1274ad3a0::blub::blub': { symbol: 'BLUB', decimals: 2 },
  '0x8993129d72e733985f7f1a00396cbd055bad6f817fee36576ce483c8bbb8b87b::sudeng::sudeng': { symbol: 'HIPPO', decimals: 9 },
  '0x76cb819b01abed502bee8a702b4c2d547532c12f25001c9dea795a5e631c26f1::fud::fud': { symbol: 'FUD', decimals: 5 },
};

function canonicalizeCoinType(coinType: string): string {
  return normalizeStructTag(coinType, { lowercaseIdentifiers: true }) ?? coinType.trim().toLowerCase();
}

export function isCanonicalNativeSui(coinType: string): boolean {
  return isCanonicalNativeSuiTypeTag(coinType);
}

function hasConfusableUnicode(text: string): boolean {
  if (text.normalize('NFKC') !== text) return true;
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp === undefined) continue;
    if (
      (cp >= 0x0370 && cp <= 0x03ff) ||
      (cp >= 0x0400 && cp <= 0x04ff) ||
      (cp >= 0x200b && cp <= 0x200f) ||
      (cp >= 0x202a && cp <= 0x202e) ||
      (cp >= 0x2060 && cp <= 0x206f) ||
      (cp >= 0xfe00 && cp <= 0xfe0f) ||
      cp === 0xfeff ||
      (cp >= 0xe0000 && cp <= 0xe007f)
    ) {
      return true;
    }
  }
  return false;
}

function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.trim().replace(/\s+/g, '');
  if (typeof atob === 'function') {
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(clean, 'base64'));
}

function parseBigIntSafe(raw: string): bigint | null {
  const clean = raw.trim();
  return /^-?\d+$/.test(clean) ? BigInt(clean) : null;
}

function isValidCoinDecimals(decimals: number): boolean {
  return Number.isInteger(decimals) && decimals >= 0 && decimals <= MAX_VALID_DECIMALS;
}

function scaledAmountToNumber(raw: bigint, decimals: number): number {
  if (!isValidCoinDecimals(decimals)) return Number.NaN;
  const negative = raw < 0n;
  const abs = negative ? -raw : raw;
  const scale = 10n ** BigInt(decimals);
  const whole = abs / scale;
  const frac = abs % scale;
  const val = Number(whole) + Number(frac) / Number(scale);
  return negative ? -val : val;
}

function inspectDecodedCommandRisks(bytes: Uint8Array): {
  sender: string | null;
  hasCapCall: boolean;
  capHits: string[];
  transferCount: number;
  taintedObjectTransfers: number;
  externalTransfers: number;
  parseError: boolean;
  bcsIssues: string[];
  hasReservationTrailer: boolean;
  isKioskClose: boolean;
} {
  const decoded = decodePtb(bytes);
  if (!decoded.decoded) {
    return {
      sender: null,
      hasCapCall: false,
      capHits: [],
      transferCount: 0,
      taintedObjectTransfers: 0,
      externalTransfers: 0,
      parseError: true,
      bcsIssues: decoded.issues.map((i) => `${i.code}: ${i.message}`),
      hasReservationTrailer: false,
      isKioskClose: false,
    };
  }
  const senderNorm = decoded.sender ? normalizeHexAddress64(decoded.sender) : null;
  const taintedCmdResults = new Set<number>();
  const isTainted = (source: string): boolean => {
    if (source.startsWith('input:')) return true;
    if (source.startsWith('command:')) {
      const idx = Number(source.slice('command:'.length));
      return Number.isInteger(idx) && taintedCmdResults.has(idx);
    }
    return false;
  };
  for (const cmd of decoded.commands) {
    if (cmd.kind === 'MakeMoveVec' && cmd.arguments.some((a) => a.role === 'element' && isTainted(a.source))) {
      taintedCmdResults.add(cmd.index);
    } else if (cmd.kind === 'SplitCoins' && cmd.arguments.some((a) => a.role === 'coin' && isTainted(a.source))) {
      taintedCmdResults.add(cmd.index);
    }
  }
  let taintedObjectTransfers = 0;
  let externalTransfers = 0;
  for (const xfer of decoded.transfers) {
    const dest = xfer.recipient ? normalizeHexAddress64(xfer.recipient) : null;
    if (!dest || !senderNorm || dest !== senderNorm) {
      externalTransfers += 1;
    }
    if (xfer.objects.some((o) => isTainted(o.source))) {
      taintedObjectTransfers += 1;
    }
  }
  return {
    sender: senderNorm,
    hasCapCall: decoded.sensitiveCapHits.length > 0,
    capHits: decoded.sensitiveCapHits,
    transferCount: decoded.transfers.length,
    taintedObjectTransfers,
    externalTransfers,
    isKioskClose: isCanonicalKioskCloseCall(decoded.moveCalls),
    parseError: false,
    bcsIssues: decoded.issues.map((i) => `${i.code}: ${i.message}`),
    hasReservationTrailer: decoded.hasReservationTrailer,
  };
}

async function readBoundedPriceJson(res: Response, maxBytes: number): Promise<unknown> {
  const len = Number(res.headers.get('content-length') ?? '0');
  if (Number.isFinite(len) && len > maxBytes) {
    throw new Error('Price response exceeded safety cap.');
  }
  if (!res.body) {
    const text = await res.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
      throw new Error('Price response exceeded safety cap.');
    }
    return JSON.parse(text);
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error('Price response exceeded safety cap.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    merged.set(c, off);
    off += c.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(merged));
}

export async function fetchUsdPricesBestEffort(
  coinTypes: readonly string[],
  network: SuiNetwork,
  provided?: Readonly<Record<string, number>>,
): Promise<Map<string, number>> {
  const priceMap = new Map<string, number>();
  if (provided) {
    for (const [k, v] of Object.entries(provided)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        priceMap.set(canonicalizeCoinType(k), v);
      }
    }
    return priceMap;
  }
  if (network !== 'mainnet' || coinTypes.length === 0) return priceMap;
  const normalizedList = Array.from(new Set(coinTypes))
    .map((ct) => normalizeStructTag(ct, { lowercaseIdentifiers: false }))
    .filter((ct): ct is string => Boolean(ct))
    .slice(0, 30);
  if (normalizedList.length === 0) return priceMap;

  // Tier 1: Coalesced Edge Worker multi-source price endpoint (browser context only)
  if (typeof window !== 'undefined') {
    try {
      const qs = encodeURIComponent(normalizedList.join(','));
      const edgeRes = await fetch(`/api/edge/market/prices?coins=${qs}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4_500),
      });
      if (edgeRes.ok) {
        const j = (await readBoundedPriceJson(edgeRes, MAX_PRICE_RESPONSE_BYTES)) as {
          prices?: Record<string, { priceUsd?: number }>;
          disagreements?: string[];
        };
        const disagreed = new Set((j.disagreements ?? []).map((ct) => canonicalizeCoinType(ct)));
        for (const [k, entry] of Object.entries(j.prices ?? {})) {
          const canon = canonicalizeCoinType(k);
          const px = Number(entry?.priceUsd);
          if (!disagreed.has(canon) && Number.isFinite(px) && px > 0) {
            priceMap.set(canon, px);
          }
        }
        // Only short-circuit when every requested coin resolved (or explicitly disagreed)
        if (normalizedList.every((ct) => {
          const c = canonicalizeCoinType(ct);
          return priceMap.has(c) || disagreed.has(c);
        })) {
          return priceMap;
        }
      }
    } catch {
      // Static dev preview without Worker falls through to direct backups below
    }
  }

  // Tier 2 & 3: Direct DefiLlama Coins (fresh <= 600s) + DexScreener (liq >= $5k) + Coinbase SUI-USD cross-check
  const safeKeys = normalizedList.map((ct) => encodeURIComponent(`sui:${ct}`));
  const needsSui = normalizedList.some((ct) => canonicalizeCoinType(ct) === CANONICAL_SUI_LOWER);
  const llamaMap = new Map<string, number>();
  const dsMap = new Map<string, { price: number; liq: number }>();
  let coinbaseSuiUsd: number | null = null;

  await Promise.allSettled([
    (async () => {
      const res = await fetch(`https://coins.llama.fi/prices/current/${safeKeys.join(',')}`, {
        headers: { Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(4_000),
      });
      if (!res.ok) return;
      const json = (await readBoundedPriceJson(res, MAX_PRICE_RESPONSE_BYTES)) as {
        coins?: Record<string, { price?: number; timestamp?: number }>;
      };
      const nowSec = Math.floor(Date.now() / 1000);
      for (const [k, entry] of Object.entries(json.coins ?? {})) {
        const rawCt = k.replace(/^sui:/i, '');
        const ts = Number(entry?.timestamp);
        const px = Number(entry?.price);
        if (
          Number.isFinite(px) &&
          px > 0 &&
          Number.isFinite(ts) &&
          ts > 0 &&
          ts <= nowSec + 60 &&
          nowSec - ts <= MAX_USD_PRICE_AGE_SEC
        ) {
          llamaMap.set(canonicalizeCoinType(rawCt), px);
        }
      }
    })(),
    (async () => {
      const res = await fetch(
        `https://api.dexscreener.com/tokens/v1/sui/${normalizedList.join(',')}`,
        {
          headers: { Accept: 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(4_000),
        },
      );
      if (!res.ok) return;
      const pairs = (await readBoundedPriceJson(res, MAX_PRICE_RESPONSE_BYTES)) as Array<{
        chainId?: string;
        baseToken?: { address?: string };
        priceUsd?: string | number;
        liquidity?: { usd?: number };
      }>;
      if (!Array.isArray(pairs)) return;
      for (const p of pairs) {
        if (p.chainId !== 'sui' || !p.baseToken?.address) continue;
        const px = Number(p.priceUsd);
        const liq = Number(p.liquidity?.usd ?? 0);
        if (!Number.isFinite(px) || px <= 0 || !Number.isFinite(liq) || liq < 5_000) continue;
        const canon = canonicalizeCoinType(p.baseToken.address);
        const prev = dsMap.get(canon);
        if (!prev || liq > prev.liq) dsMap.set(canon, { price: px, liq });
      }
    })(),
    needsSui
      ? (async () => {
          const res = await fetch('https://api.coinbase.com/v2/prices/SUI-USD/spot', {
            headers: { Accept: 'application/json' },
            redirect: 'error',
            signal: AbortSignal.timeout(3_500),
          });
          if (!res.ok) return;
          const j = (await readBoundedPriceJson(res, 64 * 1024)) as { data?: { amount?: string } };
          const px = Number(j.data?.amount);
          if (Number.isFinite(px) && px > 0) coinbaseSuiUsd = px;
        })()
      : Promise.resolve(),
  ]);

  for (const ct of normalizedList) {
    const canon = canonicalizeCoinType(ct);
    if (priceMap.has(canon)) continue;
    const llama = llamaMap.get(canon);
    const ds = dsMap.get(canon)?.price;
    const cb = canon === CANONICAL_SUI_LOWER && coinbaseSuiUsd ? coinbaseSuiUsd : undefined;
    const candidates = [llama, ds, cb].filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);
    if (candidates.length === 0) continue;
    // Fail closed if independent sources disagree by >15%
    if (candidates.length >= 2) {
      const minP = Math.min(...candidates);
      const maxP = Math.max(...candidates);
      if (minP > 0 && (maxP - minP) / minP > 0.15) continue;
    }
    const chosen = llama ?? cb ?? ds;
    if (chosen !== undefined) priceMap.set(canon, chosen);
  }
  return priceMap;
}

export async function analyzeUnsignedTxBlastRadius(params: {
  txBytesBase64: string;
  network?: SuiNetwork;
  expectedSender?: string | null;
  /** Optional caller-supplied USD spot prices keyed by coinType (used for deterministic pricing checks). */
  usdPricesByCoinType?: Readonly<Record<string, number>>;
  /** Internal/testing flag: disable outbound price lookup when verifying missing-price fail-closed behavior. */
  skipLivePriceFetch?: boolean;
}): Promise<PresignFirewallReport> {
  const network = params.network ?? 'mainnet';
  const raw = params.txBytesBase64.trim();

  if (!raw || raw.length < 16) {
    return {
      live: false,
      network,
      simulationSuccess: false,
      verdict: 'FAILED',
      headline: 'Paste valid Base64 unsigned transaction bytes.',
      plainEnglish: ['Open your wallet preview or AI agent payload and copy the raw Base64 transaction bytes.'],
      netGasSui: 0,
      balanceDeltas: [],
      error: 'Empty or too short input',
      latencyMs: 0,
    };
  }

  if (raw.length > MAX_TX_BASE64_CHARS) {
    return {
      live: false,
      network,
      simulationSuccess: false,
      verdict: 'FAILED',
      headline: `Transaction payload exceeds ${Math.round(PTB_MAX_BYTES / 1024)} KB safety cap.`,
      plainEnglish: ['Refused oversized payload to protect browser and edge memory.'],
      netGasSui: 0,
      balanceDeltas: [],
      error: 'payload_too_large',
      latencyMs: 0,
    };
  }

  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(raw);
  } catch {
    return {
      live: false,
      network,
      simulationSuccess: false,
      verdict: 'FAILED',
      headline: 'Input is not valid Base64 transaction bytes.',
      plainEnglish: ['For already-executed transactions, paste the 44-character transaction hash instead.'],
      netGasSui: 0,
      balanceDeltas: [],
      error: 'Invalid base64',
      latencyMs: 0,
    };
  }

  // Reject forged / non-canonical BCS framing BEFORE touching the RPC simulator.
  const cmdRisk = inspectDecodedCommandRisks(bytes);
  if (cmdRisk.parseError || cmdRisk.hasReservationTrailer) {
    return {
      live: false,
      network,
      simulationSuccess: false,
      verdict: 'HIGH_RISK',
      headline: cmdRisk.hasReservationTrailer
        ? 'Synthetic 0xac coin-reservation reference blocked'
        : 'Non-canonical or malformed BCS transaction bytes rejected',
      plainEnglish: cmdRisk.bcsIssues.length
        ? cmdRisk.bcsIssues
        : ['Raw bytes failed bounded canonical TransactionData::V1 verification (fail-closed).'],
      netGasSui: 0,
      balanceDeltas: [],
      bcsIssues: cmdRisk.bcsIssues,
      error: cmdRisk.hasReservationTrailer ? 'reservation_trailer_blocked' : 'non_canonical_bcs',
      latencyMs: 0,
    };
  }

  // Normalize expectedSender strictly to 64-hex lowercase; default to decoded wire sender when omitted.
  // Fail closed if wire sender is missing, expectedSender is invalid, or they mismatch.
  const rawExpected = params.expectedSender?.trim() ?? '';
  const senderFilter = rawExpected ? normalizeHexAddress64(rawExpected) : cmdRisk.sender;
  if (!cmdRisk.sender || !senderFilter) {
    return {
      live: false,
      network,
      simulationSuccess: false,
      verdict: 'HIGH_RISK',
      headline: rawExpected ? 'Invalid expected sender address' : 'Transaction sender address could not be verified',
      plainEnglish: ['Fail-closed: refusing to evaluate balance deltas without a valid 64-hex Sui sender address.'],
      netGasSui: 0,
      balanceDeltas: [],
      bcsIssues: cmdRisk.bcsIssues,
      error: rawExpected ? 'invalid_expected_sender' : 'invalid_sender',
      latencyMs: 0,
    };
  }
  if (senderFilter !== cmdRisk.sender) {
    return {
      live: false,
      network,
      simulationSuccess: false,
      verdict: 'HIGH_RISK',
      headline: 'Transaction sender does not match expected wallet',
      plainEnglish: [
        `Decoded wire sender ${cmdRisk.sender.slice(0, 10)}… does not match expected wallet ${senderFilter.slice(0, 10)}….`,
      ],
      netGasSui: 0,
      balanceDeltas: [],
      bcsIssues: cmdRisk.bcsIssues,
      error: 'sender_mismatch',
      latencyMs: 0,
    };
  }

  try {
    const sim = await sharedSuiTransport.simulateRawTransaction(network, bytes);
    const netGasSui = Number(parseBigIntSafe(sim.netGasMist) ?? 0n) / 1e9;

    // Fetch real on-chain decimals in safe chunks of 6 (never silently drop after 12!).
    const uniqueTypes = Array.from(new Set(sim.balanceChanges.map((bc) => bc.coinType)));
    const partialInspection = uniqueTypes.length > MAX_COIN_METADATA_TYPES;
    const toResolve = uniqueTypes.slice(0, MAX_COIN_METADATA_TYPES);
    const metaMap = new Map<string, { symbol: string; decimals: number; verified: boolean; outOfRange?: boolean }>();

    for (let i = 0; i < toResolve.length; i += METADATA_CHUNK_SIZE) {
      const chunk = toResolve.slice(i, i + METADATA_CHUNK_SIZE);
      await Promise.all(
        chunk.map(async (ct) => {
          const canon = canonicalizeCoinType(ct);
          const known = KNOWN_DECIMALS[canon];
          if (known) {
            metaMap.set(ct, { symbol: known.symbol, decimals: known.decimals, verified: true });
            return;
          }
          try {
            const liveMeta = await getCoinMetadataLive(ct, network);
            if (liveMeta && (liveMeta.resolvedFrom === 'graphql_live' || liveMeta.resolvedFrom === 'seed')) {
              if (isValidCoinDecimals(liveMeta.decimals)) {
                metaMap.set(ct, {
                  symbol: (liveMeta.symbol || ct.split('::')[2] || 'COIN').slice(0, 14),
                  decimals: liveMeta.decimals,
                  verified: true,
                });
                return;
              }
              const parts = ct.split('::');
              metaMap.set(ct, {
                symbol: (liveMeta.symbol || parts[2] || 'COIN').slice(0, 14),
                decimals: liveMeta.decimals,
                verified: false,
                outOfRange: true,
              });
              return;
            }
          } catch {
            // leave unverified
          }
          const parts = ct.split('::');
          metaMap.set(ct, { symbol: (parts[2] ?? 'COIN').slice(0, 14), decimals: 9, verified: false });
        }),
      );
    }

    const usdPrices = params.skipLivePriceFetch
      ? await fetchUsdPricesBestEffort([], network, params.usdPricesByCoinType)
      : await fetchUsdPricesBestEffort(toResolve, network, params.usdPricesByCoinType);

    let invalidDecimalDelta = false;
    let malformedBalanceDelta = false;
    const deltas: FirewallBalanceDelta[] = sim.balanceChanges.map((bc) => {
      const meta = metaMap.get(bc.coinType) ?? { symbol: 'COIN', decimals: 9, verified: false };
      const parsedRaw = parseBigIntSafe(bc.amount);
      if (parsedRaw === null) malformedBalanceDelta = true;
      const rawBig = parsedRaw ?? 0n;
      const decValid = !meta.outOfRange && isValidCoinDecimals(meta.decimals);
      const decimalsOk = meta.verified && decValid;
      if (meta.outOfRange || !decValid) invalidDecimalDelta = true;
      const val = decValid ? scaledAmountToNumber(rawBig, meta.decimals) : Number.NaN;
      const px = decimalsOk ? usdPrices.get(canonicalizeCoinType(bc.coinType)) : undefined;
      return {
        owner: bc.owner,
        coinType: bc.coinType,
        symbol: meta.symbol,
        amountRaw: bc.amount,
        amountApprox: Number.isFinite(val) ? val : 0,
        decimalsVerified: decimalsOk,
        ...(px !== undefined && Number.isFinite(val) ? { usdPrice: px, usdValueApprox: Math.abs(val) * px } : {}),
        direction: rawBig > 0n ? 'IN' : rawBig < 0n ? 'OUT' : 'NET_ZERO',
      };
    });

    if (malformedBalanceDelta) {
      return {
        live: true,
        network,
        simulationSuccess: sim.success,
        verdict: 'HIGH_RISK',
        headline: 'Malformed simulation balance delta rejected',
        plainEnglish: ['Simulator returned a non-integer balance change amount — refusing to mark transaction safe (fail-closed).'],
        netGasSui,
        balanceDeltas: deltas,
        partialInspection,
        ...(cmdRisk.bcsIssues.length > 0 ? { bcsIssues: cmdRisk.bcsIssues } : {}),
        error: 'malformed_balance_delta',
        latencyMs: sim.latencyMs,
      };
    }

    const relevantOuts = deltas.filter((d) => {
      const o = normalizeHexAddress64(d.owner);
      return d.direction === 'OUT' && o === senderFilter;
    });
    const relevantIns = deltas.filter((d) => {
      const o = normalizeHexAddress64(d.owner);
      return d.direction === 'IN' && o === senderFilter;
    });
    const verifiedMajorIns = relevantIns.filter(
      (d) => d.decimalsVerified && VERIFIED_MAJOR_COINS.has(canonicalizeCoinType(d.coinType)),
    );
    const suiOut = relevantOuts
      .filter((d) => canonicalizeCoinType(d.coinType) === CANONICAL_SUI_LOWER)
      .reduce((acc, d) => acc + Math.abs(d.amountApprox), 0);
    // Compare canonical lowercased struct tags so `0x2::sui::sui` does not false-positive as a fake third-party package,
    // while `0xevil::sui::SUI` and `0xevil::sui::sui` are BOTH caught as spoofed coins.
    const spoofedSui = deltas.some((d) => {
      const canon = canonicalizeCoinType(d.coinType);
      return canon.endsWith('::sui::sui') && canon !== CANONICAL_SUI_LOWER;
    });
    const confusable = deltas.some(
      (d) => hasConfusableUnicode(d.symbol) || hasConfusableUnicode(d.coinType),
    );

    const lines: string[] = [];
    if (cmdRisk.bcsIssues.length > 0) {
      lines.push(...cmdRisk.bcsIssues.map((issue) => `BCS notice: ${issue}`));
    }
    if (partialInspection) {
      lines.push(
        `Partial metadata inspection: resolved first ${MAX_COIN_METADATA_TYPES} of ${uniqueTypes.length} distinct coin types.`,
      );
    }
    if (invalidDecimalDelta) {
      lines.push('One or more coin types reported out-of-range decimals (>18 or negative) — value ratio cannot be trusted.');
    }

    if (!sim.success) {
      lines.push(`Transaction failed during Sui validator dry-run: ${sim.error ?? 'unknown abort'}.`);
      lines.push('Do NOT force-sign this transaction — it will burn gas or fail on-chain.');
      return {
        live: true,
        network,
        simulationSuccess: false,
        verdict: 'FAILED',
        headline: 'Dry-run reverted on Sui validators',
        plainEnglish: lines,
        netGasSui,
        balanceDeltas: deltas,
        partialInspection,
        ...(cmdRisk.bcsIssues.length > 0 ? { bcsIssues: cmdRisk.bcsIssues } : {}),
        error: sim.error,
        latencyMs: sim.latencyMs,
      };
    }

    if (spoofedSui || confusable) {
      lines.push('Spoofed coin detected (fake package claiming ::sui::SUI or look-alike Unicode).');
      return {
        live: true,
        network,
        simulationSuccess: true,
        verdict: 'HIGH_RISK',
        headline: 'Spoofed / look-alike coin detected',
        plainEnglish: lines,
        netGasSui,
        balanceDeltas: deltas,
        partialInspection,
        ...(cmdRisk.bcsIssues.length > 0 ? { bcsIssues: cmdRisk.bcsIssues } : {}),
        latencyMs: sim.latencyMs,
      };
    }

    const netSuiMist = deltas
      .filter((d) => normalizeHexAddress64(d.owner) === senderFilter && canonicalizeCoinType(d.coinType) === CANONICAL_SUI_LOWER)
      .reduce((acc, d) => acc + (parseBigIntSafe(d.amountRaw) ?? 0n), 0n);

    const nonCoinExits = classifyNonCoinObjectExits({
      objectChanges: sim.objectChanges,
      senderFilter,
      externalTransfers: cmdRisk.externalTransfers,
      netSuiMist,
      isKioskClose: cmdRisk.isKioskClose,
    });

    const exemptOnlyKioskCap =
      cmdRisk.isKioskClose &&
      cmdRisk.externalTransfers === 0 &&
      netSuiMist >= 0n &&
      cmdRisk.capHits.length > 0 &&
      cmdRisk.capHits.every((h) => /kioskownercap/i.test(h)) &&
      nonCoinExits.length === 0;

    if (cmdRisk.hasCapCall && !exemptOnlyKioskCap) {
      lines.push(
        `Transaction references privileged capability or package write (${cmdRisk.capHits.slice(0, 3).join(', ')}).`,
      );
      lines.push('STOP unless you explicitly intend to transfer or modify contract/admin authority.');
      return {
        live: true,
        network,
        simulationSuccess: true,
        verdict: 'HIGH_RISK',
        headline: 'Privileged capability operation detected',
        plainEnglish: lines,
        netGasSui,
        balanceDeltas: deltas,
        partialInspection,
        capHits: cmdRisk.capHits,
        ...(cmdRisk.bcsIssues.length > 0 ? { bcsIssues: cmdRisk.bcsIssues } : {}),
        latencyMs: sim.latencyMs,
      };
    }

    if (nonCoinExits.length > 0) {
      const severe = nonCoinExits.some((e) => e.severe);
      for (const exit of nonCoinExits.slice(0, 4)) {
        lines.push(`Non-coin asset exit: ${exit.objectType} (${exit.objectId.slice(0, 10)}…) will be ${exit.reason}.`);
      }
      lines.push('STOP unless you intentionally want to move, wrap, share, freeze, or destroy these non-coin assets.');
      return {
        live: true,
        network,
        simulationSuccess: true,
        verdict: severe ? 'HIGH_RISK' : 'CAUTION',
        headline: severe
          ? `Non-coin asset exit detected (${nonCoinExits.length} object(s))`
          : `Non-coin object deleted (${nonCoinExits.length} object(s)) — review carefully`,
        plainEnglish: lines,
        netGasSui,
        balanceDeltas: deltas,
        partialInspection,
        ...(cmdRisk.bcsIssues.length > 0 ? { bcsIssues: cmdRisk.bcsIssues } : {}),
        latencyMs: sim.latencyMs,
      };
    }

    if (relevantOuts.length > 0 && verifiedMajorIns.length === 0) {
      const outSummary = relevantOuts
        .slice(0, 3)
        .map((d) => `${Math.abs(d.amountApprox).toFixed(4)} ${d.symbol}${d.decimalsVerified ? '' : ' (unverified dec.)'}`)
        .join(', ');
      if (relevantIns.length > 0) {
        const allOutsPriced = !invalidDecimalDelta && relevantOuts.every((d) => d.usdValueApprox !== undefined);
        const allInsPriced = !invalidDecimalDelta && relevantIns.every((d) => d.usdValueApprox !== undefined);
        if (allOutsPriced && allInsPriced) {
          const totalOutUsd = relevantOuts.reduce((acc, d) => acc + (d.usdValueApprox ?? 0), 0);
          const totalInUsd = relevantIns.reduce((acc, d) => acc + (d.usdValueApprox ?? 0), 0);
          if (totalOutUsd > 0 && totalInUsd >= totalOutUsd * MIN_FAIR_IN_TO_OUT_RATIO) {
            lines.push(
              `Simulated exchange: sends ${outSummary} (~$${totalOutUsd.toFixed(2)}) and receives uncurated token ${relevantIns[0]!.symbol} (~$${totalInUsd.toFixed(2)}).`,
            );
            lines.push('Token is not on the curated major-coin allowlist, but cross-verified liquid USD value covers >= 85% of outflow. Review contract authenticity before signing.');
            return {
              live: true,
              network,
              simulationSuccess: true,
              verdict: 'CAUTION',
              headline: `Uncurated output token (${relevantIns[0]!.symbol}) — fair value ratio`,
              plainEnglish: lines,
              netGasSui,
              balanceDeltas: deltas,
              partialInspection,
              ...(cmdRisk.bcsIssues.length > 0 ? { bcsIssues: cmdRisk.bcsIssues } : {}),
              latencyMs: sim.latencyMs,
            };
          }
          if (totalOutUsd > 0) {
            const pct = ((totalInUsd / totalOutUsd) * 100).toFixed(2);
            lines.push(`SEVERE VALUE LOSS / BAIT RETURN: sends ${outSummary} (~$${totalOutUsd.toFixed(2)}) and receives uncurated ${relevantIns[0]!.symbol} (~$${totalInUsd.toFixed(2)}, ${pct}%).`);
            return {
              live: true,
              network,
              simulationSuccess: true,
              verdict: 'HIGH_RISK',
              headline: `Possible bait-token drain (${pct}% value returned)`,
              plainEnglish: lines,
              netGasSui,
              balanceDeltas: deltas,
              partialInspection,
              ...(cmdRisk.bcsIssues.length > 0 ? { bcsIssues: cmdRisk.bcsIssues } : {}),
              latencyMs: sim.latencyMs,
            };
          }
        }
      }
      lines.push(`One-way outflow detected: ${outSummary} leaves with no verified major coin returning.`);
      if (relevantIns.length > 0) {
        lines.push(`Warning: returns unverified/non-major token (${relevantIns[0]!.symbol}) — possible bait-token drainer.`);
      }
      if (netGasSui > 0.15) lines.push(`Unusually high gas cost: ${netGasSui.toFixed(4)} SUI.`);
      lines.push('Verify every recipient address before clicking Approve in your wallet.');
      const severe = suiOut >= 10 || relevantOuts.length >= 2 || relevantIns.length > 0;
      return {
        live: true,
        network,
        simulationSuccess: true,
        verdict: severe ? 'HIGH_RISK' : 'CAUTION',
        headline: relevantIns.length > 0 ? 'Possible bait-token drain detected' : 'One-way outflow — review carefully',
        plainEnglish: lines,
        netGasSui,
        balanceDeltas: deltas,
        partialInspection,
        ...(cmdRisk.bcsIssues.length > 0 ? { bcsIssues: cmdRisk.bcsIssues } : {}),
        latencyMs: sim.latencyMs,
      };
    }

    // Decimal-normalized USD-proportional anti-bait validation when both outflows and verified-major inflows exist.
    if (relevantOuts.length > 0 && verifiedMajorIns.length > 0) {
      const outSummary = relevantOuts.slice(0, 2).map((d) => `${Math.abs(d.amountApprox).toFixed(4)} ${d.symbol}`).join(', ');
      const inSummary = verifiedMajorIns.slice(0, 2).map((d) => `${d.amountApprox.toFixed(4)} ${d.symbol}`).join(', ');
      const allOutsPriced = relevantOuts.every((d) => d.usdValueApprox !== undefined);
      const allInsPriced = verifiedMajorIns.every((d) => d.usdValueApprox !== undefined);

      if (!allOutsPriced || !allInsPriced || invalidDecimalDelta) {
        lines.push(`Simulated exchange: sends ${outSummary} and receives ${inSummary}.`);
        lines.push('USD price or decimal metadata missing/stale for one or more swap legs — refusing to mark SAFE (fail-closed).');
        return {
          live: true,
          network,
          simulationSuccess: true,
          verdict: 'CAUTION',
          headline: 'Value ratio unknown (missing/stale USD price)',
          plainEnglish: lines,
          netGasSui,
          balanceDeltas: deltas,
          partialInspection,
          ...(cmdRisk.bcsIssues.length > 0 ? { bcsIssues: cmdRisk.bcsIssues } : {}),
          latencyMs: sim.latencyMs,
        };
      }

      const totalOutUsd = relevantOuts.reduce((acc, d) => acc + (d.usdValueApprox ?? 0), 0);
      const totalInUsd = verifiedMajorIns.reduce((acc, d) => acc + (d.usdValueApprox ?? 0), 0);
      lines.push(
        `Simulated exchange: sends ${outSummary} (~$${totalOutUsd.toFixed(2)}) and receives ${inSummary} (~$${totalInUsd.toFixed(2)}).`,
      );
      if (totalOutUsd > 0 && totalInUsd < totalOutUsd * MIN_FAIR_IN_TO_OUT_RATIO) {
        const pct = ((totalInUsd / totalOutUsd) * 100).toFixed(2);
        lines.push(`SEVERE VALUE LOSS / BAIT RETURN: incoming value is only ${pct}% of outgoing value.`);
        return {
          live: true,
          network,
          simulationSuccess: true,
          verdict: 'HIGH_RISK',
          headline: `Unbalanced / bait-return drain (${pct}% value returned)`,
          plainEnglish: lines,
          netGasSui,
          balanceDeltas: deltas,
          partialInspection,
          ...(cmdRisk.bcsIssues.length > 0 ? { bcsIssues: cmdRisk.bcsIssues } : {}),
          latencyMs: sim.latencyMs,
        };
      }
      if (cmdRisk.taintedObjectTransfers > 0 || cmdRisk.externalTransfers > 0) {
        lines.push(
          `Bundled object transfer detected: ${cmdRisk.taintedObjectTransfers} raw-input object transfer(s) and ${cmdRisk.externalTransfers} external TransferObjects command(s) — verify every object ID in your wallet popup.`,
        );
      }
    } else if (cmdRisk.transferCount > 0) {
      lines.push(`Transfers ${cmdRisk.transferCount} non-coin object(s)/NFT(s) out — verify the exact object IDs inside your wallet popup.`);
    } else if (netGasSui < 0) {
      lines.push(`Net storage refund! This transaction returns +${Math.abs(netGasSui).toFixed(5)} SUI back to the wallet.`);
    } else {
      lines.push(`Simulation succeeded with zero unexpected coin drains (${deltas.length} balance delta(s)).`);
    }
    lines.push(`Estimated net gas: ${netGasSui.toFixed(5)} SUI · verified directly on Sui ${network}.`);

    const bundledRiskyTransfer =
      cmdRisk.taintedObjectTransfers > 0 ||
      cmdRisk.externalTransfers > 0 ||
      (cmdRisk.transferCount > 0 && deltas.length === 0);
    const hasBcsWarnings = cmdRisk.bcsIssues.length > 0;
    const caution = partialInspection || invalidDecimalDelta || netGasSui > 0.25 || bundledRiskyTransfer || hasBcsWarnings;
    return {
      live: true,
      network,
      simulationSuccess: true,
      verdict: caution ? 'CAUTION' : 'SAFE',
      headline: partialInspection
        ? `Partial metadata inspection (${MAX_COIN_METADATA_TYPES}/${uniqueTypes.length} coins)`
        : bundledRiskyTransfer
          ? 'Bundled object transfer — inspect wallet popup'
          : hasBcsWarnings
            ? 'BCS warnings detected — review before signing'
            : netGasSui > 0.25
              ? 'High gas fee — review before signing'
              : 'Dry-run passed on Sui validators',
      plainEnglish: lines,
      netGasSui,
      balanceDeltas: deltas,
      partialInspection,
      ...(cmdRisk.bcsIssues.length > 0 ? { bcsIssues: cmdRisk.bcsIssues } : {}),
      latencyMs: sim.latencyMs,
    };
  } catch (err) {
    return {
      live: false,
      network,
      simulationSuccess: false,
      verdict: 'FAILED',
      headline: 'Validator dry-run could not decode transaction.',
      plainEnglish: [err instanceof Error ? err.message : 'Ensure bytes are complete Sui unsigned BCS transaction bytes.'],
      netGasSui: 0,
      balanceDeltas: [],
      error: err instanceof Error ? err.message : 'simulate_error',
      latencyMs: 0,
    };
  }
}
