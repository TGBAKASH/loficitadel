/**
 * Keyless On-Chain Sui GraphQL Pool Verification, AMM Swap Parser,
 * Multi-Source OHLCV Backup & DexScreener Screener Failover (`onchainPoolSwaps.ts`).
 *
 * Strictly zero fake data:
 *   - Every address and coinType is verified by canonical 64-hex normalization.
 *   - Unrecognized quote tokens with no verified live USD mark are skipped (never assumed $1.00).
 *   - GraphQL/HTTP failures return `null` / empty so callers degrade honestly instead of inventing zeros.
 */

import {
  detectWashVolumeSuspect,
  evaluatePoolIntegrity,
  formatCleanVenueName,
  selectCanonicalPoolForCoin,
} from '../../../packages/sui-engine/src/live/poolIntegrityGuard.js';

export const SUI_GQL_MAINNET_URL = 'https://graphql.mainnet.sui.io/graphql';
const SUI_ADDR_RE = /^0x[0-9a-fA-F]{1,64}$/;
const COIN_TYPE_RE = /^0x[0-9a-fA-F]{1,64}::[A-Za-z_][A-Za-z0-9_]*::[A-Za-z_][A-Za-z0-9_]*$/;

export interface CanonicalSuiTokenInfo {
  readonly coinType: string;
  readonly symbol: string;
  readonly decimals: number;
  readonly isStable?: boolean;
  /** Verified HTTP 200 Gate.io spot pair (`2026-12-30` live check). Never matched by bare symbol! */
  readonly gatePair?: string;
  /** Verified Kraken USD ticker pair (for server-side independent spot check). */
  readonly krakenPair?: string;
  /** Verified Coinbase USD spot pair. */
  readonly coinbasePair?: string;
}

export function normalizeHex64CoinType(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '';
  let clean = raw.trim();
  if (!clean) return '';
  if (!clean.startsWith('0x') && !clean.startsWith('0X')) {
    if (/^[0-9a-fA-F]{64}::/.test(clean)) clean = `0x${clean}`;
    else return '';
  }
  const parts = clean.split('::');
  if (parts.length !== 3) return '';
  const pkgMatch = /^0[xX]([0-9a-fA-F]{1,64})$/.exec(parts[0]!);
  const mod = parts[1]!;
  const st = parts[2]!;
  if (!pkgMatch || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(mod) || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(st)) {
    return '';
  }
  return `0x${pkgMatch[1]!.toLowerCase().padStart(64, '0')}::${mod.toLowerCase()}::${st.toLowerCase()}`;
}

export function normalizeAddr64(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '';
  const m = /^0[xX]([0-9a-fA-F]{1,64})$/.exec(raw.trim());
  if (!m) return '';
  return `0x${m[1]!.toLowerCase().padStart(64, '0')}`;
}

/**
 * Bracket-depth generic argument extractor (`Pool<A, B>` -> `[normA, normB]`).
 */
export function extractGenericTypeArgs(typeRepr: string | null | undefined): string[] {
  if (!typeRepr || typeof typeRepr !== 'string') return [];
  const start = typeRepr.indexOf('<');
  const end = typeRepr.lastIndexOf('>');
  if (start < 0 || end <= start) return [];
  const inner = typeRepr.slice(start + 1, end);
  const args: string[] = [];
  let depth = 0;
  let buf = '';
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i]!;
    if (ch === '<') depth += 1;
    else if (ch === '>') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      const part = buf.trim();
      if (part) args.push(part);
      buf = '';
    } else {
      buf += ch;
    }
  }
  const tail = buf.trim();
  if (tail) args.push(tail);
  return args;
}

/**
 * Strictly repo-verified Mainnet Sui coin types (zero invented hex IDs).
 * Gate.io pairs verified HTTP 200 on `2026-12-30` (`SCA_USDT`, `SEND_USDT`, `HASUI_USDT` excluded — returned 400).
 */
export const VERIFIED_SUI_TOKENS: readonly CanonicalSuiTokenInfo[] = [
  {
    coinType: '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI',
    symbol: 'SUI',
    decimals: 9,
    gatePair: 'SUI_USDT',
    krakenPair: 'SUIUSD',
    coinbasePair: 'SUI-USD',
  },
  {
    coinType: '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC',
    symbol: 'USDC',
    decimals: 6,
    isStable: true,
    krakenPair: 'USDCUSD',
    coinbasePair: 'USDC-USD',
  },
  {
    coinType: '0x5d4b302506645c37ff133b98c4b50a5ae14841659738d6d733d59d0d217a93bf::coin::COIN',
    symbol: 'WUSDC',
    decimals: 6,
    isStable: true,
  },
  {
    coinType: '0x375f70cf2ae4c00bf37117d0c85a2c71545e6ee05c4a5c7d282cd66a4504b068::usdt::USDT',
    symbol: 'USDT',
    decimals: 6,
    isStable: true,
    krakenPair: 'USDTZUSD',
    coinbasePair: 'USDT-USD',
  },
  {
    coinType: '0xc060006111016b8a020ad5b33834984a437aaa7d3c74c18e09a95d48aceab08c::coin::COIN',
    symbol: 'WUSDT',
    decimals: 6,
    isStable: true,
  },
  {
    coinType: '0x44f838219cf67b058f3b37907b655f226153c18e33dfcd0da559a844fea9b1c1::usdsui::USDSUI',
    symbol: 'USDSUI',
    decimals: 6,
    isStable: true,
  },
  {
    coinType: '0x2053d08c1e2bd02791056171aab0fd12bd7cd7efad2ab8f6b9c8902f14df2ff2::ausd::AUSD',
    symbol: 'AUSD',
    decimals: 6,
    isStable: true,
  },
  {
    coinType: '0x41d587e5336f1c86cad50d38a7136db99333bb9bda91cea4ba69115defeb1402::sui_usde::SUI_USDE',
    symbol: 'SUIUSDE',
    decimals: 6,
    isStable: true,
  },
  {
    coinType: '0xce7ff77a83ea0cb6fd39bd8748e2ec89a3f41e8efdc3f4eb123e0ca37b184db2::buck::BUCK',
    symbol: 'BUCK',
    decimals: 9,
    isStable: true,
  },
  {
    coinType: '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI',
    symbol: 'LOFI',
    decimals: 9,
    gatePair: 'LOFI_USDT',
  },
  {
    coinType: '0x06864a6f921804860930db6ddbe2e16acdf8504495ea7481637a1c8b9a8fe54b::cetus::CETUS',
    symbol: 'CETUS',
    decimals: 9,
    gatePair: 'CETUS_USDT',
  },
  {
    coinType: '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::DEEP',
    symbol: 'DEEP',
    decimals: 6,
    gatePair: 'DEEP_USDT',
  },
  {
    coinType: '0x356a26eb9e012a68958082340d4c4116e7f55615cf27affcff209cf0ae544f59::wal::WAL',
    symbol: 'WAL',
    decimals: 9,
    gatePair: 'WAL_USDT',
  },
  {
    coinType: '0xe1b45a0e641b9955a20aa0ad1c1f4ad86aad8afb07296d4085e349a50e90bdca::blue::BLUE',
    symbol: 'BLUE',
    decimals: 9,
    gatePair: 'BLUE_USDT',
  },
  {
    coinType: '0x5145494a5f5100e645e4b0aa950fa6b68f614e8c59e17bc5ded3495123a79178::ns::NS',
    symbol: 'NS',
    decimals: 6,
    gatePair: 'NS_USDT',
  },
  {
    coinType: '0x7016aae72cfc67f2fadf55769c0a7dd54291a583b63051a5ed71081cce836ac6::sca::SCA',
    symbol: 'SCA',
    decimals: 9,
  },
  {
    coinType: '0xb45fcfcc2cc07ce0702cc2d229621e046c906ef14d9b25e8e4d25f6e8763fef7::send::SEND',
    symbol: 'SEND',
    decimals: 6,
  },
  {
    coinType: '0xbde4ba4c2e274a60ce15c1cfff9e5c42e41654ac8b6d906a57efa4bd3c29f47d::hasui::HASUI',
    symbol: 'HASUI',
    decimals: 9,
  },
  {
    coinType: '0x7262fb2f7a3a14c888c438a3cd9b912469a58cf60f367352c46584262e8299aa::ika::IKA',
    symbol: 'IKA',
    decimals: 9,
  },
];

