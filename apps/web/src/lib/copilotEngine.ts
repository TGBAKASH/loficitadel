import { LOFI_FOUNDATION_TREASURY } from '@lofi-citadel/shared-types';
import { sha256Hex } from '@lofi-citadel/math-physics';
import {
  SUPPORTED_SWAP_TOKENS,
  formatUsdCompact,
  getCoinMetadataLive,
  inspectMoveBytecodeLive,
  inspectUpgradeCapAndVersionsLive,
  isLikelyTxDigest,
  isSuinsName,
  resolveSuinsForward,
  resolveSuinsReverse,
  sharedSuiTransport,
  verifyContractAuthenticity,
  type DeepCoinSecurityReport,
  type DexScreenerTokenSummary,
  type DexTokenSpec,
  type LiveHolderAndLpReport,
  type MoveBytecodeAuditReport,
  type MultiDexComparisonResult,
  type TxForensicReport,
  type UpgradeCapInspection,
  type UrlSafetyReport,
  type WalletHygieneReport,
  type WalletRebateReport,
} from '@lofi-citadel/sui-engine';
import {
  fetchDeepBookDirect,
  fetchDexScreenerTokenDirect,
  fetchFoundationDirect,
  fetchLiveSuiUsdPrice,
  fetchMultiDexDirect,
  fetchWalrusBlobDirect,
  inspectHoldersAndLpDirect,
  inspectTxDigestDirect,
  publishWalrusBlobDirect,
  runDeepCoinScanDirect,
  scanWalletHotCapsDirect,
  scanWalletRebatesDirect,
  scanWebsiteUrlDirect,
  searchDexScreenerDirect,
} from './liveDataClient';
import { classifyUniversalInput } from './universalInput';
import { isClientBlockedPrompt } from '../modules/shared/securityHelpers';
import { runLocalSquadMission } from './squadPlanner';

export type BotProvenance = 'LIVE' | 'LOCAL' | 'DEMO';
export type BotNetwork = 'mainnet' | 'testnet';

export interface BotSlashCommand {
  readonly cmd: string;
  readonly usage: string;
  readonly description: string;
  readonly example: string;
  readonly argMode: 'none' | 'optional' | 'required';
}

export const BOT_SLASH_COMMANDS: readonly BotSlashCommand[] = [
  { cmd: '/check', usage: '/check <CA | $TICKER | 0x wallet | URL | tx>', description: 'Inspect any coin, wallet, site, or transaction live', example: '/check LOFI', argMode: 'required' },
  { cmd: '/swap', usage: '/swap <amount> <FROM> to <TO>', description: 'Compare live routes across Cetus, Aftermath, Turbos, Bluefin & FlowX', example: '/swap 10 SUI to LOFI', argMode: 'required' },
  { cmd: '/book', usage: '/book <BASE/QUOTE>', description: 'Pull live DeepBook v3 L2 orderbook spread & top levels', example: '/book SUI/USDC', argMode: 'optional' },
  { cmd: '/depth', usage: '/depth <BASE/QUOTE>', description: 'Cumulative DeepBook v3 L2 ladder, coverage & whale walls', example: '/depth SUI/USDC', argMode: 'optional' },
  { cmd: '/gas', usage: '/gas [mainnet|testnet]', description: 'Live Sui GraphQL reference gas price & epoch info', example: '/gas', argMode: 'none' },
  { cmd: '/hotcaps', usage: '/hotcaps [0x wallet]', description: 'Scan wallet for exposed UpgradeCap / AdminCap / TreasuryCap keys', example: '/hotcaps', argMode: 'none' },
  { cmd: '/rent', usage: '/rent [0x wallet]', description: 'Scan empty coins, duplicate objects & claimable SUI storage rent', example: '/rent', argMode: 'none' },
  { cmd: '/clean', usage: '/clean [0x wallet]', description: 'Build & clear-sign Sui Incinerator batch PTB', example: '/clean', argMode: 'optional' },
  { cmd: '/holders', usage: '/holders <CA | ticker>', description: 'Sample live token holders, SuiNS names & LP pools', example: '/holders LOFI', argMode: 'required' },
  { cmd: '/bytecode', usage: '/bytecode <packageId | CA>', description: 'Inspect compiled Move ABI functions & capabilities', example: '/bytecode LOFI', argMode: 'required' },
  { cmd: '/upgradecap', usage: '/upgradecap <packageId | CA>', description: 'Verify UpgradeCap ownership & package version history', example: '/upgradecap LOFI', argMode: 'required' },
  { cmd: '/suins', usage: '/suins <name.sui | 0x>', description: 'Resolve SuiNS domain <-> 0x address live via GraphQL', example: '/suins lofi.sui', argMode: 'required' },
  { cmd: '/donate', usage: '/donate <amount> <SUI|LOFI|USDC>', description: 'Prepare direct clean-water treasury donation PTB', example: '/donate 1 SUI', argMode: 'optional' },
  { cmd: '/compare', usage: '/compare <A> vs <B>', description: 'Side-by-side live liquidity, volume, price & FDV comparison', example: '/compare LOFI vs WAL', argMode: 'required' },
  { cmd: '/price', usage: '/price [TICKER]', description: 'Fetch live Sui token price & 24h change', example: '/price SUI', argMode: 'optional' },
  { cmd: '/prove', usage: '/prove <txDigest>', description: 'Hash tx receipt (SHA-256) & anchor live to Walrus Testnet', example: '/prove', argMode: 'required' },
  { cmd: '/walrus', usage: '/walrus <blobId>', description: 'Fetch & SHA-256 verify any Walrus Testnet blob live', example: '/walrus', argMode: 'required' },
  { cmd: '/foundation', usage: '/foundation', description: 'Check live Lofi Foundation treasury balance', example: '/foundation', argMode: 'none' },
  { cmd: '/squad', usage: '/squad <target>', description: 'Run multi-agent analysis on a target', example: '/squad LOFI', argMode: 'required' },
  { cmd: '/history', usage: '/history', description: 'Show recent commands run in this session', example: '/history', argMode: 'none' },
  { cmd: '/clear', usage: '/clear', description: 'Clear saved bot transcript', example: '/clear', argMode: 'none' },
  { cmd: '/help', usage: '/help', description: 'List all live commands & examples', example: '/help', argMode: 'none' },
] as const;

export type BotIntent =
  | { kind: 'blocked'; raw: string }
  | { kind: 'clear' }
  | { kind: 'help' }
  | { kind: 'history' }
  | { kind: 'gas'; network: BotNetwork }
  | { kind: 'hotcaps'; address: string; isExample: boolean; network: BotNetwork }
  | { kind: 'check'; target: string; network: BotNetwork; explicitNet: boolean }
  | { kind: 'url'; url: string }
  | { kind: 'tx'; digest: string; network: BotNetwork }
  | { kind: 'rent'; address: string; isExample: boolean; network: BotNetwork }
  | { kind: 'swap'; amount: number; amountRaw: string; fromSymbol: string; toSymbol: string }
  | { kind: 'book'; poolName: string; displayPair: string }
  | { kind: 'depth'; poolName: string; displayPair: string }
  | { kind: 'prove'; digest: string; network: BotNetwork }
  | { kind: 'walrus'; blobId: string }
  | { kind: 'compare'; left: string; right: string }
  | { kind: 'price'; symbol: string }
  | { kind: 'foundation'; network: BotNetwork }
  | { kind: 'holders'; target: string; network: BotNetwork }
  | { kind: 'bytecode'; target: string; network: BotNetwork }
  | { kind: 'upgradecap'; target: string; network: BotNetwork }
  | { kind: 'suins'; query: string; network: BotNetwork }
  | { kind: 'donate'; amount: number; symbol: 'SUI' | 'LOFI' | 'USDC' }
  | { kind: 'squad'; target: string; query: string }
  | { kind: 'navigate'; district: 'walrus' | 'wellspring' | 'deepbook' | 'shield' | 'squad' | 'sdk' | 'ops' | 'vault'; reason: string }
  | { kind: 'clarify'; raw: string; suggestions: string[] };

export interface BotToolStep {
  readonly id: string;
  readonly label: string;
  readonly state: 'running' | 'done' | 'error';
  readonly detail?: string;
  readonly durationMs?: number;
}

