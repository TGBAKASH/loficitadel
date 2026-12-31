/**
 * Direct-to-Sui-GraphQL Independent Cross-Checker (`independentVerifier.ts`).
 *
 * Defends against a compromised or buggy API/Worker lying about token caps
 * (`DenyCap`, `TreasuryCap`, or package `version`). Sends a read-only query
 * DIRECTLY from the user's browser to `https://graphql.mainnet.sui.io/graphql`
 * (or Testnet) and compares against the Worker's reported summary.
 *
 * Honest security boundary:
 *   - Protects against **data-tampering** by the Worker API.
 *   - Does NOT protect against **JS-tampering** if Cloudflare serves modified JS
 *     (for JS-tampering, users rely on the immutable Walrus Sites mirror, offline-
 *     signed `/build-manifest.json`, and wallet clear-signing balance-diff checks).
 */

export interface WorkerReportedCaps {
  readonly coinType: string;
  readonly packageId: string;
  readonly network: 'mainnet' | 'testnet';
  readonly hasActiveDenyCap: boolean;
  readonly hasMutableTreasuryCap: boolean;
  readonly packageVersion?: number;
}

export interface IndependentVerificationResult {
  readonly verified: boolean;
  readonly code: 'VERIFIED_MATCH' | 'WORKER_MISMATCH_DETECTED' | 'DIRECT_CHECK_UNAVAILABLE';
  readonly mismatches: string[];
  readonly directState: {
    readonly hasActiveDenyCap: boolean;
    readonly hasMutableTreasuryCap: boolean;
    readonly packageVersion: number | null;
  } | null;
}

export function compareCapsWithDirect(
  worker: WorkerReportedCaps,
  direct: { hasActiveDenyCap: boolean; hasMutableTreasuryCap: boolean; packageVersion: number | null },
): IndependentVerificationResult {
  const mismatches: string[] = [];
  if (worker.hasActiveDenyCap !== direct.hasActiveDenyCap) {
    mismatches.push(
      `DenyCap mismatch: API=${worker.hasActiveDenyCap}, On-chain check=${direct.hasActiveDenyCap}`,
    );
  }
  if (worker.hasMutableTreasuryCap !== direct.hasMutableTreasuryCap) {
    mismatches.push(
      `TreasuryCap mismatch: API=${worker.hasMutableTreasuryCap}, On-chain check=${direct.hasMutableTreasuryCap}`,
    );
  }
  if (
    typeof worker.packageVersion === 'number' &&
    typeof direct.packageVersion === 'number' &&
    worker.packageVersion !== direct.packageVersion
  ) {
    mismatches.push(
      `Package version mismatch: API=v${worker.packageVersion}, On-chain check=v${direct.packageVersion}`,
    );
  }
  return {
    verified: mismatches.length === 0,
    code: mismatches.length === 0 ? 'VERIFIED_MATCH' : 'WORKER_MISMATCH_DETECTED',
    mismatches,
    directState: direct,
  };
}

// Strictly pin verified burn-only wrapper types by normalized original package ID (parity with deepCoinSecurity.ts & aiOrchestratorEdge.ts).
const VERIFIED_BURN_ONLY_WRAPPERS = new Set<string>([
  '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::protectedtreasury',
]);

function normalizeWrapperType(rawType: string): string {
  const parts = rawType.trim().split('<')[0]!.split('::');
  if (parts.length !== 3) return '';
  const hex = parts[0]!.replace(/^0x/i, '').toLowerCase();
  if (!/^[0-9a-f]{1,64}$/.test(hex)) return '';
  return `0x${hex.padStart(64, '0')}::${parts[1]!.toLowerCase()}::${parts[2]!.toLowerCase()}`;
}

