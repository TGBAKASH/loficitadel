import { Transaction } from '@mysten/sui/transactions';
import { toBase64 } from '@mysten/sui/utils';
import { DeepBookClient, mainnetCoins, mainnetPools } from '@mysten/deepbook-v3';
import { LOFI_FOUNDATION_TREASURY, SUI_COIN_TYPE } from '@lofi-citadel/shared-types';
import {
  AFTERMATH_ROUTER_URL,
  fromRawUnits,
  toRawUnits,
  type DexTokenSpec,
  type LiveDexQuote,
} from '../live/multiDexRouter.js';
import { normalizeCoinTypeLookupKey } from '../transport/coinMetadataRegistry.js';
import { sharedSuiTransport } from '../transport/suiTransportPool.js';

/**
 * Non-Custodial Mainnet Swap PTB Compiler (`swapPtbCompiler.ts`).
 *
 * Turns live multi-DEX quotes into real, inspectable `@mysten/sui` `Transaction` blocks
 * validated directly against Sui Mainnet `simulateTransaction` before wallet signing:
 *   1. **Aftermath SOR v1 Unbound `TransactionKind`** (`POST /api/router/v1/transactions/trade`):
 *      Works for arbitrary Mainnet coin/memecoin pairs across all Sui DEX pools.
 *   2. **Direct `@mysten/deepbook-v3` CLOB Pool Swap** (`swapExactBaseForQuote` / `swapExactQuoteForBase`):
 *      Executes directly on DeepBook v3 for supported Mainnet pairs (`SUI/USDC`, `DEEP/SUI`,
 *      `DEEP/USDC`, `WAL/SUI`, `WAL/USDC`, `NS/USDC`, `SEND/USDC`, etc.) returning all output coins cleanly.
 *   3. **Optional Opt-In Clean-Water Legacy Split** (`waterSplitBps: 0` default!):
 *      Appends an atomic SUI split transfer to `LOFI_FOUNDATION_TREASURY` inside the same PTB
 *      strictly when explicitly requested (`100..500` bps).
 */

export const AFTERMATH_TX_V1_URL = 'https://aftermath.finance/api/router/v1/transactions/trade';

export interface SwapPtbBuildRequest {
  readonly walletAddress: string;
  readonly from: DexTokenSpec;
  readonly to: DexTokenSpec;
  readonly amountIn: number;
  readonly slippageBps: number;
  readonly preferredQuote?: LiveDexQuote;
  /** Default 0 (100% net trader output unless user explicitly toggles 100..500 bps) */
  readonly waterSplitBps?: number;
  readonly referrerAddress?: string;
}

export interface CompiledSwapPtb {
  readonly ok: boolean;
  readonly venueUsed: string;
  readonly builderKind: 'aftermath_v1' | 'deepbook_v3_direct';
  readonly tx?: Transaction;
  readonly txBytesB64: string;
  readonly expectedOut: number;
  readonly minOut: number;
  readonly slippageBps: number;
  readonly waterSplitBps: number;
  readonly waterDonationSui: number;
  readonly simulatedSuccess: boolean;
  readonly computationCostMist: string;
  readonly storageCostMist: string;
  readonly storageRebateMist: string;
  readonly netGasMist: string;
  readonly balanceChanges: Array<{ owner: string; coinType: string; amount: string }>;
  readonly simulationError?: string;
  readonly error?: string;
}