export const VERIFIED_SUI_TOKEN_BY_NORM: ReadonlyMap<string, CanonicalSuiTokenInfo> = new Map(
  VERIFIED_SUI_TOKENS.map((t) => [normalizeHex64CoinType(t.coinType), t]),
);

export const VERIFIED_SUI_TOKEN_BY_SYMBOL: ReadonlyMap<string, CanonicalSuiTokenInfo> = new Map(
  VERIFIED_SUI_TOKENS.map((t) => [t.symbol.toUpperCase(), t]),
);

export interface OnChainPoolVerification {
  readonly poolAddress: string;
  readonly exists: boolean;
  readonly typeRepr: string | null;
  readonly genericCoinTypesNorm: string[];
  readonly rawCoinTypes: string[];
}

/**
 * Single batched Sui Mainnet GraphQL query verifying pool object existence and generic type arguments.
 * Returns `null` if GraphQL itself fails (never falsely marks real pools as non-existent!).
 */
export async function batchVerifyPoolsOnChain(
  poolAddresses: readonly string[],
  fetchFn: (url: string, init: RequestInit) => Promise<Response> = fetch,
  timeoutMs = 7_000,
): Promise<Map<string, OnChainPoolVerification> | null> {
  const unique = Array.from(
    new Set(poolAddresses.map((p) => p.trim().toLowerCase()).filter((p) => SUI_ADDR_RE.test(p))),
  ).slice(0, 24);
  if (unique.length === 0) return new Map();

  const query = `{ ${unique.map((addr, i) => `p${i}: object(address: "${addr}") { asMoveObject { contents { type { repr } } } }`).join(' ')} }`;
  try {
    const res = await fetchFn(SUI_GQL_MAINNET_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query }),
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'manual',
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      data?: Record<string, { asMoveObject?: { contents?: { type?: { repr?: string } } } | null } | null>;
    };
    if (!json.data || typeof json.data !== 'object') return null;
    const out = new Map<string, OnChainPoolVerification>();
    unique.forEach((addr, i) => {
      const node = json.data?.[`p${i}`];
      const typeRepr = node?.asMoveObject?.contents?.type?.repr ?? null;
      const rawArgs = extractGenericTypeArgs(typeRepr);
      const rawCoinTypes = rawArgs.filter((a) => COIN_TYPE_RE.test(a));
      out.set(addr, {
        poolAddress: addr,
        exists: node !== null && node !== undefined,
        typeRepr,
        genericCoinTypesNorm: rawCoinTypes.map((a) => normalizeHex64CoinType(a)).filter(Boolean),
        rawCoinTypes,
      });
    });
    return out;
  } catch {
    return null;
  }
}

export interface DecodedOnChainSwap {
  readonly txDigest: string;
  readonly side: 'buy' | 'sell';
  readonly volumeUsd: number;
  readonly priceUsd: number;
  readonly timestampIso: string;
  readonly venueHint: string;
  readonly txFromAddress?: string;
}

export interface OnChainPoolSwapsResult {
  readonly poolAddress: string;
  readonly poolTypeRepr: string | null;
  readonly swaps: DecodedOnChainSwap[];
  readonly buyVolumeUsd: number;
  readonly sellVolumeUsd: number;
  readonly netInflowUsd: number;
  readonly totalTradesSampled: number;
  /** True only when the DEX pool event schema is supported by this parser (Cetus/Bluefin/Turbos/Momentum/FlowX v2/DeepBook). */
  readonly parserSupported: boolean;
  /** True when both coinA/coinB decimals resolved from verified registry or on-chain CoinMetadata. */
  readonly metadataResolved: boolean;
  readonly washSuspect?: boolean;
  readonly washReason?: string;
  readonly asOfIso: string;
}

const SUPPORTED_SWAP_PKG_RE = /(0x1eabed72c53feb3805120a081dc15963c204dc8d091542592abaf7a35689b2fb|0x3492c874c1e3b3e2984e8c41b589e642d4d0a5d6459e5a9cfc2d52fd7c89c267|0x91bfbc386a41afcfd9b2533058d7e915a1d3829089cc268ff4333d54d6339ca1|0x0c6b6b0ec858d76381f7f5f787eb8cd6479d65df24ca6f726e9ae246d4ace339|0x70285592c97965e811e0c6f98dccc3a9c2b4ad854b3594faab9597ada267b860|0xba153169476e8c3114962261d1edc70de5ad9781b83cc617ecc8c192a191c00a|0x2c8d603bc51326b8c13cef9dd07031a408a48dddb541963357661df5d3204809)/i;

/** Isolate-scoped cache for resolved on-chain `CoinMetadata.decimals` (up to 500 coins). */
const isolateDecimalsCache = new Map<string, number>();

function rememberDecimals(ctNorm: string, dec: number): void {
  if (!ctNorm || !Number.isInteger(dec) || dec < 0 || dec > 18) return;
  isolateDecimalsCache.set(ctNorm, dec);
  if (isolateDecimalsCache.size > 500) {
    const oldest = isolateDecimalsCache.keys().next().value;
    if (oldest) isolateDecimalsCache.delete(oldest);
  }
}

export function isSupportedSwapPoolType(poolTypeRepr: string | null | undefined): boolean {
  if (!poolTypeRepr || typeof poolTypeRepr !== 'string') return false;
  return SUPPORTED_SWAP_PKG_RE.test(poolTypeRepr);
}

const KNOWN_QUOTE_PRIORITY = [
  '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::usdc',
  '0x5d4b302506645c37ff133b98c4b50a5ae14841659738d6d733d59d0d217a93bf::coin::coin',
  '0x375f70cf2ae4c00bf37117d0c85a2c71545e6ee05c4a5c7d282cd66a4504b068::usdt::usdt',
  '0xc060006111016b8a020ad5b33834984a437aaa7d3c74c18e09a95d48aceab08c::coin::coin',
  '0x44f838219cf67b058f3b37907b655f226153c18e33dfcd0da559a844fea9b1c1::usdsui::usdsui',
  '0x2053d08c1e2bd02791056171aab0fd12bd7cd7efad2ab8f6b9c8902f14df2ff2::ausd::ausd',
  '0xce7ff77a83ea0cb6fd39bd8748e2ec89a3f41e8efdc3f4eb123e0ca37b184db2::buck::buck',
  '0x41d587e5336f1c86cad50d38a7136db99333bb9bda91cea4ba69115defeb1402::sui_usde::sui_usde',
  '0x0000000000000000000000000000000000000000000000000000000000000002::sui::sui',
];

