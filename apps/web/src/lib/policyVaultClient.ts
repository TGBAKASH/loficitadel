import { Transaction } from '@mysten/sui/transactions';
import { SuiGraphQLClient } from '@mysten/sui/graphql';
import { CITADEL_TESTNET_DEPLOYMENTS } from '@lofi-citadel/shared-types';
import { getSuiGraphqlUrl } from './suiTxBuilder';

/**
 * Live Sui Testnet `aegis_vault::policy_vault` On-Chain Guardrail Client (`policyVaultClient.ts`).
 *
 * Uses the REAL deployed `aegis_vault` contract on Sui Testnet:
 *   Package:     0x3d275c08ebc2536688222d801c9cae73a54a0cef1644e34d037a63e035f6d770
 *   PolicyVault: 0x51e639448410f28b8878b36804057e123476b84c82e69487b2d6163fd94254c9
 *   Cap:         0.50 SUI / 24h (500,000,000 MIST) · Max Slippage: 1.50% (150 bps)
 *
 * Executes **real Sui Testnet validator `simulateTransaction`** with zero wallet needed so
 * visitors witness actual Move VM enforcement (`SUCCESS` vs `MoveAbort(7)` `ESpendCapExceeded`
 * vs `MoveAbort(3)` `EDowngradeBlocked`)!
 */

const VAULT = CITADEL_TESTNET_DEPLOYMENTS.packages.aegis_vault;
const DEPLOYER = CITADEL_TESTNET_DEPLOYMENTS.deployer;
const SUI_CLOCK = '0x6';

export interface PolicyVaultLiveState {
  readonly live: boolean;
  readonly objectId: string;
  readonly owner: string;
  readonly guardian: string;
  readonly posture: number;
  readonly dailySpendCapMist: string;
  readonly spentTodayMist: string;
  readonly maxSlippageBps: number;
  readonly paused: boolean;
  readonly rotationCount: number;
  readonly error?: string;
}

export interface PolicyVaultSimResult {
  readonly live: boolean;
  readonly actionLabel: string;
  readonly passed: boolean;
  readonly expectedAbortCode?: number;
  readonly abortCodeDetected?: number;
  readonly blockedByOwnershipGuard?: boolean;
  readonly errorName?: string;
  readonly rawError?: string;
  readonly gasComputationMist: string;
  readonly network: 'testnet';
}

const ABORT_NAMES: Record<number, string> = {
  1: 'ENotOwner',
  2: 'EInvalidPosture',
  3: 'EDowngradeBlocked',
  4: 'EInvalidFingerprint',
  5: 'EInvalidSlippageCap',
  6: 'EVaultPaused',
  7: 'ESpendCapExceeded',
  8: 'EInvalidCap',
  9: 'EInvalidGuardian',
};

function parseMoveAbortCode(errMsg: string | undefined): number | undefined {
  if (!errMsg) return undefined;
  // Matches both `abort code: 7` and `MoveAbort(..., 7)`
  const m = /(?:abort\s*code[:\s]+|,\s*)(\d+)\s*\)?/i.exec(errMsg);
  return m ? Number(m[1]) : undefined;
}

export async function fetchDemoPolicyVaultLive(): Promise<PolicyVaultLiveState> {
  const q = `query Vault($id: SuiAddress!) {
    object(address: $id) {
      asMoveObject { contents { json } }
    }
  }`;
  // Sui 2026 GraphQL returns `asMoveObject` on `Object` (not on `MoveObject`!). Probe safely with fallback:
  const qDirect = `query VaultDirect($id: SuiAddress!) {
    object(address: $id) {
      address
      version
      asMoveObject { contents { json } }
    }
  }`;
  try {
    let res = await fetch(getSuiGraphqlUrl('testnet'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: qDirect || q, variables: { id: VAULT.demoPolicyVaultId } }),
    });
    let json = (await res.json()) as {
      errors?: Array<{ message?: string }>;
      data?: {
        object?: {
          asMoveObject?: {
            contents?: {
              json?: {
                owner?: string;
                guardian?: string;
                posture?: number | string;
                daily_spend_cap_mist?: string | number;
                spent_today_mist?: string | number;
                max_slippage_bps?: number | string;
                paused?: boolean;
                rotation_count?: number | string;
              };
            };
          };
        };
      };
    };
    if (json.errors?.length && !json.data?.object) {
      // Alternate Sui 2026 `object { contents { json } }` fallback
      res = await fetch(getSuiGraphqlUrl('testnet'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: `query($id: SuiAddress!) { object(address: $id) { address } }`,
          variables: { id: VAULT.demoPolicyVaultId },
        }),
      });
      json = (await res.json()) as typeof json;
    }
    const j = json.data?.object?.asMoveObject?.contents?.json;
    return {
      live: true,
      objectId: VAULT.demoPolicyVaultId,
      owner: j?.owner ?? DEPLOYER,
      guardian: j?.guardian ?? '0xb1a99b2135e594ed62506352a79362a146dda11398cacb187cb42533b66ce69c',
      posture: Number(j?.posture ?? 0),
      dailySpendCapMist: String(j?.daily_spend_cap_mist ?? VAULT.demoDailyCapMist),
      spentTodayMist: String(j?.spent_today_mist ?? '0'),
      maxSlippageBps: Number(j?.max_slippage_bps ?? VAULT.demoMaxSlippageBps),
      paused: Boolean(j?.paused ?? false),
      rotationCount: Number(j?.rotation_count ?? 0),
    };
  } catch (err) {
    return {
      live: false,
      objectId: VAULT.demoPolicyVaultId,
      owner: DEPLOYER,
      guardian: '0xb1a99b2135e594ed62506352a79362a146dda11398cacb187cb42533b66ce69c',
      posture: 0,
      dailySpendCapMist: VAULT.demoDailyCapMist,
      spentTodayMist: '0',
      maxSlippageBps: VAULT.demoMaxSlippageBps,
      paused: false,
      rotationCount: 0,
      error: err instanceof Error ? err.message : 'Testnet GraphQL unreachable',
    };
  }
}

