import type { PolicyDecision, Proposal } from './types.js';

/** Shared allowlists for previews and provider requests. No address, amount,
 * proposal ID, fingerprint, digest or user-entered prose crosses this boundary. */
export const RECEIPT_SCHEMA = 'glacier-policy-receipt/v1';

type Review = { proposal: Proposal; decision: PolicyDecision };
type RecordSummary = Review & { kind: 'proposal' | 'attack' | 'execution' | 'tribunal'; createdAt: number };

export function advisoryPreview({ proposal, decision }: Review) {
  return {
    agentId: proposal.agentId,
    action: proposal.intent.action,
    simulation: proposal.simulation?.status ?? 'absent',
    decision: decision.decision,
    riskScore: decision.riskScore,
    failedRuleIds: decision.failedRuleIds,
    passedRuleIds: decision.passedRuleIds,
  };
}

export function receiptPreview({ kind, createdAt, proposal, decision }: RecordSummary) {
  return {
    schema: RECEIPT_SCHEMA,
    kind,
    createdAt,
    agentId: proposal.agentId,
    action: proposal.intent.action,
    decision: decision.decision,
    failedRuleIds: decision.failedRuleIds,
    passedRuleIds: decision.passedRuleIds,
    riskScore: decision.riskScore,
    evaluatedAt: decision.evaluatedAt,
  };
}
