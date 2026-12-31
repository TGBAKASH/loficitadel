import { padSuiHex64 } from './protocolRegistry.js';

/**
 * Curated Published Tokenomics & Release-Timeline Reference (`tokenomicsRegistry.ts`).
 *
 * Strictly records publicly documented allocations and vesting/release schedules
 * from primary protocol docs or major unlock trackers. Every entry is explicitly
 * labeled `PUBLISHED_REFERENCE_NOT_ONCHAIN_LOCK` because off-chain/multisig custody
 * schedules cannot be cryptographically proven from Sui Move bytecode alone.
 * Never invent unverified hex addresses, cliff months, or "unhackable" guarantees.
 */

export interface TokenomicsAllocationRow {
  readonly category: string;
  readonly sharePct: number;
  readonly schedule: string;
}

export interface PublishedTokenomicsRecord {
  readonly coinTypeNorm: string;
  readonly symbol: string;
  readonly protocolName: string;
  readonly maxSupplyLabel: string;
  readonly releaseHorizon: string;
  readonly summary: string;
  readonly allocations: readonly TokenomicsAllocationRow[];
  readonly basis: 'PUBLISHED_REFERENCE_NOT_ONCHAIN_LOCK';
  readonly sourceLabel: string;
  readonly sourceUrl: string;
}

function normCoinKey(raw: string): string {
  const parts = raw.trim().split('::');
  if (parts.length !== 3) return raw.trim().toLowerCase();
  return `${padSuiHex64(parts[0]!)}::${parts[1]!.toLowerCase()}::${parts[2]!.toLowerCase()}`;
}

