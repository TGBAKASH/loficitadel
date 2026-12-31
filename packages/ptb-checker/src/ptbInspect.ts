import { bcs } from '@mysten/sui/bcs';
import { TransactionDataBuilder } from '@mysten/sui/transactions';
import { fromBase58, fromBase64, MOCKED_GAS_OBJECT_ID, SUI_DECIMALS } from '@mysten/sui/utils';
import { buildPtbGraph } from './ptbGraph.js';
import { extractPackagesFromStructTags, normalizeHexAddress64 } from './structTag.js';
import type { PaymentIntent, PtbArgument, PtbCommand, PtbInput, PtbLimits, PtbReport } from './ptbTypes.js';
import { decodeWire, WireError } from './ptbWire.js';

type Wire = ReturnType<typeof decodeWire>;
type Arg = typeof bcs.Argument.$inferType;
type Finding = (code: string, message: string, node?: string) => void;

const MAX_U64 = (1n << 64n) - 1n;

export const SENSITIVE_CAP_RE =
  /(TreasuryCap|UpgradeCap|DenyCap(V2)?|AdminCap|OwnerCap|GuardianCap|AgentCap|MintCap|KioskOwnerCap|Publisher|set_authorized|transfer_cap|make_immutable|authorize_upgrade|commit_upgrade|destroy_genesis)/i;

function shortAddress(address: string, size = 6): string {
  const norm = normalizeHexAddress64(address) ?? address;
  return `${norm.slice(0, size + 2)}…${norm.slice(-size)}`;
}

function emptyReport(byteLength: number): PtbReport {
  return {
    ok: false,
    decoded: false,
    issues: [],
    byteLength,
    digest: null,
    sender: null,
    recipient: null,
    amount: null,
    asset: null,
    gasOwner: null,
    gasPrice: null,
    gasBudget: null,
    gasPayments: [],
    expiration: null,
    inputs: [],
    commands: [],
    packages: [],
    moveCalls: [],
    transfers: [],
    sensitiveCapHits: [],
    hasReservationTrailer: false,
    nodes: [],
    edges: [],
  };
}

function nonZeroAddress(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const norm = normalizeHexAddress64(value);
  return norm && BigInt(norm) !== 0n ? norm : null;
}

/**
 * SDK v3 coin-reservation references encode a 20-byte `0xac` trailer inside
 * the 32-byte digest field; they do NOT identify real on-chain coin objects.
 */
export function hasReservationTrailer(digestBase58: string): boolean {
  try {
    const raw = fromBase58(digestBase58);
    return raw.length === 32 && raw.subarray(12).every((b) => b === 0xac);
  } catch {
    return false;
  }
}

function inputRecord(input: Wire['inputs'][number], index: number): PtbInput {
  if (input.$kind === 'Pure') return { index, kind: 'Pure', bytes: fromBase64(input.Pure.bytes).length };
  if (input.$kind === 'FundsWithdrawal') {
    const { reservation, withdrawFrom, typeArg } = input.FundsWithdrawal;
    return {
      index,
      kind: 'FundsWithdrawal',
      withdrawal: {
        source: withdrawFrom.$kind,
        amount: reservation.MaxAmountU64,
        coinType: typeArg.Balance,
        ...withdrawFrom.SenderAllowance,
        ...withdrawFrom.FrozenAddress,
      },
    };
  }
  const ref = input.Object;
  if (ref.$kind === 'SharedObject') {
    const shared = ref.SharedObject;
    return {
      index,
      kind: ref.$kind,
      objectId: shared.objectId,
      initialSharedVersion: shared.initialSharedVersion,
      access: shared.mutability ?? (shared.mutable ? 'Mutable' : 'Immutable'),
    };
  }
  return { index, kind: ref.$kind, ...(ref.ImmOrOwnedObject ?? ref.Receiving) };
}

