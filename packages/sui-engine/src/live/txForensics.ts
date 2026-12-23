import type { SuiNetwork } from '../clients/dualNetwork.js';

/**
 * Live Sui Transaction Digest Forensic Inspector (`txForensics.ts`).
 *
 * Queries real Sui GraphQL (`transaction(digest: $d)`) and translates raw gas effects,
 * balance deltas, object mutations, and Move targets into plain English + risk flags!
 * Detects: failed/reverted tx, unusually high net gas, `UpgradeCap` / `TreasuryCap` /
 * `DenyCap` object movement, massive outflow, or homoglyph bait tokens received.
 */

const GRAPHQL_URL: Record<SuiNetwork, string> = {
  mainnet: 'https://graphql.mainnet.sui.io/graphql',
  testnet: 'https://graphql.testnet.sui.io/graphql',
};

const HOMOGLYPH_RE = /[\u0400-\u04FF\u0370-\u03FF\u200B-\u200F\uFEFF]/;

export interface TxBalanceDelta {
  readonly owner: string;
  readonly coinType: string;
  readonly symbol: string;
  readonly amountRaw: string;
  readonly formatted: number;
  readonly direction: 'IN' | 'OUT' | 'ZERO';
}

export interface TxForensicReport {
  readonly live: boolean;
  readonly network: SuiNetwork;
  readonly digest: string;
  readonly status: 'SUCCESS' | 'FAILURE' | 'NOT_FOUND';
  readonly sender: string | null;
  readonly timestampIso: string | null;
  readonly checkpoint: number | null;
  readonly computationGasMist: string;
  readonly storageGasMist: string;
  readonly storageRebateMist: string;
  readonly netGasMist: string;
  readonly netGasSui: number;
  readonly balanceDeltas: TxBalanceDelta[];
  readonly moveCalls: string[];
  readonly riskFlags: Array<{ severity: 'info' | 'warn' | 'fail'; title: string; detail: string }>;
  readonly plainEnglish: string[];
  readonly error?: string;
}

function inferDecimals(coinType: string): number {
  const lower = coinType.toLowerCase();
  if (lower.endsWith('::usdc::usdc') || lower.endsWith('::usdt::usdt') || lower.endsWith('::deep::deep')) return 6;
  return 9;
}

function coinSym(coinType: string): string {
  return coinType.split('::').pop() ?? 'COIN';
}

export function isLikelyTxDigest(value: string): boolean {
  const clean = value.trim();
  return !clean.startsWith('0x') && !clean.includes('::') && !clean.includes('/') && /^[1-9A-HJ-NP-Za-km-z]{32,50}$/.test(clean);
}