export const PUBLISHED_TOKENOMICS_REGISTRY: readonly PublishedTokenomicsRecord[] = [
  {
    coinTypeNorm: normCoinKey('0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::DEEP'),
    symbol: 'DEEP',
    protocolName: 'DeepBook v3',
    maxSupplyLabel: '10B DEEP',
    releaseHorizon: '2024–2031 (7-year emission schedule)',
    summary: 'Supply is capped inside immutable burn-only ProtectedTreasury. Large balances commonly reflect ecosystem/vesting reserves.',
    allocations: [
      { category: 'Ecosystem Growth', sharePct: 61.57, schedule: 'Multi-year linear releases through 2031' },
      { category: 'Core Contributors & Backers', sharePct: 28.43, schedule: '14% at TGE, 12m cliff, 72m linear' },
      { category: 'Initial Community Airdrop', sharePct: 10.0, schedule: '100% unlocked at TGE' },
    ],
    basis: 'PUBLISHED_REFERENCE_NOT_ONCHAIN_LOCK',
    sourceLabel: 'Tokenomist / Tokenomics.com',
    sourceUrl: 'https://tokenomist.ai/',
  },
  {
    coinTypeNorm: normCoinKey('0x5145494a5f5100e645e4b0aa950fa6b68f614e8c59e17bc5ded3495123a79178::ns::NS'),
    symbol: 'NS',
    protocolName: 'SuiNS',
    maxSupplyLabel: '500M NS',
    releaseHorizon: 'Multi-year (3–4 year contributor/Mysten unlocks)',
    summary: 'Majority supply allocated to Community & Foundation Treasuries governed by SuiNS DAO.',
    allocations: [
      { category: 'Community & Foundation Treasuries', sharePct: 57.0, schedule: 'Foundation & governance-administered' },
      { category: 'Core Contributors & Backers', sharePct: 28.0, schedule: '12m cliff, 24m linear unlock' },
      { category: 'Mysten Labs', sharePct: 15.0, schedule: '1% TGE, 48m linear unlock' },
    ],
    basis: 'PUBLISHED_REFERENCE_NOT_ONCHAIN_LOCK',
    sourceLabel: 'SuiNS Official',
    sourceUrl: 'https://suins.io/',
  },
  {
    coinTypeNorm: normCoinKey('0xe1b45a0e641b9955a20aa0ad1c1f4ad86aad8afb07296d4085e349a50e90bdca::blue::BLUE'),
    symbol: 'BLUE',
    protocolName: 'Bluefin',
    maxSupplyLabel: '1B BLUE',
    releaseHorizon: '5-year ecosystem & 3-year core/DAO vesting',
    summary: 'Majority supply vests over 2–5 years across user incentives, core contributors, strategic investors, and DAO treasury.',
    allocations: [
      { category: 'Ecosystem & User Incentives', sharePct: 52.0, schedule: 'Released over 5 years (liq. reserves / dev partly at TGE)' },
      { category: 'Strategic Participants', sharePct: 28.0, schedule: '12m cliff, 24m linear' },
      { category: 'Core Contributors', sharePct: 20.0, schedule: '12m cliff, 24m linear' },
    ],
    basis: 'PUBLISHED_REFERENCE_NOT_ONCHAIN_LOCK',
    sourceLabel: 'Bluefin Official Docs',
    sourceUrl: 'https://bluefin.io/',
  },
  {
    coinTypeNorm: normCoinKey('0x356a26eb9e012a68958082340d4c4116e7f55615cf27affcff209cf0ae544f59::wal::WAL'),
    symbol: 'WAL',
    protocolName: 'Walrus',
    maxSupplyLabel: '5B WAL',
    releaseHorizon: 'Multi-year storage network rollout',
    summary: '10% dedicated to early community airdrop; remaining allocations support staking, storage subsidies, and multi-year network growth.',
    allocations: [
      { category: 'Community Airdrop', sharePct: 10.0, schedule: 'Mainnet airdrop claim' },
      { category: 'Ecosystem, Staking & Backers', sharePct: 90.0, schedule: 'Verify granular unlock tranches on walrus.xyz' },
    ],
    basis: 'PUBLISHED_REFERENCE_NOT_ONCHAIN_LOCK',
    sourceLabel: 'Walrus Official',
    sourceUrl: 'https://www.walrus.xyz/',
  },
  {
    coinTypeNorm: normCoinKey('0x06864a6f921804860930db6ddbe2e16acdf8504495ea7481637a1c8b9a8fe54b::cetus::CETUS'),
    symbol: 'CETUS',
    protocolName: 'Cetus Protocol',
    maxSupplyLabel: '1B CETUS',
    releaseHorizon: 'Primary multi-year vesting completed',
    summary: 'Large holder concentrations commonly reflect centralized exchange hot/cold wallets or protocol liquidity treasuries.',
    allocations: [
      { category: 'Community, LP, Team, Investors & Treasury', sharePct: 100.0, schedule: 'Primary scheduled unlocks completed per Tokenomist' },
    ],
    basis: 'PUBLISHED_REFERENCE_NOT_ONCHAIN_LOCK',
    sourceLabel: 'Tokenomist',
    sourceUrl: 'https://tokenomist.ai/',
  },
  {
    coinTypeNorm: normCoinKey('0x7016aae72cfc67f2fadf55769c0a7dd54291a583b63051a5ed71081cce836ac6::sca::SCA'),
    symbol: 'SCA',
    protocolName: 'Scallop Protocol',
    maxSupplyLabel: '250M SCA',
    releaseHorizon: 'Up to 5-year emissions & vesting',
    summary: 'Declining monthly liquidity mining emissions; contributors/advisors carry a 1-year cliff + 3-year linear unlock.',
    allocations: [
      { category: 'Liquidity Mining', sharePct: 45.0, schedule: 'Monthly declining emission' },
      { category: 'Strategic Investors', sharePct: 15.0, schedule: '1–3 year progressive vesting' },
      { category: 'Core Contributors', sharePct: 15.0, schedule: '1y cliff, 3y linear' },
      { category: 'Ecosystem & Marketing', sharePct: 7.5, schedule: '5y linear' },
      { category: 'Treasury', sharePct: 7.0, schedule: 'Unlocked at TGE for liquidity' },
      { category: 'Liquidity / Dev / Advisors', sharePct: 10.5, schedule: 'Mixed (Dev 5y linear; Advisors 1y cliff + 3y)' },
    ],
    basis: 'PUBLISHED_REFERENCE_NOT_ONCHAIN_LOCK',
    sourceLabel: 'Scallop Official',
    sourceUrl: 'https://www.scallop.io/',
  },
  {
    coinTypeNorm: normCoinKey('0x7262fb2f7a3a14c888c438a3cd9b912469a58cf60f367352c46584262e8299aa::ika::IKA'),
    symbol: 'IKA',
    protocolName: 'Ika Network',
    maxSupplyLabel: '10B IKA',
    releaseHorizon: 'Multi-year cliff + linear vesting',
    summary: 'Over half reserved for community/ecosystem incentives; contributor & backer tranches vest over multiple years.',
    allocations: [
      { category: 'Community Reserve', sharePct: 46.0, schedule: 'Long-term community reserve' },
      { category: 'Core Contributors', sharePct: 23.0, schedule: 'Multi-year cliff + linear vesting' },
      { category: 'Early Backers', sharePct: 16.75, schedule: 'Multi-year cliff + linear vesting' },
      { category: 'Ecosystem Incentives', sharePct: 8.25, schedule: 'Ongoing incentives' },
      { category: 'Initial Community Drop', sharePct: 6.0, schedule: 'Initial distribution' },
    ],
    basis: 'PUBLISHED_REFERENCE_NOT_ONCHAIN_LOCK',
    sourceLabel: 'CoinGlass / CryptoRank',
    sourceUrl: 'https://cryptorank.io/',
  },
  {
    coinTypeNorm: normCoinKey('0xb45fcfcc2cc07ce0702cc2d229621e046c906ef14d9b25e8e4d25f6e8763fef7::send::SEND'),
    symbol: 'SEND',
    protocolName: 'Suilend',
    maxSupplyLabel: '100M SEND',
    releaseHorizon: '2–4 year linear vesting',
    summary: 'Airdrops unlocked at TGE; investors vest over 2 years, team & incentives over 4 years.',
    allocations: [
      { category: 'Airdrops (Suilend / Save / Ecosystem)', sharePct: 40.0, schedule: 'Suilend & Save 100% at TGE' },
      { category: 'Investors', sharePct: 20.0, schedule: '2y linear vesting' },
      { category: 'Incentives', sharePct: 15.0, schedule: '4y protocol emissions' },
      { category: 'Team', sharePct: 15.0, schedule: '4y linear vesting' },
      { category: 'Treasury', sharePct: 10.0, schedule: 'Protocol treasury' },
    ],
    basis: 'PUBLISHED_REFERENCE_NOT_ONCHAIN_LOCK',
    sourceLabel: 'Blockworks / Tokenomist',
    sourceUrl: 'https://tokenomist.ai/',
  },
];