export type BotCard =
  | {
      kind: 'security_blocked';
      provenance: 'LOCAL';
      reason: string;
      rawPreview: string;
    }
  | {
      kind: 'help';
      provenance: 'LOCAL';
      commands: readonly BotSlashCommand[];
    }
  | {
      kind: 'coin_verdict';
      provenance: BotProvenance;
      network: BotNetwork;
      target: string;
      label: string;
      symbol: string;
      status: 'verified' | 'caution' | 'risk';
      authLabel: string;
      supplyLine: string;
      freezeLine: string;
      exitLine: string;
      priceUsd: number | null;
      liquidityUsd: number | null;
      volume24hUsd: number | null;
      poolCount: number;
      report: DeepCoinSecurityReport;
      market: DexScreenerTokenSummary | null;
    }
  | {
      kind: 'wallet_audit';
      provenance: BotProvenance;
      network: BotNetwork;
      address: string;
      isExample: boolean;
      reclaimableSui: number;
      emptyCoinCount: number;
      duplicateGroups: number;
      protectedCount: number;
      hotCapCount: number;
      sampledObjects: number;
      rebate: WalletRebateReport;
      permissions: WalletHygieneReport | null;
    }
  | {
      kind: 'url_safety';
      provenance: 'LOCAL';
      report: UrlSafetyReport;
    }
  | {
      kind: 'tx_forensics';
      provenance: BotProvenance;
      network: BotNetwork;
      report: TxForensicReport;
    }
  | {
      kind: 'multi_dex_route';
      provenance: BotProvenance;
      amountIn: number;
      fromSymbol: string;
      toSymbol: string;
      toCoinType: string;
      bestVenue: string;
      bestOut: number;
      savingsPct: number;
      quotes: Array<{ venue: string; ok: boolean; out: number; err?: string }>;
      result: MultiDexComparisonResult;
    }
  | {
      kind: 'orderbook_snapshot';
      provenance: BotProvenance;
      poolName: string;
      displayPair: string;
      midPrice: number;
      spreadBps: number;
      bids: Array<{ price: number; size: number }>;
      asks: Array<{ price: number; size: number }>;
      imbalanceRatio: number;
    }
  | {
      kind: 'orderbook_depth';
      provenance: BotProvenance;
      poolName: string;
      displayPair: string;
      midPrice: number;
      spreadBps: number;
      imbalanceRatio: number;
      whaleWalls: number;
      levelCount: number;
      coveragePct: number;
      topNotionalQuote: number;
      totalNotionalQuote: number;
      ladder: Array<{
        bidBps: number | null;
        bidCum: number;
        askBps: number | null;
        askCum: number;
      }>;
    }
  | {
      kind: 'gas_price';
      provenance: BotProvenance;
      network: BotNetwork;
      epochId: string | null;
      refGasMist: number;
      estTransferSui: number;
      estSwapSui: number;
    }
  | {
      kind: 'hotcaps_audit';
      provenance: BotProvenance;
      network: BotNetwork;
      address: string;
      isExample: boolean;
      sampledObjects: number;
      hotCaps: Array<{ kind: string; objectId: string; severity: string }>;
    }
  | {
      kind: 'walrus_proof';
      provenance: BotProvenance;
      action: 'prove' | 'verify';
      blobId: string;
      sha256: string;
      sizeBytes: number;
      endEpoch?: number;
      digest?: string;
      network?: BotNetwork;
      operatorUrl?: string;
      preview?: string;
    }
  | {
      kind: 'token_compare';
      provenance: BotProvenance;
      left: CompareTokenRow;
      right: CompareTokenRow;
    }
  | {
      kind: 'market_price';
      provenance: BotProvenance;
      symbol: string;
      priceUsd: number;
      liquidityUsd?: number;
      volume24hUsd?: number;
      change24hPct?: number | null;
      dexId?: string;
      coinType?: string;
    }
  | {
      kind: 'foundation_status';
      provenance: BotProvenance;
      network: BotNetwork;
      address: string;
      suiBalance: number;
      ownedObjects: number;
      note: string;
    }
  | {
      kind: 'mission_dispatch';
      provenance: 'DEMO' | 'LOCAL';
      verdict: string;
      title: string;
      summary: string;
      target: string;
      missionId: string;
    }
  | {
      kind: 'holders_report';
      provenance: BotProvenance;
      symbol: string;
      report: LiveHolderAndLpReport;
    }
  | {
      kind: 'bytecode_report';
      provenance: BotProvenance;
      report: MoveBytecodeAuditReport;
    }
  | {
      kind: 'upgradecap_report';
      provenance: BotProvenance;
      report: UpgradeCapInspection;
    }
  | {
      kind: 'suins_result';
      provenance: BotProvenance;
      network: BotNetwork;
      domain: string | null;
      address: string | null;
      query: string;
    }
  | {
      kind: 'water_donate_ready';
      provenance: 'LOCAL';
      amount: number;
      symbol: 'SUI' | 'LOFI' | 'USDC';
      treasury: string;
    }
  | {
      kind: 'navigate_notice';
      provenance: 'LOCAL';
      district: string;
      message: string;
    }
  | {
      kind: 'text';
      provenance: BotProvenance;
      text: string;
      suggestions?: string[];
    };

export interface CompareTokenRow {
  readonly query: string;
  readonly symbol: string;
  readonly found: boolean;
  readonly priceUsd: number | null;
  readonly liquidityUsd: number | null;
  readonly volume24hUsd: number | null;
  readonly fdvUsd: number | null;
  readonly poolCount: number;
  readonly coinType?: string;
}

export interface BotContextSnapshot {
  readonly defaultNetwork: BotNetwork;
  readonly connectedAddress?: string | null;
  readonly activeScanTarget?: string;
  readonly activeDistrict?: string;
}

export interface BotExecutionResult {
  readonly requestId: string;
  readonly intent: BotIntent;
  readonly card: BotCard;
  readonly steps: BotToolStep[];
  readonly followUps: string[];
  readonly fromCache?: boolean;
  readonly squadMission?: ReturnType<typeof runLocalSquadMission>;
}

// Common English words that collide with Sui tickers when lowercase and lacking token context
const COLLIDING_WORDS = new Set(['sui', 'deep', 'flow', 'all', 'one', 'box', 'cap', 'sun', 'ice', 'cat', 'dog', 'gas', 'pay', 'key', 'run', 'ask', 'bid', 'net', 'web', 'app', 'try', 'for', 'the', 'and', 'you', 'how', 'who', 'can', 'new', 'now', 'see', 'use', 'let', 'get', 'set', 'has', 'not', 'but', 'was', 'are']);

const KNOWN_POOL_NAMES = new Map<string, string>([
  ['SUI/USDC', 'SUI_USDC'],
  ['WAL/USDC', 'WAL_USDC'],
  ['WAL/SUI', 'WAL_SUI'],
  ['DEEP/USDC', 'DEEP_USDC'],
  ['DEEP/SUI', 'DEEP_SUI'],
  ['NS/USDC', 'NS_USDC'],
  ['NS/SUI', 'NS_SUI'],
  ['SEND/USDC', 'SEND_USDC'],
  ['IKA/USDC', 'IKA_USDC'],
  ['USDT/USDC', 'USDT_USDC'],
  ['USDSUI/USDC', 'USDSUI_USDC'],
  ['WUSDC/USDC', 'WUSDC_USDC'],
  ['BETH/USDC', 'BETH_USDC'],
  ['XBTC/USDC', 'XBTC_USDC'],
  ['LBTC/USDC', 'LBTC_USDC'],
]);

const MAX_BOT_INPUT_BYTES = 2048;

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

/** Code-point check blocking zero-width, bidi controls/isolates, variation selectors, and Unicode tag chars. */
function hasInvisibleOrBidi(text: string): boolean {
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp === undefined) continue;
    if (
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

/** Locale-safe positive amount parser supporting commas, underscores, and k/m/b suffixes. */
export function parseAmountSafe(raw: string): { value: number; raw: string } | null {
  if (raw.trim().startsWith('-')) return null;
  const cleaned = raw.trim().replace(/[\s_]/g, '').toLowerCase();
  const suffixMatch = /^([0-9.,]+)([kmb])?$/.exec(cleaned);
  if (!suffixMatch) return null;
  let numStr = suffixMatch[1]!;
  // Locale decimal comma: e.g. "1,5" -> "1.5" when single comma and <=2 trailing digits
  if (numStr.includes(',') && !numStr.includes('.')) {
    const parts = numStr.split(',');
    if (parts.length === 2 && parts[1]!.length <= 2) {
      numStr = `${parts[0]}.${parts[1]}`;
    } else {
      numStr = numStr.replace(/,/g, '');
    }
  } else {
    numStr = numStr.replace(/,/g, '');
  }
  const dotIdx = numStr.indexOf('.');
  if (dotIdx >= 0 && numStr.length - dotIdx - 1 > 9 && !suffixMatch[2]) return null;
  const base = Number(numStr);
  if (!Number.isFinite(base) || base <= 0) return null;
  const mult = suffixMatch[2] === 'b' ? 1e9 : suffixMatch[2] === 'm' ? 1e6 : suffixMatch[2] === 'k' ? 1e3 : 1;
  const value = base * mult;
  if (!Number.isFinite(value) || value <= 0 || value > 1e12) return null;
  return { value, raw: raw.trim() };
}

function normalizePair(raw: string): { poolName: string; displayPair: string } | null {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9/_-]/g, '').replace('-', '/').replace('_', '/');
  if (!cleaned.includes('/')) return null;
  const [a, b] = cleaned.split('/');
  if (!a || !b || a.length < 2 || b.length < 2) return null;
  const displayPair = `${a}/${b}`;
  const poolName = KNOWN_POOL_NAMES.get(displayPair) ?? `${a}_${b}`;
  return { poolName, displayPair };
}

function extractNetworkOverride(text: string, fallback: BotNetwork): { network: BotNetwork; explicitNet: boolean } {
  if (/\btestnet\b/i.test(text)) return { network: 'testnet', explicitNet: true };
  if (/\bmainnet\b/i.test(text)) return { network: 'mainnet', explicitNet: true };
  return { network: fallback, explicitNet: false };
}

