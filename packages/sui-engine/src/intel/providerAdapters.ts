/**
 * Runtime-agnostic Sui Intel Provider Adapters (`providerAdapters.ts`).
 *
 * Hardens all third-party integrations against the exact real-world bugs discovered
 * during the Dec 25, 2026 live audit (`GLACIER_SUI_DATA_PROVIDER_AUDIT.md`):
 *   - Inodra `balances-at?timestamp=` silently fell back to the live tip checkpoint!
 *     Use `validateInodraAsOfTimestamp` to reject mismatched timestamps immediately.
 *   - Honest 4-tier provenance taxonomy for liquidation & historical views.
 *   - Tide tx-time USD (`priceAsOf`) & burn-only `ProtectedTreasury` helpers.
 *   - Safe parsers for keyless Aftermath Perps & NAVI lending pool risk data.
 */

export type IntelProvenanceTier =
  | 'actual_observed'
  | 'reconstructed_open_position'
  | 'estimated_liquidation_level'
  | 'unavailable_historical';

export interface InodraBalanceAtResult {
  readonly ok: boolean;
  readonly address: string;
  readonly requestedIso: string;
  readonly asOfTimestamp: string | null;
  readonly asOfCheckpoint: number | null;
  readonly driftSeconds: number | null;
  readonly balanceRaw: string;
  readonly warning?: string;
}

/**
 * Validates that an Inodra `balances-at?at=` response truly matches the requested timestamp
 * instead of silently returning today's tip checkpoint (observed when `?timestamp=` was sent).
 */
export function validateInodraAsOfTimestamp(
  requestedIso: string,
  payload: Record<string, unknown>,
  maxDriftSeconds = 3600,
): InodraBalanceAtResult {
  const inner =
    payload.data && typeof payload.data === 'object'
      ? (payload.data as Record<string, unknown>)
      : payload;
  const reqMs = Date.parse(requestedIso);
  const asOfRaw =
    typeof inner.asOfTimestamp === 'string'
      ? inner.asOfTimestamp
      : typeof inner.timestamp === 'string'
        ? inner.timestamp
        : null;
  const asOfMs = asOfRaw ? Date.parse(asOfRaw) : Number.NaN;
  const cpRaw = inner.asOfCheckpoint ?? inner.checkpoint;
  const asOfCheckpoint = Number.isFinite(Number(cpRaw)) ? Number(cpRaw) : null;
  const address = String(inner.address ?? '');
  const balancesArr = Array.isArray(inner.balances)
    ? (inner.balances as Array<{ coinType?: string; balance?: string }>)
    : [];
  const suiEntry = balancesArr.find((b) =>
    typeof b?.coinType === 'string' && b.coinType.toLowerCase().endsWith('::sui::sui'),
  );
  const balanceRaw = String(inner.balance ?? inner.totalBalance ?? suiEntry?.balance ?? '0');

  if (!Number.isFinite(reqMs)) {
    return {
      ok: false,
      address,
      requestedIso,
      asOfTimestamp: asOfRaw,
      asOfCheckpoint,
      driftSeconds: null,
      balanceRaw,
      warning: 'Invalid requested ISO timestamp.',
    };
  }
  if (!Number.isFinite(asOfMs)) {
    return {
      ok: false,
      address,
      requestedIso,
      asOfTimestamp: asOfRaw,
      asOfCheckpoint,
      driftSeconds: null,
      balanceRaw,
      warning: 'Response omitted asOfTimestamp — cannot confirm historical snapshot.',
    };
  }

  const driftSeconds = Math.round(Math.abs(asOfMs - reqMs) / 1000);
  if (driftSeconds > maxDriftSeconds) {
    return {
      ok: false,
      address,
      requestedIso,
      asOfTimestamp: asOfRaw,
      asOfCheckpoint,
      driftSeconds,
      balanceRaw,
      warning: `Timestamp drift ${driftSeconds}s exceeded tolerance (${maxDriftSeconds}s) — possible silent tip fallback.`,
    };
  }

  return {
    ok: true,
    address,
    requestedIso,
    asOfTimestamp: asOfRaw,
    asOfCheckpoint,
    driftSeconds,
    balanceRaw,
  };
}