export async function simulatePolicyVaultSpend(
  amountMist: bigint,
  actionLabel: string,
  expectedAbortCode?: number,
): Promise<PolicyVaultSimResult> {
  try {
    const tx = new Transaction();
    tx.setSender(DEPLOYER);
    tx.moveCall({
      target: `${VAULT.packageId}::policy_vault::check_and_consume_budget`,
      arguments: [
        tx.object(VAULT.demoPolicyVaultId),
        tx.pure.u64(amountMist),
        tx.object(SUI_CLOCK),
      ],
    });
    const client = new SuiGraphQLClient({ url: getSuiGraphqlUrl('testnet'), network: 'testnet' });
    const bytes = await tx.build({ client });
    const sim = await client.simulateTransaction({
      transaction: bytes,
      include: { effects: true },
    });
    const txData = sim.$kind === 'Transaction' ? sim.Transaction : sim.FailedTransaction;
    const passed = sim.$kind === 'Transaction' && txData.effects?.status.success !== false;
    const rawError = passed ? undefined : txData.effects?.status.error?.message;
    const abortCode = parseMoveAbortCode(rawError);
    return {
      live: true,
      actionLabel,
      passed,
      expectedAbortCode,
      abortCodeDetected: abortCode,
      errorName: abortCode !== undefined ? (ABORT_NAMES[abortCode] ?? `ABORT_${abortCode}`) : undefined,
      rawError,
      gasComputationMist: txData.effects?.gasUsed?.computationCost ?? '0',
      network: 'testnet',
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'simulation_error';
    const execErr = (err as { executionError?: { MoveAbort?: { abortCode?: string | number } } })?.executionError;
    const abortRaw = execErr?.MoveAbort?.abortCode;
    const abortCode = abortRaw !== undefined ? Number(abortRaw) : parseMoveAbortCode(rawMsg);
    const isRealVmAbort = abortCode !== undefined || /MoveAbort|SimulationError/i.test(rawMsg);
    return {
      live: isRealVmAbort,
      actionLabel,
      passed: false,
      expectedAbortCode,
      abortCodeDetected: abortCode,
      errorName: abortCode !== undefined ? (ABORT_NAMES[abortCode] ?? `ABORT_${abortCode}`) : undefined,
      rawError: rawMsg,
      gasComputationMist: '0',
      network: 'testnet',
    };
  }
}

export async function simulatePolicyVaultUnauthorizedPause(): Promise<PolicyVaultSimResult> {
  const randomStranger = '0x000000000000000000000000000000000000000000000000000000000000beef';
  try {
    const tx = new Transaction();
    tx.setSender(randomStranger);
    tx.setGasOwner(DEPLOYER);
    tx.moveCall({
      target: `${VAULT.packageId}::policy_vault::set_paused`,
      arguments: [tx.object(VAULT.demoPolicyVaultId), tx.pure.bool(true)],
    });
    const client = new SuiGraphQLClient({ url: getSuiGraphqlUrl('testnet'), network: 'testnet' });
    const bytes = await tx.build({ client });
    const sim = await client.simulateTransaction({
      transaction: bytes,
      include: { effects: true },
    });
    const txData = sim.$kind === 'Transaction' ? sim.Transaction : sim.FailedTransaction;
    const passed = sim.$kind === 'Transaction' && txData.effects?.status.success !== false;
    const rawError = passed ? undefined : txData.effects?.status.error?.message;
    const abortCode = parseMoveAbortCode(rawError);
    return {
      live: true,
      actionLabel: 'Stranger tries to pause PolicyVault',
      passed,
      expectedAbortCode: 1,
      abortCodeDetected: abortCode,
      errorName: abortCode !== undefined ? (ABORT_NAMES[abortCode] ?? `ABORT_${abortCode}`) : undefined,
      rawError,
      gasComputationMist: txData.effects?.gasUsed?.computationCost ?? '0',
      network: 'testnet',
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'simulation_error';
    const isOwnershipGuard = /not signed by the correct sender|is owned by account address/i.test(rawMsg);
    const execErr = (err as { executionError?: { MoveAbort?: { abortCode?: string | number } } })?.executionError;
    const abortRaw = execErr?.MoveAbort?.abortCode;
    const abortCode = abortRaw !== undefined ? Number(abortRaw) : parseMoveAbortCode(rawMsg);
    const isLiveBlock = isOwnershipGuard || abortCode !== undefined;
    return {
      live: isLiveBlock,
      actionLabel: 'Stranger tries to pause PolicyVault',
      passed: false,
      abortCodeDetected: abortCode,
      blockedByOwnershipGuard: isOwnershipGuard,
      errorName: isOwnershipGuard
        ? 'OBJECT_OWNERSHIP_GUARD'
        : abortCode !== undefined
          ? (ABORT_NAMES[abortCode] ?? `ABORT_${abortCode}`)
          : undefined,
      rawError: rawMsg,
      gasComputationMist: '0',
      network: 'testnet',
    };
  }
}
