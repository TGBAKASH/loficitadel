/**
 * Public Mainnet Proof Registry (`mainnetProofRegistry.ts`).
 *
 * ZERO FAKE HASHES RULE:
 *   Every entry stays strictly `status: 'PENDING_MAINNET_EXECUTION'` with
 *   `txDigest: null` until the owner signs the real Sui Mainnet transaction
 *   and pastes its verified digest here (Decision 4 deferred).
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
    status: 'PENDING_MAINNET_EXECUTION',
    txDigest: null,
    suiscanUrl: null,
    description:
      'Real Mainnet destroy_zero / coin-merge rebate reclaim showing exact 99.99% MIST storageRebate returned to wallet.',
    expectedProofMetric: 'Balance delta > 0 MIST reclaimed at 0% platform fee',
  },
  {
    id: 'round_trip_swap',
    title: '1 SUI → LOFI → SUI Live Round-Trip Exit Parity',
    network: 'mainnet',
    status: 'PENDING_MAINNET_EXECUTION',
    txDigest: null,
    suiscanUrl: null,
    description:
      'Real Mainnet round-trip swap comparing GLACIER pre-trade router quote retention vs settled balance change.',
    expectedProofMetric: 'Quoted vs executed delta within expected DEX fee & slippage bps',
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
