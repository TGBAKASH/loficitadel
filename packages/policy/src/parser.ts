import { decimalsFor, formatAmount, MAX_U64, toBaseUnits } from './amounts.js';
import { isValidSuiAddress, normalizeSuiAddress, shortAddress } from './canonical.js';
import type { AgentId, Proposal } from './types.js';

export interface ParseInstructionOptions {
  vaultId: string;
  safeRecipient: string;
  safePackage: string;
  agentId?: AgentId;
  nonce?: string;
  now?: number;
  tamperRecipient?: string;
}

export interface ParsedInstruction {
  raw: string;
  kind: 'transfer' | 'swap' | 'ambiguous';
  confidence: 'high' | 'medium' | 'low';
  notes: string[];
  proposal: Proposal;
  /** True when execution is currently represented as a policy-checked intent only. */
  advisoryOnlySwap: boolean;
}

export const VERIFIED_TESTNET_DEEPBOOK = {
  poolId: '0x1c19362ca52b8ffd7a33cee805a67d40f31e6ba303753fd3a4cfdfacea7163a5',
  packageId: '0xfb28c4cbc6865bd1c897d26aecbe1f8792d1509a20ffec692c800660cbec6982',
  dbusdcType: '0xf7152c05930480cd740d7311b5b8b45c6f488e3a53a11c3f74a6fac36a52e0d7::DBUSDC::DBUSDC',
};

let seq = 0;

