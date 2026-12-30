import { bcs, BcsType, compareBcsBytes } from '@mysten/sui/bcs';
import { DEFAULT_PTB_LIMITS, type PtbExpiration, type PtbLimits } from './ptbTypes.js';

export type DecodedTransactionData = typeof bcs.TransactionData.$inferType;
export type DecodedPtbPayload = NonNullable<DecodedTransactionData['V1']['kind']['ProgrammableTransaction']>;

export interface DecodedWireTransaction {
  bytes: Uint8Array;
  sender: string;
  gasData: DecodedTransactionData['V1']['gasData'];
  expiration: PtbExpiration;
  inputs: DecodedPtbPayload['inputs'];
  commands: DecodedPtbPayload['commands'];
}

/** Product limits for interactive inspection, independent of protocol maxima. */
export const PTB_MAX_BYTES = DEFAULT_PTB_LIMITS.maxBytes;

export class WireError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

function invalid(): never {
  throw new WireError('BCS_INVALID', 'The selected data is not a complete, canonical Sui programmable transaction.');
}

function oversized(): never {
  throw new WireError('BCS_LIMIT', 'The transaction exceeds the size or complexity limits of this inspector.');
}

/**
 * Sui TransactionData::V1 bounded framing pass. Checks envelope, ULEB lengths,
 * Move ASCII identifiers, nested type tag depth, and trailing bytes before SDK allocation.
 */
function checkShape(bytes: Uint8Array, limits: PtbLimits) {
  let pos = 0;
  let argumentsLeft = limits.arguments;
  let packagesLeft = limits.packages;
  let typesLeft = limits.typeTags;

  function skip(n: number) {
    pos += n;
    if (pos > bytes.length) invalid();
  }
  function tag(max: number): number {
    const value = bytes[pos++];
    if (value === undefined || value > max) invalid();
    return value;
  }
  function length(max: number) {
    let n = 0;
    for (let i = 0; i < 3; i += 1) {
      const b = bytes[pos++];
      if (b === undefined) invalid();
      n += (b & 127) * (1 << (7 * i));
      if (n > max) oversized();
      if (b < 128) {
        if (i > 0 && b === 0) invalid();
        return n;
      }
    }
    return oversized();
  }
  function vector(max: number, item: () => void) {
    const n = length(max);
    for (let i = 0; i < n; i += 1) item();
  }
  function name() {
    const n = length(limits.name);
    const start = pos;
    skip(n);
    if (!/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(String.fromCharCode(...bytes.subarray(start, pos)))) {
      throw new WireError('MOVE_IDENTIFIER', 'A package, module or function identifier is invalid.');
    }
  }
  function digest() {
    if (length(32) !== 32) invalid();
    skip(32);
  }
  function reference() {
    skip(32 + 8);
    digest();
  }
  function typeTag(depth = 0) {
    if (depth > limits.typeDepth || --typesLeft < 0) oversized();
    const kind = tag(10);
    if (kind === 6) typeTag(depth + 1);
    if (kind === 7) {
      skip(32);
      name();
      name();
      vector(limits.typeParameters, () => typeTag(depth + 1));
    }
  }
  function input() {
    switch (tag(2)) {
      case 0:
        skip(length(limits.pure));
        break;
      case 1: {
        if (tag(2) === 1) {
          skip(32 + 8);
          tag(2);
        } else {
          reference();
        }
        break;
      }
      case 2: {
        tag(0);
        skip(8);
        tag(0);
        typeTag();
        if (tag(3) >= 2) skip(64);
        break;
      }
    }
  }
  function argument() {
    if (--argumentsLeft < 0) oversized();
    const kind = tag(3);
    skip(kind === 0 ? 0 : kind === 3 ? 4 : 2);
  }
  function args() {
    vector(limits.arguments, argument);
  }
  function modules() {
    vector(256, () => skip(length(limits.maxBytes)));
    const n = length(packagesLeft);
    packagesLeft -= n;
    skip(n * 32);
  }
  function command() {
    switch (tag(6)) {
      case 0:
        skip(32);
        name();
        name();
        vector(limits.typeParameters, typeTag);
        args();
        break;
      case 1:
        args();
        argument();
        break;
      case 2:
      case 3:
        argument();
        args();
        break;
      case 4:
        modules();
        break;
      case 5:
        if (tag(1)) typeTag();
        args();
        break;
      case 6:
        modules();
        skip(32);
        argument();
        break;
    }
  }

  tag(0); // TransactionData::V1
  tag(0); // ProgrammableTransaction only
  vector(limits.inputs, input);
  vector(limits.commands, command);
  skip(32); // Sender
  vector(limits.gas, reference);
  skip(32 + 8 + 8); // Gas owner, price and budget
  const expiration = tag(3);
  if (expiration === 1) {
    const offset = pos;
    skip(8);
    if (new DataView(bytes.buffer, bytes.byteOffset + offset, 8).getBigUint64(0, true) > BigInt(Number.MAX_SAFE_INTEGER)) {
      invalid();
    }
  } else if (expiration === 2 || expiration === 3) {
    for (let i = 0; i < 4; i += 1) {
      if (tag(1)) skip(8);
    }
    digest();
    skip(4);
    if (expiration === 3 && tag(1)) {
      skip(8);
      skip(4 * length(512));
    }
  }
  if (pos !== bytes.length) invalid();
}