function isTickerSafe(token: string, hasContext: boolean): boolean {
  const trimmed = token.trim();
  if (!trimmed || trimmed.length > 16) return false;
  if (trimmed.startsWith('$')) return /^\$[A-Za-z0-9]{2,14}$/.test(trimmed);
  if (!/^[A-Za-z0-9]{2,14}$/.test(trimmed)) return false;
  if (hasContext) return true;
  if (trimmed === trimmed.toUpperCase() && trimmed.length >= 2) return true;
  return !COLLIDING_WORDS.has(trimmed.toLowerCase());
}

function cleanTicker(raw: string): string {
  return raw.trim().replace(/^\$/, '').toUpperCase();
}

export function findKnownToken(symbolOrCoinType: string): DexTokenSpec | null {
  const raw = symbolOrCoinType.trim();
  if (!raw) return null;
  const low = raw.toLowerCase();
  const byType = SUPPORTED_SWAP_TOKENS.find((t) => t.coinType.toLowerCase() === low);
  if (byType) return byType;
  const sym = cleanTicker(raw);
  return SUPPORTED_SWAP_TOKENS.find((t) => t.symbol.toUpperCase() === sym) ?? null;
}

async function resolveDexToken(symbolOrQuery: string, signal?: AbortSignal): Promise<DexTokenSpec | null> {
  const known = findKnownToken(symbolOrQuery);
  if (known) return known;
  const hits = await searchDexScreenerDirect(symbolOrQuery.replace(/^\$/, ''), { signal });
  if (hits.length === 0) return null;
  const top = hits[0]!;
  return {
    symbol: top.baseSymbol.toUpperCase(),
    coinType: top.baseAddress,
    decimals: 9,
    decimalsUnverified: true,
  };
}

/**
 * Priority-ordered deterministic intent classifier.
 * 1. PromptGuard gate first
 * 2. Slash commands
 * 3. Direct URL / Tx Digest / CoinType / 0x Hex
 * 4. Structured natural language (compare, swap, orderbook, rent, price, foundation, squad, nav)
 * 5. Safe ticker fallback or concise clarification
 */