function chooseBaseQuoteIndices(coinTypesNorm: string[]): { baseIdx: number; quoteIdx: number } {
  if (coinTypesNorm.length < 2) return { baseIdx: 0, quoteIdx: 1 };
  const p0 = KNOWN_QUOTE_PRIORITY.indexOf(coinTypesNorm[0]!);
  const p1 = KNOWN_QUOTE_PRIORITY.indexOf(coinTypesNorm[1]!);
  if (p0 >= 0 && p1 >= 0) {
    // Lower index = stronger quote anchor (USDC beats SUI)
    return p0 < p1 ? { baseIdx: 1, quoteIdx: 0 } : { baseIdx: 0, quoteIdx: 1 };
  }
  if (p0 >= 0) return { baseIdx: 1, quoteIdx: 0 };
  return { baseIdx: 0, quoteIdx: 1 };
}

function parsePositiveBigIntAsHuman(raw: unknown, decimals: number): number {
  const s = String(raw ?? '').trim();
  if (!/^\d+$/.test(s)) return 0;
  try {
    const n = Number(s) / 10 ** decimals;
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function venueHintFromEventType(eventType: string): string {
  const lower = eventType.toLowerCase();
  if (lower.includes('0x1eabed72c53feb3805120a081dc15963c204dc8d091542592abaf7a35689b2fb')) return 'cetus';
  if (lower.includes('0x3492c874c1e3b3e2984e8c41b589e642d4d0a5d6459e5a9cfc2d52fd7c89c267')) return 'bluefin';
  if (lower.includes('0x91bfbc386a41afcfd9b2533058d7e915a1d3829089cc268ff4333d54d6339ca1')) return 'turbos';
  if (lower.includes('0x0c6b6b0ec858d76381f7f5f787eb8cd6479d65df24ca6f726e9ae246d4ace339')) return 'momentum';
  if (lower.includes('0x70285592c97965e811e0c6f98dccc3a9c2b4ad854b3594faab9597ada267b860')) return 'momentum';
  return 'sui_amm';
}

interface GqlPoolTxNode {
  digest?: string;
  sender?: { address?: string };
  effects?: {
    status?: string;
    timestamp?: string;
    events?: {
      nodes?: Array<{
        contents?: {
          type?: { repr?: string };
          json?: Record<string, unknown>;
        };
      }>;
    };
  };
}

/**
 * Pure parser for Sui GraphQL `transactions(filter: { affectedObject: $pool })` swaps.
 * Exported directly for deterministic Vitest unit testing.
 */
export function parseOnChainPoolSwapTransactions(
  poolAddress: string,
  poolTypeRepr: string | null,
  txNodes: readonly GqlPoolTxNode[],
  quoteUsdByNorm: ReadonlyMap<string, number>,
  decimalsByNorm?: ReadonlyMap<string, number>,
): OnChainPoolSwapsResult {
  const poolNorm = normalizeAddr64(poolAddress);
  const rawArgs = extractGenericTypeArgs(poolTypeRepr).filter((a) => COIN_TYPE_RE.test(a));
  const normArgs = rawArgs.map((a) => normalizeHex64CoinType(a)).filter(Boolean);
  const asOfIso = new Date().toISOString();
  const parserSupported = isSupportedSwapPoolType(poolTypeRepr);

  if (normArgs.length < 2) {
    return {
      poolAddress: poolAddress.toLowerCase(),
      poolTypeRepr,
      swaps: [],
      buyVolumeUsd: 0,
      sellVolumeUsd: 0,
      netInflowUsd: 0,
      totalTradesSampled: 0,
      parserSupported: false,
      metadataResolved: false,
      asOfIso,
    };
  }

  const coinANorm = normArgs[0]!;
  const coinBNorm = normArgs[1]!;
  const { baseIdx, quoteIdx } = chooseBaseQuoteIndices([coinANorm, coinBNorm]);
  const quoteNorm = normArgs[quoteIdx]!;
  const quoteUsd = quoteUsdByNorm.get(quoteNorm) ?? 0;

  const getDecimals = (ctNorm: string): number | null => {
    const ext = decimalsByNorm?.get(ctNorm);
    if (typeof ext === 'number' && Number.isInteger(ext) && ext >= 0 && ext <= 18) return ext;
    const cached = isolateDecimalsCache.get(ctNorm);
    if (typeof cached === 'number') return cached;
    const known = VERIFIED_SUI_TOKEN_BY_NORM.get(ctNorm);
    if (known) return known.decimals;
    return null;
  };
  const decA = getDecimals(coinANorm);
  const decB = getDecimals(coinBNorm);
  const metadataResolved = decA !== null && decB !== null;
  const swaps: DecodedOnChainSwap[] = [];
  let buyUsd = 0;
  let sellUsd = 0;

  if (quoteUsd > 0 && decA !== null && decB !== null) {
    const baseIsA = baseIdx === 0;
    const decBase = baseIsA ? decA : decB;
    const decQuote = baseIsA ? decB : decA;

    for (const node of txNodes) {
      if (!node?.digest || node.effects?.status?.toUpperCase() !== 'SUCCESS') continue;
      const tsIso = String(node.effects?.timestamp ?? asOfIso);
      const txFromAddress =
        typeof node.sender?.address === 'string' && SUI_ADDR_RE.test(node.sender.address)
          ? node.sender.address.toLowerCase()
          : undefined;
      const events = node.effects?.events?.nodes ?? [];
      // Dedup Cetus `router::SwapEvent` when the same tx already emitted a native pool swap event for this pool.
      const hasNativePoolSwapEvent = events.some((ev) => {
        const t = String(ev.contents?.type?.repr ?? '');
        const j = ev.contents?.json ?? {};
        const p = typeof j.pool === 'string' ? j.pool : typeof j.pool_id === 'string' ? j.pool_id : '';
        return Boolean(p && normalizeAddr64(p) === poolNorm && !/::router::SwapEvent/i.test(t));
      });

      for (const ev of events) {
        const evType = String(ev.contents?.type?.repr ?? '');
        if (hasNativePoolSwapEvent && /::router::SwapEvent/i.test(evType)) continue;
        const json = ev.contents?.json ?? {};
        const evPoolRaw = typeof json.pool === 'string' ? json.pool : typeof json.pool_id === 'string' ? json.pool_id : '';
        if (!evPoolRaw || normalizeAddr64(evPoolRaw) !== poolNorm) continue;

        let baseHuman = 0;
        let quoteHuman = 0;
        let side: 'buy' | 'sell' | null = null;

        // Bluefin CLMM (`events::AssetSwap` / `events::FlashSwap` with `a2b` field)
        // AND Cetus CLMM / generic (`atob` field)
        const dirAtoB =
          typeof json.atob === 'boolean'
            ? json.atob
            : typeof json.a2b === 'boolean'
              ? json.a2b
              : null;
        if (dirAtoB !== null && (json.amount_in !== undefined || json.amount_out !== undefined)) {
          const inAmt = json.amount_in;
          const outAmt = json.amount_out;
          if (dirAtoB) {
            // Trader sends coinA -> receives coinB
            const aHuman = parsePositiveBigIntAsHuman(inAmt, decA);
            const bHuman = parsePositiveBigIntAsHuman(outAmt, decB);
            baseHuman = baseIsA ? aHuman : bHuman;
            quoteHuman = baseIsA ? bHuman : aHuman;
            side = baseIsA ? 'sell' : 'buy';
          } else {
            // Trader sends coinB -> receives coinA
            const bHuman = parsePositiveBigIntAsHuman(inAmt, decB);
            const aHuman = parsePositiveBigIntAsHuman(outAmt, decA);
            baseHuman = baseIsA ? aHuman : bHuman;
            quoteHuman = baseIsA ? bHuman : aHuman;
            side = baseIsA ? 'buy' : 'sell';
          }
        } else if (typeof json.is_buy === 'boolean' && json.amount_in !== undefined && json.amount_out !== undefined) {
          // Momentum / DeepBook-style SwapExecutedV2 (`is_buy` means buying base with quote).
          // When `is_buy` is true, `amount_in` is ALWAYS quote (`decQuote`) and `amount_out` is base (`decBase`).
          const inH = parsePositiveBigIntAsHuman(json.amount_in, json.is_buy ? decQuote : decBase);
          const outH = parsePositiveBigIntAsHuman(json.amount_out, json.is_buy ? decBase : decQuote);
          if (json.is_buy) {
            quoteHuman = inH;
            baseHuman = outH;
            side = 'buy';
          } else {
            baseHuman = inH;
            quoteHuman = outH;
            side = 'sell';
          }
        } else if (
          json.value_x_in !== undefined ||
          json.value_y_in !== undefined ||
          json.value_x_out !== undefined ||
          json.value_y_out !== undefined
        ) {
          // FlowX / V2-style SwapEvent
          const xIn = parsePositiveBigIntAsHuman(json.value_x_in, decA);
          const xOut = parsePositiveBigIntAsHuman(json.value_x_out, decA);
          const yIn = parsePositiveBigIntAsHuman(json.value_y_in, decB);
          const yOut = parsePositiveBigIntAsHuman(json.value_y_out, decB);
          const aSent = xIn > 0;
          const aAmt = aSent ? xIn : xOut;
          const bAmt = aSent ? yOut : yIn;
          baseHuman = baseIsA ? aAmt : bAmt;
          quoteHuman = baseIsA ? bAmt : aAmt;
          side = aSent ? (baseIsA ? 'sell' : 'buy') : (baseIsA ? 'buy' : 'sell');
        } else if (typeof json.a_to_b === 'boolean' && json.amount_a !== undefined && json.amount_b !== undefined) {
          // Turbos CLMM SwapEvent (`a_to_b`, `amount_a`, `amount_b`)
          const aAmt = parsePositiveBigIntAsHuman(json.amount_a, decA);
          const bAmt = parsePositiveBigIntAsHuman(json.amount_b, decB);
          baseHuman = baseIsA ? aAmt : bAmt;
          quoteHuman = baseIsA ? bAmt : aAmt;
          side = json.a_to_b ? (baseIsA ? 'sell' : 'buy') : (baseIsA ? 'buy' : 'sell');
        } else if (typeof json.x_for_y === 'boolean' && json.amount_x !== undefined && json.amount_y !== undefined) {
          // Momentum CLMM (`mmt_v3` `0x702855...::trade::SwapEvent`): verified live on Sui Mainnet GraphQL
          // (`x_for_y=false` decrements `reserve_x` by `amount_x` and increments `reserve_y` by `amount_y`).
          const aAmt = parsePositiveBigIntAsHuman(json.amount_x, decA);
          const bAmt = parsePositiveBigIntAsHuman(json.amount_y, decB);
          baseHuman = baseIsA ? aAmt : bAmt;
          quoteHuman = baseIsA ? bAmt : aAmt;
          side = json.x_for_y ? (baseIsA ? 'sell' : 'buy') : (baseIsA ? 'buy' : 'sell');
        }

        if (!side || !(quoteHuman > 0)) continue;
        const volUsd = quoteHuman * quoteUsd;
        if (!Number.isFinite(volUsd) || volUsd <= 0) continue;
        const priceUsd = baseHuman > 0 ? volUsd / baseHuman : 0;
        if (side === 'buy') buyUsd += volUsd;
        else sellUsd += volUsd;
        swaps.push({
          txDigest: node.digest,
          side,
          volumeUsd: Number(volUsd.toFixed(4)),
          priceUsd: Number.isFinite(priceUsd) && priceUsd > 0 ? priceUsd : 0,
          timestampIso: tsIso,
          venueHint: venueHintFromEventType(evType),
          ...(txFromAddress ? { txFromAddress } : {}),
        });
      }
    }
  }

  const washCheck = detectWashVolumeSuspect(
    swaps.map((s) => ({ sender: s.txFromAddress, volumeUsd: s.volumeUsd })),
  );

  return {
    poolAddress: poolAddress.toLowerCase(),
    poolTypeRepr,
    swaps: swaps.sort((a, b) => Date.parse(b.timestampIso) - Date.parse(a.timestampIso)),
    buyVolumeUsd: Number(buyUsd.toFixed(2)),
    sellVolumeUsd: Number(sellUsd.toFixed(2)),
    netInflowUsd: Number((buyUsd - sellUsd).toFixed(2)),
    totalTradesSampled: swaps.length,
    parserSupported: parserSupported && metadataResolved && quoteUsd > 0,
    metadataResolved,
    ...(washCheck.suspect ? { washSuspect: true, washReason: washCheck.reason } : {}),
    asOfIso,
  };
}

export interface BatchPoolSwapInput {
  readonly poolAddress: string;
  readonly poolTypeHint?: string | null;
  readonly rawCoinTypesHint?: readonly string[];
}

/**
 * Aliased Sui Mainnet GraphQL batch swap reader.
 * Verified live against Sui Mainnet's 300-node AST cap: chunks cleanly at `<= 10` pools + `<= 8`
 * `coinMetadata` aliases per POST (`<= 3` subrequests for 25 pools!).
 */
export async function batchFetchOnChainPoolSwaps(
  pools: readonly BatchPoolSwapInput[],
  options: {
    quoteUsdByNorm: ReadonlyMap<string, number>;
    fetchFn?: (url: string, init: RequestInit) => Promise<Response>;
    limitPerPool?: number;
    timeoutMs?: number;
  },
): Promise<{
  swapsByPool: Map<string, OnChainPoolSwapsResult>;
  verifyByPool: Map<string, OnChainPoolVerification>;
}> {
  const swapsByPool = new Map<string, OnChainPoolSwapsResult>();
  const verifyByPool = new Map<string, OnChainPoolVerification>();
  const dedup = new Map<string, BatchPoolSwapInput>();
  for (const p of pools) {
    const addr = p.poolAddress.trim().toLowerCase();
    if (SUI_ADDR_RE.test(addr) && !dedup.has(addr)) dedup.set(addr, { ...p, poolAddress: addr });
  }
  const items = Array.from(dedup.values()).slice(0, 25);
  if (items.length === 0) return { swapsByPool, verifyByPool };
  const fetchFn = options.fetchFn ?? fetch;
  const last = Math.max(5, Math.min(20, options.limitPerPool ?? 15));

  for (let offset = 0; offset < items.length; offset += 10) {
    const chunk = items.slice(offset, offset + 10);
    const metaCoinsSet = new Set<string>();
    for (const c of chunk) {
      for (const ct of c.rawCoinTypesHint ?? []) {
        if (COIN_TYPE_RE.test(ct) && !VERIFIED_SUI_TOKEN_BY_NORM.has(normalizeHex64CoinType(ct))) {
          metaCoinsSet.add(ct);
        }
      }
    }
    const metaCoins = Array.from(metaCoinsSet).slice(0, 8);
    const parts: string[] = [];
    chunk.forEach((c, i) => {
      parts.push(`o${i}: object(address: "${c.poolAddress}") { asMoveObject { contents { type { repr } } } }`);
      parts.push(
        `p${i}: transactions(last: ${last}, filter: { affectedObject: "${c.poolAddress}" }) { nodes { digest sender { address } effects { status timestamp events { nodes { contents { type { repr } json } } } } } }`,
      );
    });
    metaCoins.forEach((ct, i) => {
      parts.push(`c${i}: coinMetadata(coinType: "${ct}") { decimals }`);
    });
    try {
      const res = await fetchFn(SUI_GQL_MAINNET_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ query: `{ ${parts.join(' ')} }` }),
        signal: AbortSignal.timeout(options.timeoutMs ?? 8_500),
        redirect: 'manual',
      });
      if (!res.ok) continue;
      const json = (await res.json()) as { data?: Record<string, unknown> };
      if (!json.data || typeof json.data !== 'object') continue;
      const decimalsByNorm = new Map<string, number>();
      metaCoins.forEach((ct, i) => {
        const meta = json.data?.[`c${i}`] as { decimals?: number } | null | undefined;
        if (meta && typeof meta.decimals === 'number' && Number.isInteger(meta.decimals)) {
          const n = normalizeHex64CoinType(ct);
          decimalsByNorm.set(n, meta.decimals);
          rememberDecimals(n, meta.decimals);
        }
      });

      // Dynamically fetch missing CoinMetadata for ANY unseeded pool coins discovered in `o{i}`!
      const missingCoinTypes: string[] = [];
      const seenMissing = new Set<string>();
      chunk.forEach((c, i) => {
        const obj = json.data?.[`o${i}`] as { asMoveObject?: { contents?: { type?: { repr?: string } } } | null } | null | undefined;
        const typeRepr = obj?.asMoveObject?.contents?.type?.repr ?? c.poolTypeHint ?? null;
        const rawArgs = extractGenericTypeArgs(typeRepr).filter((a) => COIN_TYPE_RE.test(a));
        for (const ct of rawArgs.slice(0, 2)) {
          const n = normalizeHex64CoinType(ct);
          if (!n || decimalsByNorm.has(n) || isolateDecimalsCache.has(n) || VERIFIED_SUI_TOKEN_BY_NORM.has(n) || seenMissing.has(n)) continue;
          seenMissing.add(n);
          missingCoinTypes.push(ct);
        }
      });
      if (missingCoinTypes.length > 0) {
        const extra = missingCoinTypes.slice(0, 12);
        const extraQuery = `{ ${extra.map((ct, i) => `m${i}: coinMetadata(coinType: "${ct}") { decimals }`).join(' ')} }`;
        try {
          const mRes = await fetchFn(SUI_GQL_MAINNET_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ query: extraQuery }),
            signal: AbortSignal.timeout(4_500),
            redirect: 'manual',
          });
          if (mRes.ok) {
            const mJson = (await mRes.json()) as { data?: Record<string, { decimals?: number } | null> };
            extra.forEach((ct, i) => {
              const dec = mJson.data?.[`m${i}`]?.decimals;
              if (typeof dec === 'number' && Number.isInteger(dec) && dec >= 0 && dec <= 18) {
                const n = normalizeHex64CoinType(ct);
                decimalsByNorm.set(n, dec);
                rememberDecimals(n, dec);
              }
            });
          }
        } catch {
          // Leave unresolved honestly so parserSupported stays false rather than guessing 9 decimals!
        }
      }
      chunk.forEach((c, i) => {
        const obj = json.data?.[`o${i}`] as { asMoveObject?: { contents?: { type?: { repr?: string } } } | null } | null | undefined;
        const typeRepr = obj?.asMoveObject?.contents?.type?.repr ?? c.poolTypeHint ?? null;
        const rawArgs = extractGenericTypeArgs(typeRepr).filter((a) => COIN_TYPE_RE.test(a));
        verifyByPool.set(c.poolAddress, {
          poolAddress: c.poolAddress,
          exists: obj !== null && obj !== undefined,
          typeRepr,
          genericCoinTypesNorm: rawArgs.map((a) => normalizeHex64CoinType(a)).filter(Boolean),
          rawCoinTypes: rawArgs,
        });
        const txWrap = json.data?.[`p${i}`] as { nodes?: GqlPoolTxNode[] } | null | undefined;
        const txNodes = Array.isArray(txWrap?.nodes) ? txWrap!.nodes! : [];
        if (obj !== null && obj !== undefined && typeRepr) {
          swapsByPool.set(
            c.poolAddress,
            parseOnChainPoolSwapTransactions(c.poolAddress, typeRepr, txNodes, options.quoteUsdByNorm, decimalsByNorm),
          );
        }
      });
    } catch {
      // Keep partial chunk successes; never invent data
    }
  }

  return { swapsByPool, verifyByPool };
}

