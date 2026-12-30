import { SUI_COIN_TYPE } from '@lofi-citadel/shared-types';
import type { SuiNetwork } from '../clients/dualNetwork.js';
import { getCoinMetadataLive } from '../transport/coinMetadataRegistry.js';
import { sharedSuiTransport } from '../transport/suiTransportPool.js';
import {
  fetchMultiDexRoutesLive,
  fromRawUnits,
  toRawUnits,
} from './multiDexRouter.js';
import {
  inspectUpgradeCapAndVersionsLive,
  type UpgradeCapInspection,
} from '../forensics/upgradeCapInspector.js';
import {
  inspectMoveBytecodeLive,
  type MoveBytecodeAuditReport,
} from '../forensics/moveBytecodeInspector.js';

/**
 * AEGIS Deep Coin & Contract Security Engine v2 (`deepCoinSecurity.ts`).
 *
 * Goes far beyond generic "score checkers" by pulling **100% REAL on-chain Sui GraphQL
 * proof + real Mainnet round-trip DEX simulation** (zero API keys):
 *   - Real `TreasuryCap<T>` owner verification (`Immutable` / `Deleted` / `Shared` / `AddressOwner`)
 *   - Real `DenyCap<T>` & `DenyCapV2<T>` freeze/global-pause owner lookup
 *   - Real `CoinMetadata<T>` (`supply`, `decimals`, `name`, `symbol`, `iconUrl`, `description`)
 *   - Real `package.version` upgrade tracker + deployer wallet & publish timestamp
 *   - Real Move AST checks: `public(package) entry` trap, OTW `DROP` check, dangerous entry functions
 *     (`mint`, `freeze`, `deny`, `pause`, `drain`, `withdraw_all`, `blacklist`, `set_fee`, `upgrade`)
 *   - Real Mainnet **Round-Trip Honeypot Simulator** (`10 SUI → TOKEN → SUI`) via Cetus v3 + Aftermath SOR
 *     computing exact Round-Trip Retention `%`, hidden tax/slippage, and sellability verdict
 *   - De.Fi-style **Wallet Hot-Cap & Hygiene Scanner** hunting `UpgradeCap`, `TreasuryCap`,
 *     `DenyCap`, `AdminCap`, `MintCap`, and `Publisher` sitting inside hot EOA wallets
 */

async function gql<T>(
  network: SuiNetwork,
  query: string,
  variables: Record<string, unknown>,
  timeoutMs = 8000,
): Promise<T> {
  const res = await sharedSuiTransport.graphql<T>(network, query, variables, {
    timeoutMs,
    maxRetries: 1,
  });
  return res.data;
}

// Strictly pin verified burn-only wrapper types by normalized original package ID (never trust arbitrary type names!).
const VERIFIED_BURN_ONLY_WRAPPER_TYPES = new Set<string>([
  '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::protected_treasury::protectedtreasury',
]);

function isVerifiedBurnOnlyWrapperType(rawType: string): boolean {
  const parts = rawType.trim().split('<')[0]!.split('::');
  if (parts.length !== 3) return false;
  const hex = parts[0]!.replace(/^0x/i, '').toLowerCase();
  if (!/^[0-9a-f]{1,64}$/.test(hex)) return false;
  const norm = `0x${hex.padStart(64, '0')}::${parts[1]!.toLowerCase()}::${parts[2]!.toLowerCase()}`;
  return VERIFIED_BURN_ONLY_WRAPPER_TYPES.has(norm);
}

export type SecurityCheckStatus = 'pass' | 'warn' | 'fail' | 'info';

export interface DeepSecurityCheck {
  readonly id: string;
  readonly category: 'supply' | 'freeze' | 'upgrade' | 'code' | 'honeypot' | 'metadata' | 'distribution';
  readonly title: string;
  readonly status: SecurityCheckStatus;
  readonly scoreDelta: number;
  readonly evidence: string;
  readonly explanation: string;
}

export interface CapOwnershipRecord {
  readonly capType: 'TreasuryCap' | 'DenyCap' | 'DenyCapV2';
  readonly objectId: string;
  readonly ownerKind: 'Immutable' | 'Shared' | 'AddressOwner' | 'ObjectOwner' | 'Unknown';
  readonly ownerAddress?: string;
  /** True when an ObjectOwner parent is verified on-chain as an immutable/burn-only wrapper (e.g. DEEP ProtectedTreasury). */
  readonly wrappedImmutableBurnOnly?: boolean;
  readonly wrapperType?: string;
}

export interface HoneypotRoundTripResult {
  readonly tested: boolean;
  readonly sellable: boolean;
  readonly verdict: 'TRADEABLE' | 'HIGH_SLIPPAGE' | 'HONEYPOT_RISK' | 'UNQUOTED';
  readonly suiIn: number;
  readonly tokensBought: number;
  readonly suiBack: number;
  readonly retentionPct: number;
  readonly buyVenue: string;
  readonly sellVenue: string;
  readonly crossDeltaPct: number;
  readonly note: string;
  readonly executionLayer?: 'QUOTE_ONLY' | 'VALIDATOR_DRYRUN_PASS' | 'VALIDATOR_DRYRUN_BLOCKED';
  readonly executionLayerNote?: string;
}

export interface DeepCoinSecurityReport {
  readonly live: boolean;
  readonly network: SuiNetwork;
  readonly targetInput: string;
  readonly packageId: string;
  readonly coinType: string | null;
  readonly score: number;
  readonly grade: 'A+' | 'A' | 'B' | 'C' | 'D' | 'F' | 'N/A';
  readonly riskVerdict: 'SAFE' | 'LOW_RISK' | 'CAUTION' | 'HIGH_RISK' | 'CRITICAL';
  readonly metadata: {
    name: string;
    symbol: string;
    decimals: number;
    description: string;
    iconUrl: string;
    supplyRaw: string;
    supplyFormatted: number;
  } | null;
  readonly packageInfo: {
    version: number;
    moduleCount: number;
    moduleNames: string[];
    deployerAddress: string | null;
    deployTimestamp: string | null;
    deployAgeDays: number | null;
    deployTxDigest: string | null;
    dangerousFunctions: string[];
    packageEntryTraps: string[];
    otwValid: boolean | null;
  };
  readonly capQueryOk: boolean;
  readonly isRegulated: boolean;
  readonly capOwnership: CapOwnershipRecord[];
  readonly upgradeCap?: UpgradeCapInspection;
  readonly bytecodeAudit?: MoveBytecodeAuditReport;
  readonly honeypot: HoneypotRoundTripResult;
  readonly checks: DeepSecurityCheck[];
  readonly scannedAtMs: number;
  readonly latencyMs: number;
}