export function parseBotIntent(rawInput: string, ctx: BotContextSnapshot): BotIntent {
  const raw = rawInput.trim();
  if (!raw) return { kind: 'clarify', raw, suggestions: ['/check LOFI', '/swap 10 SUI to LOFI', '/book SUI/USDC', '/rent'] };

  // 1. Fail-closed UTF-8 byte cap, invisible/bidi/tag/variation-selector check & PromptGuard gate
  if (
    utf8ByteLength(raw) > MAX_BOT_INPUT_BYTES ||
    hasInvisibleOrBidi(raw) ||
    isClientBlockedPrompt(raw)
  ) {
    return { kind: 'blocked', raw: raw.slice(0, 120) };
  }
  const normalized = raw.normalize('NFKC');
  const { network, explicitNet } = extractNetworkOverride(normalized, ctx.defaultNetwork);
  const low = normalized.toLowerCase();

  // 2. Slash commands
  if (raw.startsWith('/')) {
    const [cmdRaw, ...restParts] = raw.split(/\s+/);
    const cmd = (cmdRaw ?? '').toLowerCase();
    const rest = restParts.join(' ').trim();

    if (cmd === '/clear') return { kind: 'clear' };
    if (cmd === '/help') return { kind: 'help' };
    if (cmd === '/history' || cmd === '/recent') return { kind: 'history' };
    if (cmd === '/gas') return { kind: 'gas', network };
    if (cmd === '/hotcaps' || cmd === '/caps') {
      const hex = /(0x[0-9a-fA-F]{4,64})/.exec(rest)?.[1];
      const addr = hex ?? ctx.connectedAddress ?? LOFI_FOUNDATION_TREASURY;
      return { kind: 'hotcaps', address: addr, isExample: !hex && !ctx.connectedAddress, network: hex ? network : 'mainnet' };
    }
    if (cmd === '/foundation') return { kind: 'foundation', network };
    if (cmd === '/rent' || cmd === '/refund' || cmd === '/incinerator' || cmd === '/clean') {
      const hex = /(0x[0-9a-fA-F]{4,64})/.exec(rest)?.[1];
      const addr = hex ?? ctx.connectedAddress ?? LOFI_FOUNDATION_TREASURY;
      return { kind: 'rent', address: addr, isExample: !hex && !ctx.connectedAddress, network: hex ? network : 'mainnet' };
    }
    if (cmd === '/holders') {
      const target = rest.replace(/\b(mainnet|testnet)\b/gi, '').trim() || ctx.activeScanTarget || 'LOFI';
      return { kind: 'holders', target, network: explicitNet ? network : 'mainnet' };
    }
    if (cmd === '/bytecode' || cmd === '/abi') {
      const target = rest.replace(/\b(mainnet|testnet)\b/gi, '').trim() || ctx.activeScanTarget || 'LOFI';
      return { kind: 'bytecode', target, network: explicitNet ? network : 'mainnet' };
    }
    if (cmd === '/upgradecap' || cmd === '/upgrade') {
      const target = rest.replace(/\b(mainnet|testnet)\b/gi, '').trim() || ctx.activeScanTarget || 'LOFI';
      return { kind: 'upgradecap', target, network: explicitNet ? network : 'mainnet' };
    }
    if (cmd === '/suins') {
      const q = rest.replace(/\b(mainnet|testnet)\b/gi, '').trim() || 'lofi.sui';
      return { kind: 'suins', query: q, network: explicitNet ? network : 'mainnet' };
    }
    if (cmd === '/donate') {
      const m = /^([0-9.,]+)?\s*(SUI|LOFI|USDC)?$/i.exec(rest.trim());
      const amt = Math.max(0.05, Number((m?.[1] ?? '1').replace(/,/g, '')) || 1);
      const sym = ((m?.[2] ?? 'SUI').toUpperCase() as 'SUI' | 'LOFI' | 'USDC');
      return { kind: 'donate', amount: amt, symbol: sym };
    }
    if (cmd === '/check' || cmd === '/scan' || cmd === '/audit') {
      const target = rest.replace(/\b(mainnet|testnet)\b/gi, '').trim() || ctx.activeScanTarget || 'LOFI';
      const cls = classifyUniversalInput(target);
      if (cls === 'url') return { kind: 'url', url: target };
      if (cls === 'tx_digest') return { kind: 'tx', digest: target, network };
      return { kind: 'check', target, network, explicitNet };
    }
    if (cmd === '/url' || cmd === '/phish') {
      return rest ? { kind: 'url', url: rest } : { kind: 'clarify', raw, suggestions: ['/url https://www.lofitheyeti.com', '/url https://cetus.zone.claim-airdrop.xyz'] };
    }
    if (cmd === '/tx' || cmd === '/digest') {
      return rest && isLikelyTxDigest(rest.split(/\s+/)[0]!)
        ? { kind: 'tx', digest: rest.split(/\s+/)[0]!, network }
        : { kind: 'clarify', raw, suggestions: ['Paste a Base58 Sui transaction digest after /tx'] };
    }
    if (cmd === '/price' || cmd === '/p') {
      return { kind: 'price', symbol: cleanTicker(rest || 'SUI') };
    }
    if (cmd === '/book' || cmd === '/orderbook') {
      const pair = normalizePair(rest || 'SUI/USDC');
      if (pair) return { kind: 'book', poolName: pair.poolName, displayPair: pair.displayPair };
      return { kind: 'clarify', raw, suggestions: ['/book SUI/USDC', '/book WAL/USDC', '/book DEEP/USDC'] };
    }
    if (cmd === '/depth') {
      const pair = normalizePair(rest || 'SUI/USDC');
      if (pair) return { kind: 'depth', poolName: pair.poolName, displayPair: pair.displayPair };
      return { kind: 'clarify', raw, suggestions: ['/depth SUI/USDC', '/depth WAL/USDC', '/depth DEEP/USDC'] };
    }
    if (cmd === '/prove' || cmd === '/anchor') {
      const digest = rest.split(/\s+/)[0] ?? '';
      return digest && isLikelyTxDigest(digest)
        ? { kind: 'prove', digest, network }
        : { kind: 'clarify', raw, suggestions: ['Paste a Base58 Sui tx digest after /prove to anchor its receipt on Walrus Testnet.'] };
    }
    if (cmd === '/walrus' || cmd === '/blob') {
      const blobId = rest.split(/\s+/)[0] ?? '';
      return /^[A-Za-z0-9_-]{20,128}$/.test(blobId)
        ? { kind: 'walrus', blobId }
        : { kind: 'clarify', raw, suggestions: ['Paste a valid base64url Walrus Blob ID (20–128 chars) after /walrus.'] };
    }
    if (cmd === '/swap' || cmd === '/route' || cmd === '/quote') {
      const m = /^([0-9.,_]+[kmb]?)\s+\$?([a-zA-Z0-9]+)\s+(?:to|->|for|into)\s+\$?([a-zA-Z0-9]+)$/i.exec(rest);
      if (m) {
        const amt = parseAmountSafe(m[1]!);
        if (amt) return { kind: 'swap', amount: amt.value, amountRaw: amt.raw, fromSymbol: cleanTicker(m[2]!), toSymbol: cleanTicker(m[3]!) };
      }
      return { kind: 'clarify', raw, suggestions: ['/swap 10 SUI to LOFI', '/swap 50 SUI to WAL', '/swap 100 USDC to SUI'] };
    }
    if (cmd === '/compare' || cmd === '/vs') {
      const m = /^\$?([a-zA-Z0-9]+)\s+(?:vs|and|,|\/)\s+\$?([a-zA-Z0-9]+)$/i.exec(rest);
      if (m) return { kind: 'compare', left: cleanTicker(m[1]!), right: cleanTicker(m[2]!) };
      return { kind: 'clarify', raw, suggestions: ['/compare LOFI vs WAL', '/compare BLUB vs FUD', '/compare DEEP vs CETUS'] };
    }
    if (cmd === '/squad' || cmd === '/swarm') {
      const target = rest || ctx.activeScanTarget || 'LOFI';
      return { kind: 'squad', target, query: `Investigate ${target}` };
    }
    return { kind: 'help' };
  }

  // 3. Direct pasted artifacts (URL / CoinType / TxDigest / 0x Hex)
  const strippedNet = raw.replace(/\b(mainnet|testnet)\b/gi, '').trim();
  const cls = classifyUniversalInput(strippedNet);
  if (cls === 'url') return { kind: 'url', url: strippedNet };
  if (cls === 'coin_type') return { kind: 'check', target: strippedNet, network: explicitNet ? network : 'mainnet', explicitNet };
  if (cls === 'tx_digest') return { kind: 'tx', digest: strippedNet, network };
  if (cls === 'hex_id') {
    if (/\b(rent|refund|dust|reclaim|clean|incinerator)\b/i.test(low)) {
      return { kind: 'rent', address: strippedNet, isExample: false, network: explicitNet ? network : 'mainnet' };
    }
    return { kind: 'check', target: strippedNet, network, explicitNet };
  }

  // 4. Structured natural language
  // Compare: "compare LOFI vs WAL" or "LOFI vs WAL"
  const cmpMatch = /\b(?:compare\s+)?\$?([A-Za-z0-9]{2,12})\s+(?:vs\.?|versus)\s+\$?([A-Za-z0-9]{2,12})\b/i.exec(raw);
  if (cmpMatch) {
    return { kind: 'compare', left: cleanTicker(cmpMatch[1]!), right: cleanTicker(cmpMatch[2]!) };
  }

  // Swap: "swap 10 sui to lofi", "route 250 usdc -> deep"
  const swapMatch = /\b(?:swap|route|quote|buy|sell|convert)\s+([0-9.,_]+[kmb]?)\s+\$?([A-Za-z0-9]{2,12})\s+(?:to|->|for|into)\s+\$?([A-Za-z0-9]{2,12})\b/i.exec(raw);
  if (swapMatch) {
    const amt = parseAmountSafe(swapMatch[1]!);
    if (amt) {
      return {
        kind: 'swap',
        amount: amt.value,
        amountRaw: amt.raw,
        fromSymbol: cleanTicker(swapMatch[2]!),
        toSymbol: cleanTicker(swapMatch[3]!),
      };
    }
  }

  // Rent refund: "rent refund", "scan my rent", "reclaim storage for 0x..."
  if (/\b(rent|refund|reclaim|storage rebate|incinerator|empty coins?)\b/i.test(low)) {
    const hex = /(0x[0-9a-fA-F]{4,64})/.exec(raw)?.[1];
    const addr = hex ?? ctx.connectedAddress ?? LOFI_FOUNDATION_TREASURY;
    return { kind: 'rent', address: addr, isExample: !hex && !ctx.connectedAddress, network: hex ? network : 'mainnet' };
  }

  // Orderbook: "wal/usdc book", "deepbook sui/usdc", "orderbook deep/usdc"
  const pairMatch = /\b([A-Za-z0-9]{2,10})\/([A-Za-z0-9]{2,10})\b/.exec(raw);
  if (pairMatch && (/\b(book|orderbook|depth|spread|bid|ask|deepbook)\b/i.test(low) || raw.trim() === pairMatch[0])) {
    const pair = normalizePair(pairMatch[0]);
    if (pair) return { kind: 'book', poolName: pair.poolName, displayPair: pair.displayPair };
  }
  if (/\b(orderbook|deepbook)\b/i.test(low)) {
    return { kind: 'book', poolName: 'SUI_USDC', displayPair: 'SUI/USDC' };
  }

  // Price: "sui price", "how much is lofi", "price of wal"
  const priceMatch =
    /\bprice\s+(?:of\s+)?\$?([A-Za-z0-9]{2,12})\b/i.exec(raw) ??
    /\b\$?([A-Za-z0-9]{2,12})\s+price\b/i.exec(raw) ??
    /\bhow much is\s+\$?([A-Za-z0-9]{2,12})\b/i.exec(raw);
  if (priceMatch && isTickerSafe(priceMatch[1]!, true)) {
    return { kind: 'price', symbol: cleanTicker(priceMatch[1]!) };
  }

  // Foundation treasury
  if (/\b(foundation|clean water treasury|water balance|treasury)\b/i.test(low)) {
    return { kind: 'foundation', network: explicitNet ? network : 'mainnet' };
  }

  // Squad / AI Debate mission
  if (/\b(squad|swarm|war table|5 yetis|rug veto)\b/i.test(low)) {
    const target = ctx.activeScanTarget || 'LOFI';
    return { kind: 'squad', target, query: raw };
  }

  // Explicit check verb with ticker: "check LOFI", "audit $BLUB", "scan WAL"
  const checkMatch = /\b(?:check|scan|audit|inspect|is)\s+\$?([A-Za-z0-9]{2,14})(?:\s+safe|\s+legit|\s+rug)?\??$/i.exec(raw);
  if (checkMatch && isTickerSafe(checkMatch[1]!, true)) {
    return { kind: 'check', target: cleanTicker(checkMatch[1]!), network: explicitNet ? network : 'mainnet', explicitNet };
  }

  // Workspace navigation
  if (/\b(open|go to|show)\s+(walrus|archive)\b/i.test(low)) {
    return { kind: 'navigate', district: 'walrus', reason: 'Opened Walrus Archive.' };
  }
  if (/\b(open|go to|show)\s+(water|wellspring|solar)\b/i.test(low)) {
    return { kind: 'navigate', district: 'wellspring', reason: 'Opened Wellspring clean-water map.' };
  }
  if (/\b(open|go to|show)\s+(ops|console|telemetry)\b/i.test(low)) {
    return { kind: 'navigate', district: 'ops', reason: 'Opened Ops console.' };
  }
  if (/\b(open|go to|show)\s+(sdk|docs)\b/i.test(low)) {
    return { kind: 'navigate', district: 'sdk', reason: 'Opened SDK Hub.' };
  }
  if (/\b(open|go to|show)\s+(runway|vault)\b/i.test(low)) {
    return { kind: 'navigate', district: 'vault', reason: 'Opened Avatar Gallery.' };
  }
  if (/\b(help|commands|what can you do)\b/i.test(low)) return { kind: 'help' };

  // 5. Bare ticker fallback (safe against common English word collisions)
  if (!raw.includes(' ') && isTickerSafe(raw, false)) {
    return { kind: 'check', target: cleanTicker(raw), network: explicitNet ? network : 'mainnet', explicitNet };
  }

  return {
    kind: 'clarify',
    raw,
    suggestions: ['/check LOFI', '/swap 10 SUI to LOFI', '/book SUI/USDC', '/compare LOFI vs WAL', '/rent'],
  };
}

// Short TTL cache + in-flight deduplication (30s)
const CACHE_TTL_MS = 30_000;
const resultCache = new Map<string, { at: number; result: BotExecutionResult }>();
const inFlight = new Map<string, Promise<BotExecutionResult>>();

export function clearBotCache() {
  resultCache.clear();
  inFlight.clear();
}

function dedupeLabel(symbol: string, name: string): string {
  const s = symbol.trim();
  const n = name.trim();
  if (!n || s.toLowerCase() === n.toLowerCase()) return s || n || 'Unknown Coin';
  return `${s} (${n})`;
}

/**
 * Executes a parsed `BotIntent` against real browser-direct Sui/DEX/Walrus services.
 * Emits honest step-by-step progress callbacks (`onSteps`).
 */
