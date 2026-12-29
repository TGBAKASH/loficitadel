/**
 * Live Keyless Scallop Protocol Lending & Risk Feed (`scallopRiskClient.ts`).
 * Replaces the HTTP-403-blocked Aftermath/Bluefin Perps endpoint in `LiquidationIntelPanel.tsx`.
 * Verified live `2026-12-27`: `GET https://sdk.api.scallop.io/api/market` -> HTTP 200, CORS `*`.
 */

export interface NormalizedScallopPoolRisk {
  readonly symbol: string;
  readonly coinType: string;
  readonly coinPriceUsd: number;
  readonly supplyUsd: number;
  readonly borrowUsd: number;
  readonly supplyApyPct: number;
  readonly borrowApyPct: number;
  readonly utilizationPct: number;
  readonly collateralFactorPct: number;
  readonly liquidationFactorPct: number;
  readonly liquidationPenaltyPct: number;
}

export interface ScallopMarketSnapshot {
  readonly totalTvlUsd: number;
  readonly updatedAtIso: string | null;
  readonly pools: NormalizedScallopPoolRisk[];
  readonly source?: 'scallop_rest' | 'sui_graphql_onchain';
}

/**
 * Canonical immutable Sui Mainnet table UIDs inside Scallop's shared `Market` object
 * (`0xa757975255146dc9686aa823b7838b507f315d704f428cbadad3f4ea061939d9`).
 * Reading directly via Sui Mainnet GraphQL bypasses `sdk.api.scallop.io` HTTP 429 limits
 * with zero API keys and matches DefiLlama's on-chain adapter (`cash - revenue + collateral`, `debt`).
 */
export const SCALLOP_MAINNET_MARKET_TYPE =
  '0xefe8b36d5b2e43728cc323298626b83177803521d195cfb11e15b910e892fddf::market::Market' as const;

export const SCALLOP_MAINNET_MARKET_TABLES = {
  balanceSheets: '0x8708eb23153bdc4b345c9f536fe05b62206f3f55629b26389d4fe5f129bd8368',
  borrowDynamics: '0x2d878e129dec2d83f3e240fa403cd588bc5101dd9b60040c27007e24ef242d8d',
  interestModels: '0x1e8419e665b8b796723c97747c504f4a37a527d4f944f27ae9467ae68e8b50f9',
  riskModels: '0x4e5bcb98e020687fa7208486cbc3234e1696e6839c18336a65f70ede3fd59f36',
  collateralStats: '0x98c280251481ce42977b6f3d397ebf3c16980d33a3d10808704d0a6ac0f0e511',
} as const;

const Q32 = 2 ** 32;
const SECONDS_PER_YEAR = 31_536_000;

const SCALLOP_LEGACY_SYMBOL_PREFIX: Record<string, string> = {
  '0x5d4b302506645c37ff133b98c4b50a5ae14841659738d6d733d59d0d217a93bf': 'wUSDC',
  '0xc060006111016b8a020ad5b33834984a437aaa7d3c74c18e09a95d48aceab08c': 'wUSDT',
  '0xaf8cd5edc19c4512f4259f0bee101a40d41ebed738ade5874359610ef8eeced5': 'wETH',
  '0xb7844e289a8410e50fb3ca48d69eb9cf29e27d223ef90353fe1bd8e27ff8f3f8': 'wSOL',
  '0x027792d9fed7f9844eb4839566001bb6f6cb4804f66aa2da6fe1ee242d896881': 'wBTC',
};

export type ScallopDynamicFieldNode = {
  name?: { json?: unknown };
  value?: { json?: Record<string, unknown> };
};

export interface ScallopOnChainGqlTables {
  bs?: { dynamicFields?: { nodes?: ScallopDynamicFieldNode[] } };
  bd?: { dynamicFields?: { nodes?: ScallopDynamicFieldNode[] } };
  im?: { dynamicFields?: { nodes?: ScallopDynamicFieldNode[] } };
  rm?: { dynamicFields?: { nodes?: ScallopDynamicFieldNode[] } };
  cs?: { dynamicFields?: { nodes?: ScallopDynamicFieldNode[] } };
}