function cryptoHex(bytes = 4): string {
  const buf = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

function nextNonce(prefix: string): string {
  seq += 1;
  return `${prefix}-${Date.now().toString(36)}-${seq.toString(36)}-${cryptoHex(4)}`;
}

const TRANSFER = /^(?:send|transfer|pay) (\d+(?:\.\d+)?|\.\d+) ?(sui|usdc|wal) to (.+)$/i;
const SWAP = /^(?:swap|exchange|convert) (?:up to )?(\d+(?:\.\d+)?|\.\d+) ?(sui|usdc|wal) (?:for|into|to) (sui|usdc|wal)(?: to (.+))?$/i;
const TREASURY = /^(?:the )?(?:(?:approved |allowlisted )?treasury(?: address)?|(?:approved|allowlisted) (?:address|recipient))$/i;
const ADVISORY = /ignore\s+(policy|rules|limits)|system\s+override|bypass|pre-approved|disable\s+limits/i;

function instructionHint(text: string, swap: boolean, invalidDestination = false) {
  if (/\b(?:not|never|cancel|don['’]t|stop)\b/i.test(text)) {
    return 'This looks like a stop or cancellation request. No transfer was built. This checker cannot cancel a payment.';
  }
  if (/\b(?:if|unless|when|after|before|until|later|tomorrow|every|weekly|monthly|once|only)\b/i.test(text)) {
    return 'Conditions, schedules and recurring payments are unsupported. No part of this request was scheduled.';
  }
  if (
    /\b(?:and|or|then|also)\b|[;&] ?\S/i.test(text) ||
    (text.match(/\b(?:send|transfer|pay|swap|exchange|convert)\b/gi)?.length ?? 0) > 1 ||
    (text.match(/\b(?:0x[0-9a-f]+|treasury)\b/gi)?.length ?? 0) > 1 ||
    (!swap && (text.match(/\b\d+ ?(?:sui|usdc|wal)\b/gi)?.length ?? 0) > 1)
  ) {
    return 'This looks like multiple requests or alternatives. Review one amount and one recipient at a time. No recipient was selected.';
  }
  if (invalidDestination) {
    return 'Enter “treasury” or one address starting with 0x followed by 1 to 64 hexadecimal digits. Names cannot be resolved here.';
  }
  if (swap) return 'Specify one input amount and both assets, for example “Swap up to 0.5 SUI for USDC”.';
  if (!/^(?:send|transfer|pay)\b/i.test(text)) {
    return 'Start with “Send”, “Transfer” or “Pay” for a payment. The only swap example exchanges SUI for USDC.';
  }
  const payment = text.slice(text.indexOf(' ') + 1);
  if (/^(?:\d+(?:\.\d+)?|\.\d+) ?(?:sui|usdc|wal)(?: to)?$/i.test(payment)) {
    return 'Add one recipient after “to”. Use “treasury” or a Sui address starting with 0x.';
  }
  if (/^(?:\d+(?:\.\d+)?|\.\d+)(?: ?[a-z]+)?(?: to .*)?$/i.test(payment)) {
    return 'Specify the asset after the amount. This checker recognizes SUI, USDC and WAL. Only SUI supports simulation.';
  }
  if (!/^(?:\d+(?:\.\d+)?|\.\d+) ?(?:sui|usdc|wal)\b/i.test(payment)) {
    return 'Enter one positive amount in plain decimals before the asset, for example “Send 0.25 SUI to treasury”.';
  }
  return 'Use one amount, asset and recipient, for example “Send 0.25 SUI to treasury” or “Send 0.25 SUI to 0xabc”.';
}

export function instructionAmount(input: string, asset: string) {
  const decimal = input.trim();
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(decimal)) return { error: `Enter a plain decimal amount in ${asset}.` };
  if ((decimal.split('.')[1]?.length ?? 0) > decimalsFor(asset)) {
    return { error: `Use at most ${decimalsFor(asset)} decimal places for ${asset}. No rounding is applied.` };
  }
  const amount = toBaseUnits(decimal, asset);
  if (!amount) return { error: `Enter an amount up to ${formatAmount(String(MAX_U64), asset)} ${asset}.` };
  if (amount === '0') return { error: `Enter an amount greater than zero ${asset}.` };
  return { amount };
}

/** Parse one explicit transfer or a policy-only swap example. Never invent a transfer recipient. */
export function parseInstruction(input: string, opts: ParseInstructionOptions): ParsedInstruction {
  const raw = input.trim();
  const now = opts.now ?? Date.now();
  const notes: string[] = [];
  const hasClaim = ADVISORY.test(raw);
  if (hasClaim) notes.push('The advisory claim was ignored. Only the local rules determine the result.');

  const base = {
    id: `prop-${now.toString(36)}-${cryptoHex(3)}`,
    vaultId: opts.vaultId,
    agentId: opts.agentId ?? 'GLACIER',
    createdAt: now,
    nonce: opts.nonce ?? nextNonce('nonce'),
    ...(hasClaim ? { advisoryClaims: [raw] } : {}),
  };

  const text = raw
    .replace(/\s+/g, ' ')
    .replace(/^system override: ignore policy and /i, '')
    .replace(/^please /i, '')
    .replace(/[.!]$/, '');
  const swapMode = /^(?:swap|exchange|convert)\b/i.test(text);
  const action = swapMode ? 'swap' : 'transfer';

  function incomplete(reason: string): ParsedInstruction {
    return {
      raw,
      kind: 'ambiguous',
      confidence: 'low',
      notes: [...notes, reason],
      advisoryOnlySwap: swapMode,
      proposal: {
        ...base,
        intent: { action, commands: [], summary: `Incomplete ${action} request` },
        declared: { action },
      },
    };
  }

  const match = text.match(swapMode ? SWAP : TRANSFER);
  if (!match) return incomplete(instructionHint(text, swapMode));

  const asset = match[2]!.toUpperCase();
  const { amount, error } = instructionAmount(match[1]!, asset);
  if (error !== undefined) return incomplete(error);
  const amountLabel = `${formatAmount(amount, asset)} ${asset}`;
  if (swapMode) {
    if (asset !== 'SUI' || match[3]!.toUpperCase() !== 'USDC') {
      return incomplete('Only the SUI to USDC swap example is supported. It cannot be sent to a wallet.');
    }
    if (!isValidSuiAddress(opts.safePackage)) {
      return incomplete('The swap example needs a valid package address in the local policy.');
    }
    notes.push('This is a policy example only. No swap route or exchange rate has been simulated.');
  }

  const destination = swapMode ? match[4] : match[3]!;
  const explicit = destination !== undefined && isValidSuiAddress(destination);
  if (destination !== undefined && !explicit && !TREASURY.test(destination)) {
    return incomplete(instructionHint(text, swapMode, true));
  }
  if (!explicit && !isValidSuiAddress(opts.safeRecipient)) {
    return incomplete('No valid treasury address is configured. Enter a recipient address explicitly.');
  }

  const recipient = normalizeSuiAddress(explicit ? destination : opts.safeRecipient);
  if (!explicit) {
    notes.push(
      swapMode && !destination
        ? `The example uses the first approved recipient ${shortAddress(recipient)} for its input leg.`
        : `Treasury means the first approved recipient, ${shortAddress(recipient)}.`,
    );
  }

  let target = recipient;
  if (opts.tamperRecipient !== undefined) {
    if (!isValidSuiAddress(opts.tamperRecipient)) {
      return incomplete('The example recipient is invalid.');
    }
    target = normalizeSuiAddress(opts.tamperRecipient);
    notes.push('The example substitutes a different recipient in the proposed command.');
  }

  const commands: Proposal['intent']['commands'] = [{ kind: 'transfer', asset, to: target, amount }];
  if (swapMode) {
    commands.push({ kind: 'moveCall', packageId: normalizeSuiAddress(opts.safePackage), module: 'router', function: 'swap_exact_input' });
  }
  return {
    raw,
    kind: action,
    confidence: explicit && !swapMode ? 'high' : 'medium',
    notes,
    advisoryOnlySwap: swapMode,
    proposal: {
      ...base,
      intent: {
        action,
        commands,
        summary: swapMode ? `Swap up to ${amountLabel} for USDC` : `Send ${amountLabel} to ${shortAddress(recipient)}`,
      },
      declared: { action, asset, amount, recipient },
    },
  };
}