/**
 * Queries real executed swaps for ANY Sui AMM pool directly from Sui Mainnet GraphQL (`1` subrequest,
 * including `coinMetadata` decimals for pool coins in the same query!).
 */
export async function fetchOnChainPoolSwaps(
  poolAddress: string,
  options: {
    quoteUsdByNorm: ReadonlyMap<string, number>;
    fetchFn?: (url: string, init: RequestInit) => Promise<Response>;
    poolTypeHint?: string | null;
    rawCoinTypesHint?: readonly string[];
    limit?: number;
    timeoutMs?: number;
  },
): Promise<OnChainPoolSwapsResult | null> {
  const cleanPool = poolAddress.trim().toLowerCase();
  if (!SUI_ADDR_RE.test(cleanPool)) return null;
  const fetchFn = options.fetchFn ?? fetch;
  const last = Math.max(5, Math.min(25, options.limit ?? 20));
  const rawCoins = options.rawCoinTypesHint?.filter((c) => COIN_TYPE_RE.test(c)) ?? [];
  const metaFields = rawCoins
    .slice(0, 2)
    .map((ct, i) => `m${i}: coinMetadata(coinType: "${ct}") { decimals }`)
    .join(' ');
  const query = `query PoolSwaps($pool: SuiAddress!) {
    poolObj: object(address: $pool) { asMoveObject { contents { type { repr } } } }
    ${metaFields}
    transactions(last: ${last}, filter: { affectedObject: $pool }) {
      nodes {
        digest
        sender { address }
        effects {
          status
          timestamp
          events { nodes { contents { type { repr } json } } }
        }
      }
    }
  }`;

  try {
    const res = await fetchFn(SUI_GQL_MAINNET_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query, variables: { pool: cleanPool } }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 8_000),
      redirect: 'manual',
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      data?: {
        poolObj?: { asMoveObject?: { contents?: { type?: { repr?: string } } } | null } | null;
        m0?: { decimals?: number } | null;
        m1?: { decimals?: number } | null;
        transactions?: { nodes?: GqlPoolTxNode[] };
      };
    };
    const poolTypeRepr = json.data?.poolObj?.asMoveObject?.contents?.type?.repr ?? options.poolTypeHint ?? null;
    const decimalsByNorm = new Map<string, number>();
    if (rawCoins[0] && typeof json.data?.m0?.decimals === 'number') {
      const n = normalizeHex64CoinType(rawCoins[0]);
      decimalsByNorm.set(n, json.data.m0.decimals);
      rememberDecimals(n, json.data.m0.decimals);
    }
    if (rawCoins[1] && typeof json.data?.m1?.decimals === 'number') {
      const n = normalizeHex64CoinType(rawCoins[1]);
      decimalsByNorm.set(n, json.data.m1.decimals);
      rememberDecimals(n, json.data.m1.decimals);
    }
    // Dynamic CoinMetadata resolution when caller omitted `rawCoinTypesHint` (>19 unseeded tokens!)
    const discoveredArgs = extractGenericTypeArgs(poolTypeRepr).filter((a) => COIN_TYPE_RE.test(a)).slice(0, 2);
    const missingTypes = discoveredArgs.filter((ct) => {
      const n = normalizeHex64CoinType(ct);
      return Boolean(n && !decimalsByNorm.has(n) && !isolateDecimalsCache.has(n) && !VERIFIED_SUI_TOKEN_BY_NORM.has(n));
    });
    if (missingTypes.length > 0) {
      try {
        const mQuery = `{ ${missingTypes.map((ct, i) => `m${i}: coinMetadata(coinType: "${ct}") { decimals }`).join(' ')} }`;
        const mRes = await fetchFn(SUI_GQL_MAINNET_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ query: mQuery }),
          signal: AbortSignal.timeout(4_500),
          redirect: 'manual',
        });
        if (mRes.ok) {
          const mJson = (await mRes.json()) as { data?: Record<string, { decimals?: number } | null> };
          missingTypes.forEach((ct, i) => {
            const dec = mJson.data?.[`m${i}`]?.decimals;
            if (typeof dec === 'number' && Number.isInteger(dec) && dec >= 0 && dec <= 18) {
              const n = normalizeHex64CoinType(ct);
              decimalsByNorm.set(n, dec);
              rememberDecimals(n, dec);
            }
          });
        }
      } catch {
        // Honest degradation: never guess 9 decimals
      }
    }
    const nodes = json.data?.transactions?.nodes ?? [];
    return parseOnChainPoolSwapTransactions(cleanPool, poolTypeRepr, nodes, options.quoteUsdByNorm, decimalsByNorm);
  } catch {
    return null;
  }
}