function typedInput(wire: Wire, report: PtbReport, arg: Arg, kind: 'u64' | 'address'): string | null {
  if (arg.$kind !== 'Input') return null;
  const item = report.inputs[arg.Input];
  const pure = wire.inputs[arg.Input]?.Pure;
  if (!item || !pure || item.bytes !== (kind === 'u64' ? 8 : 32)) return null;
  item.valueType = kind;
  const raw = fromBase64(pure.bytes);
  item.value = kind === 'u64' ? bcs.U64.parse(raw) : bcs.Address.parse(raw);
  return item.value;
}

function intactAmount(objects: Arg[], index: number, wire: Wire, report: PtbReport): string | null {
  const split = wire.commands[index - 1]?.SplitCoins;
  if (!objects.length || split?.coin.$kind !== 'GasCoin') return null;
  let total = 0n;
  const seen = new Set<number>();
  for (const arg of objects) {
    if (arg.$kind !== 'NestedResult' || arg.NestedResult[0] !== index - 1) return null;
    const output = arg.NestedResult[1];
    if (seen.has(output)) return null;
    seen.add(output);
    const amountArg = split.amounts[output];
    const amount = amountArg && typedInput(wire, report, amountArg, 'u64');
    if (!amount) return null;
    total += BigInt(amount);
  }
  return total.toString();
}

function describeCommand(wire: Wire, report: PtbReport, index: number, issue: Finding, strictDirect: boolean): PtbCommand {
  const raw = wire.commands[index]!;
  const id = `command:${index}`;
  const cmd: PtbCommand = { index, kind: raw.$kind, summary: '', arguments: [], packages: [], typeArguments: [] };

  function argument(arg: Arg, role: string): PtbArgument {
    let source = 'gas';
    let result: number | null = null;
    if (arg.$kind === 'Input') {
      source = `input:${arg.Input}`;
      if (arg.Input >= wire.inputs.length) issue('INPUT_REFERENCE', 'The command refers to a missing input.', id);
    } else if (arg.$kind !== 'GasCoin') {
      const step = arg.$kind === 'Result' ? arg.Result : arg.NestedResult[0];
      if (arg.$kind === 'NestedResult') result = arg.NestedResult[1];
      source = `command:${step}`;
      const prior = wire.commands[step];
      if (
        !prior ||
        step >= index ||
        prior.TransferObjects ||
        prior.MergeCoins ||
        (prior.SplitCoins && (result === null ? prior.SplitCoins.amounts.length !== 1 : result >= prior.SplitCoins.amounts.length))
      ) {
        issue('RESULT_REFERENCE', 'The command refers to an unavailable result.', id);
      }
    }
    const item = { source, result, role };
    cmd.arguments.push(item);
    return item;
  }

  switch (raw.$kind) {
    case 'SplitCoins': {
      const { coin, amounts } = raw.SplitCoins;
      argument(coin, 'coin');
      const values = amounts.map((arg) => {
        argument(arg, 'amount');
        return typedInput(wire, report, arg, 'u64');
      });
      cmd.summary =
        coin.$kind === 'GasCoin' && values.length === 1 && values[0] !== null
          ? `Split ${values[0]} MIST from the gas coin.`
          : `Split a coin into ${amounts.length} output(s).`;
      break;
    }
    case 'TransferObjects': {
      const { objects, address } = raw.TransferObjects;
      const refs = objects.map((arg) => argument(arg, 'object'));
      argument(address, 'destination');
      const recipient = typedInput(wire, report, address, 'address');
      const amount = intactAmount(objects, index, wire, report);
      report.transfers.push({ index, recipient, amount, objects: refs, asset: amount === null ? null : 'SUI' });
      cmd.summary = `Send ${amount === null ? `${refs.length} object(s)` : `${amount} MIST`} to ${
        recipient ? shortAddress(recipient) : 'a computed or unknown address'
      }.`;
      if (strictDirect && !recipient) issue('RECIPIENT_UNRESOLVED', 'The transfer destination is not an exact address input.', id);
      if (strictDirect && amount === null) issue('OBJECT_TRANSFER', 'The objects are not intact outputs of a direct SUI gas split.', id);
      break;
    }
    case 'MoveCall': {
      const { package: packageId, module, function: fn, typeArguments } = raw.MoveCall;
      const target = `${packageId}::${module}::${fn}`;
      cmd.summary = target;
      cmd.packages.push(packageId);
      cmd.typeArguments = typeArguments;
      raw.MoveCall.arguments.forEach((arg, i) => argument(arg, `argument ${i}`));
      report.moveCalls.push({ index, packageId, module, function: fn, typeArguments, target });
      const capCheck = `${module}::${fn} ${typeArguments.join(' ')}`;
      if (SENSITIVE_CAP_RE.test(capCheck)) {
        report.sensitiveCapHits.push(`cmd:${index}:${target}`);
      }
      if (strictDirect) issue('MOVE_CALL', 'Direct SUI payments cannot call a Move function.', id);
      break;
    }
    case 'MergeCoins': {
      const { destination, sources } = raw.MergeCoins;
      argument(destination, 'destination');
      sources.forEach((arg) => argument(arg, 'source'));
      cmd.summary = `Merge ${sources.length} coin(s) into a destination coin.`;
      break;
    }
    case 'MakeMoveVec': {
      const { type, elements } = raw.MakeMoveVec;
      if (type) {
        cmd.typeArguments.push(type);
        if (SENSITIVE_CAP_RE.test(type)) report.sensitiveCapHits.push(`cmd:${index}:MakeMoveVec<${type}>`);
      }
      elements.forEach((arg) => argument(arg, 'element'));
      cmd.summary = `Assemble ${elements.length} value(s) into a Move vector.`;
      break;
    }
    case 'Publish':
    case 'Upgrade': {
      const { modules, dependencies } = raw.Publish ?? raw.Upgrade;
      if (raw.Upgrade) {
        argument(raw.Upgrade.ticket, 'upgrade ticket');
        cmd.packages.push(raw.Upgrade.package);
      }
      cmd.packages.push(...dependencies);
      cmd.moduleCount = modules.length;
      cmd.summary = `${raw.$kind} ${modules.length} Move module(s).`;
      report.sensitiveCapHits.push(`cmd:${index}:${raw.$kind}`);
      if (strictDirect) issue('PACKAGE_WRITE', 'The transaction would publish or upgrade a Move package.', id);
      break;
    }
  }
  cmd.packages = [...new Set([...cmd.packages, ...extractPackagesFromStructTags(cmd.typeArguments)])];
  if (strictDirect && (index > 1 || cmd.kind !== (index === 0 ? 'SplitCoins' : 'TransferObjects'))) {
    issue('UNEXPECTED_COMMAND', 'This command is outside the two-step payment.', id);
  }
  return cmd;
}