export async function verifyCapsIndependently(
  worker: WorkerReportedCaps,
  signal?: AbortSignal,
): Promise<IndependentVerificationResult> {
  const gqlUrl =
    worker.network === 'testnet'
      ? 'https://graphql.testnet.sui.io/graphql'
      : 'https://graphql.mainnet.sui.io/graphql';
  const query = `query DirectVerify($pkg: SuiAddress!, $t: String!, $d: String!, $d2: String!) {
    object(address: $pkg) { version }
    treasury: objects(first: 3, filter: { type: $t }) {
      nodes {
        owner {
          __typename
          ... on ObjectOwner { address { address } }
        }
      }
    }
    deny: objects(first: 3, filter: { type: $d }) { nodes { owner { __typename } } }
    denyV2: objects(first: 3, filter: { type: $d2 }) { nodes { owner { __typename } } }
  }`;
  try {
    const res = await fetch(gqlUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        query,
        variables: {
          pkg: worker.packageId,
          t: `0x2::coin::TreasuryCap<${worker.coinType}>`,
          d: `0x2::coin::DenyCap<${worker.coinType}>`,
          d2: `0x2::coin::DenyCapV2<${worker.coinType}>`,
        },
      }),
      signal: signal ?? AbortSignal.timeout(6_000),
    });
    if (!res.ok) {
      return { verified: false, code: 'DIRECT_CHECK_UNAVAILABLE', mismatches: [], directState: null };
    }
    const json = (await res.json()) as {
      data?: {
        object?: { version?: number } | null;
        treasury?: { nodes?: Array<{ owner?: { __typename?: string; address?: { address?: string } } }> };
        deny?: { nodes?: Array<{ owner?: { __typename?: string } }> };
        denyV2?: { nodes?: Array<{ owner?: { __typename?: string } }> };
      };
    };
    const denyNodes = [...(json.data?.deny?.nodes ?? []), ...(json.data?.denyV2?.nodes ?? [])];
    const treasuryNodes = json.data?.treasury?.nodes ?? [];
    const treasuryFlags = await Promise.all(
      treasuryNodes.map(async (n): Promise<boolean> => {
        const kind = n.owner?.__typename;
        if (kind === 'Immutable') return false;
        let walkAddr = kind === 'ObjectOwner' ? (n.owner?.address?.address ?? null) : null;
        for (let hop = 0; hop < 3 && walkAddr; hop += 1) {
          try {
            const hRes = await fetch(gqlUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify({
                query: 'query CapHop($id: SuiAddress!) { object(address: $id) { owner { __typename ... on ObjectOwner { address { address } } } asMoveObject { contents { type { repr } } } } }',
                variables: { id: walkAddr },
              }),
              signal: signal ?? AbortSignal.timeout(4_000),
            });
            if (!hRes.ok) break;
            const hJson = (await hRes.json()) as {
              data?: {
                object?: {
                  owner?: { __typename?: string; address?: { address?: string } };
                  asMoveObject?: { contents?: { type?: { repr?: string } } };
                } | null;
              };
            };
            const obj = hJson.data?.object;
            if (!obj) break;
            const nextKind = obj.owner?.__typename;
            const tRepr = String(obj.asMoveObject?.contents?.type?.repr ?? '');
            if (nextKind === 'Immutable') return false;
            if (nextKind === 'Shared' && VERIFIED_BURN_ONLY_WRAPPERS.has(normalizeWrapperType(tRepr))) {
              return false;
            }
            const nextAddr = obj.owner?.address?.address ?? null;
            walkAddr = nextKind === 'ObjectOwner' && nextAddr && nextAddr !== walkAddr ? nextAddr : null;
          } catch {
            break;
          }
        }
        return true;
      }),
    );
    const direct = {
      hasActiveDenyCap: denyNodes.some((n) => n.owner?.__typename !== 'Immutable'),
      hasMutableTreasuryCap: treasuryFlags.some(Boolean),
      packageVersion: typeof json.data?.object?.version === 'number' ? json.data.object.version : null,
    };
    return compareCapsWithDirect(worker, direct);
  } catch {
    return { verified: false, code: 'DIRECT_CHECK_UNAVAILABLE', mismatches: [], directState: null };
  }
}

export interface CetusPoolDirectCheckInput {
  readonly poolAddress: string;
  readonly decimalsA: number;
  readonly decimalsB: number;
  readonly reportedSpotPrice: number | null;
  readonly reportedBalanceA: string | null;
  readonly reportedBalanceB: string | null;
}

export interface CetusPoolDirectCheckResult {
  readonly code: 'VERIFIED_MATCH' | 'LAG_OR_MISMATCH' | 'DIRECT_CHECK_UNAVAILABLE';
  readonly directSpotPrice: number | null;
  readonly spotDeltaPct: number | null;
  readonly reserveADeltaPct: number | null;
  readonly reserveBDeltaPct: number | null;
  readonly isPausedOnChain: boolean | null;
  readonly checkedAtIso: string;
}

