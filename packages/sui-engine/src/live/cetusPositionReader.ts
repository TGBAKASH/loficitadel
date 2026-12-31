/**
 * Read-Only Cetus CLMM Position NFT Reader (`cetusPositionReader.ts`).
 *
 * Reads owned Cetus Position NFTs directly from Sui Mainnet GraphQL (`sharedSuiTransport`),
 * batch-fetches their unique pools in a single aliased query, and resolves coin decimals
 * via `getManyCoinMetadataLive` (zero `@cetusprotocol/*` SDK bloat!).
 *
 * Guardrails:
 *   - `decodeSignedI32Bits` converts Sui Move `I32 { bits: u32 }` (e.g. `4294523716 -> -443580`).
 *   - `normalizeCetusCoinType` restores missing leading `0x` on Cetus Position NFT coin types.
 *   - When `resolvedFrom === 'fallback'`, sets `decimalsUnverified: true` and suppresses human
 *     tick prices (showing raw ticks instead of a potentially `10^3`–`10^7` wrong price!).
 *   - Returns `partialSample: true` when `pageInfo.hasNextPage === true` (>25 positions).
 */

import type { SuiNetwork } from '../clients/dualNetwork.js';
import { getManyCoinMetadataLive, normalizeCoinTypeLookupKey } from '../transport/coinMetadataRegistry.js';
import { sharedSuiTransport } from '../transport/suiTransportPool.js';
import { padSuiHex64 } from './protocolRegistry.js';

export const CETUS_POSITION_TYPE =
  '0x1eabed72c53feb3805120a081dc15963c204dc8d091542592abaf7a35689b2fb::position::Position';

export type CetusPositionStatus =
  | 'IN_RANGE'
  | 'BELOW_RANGE'
  | 'ABOVE_RANGE'
  | 'EMPTY_LIQUIDITY'
  | 'POOL_PAUSED'
  | 'UNKNOWN';

export interface CetusPositionSummary {
  readonly objectId: string;
  readonly poolId: string;
  readonly index: string | null;
  readonly name: string;
  readonly coinTypeA: string;
  readonly coinTypeB: string;
  readonly symbolA: string;
  readonly symbolB: string;
  readonly decimalsA: number;
  readonly decimalsB: number;
  readonly decimalsUnverified: boolean;
  readonly tickLower: number | null;
  readonly tickUpper: number | null;
  readonly currentTick: number | null;
  readonly lowerPrice: number | null;
  readonly upperPrice: number | null;
  readonly currentPrice: number | null;
  readonly liquidityRaw: string;
  readonly poolPaused: boolean;
  readonly status: CetusPositionStatus;
}

export interface CetusPositionsReport {
  readonly status: 'ok' | 'empty' | 'unsupported_network' | 'error';
  readonly partialSample: boolean;
  readonly positions: readonly CetusPositionSummary[];
  readonly error?: string;
}

export function decodeSignedI32Bits(raw: unknown): number | null {
  let num: number | null = null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    num = raw;
  } else if (typeof raw === 'string' && /^-?\d+$/.test(raw.trim())) {
    num = Number(raw.trim());
  } else if (raw && typeof raw === 'object' && 'bits' in raw) {
    const bits = (raw as { bits?: unknown }).bits;
    if (typeof bits === 'number' && Number.isFinite(bits)) num = bits;
    else if (typeof bits === 'string' && /^\d+$/.test(bits.trim())) num = Number(bits.trim());
  }
  if (num === null) return null;
  // Convert unsigned 32-bit two's complement representation into signed JS int32
  return num | 0;
}

export function normalizeCetusCoinType(raw: string): string {
  const clean = String(raw ?? '').trim();
  if (!clean) return '';
  const withPrefix = clean.startsWith('0x') || clean.startsWith('0X') ? clean : `0x${clean}`;
  const parts = withPrefix.split('::');
  if (parts.length !== 3) return withPrefix;
  return `${padSuiHex64(parts[0]!)}::${parts[1]}::${parts[2]}`;
}