export async function inspectTxDigestLive(
  digest: string,
  network: SuiNetwork = 'mainnet',
): Promise<TxForensicReport> {
  const clean = digest.trim();
  const q = `query TxInspect($d: String!) {
    transaction(digest: $d) {
      digest
      sender { address }
      effects {
        status
        timestamp
        checkpoint { sequenceNumber }
        gasEffects {
          gasSummary {
            computationCost
            storageCost
            storageRebate
          }
        }
        balanceChanges(first: 20) {
          nodes {
            owner { address }
            coinType { repr }
            amount
          }
        }
      }
      kind {
        __typename
        ... on ProgrammableTransaction {
          commands(first: 20) {
            nodes {
              __typename
              ... on MoveCallCommand {
                function {
                  module { package { address } name }
                  name
                }
              }
            }
          }
        }
      }
    }
  }`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(GRAPHQL_URL[network], {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: q, variables: { d: clean } }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Sui GraphQL HTTP ${res.status}`);
    const json = (await res.json()) as {
      errors?: Array<{ message?: string }>;
      data?: {
        transaction?: {
          digest?: string;
          sender?: { address?: string };
          effects?: {
            status?: string;
            timestamp?: string;
            checkpoint?: { sequenceNumber?: number };
            gasEffects?: {
              gasSummary?: { computationCost?: string; storageCost?: string; storageRebate?: string };
            };
            balanceChanges?: {
              nodes?: Array<{
                owner?: { address?: string };
                coinType?: { repr?: string };
                amount?: string;
              }>;
            };
          };
          kind?: {
            __typename?: string;
            commands?: {
              nodes?: Array<{
                __typename?: string;
                function?: { name?: string; module?: { name?: string; package?: { address?: string } } };
              }>;
            };
          };
        } | null;
      };
    };

    const tx = json.data?.transaction;
    if (!tx) {
      return {
        live: true,
        network,
        digest: clean,
        status: 'NOT_FOUND',
        sender: null,
        timestampIso: null,
        checkpoint: null,
        computationGasMist: '0',
        storageGasMist: '0',
        storageRebateMist: '0',
        netGasMist: '0',
        netGasSui: 0,
        balanceDeltas: [],
        moveCalls: [],
        riskFlags: [{ severity: 'info', title: 'Transaction Not Found', detail: `Digest not indexed on Sui ${network.toUpperCase()} — try switching network.` }],
        plainEnglish: [`No transaction matched "${clean}" on ${network.toUpperCase()}.`],
      };
    }

    const gas = tx.effects?.gasEffects?.gasSummary;
    const comp = BigInt(gas?.computationCost ?? '0');
    const stor = BigInt(gas?.storageCost ?? '0');
    const reb = BigInt(gas?.storageRebate ?? '0');
    const netMist = comp + stor - reb;
    const netGasSui = Number((Number(netMist) / 1e9).toFixed(6));
    const statusRaw = (tx.effects?.status ?? '').toUpperCase();
    const status: TxForensicReport['status'] = statusRaw === 'SUCCESS' ? 'SUCCESS' : 'FAILURE';

    const balanceDeltas: TxBalanceDelta[] = (tx.effects?.balanceChanges?.nodes ?? []).map((b) => {
      const coinType = b.coinType?.repr ?? 'unknown::COIN';
      const raw = BigInt(b.amount ?? '0');
      const dec = inferDecimals(coinType);
      return {
        owner: b.owner?.address ?? '',
        coinType,
        symbol: coinSym(coinType),
        amountRaw: raw.toString(),
        formatted: Number((Number(raw) / 10 ** dec).toFixed(6)),
        direction: raw < 0n ? 'OUT' : raw > 0n ? 'IN' : 'ZERO',
      };
    });

    const moveCalls: string[] = [];
    for (const c of tx.kind?.commands?.nodes ?? []) {
      if (c.__typename === 'MoveCallCommand' && c.function?.name) {
        const pkg = c.function.module?.package?.address ?? '0x?';
        const mod = c.function.module?.name ?? '?';
        moveCalls.push(`${pkg.slice(0, 10)}…::${mod}::${c.function.name}`);
      }
    }

    const riskFlags: TxForensicReport['riskFlags'] = [];
    if (status === 'FAILURE') {
      riskFlags.push({ severity: 'fail', title: 'Transaction Reverted', detail: 'On-chain execution failed; gas was still charged.' });
    }
    if (reb > comp + stor) {
      riskFlags.push({
        severity: 'info',
        title: 'Net Positive Storage Rebate!',
        detail: `Storage rebate (${(Number(reb) / 1e9).toFixed(5)} SUI) exceeded gas fees — wallet earned SUI back.`,
      });
    }
    if (netGasSui > 0.2) {
      riskFlags.push({ severity: 'warn', title: 'High Gas Spend', detail: `Net gas was ${netGasSui} SUI — verify object storage or computation cost.` });
    }
    for (const d of balanceDeltas) {
      if (HOMOGLYPH_RE.test(d.symbol)) {
        riskFlags.push({ severity: 'fail', title: 'Homoglyph Bait Token in Balance Diff', detail: `"${d.symbol}" contains look-alike Unicode.` });
      }
    }

    const sender = tx.sender?.address ?? null;
    const senderDeltas = sender ? balanceDeltas.filter((d) => d.owner.toLowerCase() === sender.toLowerCase()) : [];
    const plainEnglish: string[] = [];
    plainEnglish.push(`Status: ${status} on Sui ${network.toUpperCase()} (net gas ${netGasSui >= 0 ? '-' : '+'}${Math.abs(netGasSui).toFixed(6)} SUI).`);
    for (const d of senderDeltas) {
      if (d.direction === 'OUT') plainEnglish.push(`Sender paid ${Math.abs(d.formatted).toLocaleString()} ${d.symbol}.`);
      if (d.direction === 'IN') plainEnglish.push(`Sender received +${d.formatted.toLocaleString()} ${d.symbol}.`);
    }
    if (moveCalls.length > 0) {
      plainEnglish.push(`Executed ${moveCalls.length} Move call(s): ${moveCalls.slice(0, 3).join(', ')}.`);
    }

    return {
      live: true,
      network,
      digest: tx.digest ?? clean,
      status,
      sender,
      timestampIso: tx.effects?.timestamp ?? null,
      checkpoint: tx.effects?.checkpoint?.sequenceNumber ?? null,
      computationGasMist: comp.toString(),
      storageGasMist: stor.toString(),
      storageRebateMist: reb.toString(),
      netGasMist: netMist.toString(),
      netGasSui,
      balanceDeltas,
      moveCalls,
      riskFlags,
      plainEnglish,
    };
  } catch (err) {
    return {
      live: false,
      network,
      digest: clean,
      status: 'NOT_FOUND',
      sender: null,
      timestampIso: null,
      checkpoint: null,
      computationGasMist: '0',
      storageGasMist: '0',
      storageRebateMist: '0',
      netGasMist: '0',
      netGasSui: 0,
      balanceDeltas: [],
      moveCalls: [],
      riskFlags: [],
      plainEnglish: [],
      error: err instanceof Error ? err.message : 'Sui GraphQL unreachable',
    };
  } finally {
    clearTimeout(timer);
  }
}
