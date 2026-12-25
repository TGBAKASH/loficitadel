/**
 * GLACIER Provider Audit — Batch 7A: 7-Wallet Personalized Mirror Benchmark
 * Uses 7 REAL Sui Mainnet addresses observed live during this audit (zero synthetic wallets):
 *   1. Foundation Treasury (0xb1a9…69c) — long-term multisig/treasury holder
 *   2. Exchange Hot Wallet (Coinbase Hot Wallet 3, 0x2e47…2be) — high-volume hub
 *   3. Recent Donor Wallet (0xfd26…6f2d) — small retail / ecosystem sender
 *   4. Perps Trader (0xc7e1…28fd from live Parchment top PnL) — frequent leveraged trader
 *   5. Perps Active Long (0xd4b5…3a21 from live Parchment open positions) — ultra-high leverage
 *   6. DeepBook LP/Publisher (0x6fe4…28ab — LOFI deployer) — deployer / creator profile
 *   7. Mysten-2 Validator (0xcb7e…16cd7 from live Tide validators) — infrastructure / staking
 *
 * Uses FREE Official Sui GraphQL + Tide Keyless REST (1–10 cr budgeted) to measure:
 *   - tx volume, unique Move modules called, protocol diversity entropy, holding/activity span,
 *   - balance & StakedSui separation, confidence level, and DISTINCT evidence-backed insights per wallet!
 */
import fs from 'node:fs';
import path from 'node:path';

const OUT_DIR = path.resolve('tools/provider-audit/artifacts');
const SUI_GQL = 'https://graphql.mainnet.sui.io/graphql';
const TIDE = 'https://api.tide.ad';

const WALLETS = [
  { role: 'Treasury Holder', address: '0xb1a99b2135e594ed62506352a79362a146dda11398cacb187cb42533b66ce69c' },
  { role: 'Exchange Hub (Coinbase)', address: '0x2e4706e435195185d69597fdb69bcab9e57a0fa297a14bbfbe70196017de12be' },
  { role: 'Ecosystem Donor / Retail', address: '0xfd26bf4101506773625389ba434cf2b6403fd2e46c57f9ed57219fa6f7516f2d' },
  { role: 'Frequent Perp Trader', address: '0xc7e1fbea5ca30eb51984c5ca0f818ed0c0ecb14992124c6ff3a6f2bf32ba28fd' },
  { role: 'Active High-Lev Trader', address: '0xd4b5cb8959429ea580a6bec80a6340fb1fe97350a8d654a4f93a1162c5ac3a21' },
  { role: 'Token Publisher (LOFI)', address: '0x6fe47d26b342d668fd11d0d09802c66e1ff2e0538308fecbc37ae842336028ab' },
  { role: 'Validator Node (Mysten-2)', address: '0xcb7efe4253a0fe58df608d8a2d3c0eea94b4b40a8738c8daae4eb77830c16cd7' },
];

const QUERY = `query MirrorProfile($addr: SuiAddress!) {
  address(address: $addr) {
    balances(first: 30) { nodes { coinType { repr } totalBalance } }
    objects(first: 40) { nodes { contents { type { repr } } } }
  }
  firstTx: transactions(first: 1, filter: { affectedAddress: $addr }) {
    nodes { digest effects { timestamp } }
  }
  sent: transactions(last: 30, filter: { sentAddress: $addr }) {
    nodes {
      digest
      effects {
        status
        timestamp
        gasEffects { gasSummary { computationCost storageCost storageRebate } }
        balanceChanges(first: 6) { nodes { coinType { repr } amount } }
      }
      kind {
        __typename
        ... on ProgrammableTransaction {
          commands(first: 10) {
            nodes {
              __typename
              ... on MoveCallCommand {
                function { name module { name package { address } } }
              }
            }
          }
        }
      }
    }
  }
}`;

function shannonEntropy(counts) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  if (total === 0) return 0;
  let h = 0;
  for (const c of Object.values(counts)) {
    const p = c / total;
    if (p > 0) h -= p * Math.log2(p);
  }
  return Number(h.toFixed(3));
}