function findMatchingMainnetDeepBookPool(
  fromType: string,
  toType: string,
): { poolKey: string; isBaseToQuote: boolean } | null {
  const fromNorm = normalizeCoinTypeLookupKey(fromType);
  const toNorm = normalizeCoinTypeLookupKey(toType);

  for (const [poolKey, pool] of Object.entries(mainnetPools)) {
    const baseSpec = mainnetCoins[pool.baseCoin];
    const quoteSpec = mainnetCoins[pool.quoteCoin];
    if (!baseSpec || !quoteSpec) continue;
    const baseNorm = normalizeCoinTypeLookupKey(baseSpec.type);
    const quoteNorm = normalizeCoinTypeLookupKey(quoteSpec.type);
    if (baseNorm === fromNorm && quoteNorm === toNorm) {
      return { poolKey, isBaseToQuote: true };
    }
    if (quoteNorm === fromNorm && baseNorm === toNorm) {
      return { poolKey, isBaseToQuote: false };
    }
  }
  return null;
}

function appendOptInWaterSplit(
  tx: Transaction,
  from: DexTokenSpec,
  amountInRaw: bigint,
  waterSplitBps: number,
): number {
  if (!Number.isFinite(waterSplitBps) || waterSplitBps <= 0) return 0;
  const safeBps = Math.max(100, Math.min(500, Math.round(waterSplitBps)));
  // When paying with SUI, split exact bps cleanly from tx.gas into Lofi Foundation Treasury.
  if (normalizeCoinTypeLookupKey(from.coinType) === normalizeCoinTypeLookupKey(SUI_COIN_TYPE)) {
    const donationMist = (amountInRaw * BigInt(safeBps)) / 10_000n;
    if (donationMist > 0n) {
      const [gift] = tx.splitCoins(tx.gas, [donationMist]);
      tx.transferObjects([gift], LOFI_FOUNDATION_TREASURY);
      return Number(donationMist) / 1e9;
    }
  }
  return 0;
}

const FORBIDDEN_ROUTER_CMD_RE =
  /(UpgradeCap|TreasuryCap|DenyCap|AdminCap|MintCap|OwnerCap|Publisher|KioskOwnerCap|transfer_cap|make_immutable)/i;

function verifySwapTxCommandsAndMinOut(params: {
  tx: Transaction;
  senderAddress: string;
  toCoinType: string;
  toDecimals: number;
  minOutRaw: bigint;
  sim: { success: boolean; balanceChanges: Array<{ owner: string; coinType: string; amount: string }> };
}): string | null {
  for (const cmd of params.tx.getData().commands) {
    if (cmd.$kind === 'MoveCall') {
      const mc = cmd.MoveCall;
      const sig = `${mc.module}::${mc.function} ${(mc.typeArguments ?? []).join(' ')}`;
      if (FORBIDDEN_ROUTER_CMD_RE.test(sig)) {
        return `Blocked suspicious external router MoveCall: ${mc.module}::${mc.function}`;
      }
    }
  }
  if (!params.sim.success) {
    return null; // handled by caller via sim.error
  }
  if (params.minOutRaw <= 0n) {
    return 'Refusing swap with zero minimum acceptable output (minOutRaw=0).';
  }
  const senderNorm = params.senderAddress.trim().toLowerCase().replace(/^0x/, '').padStart(64, '0');
  const toNorm = normalizeCoinTypeLookupKey(params.toCoinType);
  const outDeltaRaw = params.sim.balanceChanges
    .filter((bc) => {
      const ownerNorm = bc.owner.trim().toLowerCase().replace(/^0x/, '').padStart(64, '0');
      return ownerNorm === senderNorm && normalizeCoinTypeLookupKey(bc.coinType) === toNorm;
    })
    .reduce((acc, bc) => (/^-?\d+$/.test(bc.amount.trim()) ? acc + BigInt(bc.amount.trim()) : acc), 0n);
  // Strict BigInt minOut check (zero +1% slack, zero micro-decimal .toFixed(6) truncation, rejects 0-fill!)
  if (outDeltaRaw <= 0n || outDeltaRaw < params.minOutRaw) {
    return `Simulated net output (${fromRawUnits(outDeltaRaw, params.toDecimals)}) is below minimum acceptable output (${fromRawUnits(params.minOutRaw, params.toDecimals)}).`;
  }
  return null;
}