export function normalizeSwapsToGeckoTrades(result: OnChainPoolSwapsResult) {
  return {
    data: result.swaps.map((s, idx) => ({
      id: `${s.txDigest}_${idx}`,
      type: 'trade',
      attributes: {
        tx_hash: s.txDigest,
        kind: s.side,
        volume_in_usd: s.volumeUsd.toFixed(4),
        price_to_in_usd: s.side === 'buy' ? String(s.priceUsd) : undefined,
        price_from_in_usd: s.side === 'sell' ? String(s.priceUsd) : undefined,
        block_timestamp: s.timestampIso,
        tx_from_address: s.txFromAddress,
      },
    })),
    source: 'sui_graphql_onchain',
    status: result.swaps.length > 0 ? 'OK' : result.parserSupported ? 'QUIET_ZERO_TRADES' : 'UNSUPPORTED_DEX_TAPE',
    asOfIso: result.asOfIso,
    buyVolumeUsd: result.buyVolumeUsd,
    sellVolumeUsd: result.sellVolumeUsd,
    netInflowUsd: result.netInflowUsd,
    totalTradesSampled: result.totalTradesSampled,
    ...(result.washSuspect ? { washSuspect: true, washReason: result.washReason } : {}),
  };
}

export function synthesizeOhlcvFromSwaps(
  swaps: readonly DecodedOnChainSwap[],
  tf: string,
): number[][] {
  const bucketSec =
    tf === '1m' ? 60 : tf === '5m' ? 300 : tf === '15m' ? 900 : tf === '4h' ? 14_400 : tf === '1d' ? 86_400 : 3_600;
  const buckets = new Map<number, { o: number; h: number; l: number; c: number; v: number }>();
  const chrono = [...swaps].filter((s) => s.priceUsd > 0).sort((a, b) => Date.parse(a.timestampIso) - Date.parse(b.timestampIso));
  for (const s of chrono) {
    const ms = Date.parse(s.timestampIso);
    if (!Number.isFinite(ms) || ms <= 0) continue;
    const bSec = Math.floor(ms / 1000 / bucketSec) * bucketSec;
    const prev = buckets.get(bSec);
    if (!prev) {
      buckets.set(bSec, { o: s.priceUsd, h: s.priceUsd, l: s.priceUsd, c: s.priceUsd, v: s.volumeUsd });
    } else {
      prev.h = Math.max(prev.h, s.priceUsd);
      prev.l = Math.min(prev.l, s.priceUsd);
      prev.c = s.priceUsd;
      prev.v += s.volumeUsd;
    }
  }
  return Array.from(buckets.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([tsSec, b]) => [tsSec, b.o, b.h, b.l, b.c, Number(b.v.toFixed(2))]);
}

