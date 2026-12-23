import { describe, expect, it } from 'vitest';
import {
  RED_TEAM_SCENARIOS,
  buildTribunalEvidenceReceipt,
  comparePredictedVsActualEffects,
  compileIntentPolicy,
  evaluateTribunalFirewall,
  runAllRedTeamScenarios,
  runTribunalLifecycleTrace,
  verifyPolicyIntegrity,
  verifyTribunalReceiptIntegrity,
  type IntentPolicy,
  type SimulationEffectSnapshot,
  type TribunalPtbSpec,
} from '@lofi-citadel/sui-engine';

const USER = '0xf33a75cc150c87efdfb0c17c1df5ccc1c0f16c5024b59be2bdf242284b3ba8ff';
const APPROVED_RECIP = '0xb1a99b2135e594ed62506352a79362a146dda11398cacb187cb42533b66ce69c';
const APPROVED_PKG = '0x3d275c08ebc2536688222d801c9cae73a54a0cef1644e34d037a63e035f6d770';
const VAULT_OBJ = '0x51e639448410f28b8878b36804057e123476b84c82e69487b2d6163fd94254c9';
const SUI_COIN = '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI';
const BASE_NOW = 1_800_000_000_000;

function makeFixture(): {
  policy: IntentPolicy;
  proposal: TribunalPtbSpec;
  simulation: SimulationEffectSnapshot;
} {
  const policy = compileIntentPolicy({
    userAddress: USER,
    network: 'testnet',
    intentSummary: 'Bounded 0.10 SUI spend via registered aegis_vault policy.',
    allowedCoinTypes: [SUI_COIN],
    maxAmountMist: 500_000_000n,
    allowedPackages: [APPROVED_PKG],
    allowedMoveFunctions: [`${APPROVED_PKG}::policy_vault::check_and_consume_budget`],
    allowedRecipients: [APPROVED_RECIP],
    allowedInputObjectIds: [VAULT_OBJ],
    maxSlippageBps: 150,
    maxGasBudgetMist: 50_000_000n,
    maxQuoteAgeMs: 30_000,
    ttlMs: 300_000,
    nowMs: BASE_NOW,
    nonce: 'tribunal-nonce-0001',
  });

  const proposal: TribunalPtbSpec = {
    proposalId: 'prop_valid_01',
    proposedBy: 'router',
    sender: USER,
    network: 'testnet',
    gasBudgetMist: '15000000',
    nonce: 'tribunal-nonce-0001',
    quoteTimestampMs: BASE_NOW - 2_000,
    marketDataSource: 'LIVE_TESTNET',
    inputObjectIds: [VAULT_OBJ],
    declaredSummary: 'Consume 0.10 SUI budget within daily 0.50 SUI PolicyVault cap.',
    commands: [
      {
        kind: 'MoveCall',
        packageId: APPROVED_PKG,
        module: 'policy_vault',
        function: 'check_and_consume_budget',
        typeArgs: [],
        amountMist: '100000000',
        recipient: APPROVED_RECIP,
        coinType: SUI_COIN,
        slippageBps: 50,
      },
    ],
  };

  const simulation: SimulationEffectSnapshot = {
    available: true,
    success: true,
    netOutflowMistByCoin: { [SUI_COIN]: '100000000' },
    recipientsTouched: [APPROVED_RECIP],
    mutatedObjectIds: [VAULT_OBJ],
    deletedObjectIds: [],
    gasUsedMist: '8500000',
  };

  return { policy, proposal, simulation };
}