function classifyWallet(w, data) {
  const addr = data?.address || {};
  const balances = addr.balances?.nodes || [];
  const objs = addr.objects?.nodes || [];
  const sent = data?.sent?.nodes || [];
  const firstTs = data?.firstTx?.nodes?.[0]?.effects?.timestamp || null;

  const suiBal = balances.find((b) => b.coinType?.repr?.endsWith('::sui::SUI'));
  const suiAmount = suiBal ? Number(BigInt(suiBal.totalBalance || '0')) / 1e9 : 0;

  let stakedCount = 0;
  let kioskCount = 0;
  let capCount = 0;
  let nftOrCustom = 0;
  for (const o of objs) {
    const t = o.contents?.type?.repr || '';
    if (t.includes('::StakedSui')) stakedCount++;
    else if (t.includes('::kiosk::')) kioskCount++;
    else if (/(UpgradeCap|TreasuryCap|AdminCap|Publisher|DenyCap)/.test(t)) capCount++;
    else if (!t.includes('::coin::Coin<')) nftOrCustom++;
  }

  const pkgCounts = {};
  const fnCounts = {};
  let failedTxs = 0;
  let transfersOnly = 0;
  const timestamps = [];

  for (const tx of sent) {
    if (tx.effects?.status !== 'SUCCESS') failedTxs++;
    if (tx.effects?.timestamp) timestamps.push(Date.parse(tx.effects.timestamp));
    const cmds = tx.kind?.commands?.nodes || [];
    let hasMoveCall = false;
    for (const c of cmds) {
      if (c.__typename === 'MoveCallCommand' && c.function?.module?.package?.address) {
        hasMoveCall = true;
        const pkg = c.function.module.package.address.slice(0, 10);
        const mod = c.function.module.name;
        const fn = `${mod}::${c.function.name}`;
        pkgCounts[pkg] = (pkgCounts[pkg] || 0) + 1;
        fnCounts[fn] = (fnCounts[fn] || 0) + 1;
      }
    }
    if (!hasMoveCall) transfersOnly++;
  }

  const distinctPkgs = Object.keys(pkgCounts).length;
  const entropy = shannonEntropy(pkgCounts);
  timestamps.sort((a, b) => a - b);
  const sampleSpanHours = timestamps.length >= 2
    ? Number(((timestamps[timestamps.length - 1] - timestamps[0]) / 3600000).toFixed(2))
    : 0;
  const firstSeenAgeDays = firstTs ? Number(((Date.now() - Date.parse(firstTs)) / 86400000).toFixed(1)) : null;

  // Determine deterministic Glacier Mirror behavioral archetype
  let inferredArchetype = 'New / Dormant Wallet';
  if (capCount >= 2) inferredArchetype = 'Protocol Operator / Deployer';
  else if (sent.length >= 25 && sampleSpanHours <= 4 && transfersOnly >= 20) inferredArchetype = 'High-Frequency Transfer Hub (CEX/Bot)';
  else if (sent.length >= 20 && sampleSpanHours <= 48 && distinctPkgs >= 1) inferredArchetype = 'Frequent Trader / Active Bot';
  else if (stakedCount >= 1) inferredArchetype = 'Long-Term Staker';
  else if (kioskCount >= 1) inferredArchetype = 'NFT / Kiosk Collector';
  else if (distinctPkgs >= 3) inferredArchetype = 'DeFi / Ecosystem Explorer';
  else if (sent.length === 0 && balances.length > 0) inferredArchetype = 'Passive Cold Treasury / Accumulator';
  else if (sent.length > 0) inferredArchetype = 'Occasional Retail Sender';

  const topFns = Object.entries(fnCounts).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} (${v}x)`);
  const citeDigests = sent.slice(-2).map((t) => t.digest);
  const confidence = sent.length >= 20 ? 'MEDIUM (30-tx sample)' : sent.length >= 5 ? 'LOW-MEDIUM (partial history)' : 'LOW (<=5 sent txs)';

  // Distinct individualized insight citing real tx metrics & observation window
  let insight = '';
  if (sent.length === 0) {
    insight = `Zero outbound sends in latest window; holds ${suiAmount.toFixed(2)} SUI across ${balances.length} coin type(s) (${firstSeenAgeDays ?? '?'}d since first tx). Passive custody pattern — PnL cannot be inferred without inbound cost basis.`;
  } else if (transfersOnly === sent.length) {
    insight = `100% pure transfers (${sent.length}/${sent.length} sampled txs) spanning ${sampleSpanHours}h — zero Move contract calls. Consistent with custody routing or direct donations (cited: ${citeDigests.join(', ')}).`;
  } else {
    insight = `${distinctPkgs} unique package(s) called (entropy ${entropy} bits) over ${sampleSpanHours}h; top calls: ${topFns.join(', ')}. Failure rate: ${((failedTxs / sent.length) * 100).toFixed(1)}%. (Cited: ${citeDigests.join(', ')}).`;
  }

  return {
    expectedRole: w.role,
    address: w.address,
    inferredArchetype,
    suiBalance: Number(suiAmount.toFixed(4)),
    distinctCoinTypes: balances.length,
    sampledObjects: objs.length,
    stakedObjects: stakedCount,
    kioskObjects: kioskCount,
    capabilityObjects: capCount,
    otherNonCoinObjects: nftOrCustom,
    sentSampleCount: sent.length,
    pureTransferCount: transfersOnly,
    distinctPackagesCalled: distinctPkgs,
    protocolEntropyBits: entropy,
    failedTxCount: failedTxs,
    sampleSpanHours,
    firstSeenTimestamp: firstTs,
    firstSeenAgeDays,
    topMoveCalls: topFns,
    evidenceDigests: citeDigests,
    pnlCompleteness: 'UNAVAILABLE_WITHOUT_TX_TIME_USD (requires Tide /v1/prices or SQL price join)',
    confidence,
    personalizedInsight: insight,
  };
}

const results = [];
for (const w of WALLETS) {
  const t0 = Date.now();
  const res = await fetch(SUI_GQL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: QUERY, variables: { addr: w.address } }),
    signal: AbortSignal.timeout(15000),
  });
  const json = await res.json();
  if (json?.errors?.length) {
    console.warn(`GraphQL warn for ${w.role}:`, json.errors[0]?.message);
  }
  const row = classifyWallet(w, json?.data);
  row.queryMs = Date.now() - t0;

  // Enrich identity label via Tide (1 credit each, total 7 cr)
  try {
    const idR = await fetch(`${TIDE}/v1/wallet/${w.address}/identity`, { signal: AbortSignal.timeout(8000) });
    if (idR.ok) {
      const idJ = await idR.json();
      row.tideIdentityLabel = idJ.name || idJ.category || null;
      row.tideSuiNames = idJ.suiNames || [];
    }
  } catch { /* optional */ }
  await new Promise((r) => setTimeout(r, 550));

  results.push(row);
  console.log(`[${row.inferredArchetype}] ${w.role} | sent=${row.sentSampleCount} | pkgs=${row.distinctPackagesCalled} | H=${row.protocolEntropyBits} | label=${row.tideIdentityLabel ?? '-'}`);
}

const uniqueArchetypes = new Set(results.map((r) => r.inferredArchetype)).size;
const uniqueInsights = new Set(results.map((r) => r.personalizedInsight)).size;

fs.writeFileSync(path.join(OUT_DIR, 'wallet_mirror_benchmark.json'), JSON.stringify({
  ranAtIso: new Date().toISOString(),
  walletsTested: results.length,
  uniqueArchetypes,
  uniqueInsights,
  results,
}, null, 2));
console.log(`=== WALLET MIRROR BENCHMARK DONE | uniqueArchetypes=${uniqueArchetypes}/${results.length} | uniqueInsights=${uniqueInsights}/${results.length} ===`);