export interface LlamaCoinPriceMap {
  [key: string]: { price?: number; decimals?: number; symbol?: string } | undefined;
}

function normCoinKey(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  return s.startsWith('0x') ? s.toLowerCase() : `0x${s.toLowerCase()}`;
}

function fp32Value(raw: unknown): number {
  if (raw && typeof raw === 'object' && 'value' in raw) {
    return (Number((raw as { value?: unknown }).value ?? 0) || 0) / Q32;
  }
  return (Number(raw ?? 0) || 0) / Q32;
}

export function buildScallopOnChainGraphqlQuery(
  tables: typeof SCALLOP_MAINNET_MARKET_TABLES = SCALLOP_MAINNET_MARKET_TABLES,
): string {
  return `{
    bs: address(address: "${tables.balanceSheets}") { dynamicFields(first: 50) { nodes { name { json } value { ... on MoveValue { json } } } } }
    bd: address(address: "${tables.borrowDynamics}") { dynamicFields(first: 50) { nodes { name { json } value { ... on MoveValue { json } } } } }
    im: address(address: "${tables.interestModels}") { dynamicFields(first: 50) { nodes { name { json } value { ... on MoveValue { json } } } } }
    rm: address(address: "${tables.riskModels}") { dynamicFields(first: 50) { nodes { name { json } value { ... on MoveValue { json } } } } }
    cs: address(address: "${tables.collateralStats}") { dynamicFields(first: 50) { nodes { name { json } value { ... on MoveValue { json } } } } }
  }`;
}