function parseRawPoolCoinBalance(field: unknown): bigint | null {
  if (typeof field === 'string' && /^\d+$/.test(field)) return BigInt(field);
  if (typeof field === 'number' && Number.isFinite(field) && field >= 0) return BigInt(Math.floor(field));
  if (field && typeof field === 'object') {
    const rec = field as Record<string, unknown>;
    if (typeof rec.value === 'string' && /^\d+$/.test(rec.value)) return BigInt(rec.value);
    if (rec.fields && typeof rec.fields === 'object') {
      const f = (rec.fields as Record<string, unknown>).value;
      if (typeof f === 'string' && /^\d+$/.test(f)) return BigInt(f);
    }
  }
  return null;
}

/**
 * Direct browser-to-Sui-GraphQL cross-check for a Cetus CLMM pool's `current_sqrt_price`
 * and `coin_a`/`coin_b` reserves (`graphql.mainnet.sui.io`, already CSP-allowlisted).
 */
export async function verifyCetusPoolIndependently(
  input: CetusPoolDirectCheckInput,
  signal?: AbortSignal,
): Promise<CetusPoolDirectCheckResult> {
  const checkedAtIso = new Date().toISOString();
  const unavailable: CetusPoolDirectCheckResult = {
    code: 'DIRECT_CHECK_UNAVAILABLE',
    directSpotPrice: null,
    spotDeltaPct: null,
    reserveADeltaPct: null,
    reserveBDeltaPct: null,
    isPausedOnChain: null,
    checkedAtIso,
  };
  if (!/^0x[0-9a-fA-F]{16,64}$/.test(input.poolAddress)) return unavailable;
  try {
    const res = await fetch('https://graphql.mainnet.sui.io/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        query: 'query VerifyCetusPool($id: SuiAddress!) { object(address: $id) { asMoveObject { contents { json } } } }',
        variables: { id: input.poolAddress },
      }),
      signal: signal ?? AbortSignal.timeout(6_000),
    });
    if (!res.ok) return unavailable;
    const json = (await res.json()) as {
      data?: { object?: { asMoveObject?: { contents?: { json?: Record<string, unknown> } } } | null };
    };
    const poolJson = json.data?.object?.asMoveObject?.contents?.json;
    if (!poolJson) return unavailable;
    const sqrtRaw = String(poolJson.current_sqrt_price ?? '');
    if (!/^\d+$/.test(sqrtRaw)) return unavailable;
    const sqrtNum = Number(sqrtRaw) / 2 ** 64;
    const directSpotPrice = sqrtNum * sqrtNum * 10 ** (input.decimalsA - input.decimalsB);
    if (!Number.isFinite(directSpotPrice) || directSpotPrice <= 0) return unavailable;

    const spotDeltaPct =
      input.reportedSpotPrice && input.reportedSpotPrice > 0
        ? Math.abs((input.reportedSpotPrice - directSpotPrice) / directSpotPrice) * 100
        : null;

    const rawBalA = parseRawPoolCoinBalance(poolJson.coin_a);
    const rawBalB = parseRawPoolCoinBalance(poolJson.coin_b);
    const repA = input.reportedBalanceA !== null ? Number(input.reportedBalanceA) : null;
    const repB = input.reportedBalanceB !== null ? Number(input.reportedBalanceB) : null;
    const directA = rawBalA !== null ? Number(rawBalA) / 10 ** input.decimalsA : null;
    const directB = rawBalB !== null ? Number(rawBalB) / 10 ** input.decimalsB : null;
    const reserveADeltaPct =
      repA !== null && directA !== null && directA > 0 ? Math.abs((repA - directA) / directA) * 100 : null;
    const reserveBDeltaPct =
      repB !== null && directB !== null && directB > 0 ? Math.abs((repB - directB) / directB) * 100 : null;

    const mismatched =
      (spotDeltaPct !== null && spotDeltaPct > 0.5) ||
      (reserveADeltaPct !== null && reserveADeltaPct > 5) ||
      (reserveBDeltaPct !== null && reserveBDeltaPct > 5);

    return {
      code: mismatched ? 'LAG_OR_MISMATCH' : 'VERIFIED_MATCH',
      directSpotPrice,
      spotDeltaPct: spotDeltaPct !== null ? Number(spotDeltaPct.toFixed(3)) : null,
      reserveADeltaPct: reserveADeltaPct !== null ? Number(reserveADeltaPct.toFixed(2)) : null,
      reserveBDeltaPct: reserveBDeltaPct !== null ? Number(reserveBDeltaPct.toFixed(2)) : null,
      isPausedOnChain: typeof poolJson.is_pause === 'boolean' ? poolJson.is_pause : null,
      checkedAtIso,
    };
  } catch {
    return unavailable;
  }
}