async function readBoundedJson(res: Response, maxBytes = 1024 * 1024): Promise<unknown> {
  const len = Number(res.headers.get('content-length') ?? '0');
  if (Number.isFinite(len) && len > maxBytes) throw new Error('Router payload exceeded safety cap.');
  const text = await res.text();
  if (text.length > maxBytes) throw new Error('Router payload exceeded safety cap.');
  return JSON.parse(text);
}

async function fetchAftermathRouteAndTxKind(params: {
  walletAddress: string;
  from: DexTokenSpec;
  to: DexTokenSpec;
  amountInRaw: bigint;
  slippageDecimal: number;
  cachedRoute?: unknown;
}): Promise<{ route: unknown; txKind: string; expectedOutRaw: bigint }> {
  let route = params.cachedRoute;
  if (!route) {
    const rRes = await fetch(AFTERMATH_ROUTER_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        coinInType: params.from.coinType,
        coinOutType: params.to.coinType,
        coinInAmount: params.amountInRaw.toString(),
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (!rRes.ok) throw new Error(`Aftermath route HTTP ${rRes.status}`);
    route = await readBoundedJson(rRes);
  }

  const routeRec = route as { coinOut?: { amount?: string } };
  const outClean = String(routeRec?.coinOut?.amount ?? '0').replace(/n$/i, '');
  const expectedOutRaw = /^\d+$/.test(outClean) ? BigInt(outClean) : 0n;
  if (expectedOutRaw <= 0n) {
    throw new Error('Aftermath returned empty route output for swap PTB compilation.');
  }

  const txRes = await fetch(AFTERMATH_TX_V1_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      walletAddress: params.walletAddress,
      completeRoute: route,
      slippage: params.slippageDecimal,
      isSponsoredTx: false,
    }),
    signal: AbortSignal.timeout(8500),
  });
  if (!txRes.ok) {
    const msg = await txRes.text().catch(() => '');
    throw new Error(`Aftermath v1 PTB build HTTP ${txRes.status}: ${msg.slice(0, 120)}`);
  }
  const txJson = (await txRes.json()) as { txKind?: string };
  if (!txJson.txKind) {
    throw new Error('Aftermath v1 response missing unbound txKind bytes.');
  }
  return { route, txKind: txJson.txKind, expectedOutRaw };
}

/**
 * Compiles a non-custodial Mainnet Swap PTB and runs a real Sui Mainnet GraphQL `simulateTransaction`.
 */