/**
 * Generalized canonical raw-BCS PTB decoder for BOTH Sui Mainnet and Testnet.
 * Performs bounded framing, canonical BCS round-trip check, `0xac` reservation-trailer
 * detection, and privileged capability tagging across all 8 Cap/Publisher types.
 */
export function decodePtb(source: Uint8Array, limits?: Partial<PtbLimits>): PtbReport {
  const byteLength = source instanceof Uint8Array ? source.byteLength : 0;
  try {
    const wire = decodeWire(source, limits);
    const { bytes, sender, gasData, inputs, commands, expiration } = wire;
    const report: PtbReport = {
      ...emptyReport(byteLength),
      decoded: true,
      digest: TransactionDataBuilder.getDigestFromBytes(bytes),
      sender,
      gasOwner: gasData.owner,
      gasPrice: gasData.price,
      gasBudget: gasData.budget,
      gasPayments: gasData.payment,
      expiration,
      inputs: inputs.map(inputRecord),
    };
    const noted = new Set<string>();
    const issue: Finding = (code, message, node) => {
      const key = `${code}/${node ?? ''}`;
      if (noted.has(key)) return;
      noted.add(key);
      report.issues.push(node ? { code, message, node } : { code, message });
    };
    for (const [i, ref] of gasData.payment.entries()) {
      if (hasReservationTrailer(ref.digest)) {
        report.hasReservationTrailer = true;
        issue('GAS_RESERVATION_TRAILER', 'Gas input carries synthetic 0xac coin-reservation trailer.', `gas:${i}`);
      }
    }
    for (const input of report.inputs) {
      if (input.withdrawal && SENSITIVE_CAP_RE.test(input.withdrawal.coinType)) {
        report.sensitiveCapHits.push(`input:${input.index}:${input.withdrawal.coinType}`);
      }
      if (input.digest && hasReservationTrailer(input.digest)) {
        report.hasReservationTrailer = true;
        issue('OBJECT_RESERVATION_TRAILER', 'Input object carries synthetic 0xac coin-reservation trailer.', `input:${input.index}`);
      }
    }
    report.commands = commands.map((_, i) => describeCommand(wire, report, i, issue, false));
    report.packages = [
      ...new Set([
        ...report.commands.flatMap((cmd) => cmd.packages),
        ...report.inputs.flatMap((item) => (item.withdrawal ? extractPackagesFromStructTags([item.withdrawal.coinType]) : [])),
      ]),
    ];
    if (report.transfers.length === 1) {
      const { recipient, amount, asset } = report.transfers[0]!;
      Object.assign(report, { recipient, amount, asset });
    }
    report.sensitiveCapHits = [...new Set(report.sensitiveCapHits)];
    report.ok = report.issues.length === 0;
    Object.assign(report, buildPtbGraph(report));
    return report;
  } catch (error) {
    const report = emptyReport(byteLength);
    report.issues.push(
      error instanceof WireError
        ? { code: error.code, message: error.message }
        : { code: 'BCS_INVALID', message: 'Could not validate the complete Sui transaction bytes.' },
    );
    return report;
  }
}