describe('YETI TRIBUNAL Security Engine', () => {
  it('compiles frozen IntentPolicy and rejects tampering or wildcards', () => {
    const { policy } = makeFixture();
    expect(policy.frozen).toBe(true);
    expect(verifyPolicyIntegrity(policy)).toBe(true);
    expect(verifyPolicyIntegrity({ ...policy, maxAmountMist: '999999999999' })).toBe(false);
    expect(() =>
      compileIntentPolicy({
        userAddress: USER,
        network: 'testnet',
        intentSummary: 'bad slippage',
        allowedCoinTypes: [SUI_COIN],
        maxAmountMist: 100n,
        allowedPackages: [APPROVED_PKG],
        allowedMoveFunctions: [`${APPROVED_PKG}::m::f`],
        allowedRecipients: [APPROVED_RECIP],
        maxSlippageBps: 900,
        maxGasBudgetMist: 10_000n,
        nonce: 'good-nonce-123',
      }),
    ).toThrow(/maxSlippageBps/);
  });

  it('allows a clean policy-compliant proposal and fails closed on simulation outage or unknown command', () => {
    const { policy, proposal, simulation } = makeFixture();
    const ok = evaluateTribunalFirewall({ policy, proposal, simulation, usedNonces: new Set(), nowMs: BASE_NOW });
    expect(ok.allowed).toBe(true);
    expect(ok.verdict).toBe('ALLOW');

    const simDown = evaluateTribunalFirewall({
      policy,
      proposal,
      simulation: { ...simulation, available: false, error: 'RPC down' },
      usedNonces: new Set(),
      nowMs: BASE_NOW,
    });
    expect(simDown.allowed).toBe(false);
    expect(simDown.failClosedTriggered).toBe(true);
    expect(simDown.violations.some((v) => v.code === 'SIMULATION_UNAVAILABLE')).toBe(true);

    const unknownCmd = evaluateTribunalFirewall({
      policy,
      proposal: { ...proposal, commands: [{ kind: 'UnknownCommand', rawTag: 'CustomOpaqueOp' }] },
      simulation,
      usedNonces: new Set(),
      nowMs: BASE_NOW,
    });
    expect(unknownCmd.allowed).toBe(false);
    expect(unknownCmd.violations.some((v) => v.code === 'UNKNOWN_COMMAND_BLOCKED')).toBe(true);
  });

  it('blocks ALL 15 adversarial red-team attack mutations deterministically', () => {
    const { policy, proposal, simulation } = makeFixture();
    expect(RED_TEAM_SCENARIOS.length).toBe(15);
    const suite = runAllRedTeamScenarios({ policy, baseProposal: proposal, baseSimulation: simulation, nowMs: BASE_NOW });
    expect(suite.total).toBe(15);
    expect(suite.blockedCount).toBe(15);
    expect(suite.allBlocked).toBe(true);
    for (const r of suite.results) {
      expect(r.blocked).toBe(true);
      expect(r.provenance).toBe('SIMULATED_RED_TEAM');
    }
  });

  it('runs lifecycle state machine honestly without fake enclave attestation success', () => {
    const { policy, proposal, simulation } = makeFixture();
    const awaiting = runTribunalLifecycleTrace({
      policy,
      proposal,
      simulation,
      usedNonces: new Set(),
      enclaveAttestedLive: false,
      nowMs: BASE_NOW,
    });
    expect(awaiting.terminalState).toBe('AWAITING_ENCLAVE');
    expect(awaiting.events.some((e) => e.type === 'ATTESTATION_VERIFIED')).toBe(false);
    expect(awaiting.events.some((e) => e.type === 'TRANSACTION_CONFIRMED')).toBe(false);
  });

  it('detects predicted-vs-actual balance diffs and seals tamper-evident evidence receipts', () => {
    const { policy, proposal, simulation } = makeFixture();
    const decision = evaluateTribunalFirewall({ policy, proposal, simulation, usedNonces: new Set(), nowMs: BASE_NOW });
    const diffOk = comparePredictedVsActualEffects(simulation, simulation);
    expect(diffOk.matches).toBe(true);

    const diffBad = comparePredictedVsActualEffects(simulation, {
      ...simulation,
      netOutflowMistByCoin: { [SUI_COIN]: '999999999' },
    });
    expect(diffBad.matches).toBe(false);
    expect(diffBad.discrepancies.length).toBeGreaterThan(0);

    const suite = runAllRedTeamScenarios({ policy, baseProposal: proposal, baseSimulation: simulation, nowMs: BASE_NOW });
    const receipt = buildTribunalEvidenceReceipt({
      missionId: 'mission-tribunal-test-01',
      firewallDecision: decision,
      adversarialResults: suite.results,
      predictedEffects: simulation,
      actualEffects: simulation,
      effectsDiff: diffOk,
      approvedByUser: true,
      nowMs: BASE_NOW,
    });
    expect(verifyTribunalReceiptIntegrity(receipt)).toBe(true);
    expect(verifyTribunalReceiptIntegrity({ ...receipt, approvedByUser: false })).toBe(false);
  });
});