export async function executeBotIntent(
  rawInput: string,
  ctx: BotContextSnapshot,
  options?: {
    signal?: AbortSignal;
    forceRefresh?: boolean;
    onSteps?: (steps: BotToolStep[]) => void;
  },
): Promise<BotExecutionResult> {
  const requestId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `req_${Date.now().toString(36)}_${Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, '0')).join('')}`;
  const intent = parseBotIntent(rawInput, ctx);
  const steps: BotToolStep[] = [];
  const emit = () => options?.onSteps?.([...steps]);

  const startStep = (id: string, label: string): number => {
    steps.push({ id, label, state: 'running' });
    emit();
    return performance.now();
  };
  const endStep = (id: string, startedAt: number, state: 'done' | 'error', detail?: string) => {
    const idx = steps.findIndex((s) => s.id === id);
    if (idx >= 0) {
      steps[idx] = {
        ...steps[idx]!,
        state,
        detail,
        durationMs: Math.max(1, Math.round(performance.now() - startedAt)),
      };
    }
    emit();
  };

  // Immediate local intents (never cached)
  if (intent.kind === 'blocked') {
    return {
      requestId,
      intent,
      card: {
        kind: 'security_blocked',
        provenance: 'LOCAL',
        reason: 'PromptGuard blocked unsafe input (override, drain, Unicode tag, or tool-poisoning pattern).',
        rawPreview: rawInput.slice(0, 80),
      },
      steps: [{ id: 'guard', label: 'PromptGuard check', state: 'error', detail: 'Quarantined locally', durationMs: 1 }],
      followUps: ['/help', '/check LOFI'],
    };
  }
  if (intent.kind === 'clear') {
    return { requestId, intent, card: { kind: 'text', provenance: 'LOCAL', text: 'Transcript cleared.' }, steps: [], followUps: ['/check LOFI', '/swap 10 SUI to LOFI', '/rent'] };
  }
  if (intent.kind === 'history') {
    return { requestId, intent, card: { kind: 'text', provenance: 'LOCAL', text: 'Recent session commands:' }, steps: [], followUps: ['/help'] };
  }
  if (intent.kind === 'help') {
    return {
      requestId,
      intent,
      card: { kind: 'help', provenance: 'LOCAL', commands: BOT_SLASH_COMMANDS },
      steps: [],
      followUps: ['/check LOFI', '/swap 10 SUI to LOFI', '/book SUI/USDC', '/compare LOFI vs WAL'],
    };
  }
  if (intent.kind === 'clarify') {
    return {
      requestId,
      intent,
      card: {
        kind: 'text',
        provenance: 'LOCAL',
        text: `Didn't recognize a Sui command or entity in "${intent.raw.slice(0, 60)}". Try one of these:`,
        suggestions: intent.suggestions,
      },
      steps: [],
      followUps: intent.suggestions.slice(0, 3),
    };
  }
  if (intent.kind === 'navigate') {
    return {
      requestId,
      intent,
      card: { kind: 'navigate_notice', provenance: 'LOCAL', district: intent.district, message: intent.reason },
      steps: [{ id: 'nav', label: 'Route workspace', state: 'done', detail: intent.district, durationMs: 1 }],
      followUps: ['/check LOFI', '/book SUI/USDC', '/rent'],
    };
  }
  if (intent.kind === 'url') {
    const t0 = startStep('url', 'Check URL & allowlist locally');
    const report = scanWebsiteUrlDirect(intent.url);
    endStep('url', t0, 'done', report.verdict);
    return {
      requestId,
      intent,
      card: { kind: 'url_safety', provenance: 'LOCAL', report },
      steps,
      followUps: ['/check LOFI', '/url https://www.lofitheyeti.com'],
    };
  }
  if (intent.kind === 'squad') {
    const t0 = startStep('squad', 'Dispatch 5-Yeti mission');
    const isRisky = intent.target.toLowerCase().includes('bad');
    const mission = runLocalSquadMission({
      preset: 'check_before_ape',
      query: intent.query,
      targetId: isRisky ? intent.target : undefined,
    });
    endStep('squad', t0, 'done', mission.verdict);
    return {
      requestId,
      intent,
      card: {
        kind: 'mission_dispatch',
        provenance: 'DEMO',
        verdict: mission.verdict,
        title: mission.title,
        summary: mission.summarySimple,
        target: intent.target,
        missionId: mission.missionId,
      },
      steps,
      squadMission: mission,
      followUps: [`/check ${intent.target}`, '/swap 10 SUI to LOFI'],
    };
  }

  // Dedupe & 30s TTL cache for live network queries (keyed by RESOLVED intent network!)
  const resolvedNet = 'network' in intent ? intent.network : ctx.defaultNetwork;
  const cacheKey = `${intent.kind}:${rawInput.trim().toLowerCase()}:${resolvedNet}`;
  if (!options?.forceRefresh) {
    const hit = resultCache.get(cacheKey);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
      return { ...hit.result, fromCache: true };
    }
    const existing = inFlight.get(cacheKey);
    if (existing) return existing;
  }

  const run = (async (): Promise<Omit<BotExecutionResult, 'requestId'>> => {
    // Transaction digest forensics
    if (intent.kind === 'tx') {
      const t0 = startStep('tx', `Read tx on Sui ${intent.network}`);
      let res = await inspectTxDigestDirect(intent.digest, intent.network);
      let usedNet = intent.network;
      if (res.report.status === 'NOT_FOUND') {
        const altNet: BotNetwork = intent.network === 'mainnet' ? 'testnet' : 'mainnet';
        const retry = await inspectTxDigestDirect(intent.digest, altNet);
        if (retry.report.status !== 'NOT_FOUND') {
          res = retry;
          usedNet = altNet;
        }
      }
      endStep('tx', t0, 'done', `${res.report.status} (${usedNet})`);
      return {
        intent,
        card: {
          kind: 'tx_forensics',
          provenance: res.live ? 'LIVE' : 'DEMO',
          network: usedNet,
          report: res.report,
        },
        steps,
        followUps: ['/foundation', '/rent'],
      };
    }

    // Foundation treasury
    if (intent.kind === 'foundation') {
      const t0 = startStep('foundation', `Fetch Lofi Foundation (${intent.network})`);
      const res = await fetchFoundationDirect(intent.network);
      endStep('foundation', t0, res.live ? 'done' : 'error', res.live ? `${(res.summary?.suiBalance ?? 0).toFixed(2)} SUI` : 'Offline');
      return {
        intent,
        card: {
          kind: 'foundation_status',
          provenance: res.live ? 'LIVE' : 'DEMO',
          network: intent.network,
          address: LOFI_FOUNDATION_TREASURY,
          suiBalance: res.summary?.suiBalance ?? 0,
          ownedObjects: res.summary?.totalSampledTxs ?? 0,
          note: res.live ? 'Read directly from Sui GraphQL.' : res.error ?? 'Unable to reach Sui RPC.',
        },
        steps,
        followUps: [`/rent ${LOFI_FOUNDATION_TREASURY}`, '/check LOFI'],
      };
    }

    // Price lookup
    if (intent.kind === 'price') {
      const t0 = startStep('price', `Fetch live ${intent.symbol} price`);
      if (intent.symbol === 'SUI') {
        const p = await fetchLiveSuiUsdPrice();
        endStep('price', t0, p.live ? 'done' : 'error', `$${p.price.toFixed(4)}`);
        return {
          intent,
          card: {
            kind: 'market_price',
            provenance: p.live ? 'LIVE' : 'DEMO',
            symbol: 'SUI',
            priceUsd: p.price,
            dexId: 'DeepBook v3',
            coinType: '0x2::sui::SUI',
          },
          steps,
          followUps: ['/book SUI/USDC', '/swap 10 SUI to LOFI', '/compare LOFI vs WAL'],
        };
      }
      const token = await resolveDexToken(intent.symbol, options?.signal);
      if (!token) {
        endStep('price', t0, 'error', 'Not found');
        return {
          intent,
          card: { kind: 'text', provenance: 'LIVE', text: `No live Sui pool found for "${intent.symbol}".` },
          steps,
          followUps: ['/price SUI', '/check LOFI'],
        };
      }
      const dex = await fetchDexScreenerTokenDirect(token.coinType, { signal: options?.signal });
      const priceUsd = dex?.priceUsd ?? 0;
      endStep('price', t0, dex?.found ? 'done' : 'error', dex?.found ? `$${priceUsd}` : 'No pool');
      return {
        intent,
        card: {
          kind: 'market_price',
          provenance: dex?.found ? 'LIVE' : 'DEMO',
          symbol: token.symbol,
          priceUsd,
          liquidityUsd: dex?.totalLiquidityUsd,
          volume24hUsd: dex?.totalVolume24hUsd,
          dexId: dex?.pools[0]?.dexId,
          coinType: token.coinType,
        },
        steps,
        followUps: [`/check ${token.symbol}`, `/swap 10 SUI to ${token.symbol}`],
      };
    }

    // Live Sui GraphQL reference gas price & epoch
    if (intent.kind === 'gas') {
      const t0 = startStep('gas', `Fetch reference gas price (${intent.network})`);
      try {
        const res = await sharedSuiTransport.graphql<{
          epoch?: { epochId?: string | number; referenceGasPrice?: string | number };
        }>(
          intent.network,
          '{ epoch { epochId referenceGasPrice } }',
          {},
          { timeoutMs: 6000, maxRetries: 1, signal: options?.signal },
        );
        const refMist = Number(res.data?.epoch?.referenceGasPrice ?? 0);
        const epochId = res.data?.epoch?.epochId !== undefined ? String(res.data.epoch.epochId) : null;
        if (!Number.isFinite(refMist) || refMist <= 0) throw new Error('Missing referenceGasPrice');
        endStep('gas', t0, 'done', `${refMist} MIST`);
        return {
          intent,
          card: {
            kind: 'gas_price',
            provenance: 'LIVE',
            network: intent.network,
            epochId,
            refGasMist: refMist,
            estTransferSui: (refMist * 1000) / 1e9,
            estSwapSui: (refMist * 3000) / 1e9,
          },
          steps,
          followUps: ['/gas testnet', '/price SUI', '/foundation'],
        };
      } catch (err) {
        endStep('gas', t0, 'error', 'Unavailable');
        return {
          intent,
          card: { kind: 'text', provenance: 'LOCAL', text: `Couldn't fetch Sui ${intent.network} gas price: ${err instanceof Error ? err.message : 'network error'}.` },
          steps,
          followUps: ['/gas', '/help'],
        };
      }
    }

    // Live wallet hot-cap exposure check (UpgradeCap / AdminCap / TreasuryCap)
    if (intent.kind === 'hotcaps') {
      const t0 = startStep('hotcaps', `Scan exposed admin keys (${intent.network})`);
      try {
        const res = await scanWalletHotCapsDirect(intent.address, intent.network);
        const caps = res.report.hotCaps.map((c) => ({
          kind: c.capKind,
          objectId: c.objectId,
          severity: c.severity,
        }));
        endStep('hotcaps', t0, res.live ? 'done' : 'error', `${caps.length} found`);
        return {
          intent,
          card: {
            kind: 'hotcaps_audit',
            provenance: res.live ? 'LIVE' : 'DEMO',
            network: intent.network,
            address: intent.address,
            isExample: intent.isExample,
            sampledObjects: res.report.totalObjectsSampled,
            hotCaps: caps,
          },
          steps,
          followUps: [`/rent ${intent.address}`, '/check LOFI'],
        };
      } catch {
        endStep('hotcaps', t0, 'error', 'Failed');
        return {
          intent,
          card: { kind: 'text', provenance: 'LOCAL', text: `Couldn't scan admin keys for ${intent.address.slice(0, 10)}… right now.` },
          steps,
          followUps: ['/hotcaps', '/help'],
        };
      }
    }

    // DeepBook v3 mirrored cumulative L2 ladder (honest fetched coverage, no fake bands)
    if (intent.kind === 'depth') {
      const t0 = startStep('depth', `Compute cumulative ladder for ${intent.displayPair}`);
      const res = await fetchDeepBookDirect(intent.poolName, 'mainnet');
      endStep('depth', t0, res.live && res.book ? 'done' : 'error', res.book ? `${res.whaleWalls ?? 0} wall(s)` : 'Unavailable');
      if (!res.book) {
        return {
          intent,
          card: {
            kind: 'text',
            provenance: 'LIVE',
            text: `DeepBook pool ${intent.displayPair} returned no live book (${res.error ?? 'try SUI/USDC'}).`,
            suggestions: ['/depth SUI/USDC', '/depth WAL/USDC'],
          },
          steps,
          followUps: ['/depth SUI/USDC', '/book SUI/USDC'],
        };
      }
      const mid = res.book.midPrice;
      const bids = res.book.bids.slice(0, 7);
      const asks = res.book.asks.slice(0, 7);
      const rowCount = Math.max(bids.length, asks.length);
      let bidCum = 0;
      let askCum = 0;
      let maxOffsetPct = 0;
      const ladder = Array.from({ length: rowCount }, (_, i) => {
        const b = bids[i];
        const a = asks[i];
        if (b) {
          bidCum += b.quantity;
          if (mid > 0) maxOffsetPct = Math.max(maxOffsetPct, Math.abs((mid - b.price) / mid) * 100);
        }
        if (a) {
          askCum += a.quantity;
          if (mid > 0) maxOffsetPct = Math.max(maxOffsetPct, Math.abs((a.price - mid) / mid) * 100);
        }
        return {
          bidBps: b && mid > 0 ? Math.round(((mid - b.price) / mid) * 10_000) : null,
          bidCum,
          askBps: a && mid > 0 ? Math.round(((a.price - mid) / mid) * 10_000) : null,
          askCum,
        };
      });
      const topNotionalQuote = (bids[0]?.notionalQuote ?? 0) + (asks[0]?.notionalQuote ?? 0);
      const totalNotionalQuote =
        bids.reduce((acc, b) => acc + b.notionalQuote, 0) +
        asks.reduce((acc, a) => acc + a.notionalQuote, 0);
      return {
        intent,
        card: {
          kind: 'orderbook_depth',
          provenance: res.live ? 'LIVE' : 'DEMO',
          poolName: intent.poolName,
          displayPair: intent.displayPair,
          midPrice: mid,
          spreadBps: res.book.spreadBps,
          imbalanceRatio: res.imbalanceRatio ?? 1,
          whaleWalls: res.whaleWalls ?? 0,
          levelCount: rowCount,
          coveragePct: maxOffsetPct,
          topNotionalQuote,
          totalNotionalQuote,
          ladder,
        },
        steps,
        followUps: [`/book ${intent.displayPair}`, '/price SUI'],
      };
    }

    // Prove tx receipt on Walrus Testnet (live GraphQL fetch + SHA-256 + Walrus upload)
    if (intent.kind === 'prove') {
      const tTx = startStep('tx', `Fetch tx receipt (${intent.network})`);
      let txRes = await inspectTxDigestDirect(intent.digest, intent.network);
      let usedNet = intent.network;
      if (txRes.report.status === 'NOT_FOUND') {
        const altNet: BotNetwork = intent.network === 'mainnet' ? 'testnet' : 'mainnet';
        const retry = await inspectTxDigestDirect(intent.digest, altNet);
        if (retry.report.status !== 'NOT_FOUND') {
          txRes = retry;
          usedNet = altNet;
        }
      }
      if (txRes.report.status === 'NOT_FOUND') {
        endStep('tx', tTx, 'error', 'Not found');
        return {
          intent,
          card: { kind: 'text', provenance: 'LIVE', text: `Transaction ${intent.digest} not found on Sui ${intent.network} or alternate network.` },
          steps,
          followUps: ['/help', '/foundation'],
        };
      }
      endStep('tx', tTx, 'done', `${txRes.report.status} (${usedNet})`);

      // Canonical key-sorted receipt (exact uploaded bytes are hashed)
      const canonical = JSON.stringify({
        digest: intent.digest,
        moveCalls: txRes.report.moveCalls,
        netGasSui: Number.isFinite(txRes.report.netGasSui) ? txRes.report.netGasSui : 0,
        network: usedNet,
        status: txRes.report.status,
        timestampIso: txRes.report.timestampIso ?? null,
      });
      const bytes = new TextEncoder().encode(canonical);
      const sha256 = sha256Hex(canonical);

      const tWal = startStep('walrus', 'Anchor SHA-256 receipt on Walrus Testnet');
      const up = await publishWalrusBlobDirect(bytes, 'application/json', 1);
      endStep('walrus', tWal, up.live && up.blobId ? 'done' : 'error', up.blobId ? up.blobId.slice(0, 10) : 'Upload unavailable');
      if (!up.live || !up.blobId) {
        return {
          intent,
          card: {
            kind: 'text',
            provenance: 'LOCAL',
            text: `Receipt hashed (${sha256.slice(0, 16)}…), but Walrus Testnet upload was unavailable: ${up.error ?? 'try again shortly'}.`,
          },
          steps,
          followUps: [`/tx ${intent.digest}`, '/help'],
        };
      }
      return {
        intent,
        card: {
          kind: 'walrus_proof',
          provenance: 'LIVE',
          action: 'prove',
          blobId: up.blobId,
          sha256,
          sizeBytes: bytes.byteLength,
          endEpoch: up.endEpoch,
          digest: intent.digest,
          network: usedNet,
        },
        steps,
        followUps: [`/walrus ${up.blobId}`],
      };
    }

    // Fetch & verify live Walrus Testnet blob
    if (intent.kind === 'walrus') {
      const tWal = startStep('walrus', 'Fetch & hash Walrus Testnet blob');
      const res = await fetchWalrusBlobDirect(intent.blobId);
      endStep('walrus', tWal, res.live ? 'done' : 'error', res.live ? `${res.sizeBytes ?? 0} B` : 'Not found');
      if (!res.live || !res.sha256) {
        return {
          intent,
          card: { kind: 'text', provenance: 'LIVE', text: `Walrus blob "${intent.blobId.slice(0, 16)}…" unavailable: ${res.error ?? 'not found on public aggregators'}.` },
          steps,
          followUps: ['/help'],
        };
      }
      return {
        intent,
        card: {
          kind: 'walrus_proof',
          provenance: 'LIVE',
          action: 'verify',
          blobId: intent.blobId,
          sha256: res.sha256,
          sizeBytes: res.sizeBytes ?? 0,
          operatorUrl: res.operatorUrl,
          preview: res.previewText?.slice(0, 120),
        },
        steps,
        followUps: ['/foundation', '/check LOFI'],
      };
    }

    // Orderbook snapshot
    if (intent.kind === 'book') {
      const t0 = startStep('book', `Load DeepBook v3 ${intent.displayPair}`);
      const res = await fetchDeepBookDirect(intent.poolName, 'mainnet');
      endStep('book', t0, res.live && res.book ? 'done' : 'error', res.book ? `${res.book.spreadBps.toFixed(1)} bps` : 'Unavailable');
      if (!res.book) {
        return {
          intent,
          card: {
            kind: 'text',
            provenance: 'LIVE',
            text: `DeepBook pool ${intent.displayPair} returned no live book (${res.error ?? 'try SUI/USDC or WAL/USDC'}).`,
            suggestions: ['/book SUI/USDC', '/book WAL/USDC', '/book DEEP/USDC'],
          },
          steps,
          followUps: ['/book SUI/USDC', '/book WAL/USDC'],
        };
      }
      return {
        intent,
        card: {
          kind: 'orderbook_snapshot',
          provenance: res.live ? 'LIVE' : 'DEMO',
          poolName: intent.poolName,
          displayPair: intent.displayPair,
          midPrice: res.book.midPrice,
          spreadBps: res.book.spreadBps,
          bids: res.book.bids.slice(0, 4).map((b) => ({ price: b.price, size: b.quantity })),
          asks: res.book.asks.slice(0, 4).map((a) => ({ price: a.price, size: a.quantity })),
          imbalanceRatio: res.imbalanceRatio ?? 1,
        },
        steps,
        followUps: ['/book WAL/USDC', '/price SUI'],
      };
    }

    // Multi-DEX route comparison
    if (intent.kind === 'swap') {
      const tResolve = startStep('resolve', `Resolve ${intent.fromSymbol} → ${intent.toSymbol}`);
      const [fromTok, toTok] = await Promise.all([
        resolveDexToken(intent.fromSymbol, options?.signal),
        resolveDexToken(intent.toSymbol, options?.signal),
      ]);
      if (!fromTok || !toTok) {
        endStep('resolve', tResolve, 'error', 'Unknown token');
        return {
          intent,
          card: {
            kind: 'text',
            provenance: 'LIVE',
            text: `Couldn't resolve ${!fromTok ? intent.fromSymbol : intent.toSymbol} on Sui. Try a known ticker or paste its 0x coinType.`,
          },
          steps,
          followUps: ['/swap 10 SUI to LOFI', '/swap 10 SUI to WAL'],
        };
      }
      endStep('resolve', tResolve, 'done', `${fromTok.symbol} → ${toTok.symbol}`);

      const tRoute = startStep('route', 'Quote Cetus, Aftermath, Turbos, Bluefin & FlowX');
      const res = await fetchMultiDexDirect({
        from: fromTok,
        to: toTok,
        amountIn: intent.amount,
        signal: options?.signal,
      });
      const okQuotes = res.quotes.filter((q) => q.ok && q.amountOut > 0);
      endStep('route', tRoute, okQuotes.length > 0 ? 'done' : 'error', res.bestVenue ?? 'No quote');
      if (okQuotes.length === 0) {
        return {
          intent,
          card: {
            kind: 'text',
            provenance: 'LIVE',
            text: `No DEX returned a live quote for ${intent.amount} ${fromTok.symbol} → ${toTok.symbol}.`,
          },
          steps,
          followUps: ['/swap 10 SUI to LOFI', `/check ${toTok.symbol}`],
        };
      }
      return {
        intent,
        card: {
          kind: 'multi_dex_route',
          provenance: 'LIVE',
          amountIn: intent.amount,
          fromSymbol: fromTok.symbol,
          toSymbol: toTok.symbol,
          toCoinType: toTok.coinType,
          bestVenue: res.bestVenue ?? okQuotes[0]!.venueLabel,
          bestOut: res.bestAmountOut,
          savingsPct: res.spreadSavingsPct,
          quotes: res.quotes.map((q) => ({ venue: q.venueLabel, ok: q.ok, out: q.amountOut, err: q.error })),
          result: res,
        },
        steps,
        followUps: [`/check ${toTok.symbol}`, `/compare ${fromTok.symbol} vs ${toTok.symbol}`],
      };
    }

    // Side-by-side token comparison
    if (intent.kind === 'compare') {
      const t0 = startStep('cmp', `Compare ${intent.left} vs ${intent.right}`);
      const fetchRow = async (q: string): Promise<CompareTokenRow> => {
        const tok = await resolveDexToken(q, options?.signal);
        if (!tok) return { query: q, symbol: q, found: false, priceUsd: null, liquidityUsd: null, volume24hUsd: null, fdvUsd: null, poolCount: 0 };
        const m = await fetchDexScreenerTokenDirect(tok.coinType, { signal: options?.signal });
        return {
          query: q,
          symbol: tok.symbol,
          found: Boolean(m?.found),
          priceUsd: m?.found ? m.priceUsd : null,
          liquidityUsd: m?.found ? m.totalLiquidityUsd : null,
          volume24hUsd: m?.found ? m.totalVolume24hUsd : null,
          fdvUsd: m?.found ? m.fdvUsd : null,
          poolCount: m?.pools.length ?? 0,
          coinType: tok.coinType,
        };
      };
      const [left, right] = await Promise.all([fetchRow(intent.left), fetchRow(intent.right)]);
      endStep('cmp', t0, 'done', `${formatUsdCompact(left.liquidityUsd ?? 0)} vs ${formatUsdCompact(right.liquidityUsd ?? 0)}`);
      return {
        intent,
        card: { kind: 'token_compare', provenance: 'LIVE', left, right },
        steps,
        followUps: [`/check ${left.symbol}`, `/check ${right.symbol}`, `/swap 10 SUI to ${left.symbol}`],
      };
    }

    if (intent.kind === 'holders') {
      const t0 = startStep('holders', `Sample holders & LP (${intent.target})`);
      const tok = await resolveDexToken(intent.target, options?.signal);
      const coinType = tok?.coinType ?? (intent.target.includes('::') ? intent.target : null);
      if (!coinType) {
        endStep('holders', t0, 'error', 'Not found');
        return {
          intent,
          card: {
            kind: 'text',
            provenance: 'LIVE',
            text: `No Sui coin found for "${intent.target}". Paste a full 0x...::module::COIN address instead of guessing.`,
          },
          steps,
          followUps: ['/holders LOFI', '/check LOFI'],
        };
      }
      const knownTok = findKnownToken(coinType);
      const liveMeta = knownTok ? null : await getCoinMetadataLive(coinType, intent.network).catch(() => null);
      const verifiedMeta =
        liveMeta &&
        (liveMeta.resolvedFrom === 'graphql_live' || liveMeta.resolvedFrom === 'seed') &&
        Number.isInteger(liveMeta.decimals) &&
        liveMeta.decimals >= 0 &&
        liveMeta.decimals <= 18
          ? liveMeta
          : null;
      const resolvedDecimals = knownTok?.decimals ?? verifiedMeta?.decimals ?? null;
      if (resolvedDecimals === null) {
        endStep('holders', t0, 'error', 'Metadata unavailable');
        return {
          intent,
          card: {
            kind: 'text',
            provenance: 'LIVE',
            text: `Live on-chain coin metadata (decimals) could not be verified for ${coinType} on ${intent.network}. Refusing to guess 9 decimals — retry when Sui GraphQL responds.`,
          },
          steps,
          followUps: [`/check ${coinType}`, `/bytecode ${coinType}`],
        };
      }
      const displaySymbol = knownTok?.symbol ?? verifiedMeta?.symbol ?? tok?.symbol ?? 'COIN';
      const report = await inspectHoldersAndLpDirect({
        coinType,
        decimals: resolvedDecimals,
        network: intent.network,
      });
      endStep('holders', t0, report.live ? 'done' : 'error', `${report.sampledNonZeroHolders} sampled`);
      return {
        intent,
        card: { kind: 'holders_report', provenance: report.live ? 'LIVE' : 'DEMO', symbol: displaySymbol, report },
        steps,
        followUps: [`/check ${knownTok?.symbol ?? coinType}`, `/bytecode ${coinType}`],
      };
    }

    if (intent.kind === 'bytecode') {
      const t0 = startStep('bytecode', `Inspect Move ABI (${intent.network})`);
      const tok = await resolveDexToken(intent.target, options?.signal);
      const pkg = (tok?.coinType ?? intent.target).split('::')[0]!;
      const report = await inspectMoveBytecodeLive(pkg, intent.network);
      endStep('bytecode', t0, report.live ? 'done' : 'error', `${report.modules.length} module(s)`);
      return {
        intent,
        card: { kind: 'bytecode_report', provenance: report.live ? 'LIVE' : 'DEMO', report },
        steps,
        followUps: [`/upgradecap ${pkg}`, `/check ${pkg}`],
      };
    }

    if (intent.kind === 'upgradecap') {
      const t0 = startStep('upgrade', `Verify UpgradeCap (${intent.network})`);
      const tok = await resolveDexToken(intent.target, options?.signal);
      const pkg = (tok?.coinType ?? intent.target).split('::')[0]!;
      const report = await inspectUpgradeCapAndVersionsLive(pkg, intent.network);
      endStep('upgrade', t0, report.live ? 'done' : 'error', report.status);
      return {
        intent,
        card: { kind: 'upgradecap_report', provenance: report.live ? 'LIVE' : 'DEMO', report },
        steps,
        followUps: [`/bytecode ${pkg}`, `/check ${pkg}`],
      };
    }

    if (intent.kind === 'suins') {
      const t0 = startStep('suins', `Resolve "${intent.query}" via Sui GraphQL`);
      const q = intent.query.trim();
      let domain: string | null = null;
      let address: string | null = null;
      if (isSuinsName(q)) {
        domain = q.toLowerCase();
        address = await resolveSuinsForward(domain, intent.network);
      } else {
        address = q;
        domain = await resolveSuinsReverse(q, intent.network);
      }
      endStep('suins', t0, address || domain ? 'done' : 'error', domain ?? address ?? 'Not found');
      return {
        intent,
        card: {
          kind: 'suins_result',
          provenance: 'LIVE',
          network: intent.network,
          domain,
          address,
          query: q,
        },
        steps,
        followUps: address ? [`/rent ${address}`, `/check ${address}`] : ['/suins lofi.sui'],
      };
    }

    if (intent.kind === 'donate') {
      return {
        intent,
        card: {
          kind: 'water_donate_ready',
          provenance: 'LOCAL',
          amount: intent.amount,
          symbol: intent.symbol,
          treasury: LOFI_FOUNDATION_TREASURY,
        },
        steps: [{ id: 'don', label: 'Stage clean-water PTB', state: 'done', detail: `${intent.amount} ${intent.symbol}`, durationMs: 1 }],
        followUps: ['/foundation', '/check LOFI'],
      };
    }

    // Rent refund wallet scan
    if (intent.kind === 'rent') {
      const t0 = startStep('rent', `Scan wallet rebates on ${intent.network}`);
      const [rebateRes, permRes] = await Promise.all([
        scanWalletRebatesDirect(intent.address, intent.network),
        scanWalletHotCapsDirect(intent.address, intent.network).catch(() => null),
      ]);
      endStep('rent', t0, rebateRes.live ? 'done' : 'error', `${rebateRes.report.reclaimableRebateSui.toFixed(5)} SUI`);
      return {
        intent,
        card: {
          kind: 'wallet_audit',
          provenance: rebateRes.live ? 'LIVE' : 'DEMO',
          network: intent.network,
          address: intent.address,
          isExample: intent.isExample,
          reclaimableSui: rebateRes.report.reclaimableRebateSui,
          emptyCoinCount: rebateRes.report.zeroBalanceCoins.length,
          duplicateGroups: rebateRes.report.fragmentedCoins.length,
          protectedCount: rebateRes.report.protectedObjects.length,
          hotCapCount: permRes?.report.hotCaps.length ?? 0,
          sampledObjects: rebateRes.report.totalObjectsSampled,
          rebate: rebateRes.report,
          permissions: permRes?.report ?? null,
        },
        steps,
        followUps: ['/foundation', '/check LOFI'],
      };
    }

    // Default: Coin / Move Package / Hex Wallet check
    const clsTarget = classifyUniversalInput(intent.target);
    let resolvedTarget = intent.target;
    let useNet: BotNetwork = intent.network;

    if (clsTarget !== 'coin_type' && clsTarget !== 'hex_id') {
      useNet = 'mainnet';
      const tFind = startStep('find', `Search Sui pools for "${intent.target}"`);
      const known = findKnownToken(intent.target);
      if (known) {
        resolvedTarget = known.coinType;
        endStep('find', tFind, 'done', known.symbol);
      } else {
        const hits = await searchDexScreenerDirect(intent.target.replace(/^\$/, ''), { signal: options?.signal });
        if (hits.length === 0) {
          endStep('find', tFind, 'error', 'No pool');
          return {
            intent,
            card: { kind: 'text', provenance: 'LIVE', text: `No Sui coin or pool found for "${intent.target}". Paste a full 0x...::module::SYMBOL address.` },
            steps,
            followUps: ['/check LOFI', '/check BLUB', '/help'],
          };
        }
        resolvedTarget = hits[0]!.baseAddress;
        endStep('find', tFind, 'done', `${hits[0]!.baseSymbol} (${formatUsdCompact(hits[0]!.liquidityUsd)})`);
      }
    }

    const tScan = startStep('scan', `Inspect contract & liquidity on ${useNet}`);
    const auth = verifyContractAuthenticity(resolvedTarget);
    const [initialScan, marketHit] = await Promise.all([
      runDeepCoinScanDirect(resolvedTarget, useNet),
      resolvedTarget.includes('::')
        ? fetchDexScreenerTokenDirect(resolvedTarget, { signal: options?.signal })
        : Promise.resolve(null),
    ]);
    let scanRes = initialScan;

    // Auto-switch Testnet -> Mainnet if coin is actually on Mainnet
    if (!intent.explicitNet && useNet === 'testnet' && (marketHit?.found || scanRes.report.packageInfo.moduleCount === 0)) {
      useNet = 'mainnet';
      scanRes = await runDeepCoinScanDirect(resolvedTarget, 'mainnet');
    }

    // If bare hex has 0 Move modules, run wallet rebate & hot-cap audit instead!
    if (clsTarget === 'hex_id' && scanRes.report.packageInfo.moduleCount === 0) {
      endStep('scan', tScan, 'done', 'Wallet detected');
      const tWallet = startStep('wallet', `Scan wallet coins & admin keys (${useNet})`);
      const [rebateRes, permRes] = await Promise.all([
        scanWalletRebatesDirect(resolvedTarget, useNet),
        scanWalletHotCapsDirect(resolvedTarget, useNet).catch(() => null),
      ]);
      endStep('wallet', tWallet, rebateRes.live ? 'done' : 'error', `${rebateRes.report.reclaimableRebateSui.toFixed(5)} SUI`);
      return {
        intent,
        card: {
          kind: 'wallet_audit',
          provenance: rebateRes.live ? 'LIVE' : 'DEMO',
          network: useNet,
          address: resolvedTarget,
          isExample: false,
          reclaimableSui: rebateRes.report.reclaimableRebateSui,
          emptyCoinCount: rebateRes.report.zeroBalanceCoins.length,
          duplicateGroups: rebateRes.report.fragmentedCoins.length,
          protectedCount: rebateRes.report.protectedObjects.length,
          hotCapCount: permRes?.report.hotCaps.length ?? 0,
          sampledObjects: rebateRes.report.totalObjectsSampled,
          rebate: rebateRes.report,
          permissions: permRes?.report ?? null,
        },
        steps,
        followUps: [`/rent ${resolvedTarget}`, '/check LOFI'],
      };
    }

    const rep = scanRes.report;
    const market = marketHit ?? (rep.coinType ? await fetchDexScreenerTokenDirect(rep.coinType, { signal: options?.signal }) : null);
    const tCap = rep.capOwnership.find((c) => c.capType === 'TreasuryCap');
    const dCap = rep.capOwnership.find((c) => c.capType === 'DenyCap' || c.capType === 'DenyCapV2');
    const hasRisk = auth.status === 'impersonator_suspect' || rep.honeypot.verdict === 'HONEYPOT_RISK' || Boolean(dCap && dCap.ownerKind !== 'Immutable');
    const label = rep.metadata
      ? dedupeLabel(rep.metadata.symbol, rep.metadata.name)
      : market?.found
        ? dedupeLabel(market.symbol, market.name)
        : `Move Package (${rep.packageInfo.moduleCount} modules)`;
    const symbol = (rep.metadata?.symbol || market?.symbol || 'COIN').toUpperCase();
    const status: 'verified' | 'caution' | 'risk' = hasRisk
      ? 'risk'
      : auth.status === 'verified_official' || rep.honeypot.verdict === 'TRADEABLE'
        ? 'verified'
        : 'caution';
    const authLabel =
      auth.status === 'verified_official'
        ? `Official ${auth.protocolName} contract`
        : auth.status === 'impersonator_suspect'
          ? 'Impersonator warning'
          : 'Unlisted contract';
    const supplyLine = !rep.coinType
      ? 'Move package (no coin supply)'
      : !rep.capQueryOk
        ? 'Supply lock unverified'
        : !tCap
          ? 'No top-level TreasuryCap (verify wrapped supply)'
          : tCap.ownerKind === 'Immutable' || tCap.wrappedImmutableBurnOnly
            ? 'Fixed supply (mint locked)'
            : `Mintable (${tCap.ownerKind})`;
    const freezeLine = !dCap || dCap.ownerKind === 'Immutable' ? 'No freeze authority' : `Active ${dCap.capType}`;
    const exitLine = rep.honeypot.tested
      ? `${rep.honeypot.verdict === 'TRADEABLE' ? 'Tradeable' : rep.honeypot.verdict.replace('_', ' ')} · ${rep.honeypot.retentionPct}% exit`
      : 'No live swap route';

    endStep('scan', tScan, scanRes.live ? 'done' : 'error', authLabel);

    return {
      intent,
      card: {
        kind: 'coin_verdict',
        provenance: scanRes.live ? 'LIVE' : 'DEMO',
        network: useNet,
        target: rep.coinType ?? resolvedTarget,
        label,
        symbol,
        status,
        authLabel,
        supplyLine,
        freezeLine,
        exitLine,
        priceUsd: market?.found ? market.priceUsd : null,
        liquidityUsd: market?.found ? market.totalLiquidityUsd : null,
        volume24hUsd: market?.found ? market.totalVolume24hUsd : null,
        poolCount: market?.pools.length ?? 0,
        report: rep,
        market,
      },
      steps,
      followUps: [`/swap 10 SUI to ${symbol}`, `/compare ${symbol} vs SUI`, `/squad ${symbol}`],
    };
  })();

  const promised: Promise<BotExecutionResult> = run.then((out) => ({ ...out, requestId }));
  if (!options?.forceRefresh) inFlight.set(cacheKey, promised);
  try {
    const out = await promised;
    const shouldCache =
      out.card.kind !== 'text' &&
      out.card.provenance !== 'DEMO' &&
      !out.steps.some((s) => s.state === 'error');
    if (shouldCache) {
      resultCache.set(cacheKey, { at: Date.now(), result: out });
    }
    return out;
  } finally {
    inFlight.delete(cacheKey);
  }
}
