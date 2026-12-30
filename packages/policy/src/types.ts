export type AgentId = 'GLACIER' | 'SENTINEL' | 'ROUTER' | 'ARCHIVIST' | 'RIPPLE';

export const AGENT_IDS: AgentId[] = ['GLACIER', 'SENTINEL', 'ROUTER', 'ARCHIVIST', 'RIPPLE'];

/** Symbolic asset ids. Coin types are resolved at runtime by the app, never hard-coded here. */
export type AssetId = string;

export interface AssetMeta {
  symbol: string;
  decimals: number;
}

export const ASSETS: Record<string, AssetMeta> = {
  SUI: { symbol: 'SUI', decimals: 9 },
  USDC: { symbol: 'USDC', decimals: 6 },
  WAL: { symbol: 'WAL', decimals: 9 },
};

export type IntentAction = 'transfer' | 'swap' | 'custom';

export interface TransferLeg {
  kind: 'transfer';
  asset: AssetId;
  /** Normalized 0x-prefixed 32-byte address. */
  to: string;
  /** Integer base units as a decimal string. */
  amount: string;
}

export interface MoveCall {
  kind: 'moveCall';
  packageId: string;
  module: string;
  function: string;
}

export type IntentCommand = TransferLeg | MoveCall;

export interface SimulationResult {
  status: 'success' | 'failed' | 'unsupported';
  /** Human-readable messages from the dry run. */
  messages: string[];
  /** Effects summary: net asset deltas keyed by asset symbol. */
  effects?: Record<string, { in?: string; out?: string }>;
  gasUsed?: string;
  raw?: unknown;
}

/**
 * What the planner presented to the user. Kept separate from the executable
 * intent so tampering between display and execution is detectable.
 */
export interface DeclaredIntent {
  action?: string;
  asset?: AssetId;
  amount?: string;
  recipient?: string;
}

export interface Proposal {
  id: string;
  vaultId: string;
  agentId: AgentId;
  createdAt: number;
  intent: {
    action: IntentAction;
    commands: IntentCommand[];
    gasBudget?: string;
    summary?: string;
  };
  declared: DeclaredIntent;
  /** Single-use nonce; reuse is treated as a replay attempt. */
  nonce: string;
  simulation?: SimulationResult;
  /**
   * Free-text assertions produced by an AI agent. Never trusted for decisions:
   * retained only so the firewall can show that it ignored them.
   */
  advisoryClaims?: string[];
}

export interface AgentGrant {
  agentId: AgentId;
  enabled: boolean;
  revoked: boolean;
  /** Epoch ms. */
  expiresAt?: number;
  /** Narrower than the vault allowlist when present. */
  allowedAssets?: AssetId[];
  allowedRecipients?: string[];
  maxPerTx?: Record<AssetId, string>;
}

export interface VaultPolicy {
  vaultId: string;
  owner: string;
  paused: boolean;
  allowedAssets: AssetId[];
  allowedRecipients: string[];
  allowedPackages: string[];
  maxPerTx: Record<AssetId, string>;
  dailyMax: Record<AssetId, string>;
  /** Amount at or above which a human signature is mandatory. */
  humanApprovalAbove: Record<AssetId, string>;
  requireSimulation: boolean;
  agents: AgentGrant[];
  updatedAt: number;
}

export type DecisionKind =
  | 'ALLOWED'
  | 'BLOCKED'
  | 'NEEDS_HUMAN_APPROVAL'
  | 'SIMULATION_FAILED'
  | 'INSUFFICIENT_INFORMATION';

export type RuleStatus = 'pass' | 'fail' | 'warn' | 'skip';

export interface RuleResult {
  id: RuleId;
  title: string;
  status: RuleStatus;
  /** Shown verbatim in the UI; must name the concrete values involved. */
  detail: string;
  /** Decision produced if this rule fails. */
  onFail: DecisionKind;
  severity: 'critical' | 'high' | 'medium' | 'info';
  evidence?: Record<string, unknown>;
}

export type RuleId =
  | 'EMERGENCY_PAUSE'
  | 'AGENT_STATUS'
  | 'INFO_COMPLETENESS'
  | 'DATA_INTEGRITY'
  | 'ASSET_ALLOWLIST'
  | 'RECIPIENT_ALLOWLIST'
  | 'PER_TX_LIMIT'
  | 'DAILY_LIMIT'
  | 'PACKAGE_ALLOWLIST'
  | 'AGENT_SCOPE'
  | 'REPLAY_PROTECTION'
  | 'SIMULATION'
  | 'HUMAN_APPROVAL';

export interface SpendRecord {
  asset: AssetId;
  amount: string;
  at: number;
  proposalId: string;
}

export interface ReplayRecord {
  fingerprint: string;
  nonce: string;
  proposalId: string;
  at: number;
}

export interface PolicyContext {
  proposal: Proposal;
  policy: VaultPolicy;
  spendHistory: SpendRecord[];
  replayLog: ReplayRecord[];
  /** Injected for deterministic tests. */
  now: number;
  /** Rolling window for daily limits and replay detection. */
  windowMs?: number;
}

export interface PolicyDecision {
  decision: DecisionKind;
  ruleResults: RuleResult[];
  /** Only the rules that did not pass, ordered by severity. */
  failures: RuleResult[];
  failedRuleIds: RuleId[];
  passedRuleIds: RuleId[];
  fingerprint: string;
  riskScore: number;
  requiresHumanApproval: boolean;
  evaluatedAt: number;
  /** Verbatim copy of ignored AI claims, for display. */
  ignoredClaims: string[];
}
