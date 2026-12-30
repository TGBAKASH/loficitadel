import { extractPackagesFromStructTags } from './structTag.js';
import type { PtbEffects, PtbGraph, PtbInput, PtbNode, PtbReport } from './ptbTypes.js';

function describeInput(item: PtbInput): Pick<PtbNode, 'kind' | 'label' | 'detail'> {
  if (item.kind === 'Pure') {
    const value = item.value;
    return {
      kind: 'input',
      label: item.valueType === 'address' ? 'Address' : item.valueType === 'u64' ? 'Amount' : 'Pure input',
      detail: value ? (item.valueType === 'address' ? value : `${value} base units`) : `${item.bytes} raw bytes`,
    };
  }
  if (item.kind === 'FundsWithdrawal') {
    return {
      kind: 'input',
      label: 'Balance withdrawal',
      detail: `${item.withdrawal!.amount} base units · ${item.withdrawal!.coinType} · ${item.withdrawal!.source}`,
    };
  }
  const shared = item.kind === 'SharedObject';
  const version = shared ? `shared since v${item.initialSharedVersion} · ${item.access}` : `v${item.version}`;
  return {
    kind: shared ? 'shared' : 'object',
    label: shared ? 'Shared object' : item.kind === 'Receiving' ? 'Receiving object' : 'Owned or immutable',
    detail: `${item.objectId} · ${version}`,
  };
}

export function buildPtbGraph(report: PtbReport, effects?: PtbEffects | null): PtbGraph {
  const graph: PtbGraph = { nodes: [], edges: [] };
  if (!report.decoded) return graph;
  const flagged = new Set(report.issues.map((issue) => issue.node));
  const ids = new Set<string>();

  function node(id: string, kind: PtbNode['kind'], label: string, detail: string, warning = false) {
    if (ids.has(id)) return;
    ids.add(id);
    graph.nodes.push({ id, kind, label, detail, flagged: warning || flagged.has(id) });
  }
  function connect(from: string, to: string, label: string) {
    if (ids.has(from) && ids.has(to)) graph.edges.push({ from, to, label });
  }

  node('sender', 'sender', 'Sender', report.sender!);
  node('gas', 'gas', 'Gas coin', `Budget ${report.gasBudget} MIST · Owner ${report.gasOwner}`);
  if (report.gasOwner === report.sender) connect('sender', 'gas', 'pays gas');
  else {
    node('sponsor', 'sender', 'Gas sponsor', report.gasOwner!, true);
    connect('sponsor', 'gas', 'pays gas');
  }

  const gasRefs = new Map<string, string>();
  for (const [index, ref] of report.gasPayments.entries()) {
    const id = `gas:${index}`;
    gasRefs.set(ref.objectId, id);
    node(id, 'object', `Gas input ${index + 1}`, `${ref.objectId} · v${ref.version}`);
    connect(id, 'gas', index === 0 ? 'primary coin' : 'merged for gas');
  }
  for (const input of report.inputs) {
    const { kind, label, detail } = describeInput(input);
    node(`input:${input.index}`, kind, label, detail);
  }
  const packageIds = new Map<string, string>();
  for (const [index, key] of report.packages.entries()) {
    const id = `package:${index}`;
    packageIds.set(key, id);
    node(id, 'package', 'Package', key, true);
  }
  for (const input of report.inputs) {
    if (!input.withdrawal) continue;
    for (const typeId of extractPackagesFromStructTags([input.withdrawal.coinType])) {
      connect(packageIds.get(typeId)!, `input:${input.index}`, 'withdrawal type');
    }
  }
  for (const cmd of report.commands) {
    const id = `command:${cmd.index}`;
    node(id, 'command', cmd.kind, cmd.summary);
    for (const arg of cmd.arguments) {
      connect(arg.source, id, arg.role + (arg.result === null ? '' : ` · output ${arg.result}`));
    }
    for (const pkg of cmd.packages) connect(packageIds.get(pkg)!, id, 'package reference');
  }
  const recipients = new Map<string, string>();
  for (const transfer of report.transfers) {
    if (!transfer.recipient) continue;
    const id = `recipient:${transfer.index}`;
    node(id, 'recipient', 'Recipient', transfer.recipient);
    connect(`command:${transfer.index}`, id, transfer.amount ? `${transfer.amount} MIST` : 'object transfer');
    recipients.set(transfer.recipient, id);
  }

  if (!effects || !report.digest || effects.digest !== report.digest) return graph;
  const warn = !effects.ok || !effects.verified;
  const phase = effects.phase === 'finality' ? 'Checkpoint' : 'Simulation';
  function account(address: string) {
    if (address === report.sender) return 'sender';
    const known = recipients.get(address);
    if (known) return known;
    const id = `unexpected-account:${recipients.size}`;
    node(id, 'recipient', 'Unexpected account', address, true);
    recipients.set(address, id);
    return id;
  }
  for (const [i, item] of effects.objects.entries()) {
    const id = `effect:${i}`;
    const label = {
      gas: 'Gas coin update',
      merged: 'Merged coin',
      payment: 'Payment coin',
      unexpected: 'Unexpected object',
    }[item.role];
    const detail =
      `${phase} · ${item.objectId} · ${item.operation}` +
      (item.type ? ` · ${item.type}` : '') +
      (item.outputOwnerKind ? ` · ${item.outputOwnerKind}` : '') +
      (item.outputOwner ? ` ${item.outputOwner}` : '');
    node(id, 'effect', label, detail, warn || item.role === 'unexpected');
    const from = gasRefs.get(item.objectId);
    if (from) connect(from, id, 'object change');
    if (item.role === 'payment' && report.transfers.length === 1) {
      connect(`command:${report.transfers[0]!.index}`, id, 'created');
    }
    if (item.outputOwner && item.outputOwnerKind === 'AddressOwner') {
      connect(id, account(item.outputOwner), 'owned by');
    } else if (item.outputOwnerKind === 'ObjectOwner' && item.outputOwner) {
      node(`parent:${i}`, 'object', 'Unexpected parent', item.outputOwner, true);
      connect(id, `parent:${i}`, 'owned by');
    }
  }
  for (const [i, row] of effects.balances.entries()) {
    const id = `balance:${i}`;
    node(id, 'balance', 'Balance change', `${phase} · ${row.address} · ${row.amount} units of ${row.coinType}`, warn);
    connect(account(row.address), id, row.amount);
  }
  return graph;
}