export async function compileAndSimulateSwapPtb(
  req: SwapPtbBuildRequest,
): Promise<CompiledSwapPtb> {
  const cleanAddr = req.walletAddress.trim();
  if (!/^0x[0-9a-fA-F]{1,64}$/.test(cleanAddr)) {
    return {
      ok: false,
      venueUsed: 'None',
      builderKind: 'aftermath_v1',
      txBytesB64: '',
      expectedOut: 0,
      minOut: 0,
      slippageBps: req.slippageBps,
      waterSplitBps: req.waterSplitBps ?? 0,
      waterDonationSui: 0,
      simulatedSuccess: false,
      computationCostMist: '0',
      storageCostMist: '0',
      storageRebateMist: '0',
      netGasMist: '0',
      balanceChanges: [],
      error: 'Connect or select a valid Sui wallet address first.',
    };
  }

  // Cap slippage at 500 bps (5%) and reject negative waterSplitBps (never silently turn negative into 1% donation!).
  const safeSlippageBps = Math.max(5, Math.min(500, Math.round(req.slippageBps || 50)));
  const slippageDecimal = safeSlippageBps / 10_000;
  const rawWater = Number(req.waterSplitBps ?? 0);
  if (!Number.isFinite(rawWater) || rawWater < 0 || rawWater > 500) {
    return {
      ok: false,
      venueUsed: 'None',
      builderKind: 'aftermath_v1',
      txBytesB64: '',
      expectedOut: 0,
      minOut: 0,
      slippageBps: safeSlippageBps,
      waterSplitBps: 0,
      waterDonationSui: 0,
      simulatedSuccess: false,
      computationCostMist: '0',
      storageCostMist: '0',
      storageRebateMist: '0',
      netGasMist: '0',
      balanceChanges: [],
      error: 'Invalid water split bps — must be 0 or between 100 and 500.',
    };
  }
  const waterSplitBps = rawWater === 0 ? 0 : Math.max(100, Math.min(500, Math.round(rawWater)));
  const amountInRaw = toRawUnits(req.amountIn, req.from.decimals);
  if (amountInRaw <= 0n) {
    return {
      ok: false,
      venueUsed: 'None',
      builderKind: 'aftermath_v1',
      txBytesB64: '',
      expectedOut: 0,
      minOut: 0,
      slippageBps: safeSlippageBps,
      waterSplitBps,
      waterDonationSui: 0,
      simulatedSuccess: false,
      computationCostMist: '0',
      storageCostMist: '0',
      storageRebateMist: '0',
      netGasMist: '0',
      balanceChanges: [],
      error: 'Input swap amount must be greater than zero.',
    };
  }

  const wantDirectDeepBook =
    req.preferredQuote?.venueId === 'deepbook' ||
    (findMatchingMainnetDeepBookPool(req.from.coinType, req.to.coinType) !== null &&
      req.preferredQuote?.source === 'cetus_v3' &&
      req.preferredQuote.protocolsUsed.length === 1 &&
      req.preferredQuote.protocolsUsed[0] === 'DEEPBOOKV3');

  const dbPoolMatch = wantDirectDeepBook
    ? findMatchingMainnetDeepBookPool(req.from.coinType, req.to.coinType)
    : null;

  const client = sharedSuiTransport.getGraphQLClient('mainnet');

  try {
    let tx: Transaction;
    let builderKind: CompiledSwapPtb['builderKind'] = 'aftermath_v1';
    let venueUsed = req.preferredQuote?.venueLabel ?? 'Aftermath SOR';
    let expectedOut = req.preferredQuote?.amountOut ?? 0;

    if (dbPoolMatch) {
      const dbClient = new DeepBookClient({
        client,
        address: cleanAddr,
        network: 'mainnet',
      });
      // Verify on-chain whitelist status before hardcoding deepAmount=0:
      // non-whitelisted pools charge DEEP taker fees and can abort or 0-fill without DEEP.
      let isWhitelisted = false;
      try {
        isWhitelisted = await dbClient.whitelisted(dbPoolMatch.poolKey);
      } catch {
        isWhitelisted = false;
      }

      if (!isWhitelisted) {
        if (req.preferredQuote?.venueId === 'deepbook') {
          return {
            ok: false,
            venueUsed: `DeepBook v3 Direct (${dbPoolMatch.poolKey.replace('_', '/')})`,
            builderKind: 'deepbook_v3_direct',
            txBytesB64: '',
            expectedOut: 0,
            minOut: 0,
            slippageBps: safeSlippageBps,
            waterSplitBps,
            waterDonationSui: 0,
            simulatedSuccess: false,
            computationCostMist: '0',
            storageCostMist: '0',
            storageRebateMist: '0',
            netGasMist: '0',
            balanceChanges: [],
            error: `DeepBook v3 pool ${dbPoolMatch.poolKey.replace('_', '/')} is not whitelisted (or whitelist check failed) and requires DEEP taker fees — refusing to submit deepAmount=0. Use Aftermath Smart-Order Router instead.`,
          };
        }
        // Auto-selected single-hop Cetus->DEEPBOOKV3 quote on a non-whitelisted pool:
        // fall through cleanly to Aftermath v1 below instead of sending deepAmount=0.
      } else {
        builderKind = 'deepbook_v3_direct';
        venueUsed = `DeepBook v3 Direct (${dbPoolMatch.poolKey.replace('_', '/')})`;
        tx = new Transaction();
        tx.setSender(cleanAddr);

        const waterSui = appendOptInWaterSplit(tx, req.from, amountInRaw, waterSplitBps);
        const effectiveAmount =
          waterSui > 0 && normalizeCoinTypeLookupKey(req.from.coinType) === normalizeCoinTypeLookupKey(SUI_COIN_TYPE)
            ? Math.max(0, req.amountIn - waterSui)
            : req.amountIn;

        if (effectiveAmount <= 0) {
          return {
            ok: false,
            venueUsed,
            builderKind,
            txBytesB64: '',
            expectedOut: 0,
            minOut: 0,
            slippageBps: safeSlippageBps,
            waterSplitBps,
            waterDonationSui: waterSui,
            simulatedSuccess: false,
            computationCostMist: '0',
            storageCostMist: '0',
            storageRebateMist: '0',
            netGasMist: '0',
            balanceChanges: [],
            error: 'Net swap amount after water split must be greater than zero.',
          };
        }

        // Adjust expectedOut proportionally when paying a clean-water split from SUI input,
        // and fail closed if quote/minOut is missing so we never sign an unprotected minOut=0 swap.
        const ratio = req.amountIn > 0 ? effectiveAmount / req.amountIn : 0;
        const adjustedExpectedOut = expectedOut * ratio;
        const minOutFloat = adjustedExpectedOut > 0 ? adjustedExpectedOut * (1 - slippageDecimal) : 0;
        const minOutRaw = toRawUnits(minOutFloat, req.to.decimals);
        if (minOutFloat <= 0 || minOutRaw <= 0n) {
          return {
            ok: false,
            venueUsed,
            builderKind,
            txBytesB64: '',
            expectedOut: 0,
            minOut: 0,
            slippageBps: safeSlippageBps,
            waterSplitBps,
            waterDonationSui: waterSui,
            simulatedSuccess: false,
            computationCostMist: '0',
            storageCostMist: '0',
            storageRebateMist: '0',
            netGasMist: '0',
            balanceChanges: [],
            error: 'Missing live quote — refusing to compile a swap with zero slippage protection (minOut=0).',
          };
        }
        const [baseOut, quoteOut, deepOut] = dbPoolMatch.isBaseToQuote
          ? tx.add(
              dbClient.deepBook.swapExactBaseForQuote({
                poolKey: dbPoolMatch.poolKey,
                amount: effectiveAmount,
                deepAmount: 0,
                minOut: minOutFloat,
              }),
            )
          : tx.add(
              dbClient.deepBook.swapExactQuoteForBase({
                poolKey: dbPoolMatch.poolKey,
                amount: effectiveAmount,
                deepAmount: 0,
                minOut: minOutFloat,
              }),
            );
        tx.transferObjects([baseOut, quoteOut, deepOut], cleanAddr);

        const minOut = Number(fromRawUnits(minOutRaw, req.to.decimals).toFixed(Math.min(req.to.decimals, 9)));
        const builtBytes = await tx.build({ client });
        const sim = await sharedSuiTransport.simulateRawTransaction('mainnet', builtBytes);
        const guardError = verifySwapTxCommandsAndMinOut({
          tx,
          senderAddress: cleanAddr,
          toCoinType: req.to.coinType,
          toDecimals: req.to.decimals,
          minOutRaw,
          sim,
        });
        const ok = sim.success && !guardError;
        return {
          ok,
          venueUsed,
          builderKind,
          tx: ok ? tx : undefined,
          txBytesB64: toBase64(builtBytes),
          expectedOut: Number(adjustedExpectedOut.toFixed(6)),
          minOut,
          slippageBps: safeSlippageBps,
          waterSplitBps,
          waterDonationSui: waterSui,
          simulatedSuccess: sim.success,
          computationCostMist: sim.gasComputationMist,
          storageCostMist: sim.gasStorageMist,
          storageRebateMist: sim.gasRebateMist,
          netGasMist: sim.netGasMist,
          balanceChanges: sim.balanceChanges,
          simulationError: guardError ?? sim.error,
          error: ok ? undefined : (guardError ?? sim.error ?? 'Swap simulation failed.'),
        };
      }
    }

    // Default executable path: Aftermath v1 unbound txKind (covers all Mainnet DEX pairs + memecoins)
    const waterDonationEstimateSui =
      waterSplitBps > 0 && normalizeCoinTypeLookupKey(req.from.coinType) === normalizeCoinTypeLookupKey(SUI_COIN_TYPE)
        ? (req.amountIn * Math.max(100, Math.min(500, waterSplitBps))) / 10_000
        : 0;
    const netInRaw =
      waterDonationEstimateSui > 0
        ? amountInRaw - (amountInRaw * BigInt(Math.max(100, Math.min(500, waterSplitBps)))) / 10_000n
        : amountInRaw;

    const aft = await fetchAftermathRouteAndTxKind({
      walletAddress: cleanAddr,
      from: req.from,
      to: req.to,
      amountInRaw: netInRaw,
      slippageDecimal,
      cachedRoute: waterDonationEstimateSui === 0 ? req.preferredQuote?.rawAftermathRoute : undefined,
    });

    tx = Transaction.fromKind(aft.txKind);
    tx.setSender(cleanAddr);
    const actualWater = appendOptInWaterSplit(tx, req.from, amountInRaw, waterSplitBps);
    const slipBpsBig = BigInt(Math.round(slippageDecimal * 10_000));
    const minOutRaw = (aft.expectedOutRaw * (10_000n - slipBpsBig)) / 10_000n;
    expectedOut = Number(fromRawUnits(aft.expectedOutRaw, req.to.decimals).toFixed(6));
    const minOut = Number(fromRawUnits(minOutRaw, req.to.decimals).toFixed(Math.min(req.to.decimals, 9)));
    venueUsed = 'Aftermath Smart-Order Router';

    const builtBytes = await tx.build({ client });
    const sim = await sharedSuiTransport.simulateRawTransaction('mainnet', builtBytes);
    const guardError = verifySwapTxCommandsAndMinOut({
      tx,
      senderAddress: cleanAddr,
      toCoinType: req.to.coinType,
      toDecimals: req.to.decimals,
      minOutRaw,
      sim,
    });
    const ok = sim.success && !guardError;

    return {
      ok,
      venueUsed,
      builderKind,
      tx: ok ? tx : undefined,
      txBytesB64: toBase64(builtBytes),
      expectedOut,
      minOut,
      slippageBps: safeSlippageBps,
      waterSplitBps,
      waterDonationSui: actualWater,
      simulatedSuccess: sim.success,
      computationCostMist: sim.gasComputationMist,
      storageCostMist: sim.gasStorageMist,
      storageRebateMist: sim.gasRebateMist,
      netGasMist: sim.netGasMist,
      balanceChanges: sim.balanceChanges,
      simulationError: guardError ?? sim.error,
      error: ok ? undefined : (guardError ?? sim.error ?? 'Swap simulation failed.'),
    };
  } catch (err) {
    return {
      ok: false,
      venueUsed: 'Unavailable',
      builderKind: 'aftermath_v1',
      txBytesB64: '',
      expectedOut: req.preferredQuote?.amountOut ?? 0,
      minOut: 0,
      slippageBps: safeSlippageBps,
      waterSplitBps,
      waterDonationSui: 0,
      simulatedSuccess: false,
      computationCostMist: '0',
      storageCostMist: '0',
      storageRebateMist: '0',
      netGasMist: '0',
      balanceChanges: [],
      error: err instanceof Error ? err.message : 'Swap PTB compilation failed.',
    };
  }
}