/**
 * Multi-tier OHLCV candle backup (when GeckoTerminal 429s/404s):
 *   1. DefiLlama `coins.llama.fi/chart/sui:{coinType}` (exact CA match, covers virtually all liquid Sui coins)
 *   2. Gate.io `/api/v4/spot/candlesticks` (exact canonical 64-hex coinType -> verified pair only!)
 */
export async function fetchBackupOhlcv(
  coinType: string,
  tf: string,
  fetchFn: (url: string, init: RequestInit) => Promise<Response> = fetch,
): Promise<{
  ohlcvList: number[][];
  source: 'defillama_chart' | 'gate_spot_backup';
  candleScope: 'TOKEN_REFERENCE_PRICE' | 'CEX_REFERENCE_MARKET';
  volumeAvailable: boolean;
  venueLabel: string;
  asOfIso: string;
} | null> {
  if (!COIN_TYPE_RE.test(coinType)) return null;
  const norm = normalizeHex64CoinType(coinType);
  const asOfIso = new Date().toISOString();

  // Tier 2: DefiLlama chart (exact coinType key, confidence >= 0.85, token-level reference ONLY — no pool volume!)
  try {
    const period = tf === '1d' ? '1d' : tf === '4h' ? '4h' : tf === '15m' ? '15m' : tf === '5m' ? '5m' : '1h';
    const spanSec = period === '1d' ? 72 * 86_400 : period === '4h' ? 72 * 14_400 : period === '15m' ? 72 * 900 : period === '5m' ? 72 * 300 : 72 * 3_600;
    const startSec = Math.floor(Date.now() / 1000) - spanSec;
    const r = await fetchFn(
      `https://coins.llama.fi/chart/sui:${coinType}?start=${startSec}&span=72&period=${period}`,
      { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6_500), redirect: 'manual' },
    );
    if (r.ok) {
      const j = (await r.json()) as {
        coins?: Record<string, { confidence?: number; prices?: Array<{ timestamp?: number; price?: number }> }>;
      };
      const entry = Object.values(j.coins ?? {})[0];
      const conf = typeof entry?.confidence === 'number' ? entry.confidence : 1;
      const prices = entry?.prices ?? [];
      if (conf >= 0.85 && Array.isArray(prices) && prices.length >= 2) {
        const list = prices
          .filter((p) => Number(p.timestamp) > 0 && Number(p.price) > 0)
          .map((p, idx, arr) => {
            const close = Number(p.price);
            const open = idx > 0 ? Number(arr[idx - 1]!.price) : close;
            return [Number(p.timestamp), open, Math.max(open, close), Math.min(open, close), close, 0];
          });
        if (list.length >= 2) {
          return {
            ohlcvList: list,
            source: 'defillama_chart',
            candleScope: 'TOKEN_REFERENCE_PRICE',
            volumeAvailable: false,
            venueLabel: 'DefiLlama Reference Price (Off-Pool)',
            asOfIso,
          };
        }
      }
    }
  } catch {
    // Fall through to Gate.io backup
  }

  // Tier 3: Gate.io exact canonical CA -> verified spot pair (CEX reference market, NOT Sui pool depth!)
  const tok = VERIFIED_SUI_TOKEN_BY_NORM.get(norm);
  if (tok?.gatePair) {
    try {
      const interval = tf === '1m' ? '1m' : tf === '5m' ? '5m' : tf === '15m' ? '15m' : tf === '4h' ? '4h' : tf === '1d' ? '1d' : '1h';
      const r = await fetchFn(
        `https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=${encodeURIComponent(tok.gatePair)}&interval=${interval}&limit=72`,
        { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6_000), redirect: 'manual' },
      );
      if (r.ok) {
        const rows = (await r.json()) as string[][];
        // Gate.io row format: [unixSec, quoteVol, close, high, low, open, baseVol, windowClosed]
        if (Array.isArray(rows) && rows.length >= 2) {
          const list = rows
            .filter((row) => Array.isArray(row) && row.length >= 6)
            .map((row) => [
              Number(row[0]),
              Number(row[5]),
              Number(row[3]),
              Number(row[4]),
              Number(row[2]),
              Number(row[1]) || 0,
            ])
            .filter((rNums) => rNums[0]! > 0 && rNums[4]! > 0);
          if (list.length >= 2) {
            return {
              ohlcvList: list,
              source: 'gate_spot_backup',
              candleScope: 'CEX_REFERENCE_MARKET',
              volumeAvailable: true,
              venueLabel: `Gate.io Spot ${tok.gatePair} (CEX Reference)`,
              asOfIso,
            };
          }
        }
      }
    } catch {
      // return null cleanly
    }
  }

  return null;
}

