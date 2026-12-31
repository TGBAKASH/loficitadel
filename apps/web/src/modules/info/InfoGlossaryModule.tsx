import React from 'react';
import { ArrowLeft, BookOpen, Search } from 'lucide-react';
import { pushAppRoute } from '../../lib/router';
import { useCitadelStore } from '../../stores/useCitadelStore';

interface GlossaryEntry {
  readonly term: string;
  readonly category: 'Market & Flow' | 'Sui Basics' | 'Security & Move' | 'Status Labels';
  readonly plain: string;
  readonly example: string;
}

/**
 * Plain-English Glossary (`/info`) — 25 core Sui, market-flow, security & status terms.
 * Linked subtly from footer and `?` tooltips (zero top primary nav bloat).
 */
const GLOSSARY_ENTRIES: readonly GlossaryEntry[] = [
  {
    term: 'bps (Basis Points)',
    category: 'Market & Flow',
    plain: 'A tiny fraction of a percent: 1 bps = 0.01%, and 100 bps = 1.00%. Used for swap fees, slippage, and price differences.',
    example: 'A 50 bps slippage setting lets your received amount move up to 0.50% before the swap cancels.',
  },
  {
    term: 'Stale',
    category: 'Status Labels',
    plain: 'A saved backup reading from an earlier successful fetch, shown honestly when a live API is temporarily down or throttled.',
    example: 'If GeckoTerminal blocks requests, Glacier shows the last verified pool flow tagged "Stale" with its timestamp.',
  },
  {
    term: 'Limit',
    category: 'Status Labels',
    plain: 'The upstream free data API asked us to slow down (HTTP 429) for a short cooldown window.',
    example: 'Clicking Refresh after the cooldown — or switching to a DeepBook / GraphQL fallback — fetches fresh data.',
  },
  {
    term: 'Unindexed',
    category: 'Status Labels',
    plain: 'An external price tracker does not track this pool address or coin pair yet.',
    example: 'Brand-new pools may show "Unindexed" until an indexer picks them up or Sui GraphQL decodes swaps directly.',
  },
  {
    term: 'Quiet',
    category: 'Status Labels',
    plain: 'We verified the pool exists on Sui Mainnet, and it simply had 0 recent swaps in the sampled window.',
    example: 'An inactive pool with real liquidity shows "Quiet" instead of a fake error or "Limit".',
  },
  {
    term: 'CLOB',
    category: 'Market & Flow',
    plain: 'Central Limit Order Book — buyers and sellers place exact price bids and asks, like a traditional stock exchange.',
    example: 'DeepBook v3 runs all 27 Sui Mainnet CLOB orderbooks (12 currently active with live fills).',
  },
  {
    term: 'AMM',
    category: 'Market & Flow',
    plain: 'Automated Market Maker — you swap directly against a shared pool of two coins priced by a math curve.',
    example: 'Cetus, Bluefin, Momentum, and Turbos are concentrated-liquidity AMMs on Sui.',
  },
  {
    term: 'TVL',
    category: 'Market & Flow',
    plain: 'Total Value Locked — the dollar value of coins deposited inside a pool. Glacier filters out fake one-sided TVL.',
    example: 'A pool with $10M of a worthless token and only $20 of SUI fails Glacier’s $250 two-sided quote-cash floor.',
  },
  {
    term: 'OI (Open Interest)',
    category: 'Market & Flow',
    plain: 'Total dollar value of open leveraged/perp positions that have not been closed yet.',
    example: 'High OI plus extreme funding rates warns of crowded longs or shorts that can cascade.',
  },
  {
    term: 'Slippage',
    category: 'Market & Flow',
    plain: 'The gap between the quoted price and the actual price you get when your trade lands on-chain.',
    example: 'Selling $500 of a thin memecoin may move the pool price down by 4%, giving 4% slippage.',
  },
  {
    term: 'MIST',
    category: 'Sui Basics',
    plain: 'The smallest unit of SUI, like cents to a dollar — 1 SUI = 1,000,000,000 MIST (10^9).',
    example: 'Reclaiming +887,901 MIST on Mainnet returns about +0.000888 SUI to your wallet.',
  },
  {
    term: 'Gas Rebate',
    category: 'Sui Basics',
    plain: 'SUI refunded to you automatically by the network when you close or delete empty objects you own.',
    example: 'Closing empty 0-balance coin accounts lets Sui pay back the locked storage deposit at 0% fee.',
  },
  {
    term: 'Storage Rent',
    category: 'Sui Basics',
    plain: 'A refundable SUI deposit locked behind every coin or object stored inside your wallet.',
    example: 'Old airdrop dust coins each tie up a small amount of SUI until you merge or close them.',
  },
  {
    term: 'TreasuryCap',
    category: 'Security & Move',
    plain: 'The admin key in Sui Move that allows minting new tokens (increasing supply) or burning tokens.',
    example: 'If TreasuryCap is still held by a developer wallet, supply is mutable — not fixed.',
  },
  {
    term: 'DenyCap / DenyCapV2',
    category: 'Security & Move',
    plain: 'The Sui regulated-coin key that allows freezing or blocking specific wallet addresses from moving a token.',
    example: 'Legitimate stablecoins like USDC use DenyCapV2 for compliance; unexpected freeze keys on memecoins raise caution.',
  },
  {
    term: 'UpgradeCap',
    category: 'Security & Move',
    plain: 'The permission object that lets a developer replace a live contract’s code later.',
    example: 'An immutable contract has destroyed its UpgradeCap; a mutable contract depends on who owns UpgradeCap.',
  },
  {
    term: 'PTB',
    category: 'Sui Basics',
    plain: 'Programmable Transaction Block — Sui lets you bundle multiple safe actions into one atomic transaction.',
    example: 'Rent Refund closes multiple empty coins in a single wallet click and succeeds or cancels cleanly together.',
  },
  {
    term: 'BCS',
    category: 'Sui Basics',
    plain: 'Binary Canonical Serialization — the compact byte format Sui wallets and validators sign and execute.',
    example: 'Glacier decodes raw BCS bytes before signing to catch swapped recipients or hidden object transfers.',
  },
  {
    term: 'Hot-Potato',
    category: 'Security & Move',
    plain: 'A Move struct with zero abilities (cannot be dropped or stored) that forces a borrower to repay inside the same transaction.',
    example: 'Safe flash loans return a hot-potato receipt; missing receipts let attackers take coins without paying back.',
  },
  {
    term: 'RedStuff',
    category: 'Sui Basics',
    plain: 'Walrus’s two-dimensional erasure coding that splits files into resilient shards across storage nodes.',
    example: 'Even if many storage nodes go offline, your archived receipt can still be reconstructed and verified.',
  },
  {
    term: 'ML-KEM-768 / ML-DSA-65',
    category: 'Security & Move',
    plain: 'NIST post-quantum encryption and signing standards designed to resist future quantum computers.',
    example: 'Glacier seals optional Walrus archive capsules and local proof chains using FIPS 203/204 algorithms.',
  },
  {
    term: 'LIVE_MAINNET',
    category: 'Status Labels',
    plain: 'Data read directly from live Sui Mainnet contracts, orderbooks, or on-chain proof transactions.',
    example: 'Both rent-reclaim and swap-parity proof digests resolve live on SuiScan Mainnet.',
  },
  {
    term: 'LOCAL_SANDBOX',
    category: 'Status Labels',
    plain: 'Computed locally in your browser for safe previewing with zero wallet transactions or real funds risked.',
    example: 'Offline previews and dry-run demos carry LOCAL_SANDBOX so they are never confused with live Mainnet state.',
  },
  {
    term: 'SIMULATED_RED_TEAM',
    category: 'Status Labels',
    plain: 'Synthetic attack mutations run locally to verify Glacier’s pre-sign firewall blocks bad transactions.',
    example: 'The 15 checks on /tribunal carry SIMULATED_RED_TEAM — they are rule tests, not real on-chain exploits.',
  },
  {
    term: 'DEFERRED_AUDIT_MULTISIG',
    category: 'Status Labels',
    plain: 'Intentionally NOT deployed to Mainnet from a single hot wallet; held pending external security audit and 2-of-3 multisig.',
    example: 'glacier_guard v2 passes 74/74 local Move tests and stays DEFERRED_AUDIT_MULTISIG until audit sign-off.',
  },
];

