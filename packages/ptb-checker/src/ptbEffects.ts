import { compareBcsBytes } from '@mysten/sui/bcs';
import type { SuiClientTypes } from '@mysten/sui/client';
import { isValidTransactionDigest, MOCKED_GAS_OBJECT_ID } from '@mysten/sui/utils';
import { inspectPtb } from './ptbInspect.js';
import { isCanonicalNativeSuiTypeTag } from './structTag.js';
import type { PaymentIntent, PtbBalance, PtbEffects, PtbGas, PtbObject, PtbOwnerKind, PtbReport } from './ptbTypes.js';
import { decodeEffectWire } from './ptbWire.js';

const MAX_U64 = (1n << 64n) - 1n;

export const PTB_INCLUDE = Object.freeze({
  bcs: true,
  balanceChanges: true,
  effects: true,
  events: true,
  objectTypes: true,
} as const);

const SUI = '0x2::sui::SUI';
const COIN = '0x2::coin::Coin<0x2::sui::SUI>';
type Row = SuiClientTypes.Transaction<typeof PTB_INCLUDE>;
type Changed = SuiClientTypes.ChangedObject;
type Finding = (code: string, message: string) => void;
const gasKeys = ['computationCost', 'storageCost', 'storageRebate', 'nonRefundableStorageFee'] as const;
const objectKeys = [
  'objectId',
  'type',
  'role',
  'operation',
  'inputOwner',
  'outputOwner',
  'inputOwnerKind',
  'outputOwnerKind',
  'inputVersion',
  'outputVersion',
  'inputDigest',
  'outputDigest',
] as const;

