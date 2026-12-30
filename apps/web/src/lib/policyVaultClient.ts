import { Transaction } from '@mysten/sui/transactions';
import { SuiGraphQLClient } from '@mysten/sui/graphql';
import { CITADEL_DEPLOYMENTS, CITADEL_TESTNET_DEPLOYMENTS, LOFI_FOUNDATION_TREASURY } from '@lofi-citadel/shared-types';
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
  // Sui 2026 GraphQL exposes `asMoveObject` on `Object`.
  const qDirect = `query VaultDirect($id: SuiAddress!) {
    object(address: $id) {
      address
      version
      asMoveObject { contents { json } }
    }
  }`;
  try {
    const res = await fetch(getSuiGraphqlUrl('testnet'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: qDirect, variables: { id: VAULT.demoPolicyVaultId } }),
      signal: AbortSignal.timeout(8000),
    });
    const json = (await res.json()) as {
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
    if (!res.ok || (json.errors?.length && !json.data?.object)) {
      return {
        live: false,
        objectId: VAULT.demoPolicyVaultId,
        owner: '',
        guardian: '',
        posture: 0,
        dailySpendCapMist: '0',
        spentTodayMist: '0',
        maxSlippageBps: 0,
        paused: false,
        rotationCount: 0,
        error: json.errors?.[0]?.message ?? `Testnet GraphQL HTTP ${res.status}`,
      };
    }
    const j = json.data?.object?.asMoveObject?.contents?.json;
    if (!j) {
      return {
        live: false,
        objectId: VAULT.demoPolicyVaultId,
        owner: '',
        guardian: '',
        posture: 0,
        dailySpendCapMist: '0',
        spentTodayMist: '0',
        maxSlippageBps: 0,
        paused: false,
        rotationCount: 0,
        error: 'PolicyVault object contents.json missing from GraphQL response.',
      };
    }
    return {
      live: true,
      objectId: VAULT.demoPolicyVaultId,
      owner: String(j.owner ?? ''),
      guardian: String(j.guardian ?? ''),
      posture: Number(j.posture ?? 0),
      dailySpendCapMist: String(j.daily_spend_cap_mist ?? '0'),
      spentTodayMist: String(j.spent_today_mist ?? '0'),
      maxSlippageBps: Number(j.max_slippage_bps ?? 0),
      paused: Boolean(j.paused ?? false),
      rotationCount: Number(j.rotation_count ?? 0),
    };
  } catch (err) {
    return {
      live: false,
      objectId: VAULT.demoPolicyVaultId,
      owner: '',
      guardian: '',
      posture: 0,
      dailySpendCapMist: '0',
      spentTodayMist: '0',
      maxSlippageBps: 0,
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

export interface OwnedTreasuryVaultSummary {
  readonly objectId: string;
  readonly balanceMist: string;
  readonly dailyWithdrawCapMist: string;
  readonly withdrawnTodayMist: string;
  readonly paused: boolean;
  readonly network: 'mainnet' | 'testnet';
}

export interface VaultBuilderOptions {
  readonly network: 'mainnet' | 'testnet';
  readonly packageId?: string;
}

function resolveVaultPackageId(opts: VaultBuilderOptions): string {
  const pkg = opts.packageId ?? CITADEL_DEPLOYMENTS[opts.network].packages.aegis_vault.packageId;
  if (!pkg) {
    throw new Error(
      `Legacy aegis_vault contract is Testnet-only and not published on ${opts.network}. Use Testnet for legacy PolicyVault simulation; audited glacier_guard v2 will be published via move/scripts/mainnet_multisig_publish.sh.`,
    );
  }
  return pkg;
}

export async function discoverUserPolicyVaultsLive(
  ownerAddress: string,
  network: 'mainnet' | 'testnet' = 'testnet',
): Promise<{ vaults: PolicyVaultLiveState[]; treasuryVaults: OwnedTreasuryVaultSummary[]; live: boolean; error?: string }> {
  const pkg = CITADEL_DEPLOYMENTS[network].packages.aegis_vault.packageId;
  if (!pkg) {
    return {
      vaults: [],
      treasuryVaults: [],
      live: false,
      error: `Legacy aegis_vault is Testnet-only; glacier_guard v2 awaits external audit + 2-of-3 multisig publish on Mainnet.`,
    };
  }

  const query = `query UserVaults($owner: SuiAddress!, $policyType: String!, $treasuryType: String!) {
    address(address: $owner) {
      policies: objects(first: 10, filter: { type: $policyType }) {
        nodes {
          address
          contents { json }
        }
      }
      treasuries: objects(first: 10, filter: { type: $treasuryType }) {
        nodes {
          address
          contents { json }
        }
      }
    }
  }`;

  try {
    const res = await fetch(getSuiGraphqlUrl(network), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query,
        variables: {
          owner: ownerAddress,
          policyType: `${pkg}::policy_vault::PolicyVault`,
          treasuryType: `${pkg}::policy_vault::TreasuryVault`,
        },
      }),
      signal: AbortSignal.timeout(8000),
    });
    const json = (await res.json()) as {
      errors?: Array<{ message?: string }>;
      data?: {
        address?: {
          policies?: { nodes?: Array<{ address: string; contents?: { json?: Record<string, unknown> } | null }> };
          treasuries?: { nodes?: Array<{ address: string; contents?: { json?: Record<string, unknown> } | null }> };
        };
      };
    };
    if (!res.ok || (json.errors?.length && !json.data?.address)) {
      return {
        vaults: [],
        treasuryVaults: [],
        live: false,
        error: json.errors?.[0]?.message ?? `GraphQL HTTP ${res.status}`,
      };
    }

    const rawPolicies = json.data?.address?.policies?.nodes ?? [];
    const vaults: PolicyVaultLiveState[] = [];
    for (const n of rawPolicies) {
      const j = n.contents?.json;
      if (!j || typeof j !== 'object') continue;
      vaults.push({
        live: true,
        objectId: n.address,
        owner: String(j.owner ?? ''),
        guardian: String(j.guardian ?? ''),
        posture: Number(j.posture ?? 0),
        dailySpendCapMist: String(j.daily_spend_cap_mist ?? '0'),
        spentTodayMist: String(j.spent_today_mist ?? '0'),
        maxSlippageBps: Number(j.max_slippage_bps ?? 0),
        paused: Boolean(j.paused ?? false),
        rotationCount: Number(j.rotation_count ?? 0),
      });
    }

    const rawTreasuries = json.data?.address?.treasuries?.nodes ?? [];
    const treasuryVaults: OwnedTreasuryVaultSummary[] = [];
    for (const n of rawTreasuries) {
      const j = n.contents?.json;
      if (!j || typeof j !== 'object') continue;
      treasuryVaults.push({
        objectId: n.address,
        balanceMist: String(j.balance ?? '0'),
        dailyWithdrawCapMist: String(j.daily_withdraw_cap_raw ?? '0'),
        withdrawnTodayMist: String(j.withdrawn_today_raw ?? '0'),
        paused: Boolean(j.paused ?? false),
        network,
      });
    }

    return { vaults, treasuryVaults, live: true };
  } catch (err) {
    return {
      vaults: [],
      treasuryVaults: [],
      live: false,
      error: err instanceof Error ? err.message : 'vault_discovery_failed',
    };
  }
}

