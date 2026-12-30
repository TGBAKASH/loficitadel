/** Wire-independent, JSON-safe PTB evidence types. Amounts and versions are decimal strings. */

export type SuiNetworkId = 'mainnet' | 'testnet';

export interface PtbLimits {
  readonly maxBytes: number;
  readonly inputs: number;
  readonly commands: number;
  readonly arguments: number;
  readonly packages: number;
  readonly typeTags: number;
  readonly gas: number;
  readonly typeDepth: number;
  readonly typeParameters: number;
  readonly pure: number;
  readonly name: number;
}

export const DEFAULT_PTB_LIMITS: PtbLimits = {
  maxBytes: 128 * 1024,
  inputs: 512,
  commands: 256,
  arguments: 2048,
  packages: 512,
  typeTags: 512,
  gas: 256,
  typeDepth: 16,
  typeParameters: 32,
  pure: 16 * 1024,
  name: 128,
};

export interface PaymentIntent {
  sender: string;
  recipient: string;
  amount: string;
  asset?: string;
  decimals?: number;
  network?: SuiNetworkId;
  epoch?: string;
  allowAddressBalanceGas?: boolean;
}

export interface PtbIssue {
  code: string;
  message: string;
  node?: string;
}

export interface PtbExpiration {
  kind: 'None' | 'Epoch' | 'ValidDuring' | 'Validity';
  minEpoch: string | null;
  maxEpoch: string | null;
  minTimestamp: string | null;
  maxTimestamp: string | null;
  chain: string | null;
  nonce: number | null;
  allowedProposers: { epoch: string; proposers: number[] } | null;
}

export interface PtbReference {
  objectId: string;
  version: string;
  digest: string;
}

export interface PtbInput {
  index: number;
  kind: 'Pure' | 'ImmOrOwnedObject' | 'SharedObject' | 'Receiving' | 'FundsWithdrawal';
  bytes?: number;
  valueType?: 'u64' | 'address';
  value?: string;
  objectId?: string;
  version?: string;
  digest?: string;
  initialSharedVersion?: string;
  access?: 'Mutable' | 'Immutable' | 'NonExclusiveWrite';
  withdrawal?: {
    source: 'Sender' | 'Sponsor' | 'SenderAllowance' | 'FrozenAddress';
    amount: string;
    coinType: string;
    funder?: string;
    allowance?: string;
    seizedFrom?: string;
    seizeAuth?: string;
  };
}

export interface PtbArgument {
  role: string;
  source: string;
  result: number | null;
}

export interface PtbCommand {
  index: number;
  kind: 'MoveCall' | 'TransferObjects' | 'SplitCoins' | 'MergeCoins' | 'Publish' | 'MakeMoveVec' | 'Upgrade';
  arguments: PtbArgument[];
  summary: string;
  packages: string[];
  typeArguments: string[];
  moduleCount?: number;
}

export interface PtbMoveCall {
  index: number;
  packageId: string;
  module: string;
  function: string;
  typeArguments: string[];
  target: string;
}

export interface PtbTransfer {
  index: number;
  recipient: string | null;
  objects: PtbArgument[];
  amount: string | null;
  asset: 'SUI' | null;
}

export interface PtbNode {
  id: string;
  kind: 'sender' | 'gas' | 'input' | 'object' | 'shared' | 'package' | 'command' | 'recipient' | 'effect' | 'balance';
  label: string;
  detail: string;
  flagged: boolean;
}

export interface PtbEdge {
  from: string;
  to: string;
  label: string;
}

export interface PtbGraph {
  nodes: PtbNode[];
  edges: PtbEdge[];
}

export interface PtbReport extends PtbGraph {
  ok: boolean;
  decoded: boolean;
  issues: PtbIssue[];
  byteLength: number;
  digest: string | null;
  sender: string | null;
  recipient: string | null;
  amount: string | null;
  asset: 'SUI' | null;
  gasOwner: string | null;
  gasPrice: string | null;
  gasBudget: string | null;
  gasPayments: PtbReference[];
  expiration: PtbExpiration | null;
  inputs: PtbInput[];
  commands: PtbCommand[];
  packages: string[];
  moveCalls: PtbMoveCall[];
  transfers: PtbTransfer[];
  sensitiveCapHits: string[];
  hasReservationTrailer: boolean;
}

export interface PtbGas {
  computationCost: string;
  storageCost: string;
  storageRebate: string;
  nonRefundableStorageFee: string;
}

export interface PtbBalance {
  address: string;
  coinType: string;
  amount: string;
}

export type PtbOwnerKind = 'AddressOwner' | 'ObjectOwner' | 'Shared' | 'Immutable' | 'ConsensusAddressOwner' | 'Unknown';

export interface PtbObject {
  objectId: string;
  type: string | null;
  role: 'gas' | 'merged' | 'payment' | 'unexpected';
  operation: 'Created' | 'Deleted' | 'None' | 'Unknown';
  inputOwnerKind: PtbOwnerKind | null;
  outputOwnerKind: PtbOwnerKind | null;
  inputOwner: string | null;
  outputOwner: string | null;
  inputVersion: string | null;
  outputVersion: string | null;
  inputDigest: string | null;
  outputDigest: string | null;
}

export interface PtbEffects {
  phase: 'simulation' | 'finality';
  ok: boolean;
  verified: boolean;
  status: 'success' | 'failed' | 'unverified';
  issues: PtbIssue[];
  digest: string | null;
  epoch: string | null;
  gas: PtbGas | null;
  fee: string | null;
  balances: PtbBalance[];
  objects: PtbObject[];
  checkpoint: string | null;
  timestampMs: number | null;
  membership?: {
    checkpointDigest: string;
    contentsDigest: string;
    effectsDigest: string;
    position: number;
    count: number;
    version: 1 | 2;
  };
  matchesSimulation: boolean | null;
}