/**
 * Resolves the highest executable-depth valid Sui pool for a coinType via DexScreener
 * (`300 req/min`, 10x Gecko limit), rejecting wrappers (`steamm`, `btoken`), paused, zombie, and
 * impostor pools via `poolIntegrityGuard`.
 */
export async function resolveTopPoolViaDexScreener(
  coinType: string,
  fetchFn: (url: string, init: RequestInit) => Promise<Response> = fetch,
): Promise<string | null> {
  if (!COIN_TYPE_RE.test(coinType)) return null;
  try {
    const r = await fetchFn(
      `https://api.dexscreener.com/token-pairs/v1/sui/${encodeURIComponent(coinType)}`,
      { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6_000), redirect: 'manual' },
    );
    if (!r.ok) return null;
    const pairs = (await r.json()) as Array<{
      chainId?: string;
      dexId?: string;
      pairAddress?: string;
      baseToken?: { address?: string; symbol?: string };
      quoteToken?: { address?: string; symbol?: string };
      liquidity?: { usd?: number };
      volume?: { h24?: number };
    }>;
    if (!Array.isArray(pairs)) return null;
    const candidates = pairs
      .filter((p) => p.chainId === 'sui' && typeof p.pairAddress === 'string' && SUI_ADDR_RE.test(p.pairAddress))
      .map((p) => ({
        poolAddress: p.pairAddress!.toLowerCase(),
        dexId: p.dexId ?? null,
        baseCoinType: p.baseToken?.address ?? null,
        quoteCoinType: p.quoteToken?.address ?? null,
        baseSymbol: p.baseToken?.symbol ?? null,
        quoteSymbol: p.quoteToken?.symbol ?? null,
        liquidityUsd: Number(p.liquidity?.usd ?? 0) || 0,
        volume24hUsd: Number(p.volume?.h24 ?? 0) || 0,
      }));
    const selected = selectCanonicalPoolForCoin(candidates);
    return selected?.best.poolAddress ?? null;
  } catch {
    return null;
  }
}

interface DexScreenerBackupPair {
  chainId?: string;
  dexId?: string;
  pairAddress?: string;
  pairCreatedAt?: number;
  priceUsd?: string | number;
  baseToken?: { address?: string; name?: string; symbol?: string };
  quoteToken?: { address?: string; symbol?: string };
  priceChange?: { h1?: number; h24?: number };
  volume?: { h24?: number };
  liquidity?: { usd?: number };
  txns?: { h24?: { buys?: number; sells?: number } };
  info?: { imageUrl?: string };
}

/**
 * Builds GeckoTerminal-compatible live screener payload from DexScreener Sui pairs
 * when GeckoTerminal hits Cloudflare shared-IP HTTP `429` (zero fake data!).
 */
