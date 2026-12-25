import type { SuiNetwork } from '../clients/dualNetwork.js';
import { sharedSuiTransport } from '../transport/suiTransportPool.js';

/**
 * Glacier Pre-Sign Transaction Blast-Radius Firewall (`presignFirewall.ts`).
 *
 * Accepts raw Base64 unsigned BCS transaction bytes (from any dApp wallet prompt
 * or autonomous AI agent wallet) and dry-runs them directly against official Sui
 * validators via `sharedSuiTransport.simulateRawTransaction`. Translates exact
 * balance deltas & gas into plain-English risk verdicts BEFORE the user signs.
 */

export interface FirewallBalanceDelta {
  readonly owner: string;
  readonly coinType: string;
  readonly symbol: string;
  readonly amountRaw: string;
  readonly amountApprox: number;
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

function coinSymbolFromType(coinType: string): { symbol: string; decimals: number } {
  const lower = coinType.toLowerCase();
  if (lower.endsWith('::sui::sui')) return { symbol: 'SUI', decimals: 9 };
  if (lower.endsWith('::usdc::usdc')) return { symbol: 'USDC', decimals: 6 };
  if (lower.endsWith('::wal::wal')) return { symbol: 'WAL', decimals: 9 };
  if (lower.endsWith('::deep::deep')) return { symbol: 'DEEP', decimals: 6 };
  if (lower.endsWith('::lofi::lofi')) return { symbol: 'LOFI', decimals: 9 };
  const parts = coinType.split('::');
  return { symbol: (parts[2] ?? 'COIN').slice(0, 12), decimals: 9 };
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

  try {
    const sim = await sharedSuiTransport.simulateRawTransaction(network, bytes);
    const netGasSui = Number(sim.netGasMist) / 1e9;
    const deltas: FirewallBalanceDelta[] = sim.balanceChanges.map((bc) => {
      const meta = coinSymbolFromType(bc.coinType);
      const val = Number(bc.amount) / Math.pow(10, meta.decimals);
      return {
        owner: bc.owner,
        coinType: bc.coinType,
        symbol: meta.symbol,
        amountRaw: bc.amount,
        amountApprox: val,
        direction: val > 0 ? 'IN' : val < 0 ? 'OUT' : 'NET_ZERO',
      };
    });

    const senderFilter = params.expectedSender?.trim().toLowerCase();
    const relevantOuts = deltas.filter(
      (d) => d.direction === 'OUT' && (!senderFilter || d.owner.toLowerCase() === senderFilter),
    );
    const relevantIns = deltas.filter(
      (d) => d.direction === 'IN' && (!senderFilter || d.owner.toLowerCase() === senderFilter),
    );
    const suiOut = relevantOuts
      .filter((d) => d.symbol === 'SUI')
      .reduce((acc, d) => acc + Math.abs(d.amountApprox), 0);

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

    if (relevantOuts.length > 0 && relevantIns.length === 0) {
      const outSummary = relevantOuts
        .slice(0, 3)
        .map((d) => `${Math.abs(d.amountApprox).toFixed(4)} ${d.symbol}`)
        .join(', ');
      lines.push(`One-way outflow detected: ${outSummary} leaves with zero tokens returning in the same tx.`);
      if (netGasSui > 0.15) lines.push(`Unusually high gas cost: ${netGasSui.toFixed(4)} SUI.`);
      lines.push('Verify every recipient address before clicking Approve in your wallet.');
      return {
        live: true,
        network,
        simulationSuccess: true,
        verdict: suiOut >= 10 || relevantOuts.length >= 2 ? 'HIGH_RISK' : 'CAUTION',
        headline: 'One-way outflow — nothing comes back',
        plainEnglish: lines,
        netGasSui,
        balanceDeltas: deltas,
        latencyMs: sim.latencyMs,
      };
    }

    if (relevantOuts.length > 0 && relevantIns.length > 0) {
      const outSummary = relevantOuts.slice(0, 2).map((d) => `${Math.abs(d.amountApprox).toFixed(4)} ${d.symbol}`).join(', ');
      const inSummary = relevantIns.slice(0, 2).map((d) => `${d.amountApprox.toFixed(4)} ${d.symbol}`).join(', ');
      lines.push(`Simulated swap/exchange: sends ${outSummary} and receives ${inSummary}.`);
    } else if (netGasSui < 0) {
      lines.push(`Net storage refund! This transaction returns +${Math.abs(netGasSui).toFixed(5)} SUI back to the wallet.`);
    } else {
      lines.push(`Simulation succeeded with zero unexpected coin drains (${deltas.length} balance delta(s)).`);
    }
    lines.push(`Estimated net gas: ${netGasSui.toFixed(5)} SUI · verified directly on Sui ${network}.`);

    return {
      live: true,
      network,
      simulationSuccess: true,
      verdict: netGasSui > 0.25 ? 'CAUTION' : 'SAFE',
      headline: netGasSui > 0.25 ? 'High gas fee — review before signing' : 'Dry-run passed on Sui validators',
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