export function tickToHumanPrice(tick: number, decimalsA: number, decimalsB: number): number | null {
  if (!Number.isFinite(tick) || !Number.isInteger(decimalsA) || !Number.isInteger(decimalsB)) return null;
  const val = Math.pow(1.0001, tick) * Math.pow(10, decimalsA - decimalsB);
  return Number.isFinite(val) && val > 0 ? val : null;
}

function classifyPositionStatus(params: {
  liquidityRaw: string;
  poolPaused: boolean;
  tickLower: number | null;
  tickUpper: number | null;
  currentTick: number | null;
}): CetusPositionStatus {
  if (params.liquidityRaw === '0' || !params.liquidityRaw) return 'EMPTY_LIQUIDITY';
  if (params.poolPaused) return 'POOL_PAUSED';
  if (params.tickLower === null || params.tickUpper === null || params.currentTick === null) return 'UNKNOWN';
  if (params.currentTick < params.tickLower) return 'BELOW_RANGE';
  if (params.currentTick >= params.tickUpper) return 'ABOVE_RANGE';
  return 'IN_RANGE';
}

interface RawPositionNode {
  address?: string;
  asMoveObject?: {
    contents?: {
      json?: {
        id?: string;
        pool?: string;
        index?: string | number;
        name?: string;
        coin_type_a?: string;
        coin_type_b?: string;
        tick_lower_index?: unknown;
        tick_upper_index?: unknown;
        liquidity?: string | number;
      };
    };
  };
}

interface RawPoolJson {
  current_tick_index?: unknown;
  is_pause?: boolean;
}