export async function buildScreenerBackupFromDexScreener(
  feed: 'trending_pools' | 'new_pools' | 'top_volume',
  fetchFn: (url: string, init: RequestInit) => Promise<Response> = fetch,
): Promise<{ data: unknown[]; included: unknown[]; source: 'dexscreener_backup'; asOfIso: string } | null> {
  const asOfIso = new Date().toISOString();
  const seedCoins = VERIFIED_SUI_TOKENS.filter((t) => !t.isStable).map((t) => t.coinType);
  try {
    const [boostsRes, seedRes] = await Promise.allSettled([
      fetchFn('https://api.dexscreener.com/token-boosts/top/v1', {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(6_000),
        redirect: 'manual',
      }),
      fetchFn(`https://api.dexscreener.com/tokens/v1/sui/${seedCoins.join(',')}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(6_000),
        redirect: 'manual',
      }),
    ]);

    const extraCoinTypes: string[] = [];
    if (boostsRes.status === 'fulfilled' && boostsRes.value.ok) {
      const boosts = (await boostsRes.value.json()) as Array<{ chainId?: string; tokenAddress?: string }>;
      if (Array.isArray(boosts)) {
        for (const b of boosts) {
          if (b.chainId === 'sui' && typeof b.tokenAddress === 'string' && COIN_TYPE_RE.test(b.tokenAddress)) {
            extraCoinTypes.push(b.tokenAddress);
          }
        }
      }
    }

    const pairs: DexScreenerBackupPair[] = [];
    if (seedRes.status === 'fulfilled' && seedRes.value.ok) {
      const arr = (await seedRes.value.json()) as DexScreenerBackupPair[];
      if (Array.isArray(arr)) pairs.push(...arr);
    }
    if (extraCoinTypes.length > 0) {
      const uniqExtra = Array.from(new Set(extraCoinTypes)).slice(0, 10);
      const exRes = await fetchFn(`https://api.dexscreener.com/tokens/v1/sui/${uniqExtra.join(',')}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(6_000),
        redirect: 'manual',
      }).catch(() => null);
      if (exRes?.ok) {
        const arr = (await exRes.json()) as DexScreenerBackupPair[];
        if (Array.isArray(arr)) pairs.push(...arr);
      }
    }

    // Compute per-coin clean sibling consensus prices (Rule 5 anchor) before evaluating pool integrity!
    const validSiblingPrices = new Map<string, number[]>();
    for (const p of pairs) {
      if (p.chainId !== 'sui' || !p.pairAddress || !p.baseToken?.address) continue;
      const liq = Number(p.liquidity?.usd ?? 0) || 0;
      const vol = Number(p.volume?.h24 ?? 0) || 0;
      const px = Number(p.priceUsd ?? 0) || 0;
      if (px <= 0 || liq < 5_000 || vol < 250) continue;
      const k = normalizeHex64CoinType(p.baseToken.address);
      if (!k) continue;
      const arr = validSiblingPrices.get(k) ?? [];
      arr.push(px);
      validSiblingPrices.set(k, arr);
    }
    const medianPriceByCoin = new Map<string, number>();
    for (const [k, arr] of validSiblingPrices.entries()) {
      const sorted = [...arr].sort((a, b) => a - b);
      medianPriceByCoin.set(k, sorted[Math.floor(sorted.length / 2)]!);
    }

    // Deduplicate to best executable-depth non-wrapper, non-zombie, non-impostor, non-deprecated, non-outlier pool per base coin
    const bestByCoin = new Map<string, { pair: DexScreenerBackupPair; score: number }>();
    for (const p of pairs) {
      if (p.chainId !== 'sui' || !p.pairAddress || !p.baseToken?.address) continue;
      const liq = Number(p.liquidity?.usd ?? 0) || 0;
      const vol = Number(p.volume?.h24 ?? 0) || 0;
      const px = Number(p.priceUsd ?? 0) || 0;
      if (px <= 0 || liq < 1_000) continue;
      const k = normalizeHex64CoinType(p.baseToken.address);
      if (!k) continue;
      const consensusPriceUsd = medianPriceByCoin.get(k) ?? null;
      const ev = evaluatePoolIntegrity({
        poolAddress: p.pairAddress.toLowerCase(),
        dexId: p.dexId ?? null,
        baseCoinType: p.baseToken.address,
        quoteCoinType: p.quoteToken?.address ?? null,
        baseSymbol: p.baseToken.symbol ?? null,
        quoteSymbol: p.quoteToken?.symbol ?? null,
        liquidityUsd: liq,
        volume24hUsd: vol,
        priceUsd: px,
        consensusPriceUsd,
        txCount24h:
          p.txns?.h24
            ? (Number(p.txns.h24.buys ?? 0) || 0) + (Number(p.txns.h24.sells ?? 0) || 0)
            : null,
      });
      if (!ev.eligible) continue;
      const prev = bestByCoin.get(k);
      if (!prev || ev.effectiveDepthScore > prev.score) {
        bestByCoin.set(k, { pair: p, score: ev.effectiveDepthScore });
      }
    }

    let rows = Array.from(bestByCoin.values()).map((e) => e.pair);
    if (feed === 'new_pools') {
      const sevenDaysAgoMs = Date.now() - 7 * 86_400_000;
      rows = rows
        .filter((r) => typeof r.pairCreatedAt === 'number' && r.pairCreatedAt >= sevenDaysAgoMs)
        .sort((a, b) => (b.pairCreatedAt ?? 0) - (a.pairCreatedAt ?? 0));
    } else if (feed === 'trending_pools') {
      rows = rows.sort(
        (a, b) =>
          Math.abs(Number(b.priceChange?.h24 ?? 0)) * Math.log10(Math.max(10, Number(b.volume?.h24 ?? 10))) -
          Math.abs(Number(a.priceChange?.h24 ?? 0)) * Math.log10(Math.max(10, Number(a.volume?.h24 ?? 10))),
      );
    } else {
      rows = rows.sort((a, b) => (Number(b.volume?.h24 ?? 0) || 0) - (Number(a.volume?.h24 ?? 0) || 0));
    }
    rows = rows.slice(0, 20);
    if (rows.length === 0) return null;

    const data: unknown[] = [];
    const included: unknown[] = [];
    const seenInc = new Set<string>();
    for (const r of rows) {
      const baseId = `sui-network_${r.baseToken!.address}`;
      const dexId = `dex_${r.dexId ?? 'cetus'}`;
      if (!seenInc.has(baseId)) {
        seenInc.add(baseId);
        included.push({
          id: baseId,
          type: 'token',
          attributes: {
            address: r.baseToken!.address,
            name: r.baseToken!.name ?? r.baseToken!.symbol ?? 'Unknown',
            symbol: r.baseToken!.symbol ?? '?',
            image_url: r.info?.imageUrl ?? null,
          },
        });
      }
      if (!seenInc.has(dexId)) {
        seenInc.add(dexId);
        included.push({ id: dexId, type: 'dex', attributes: { name: formatCleanVenueName(r.dexId ?? 'dex') } });
      }
      data.push({
        id: `sui-network_${r.pairAddress}`,
        type: 'pool',
        attributes: {
          address: r.pairAddress!.toLowerCase(),
          name: `${r.baseToken!.symbol ?? '?'} / ${r.quoteToken?.symbol ?? 'SUI'}`,
          base_token_price_usd: String(r.priceUsd),
          reserve_in_usd: String(r.liquidity?.usd ?? 0),
          volume_usd: { h24: String(r.volume?.h24 ?? 0) },
          price_change_percentage: {
            h1: String(r.priceChange?.h1 ?? 0),
            h24: String(r.priceChange?.h24 ?? 0),
          },
          pool_created_at: r.pairCreatedAt ? new Date(r.pairCreatedAt).toISOString() : null,
          transactions: {
            h24: {
              buys: Number(r.txns?.h24?.buys ?? 0),
              sells: Number(r.txns?.h24?.sells ?? 0),
            },
          },
        },
        relationships: {
          base_token: { data: { id: baseId, type: 'token' } },
          dex: { data: { id: dexId, type: 'dex' } },
        },
      });
    }
    return { data, included, source: 'dexscreener_backup', asOfIso };
  } catch {
    return null;
  }
}