export function buildCreatePolicyVaultPtb(args: {
  senderAddress: string;
  guardianAddress?: string;
  dailySpendCapSui: number;
  maxSlippageBps: number;
  network?: 'mainnet' | 'testnet';
}): Transaction {
  const pkg = resolveVaultPackageId({ network: args.network ?? 'testnet' });
  const guardian = args.guardianAddress && args.guardianAddress !== args.senderAddress
    ? args.guardianAddress
    : LOFI_FOUNDATION_TREASURY;
  const dailyMist = BigInt(Math.max(10_000_000, Math.round(args.dailySpendCapSui * 1e9)));
  const slippage = Math.min(500, Math.max(10, Math.round(args.maxSlippageBps)));

  const tx = new Transaction();
  tx.setSender(args.senderAddress);
  tx.moveCall({
    target: `${pkg}::policy_vault::create_vault_entry`,
    arguments: [
      tx.pure.address(guardian),
      tx.pure.u64(dailyMist),
      tx.pure.u64(slippage),
      tx.object(SUI_CLOCK),
    ],
  });
  return tx;
}

export function buildCreateTreasuryVaultPtb(args: {
  senderAddress: string;
  guardianAddress?: string;
  dailyWithdrawCapSui: number;
  maxSlippageBps: number;
  network?: 'mainnet' | 'testnet';
}): Transaction {
  const pkg = resolveVaultPackageId({ network: args.network ?? 'testnet' });
  const guardian = args.guardianAddress && args.guardianAddress !== args.senderAddress
    ? args.guardianAddress
    : LOFI_FOUNDATION_TREASURY;
  const dailyMist = BigInt(Math.max(10_000_000, Math.round(args.dailyWithdrawCapSui * 1e9)));
  const slippage = Math.min(500, Math.max(10, Math.round(args.maxSlippageBps)));

  const tx = new Transaction();
  tx.setSender(args.senderAddress);
  tx.moveCall({
    target: `${pkg}::policy_vault::create_treasury_vault_entry`,
    typeArguments: ['0x2::sui::SUI'],
    arguments: [
      tx.pure.address(guardian),
      tx.pure.u64(dailyMist),
      tx.pure.u64(slippage),
      tx.object(SUI_CLOCK),
    ],
  });
  return tx;
}

export function buildDepositTreasuryVaultSuiPtb(args: {
  senderAddress: string;
  vaultId: string;
  amountSui: number;
  network?: 'mainnet' | 'testnet';
}): Transaction {
  const pkg = resolveVaultPackageId({ network: args.network ?? 'testnet' });
  const mist = BigInt(Math.max(1_000_000, Math.round(args.amountSui * 1e9)));
  const tx = new Transaction();
  tx.setSender(args.senderAddress);
  const [depositCoin] = tx.splitCoins(tx.gas, [tx.pure.u64(mist)]);
  tx.moveCall({
    target: `${pkg}::policy_vault::deposit_treasury`,
    typeArguments: ['0x2::sui::SUI'],
    arguments: [tx.object(args.vaultId), depositCoin],
  });
  return tx;
}

export function buildEmergencyWithdrawTreasuryVaultSuiPtb(args: {
  senderAddress: string;
  vaultId: string;
  ownerCapId: string;
  amountSui: number;
  network?: 'mainnet' | 'testnet';
}): Transaction {
  const pkg = resolveVaultPackageId({ network: args.network ?? 'testnet' });
  const mist = BigInt(Math.max(1, Math.round(args.amountSui * 1e9)));
  const tx = new Transaction();
  tx.setSender(args.senderAddress);
  const [rescued] = tx.moveCall({
    target: `${pkg}::policy_vault::owner_emergency_withdraw`,
    typeArguments: ['0x2::sui::SUI'],
    arguments: [tx.object(args.vaultId), tx.object(args.ownerCapId), tx.pure.u64(mist)],
  });
  if (rescued) tx.transferObjects([rescued], tx.pure.address(args.senderAddress));
  return tx;
}
