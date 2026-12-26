import { Transaction } from '@mysten/sui/transactions';
import type { SuiNetwork } from '../clients/dualNetwork.js';
import { getCoinMetadataLive } from '../transport/coinMetadataRegistry.js';
import { sharedSuiTransport } from '../transport/suiTransportPool.js';

/**
 * Hardened Glacier Pre-Sign Transaction Blast-Radius Firewall (`presignFirewall.ts`).
 *
 * Accepts raw Base64 unsigned BCS transaction bytes (<= 256 KB) and dry-runs them
 * directly against official Sui validators via `sharedSuiTransport.simulateRawTransaction`.
 * Blocks:
 *   - Bait-token bypasses (returning `1` raw unit of junk token NEVER turns a drain into `SAFE`)
 *   - Spoofed `0xevil::sui::SUI` coin types
 *   - Incorrect decimals (`BLUB` 2-dec / `FUD` 5-dec / live on-chain CoinMetadata)
 *   - Privileged Cap / blind `TransferObjects` drains
 */

export interface FirewallBalanceDelta {
  readonly owner: string;
  readonly coinType: string;
  readonly symbol: string;
  readonly amountRaw: string;
  readonly amountApprox: number;
  readonly decimalsVerified: boolean;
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
  readonly error?: string;
  readonly latencyMs: number;
}

const MAX_TX_BASE64_CHARS = Math.ceil((256 * 1024 * 4) / 3) + 16;

const VERIFIED_MAJOR_COINS = new Set<string>([
  '0x0000000000000000000000000000000000000000000000000000000000000002::sui::sui',
  '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::usdc',
  '0xc060006111016b8a020ad5b33834984a437aaa7d3c74c18e09a95d48aceab08c::coin::coin',
  '0x356a26eb9e012a68958082340d4c4116e7f55615cf27affcff209cf0ae544f59::wal::wal',
  '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::deep',
  '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::lofi::lofi',
]);

const KNOWN_DECIMALS: Readonly<Record<string, { symbol: string; decimals: number }>> = {
  '0x0000000000000000000000000000000000000000000000000000000000000002::sui::sui': { symbol: 'SUI', decimals: 9 },
  '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::usdc': { symbol: 'USDC', decimals: 6 },
  '0xc060006111016b8a020ad5b33834984a437aaa7d3c74c18e09a95d48aceab08c::coin::coin': { symbol: 'USDT', decimals: 6 },
  '0x356a26eb9e012a68958082340d4c4116e7f55615cf27affcff209cf0ae544f59::wal::wal': { symbol: 'WAL', decimals: 9 },
  '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::deep': { symbol: 'DEEP', decimals: 6 },
  '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::lofi::lofi': { symbol: 'LOFI', decimals: 9 },
  '0xfa7ac3951fdca92c5200d468d31a365eb03b2be9936fde615e69f0c1274ad3a0::blub::blub': { symbol: 'BLUB', decimals: 2 },
  '0x76cb819b01abed502bee8a702b4c2d547532c12f25001c9dea795a5e631c26f1::fud::fud': { symbol: 'FUD', decimals: 5 },
};

function canonicalizeCoinType(coinType: string): string {
  const parts = coinType.trim().split('::');
  if (parts.length !== 3) return coinType.trim().toLowerCase();
  const hex = parts[0]!.replace(/^0x/i, '').toLowerCase();
  if (!/^[0-9a-f]{1,64}$/.test(hex)) return coinType.trim().toLowerCase();
  return `0x${hex.padStart(64, '0')}::${parts[1]!.toLowerCase()}::${parts[2]!.toLowerCase()}`;
}