function readExpiration(exp: typeof bcs.TransactionExpiration.$inferType): PtbExpiration {
  const bounded = exp.ValidDuring ?? exp.Validity;
  return {
    kind: exp.$kind,
    minEpoch: bounded?.minEpoch ?? null,
    maxEpoch: exp.$kind === 'Epoch' ? String(exp.Epoch) : (bounded?.maxEpoch ?? null),
    minTimestamp: bounded?.minTimestamp ?? null,
    maxTimestamp: bounded?.maxTimestamp ?? null,
    chain: bounded?.chain ?? null,
    nonce: bounded?.nonce ?? null,
    allowedProposers: exp.Validity?.allowedProposers ?? null,
  };
}

export function decodeWire(source: Uint8Array, customLimits?: Partial<PtbLimits>): DecodedWireTransaction {
  const limits: PtbLimits = customLimits ? { ...DEFAULT_PTB_LIMITS, ...customLimits } : DEFAULT_PTB_LIMITS;
  if (!(source instanceof Uint8Array) || source.byteLength === 0) invalid();
  if (source.byteLength > limits.maxBytes) oversized();
  // Copy to prevent aliasing mutable caller Buffer memory.
  const bytes = new Uint8Array(source);
  checkShape(bytes, limits);
  const data = bcs.TransactionData.parse(bytes);
  const { sender, gasData, expiration, kind } = data.V1;
  if (
    !kind.ProgrammableTransaction ||
    compareBcsBytes(bytes, bcs.TransactionData.serialize(data, { maxSize: limits.maxBytes }).toBytes()) !== 0
  ) {
    invalid();
  }
  return { bytes, sender, gasData, expiration: readExpiration(expiration), ...kind.ProgrammableTransaction };
}

const boundedEffects = new BcsType<typeof bcs.TransactionEffects.$inferType, typeof bcs.TransactionEffects.$inferInput>({
  name: 'GlacierBoundedEffects',
  read(reader) {
    const read = reader.readULEB;
    let remaining = 8192;
    reader.readULEB = () => {
      const count = read.call(reader);
      if (count > 512 || --remaining < 0) oversized();
      return count;
    };
    try {
      return bcs.TransactionEffects.read(reader);
    } finally {
      reader.readULEB = read;
    }
  },
  write: (value, writer) => bcs.TransactionEffects.write(value, writer),
});

export interface DecodedEffectOwner {
  $kind: string;
  AddressOwner?: string;
  ObjectOwner?: string;
  Shared?: { initialSharedVersion: string };
  Immutable?: true;
  ConsensusAddressOwner?: { startVersion: string; owner: string };
  [key: string]: unknown;
}

export interface DecodedEffectChangedObject {
  objectId: string;
  inputState: {
    $kind: string;
    Exist?: {
      version: string;
      digest: string;
      owner: DecodedEffectOwner;
    };
  };
  outputState: {
    $kind: string;
    ObjectWrite?: {
      digest: string;
      owner: DecodedEffectOwner;
    };
  };
  idOperation: {
    $kind: string;
  };
}

/** Wire-independent V2 effects view so `dist/ptbWire.d.ts` never leaks `@mysten/bcs`. */
export interface DecodedEffectsV2 {
  status: { $kind: string };
  executedEpoch: string;
  gasUsed: {
    computationCost: string;
    storageCost: string;
    storageRebate: string;
    nonRefundableStorageFee: string;
  };
  transactionDigest: string;
  gasObjectIndex: number | null;
  eventsDigest: string | null;
  dependencies: string[];
  lamportVersion: string;
  changedObjects: DecodedEffectChangedObject[];
  unchangedConsensusObjects: Array<{ objectId: string }>;
  auxDataDigest: string | null;
}

export function decodeEffectWire(bytes: Uint8Array, maxBytes = PTB_MAX_BYTES): DecodedEffectsV2 {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0 || bytes.length > maxBytes) invalid();
  const parsed = boundedEffects.parse(bytes);
  if (!parsed.V2 || compareBcsBytes(bcs.TransactionEffects.serialize(parsed, { maxSize: maxBytes }).toBytes(), bytes) !== 0) {
    invalid();
  }
  return parsed.V2 as unknown as DecodedEffectsV2;
}