export async function fetchCetusPositionsForWalletLive(
  ownerAddress: string,
  network: SuiNetwork = 'mainnet',
  signal?: AbortSignal,
): Promise<CetusPositionsReport> {
  if (network !== 'mainnet') {
    return { status: 'unsupported_network', partialSample: false, positions: [] };
  }
  const cleanAddr = ownerAddress.trim();
  if (!/^0x[0-9a-fA-F]{1,64}$/.test(cleanAddr)) {
    return { status: 'error', partialSample: false, positions: [], error: 'Invalid Sui wallet address.' };
  }

  try {
    const posQuery = `query CetusPositions($owner: SuiAddress!, $type: String!) {
      objects(first: 25, filter: { owner: $owner, type: $type }) {
        pageInfo { hasNextPage }
        nodes {
          address
          asMoveObject {
            contents { json }
          }
        }
      }
    }`;
    const posRes = await sharedSuiTransport.graphql<{
      objects?: { pageInfo?: { hasNextPage?: boolean }; nodes?: RawPositionNode[] };
    }>(
      network,
      posQuery,
      { owner: cleanAddr, type: CETUS_POSITION_TYPE },
      { signal, timeoutMs: 8_000 },
    );

    const nodes = posRes.data?.objects?.nodes ?? [];
    const partialSample = Boolean(posRes.data?.objects?.pageInfo?.hasNextPage);
    if (nodes.length === 0) {
      return { status: 'empty', partialSample: false, positions: [] };
    }

    const parsed = nodes
      .map((n) => {
        const j = n.asMoveObject?.contents?.json;
        if (!j || !j.pool) return null;
        return {
          objectId: n.address ?? j.id ?? '',
          poolId: j.pool.startsWith('0x') ? j.pool : `0x${j.pool}`,
          index: j.index !== undefined ? String(j.index) : null,
          name: j.name ?? 'Cetus Position',
          coinTypeA: normalizeCetusCoinType(j.coin_type_a ?? ''),
          coinTypeB: normalizeCetusCoinType(j.coin_type_b ?? ''),
          tickLower: decodeSignedI32Bits(j.tick_lower_index),
          tickUpper: decodeSignedI32Bits(j.tick_upper_index),
          liquidityRaw: String(j.liquidity ?? '0'),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x && x.objectId && x.poolId));

    if (parsed.length === 0) {
      return { status: 'empty', partialSample, positions: [] };
    }

    // Batch-fetch unique pools in ONE aliased GraphQL query (strictly validate hex IDs against injection)
    const uniquePools = Array.from(new Set(parsed.map((p) => p.poolId))).filter((id) =>
      /^0x[0-9a-fA-F]{1,64}$/.test(id),
    );
    if (uniquePools.length === 0) {
      return { status: 'empty', partialSample, positions: [] };
    }
    const aliasFields = uniquePools
      .map((id, i) => `p${i}: object(address: "${id}") { asMoveObject { contents { json } } }`)
      .join('\n');
    const uniqueCoins = Array.from(
      new Set(parsed.flatMap((p) => [p.coinTypeA, p.coinTypeB]).filter(Boolean)),
    );

    const [poolRes, metaMap] = await Promise.all([
      sharedSuiTransport
        .graphql<Record<string, { asMoveObject?: { contents?: { json?: RawPoolJson } } } | null>>(
          network,
          `query CetusPoolsBatch { ${aliasFields} }`,
          {},
          { signal, timeoutMs: 8_000 },
        )
        .catch(() => ({ data: {} as Record<string, { asMoveObject?: { contents?: { json?: RawPoolJson } } } | null> })),
      getManyCoinMetadataLive(uniqueCoins, network).catch(() => new Map()),
    ]);

    const poolData = poolRes.data ?? {};
    const poolStateById = new Map<string, { currentTick: number | null; paused: boolean }>();
    uniquePools.forEach((id, i) => {
      const pj = poolData[`p${i}`]?.asMoveObject?.contents?.json;
      poolStateById.set(id, {
        currentTick: pj ? decodeSignedI32Bits(pj.current_tick_index) : null,
        paused: Boolean(pj?.is_pause),
      });
    });

    const positions: CetusPositionSummary[] = parsed.map((p) => {
      const pState = poolStateById.get(p.poolId) ?? { currentTick: null, paused: false };
      const metaA = metaMap.get(normalizeCoinTypeLookupKey(p.coinTypeA)) ?? metaMap.get(p.coinTypeA);
      const metaB = metaMap.get(normalizeCoinTypeLookupKey(p.coinTypeB)) ?? metaMap.get(p.coinTypeB);
      const fallbackA = p.coinTypeA.split('::')[2] ?? 'A';
      const fallbackB = p.coinTypeB.split('::')[2] ?? 'B';
      const decimalsUnverified =
        !metaA || !metaB || metaA.resolvedFrom === 'fallback' || metaB.resolvedFrom === 'fallback';
      const decimalsA = metaA?.decimals ?? 9;
      const decimalsB = metaB?.decimals ?? 9;

      const lowerPrice =
        !decimalsUnverified && p.tickLower !== null ? tickToHumanPrice(p.tickLower, decimalsA, decimalsB) : null;
      const upperPrice =
        !decimalsUnverified && p.tickUpper !== null ? tickToHumanPrice(p.tickUpper, decimalsA, decimalsB) : null;
      const currentPrice =
        !decimalsUnverified && pState.currentTick !== null
          ? tickToHumanPrice(pState.currentTick, decimalsA, decimalsB)
          : null;

      return {
        objectId: p.objectId,
        poolId: p.poolId,
        index: p.index,
        name: p.name,
        coinTypeA: p.coinTypeA,
        coinTypeB: p.coinTypeB,
        symbolA: metaA?.symbol ?? fallbackA,
        symbolB: metaB?.symbol ?? fallbackB,
        decimalsA,
        decimalsB,
        decimalsUnverified,
        tickLower: p.tickLower,
        tickUpper: p.tickUpper,
        currentTick: pState.currentTick,
        lowerPrice,
        upperPrice,
        currentPrice,
        liquidityRaw: p.liquidityRaw,
        poolPaused: pState.paused,
        status: classifyPositionStatus({
          liquidityRaw: p.liquidityRaw,
          poolPaused: pState.paused,
          tickLower: p.tickLower,
          tickUpper: p.tickUpper,
          currentTick: pState.currentTick,
        }),
      };
    });

    return { status: 'ok', partialSample, positions };
  } catch (err) {
    return {
      status: 'error',
      partialSample: false,
      positions: [],
      error: err instanceof Error ? err.message : 'Unable to fetch Cetus positions.',
    };
  }
}