export interface HotCapFinding {
  readonly objectId: string;
  readonly capKind:
    | 'UpgradeCap'
    | 'TreasuryCap'
    | 'DenyCap'
    | 'AdminCap'
    | 'OwnerCap'
    | 'GuardianCap'
    | 'AgentCap'
    | 'KioskOwnerCap'
    | 'MintCap'
    | 'Publisher';
  readonly fullType: string;
  readonly severity: 'critical' | 'high' | 'medium' | 'info';
  readonly recommendation: string;
}

export interface WalletHygieneReport {
  readonly live: boolean;
  readonly network: SuiNetwork;
  readonly address: string;
  readonly totalObjectsSampled: number;
  readonly coinTypesHeld: Array<{ coinType: string; symbol: string; totalBalance: string; flaggedBait: boolean; flagReason?: string }>;
  readonly hotCaps: HotCapFinding[];
  readonly riskScore: number;
  readonly grade: 'A+' | 'A' | 'B' | 'C' | 'D' | 'F' | 'N/A';
  readonly summary: string;
  readonly scannedAtMs: number;
}

const DANGEROUS_FN_RE =
  /^(mint|force_mint|burn_from|freeze|deny|blacklist|pause|global_pause|drain|withdraw_all|emergency_withdraw|rug|sweep_all|set_tax|set_fee|set_admin|transfer_admin|change_owner|upgrade)$/i;