export interface NormalizedTidePricePoint {
  readonly coinType: string;
  readonly priceUsd: number | null;
  readonly priceAsOf: string | null;
  readonly provenance: 'actual_observed' | 'unavailable_historical';
}

export function normalizeTidePricesPayload(
  raw: Record<string, unknown>,
  coinTypes: readonly string[],
): NormalizedTidePricePoint[] {
  const pricesObj =
    raw.prices && typeof raw.prices === 'object' ? (raw.prices as Record<string, unknown>) : raw;
  const asOf = typeof raw.asOf === 'string' ? raw.asOf : typeof raw.at === 'string' ? raw.at : null;

  return coinTypes.map((ct) => {
    const entry = pricesObj[ct];
    if (typeof entry === 'number' && Number.isFinite(entry) && entry > 0) {
      return { coinType: ct, priceUsd: entry, priceAsOf: asOf, provenance: 'actual_observed' };
    }
    if (entry && typeof entry === 'object') {
      const e = entry as Record<string, unknown>;
      const usd = Number(e.usd ?? e.priceUsd ?? e.price ?? NaN);
      const ts = typeof e.priceAsOf === 'string' ? e.priceAsOf : asOf;
      if (Number.isFinite(usd) && usd > 0) {
        return { coinType: ct, priceUsd: usd, priceAsOf: ts, provenance: 'actual_observed' };
      }
    }
    return { coinType: ct, priceUsd: null, priceAsOf: asOf, provenance: 'unavailable_historical' };
  });
}

export interface NormalizedPerpMarket {
  readonly venue: 'aftermath_perps';
  readonly marketId: string;
  readonly symbol: string;
  readonly indexPriceUsd: number;
  readonly openInterest: number;
  readonly openInterestUsd: number;
  readonly estimatedFundingRate: number;
  readonly fundingFrequencyMs?: number;
  readonly marginRatioInitial: number;
  readonly marginRatioMaintenance: number;
  readonly provenance: 'reconstructed_open_position';
}

export function parseAftermathPerpMarkets(raw: unknown): NormalizedPerpMarket[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { markets?: unknown[] }).markets)
      ? (raw as { markets: unknown[] }).markets
      : [];
  const out: NormalizedPerpMarket[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const m = item as Record<string, unknown>;
    const params =
      m.marketParams && typeof m.marketParams === 'object'
        ? (m.marketParams as Record<string, unknown>)
        : {};
    const state =
      m.marketState && typeof m.marketState === 'object'
        ? (m.marketState as Record<string, unknown>)
        : {};
    const marketId = String(m.marketId ?? m.objectId ?? m.id ?? '');
    const symbol = String(
      params.baseAssetSymbol ?? m.symbol ?? m.name ?? marketId.slice(0, 10),
    );
    const idx = Number(m.indexPrice ?? m.markPrice ?? 0);
    if (!marketId || !Number.isFinite(idx)) continue;
    const openInterest = Number(state.openInterest ?? m.openInterest ?? 0) || 0;
    const openInterestUsd = idx > 0 ? openInterest * idx : 0;
    const rawFreq = String(params.fundingFrequencyMs ?? m.fundingFrequencyMs ?? '').replace(/n$/i, '');
    const parsedFreq = Number(rawFreq);
    out.push({
      venue: 'aftermath_perps',
      marketId,
      symbol,
      indexPriceUsd: idx,
      openInterest,
      openInterestUsd,
      estimatedFundingRate: Number(m.estimatedFundingRate ?? 0) || 0,
      ...(Number.isFinite(parsedFreq) && parsedFreq > 0 ? { fundingFrequencyMs: parsedFreq } : {}),
      marginRatioInitial: Number(params.marginRatioInitial ?? m.marginRatioInitial ?? 0) || 0,
      marginRatioMaintenance: Number(params.marginRatioMaintenance ?? m.marginRatioMaintenance ?? 0) || 0,
      provenance: 'reconstructed_open_position',
    });
  }
  return out;
}