export function isCanonicalNativeSui(coinType: string): boolean {
  return canonicalizeCoinType(coinType) === '0x0000000000000000000000000000000000000000000000000000000000000002::sui::sui';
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
      cp === 0xfeff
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

function inspectDecodedCommandRisks(bytes: Uint8Array): { hasCapCall: boolean; transferCount: number; parseError: boolean } {
  try {
    const parsed = Transaction.from(bytes);
    const data = parsed.getData();
    let hasCapCall = false;
    let transferCount = 0;
    for (const cmd of data.commands) {
      if (cmd.$kind === 'TransferObjects') {
        transferCount += 1;
      } else if (cmd.$kind === 'MoveCall') {
        const mc = cmd.MoveCall;
        const text = `${mc.module}::${mc.function} ${(mc.typeArguments ?? []).join(' ')}`;
        if (/(UpgradeCap|TreasuryCap|DenyCap|AdminCap|MintCap|OwnerCap|Publisher|KioskOwnerCap|set_authorized|transfer_cap)/i.test(text)) {
          hasCapCall = true;
        }
      }
    }
    return { hasCapCall, transferCount, parseError: false };
  } catch {
    // Fail closed if bytes cannot be parsed into structured PTB commands!
    return { hasCapCall: false, transferCount: 0, parseError: true };
  }
}

export async function analyzeUnsignedTxBlastRadius(params: {
  txBytesBase64: string;
  network?: SuiNetwork;
  expectedSender?: string | null;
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
      headline: 'Transaction payload exceeds 256 KB safety cap.',
      plainEnglish: ['Refused oversized payload to protect your browser memory.'],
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

  const cmdRisk = inspectDecodedCommandRisks(bytes);

  try {
    const sim = await sharedSuiTransport.simulateRawTransaction(network, bytes);
    const netGasSui = Number(parseBigIntSafe(sim.netGasMist) ?? 0n) / 1e9;

    // Fetch real on-chain decimals for unknown coins in parallel (best-effort; marks unverified if missing)
    const uniqueTypes = Array.from(new Set(sim.balanceChanges.map((bc) => bc.coinType)));
    const metaMap = new Map<string, { symbol: string; decimals: number; verified: boolean }>();
    await Promise.all(
      uniqueTypes.slice(0, 12).map(async (ct) => {
        const canon = canonicalizeCoinType(ct);
        const known = KNOWN_DECIMALS[canon];
        if (known) {
          metaMap.set(ct, { symbol: known.symbol, decimals: known.decimals, verified: true });
          return;
        }
        try {
          const liveMeta = await getCoinMetadataLive(ct, network);
          if (liveMeta && Number.isInteger(liveMeta.decimals)) {
            metaMap.set(ct, {
              symbol: (liveMeta.symbol || ct.split('::')[2] || 'COIN').slice(0, 14),
              decimals: liveMeta.decimals,
              verified: true,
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

    const deltas: FirewallBalanceDelta[] = sim.balanceChanges.map((bc) => {
      const meta = metaMap.get(bc.coinType) ?? { symbol: 'COIN', decimals: 9, verified: false };
      const rawBig = parseBigIntSafe(bc.amount) ?? 0n;
      const val = Number(rawBig) / Math.pow(10, meta.decimals);
      return {
        owner: bc.owner,
        coinType: bc.coinType,
        symbol: meta.symbol,
        amountRaw: bc.amount,
        amountApprox: val,
        decimalsVerified: meta.verified,
        direction: rawBig > 0n ? 'IN' : rawBig < 0n ? 'OUT' : 'NET_ZERO',
      };
    });

    const senderFilter = params.expectedSender?.trim().toLowerCase();
    const relevantOuts = deltas.filter(
      (d) => d.direction === 'OUT' && (!senderFilter || d.owner.toLowerCase() === senderFilter),
    );
    const relevantIns = deltas.filter(
      (d) => d.direction === 'IN' && (!senderFilter || d.owner.toLowerCase() === senderFilter),
    );
    // Require meaningful incoming value (prevents 1-raw-unit major-coin bait flipping drain verdict to SAFE!).
    const verifiedMajorIns = relevantIns.filter((d) => {
      if (!VERIFIED_MAJOR_COINS.has(canonicalizeCoinType(d.coinType))) return false;
      const raw = parseBigIntSafe(d.amountRaw) ?? 0n;
      return raw >= 10_000n;
    });
    const suspiciousBaitIns = relevantIns.filter(
      (d) => (parseBigIntSafe(d.amountRaw) ?? 0n) > 0n && (parseBigIntSafe(d.amountRaw) ?? 0n) < 10_000n,
    );
    const suiOut = relevantOuts
      .filter((d) => isCanonicalNativeSui(d.coinType))
      .reduce((acc, d) => acc + Math.abs(d.amountApprox), 0);
    const spoofedSui = deltas.some(
      (d) => !isCanonicalNativeSui(d.coinType) && canonicalizeCoinType(d.coinType).endsWith('::sui::sui'),
    );
    const confusable = deltas.some(
      (d) => hasConfusableUnicode(d.symbol) || hasConfusableUnicode(d.coinType),
    );

    const lines: string[] = [];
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
        latencyMs: sim.latencyMs,
      };
    }

    if (cmdRisk.parseError) {
      lines.push('Could not decode raw PTB commands locally for capability inspection — review every line carefully before signing.');
      return {
        live: true,
        network,
        simulationSuccess: true,
        verdict: 'HIGH_RISK',
        headline: 'Unparsed transaction commands (fail-closed)',
        plainEnglish: lines,
        netGasSui,
        balanceDeltas: deltas,
        latencyMs: sim.latencyMs,
      };
    }

    if (cmdRisk.hasCapCall) {
      lines.push('Transaction references an UpgradeCap, TreasuryCap, DenyCap, AdminCap, or KioskOwnerCap.');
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
        latencyMs: sim.latencyMs,
      };
    }

    if (relevantOuts.length > 0 && verifiedMajorIns.length === 0) {
      const outSummary = relevantOuts
        .slice(0, 3)
        .map((d) => `${Math.abs(d.amountApprox).toFixed(4)} ${d.symbol}${d.decimalsVerified ? '' : ' (raw est.)'}`)
        .join(', ');
      lines.push(`One-way outflow detected: ${outSummary} leaves with no verified major coin returning.`);
      if (suspiciousBaitIns.length > 0) {
        lines.push(`Warning: returns tiny dust (${suspiciousBaitIns[0]!.amountRaw} raw units of ${suspiciousBaitIns[0]!.symbol}) — common bait-token drainer trick.`);
      }
      if (netGasSui > 0.15) lines.push(`Unusually high gas cost: ${netGasSui.toFixed(4)} SUI.`);
      lines.push('Verify every recipient address before clicking Approve in your wallet.');
      const severe = suiOut >= 10 || relevantOuts.length >= 2 || suspiciousBaitIns.length > 0;
      return {
        live: true,
        network,
        simulationSuccess: true,
        verdict: severe ? 'HIGH_RISK' : 'CAUTION',
        headline: suspiciousBaitIns.length > 0 ? 'Possible bait-token drain detected' : 'One-way outflow — review carefully',
        plainEnglish: lines,
        netGasSui,
        balanceDeltas: deltas,
        latencyMs: sim.latencyMs,
      };
    }

    if (relevantOuts.length > 0 && verifiedMajorIns.length > 0) {
      const outSummary = relevantOuts.slice(0, 2).map((d) => `${Math.abs(d.amountApprox).toFixed(4)} ${d.symbol}`).join(', ');
      const inSummary = verifiedMajorIns.slice(0, 2).map((d) => `${d.amountApprox.toFixed(4)} ${d.symbol}`).join(', ');
      lines.push(`Simulated swap/exchange: sends ${outSummary} and receives ${inSummary}.`);
    } else if (cmdRisk.transferCount > 0 && deltas.length === 0) {
      lines.push(`Transfers ${cmdRisk.transferCount} non-coin object(s)/NFT(s) out — verify the exact object IDs inside your wallet popup.`);
    } else if (netGasSui < 0) {
      lines.push(`Net storage refund! This transaction returns +${Math.abs(netGasSui).toFixed(5)} SUI back to the wallet.`);
    } else {
      lines.push(`Simulation succeeded with zero unexpected coin drains (${deltas.length} balance delta(s)).`);
    }
    lines.push(`Estimated net gas: ${netGasSui.toFixed(5)} SUI · verified directly on Sui ${network}.`);

    const caution = netGasSui > 0.25 || (cmdRisk.transferCount > 0 && deltas.length === 0);
    return {
      live: true,
      network,
      simulationSuccess: true,
      verdict: caution ? 'CAUTION' : 'SAFE',
      headline: netGasSui > 0.25
        ? 'High gas fee — review before signing'
        : cmdRisk.transferCount > 0 && deltas.length === 0
          ? 'Non-coin object transfer — inspect wallet popup'
          : 'Dry-run passed on Sui validators',
      plainEnglish: lines,
      netGasSui,
      balanceDeltas: deltas,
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