function hasHomoglyphOrNfkcMismatch(text: string): boolean {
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
const BAIT_WORDS_RE = /(airdrop|voucher|claim\s*now|free\s*sui|reward\s*box|bonus\s*token|\.xyz|\.top|\.vip)/i;

function gradeFromScore(score: number): 'A+' | 'A' | 'B' | 'C' | 'D' | 'F' {
  if (score >= 95) return 'A+';
  if (score >= 85) return 'A';
  if (score >= 70) return 'B';
  if (score >= 55) return 'C';
  if (score >= 40) return 'D';
  return 'F';
}

function verdictFromScore(score: number): DeepCoinSecurityReport['riskVerdict'] {
  if (score >= 90) return 'SAFE';
  if (score >= 78) return 'LOW_RISK';
  if (score >= 60) return 'CAUTION';
  if (score >= 40) return 'HIGH_RISK';
  return 'CRITICAL';
}

function parseCapOwner(rawOwner: unknown): { ownerKind: CapOwnershipRecord['ownerKind']; ownerAddress?: string } {
  const o = (rawOwner ?? {}) as { __typename?: string; address?: { address?: string } };
  if (o.__typename === 'Immutable') return { ownerKind: 'Immutable' };
  if (o.__typename === 'Shared') return { ownerKind: 'Shared' };
  if (o.__typename === 'AddressOwner') return { ownerKind: 'AddressOwner', ownerAddress: o.address?.address };
  if (o.__typename === 'ObjectOwner') return { ownerKind: 'ObjectOwner', ownerAddress: o.address?.address };
  return { ownerKind: 'Unknown' };
}

/**
 * Pure scoring engine for Deep Coin checks (unit-testable with any real or synthetic fixture).
 */
export function evaluateDeepSecurityChecks(input: {
  coinType: string | null;
  metadata: DeepCoinSecurityReport['metadata'];
  packageVersion: number;
  deployAgeDays?: number | null;
  moduleNames: string[];
  structNames: string[];
  dangerousFunctions: string[];
  packageEntryTraps: string[];
  otwValid: boolean | null;
  capQueryOk?: boolean;
  capOwnership: CapOwnershipRecord[];
  honeypot: HoneypotRoundTripResult;
}): { score: number; grade: DeepCoinSecurityReport['grade']; riskVerdict: DeepCoinSecurityReport['riskVerdict']; checks: DeepSecurityCheck[] } {
  const checks: DeepSecurityCheck[] = [];
  let score = 100;
  const capQueryOk = input.capQueryOk !== false;

  // 1. TreasuryCap real ownership proof
  const tCaps = input.capOwnership.filter((c) => c.capType === 'TreasuryCap');
  if (input.coinType) {
    if (!capQueryOk) {
      score -= 8;
      checks.push({
        id: 'treasury-cap',
        category: 'supply',
        title: 'Supply Mint Authority (TreasuryCap)',
        status: 'warn',
        scoreDelta: -8,
        evidence: 'GraphQL cap ownership query did not complete — unverified.',
        explanation: 'Could not confirm TreasuryCap owner live; retry scan before trusting fixed supply.',
      });
    } else if (tCaps.length === 0) {
      // Do NOT certify "Fixed supply" PASS purely from empty top-level query (wrapped caps live inside structs!).
      score -= 6;
      checks.push({
        id: 'treasury-cap',
        category: 'supply',
        title: 'Supply Mint Authority (TreasuryCap)',
        status: 'warn',
        scoreDelta: -6,
        evidence: 'No top-level TreasuryCap found — may be burned OR wrapped inside a custom contract.',
        explanation: 'Verify bytecode for wrapped TreasuryCap structs before assuming fixed supply.',
      });
    } else if (tCaps.every((c) => c.ownerKind === 'Immutable' || c.wrappedImmutableBurnOnly === true)) {
      const wrapped = tCaps.find((c) => c.wrappedImmutableBurnOnly);
      checks.push({
        id: 'treasury-cap',
        category: 'supply',
        title: 'Supply Mint Authority (TreasuryCap)',
        status: 'pass',
        scoreDelta: 0,
        evidence: wrapped
          ? `TreasuryCap ${wrapped.objectId.slice(0, 10)}… locked inside immutable burn-only wrapper ${wrapped.ownerAddress?.slice(0, 10) ?? ''}…${wrapped.wrapperType ? ` (${wrapped.wrapperType.split('::').slice(-1)[0]})` : ''}.`
          : `TreasuryCap ${tCaps[0]!.objectId.slice(0, 10)}… is IMMUTABLE on-chain.`,
        explanation: wrapped
          ? 'Fixed supply — TreasuryCap is wrapped inside an immutable/burn-only vault and cannot mint extra tokens.'
          : 'Best-in-class supply lock: permanently frozen on Sui.',
      });
    } else if (tCaps.some((c) => c.ownerKind === 'Shared')) {
      score -= 35;
      checks.push({
        id: 'treasury-cap',
        category: 'supply',
        title: 'Supply Mint Authority (TreasuryCap)',
        status: 'fail',
        scoreDelta: -35,
        evidence: `TreasuryCap is SHARED (${tCaps[0]!.objectId.slice(0, 10)}…).`,
        explanation: 'Critical risk: shared TreasuryCap can be passed into mint functions if guards fail.',
      });
    } else {
      score -= 22;
      checks.push({
        id: 'treasury-cap',
        category: 'supply',
        title: 'Supply Mint Authority (TreasuryCap)',
        status: 'warn',
        scoreDelta: -22,
        evidence: `Held by ${tCaps[0]!.ownerKind} ${tCaps[0]!.ownerAddress?.slice(0, 10) ?? ''}…`,
        explanation: 'Holder can mint additional supply unless governed by a timelock or burned.',
      });
    }
  }

  // 2. DenyCap & DenyCapV2 (freeze / global pause)
  const denyCaps = input.capOwnership.filter((c) => c.capType === 'DenyCap' || c.capType === 'DenyCapV2');
  if (input.coinType) {
    if (!capQueryOk) {
      checks.push({
        id: 'deny-cap',
        category: 'freeze',
        title: 'Wallet Freeze / Global Pause (DenyCap)',
        status: 'warn',
        scoreDelta: 0,
        evidence: 'GraphQL DenyCap lookup did not complete — unverified.',
        explanation: 'Retry scan on a live Sui GraphQL node to verify freeze status.',
      });
    } else if (denyCaps.length === 0) {
      checks.push({
        id: 'deny-cap',
        category: 'freeze',
        title: 'Wallet Freeze / Global Pause (DenyCap)',
        status: 'pass',
        scoreDelta: 0,
        evidence: 'Zero DenyCap / DenyCapV2 objects exist for this coin.',
        explanation: 'No entity can freeze your wallet balance or pause transfers globally.',
      });
    } else if (denyCaps.every((c) => c.ownerKind === 'Immutable')) {
      checks.push({
        id: 'deny-cap',
        category: 'freeze',
        title: 'Wallet Freeze / Global Pause (DenyCap)',
        status: 'pass',
        scoreDelta: 0,
        evidence: `DenyCap ${denyCaps[0]!.objectId.slice(0, 10)}… is IMMUTABLE.`,
        explanation: 'Freeze authority is permanently neutralized.',
      });
    } else {
      const isV2 = denyCaps.some((c) => c.capType === 'DenyCapV2');
      score -= isV2 ? 32 : 26;
      checks.push({
        id: 'deny-cap',
        category: 'freeze',
        title: isV2 ? 'DenyCapV2 Global Pause Authority' : 'DenyCap Wallet Freeze Authority',
        status: 'fail',
        scoreDelta: isV2 ? -32 : -26,
        evidence: `${denyCaps[0]!.capType} active (${denyCaps[0]!.ownerKind} ${denyCaps[0]!.ownerAddress?.slice(0, 10) ?? ''}…)`,
        explanation: isV2
          ? 'Owner can freeze specific addresses OR globally pause all trading.'
          : 'Owner can blacklist/freeze wallets from transferring this coin.',
      });
    }
  }

  // 3. UpgradeCap / Package Version
  const hasUpgradeStruct = input.structNames.some((s) => s.includes('UpgradeCap'));
  if (!Number.isInteger(input.packageVersion) || input.packageVersion <= 0) {
    checks.push({
      id: 'pkg-version',
      category: 'upgrade',
      title: 'Package Upgrade History',
      status: 'warn',
      scoreDelta: 0,
      evidence: 'Package version unavailable from RPC response.',
      explanation: 'Could not verify whether this package has been upgraded since launch.',
    });
  } else if (input.packageVersion > 1) {
    score -= 10;
    checks.push({
      id: 'pkg-version',
      category: 'upgrade',
      title: 'Package Upgrade History',
      status: 'warn',
      scoreDelta: -10,
      evidence: `On-chain package version = v${input.packageVersion} (upgraded previously).`,
      explanation: 'Upgraded contracts have active logic evolution; verify latest version & audits.',
    });
  } else {
    checks.push({
      id: 'pkg-version',
      category: 'upgrade',
      title: 'Package Upgrade History',
      status: 'pass',
      scoreDelta: 0,
      evidence: 'v1 original immutable publication.',
      explanation: 'No post-launch logic swaps detected at this package ID.',
    });
  }
  if (hasUpgradeStruct) {
    score -= 8;
    checks.push({
      id: 'upgrade-cap-struct',
      category: 'upgrade',
      title: 'UpgradeCap Referenced in Module',
      status: 'warn',
      scoreDelta: -8,
      evidence: 'Module structs reference UpgradeCap.',
      explanation: 'Confirm UpgradeCap is held by a multisig, timelock, or made immutable.',
    });
  }

  // 3b. Package Deploy Age (fresh-launch rug heuristic)
  if (typeof input.deployAgeDays === 'number' && Number.isFinite(input.deployAgeDays)) {
    if (input.deployAgeDays < 1) {
      score -= 12;
      checks.push({
        id: 'deploy-age',
        category: 'distribution',
        title: 'Contract Launch Age',
        status: 'fail',
        scoreDelta: -12,
        evidence: `Deployed ${Math.max(0, Math.round(input.deployAgeDays * 24))} hour(s) ago.`,
        explanation: 'Brand-new contracts (<24h) carry elevated rug & exploit risk.',
      });
    } else if (input.deployAgeDays < 7) {
      score -= 6;
      checks.push({
        id: 'deploy-age',
        category: 'distribution',
        title: 'Contract Launch Age',
        status: 'warn',
        scoreDelta: -6,
        evidence: `Deployed ${Math.floor(input.deployAgeDays)} day(s) ago.`,
        explanation: 'Less than a week live on-chain — size positions conservatively.',
      });
    } else {
      checks.push({
        id: 'deploy-age',
        category: 'distribution',
        title: 'Contract Launch Age',
        status: 'pass',
        scoreDelta: 0,
        evidence: `Battle-tested for ${Math.floor(input.deployAgeDays)} day(s) on-chain.`,
        explanation: 'Longer live history reduces instant-launch rug probability.',
      });
    }
  }

  // 4. `public(package) entry` anti-pattern check
  if (input.packageEntryTraps.length > 0) {
    score -= 18;
    checks.push({
      id: 'pkg-entry-trap',
      category: 'code',
      title: 'public(package) entry Visibility Trap',
      status: 'fail',
      scoreDelta: -18,
      evidence: `Exposed: ${input.packageEntryTraps.slice(0, 4).join(', ')}`,
      explanation: 'In Sui Move, adding `entry` to a restricted function allows external transactions to invoke it directly.',
    });
  } else {
    checks.push({
      id: 'pkg-entry-trap',
      category: 'code',
      title: 'public(package) entry Visibility Check',
      status: 'pass',
      scoreDelta: 0,
      evidence: `${input.moduleNames.length} module(s) checked — zero traps.`,
      explanation: 'No mixed package-visibility entry points detected.',
    });
  }

  // 5. Dangerous privileged function names
  if (input.dangerousFunctions.length > 0) {
    const penalty = Math.min(28, input.dangerousFunctions.length * 7);
    score -= penalty;
    checks.push({
      id: 'dangerous-fns',
      category: 'code',
      title: 'Sensitive Admin/Drain Function Names',
      status: penalty >= 14 ? 'fail' : 'warn',
      scoreDelta: -penalty,
      evidence: input.dangerousFunctions.slice(0, 5).join(', '),
      explanation: 'Inspect authorization checks before calling or trusting pools linked to these functions.',
    });
  } else {
    checks.push({
      id: 'dangerous-fns',
      category: 'code',
      title: 'Sensitive Admin/Drain Functions',
      status: 'pass',
      scoreDelta: 0,
      evidence: 'Zero mint/freeze/drain/pause entry names found.',
      explanation: 'Clean minimal Move surface area.',
    });
  }

  // 6. One-Time Witness check (for coins)
  if (input.otwValid !== null) {
    checks.push({
      id: 'otw-check',
      category: 'metadata',
      title: 'One-Time Witness (OTW) Ability Check',
      status: input.otwValid ? 'pass' : 'warn',
      scoreDelta: input.otwValid ? 0 : -6,
      evidence: input.otwValid ? 'DROP-only struct matches module name.' : 'OTW struct missing DROP-only signature.',
      explanation: 'Proper OTW guarantees currency metadata uniqueness at initialization.',
    });
    if (!input.otwValid) score -= 6;
  }

  // 7. Homoglyph & phishing metadata check
  if (input.metadata) {
    const text = `${input.metadata.name} ${input.metadata.symbol} ${input.metadata.description}`;
    const hasHomo = hasHomoglyphOrNfkcMismatch(text);
    const hasBait = BAIT_WORDS_RE.test(text);
    if (hasHomo || hasBait) {
      score -= 25;
      checks.push({
        id: 'metadata-phish',
        category: 'metadata',
        title: 'Metadata Homoglyph & Phishing Check',
        status: 'fail',
        scoreDelta: -25,
        evidence: `${hasHomo ? 'Hidden/Cyrillic Unicode detected. ' : ''}${hasBait ? 'Phishing/airdrop lure text detected.' : ''}`.trim(),
        explanation: 'Scammers spoof trusted tickers with invisible or foreign look-alike characters.',
      });
    } else {
      checks.push({
        id: 'metadata-phish',
        category: 'metadata',
        title: 'Metadata Homoglyph & Phishing Check',
        status: 'pass',
        scoreDelta: 0,
        evidence: `${input.metadata.symbol} ("${input.metadata.name}") · clean ASCII/UTF-8.`,
        explanation: 'No ticker spoofing or airdrop bait phrasing found.',
      });
    }
  }

  // 8. Round-Trip Honeypot & Exit Tax Simulation
  if (input.honeypot.tested) {
    if (!input.honeypot.sellable || input.honeypot.verdict === 'HONEYPOT_RISK') {
      score -= 40;
      checks.push({
        id: 'honeypot-roundtrip',
        category: 'honeypot',
        title: 'Live Round-Trip Honeypot Test (BUY → SELL)',
        status: 'fail',
        scoreDelta: -40,
        evidence: `Buy=${input.honeypot.tokensBought.toLocaleString()} -> Sell=${input.honeypot.suiBack} SUI (${input.honeypot.retentionPct}% retained)`,
        explanation: 'Severe exit loss or no live sell route detected — high honeypot risk.',
      });
    } else if (input.honeypot.verdict === 'HIGH_SLIPPAGE') {
      score -= 14;
      checks.push({
        id: 'honeypot-roundtrip',
        category: 'honeypot',
        title: 'Live Round-Trip Honeypot Test (BUY → SELL)',
        status: 'warn',
        scoreDelta: -14,
        evidence: `${input.honeypot.retentionPct}% SUI retained (${input.honeypot.buyVenue} → ${input.honeypot.sellVenue})`,
        explanation: 'Sellable on-chain, but thin liquidity or high swap fees hurt exit value.',
      });
    } else {
      checks.push({
        id: 'honeypot-roundtrip',
        category: 'honeypot',
        title: 'Live Round-Trip Honeypot Test (BUY → SELL)',
        status: 'pass',
        scoreDelta: 0,
        evidence: `${input.honeypot.retentionPct}% SUI retained (${input.honeypot.buyVenue} → ${input.honeypot.sellVenue})`,
        explanation: 'Both buy and sell routes execute cleanly across live Sui Mainnet pools.',
      });
    }
  } else {
    checks.push({
      id: 'honeypot-roundtrip',
      category: 'honeypot',
      title: 'Live Round-Trip Honeypot Test (BUY → SELL)',
      status: 'info',
      scoreDelta: 0,
      evidence: input.honeypot.note,
      explanation: 'Provide a Mainnet coin type (`0x...::mod::COIN`) to run live buy/sell exit quotes.',
    });
  }

  const finalScore = Math.max(0, Math.min(100, Math.round(score)));
  return {
    score: finalScore,
    grade: gradeFromScore(finalScore),
    riskVerdict: verdictFromScore(finalScore),
    checks,
  };
}

/**
 * Executes a full live AEGIS v2 Deep Security Scan on any Sui package ID OR full coin type!
 */
export async function runDeepCoinSecurityAuditLive(
  rawTarget: string,
  network: SuiNetwork = 'mainnet',
): Promise<DeepCoinSecurityReport> {
  const started = Date.now();
  const clean = rawTarget.trim();
  const isCoinType = /^0x[0-9a-fA-F]{1,64}::[A-Za-z_][A-Za-z0-9_]*::[A-Za-z_][A-Za-z0-9_]*$/.test(clean);
  const packageId = isCoinType ? clean.split('::')[0]! : clean;
  const coinType = isCoinType ? clean : null;

  const pkgQuery = `query DeepPkg($id: SuiAddress!) {
    package(address: $id) {
      version
      modules(first: 50) {
        nodes {
          name
          structs(first: 50) { nodes { name abilities } }
          functions(first: 50) { nodes { name isEntry visibility } }
        }
      }
    }
    transactions(first: 1, filter: { affectedObject: $id }) {
      nodes {
        digest
        sender { address }
        effects { timestamp }
      }
    }
  }`;

  const capQuery = `query Caps($t: String!, $d: String!, $d2: String!) {
    t: objects(first: 5, filter: { type: $t }) { nodes { address owner { __typename ... on AddressOwner { address { address } } ... on ObjectOwner { address { address } } ... on Shared { initialSharedVersion } } } }
    d: objects(first: 5, filter: { type: $d }) { nodes { address owner { __typename ... on AddressOwner { address { address } } ... on ObjectOwner { address { address } } ... on Shared { initialSharedVersion } } } }
    d2: objects(first: 5, filter: { type: $d2 }) { nodes { address owner { __typename ... on AddressOwner { address { address } } ... on ObjectOwner { address { address } } ... on Shared { initialSharedVersion } } } }
  }`;

  try {
    // Overlap the buy quote leg (`10 SUI -> TOKEN`) with module/cap inspection when coinType is known
    const suiSpecForBuy = { symbol: 'SUI', coinType: SUI_COIN_TYPE, decimals: 9 };
    const earlyBuyPromise =
      network === 'mainnet' && coinType && coinType !== SUI_COIN_TYPE
        ? fetchMultiDexRoutesLive({
            from: suiSpecForBuy,
            to: { symbol: coinType.split('::')[2] ?? 'TOKEN', coinType, decimals: 9, decimalsUnverified: true },
            amountIn: 10,
            timeoutMs: 6500,
            aggregatorsOnly: true,
          }).catch(() => null)
        : Promise.resolve(null);

    const [pkgData, metaRecord, capData, upgradeCapInfo, bytecodeInfo] = await Promise.all([
      gql<{
        package?: {
          version?: number;
          modules?: {
            nodes?: Array<{
              name: string;
              structs?: { nodes?: Array<{ name: string; abilities?: string[] }> };
              functions?: { nodes?: Array<{ name: string; isEntry?: boolean; visibility?: string }> };
            }>;
          };
        };
        transactions?: {
          nodes?: Array<{ digest?: string; sender?: { address?: string }; effects?: { timestamp?: string } }>;
        };
      }>(network, pkgQuery, { id: packageId }),
      coinType
        ? getCoinMetadataLive(coinType, network).catch(() => null)
        : Promise.resolve(null),
      coinType
        ? gql<{
            t?: { nodes?: Array<{ address: string; owner?: unknown }> };
            d?: { nodes?: Array<{ address: string; owner?: unknown }> };
            d2?: { nodes?: Array<{ address: string; owner?: unknown }> };
          }>(network, capQuery, {
            t: `0x2::coin::TreasuryCap<${coinType}>`,
            d: `0x2::coin::DenyCap<${coinType}>`,
            d2: `0x2::coin::DenyCapV2<${coinType}>`,
          }).catch(() => null)
        : Promise.resolve(null),
      inspectUpgradeCapAndVersionsLive(packageId, network),
      inspectMoveBytecodeLive(packageId, network),
    ]);

    const modNodes = pkgData?.package?.modules?.nodes ?? [];
    if (modNodes.length === 0) {
      throw new Error(`No Move modules found at ${packageId} on ${network}`);
    }

    const moduleNames = modNodes.map((m) => m.name);
    const structNames: string[] = [];
    const dangerousFunctions: string[] = [];
    const packageEntryTraps: string[] = [];
    let otwValid: boolean | null = null;
    const coinStructName = coinType?.split('::')[2];
    const coinModName = coinType?.split('::')[1];

    for (const m of modNodes) {
      for (const s of m.structs?.nodes ?? []) {
        structNames.push(`${m.name}::${s.name}`);
        if (coinStructName && m.name === coinModName && s.name === coinStructName) {
          const abil = s.abilities ?? [];
          otwValid = abil.length === 1 && abil[0] === 'DROP';
        }
      }
      for (const f of m.functions?.nodes ?? []) {
        const externallyCallable = Boolean(f.isEntry) || f.visibility === 'PUBLIC';
        if (externallyCallable && DANGEROUS_FN_RE.test(f.name)) {
          dangerousFunctions.push(`${m.name}::${f.name}`);
        }
        if (f.isEntry && f.visibility === 'FRIEND') {
          packageEntryTraps.push(`${m.name}::${f.name}`);
        }
      }
    }

    const capOwnership: CapOwnershipRecord[] = [];
    const treasuryCapsResolved = await Promise.all(
      (capData?.t?.nodes ?? []).map(async (n): Promise<CapOwnershipRecord> => {
        const o = parseCapOwner(n.owner);
        let wrappedImmutableBurnOnly = false;
        let wrapperType: string | undefined;
        let wrapperRootAddress: string | undefined;
        if (o.ownerKind === 'ObjectOwner' && o.ownerAddress) {
          // Walk up to 3 ObjectOwner hops (dynamic_object_field::Wrapper -> real container object,
          // e.g. DEEP TreasuryCap -> dynamic_field -> Shared ProtectedTreasury 0x032a…1ffe).
          let cursorId: string | undefined = o.ownerAddress;
          for (let hop = 0; hop < 3 && cursorId; hop += 1) {
            try {
              const parentRes: {
                object?: {
                  address?: string;
                  owner?: { __typename?: string; address?: { address?: string } };
                  asMoveObject?: { contents?: { type?: { repr?: string } } };
                } | null;
              } = await gql(
                network,
                `query CapWrapper($id: SuiAddress!) {
                  object(address: $id) {
                    address
                    owner {
                      __typename
                      ... on ObjectOwner { address { address } }
                    }
                    asMoveObject { contents { type { repr } } }
                  }
                }`,
                { id: cursorId },
                5000,
              );
              const parentOwnerKind = parentRes?.object?.owner?.__typename;
              const parentType = parentRes?.object?.asMoveObject?.contents?.type?.repr ?? '';
              wrapperType = parentType || wrapperType;
              wrapperRootAddress = parentRes?.object?.address ?? cursorId;
              if (parentOwnerKind === 'Immutable') {
                wrappedImmutableBurnOnly = true;
                break;
              }
              if (parentOwnerKind === 'Shared' && isVerifiedBurnOnlyWrapperType(parentType)) {
                wrappedImmutableBurnOnly = true;
                break;
              }
              if (parentOwnerKind === 'ObjectOwner' && parentRes?.object?.owner?.address?.address) {
                cursorId = parentRes.object.owner.address.address;
                continue;
              }
              break;
            } catch {
              // stop walking cleanly on error; keep default ObjectOwner warning
              break;
            }
          }
        }
        return {
          capType: 'TreasuryCap',
          objectId: n.address,
          ...o,
          ...(wrappedImmutableBurnOnly && wrapperRootAddress ? { ownerAddress: wrapperRootAddress } : {}),
          ...(wrappedImmutableBurnOnly ? { wrappedImmutableBurnOnly: true } : {}),
          ...(wrapperType ? { wrapperType } : {}),
        };
      }),
    );
    capOwnership.push(...treasuryCapsResolved);
    for (const n of capData?.d?.nodes ?? []) {
      const o = parseCapOwner(n.owner);
      capOwnership.push({ capType: 'DenyCap', objectId: n.address, ...o });
    }
    for (const n of capData?.d2?.nodes ?? []) {
      const o = parseCapOwner(n.owner);
      capOwnership.push({ capType: 'DenyCapV2', objectId: n.address, ...o });
    }

    const metadata: DeepCoinSecurityReport['metadata'] =
      metaRecord &&
      (metaRecord.resolvedFrom === 'graphql_live' || metaRecord.resolvedFrom === 'seed') &&
      Number.isInteger(metaRecord.decimals) &&
      metaRecord.decimals >= 0 &&
      metaRecord.decimals <= 18
        ? {
            name: metaRecord.name,
            symbol: metaRecord.symbol,
            decimals: metaRecord.decimals,
            description: metaRecord.description,
            iconUrl: metaRecord.iconUrl,
            supplyRaw: metaRecord.supplyRaw,
            supplyFormatted: metaRecord.supplyRaw !== '0' ? fromRawUnits(metaRecord.supplyRaw, metaRecord.decimals) : 0,
          }
        : null;

    // Live Mainnet Round-Trip Honeypot Simulation (`10 SUI -> TOKEN -> SUI`)
    let honeypot: HoneypotRoundTripResult = {
      tested: false,
      sellable: false,
      verdict: 'UNQUOTED',
      suiIn: 0,
      tokensBought: 0,
      suiBack: 0,
      retentionPct: 0,
      buyVenue: '—',
      sellVenue: '—',
      crossDeltaPct: 0,
      executionLayer: 'QUOTE_ONLY',
      note: network === 'mainnet' && coinType
        ? 'No live DEX quote found'
        : 'Round-trip honeypot test runs on Mainnet coin types (`0x...::mod::COIN`).',
    };

    if (network === 'mainnet' && coinType && coinType !== SUI_COIN_TYPE) {
      const knownDecimals = metaRecord?.decimals ?? metadata?.decimals;
      if (typeof knownDecimals !== 'number' || !Number.isInteger(knownDecimals) || knownDecimals < 0 || knownDecimals > 18) {
        honeypot = {
          ...honeypot,
          note: 'Token decimals unavailable — skipped round-trip quote simulation instead of guessing 9 decimals.',
        };
      } else {
        const suiSpec = { symbol: 'SUI', coinType: SUI_COIN_TYPE, decimals: 9 };
        const tokSpec = {
          symbol: metaRecord?.symbol ?? metadata?.symbol ?? coinStructName ?? 'TOKEN',
          coinType,
          decimals: knownDecimals,
        };
        const buyRes =
          (await earlyBuyPromise) ??
          (await fetchMultiDexRoutesLive({
            from: suiSpec,
            to: tokSpec,
            amountIn: 10,
            timeoutMs: 6500,
            aggregatorsOnly: true,
          }));
        if (buyRes.live && buyRes.bestAmountOut > 0) {
          const sellRes = await fetchMultiDexRoutesLive({
            from: tokSpec,
            to: suiSpec,
            amountIn: buyRes.bestAmountOut,
            timeoutMs: 6500,
            aggregatorsOnly: true,
          });
          const retention = sellRes.live ? Number(((sellRes.bestAmountOut / 10) * 100).toFixed(2)) : 0;
          const verdict: HoneypotRoundTripResult['verdict'] = !sellRes.live || retention < 55
            ? 'HONEYPOT_RISK'
            : retention < 92
              ? 'HIGH_SLIPPAGE'
              : 'TRADEABLE';
          honeypot = {
            tested: true,
            sellable: sellRes.live && sellRes.bestAmountOut > 0,
            verdict,
            suiIn: 10,
            tokensBought: buyRes.bestAmountOut,
            suiBack: sellRes.live ? sellRes.bestAmountOut : 0,
            retentionPct: retention,
            buyVenue: buyRes.bestVenue,
            sellVenue: sellRes.live ? sellRes.bestVenue : 'NO SELL ROUTE',
            crossDeltaPct: buyRes.crossAggregatorDeltaPct,
            executionLayer: 'QUOTE_ONLY',
            executionLayerNote:
              'Router quotes checked live (Cetus v3 + Aftermath SOR). Connect a wallet and click Validator Dry-Run to execute a 0-gas Move VM simulation.',
            note: `10 SUI → ${buyRes.bestAmountOut.toLocaleString()} ${tokSpec.symbol} → ${sellRes.live ? sellRes.bestAmountOut.toFixed(4) : 0} SUI`,
          };
        }
      }
    }

    const capQueryOk = coinType ? capData !== null : true;
    const isRegulated = capOwnership.some(
      (c) => (c.capType === 'DenyCap' || c.capType === 'DenyCapV2') && c.ownerKind !== 'Immutable',
    );
    const deployTx = pkgData?.transactions?.nodes?.[0];
    const deployTimestamp = deployTx?.effects?.timestamp ?? null;
    const parsedDeployMs = deployTimestamp ? Date.parse(deployTimestamp) : Number.NaN;
    const deployAgeDays = Number.isFinite(parsedDeployMs)
      ? Math.max(0, (Date.now() - parsedDeployMs) / 86_400_000)
      : null;

    const evaluated = evaluateDeepSecurityChecks({
      coinType,
      metadata,
      packageVersion: pkgData?.package?.version ?? 0,
      deployAgeDays,
      moduleNames,
      structNames,
      dangerousFunctions: Array.from(
        new Set([
          ...dangerousFunctions,
          ...(bytecodeInfo.live ? bytecodeInfo.coinDrainRiskFns : []),
        ]),
      ),
      packageEntryTraps: Array.from(
        new Set([
          ...packageEntryTraps,
          ...(bytecodeInfo.live ? bytecodeInfo.friendEntryTraps : []),
        ]),
      ),
      otwValid,
      capQueryOk,
      capOwnership,
      honeypot,
    });

    const extraChecks: DeepSecurityCheck[] = [...evaluated.checks];
    if (upgradeCapInfo.live && upgradeCapInfo.upgradeCapId) {
      extraChecks.push({
        id: 'live-upgradecap-owner',
        category: 'upgrade',
        title: 'Live UpgradeCap Authority',
        status:
          upgradeCapInfo.status === 'IMMUTABLE_BURNED' || upgradeCapInfo.status === 'POLICY_DEP_ONLY'
            ? 'pass'
            : upgradeCapInfo.status === 'OBJECT_MULTISIG_OR_TIMELOCK'
              ? 'info'
              : 'warn',
        scoreDelta: 0,
        evidence: `${upgradeCapInfo.policyLabel} (${upgradeCapInfo.upgradeCapOwnerSuins ?? upgradeCapInfo.upgradeCapOwnerKind})`,
        explanation:
          upgradeCapInfo.status === 'IMMUTABLE_BURNED'
            ? 'Genesis UpgradeCap was permanently destroyed/immutable — code cannot be changed.'
            : `UpgradeCap ${upgradeCapInfo.upgradeCapId.slice(0, 10)}… is currently controlled by ${upgradeCapInfo.upgradeCapOwnerKind}.`,
      });
    }

    return {
      live: true,
      network,
      targetInput: clean,
      packageId,
      coinType,
      score: evaluated.score,
      grade: evaluated.grade,
      riskVerdict: evaluated.riskVerdict,
      checks: extraChecks,
      metadata,
      packageInfo: {
        version: pkgData?.package?.version ?? 0,
        moduleCount: modNodes.length,
        moduleNames,
        deployerAddress: deployTx?.sender?.address ?? null,
        deployTimestamp,
        deployAgeDays,
        deployTxDigest: deployTx?.digest ?? null,
        dangerousFunctions,
        packageEntryTraps,
        otwValid,
      },
      capQueryOk,
      isRegulated,
      capOwnership,
      upgradeCap: upgradeCapInfo,
      bytecodeAudit: bytecodeInfo,
      honeypot,
      scannedAtMs: Date.now(),
      latencyMs: Math.max(1, Date.now() - started),
    };
  } catch (err) {
    return {
      live: false,
      network,
      targetInput: clean,
      packageId,
      coinType,
      score: 0,
      grade: 'N/A',
      riskVerdict: 'CAUTION',
      metadata: null,
      packageInfo: {
        version: 0,
        moduleCount: 0,
        moduleNames: [],
        deployerAddress: null,
        deployTimestamp: null,
        deployAgeDays: null,
        deployTxDigest: null,
        dangerousFunctions: [],
        packageEntryTraps: [],
        otwValid: null,
      },
      capQueryOk: false,
      isRegulated: false,
      capOwnership: [],
      honeypot: {
        tested: false,
        sellable: false,
        verdict: 'UNQUOTED',
        suiIn: 0,
        tokensBought: 0,
        suiBack: 0,
        retentionPct: 0,
        buyVenue: '—',
        sellVenue: '—',
        crossDeltaPct: 0,
        note: err instanceof Error ? err.message : 'Sui GraphQL unreachable',
      },
      checks: [
        {
          id: 'scan-error',
          category: 'code',
          title: 'Live Scan Error',
          status: 'warn',
          scoreDelta: 0,
          evidence: err instanceof Error ? err.message : 'Unknown error',
          explanation: 'Verify network (Mainnet/Testnet) and address format.',
        },
      ],
      scannedAtMs: Date.now(),
      latencyMs: Math.max(1, Date.now() - started),
    };
  }
}

/**
 * De.Fi-Shield style **Live Wallet Hot-Cap & Hygiene Scanner** (`scanWalletHotCapsLive`).
 * Inspects any real Sui address via GraphQL for exposed `UpgradeCap`, `TreasuryCap`,
 * `DenyCap`, `AdminCap`, `MintCap`, `Publisher` objects sitting in a hot EOA wallet,
 * plus homoglyph/phishing checks across held coin types.
 */
export async function scanWalletHotCapsLive(
  address: string,
  network: SuiNetwork = 'testnet',
): Promise<WalletHygieneReport> {
  const q = `query Hygiene($addr: SuiAddress!, $cursor: String) {
    address(address: $addr) {
      balances(first: 50) {
        nodes { coinType { repr } totalBalance }
      }
      objects(first: 50, after: $cursor) {
        pageInfo { hasNextPage endCursor }
        nodes {
          address
          contents { type { repr } }
        }
      }
    }
  }`;
  try {
    const objNodes: Array<{ address: string; contents?: { type?: { repr?: string } } }> = [];
    let balanceNodes: Array<{ coinType?: { repr?: string }; totalBalance?: string }> = [];
    let cursor: string | null = null;
    for (let page = 0; page < 4; page += 1) {
      const data: {
        address?: {
          balances?: { nodes?: Array<{ coinType?: { repr?: string }; totalBalance?: string }> };
          objects?: {
            pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
            nodes?: Array<{ address: string; contents?: { type?: { repr?: string } } }>;
          };
        };
      } = await gql(network, q, { addr: address, cursor });
      if (page === 0) balanceNodes = data?.address?.balances?.nodes ?? [];
      objNodes.push(...(data?.address?.objects?.nodes ?? []));
      const pi = data?.address?.objects?.pageInfo;
      if (!pi?.hasNextPage || !pi.endCursor) break;
      cursor = pi.endCursor;
    }
    const hotCaps: HotCapFinding[] = [];
    for (const o of objNodes) {
      const repr = o.contents?.type?.repr ?? '';
      if (repr.includes('::TreasuryCap')) {
        hotCaps.push({ objectId: o.address, capKind: 'TreasuryCap', fullType: repr, severity: 'critical', recommendation: 'Move to multisig/timelock or burn if fixed supply.' });
      } else if (repr.includes('::DenyCap')) {
        hotCaps.push({ objectId: o.address, capKind: 'DenyCap', fullType: repr, severity: 'critical', recommendation: 'Transfer freeze authority to audited governance multisig.' });
      } else if (repr.includes('::UpgradeCap')) {
        hotCaps.push({ objectId: o.address, capKind: 'UpgradeCap', fullType: repr, severity: 'high', recommendation: 'Transfer to hardware multisig or call make_immutable.' });
      } else if (repr.includes('::MintCap')) {
        hotCaps.push({ objectId: o.address, capKind: 'MintCap', fullType: repr, severity: 'high', recommendation: 'Restrict minting behind timelock or multisig.' });
      } else if (repr.includes('::KioskOwnerCap')) {
        hotCaps.push({ objectId: o.address, capKind: 'KioskOwnerCap', fullType: repr, severity: 'high', recommendation: 'Protect KioskOwnerCap — controls all listed kiosk assets.' });
      } else if (repr.includes('::OwnerCap')) {
        hotCaps.push({ objectId: o.address, capKind: 'OwnerCap', fullType: repr, severity: 'high', recommendation: 'Move OwnerCap to hardware multisig or cold custody.' });
      } else if (repr.includes('::GuardianCap')) {
        hotCaps.push({ objectId: o.address, capKind: 'GuardianCap', fullType: repr, severity: 'medium', recommendation: 'Store emergency GuardianCap on a separate device from OwnerCap.' });
      } else if (repr.includes('::AgentCap')) {
        hotCaps.push({ objectId: o.address, capKind: 'AgentCap', fullType: repr, severity: 'medium', recommendation: 'Verify AgentCap expiry & per-tx spend cap; revoke immediately if unused.' });
      } else if (repr.includes('::AdminCap')) {
        hotCaps.push({ objectId: o.address, capKind: 'AdminCap', fullType: repr, severity: 'medium', recommendation: 'Do not keep hot AdminCap on a daily browsing wallet.' });
      } else if (repr.includes('::package::Publisher')) {
        hotCaps.push({ objectId: o.address, capKind: 'Publisher', fullType: repr, severity: 'info', recommendation: 'Keep safe — controls Display & TransferPolicy branding.' });
      }
    }

    const coinTypesHeld = balanceNodes.map((b) => {
      const repr = b.coinType?.repr ?? '';
      const sym = repr.split('::').pop() ?? 'COIN';
      const hasHomo = hasHomoglyphOrNfkcMismatch(sym);
      const hasBait = BAIT_WORDS_RE.test(sym) || BAIT_WORDS_RE.test(repr);
      return {
        coinType: repr,
        symbol: sym,
        totalBalance: b.totalBalance ?? '0',
        flaggedBait: hasHomo || hasBait,
        flagReason: hasHomo ? 'Hidden/Unicode homoglyph' : hasBait ? 'Airdrop/phishing lure' : undefined,
      };
    });

    let score = 100;
    for (const c of hotCaps) {
      if (c.severity === 'critical') score -= 28;
      else if (c.severity === 'high') score -= 16;
      else if (c.severity === 'medium') score -= 8;
    }
    score -= coinTypesHeld.filter((c) => c.flaggedBait).length * 10;
    const riskScore = Math.max(0, Math.min(100, score));
    const critCount = hotCaps.filter((c) => c.severity === 'critical' || c.severity === 'high').length;
    return {
      live: true,
      network,
      address,
      totalObjectsSampled: objNodes.length,
      coinTypesHeld,
      hotCaps,
      riskScore,
      grade: gradeFromScore(riskScore),
      summary: critCount > 0
        ? `Found ${critCount} high-privilege cap(s) sitting directly in this hot wallet.`
        : hotCaps.length > 0
          ? `Found ${hotCaps.length} low/medium authority object(s).`
          : 'Zero exposed authority caps found in sampled wallet objects.',
      scannedAtMs: Date.now(),
    };
  } catch (err) {
    return {
      live: false,
      network,
      address,
      totalObjectsSampled: 0,
      coinTypesHeld: [],
      hotCaps: [],
      riskScore: 0,
      grade: 'N/A',
      summary: err instanceof Error ? err.message : 'Sui GraphQL unreachable',
      scannedAtMs: Date.now(),
    };
  }
}

export { toRawUnits };
