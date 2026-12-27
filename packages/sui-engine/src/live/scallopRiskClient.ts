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
    const rawSupplyApy = Number(p.supplyApy ?? 0) || 0;
    const rawBorrowApy = Number(p.borrowApy ?? 0) || 0;
    const rawUtil = Number(p.utilizationRate ?? (supplyUsd > 0 ? borrowUsd / supplyUsd : 0)) || 0;

    const col =
      collateralByCoin.get(coinType.toLowerCase()) ??
      collateralByCoin.get(symbol.toLowerCase());
    const rawCf = Number(col?.collateralFactor ?? p.collateralFactor ?? 0) || 0;
    const rawLf = Number(col?.liquidationFactor ?? p.liquidationFactor ?? 0) || 0;
    const rawLp = Number(col?.liquidationPenalty ?? col?.liquidationDiscount ?? p.liquidationPenalty ?? 0) || 0;

    pools.push({
      symbol,
      coinType,
      coinPriceUsd,
      supplyUsd: Math.max(0, supplyUsd),
      borrowUsd: Math.max(0, borrowUsd),
      supplyApyPct: Number((rawSupplyApy <= 5 ? rawSupplyApy * 100 : rawSupplyApy).toFixed(2)),
      borrowApyPct: Number((rawBorrowApy <= 5 ? rawBorrowApy * 100 : rawBorrowApy).toFixed(2)),
      utilizationPct: Number(Math.min(100, Math.max(0, rawUtil <= 1.2 ? rawUtil * 100 : rawUtil)).toFixed(1)),
      collateralFactorPct: Number((rawCf <= 1.2 ? rawCf * 100 : rawCf).toFixed(1)),
      liquidationFactorPct: Number((rawLf <= 1.2 ? rawLf * 100 : rawLf).toFixed(1)),
      liquidationPenaltyPct: Number((rawLp <= 1.2 ? rawLp * 100 : rawLp).toFixed(1)),
    });
  }

  pools.sort((a, b) => b.supplyUsd - a.supplyUsd);
  return {
    totalTvlUsd: Math.max(0, Number(obj.tvl ?? 0) || 0),
    updatedAtIso: typeof obj.updatedAt === 'string' ? obj.updatedAt : null,
    pools,
  };
}