const CATEGORIES = ['All', 'Market & Flow', 'Sui Basics', 'Security & Move', 'Status Labels'] as const;

export const InfoGlossaryPanel: React.FC = () => {
  const setDistrict = useCitadelStore((s) => s.setDistrict);
  const [search, setSearch] = React.useState('');
  const [cat, setCat] = React.useState<(typeof CATEGORIES)[number]>('All');

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return GLOSSARY_ENTRIES.filter((entry) => {
      if (cat !== 'All' && entry.category !== cat) return false;
      if (!q) return true;
      return (
        entry.term.toLowerCase().includes(q) ||
        entry.plain.toLowerCase().includes(q) ||
        entry.example.toLowerCase().includes(q)
      );
    });
  }, [search, cat]);

  return (
    <div className="mx-auto max-w-[980px] space-y-6 px-4 py-6 sm:px-8 sm:py-8">
      <header className="space-y-2 border-b pb-5" style={{ borderColor: 'var(--line)' }}>
        <button
          type="button"
          onClick={() => {
            pushAppRoute({ district: 'sanctuary' });
            setDistrict('sanctuary');
          }}
          className="inline-flex items-center gap-1.5 text-[11.5px] font-medium hover:underline"
          style={{ color: 'var(--accent)' }}
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Home
        </button>
        <div className="flex flex-wrap items-center gap-2.5">
          <BookOpen className="h-5 w-5" style={{ color: 'var(--accent)' }} />
          <h1 className="font-editorial text-[clamp(2rem,3.4vw,2.75rem)] leading-none" style={{ color: 'var(--text-primary)' }}>
            Plain-English Glossary
          </h1>
        </div>
        <p className="max-w-2xl text-[13.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          Every badge, status tag, and Sui security term used across Glacier — explained simply with real examples ({GLOSSARY_ENTRIES.length} terms).
        </p>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCat(c)}
              className="rounded-md px-2.5 py-1 text-[11px] font-medium transition"
              style={
                cat === c
                  ? { background: 'var(--accent)', color: 'var(--accent-ink)' }
                  : { background: 'var(--surface-inset)', color: 'var(--text-secondary)' }
              }
            >
              {c}
            </button>
          ))}
        </div>
        <div className="flex h-8 items-center gap-2 border-b px-1" style={{ borderColor: 'var(--line-strong)' }}>
          <Search className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter terms…"
            aria-label="Filter glossary terms"
            className="w-44 bg-transparent text-[12px] outline-none"
            style={{ color: 'var(--text-primary)' }}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {filtered.map((item) => (
          <article
            key={item.term}
            className="space-y-1.5 rounded-md border p-4"
            style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                {item.term}
              </h2>
              <span className="rounded px-1.5 py-0.5 text-[9.5px] font-medium" style={{ background: 'var(--surface-inset)', color: 'var(--text-muted)' }}>
                {item.category}
              </span>
            </div>
            <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {item.plain}
            </p>
            <p className="border-l-2 pl-2.5 text-[11.5px] leading-relaxed" style={{ borderColor: 'var(--accent-line)', color: 'var(--text-muted)' }}>
              Example: {item.example}
            </p>
          </article>
        ))}
        {filtered.length === 0 && (
          <p className="col-span-full py-6 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
            No glossary entry matches “{search}”.
          </p>
        )}
      </div>
    </div>
  );
};
