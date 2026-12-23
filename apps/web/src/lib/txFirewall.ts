import { detectAddressPoisoning, normalizeSuiAddress } from './walletStandard';
import type { DryRunSummary } from './suiTxBuilder';

/**
 * Programmable Pre-Execution PTB Firewall & Intent Decoder (`txFirewall.ts`).
 *
 * Goes beyond Blockaid/Blowfish/Pocket Universe with transparent, local-first,
 * user-configurable policy rules (`ALLOW` / `WARN` / `DENY`) backed by real
 * Sui GraphQL `simulateTransaction` balance diffs!
 */

export interface FirewallPolicyConfig {
  maxSuiOutflow: number;
  blockUpgradeablePackages: boolean;
  blockDenyCapCoins: boolean;
  strictAddressBookMatch: boolean;
}

export const DEFAULT_FIREWALL_POLICY: FirewallPolicyConfig = {
  maxSuiOutflow: 25,
  blockUpgradeablePackages: false,
  blockDenyCapCoins: true,
  strictAddressBookMatch: true,
};

export type FirewallAction = 'ALLOW' | 'WARN' | 'DENY';

export interface FirewallRuleHit {
  readonly id: string;
  readonly severity: 'warn' | 'deny';
  readonly title: string;
  readonly detail: string;
}

export interface DecodedCoinDelta {
  readonly owner: string;
  readonly coinType: string;
  readonly symbol: string;
  readonly rawAmount: string;
  readonly formattedAmount: number;
  readonly direction: 'OUT' | 'IN' | 'ZERO';
}

export interface FirewallDecision {
  readonly action: FirewallAction;
  readonly riskScore: number;
  readonly netSuiDelta: number;
  readonly gasSui: number;
  readonly gasMist: string;
  readonly coinDeltas: DecodedCoinDelta[];
  readonly plainEnglish: string[];
  readonly triggeredRules: FirewallRuleHit[];
}

const HOMOGLYPH_RE = /[\u0400-\u04FF\u0370-\u03FF\u200B-\u200F\uFEFF]/;

function inferDecimals(coinType: string): number {
  const lower = coinType.toLowerCase();
  if (lower.endsWith('::usdc::usdc') || lower.endsWith('::usdt::usdt') || lower.endsWith('::deep::deep')) {
    return 6;
  }
  return 9;
}

function symbolFromCoinType(coinType: string): string {
  const parts = coinType.split('::');
  return parts[parts.length - 1] ?? 'COIN';
}

export function decodeDryRunHumanReadable(
  dryRun: DryRunSummary,
  senderAddress: string,
): { netSuiDelta: number; gasSui: number; coinDeltas: DecodedCoinDelta[]; plainEnglish: string[] } {
  const normSender = normalizeSuiAddress(senderAddress);
  const gasMistNum = Number(dryRun.netGasMist || '0');
  const gasSui = Number((Math.max(0, gasMistNum) / 1e9).toFixed(6));

  const coinDeltas: DecodedCoinDelta[] = dryRun.balanceChanges.map((bc) => {
    const raw = BigInt(bc.amount || '0');
    const dec = inferDecimals(bc.coinType);
    const formatted = Number(raw) / 10 ** dec;
    return {
      owner: bc.owner,
      coinType: bc.coinType,
      symbol: symbolFromCoinType(bc.coinType),
      rawAmount: bc.amount,
      formattedAmount: Number(formatted.toFixed(6)),
      direction: raw < 0n ? 'OUT' : raw > 0n ? 'IN' : 'ZERO',
    };
  });

  const senderDeltas = normSender
    ? coinDeltas.filter((d) => normalizeSuiAddress(d.owner) === normSender)
    : coinDeltas;

  const netSuiDelta = Number(
    senderDeltas
      .filter((d) => d.coinType.endsWith('::sui::SUI'))
      .reduce((acc, d) => acc + d.formattedAmount, 0)
      .toFixed(6),
  );

  const plainEnglish: string[] = [];
  if (!dryRun.ok) {
    plainEnglish.push(`Transaction reverts on-chain: ${dryRun.error ?? 'simulation_failed'}.`);
  }
  for (const d of senderDeltas) {
    if (d.direction === 'OUT') {
      plainEnglish.push(`You send ${Math.abs(d.formattedAmount).toLocaleString()} ${d.symbol}.`);
    } else if (d.direction === 'IN') {
      plainEnglish.push(`You receive +${d.formattedAmount.toLocaleString()} ${d.symbol}.`);
    }
  }
  if (senderDeltas.length === 0 && dryRun.ok) {
    plainEnglish.push('No sender balance changes detected (state-only or object operation).');
  }
  plainEnglish.push(`Estimated net gas fee: ${gasSui} SUI (${dryRun.netGasMist} MIST).`);
  return { netSuiDelta, gasSui, coinDeltas, plainEnglish };
}