const TOKENOMICS_MAP = new Map<string, PublishedTokenomicsRecord>(
  PUBLISHED_TOKENOMICS_REGISTRY.map((r) => [r.coinTypeNorm, r]),
);

export function lookupPublishedTokenomics(coinType: string | null | undefined): PublishedTokenomicsRecord | null {
  if (!coinType || typeof coinType !== 'string' || !coinType.includes('::')) return null;
  return TOKENOMICS_MAP.get(normCoinKey(coinType)) ?? null;
}

/**
 * On-chain custody probe result for a large holder address.
 * Never claims an `Ed25519`/`Secp256k1` key is "unhackable": institutional MPC
 * custodians (Fireblocks/Anchorage/etc.) sign as single-scheme signatures on-chain.
 */
export interface HolderCustodyProbeResult {
  readonly address: string;
  readonly isMoveObject: boolean;
  readonly objectOwnerKind: string | null;
  readonly objectType: string | null;
  readonly sigScheme: 'MULTISIG' | 'ED25519' | 'SECP256K1' | 'SECP256R1' | 'ZKLOGIN' | 'PASSKEY' | 'UNKNOWN';
  readonly firstSeenIso: string | null;
  readonly lastSentIso: string | null;
  readonly walletAgeDays: number | null;
  readonly suiBalanceSui: number | null;
  readonly profileNote: string;
}

const SIG_FLAG_MAP: Record<number, HolderCustodyProbeResult['sigScheme']> = {
  0x00: 'ED25519',
  0x01: 'SECP256K1',
  0x02: 'SECP256R1',
  0x03: 'MULTISIG',
  0x05: 'ZKLOGIN',
  0x06: 'PASSKEY',
};

export function decodeSuiSignatureScheme(sigBase64: string | null | undefined): HolderCustodyProbeResult['sigScheme'] {
  if (!sigBase64 || typeof sigBase64 !== 'string') return 'UNKNOWN';
  try {
    let firstByte: number;
    if (typeof atob === 'function') {
      const bin = atob(sigBase64);
      if (bin.length === 0) return 'UNKNOWN';
      firstByte = bin.charCodeAt(0);
    } else {
      const buf = Buffer.from(sigBase64, 'base64');
      if (buf.length === 0) return 'UNKNOWN';
      firstByte = buf[0]!;
    }
    return SIG_FLAG_MAP[firstByte] ?? 'UNKNOWN';
  } catch {
    return 'UNKNOWN';
  }
}

