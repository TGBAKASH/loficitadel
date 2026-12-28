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
      `DenyCap mismatch: Worker=${worker.hasActiveDenyCap}, Direct Sui GraphQL=${direct.hasActiveDenyCap}`,
    );
  }
  if (worker.hasMutableTreasuryCap !== direct.hasMutableTreasuryCap) {
    mismatches.push(
      `TreasuryCap mismatch: Worker=${worker.hasMutableTreasuryCap}, Direct Sui GraphQL=${direct.hasMutableTreasuryCap}`,
    );
  }
  if (
    typeof worker.packageVersion === 'number' &&
    typeof direct.packageVersion === 'number' &&
    worker.packageVersion !== direct.packageVersion
  ) {
    mismatches.push(
      `Package version mismatch: Worker=v${worker.packageVersion}, Direct Sui GraphQL=v${direct.packageVersion}`,
    );
  }
  return {
    verified: mismatches.length === 0,
    code: mismatches.length === 0 ? 'VERIFIED_MATCH' : 'WORKER_MISMATCH_DETECTED',
    mismatches,
    directState: direct,
  };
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
    treasury: objects(first: 3, filter: { type: $t }) { nodes { owner { __typename } } }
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
        treasury?: { nodes?: Array<{ owner?: { __typename?: string } }> };
        deny?: { nodes?: Array<{ owner?: { __typename?: string } }> };
        denyV2?: { nodes?: Array<{ owner?: { __typename?: string } }> };
      };
    };
    const denyNodes = [...(json.data?.deny?.nodes ?? []), ...(json.data?.denyV2?.nodes ?? [])];
    const treasuryNodes = json.data?.treasury?.nodes ?? [];
    const direct = {
      hasActiveDenyCap: denyNodes.some((n) => n.owner?.__typename !== 'Immutable'),
      hasMutableTreasuryCap: treasuryNodes.some((n) => n.owner?.__typename !== 'Immutable'),
      packageVersion: typeof json.data?.object?.version === 'number' ? json.data.object.version : null,
    };
    return compareCapsWithDirect(worker, direct);
  } catch {
    return { verified: false, code: 'DIRECT_CHECK_UNAVAILABLE', mismatches: [], directState: null };
  }
}