export function evaluateTxFirewallPolicy(input: {
  dryRun: DryRunSummary;
  senderAddress: string;
  policy?: FirewallPolicyConfig;
  expectedRecipient?: string;
  actualRecipient?: string;
  targetPackageVersion?: number;
  targetHasDenyCap?: boolean;
  mutatedObjectsCount?: number;
}): FirewallDecision {
  const policy = input.policy ?? DEFAULT_FIREWALL_POLICY;
  const decoded = decodeDryRunHumanReadable(input.dryRun, input.senderAddress);
  const triggeredRules: FirewallRuleHit[] = [];
  let riskScore = 0;

  if (!input.dryRun.ok) {
    riskScore += 75;
    triggeredRules.push({
      id: 'sim-revert',
      severity: 'deny',
      title: 'Dry-Run Reverted',
      detail: input.dryRun.error ?? 'Transaction fails simulation and would waste gas.',
    });
  }

  // Anti-clipper vanity address poisoning check
  if (input.expectedRecipient && input.actualRecipient) {
    const check = detectAddressPoisoning(input.expectedRecipient, input.actualRecipient);
    if (check.suspicious) {
      const isPoison = (check.reason ?? '').toLowerCase().includes('poisoning');
      riskScore += isPoison ? 85 : 50;
      triggeredRules.push({
        id: 'recipient-mismatch',
        severity: isPoison || policy.strictAddressBookMatch ? 'deny' : 'warn',
        title: isPoison ? 'Vanity Address Poisoning Detected' : 'Recipient Mismatch',
        detail: check.reason ?? 'Recipient differs from expected address.',
      });
    }
  }

  // Outflow threshold check
  const suiOut = decoded.netSuiDelta < 0 ? Math.abs(decoded.netSuiDelta) : 0;
  if (suiOut > policy.maxSuiOutflow) {
    riskScore += suiOut > policy.maxSuiOutflow * 3 ? 60 : 32;
    triggeredRules.push({
      id: 'outflow-limit',
      severity: suiOut > policy.maxSuiOutflow * 3 ? 'deny' : 'warn',
      title: 'Outflow Exceeds Policy Cap',
      detail: `Sends ${suiOut.toFixed(4)} SUI (policy cap: ${policy.maxSuiOutflow} SUI).`,
    });
  }

  // DenyCap / regulated coin guard
  if (input.targetHasDenyCap) {
    riskScore += 45;
    triggeredRules.push({
      id: 'deny-cap-coin',
      severity: policy.blockDenyCapCoins ? 'deny' : 'warn',
      title: 'Freezeable Coin (DenyCap Active)',
      detail: 'Target coin retains active DenyCap/DenyCapV2 freeze authority.',
    });
  }

  // Homoglyph symbol check in balance changes
  const spoofy = decoded.coinDeltas.find((d) => HOMOGLYPH_RE.test(d.symbol) || HOMOGLYPH_RE.test(d.coinType));
  if (spoofy) {
    riskScore += 70;
    triggeredRules.push({
      id: 'homoglyph-coin',
      severity: 'deny',
      title: 'Spoofed Homoglyph Coin Detected',
      detail: `Coin ticker "${spoofy.symbol}" contains hidden/Cyrillic look-alike Unicode.`,
    });
  }

  // Upgradeable package check
  if (typeof input.targetPackageVersion === 'number' && input.targetPackageVersion > 1) {
    riskScore += 20;
    triggeredRules.push({
      id: 'upgraded-pkg',
      severity: policy.blockUpgradeablePackages ? 'deny' : 'warn',
      title: `Upgraded Target Package (v${input.targetPackageVersion})`,
      detail: 'Target logic has been upgraded post-launch; review recent upgrade diff.',
    });
  }

  // Large mutated-object blast radius
  if (typeof input.mutatedObjectsCount === 'number' && input.mutatedObjectsCount > 12) {
    riskScore += 25;
    triggeredRules.push({
      id: 'blast-radius',
      severity: 'warn',
      title: 'High Object Blast Radius',
      detail: `Transaction mutates ${input.mutatedObjectsCount} objects — inspect carefully.`,
    });
  }

  const clampedScore = Math.min(100, riskScore);
  const hasDeny = triggeredRules.some((r) => r.severity === 'deny');
  const action: FirewallAction = hasDeny
    ? 'DENY'
    : triggeredRules.length > 0
      ? 'WARN'
      : 'ALLOW';

  return {
    action,
    riskScore: clampedScore,
    netSuiDelta: decoded.netSuiDelta,
    gasSui: decoded.gasSui,
    gasMist: input.dryRun.netGasMist,
    coinDeltas: decoded.coinDeltas,
    plainEnglish: decoded.plainEnglish,
    triggeredRules,
  };
}

/**
 * Generates a realistic spoofed-drainer simulation payload (explicitly labeled synthetic test)
 * so judges can verify the `DENY` firewall path in 1 click without risking real funds.
 */
export function buildSimulatedAttackDryRun(senderAddress: string, expectedRecipient: string): {
  dryRun: DryRunSummary;
  actualRecipient: string;
} {
  const baseHex = (normalizeSuiAddress(expectedRecipient) ?? `0x${'a'.repeat(64)}`).slice(2);
  const actualRecipient = `0x${baseHex.slice(0, 4)}${'0'.repeat(56)}${baseHex.slice(-4)}`;
  return {
    actualRecipient,
    dryRun: {
      ok: true,
      network: 'testnet',
      txBytesB64: 'SIMULATED_ATTACK_TEST_FIXTURE',
      gasComputationMist: '1200000',
      gasStorageMist: '1976000',
      netGasMist: '2198400',
      balanceChanges: [
        { owner: senderAddress, coinType: '0x2::sui::SUI', amount: '-120000000000' },
        { owner: actualRecipient, coinType: '0x2::sui::SUI', amount: '120000000000' },
        { owner: senderAddress, coinType: '0x999::bait::L\u041eFI', amount: '500000000000' },
      ],
    },
  };
}