export async function probeHolderCustodyOnChainLive(
  address: string,
  network: 'mainnet' | 'testnet' = 'mainnet',
  signal?: AbortSignal,
): Promise<HolderCustodyProbeResult | null> {
  if (!address || !/^0x[0-9a-fA-F]{1,64}$/.test(address.trim())) return null;
  const clean = padSuiHex64(address.trim());
  const url =
    network === 'testnet'
      ? 'https://graphql.testnet.sui.io/graphql'
      : 'https://graphql.mainnet.sui.io/graphql';
  const query = `query CustodyProbe($a: SuiAddress!) {
    object(address: $a) { owner { __typename } asMoveObject { contents { type { repr } } } }
    address(address: $a) { balance(coinType: "0x2::sui::SUI") { totalBalance } }
    lastSent: transactions(last: 1, filter: { sentAddress: $a }) {
      nodes { effects { timestamp } signatures { signatureBytes } }
    }
    firstSeen: transactions(first: 1, filter: { affectedAddress: $a }) {
      nodes { effects { timestamp } }
    }
  }`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query, variables: { a: clean } }),
      signal: signal ?? AbortSignal.timeout(5_500),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      data?: {
        object?: { owner?: { __typename?: string }; asMoveObject?: { contents?: { type?: { repr?: string } } } } | null;
        address?: { balance?: { totalBalance?: string } | null } | null;
        lastSent?: { nodes?: Array<{ effects?: { timestamp?: string }; signatures?: Array<{ signatureBytes?: string }> }> };
        firstSeen?: { nodes?: Array<{ effects?: { timestamp?: string } }> };
      };
    };
    const obj = json.data?.object ?? null;
    const rawSui = json.data?.address?.balance?.totalBalance;
    const suiBalanceSui = rawSui && /^\d+$/.test(rawSui) ? Number((BigInt(rawSui) / 1_000_000n)) / 1000 : null;
    const lastNode = json.data?.lastSent?.nodes?.[0];
    const firstSeenIso = json.data?.firstSeen?.nodes?.[0]?.effects?.timestamp ?? null;
    const lastSentIso = lastNode?.effects?.timestamp ?? null;
    const sigScheme = decodeSuiSignatureScheme(lastNode?.signatures?.[0]?.signatureBytes);
    const walletAgeDays =
      firstSeenIso && Number.isFinite(Date.parse(firstSeenIso))
        ? Math.max(0, Math.floor((Date.now() - Date.parse(firstSeenIso)) / 86_400_000))
        : null;

    let profileNote = '';
    if (obj) {
      profileNote = `Move contract (${obj.owner?.__typename ?? 'Object'}${obj.asMoveObject?.contents?.type?.repr ? ` · ${obj.asMoveObject.contents.type.repr.split('::').slice(-2).join('::')}` : ''}) — governed by contract rules, not a single EOA.`;
    } else if (sigScheme === 'MULTISIG') {
      profileNote = 'On-chain Sui Native Multisig (0x03) — threshold signatures enforced by validators.';
    } else if (sigScheme === 'ED25519' || sigScheme === 'SECP256K1' || sigScheme === 'SECP256R1') {
      const custHint =
        suiBalanceSui !== null && suiBalanceSui >= 1_000_000
          ? ` High SUI reserve (${(suiBalanceSui / 1_000_000).toFixed(1)}M SUI) suggests exchange/institutional custody (heuristic).`
          : '';
      profileNote = `Signs as ${sigScheme} on-chain${walletAgeDays !== null ? ` · active ${walletAgeDays}d` : ''}.${custHint} Institutional MPC custodians also appear as single ${sigScheme} signatures on-chain; off-chain key security cannot be proven from RPC alone.`;
    } else {
      profileNote = `Account age: ${walletAgeDays !== null ? `${walletAgeDays}d` : 'unknown'}; no outgoing tx signature observed yet.`;
    }

    return {
      address: clean,
      isMoveObject: Boolean(obj),
      objectOwnerKind: obj?.owner?.__typename ?? null,
      objectType: obj?.asMoveObject?.contents?.type?.repr ?? null,
      sigScheme,
      firstSeenIso,
      lastSentIso,
      walletAgeDays,
      suiBalanceSui,
      profileNote,
    };
  } catch {
    return null;
  }
}