export interface NormalizedNaviPoolRisk {
  readonly coinType: string;
  readonly symbol: string;
  readonly priceUsd: number;
  readonly ltv: number;
  readonly liquidationThreshold: number;
  readonly liquidationBonus: number;
  readonly totalSupply: number;
  readonly totalBorrow: number;
  readonly totalSupplyUsd: number;
  readonly totalBorrowUsd: number;
  readonly provenance: 'reconstructed_open_position';
}

export function parseNaviPoolsRisk(raw: unknown): NormalizedNaviPoolRisk[] {
  const data =
    raw && typeof raw === 'object' && (raw as { data?: unknown }).data !== undefined
      ? (raw as { data: unknown }).data
      : raw;
  const rows = Array.isArray(data) ? data : [];
  return rows
    .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
    .map((r) => {
      const coinType = String(r.suiCoinType ?? r.coinType ?? r.token ?? '');
      const tokenObj =
        r.token && typeof r.token === 'object' ? (r.token as Record<string, unknown>) : {};
      const ltvInfo = (r.ltv && typeof r.ltv === 'object' ? r.ltv : {}) as Record<string, unknown>;
      const liqInfo = (r.liquidationFactor ?? r.liquidation ?? {}) as Record<string, unknown>;
      let rawLtv =
        typeof r.ltvValue === 'number'
          ? r.ltvValue
          : typeof r.ltv === 'number'
            ? r.ltv
            : typeof r.ltv === 'string' && /^\d+$/.test(r.ltv)
              ? Number(r.ltv)
              : Number(ltvInfo.value ?? 0);
      // NAVI stores raw `ltv` as 1e27 ray integer when not pre-scaled (`ltvValue`).
      if (Number.isFinite(rawLtv) && rawLtv >= 1e18) {
        rawLtv = rawLtv / 1e27;
      }
      const priceUsd = Number(tokenObj.price ?? r.price ?? 0) || 0;
      // Prefer index-accrued fields (`totalSupplyAmount` / `borrowedAmount`) over scaled principal
      // (`totalSupply` / `totalBorrow`) — NAVI Open API scales all four to 1e9 unconditionally.
      const rawSupply = Number(r.totalSupplyAmount ?? r.total_supply_amount ?? r.total_supply ?? r.totalSupply ?? 0) || 0;
      const rawBorrow = Number(r.borrowedAmount ?? r.borrowed_amount ?? r.total_borrow ?? r.totalBorrow ?? 0) || 0;
      // NAVI Open API normalizes ALL reserve integers to 1e9 scale unconditionally
      // (even fractional BTC pools like stBTC: 50,000,000 -> 0.05 stBTC, NOT 50M BTC!).
      const totalSupply = rawSupply / 1e9;
      const totalBorrow = rawBorrow / 1e9;
      const totalSupplyUsd = priceUsd > 0 ? totalSupply * priceUsd : 0;
      const totalBorrowUsd = priceUsd > 0 ? totalBorrow * priceUsd : 0;
      return {
        coinType,
        symbol: String(tokenObj.symbol ?? r.symbol ?? coinType.split('::').pop() ?? 'COIN'),
        priceUsd,
        ltv: Number.isFinite(rawLtv) ? rawLtv : 0,
        liquidationThreshold: Number(r.lt ?? liqInfo.threshold ?? 0) || 0,
        liquidationBonus: Number(r.bonus ?? liqInfo.bonus ?? 0) || 0,
        totalSupply,
        totalBorrow,
        totalSupplyUsd,
        totalBorrowUsd,
        provenance: 'reconstructed_open_position' as const,
      };
    })
    .filter((p) => Boolean(p.coinType));
}
