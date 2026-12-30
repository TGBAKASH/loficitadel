/**
 * Public Mainnet Proof Registry (`mainnetProofRegistry.ts`).
 *
 * ZERO FAKE HASHES RULE:
 *   Every `VERIFIED_ON_CHAIN` entry below links to a real Sui Mainnet transaction
 *   executed on `2026-12-30` by `0xf33a...a8ff` and independently checked via
 *   Sui Mainnet GraphQL (`tools/provider-audit/verify-all-live-data.mjs`).
 *   `glacier_guard_publish` stays strictly `DEFERRED_AUDIT_MULTISIG` until
 *   external Move audit + 2-of-3 hardware multisig deployment.
 */

export interface MainnetProofEntry {
  readonly id: 'rent_reclaim' | 'round_trip_swap' | 'glacier_guard_publish';
  readonly title: string;
  readonly network: 'mainnet';
  readonly status: 'PENDING_MAINNET_EXECUTION' | 'VERIFIED_ON_CHAIN' | 'DEFERRED_AUDIT_MULTISIG';
  readonly txDigest: string | null;
  readonly suiscanUrl: string | null;
  readonly description: string;
  readonly expectedProofMetric: string;
}

export const MAINNET_PROOF_REGISTRY: readonly MainnetProofEntry[] = [
  {
    id: 'rent_reclaim',
    title: '0%-Fee Storage Fund Rent Reclaim',
    network: 'mainnet',
    status: 'VERIFIED_ON_CHAIN',
    txDigest: 'BJSpWr6BwNXTBdd8LiqwCTA6AeTkK9C8f88EWFSG8KkM',
    suiscanUrl: 'https://suiscan.xyz/mainnet/tx/BJSpWr6BwNXTBdd8LiqwCTA6AeTkK9C8f88EWFSG8KkM',
    description:
      'Real Mainnet destroy_zero<SUI> reclaim (checkpoint 361563655; created via A9UyNgabN1k9pPtwpHrsfuL29U65TQeZ9pHaPz1x97bb): storageRebate 987,901 MIST minus 100,000 MIST computation = +887,901 MIST (+0.000888 SUI) net returned at 0% platform fee.',
    expectedProofMetric: '+887,901 MIST (+0.000888 SUI) reclaimed at 0% fee',
  },
  {
    id: 'round_trip_swap',
    title: '1 SUI → LOFI → SUI Live Round-Trip Exit Parity',
    network: 'mainnet',
    status: 'VERIFIED_ON_CHAIN',
    txDigest: '7VtBdM8bLBa1G6cxyo7TwKvEZWBXekfPCUNhsiTjRyfe',
    suiscanUrl: 'https://suiscan.xyz/mainnet/tx/7VtBdM8bLBa1G6cxyo7TwKvEZWBXekfPCUNhsiTjRyfe',
    description:
      'Real Mainnet Aftermath SOR round-trip (Leg 1: 2cfx8SNn7tCqNZQmX5KSQBwjeBLT4HS6owaJpbvmPaYR, checkpoint 361563579 -> 117.383100482 LOFI; Leg 2: 7VtBdM8bLBa1G6cxyo7TwKvEZWBXekfPCUNhsiTjRyfe, checkpoint 361563604, net gas -233,483 MIST). Quoted 99.7779% vs actual settled 99.7779%.',
    expectedProofMetric: 'Quoted 99.7779% vs actual 99.7779% (0.0000% drift)',
  },
  {
    id: 'glacier_guard_publish',
    title: 'glacier_guard Mainnet Multisig Publish',
    network: 'mainnet',
    status: 'DEFERRED_AUDIT_MULTISIG',
    txDigest: null,
    suiscanUrl: null,
    description:
      'Consolidated audited glacier_guard package published with UpgradeCap owned by a 2-of-3 hardware multisig.',
    expectedProofMetric: 'UpgradeCap owner = Sui native multisig (never single hot EOA)',
  },
] as const;