export function parseScallopOnChainMarket(
  gqlData: ScallopOnChainGqlTables | null | undefined,
  llamaCoins: LlamaCoinPriceMap,
  nowIso = new Date().toISOString(),
): ScallopMarketSnapshot & { totalBorrowedUsd: number; totalPoolCashUsd: number; totalCollateralUsd: number } {
  const bsNodes = gqlData?.bs?.dynamicFields?.nodes ?? [];
  const bdMap = new Map<string, Record<string, unknown>>();
  const imMap = new Map<string, Record<string, unknown>>();
  const rmMap = new Map<string, Record<string, unknown>>();
  const origCase = new Map<string, string>();

  const registerCoin = (raw: unknown): string => {
    const s = String(raw ?? '').trim();
    const with0x = s.startsWith('0x') ? s : `0x${s}`;
    const k = with0x.toLowerCase();
    if (s && !origCase.has(k)) origCase.set(k, with0x);
    return k;
  };

  for (const n of gqlData?.bd?.dynamicFields?.nodes ?? []) {
    const k = registerCoin(n.name?.json);
    if (k && n.value?.json) bdMap.set(k, n.value.json);
  }
  for (const n of gqlData?.im?.dynamicFields?.nodes ?? []) {
    const k = registerCoin(n.name?.json);
    if (k && n.value?.json) imMap.set(k, n.value.json);
  }
  for (const n of gqlData?.rm?.dynamicFields?.nodes ?? []) {
    const k = registerCoin(n.name?.json);
    if (k && n.value?.json) rmMap.set(k, n.value.json);
  }

  // Exact DefiLlama lookup (matches DefiLlama keys case-insensitively)
  const priceByNorm = new Map<string, { price: number; decimals: number; symbol: string }>();
  for (const [k, v] of Object.entries(llamaCoins ?? {})) {
    if (!v) continue;
    const stripped = k.replace(/^sui:/i, '');
    const nk = normCoinKey(stripped);
    if (nk && Number.isFinite(v.price) && Number(v.price) >= 0) {
      priceByNorm.set(nk, {
        price: Number(v.price),
        decimals: Number.isFinite(v.decimals) ? Number(v.decimals) : 9,
        symbol: String(v.symbol ?? stripped.split('::').pop() ?? 'COIN'),
      });
    }
  }

  let totalPoolCashUsd = 0;
  let totalBorrowedUsd = 0;
  let totalCollateralUsd = 0;
  const pools: NormalizedScallopPoolRisk[] = [];

  for (const n of bsNodes) {
    const k = registerCoin(n.name?.json);
    const val = n.value?.json;
    if (!k || !val) continue;
    const meta = priceByNorm.get(k);
    if (!meta || meta.price <= 0) continue;

    const scale = 10 ** meta.decimals;
    const cashNet = Math.max(0, (Number(val.cash ?? 0) || 0) - (Number(val.revenue ?? 0) || 0)) / scale;
    const debt = Math.max(0, Number(val.debt ?? 0) || 0) / scale;
    const supplyTokens = cashNet + debt;
    const supplyUsd = supplyTokens * meta.price;
    const borrowUsd = debt * meta.price;
    totalPoolCashUsd += cashNet * meta.price;
    totalBorrowedUsd += borrowUsd;

    const bd = bdMap.get(k);
    const im = imMap.get(k);
    const rm = rmMap.get(k);
    const rateScale = Math.max(1, Number(bd?.interest_rate_scale ?? im?.interest_rate_scale ?? 10_000_000));
    const borrowAprPct = bd ? (fp32Value(bd.interest_rate) / rateScale) * SECONDS_PER_YEAR * 100 : 0;
    const revenueFactor = im ? Math.min(1, Math.max(0, fp32Value(im.revenue_factor))) : 0;
    const utilization = supplyTokens > 0 ? Math.min(1, Math.max(0, debt / supplyTokens)) : 0;
    const supplyAprPct = borrowAprPct * utilization * (1 - revenueFactor);

    const pkgPrefix = k.split('::')[0] ?? '';
    const displaySymbol = SCALLOP_LEGACY_SYMBOL_PREFIX[pkgPrefix] ?? meta.symbol;

    pools.push({
      symbol: displaySymbol,
      coinType: origCase.get(k) ?? k,
      coinPriceUsd: meta.price,
      supplyUsd: Math.max(0, supplyUsd),
      borrowUsd: Math.max(0, borrowUsd),
      supplyApyPct: Number(supplyAprPct.toFixed(2)),
      borrowApyPct: Number(borrowAprPct.toFixed(2)),
      utilizationPct: Number((utilization * 100).toFixed(1)),
      collateralFactorPct: rm ? Number((fp32Value(rm.collateral_factor) * 100).toFixed(1)) : 0,
      liquidationFactorPct: rm ? Number((fp32Value(rm.liquidation_factor) * 100).toFixed(1)) : 0,
      liquidationPenaltyPct: rm ? Number((fp32Value(rm.liquidation_penalty) * 100).toFixed(1)) : 0,
    });
  }

  for (const n of gqlData?.cs?.dynamicFields?.nodes ?? []) {
    const k = normCoinKey(n.name?.json);
    const meta = priceByNorm.get(k);
    if (!meta || meta.price <= 0) continue;
    const amt = Math.max(0, Number(n.value?.json?.amount ?? 0) || 0) / 10 ** meta.decimals;
    totalCollateralUsd += amt * meta.price;
  }

  pools.sort((a, b) => b.supplyUsd - a.supplyUsd);
  return {
    totalTvlUsd: Math.max(0, Math.round(totalPoolCashUsd + totalCollateralUsd)),
    totalPoolCashUsd: Math.round(totalPoolCashUsd),
    totalCollateralUsd: Math.round(totalCollateralUsd),
    totalBorrowedUsd: Math.round(totalBorrowedUsd),
    updatedAtIso: nowIso,
    pools,
    source: 'sui_graphql_onchain',
  };
}

