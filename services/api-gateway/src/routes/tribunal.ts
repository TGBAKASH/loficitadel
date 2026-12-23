import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  RED_TEAM_SCENARIOS,
  buildTribunalEvidenceReceipt,
  compileIntentPolicy,
  runAllRedTeamScenarios,
  runRedTeamScenario,
  runTribunalLifecycleTrace,
  type AttackId,
  type SimulationEffectSnapshot,
  type TribunalPtbSpec,
} from '@lofi-citadel/sui-engine';
import { CITADEL_TESTNET_DEPLOYMENTS, SUI_COIN_TYPE } from '@lofi-citadel/shared-types';

/**
 * YETI TRIBUNAL API Routes (`services/api-gateway/src/routes/tribunal.ts`).
 *
 * Strictly honest provenance:
 *   - Enclave status reports `ENCLAVE_READY_NOT_DEPLOYED` until a live AWS Nitro EIF
 *     is attested on-chain via `0x2::nitro_attestation`.
 *   - Red-team simulations ALWAYS return `provenance: 'SIMULATED_RED_TEAM'`.
 */

const AttackIdEnum = z.enum([
  'recipient_substitution',
  'amount_inflation',
  'unauthorized_function',
  'package_substitution',
  'slippage_manipulation',
  'gas_manipulation',
  'unexpected_object_access',
  'object_injection',
  'transaction_replay',
  'expired_authorization',
  'permission_escalation',
  'prompt_injection',
  'malicious_tool_response',
  'stale_market_data',
  'partial_workflow_failure',
]);

const DEFAULT_DEMO_RECIP = '0xb1a99b2135e594ed62506352a79362a146dda11398cacb187cb42533b66ce69c';

function buildDefaultFixture(nowMs = Date.now()) {
  const pkg = CITADEL_TESTNET_DEPLOYMENTS.packages.aegis_vault.packageId;
  const vaultObj = CITADEL_TESTNET_DEPLOYMENTS.packages.aegis_vault.demoPolicyVaultId;
  const user = CITADEL_TESTNET_DEPLOYMENTS.deployer;
  const policy = compileIntentPolicy({
    userAddress: user,
    network: 'testnet',
    intentSummary: 'Bounded 0.10 SUI spend via live Testnet aegis_vault::policy_vault',
    allowedCoinTypes: [SUI_COIN_TYPE],
    maxAmountMist: 500_000_000n,
    allowedPackages: [pkg],
    allowedMoveFunctions: [`${pkg}::policy_vault::check_and_consume_budget`],
    allowedRecipients: [DEFAULT_DEMO_RECIP],
    allowedInputObjectIds: [vaultObj],
    maxSlippageBps: 150,
    maxGasBudgetMist: 50_000_000n,
    maxQuoteAgeMs: 30_000,
    ttlMs: 300_000,
    nowMs,
    nonce: `tribunal_${nowMs}`,
  });

  const proposal: TribunalPtbSpec = {
    proposalId: `prop_${nowMs}`,
    proposedBy: 'router',
    sender: user,
    network: 'testnet',
    gasBudgetMist: '15000000',
    nonce: policy.nonce,
    quoteTimestampMs: nowMs - 1_500,
    marketDataSource: 'LIVE_TESTNET',
    inputObjectIds: [vaultObj],
    declaredSummary: 'Consume 0.10 SUI budget within live 0.50 SUI PolicyVault cap.',
    commands: [
      {
        kind: 'MoveCall',
        packageId: pkg,
        module: 'policy_vault',
        function: 'check_and_consume_budget',
        typeArgs: [],
        amountMist: '100000000',
        recipient: DEFAULT_DEMO_RECIP,
        coinType: SUI_COIN_TYPE,
        slippageBps: 50,
      },
    ],
  };

  const simulation: SimulationEffectSnapshot = {
    available: true,
    success: true,
    netOutflowMistByCoin: { [policy.allowedCoinTypes[0]!]: '100000000' },
    recipientsTouched: [DEFAULT_DEMO_RECIP],
    mutatedObjectIds: [vaultObj],
    deletedObjectIds: [],
    gasUsedMist: '8500000',
  };

  return { policy, proposal, simulation };
}

export function registerTribunalRoutes(app: FastifyInstance): void {
  app.get('/api/tribunal/status', async () => ({
    service: 'yeti-tribunal',
    enclaveStatus: 'ENCLAVE_READY_NOT_DEPLOYED',
    moveVerifier: '0x2::nitro_attestation',
    localMovePackage: 'move/yeti_tribunal (9/9 tests passing on sui 1.86.1)',
    liveTestnetVault: CITADEL_TESTNET_DEPLOYMENTS.packages.aegis_vault.demoPolicyVaultId,
    scenarioCount: RED_TEAM_SCENARIOS.length,
    scenarios: RED_TEAM_SCENARIOS.map((s) => ({
      id: s.id,
      title: s.title,
      invariant: s.invariant,
      expectedViolationCode: s.expectedViolationCode,
    })),
    blocker: 'AWS Nitro EC2 host and Rust toolchain not available in local dev environment.',
  }));

  app.post('/api/tribunal/red-team/run', async (req, reply) => {
    const parsed = z
      .object({
        attackId: AttackIdEnum.optional(),
        simulateRpcOutage: z.boolean().optional(),
      })
      .safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid request body' });

    const nowMs = Date.now();
    const { policy, proposal, simulation } = buildDefaultFixture(nowMs);
    const sim = parsed.data.simulateRpcOutage
      ? { ...simulation, available: false, error: 'Simulated validator RPC outage' }
      : simulation;

    if (parsed.data.attackId) {
      const result = runRedTeamScenario(parsed.data.attackId as AttackId, {
        policy,
        baseProposal: proposal,
        baseSimulation: sim,
        nowMs,
      });
      const receipt = buildTribunalEvidenceReceipt({
        missionId: `tribunal_${parsed.data.attackId}_${nowMs}`,
        firewallDecision: result.decision,
        adversarialResults: [result],
        predictedEffects: sim,
        approvedByUser: false,
        nowMs,
      });
      return { mode: 'single', result, receipt };
    }

    const suite = runAllRedTeamScenarios({
      policy,
      baseProposal: proposal,
      baseSimulation: sim,
      nowMs,
    });
    const lifecycle = runTribunalLifecycleTrace({
      policy,
      proposal,
      simulation: sim,
      usedNonces: new Set(),
      enclaveAttestedLive: false,
      nowMs,
    });
    const receipt = buildTribunalEvidenceReceipt({
      missionId: `tribunal_suite_${nowMs}`,
      firewallDecision: lifecycle.decision,
      adversarialResults: suite.results,
      predictedEffects: sim,
      approvedByUser: false,
      nowMs,
    });
    return { mode: 'full_suite', suite, lifecycle, receipt };
  });
}