/**
 * Legacy-compatible strict 2-command direct native SUI transfer inspector
 * (generalized to accept both `mainnet` and `testnet`).
 */
export function inspectPtb(source: Uint8Array, expected?: PaymentIntent, limits?: Partial<PtbLimits>): PtbReport {
  const byteLength = source instanceof Uint8Array ? source.byteLength : 0;
  try {
    const wire = decodeWire(source, limits);
    const { bytes, sender, gasData, inputs, commands, expiration } = wire;
    const report: PtbReport = {
      ...emptyReport(byteLength),
      decoded: true,
      digest: TransactionDataBuilder.getDigestFromBytes(bytes),
      sender,
      gasOwner: gasData.owner,
      gasPrice: gasData.price,
      gasBudget: gasData.budget,
      gasPayments: gasData.payment,
      expiration,
      inputs: inputs.map(inputRecord),
    };
    const noted = new Set<string>();
    const issue: Finding = (code, message, node) => {
      const key = `${code}/${node ?? ''}`;
      if (noted.has(key)) return;
      noted.add(key);
      report.issues.push(node ? { code, message, node } : { code, message });
    };
    report.commands = commands.map((_, i) => describeCommand(wire, report, i, issue, true));
    report.packages = [
      ...new Set([
        ...report.commands.flatMap((cmd) => cmd.packages),
        ...report.inputs.flatMap((item) => (item.withdrawal ? extractPackagesFromStructTags([item.withdrawal.coinType]) : [])),
      ]),
    ];
    if (report.transfers.length === 1) {
      const { recipient, amount, asset } = report.transfers[0]!;
      Object.assign(report, { recipient, amount, asset });
    }

    if (expiration.kind !== 'Epoch') issue('EXPIRATION_UNSUPPORTED', 'A direct payment must expire at a specific epoch.');
    if (gasData.owner !== sender) issue('GAS_OWNER', 'Sponsored payments are outside this review.', 'gas');
    if (BigInt(gasData.price) === 0n || BigInt(gasData.budget) < BigInt(gasData.price)) {
      issue('GAS_TERMS', 'The gas price or budget is invalid.', 'gas');
    }
    if (!gasData.payment.length && !expected?.allowAddressBalanceGas) {
      issue('GAS_PAYMENT', 'Use sender-owned SUI coins. Address-balance gas is not enabled for this profile.', 'gas');
    }
    const seen = new Set<string>();
    for (const [i, ref] of gasData.payment.entries()) {
      const reservation = hasReservationTrailer(ref.digest);
      if (reservation) report.hasReservationTrailer = true;
      if (!nonZeroAddress(ref.objectId) || ref.objectId === MOCKED_GAS_OBJECT_ID || ref.version === '0' || reservation || seen.has(ref.objectId)) {
        issue('GAS_REFERENCE', 'A gas input is invalid, substituted, reserved or duplicated.', `gas:${i}`);
      }
      seen.add(ref.objectId);
    }
    if (inputs.length !== 2) issue('INPUT_COUNT', 'A direct payment has exactly two inputs.');
    for (const [index, input] of inputs.entries()) {
      if (!input.Pure || index > 1) issue('UNEXPECTED_INPUT', 'This input is not part of the intended payment.', `input:${index}`);
    }
    if (commands.length !== 2) issue('COMMAND_COUNT', 'A direct payment has exactly one split and one transfer.');
    const split = commands[0]?.SplitCoins;
    const send = commands[1]?.TransferObjects;
    const output = send?.objects[0]?.NestedResult;
    if (split?.coin.$kind !== 'GasCoin' || split.amounts.length !== 1 || split.amounts[0]?.Input !== 0) {
      issue('SPLIT', 'Expected one exact amount from the sender’s SUI gas coin.', 'command:0');
    }
    if (!send || send.address.Input !== 1 || send.objects.length !== 1 || output?.[0] !== 0 || output[1] !== 0) {
      issue('TRANSFER', 'Expected a single transfer of exactly the first split result.', 'command:1');
    }

    if (!expected) {
      issue('INTENT_MISSING', 'No independent payment instruction was supplied for comparison.');
    } else {
      const expSender = nonZeroAddress(expected.sender);
      const expRecipient = nonZeroAddress(expected.recipient);
      if (!expSender || expSender !== report.sender) issue('SENDER', 'The sender does not match the expected wallet.', 'sender');
      if (!expRecipient || expRecipient !== report.recipient || expSender === expRecipient) {
        issue('RECIPIENT', 'The payment must go to exactly the requested recipient, distinct from the sender.', 'command:1');
      }
      if (typeof expected.amount !== 'string' || !/^[1-9]\d{0,19}$/.test(expected.amount) || BigInt(expected.amount) > MAX_U64 || expected.amount !== report.amount) {
        issue('AMOUNT', 'The exact amount in MIST differs from the requested payment or is invalid.', 'command:0');
      }
      if (report.asset !== 'SUI' || (expected.asset !== undefined && expected.asset !== 'SUI')) {
        issue('ASSET', 'Only a direct transfer of native SUI is supported.', 'command:0');
      }
      if (expected.decimals !== undefined && expected.decimals !== SUI_DECIMALS) {
        issue('DECIMALS', 'One SUI must be represented by exactly 1,000,000,000 MIST.', 'command:0');
      }
      if (expected.network !== undefined && expected.network !== 'mainnet' && expected.network !== 'testnet') {
        issue('NETWORK', 'The selected network must be Sui Mainnet or Testnet.');
      }
      if (expected.epoch !== undefined && (report.expiration?.kind !== 'Epoch' || report.expiration.maxEpoch !== expected.epoch)) {
        issue('EPOCH', 'The transaction does not expire in the selected epoch.');
      }
    }

    report.sensitiveCapHits = [...new Set(report.sensitiveCapHits)];
    report.ok = report.issues.length === 0;
    Object.assign(report, buildPtbGraph(report));
    return report;
  } catch (error) {
    const report = emptyReport(byteLength);
    report.issues.push(
      error instanceof WireError
        ? { code: error.code, message: error.message }
        : { code: 'BCS_INVALID', message: 'Could not validate the complete Sui transaction bytes.' },
    );
    return report;
  }
}