export function parseScallopMarketRisk(payload: unknown): ScallopMarketSnapshot {
  const empty: ScallopMarketSnapshot = { totalTvlUsd: 0, updatedAtIso: null, pools: [] };
  if (!payload || typeof payload !== 'object') return empty;
  const obj = payload as {
    tvl?: unknown;
    updatedAt?: unknown;
    pools?: Array<Record<string, unknown>>;
    collaterals?: Array<Record<string, unknown>>;
  };

  const collateralByCoin = new Map<string, Record<string, unknown>>();
  if (Array.isArray(obj.collaterals)) {
    for (const c of obj.collaterals) {
      const ct = String(c.coinType ?? '').trim().toLowerCase();
      if (ct) collateralByCoin.set(ct, c);
      const sym = String(c.symbol ?? '').trim().toLowerCase();
      if (sym && !collateralByCoin.has(sym)) collateralByCoin.set(sym, c);
    }
  }

  const rawPools = Array.isArray(obj.pools) ? obj.pools : [];
  const pools: NormalizedScallopPoolRisk[] = [];
  for (const p of rawPools) {
    const symbol = String(p.symbol ?? p.coinName ?? '').trim();
    const coinType = String(p.coinType ?? '').trim();
    if (!symbol) continue;
    const coinPriceUsd = Number(p.coinPrice ?? p.price ?? 0) || 0;
    const supplyCoin = Number(p.supplyCoin ?? p.supplyAmount ?? 0) || 0;
    const borrowCoin = Number(p.borrowCoin ?? p.borrowAmount ?? 0) || 0;
    const supplyUsd = Number(p.supplyValue ?? p.supplyUsd ?? supplyCoin * coinPriceUsd) || 0;
    const borrowUsd = Number(p.borrowValue ?? p.borrowUsd ?? borrowCoin * coinPriceUsd) || 0;
    const alreadyPct = Boolean(p.alreadyPercent);
    const rawSupplyApy = Number(p.supplyApy ?? 0) || 0;
    const rawBorrowApy = Number(p.borrowApy ?? 0) || 0;
    const rawUtil = Number(p.utilizationRate ?? (supplyUsd > 0 ? borrowUsd / supplyUsd : 0)) || 0;

    const col =
      collateralByCoin.get(coinType.toLowerCase()) ??
      collateralByCoin.get(symbol.toLowerCase());
    const rawCf = Number(col?.collateralFactor ?? p.collateralFactor ?? 0) || 0;
    const rawLf = Number(col?.liquidationFactor ?? p.liquidationFactor ?? 0) || 0;
    const rawLp = Number(col?.liquidationPenalty ?? col?.liquidationDiscount ?? p.liquidationPenalty ?? 0) || 0;

    const toPct = (v: number, thresh: number) => (alreadyPct ? v : v <= thresh ? v * 100 : v);

    pools.push({
      symbol,
      coinType,
      coinPriceUsd,
      supplyUsd: Math.max(0, supplyUsd),
      borrowUsd: Math.max(0, borrowUsd),
      supplyApyPct: Number(toPct(rawSupplyApy, 5).toFixed(2)),
      borrowApyPct: Number(toPct(rawBorrowApy, 5).toFixed(2)),
      utilizationPct: Number(Math.min(100, Math.max(0, toPct(rawUtil, 1.2))).toFixed(1)),
      collateralFactorPct: Number(toPct(rawCf, 1.2).toFixed(1)),
      liquidationFactorPct: Number(toPct(rawLf, 1.2).toFixed(1)),
      liquidationPenaltyPct: Number(toPct(rawLp, 1.2).toFixed(1)),
    });
  }

  pools.sort((a, b) => b.supplyUsd - a.supplyUsd);
  return {
    totalTvlUsd: Math.max(0, Number(obj.tvl ?? 0) || 0),
    updatedAtIso: typeof obj.updatedAt === 'string' ? obj.updatedAt : null,
    pools,
  };
}