function empty(phase: PtbEffects['phase']): PtbEffects {
  return {
    phase,
    ok: false,
    verified: false,
    status: 'unverified',
    issues: [],
    digest: null,
    epoch: null,
    gas: null,
    fee: null,
    balances: [],
    objects: [],
    checkpoint: null,
    timestampMs: null,
    matchesSimulation: null,
  };
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function uint(value: unknown): value is string {
  return typeof value === 'string' && /^(0|[1-9]\d{0,19})$/.test(value) && BigInt(value) <= MAX_U64;
}
function validAmount(value: unknown): value is string {
  return typeof value === 'string' && /^(0|-?[1-9]\d{0,38})$/.test(value) && BigInt(value) >= -(1n << 127n) && BigInt(value) < 1n << 127n;
}
function address(value: unknown): value is string {
  return typeof value === 'string' && /^0x[0-9a-f]{64}$/.test(value);
}
function digest(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 44 && isValidTransactionDigest(value);
}
function ownedBy(owner: Changed['inputOwner'], account: string | null) {
  return !!account && owner?.$kind === 'AddressOwner' && owner.AddressOwner === account && Object.keys(owner).every((k) => k === '$kind' || k === 'AddressOwner');
}
function ownerAddress(owner: Changed['inputOwner']) {
  return owner?.$kind === 'AddressOwner' && address(owner.AddressOwner) ? owner.AddressOwner : null;
}
function ownerKind(owner: Changed['inputOwner']): PtbOwnerKind | null {
  if (!owner) return null;
  switch (owner.$kind) {
    case 'AddressOwner':
    case 'ObjectOwner':
    case 'Shared':
    case 'Immutable':
    case 'ConsensusAddressOwner':
      return owner.$kind;
    default:
      return 'Unknown';
  }
}
function ownerId(owner: Changed['inputOwner']) {
  if (owner?.$kind === 'ObjectOwner' && address(owner.ObjectOwner)) return owner.ObjectOwner;
  if (owner?.$kind === 'ConsensusAddressOwner' && address(owner.ConsensusAddressOwner?.owner)) return owner.ConsensusAddressOwner.owner;
  return ownerAddress(owner);
}
function suiCoinType(value: unknown): value is string {
  return typeof value === 'string' && /^0x0{0,63}2::coin::Coin<0x0{0,63}2::sui::SUI>$/.test(value);
}
function displayType(value: unknown) {
  return typeof value === 'string' && value.length <= 320 && /^0x[0-9a-f]{1,64}::[A-Za-z_][A-Za-z0-9_]*::[A-Za-z_][A-Za-z0-9_:<>,]*$/.test(value)
    ? value
    : null;
}
function sameGas(a: PtbGas | null, b: PtbGas | null) {
  return !!a && !!b && gasKeys.every((key) => a[key] === b[key]);
}

function inspectGas(data: PtbGas, budget: string, report: PtbEffects, issue: Finding) {
  if (!data || !gasKeys.every((k) => uint(data[k]))) {
    issue('GAS_INCOMPLETE', 'The provider did not return a complete gas summary.');
    return;
  }
  const { computationCost, storageCost, storageRebate, nonRefundableStorageFee } = data;
  const fee = BigInt(computationCost) + BigInt(storageCost) - BigInt(storageRebate);
  if (BigInt(computationCost) > BigInt(budget) || fee > BigInt(budget)) {
    issue('GAS_OVER_BUDGET', 'Reported gas exceeds the exact transaction budget.');
  }
  report.gas = { computationCost, storageCost, storageRebate, nonRefundableStorageFee };
  report.fee = fee.toString();
}

function inspectBalances(changes: Row['balanceChanges'], tx: PtbReport, success: boolean, report: PtbEffects, issue: Finding) {
  if (!Array.isArray(changes) || !changes.length || changes.length > 64) {
    issue('BALANCES_MISSING', 'The response lacks a bounded list of SUI balance changes.');
    return;
  }
  const totals = new Map<string, string>();
  for (const row of changes) {
    if (!row || !address(row.address) || !validAmount(row.amount) || typeof row.coinType !== 'string') {
      issue('BALANCE_TYPE', 'A balance change has an invalid owner, asset or amount.');
      continue;
    }
    if (!isCanonicalNativeSuiTypeTag(row.coinType)) {
      issue('BALANCE_TYPE', 'A balance change is not denominated in native SUI.');
      const coinType = displayType(row.coinType);
      if (coinType) report.balances.push({ address: row.address, amount: row.amount, coinType });
      continue;
    }
    if (totals.has(row.address)) issue('DUPLICATE_BALANCE', 'An account has more than one SUI balance change.');
    totals.set(row.address, row.amount);
    report.balances.push({ address: row.address, amount: row.amount, coinType: SUI });
  }
  if (report.fee === null) return;
  const debit = -(success ? BigInt(tx.amount!) : 0n) - BigInt(report.fee);
  if (totals.size !== (success ? 2 : 1) || totals.get(tx.sender!) !== String(debit) || (success && totals.get(tx.recipient!) !== tx.amount)) {
    issue(
      'BALANCE_MISMATCH',
      success
        ? 'The recipient credit or the sender’s payment plus fee does not match the instruction.'
        : 'The reported failure has effects beyond a gas-only change to the sender.',
    );
  }
  report.balances.sort((a, b) => (a.address < b.address ? -1 : a.address === b.address ? 0 : 1));
}

function sameChange(a: Changed, b: Changed) {
  return (
    a.objectId === b.objectId &&
    a.idOperation === b.idOperation &&
    a.inputState === b.inputState &&
    a.inputDigest === b.inputDigest &&
    a.inputVersion === b.inputVersion &&
    a.outputState === b.outputState &&
    a.outputDigest === b.outputDigest &&
    a.outputVersion === b.outputVersion &&
    ownedBy(a.inputOwner, ownerAddress(b.inputOwner)) &&
    ownedBy(a.outputOwner, ownerAddress(b.outputOwner))
  );
}

function inspectObjects(row: Row, tx: PtbReport, success: boolean, report: PtbEffects, issue: Finding) {
  const { changedObjects: changes, gasObject, lamportVersion } = row.effects;
  const refs = new Map(tx.gasPayments.map((ref, index) => [ref.objectId, { ref, index }]));
  if (!Array.isArray(changes) || !changes.length || changes.length > 512 || !record(row.objectTypes)) {
    issue('OBJECTS_MISSING', 'No complete set of changed Sui objects and types is available.');
    return;
  }
  const highest = tx.gasPayments.reduce((v, ref) => (BigInt(ref.version) > v ? BigInt(ref.version) : v), 0n);
  if (!uint(lamportVersion) || BigInt(lamportVersion) !== highest + 1n) {
    issue('OBJECT_VERSION', 'The write version is inconsistent with the input gas coins.');
  }
  const seen = new Set<string>();
  let created = 0;
  for (const c of changes) {
    if (!c || !address(c.objectId) || c.objectId === MOCKED_GAS_OBJECT_ID || seen.has(c.objectId)) {
      issue('OBJECT_ID', 'An object identifier is invalid, substituted or repeated.');
      continue;
    }
    seen.add(c.objectId);
    const { objectId } = c;
    const gas = refs.get(objectId);
    const type = row.objectTypes[objectId];
    const role = gas ? (gas.index === 0 ? 'gas' : 'merged') : success && c.idOperation === 'Created' && created === 0 ? 'payment' : 'unexpected';
    const operation = c.idOperation === 'Created' || c.idOperation === 'Deleted' || c.idOperation === 'None' ? c.idOperation : 'Unknown';
    report.objects.push({
      objectId,
      role,
      operation,
      type: suiCoinType(type) ? COIN : displayType(type),
      inputOwner: ownerId(c.inputOwner),
      outputOwner: ownerId(c.outputOwner),
      inputOwnerKind: ownerKind(c.inputOwner),
      outputOwnerKind: ownerKind(c.outputOwner),
      inputVersion: uint(c.inputVersion) ? c.inputVersion : null,
      outputVersion: uint(c.outputVersion) ? c.outputVersion : null,
      inputDigest: digest(c.inputDigest) ? c.inputDigest : null,
      outputDigest: digest(c.outputDigest) ? c.outputDigest : null,
    });
    if (!Object.hasOwn(row.objectTypes, objectId) || !suiCoinType(type)) {
      issue('OBJECT_TYPE', 'Each changed object must be identified as a native SUI coin.');
    }
    if (role === 'unexpected') {
      issue('OBJECT_EXTRA', 'The transaction changes another object outside the payment and gas coins.');
      continue;
    }
    if (gas) {
      if (c.inputState !== 'Exists' || !ownedBy(c.inputOwner, tx.sender) || c.inputVersion !== gas.ref.version || c.inputDigest !== gas.ref.digest) {
        issue('GAS_INPUT', 'A gas input’s owner, version or digest differs from the selected coin.');
      }
      if (role === 'gas' && (!gasObject || !sameChange(gasObject, c))) {
        issue('GAS_OBJECT', 'The reported gas object does not match the primary gas coin update.');
      }
    } else {
      created += 1;
      if (c.inputState !== 'DoesNotExist' || c.inputVersion !== null || c.inputDigest !== null || c.inputOwner !== null) {
        issue('PAYMENT_OBJECT', 'The payment must create a new coin without a prior owner.');
      }
    }
    if (role === 'merged') {
      if (operation !== 'Deleted' || c.outputState !== 'DoesNotExist' || c.outputOwner !== null || c.outputVersion !== null || c.outputDigest !== null) {
        issue('GAS_MERGE', 'Only the additional selected gas coins may be consumed by gas merging.');
      }
      continue;
    }
    if (operation !== (role === 'gas' ? 'None' : 'Created') || c.outputState !== 'ObjectWrite' || c.outputVersion !== lamportVersion || !digest(c.outputDigest)) {
      issue('OBJECT_WRITE', 'A SUI coin write is incomplete or has an unexpected operation.');
    }
    if (!ownedBy(c.outputOwner, role === 'gas' ? tx.sender : tx.recipient)) {
      issue('OBJECT_OWNER', 'The gas coin must stay with its owner and the new coin must belong to the recipient.');
    }
  }
  if (created !== Number(success) || tx.gasPayments.some((ref) => !seen.has(ref.objectId)) || Object.keys(row.objectTypes).some((id) => !seen.has(id))) {
    issue('OBJECT_SET', 'The changed object set differs from the selected gas inputs and expected payment.');
  }
  report.objects.sort((a, b) => (a.objectId < b.objectId ? -1 : a.objectId === b.objectId ? 0 : 1));
}

function consistentBytes(row: Row, success: boolean): boolean {
  const e = row.effects;
  const bytes = e.bcs;
  if (!bytes) return false;
  try {
    const v = decodeEffectWire(bytes);
    if (
      (v.status.$kind === 'Success') !== success ||
      v.transactionDigest !== e.transactionDigest ||
      v.executedEpoch !== row.epoch ||
      !sameGas(v.gasUsed, e.gasUsed) ||
      v.eventsDigest !== null ||
      v.gasObjectIndex === null ||
      v.changedObjects[v.gasObjectIndex]?.objectId !== e.gasObject?.objectId ||
      v.lamportVersion !== e.lamportVersion ||
      v.unchangedConsensusObjects.length > 0 ||
      v.auxDataDigest !== e.auxiliaryDataDigest ||
      v.dependencies.length !== e.dependencies.length ||
      v.dependencies.some((d, i) => d !== e.dependencies[i]) ||
      v.changedObjects.length !== e.changedObjects.length
    ) {
      return false;
    }
    return v.changedObjects.every((entry, i) => {
      const c = e.changedObjects[i]!;
      const input = entry.inputState.Exist;
      const out = entry.outputState.ObjectWrite;
      return (
        c.objectId === entry.objectId &&
        c.idOperation === entry.idOperation.$kind &&
        (input
          ? c.inputState === 'Exists' &&
            c.inputVersion === input.version &&
            c.inputDigest === input.digest &&
            input.owner.AddressOwner === ownerAddress(c.inputOwner)
          : c.inputState === 'DoesNotExist') &&
        (out
          ? c.outputState === 'ObjectWrite' && c.outputDigest === out.digest && out.owner.AddressOwner === ownerAddress(c.outputOwner)
          : entry.outputState.$kind === 'NotExist' && c.outputState === 'DoesNotExist')
      );
    });
  } catch {
    return false;
  }
}

function sameBalances(a: PtbBalance[], b: PtbBalance[]) {
  return Array.isArray(a) && a.length === b.length && b.every((item, i) => item.address === a[i]?.address && item.amount === a[i]?.amount && item.coinType === a[i]?.coinType);
}
function sameObjects(a: PtbObject[], b: PtbObject[]) {
  return Array.isArray(a) && a.length === b.length && b.every((item, i) => objectKeys.every((key) => item[key] === a[i]?.[key]));
}

function compareSimulation(previous: PtbEffects | undefined, current: PtbEffects, issue: Finding) {
  if (
    previous?.phase !== 'simulation' ||
    previous.ok !== true ||
    previous.verified !== true ||
    previous.status !== 'success' ||
    previous.digest !== current.digest ||
    previous.epoch !== current.epoch ||
    previous.checkpoint !== null ||
    previous.timestampMs !== null ||
    previous.matchesSimulation !== null ||
    !Array.isArray(previous.issues) ||
    previous.issues.length !== 0
  ) {
    issue('SIMULATION_MISSING', 'No successful simulation bound to the exact transaction and epoch is available.');
    return;
  }
  if (current.status === 'failed') {
    current.matchesSimulation = false;
    issue('EXECUTION_FAILED', 'The checkpoint confirms a failed payment.');
    return;
  }
  if (current.fee !== previous.fee || !sameGas(previous.gas, current.gas)) {
    issue('SIMULATION_FEE_CHANGED', 'Final network costs differ from the simulation.');
  }
  if (!sameBalances(previous.balances, current.balances)) {
    issue('SIMULATION_BALANCES_CHANGED', 'The final balances differ from those shown before approval.');
  }
  if (!sameObjects(previous.objects, current.objects)) {
    issue('SIMULATION_OBJECTS_CHANGED', 'The final coin identities, versions, digests or owners differ from the simulation.');
  }
  current.matchesSimulation = current.issues.length === 0;
}

function verify(phase: PtbEffects['phase'], expected: PaymentIntent, bytes: Uint8Array, result: unknown, simulation?: PtbEffects): PtbEffects {
  const report = empty(phase);
  const seen = new Set<string>();
  const issue: Finding = (code, message) => {
    if (seen.has(code)) return;
    seen.add(code);
    report.issues.push({ code, message });
  };
  const tx = inspectPtb(bytes, expected);
  if (!tx.ok) return { ...report, issues: tx.issues };
  const dry = phase === 'simulation';
  try {
    const success = record(result) && result.$kind === 'Transaction';
    if (!record(result) || (!success && result.$kind !== 'FailedTransaction') || result[success ? 'FailedTransaction' : 'Transaction'] !== undefined) {
      issue('RESPONSE', 'The provider did not return a single transaction result.');
      return report;
    }
    const row = result[success ? 'Transaction' : 'FailedTransaction'] as Row;
    const e = row?.effects;
    const omittedDryDigest = dry && row?.digest === undefined;
    if (
      !e ||
      e.version !== 2 ||
      row.sender !== tx.sender ||
      (!omittedDryDigest && row.digest !== tx.digest) ||
      e.transactionDigest !== tx.digest ||
      !(row.bcs instanceof Uint8Array) ||
      row.bcs.length !== bytes.length ||
      compareBcsBytes(bytes, row.bcs) !== 0 ||
      row.status?.success !== success ||
      e.status?.success !== success ||
      (success ? row.status.error !== null || e.status.error !== null : !row.status.error || !e.status.error)
    ) {
      issue('TRANSACTION_BINDING', 'The returned bytes, digest, sender, status and effects must all identify this exact payment.');
      return report;
    }
    report.digest = tx.digest;
    if (!uint(row.epoch) || row.epoch !== tx.expiration!.maxEpoch) {
      issue('EFFECTS_EPOCH', 'The observed epoch differs from the transaction’s review epoch.');
    } else {
      report.epoch = row.epoch;
    }
    if (dry) {
      if (result.gasPaymentMocked !== false) issue('MOCK_GAS', 'Only simulations funded by real gas coins are eligible.');
      if (row.timestampMs !== null || row.checkpoint !== null) issue('SIMULATION_REPLAY', 'A recorded receipt cannot stand in for a new simulation.');
      if (!success) {
        issue('SIMULATION_FAILED', 'The dry run rejected the transaction.');
        report.status = 'failed';
        return report;
      }
    } else {
      if (
        result.gasPaymentMocked !== undefined ||
        !uint(row.checkpoint) ||
        row.checkpoint === '0' ||
        typeof row.timestampMs !== 'number' ||
        !Number.isSafeInteger(row.timestampMs) ||
        row.timestampMs <= 0 ||
        row.timestampMs > 8.64e15
      ) {
        issue('CHECKPOINT', 'A final result requires a real checkpoint number and timestamp.');
        return report;
      }
      report.checkpoint = row.checkpoint;
      report.timestampMs = row.timestampMs;
    }
    if (!Array.isArray(e.unchangedConsensusObjects) || e.unchangedConsensusObjects.length !== 0 || !Array.isArray(row.events) || row.events.length !== 0 || e.eventsDigest !== null) {
      issue('UNEXPECTED_ACTIVITY', 'A direct payment must not touch shared state or produce Move events.');
    }
    if (
      !Array.isArray(e.dependencies) ||
      e.dependencies.length > 512 ||
      e.dependencies.some((d) => !digest(d) || d === tx.digest) ||
      new Set(e.dependencies).size !== e.dependencies.length ||
      (e.auxiliaryDataDigest !== null && !digest(e.auxiliaryDataDigest))
    ) {
      issue('DEPENDENCIES', 'The provider returned inconsistent transaction dependencies.');
    }
    inspectGas(e.gasUsed, tx.gasBudget!, report, issue);
    inspectBalances(row.balanceChanges, tx, success, report, issue);
    inspectObjects(row, tx, success, report, issue);
    if (!consistentBytes(row, success)) {
      issue('EFFECTS_BCS', 'The raw Sui effects are missing or differ from the decoded changes.');
    }
    if (report.issues.length) return report;
    report.status = success ? 'success' : 'failed';
    report.verified = true;
    if (!dry) compareSimulation(simulation, report, issue);
    report.ok = success && report.issues.length === 0;
    return report;
  } catch {
    return { ...empty(phase), issues: [{ code: 'RESPONSE', message: 'The observation was incomplete or malformed.' }] };
  }
}

export function checkPtbSimulation(expected: PaymentIntent, bytes: Uint8Array, result: unknown): PtbEffects {
  return verify('simulation', expected, bytes, result);
}

export function checkPtbFinality(expected: PaymentIntent, bytes: Uint8Array, result: unknown, simulation: PtbEffects): PtbEffects {
  return verify('finality', expected, bytes, result, simulation);
}
