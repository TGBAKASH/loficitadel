import React from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Box,
  Database,
  Droplets,
  Radio,
  Search,
  Shield,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { useCitadelStore } from '../../stores/useCitadelStore';
import { useMissionStore } from '../../stores/useMissionStore';
import { citadelBus } from '../../stores/citadelBus';

const WELL_SERIES = [
  { label: 'Tharparkar', liters: 40.8, pct: 92 },
  { label: 'Kano', liters: 28.4, pct: 66 },
  { label: 'Mekelle', liters: 22.1, pct: 52 },
  { label: 'Turkana', liters: 17.6, pct: 42 },
  { label: 'Oaxaca', liters: 12.9, pct: 32 },
  { label: 'Sindh', liters: 9.4, pct: 23 },
];

const GUIDE_TABS = [
  {
    id: 'what',
    label: 'What it does',
    headline: 'One clear workspace for Sui security, live DEX routing, collectibles, and real-world impact.',
    points: [
      { title: 'Security Shield v2', desc: 'Paste any coin CA or wallet to verify TreasuryCap/DenyCapV2, honeypot BUY→SELL exit %, hot-wallet UpgradeCaps, and sign ML-DSA-65 passports.' },
      { title: 'Live Multi-DEX Router', desc: 'Compare real Mainnet swap routes head-to-head across Cetus v3, Aftermath SOR, Turbos, Bluefin, and FlowX with zero paid API keys.' },
      { title: 'Yeti Runway', desc: 'Browse 6 canonical LOFI Yetis on an interactive 3D ring, inspect trait pins, and build a custom loadout.' },
      { title: 'AI Squad & Walrus', desc: 'Run 5 specialist verification agents with real NIST ML-DSA-65 tamper-proof signing and permanent Walrus Testnet proof blobs.' },
    ],
  },
  {
    id: 'start',
    label: 'How to start',
    headline: 'Three quick steps — no wallet or payment required to explore.',
    points: [
      { title: '1. Scan a token or wallet', desc: 'Open Security Shield to live-audit $LOFI (A+, 99.43% round-trip exit) or inspect hot UpgradeCaps on the Testnet deployer.' },
      { title: '2. Inspect a Yeti look', desc: 'Open Yeti Runway from the sidebar, drag the carousel ring, and tap the front character to view its pins.' },
      { title: '3. Run a safety check', desc: 'Open AI Squad and press “Test Rug Veto” or “Simulate Tamper (1-byte)” to see live cryptographic verification.' },
      { title: '4. Optional: connect wallet', desc: 'Watch any 0x Sui address read-only or connect a browser wallet extension when ready to dry-run transactions.' },
    ],
  },
  {
    id: 'testnet',
    label: 'Live on Testnet',
    headline: 'Verified Sui Testnet contract & live public GraphQL / DEX endpoints.',
    points: [
      { title: 'citadel_core & aegis_vault', desc: 'citadel_core (0x116b99ae…dba6) & aegis_vault PolicyVault (0x3d275c08…d770) live on Testnet Epoch 1322.' },
      { title: 'Sui GraphQL', desc: 'Reads account balances, caps, and Move modules directly from graphql.testnet.sui.io & mainnet.' },
      { title: 'Walrus Testnet', desc: 'Uploads and SHA-256 verifies decentralized evidence blobs via Walrus publisher/aggregator.' },
      { title: 'Client PQC Crypto', desc: 'Browser-side NIST FIPS 204 ML-DSA-65 hash-chained signing — zero secrets ever leave your device.' },
    ],
  },
] as const;

/**
 * Sanctuary Overview (`SanctuaryModule.tsx`) — Deep Midnight Teal, Soft Pearl & Neon Lime
 * command overview with instant Quick-Scan launcher, crisp KPI medallions, and stepped lime chart.
 */
export const SanctuaryOverview: React.FC<{ onOpen3D?: () => void }> = ({ onOpen3D }) => {
  const setDistrict = useCitadelStore((s) => s.setDistrict);
  const setShieldTab = useCitadelStore((s) => s.setShieldTab);
  const setScannedAddress = useCitadelStore((s) => s.setScannedAddress);
  const waterLiters = useCitadelStore((s) => s.cumulativeWaterLiters);
  const artifacts = useCitadelStore((s) => s.artifacts);
  const threats = useCitadelStore((s) => s.threats);
  const setHubOpen = useMissionStore((s) => s.setHubOpen);
  const completedMissions = useMissionStore((s) => s.profile.completedMissionIds.length);
  const totalXp = useMissionStore((s) => s.profile.totalXp);
  const recent = citadelBus.getHistory(5);

  const [guideTab, setGuideTab] = React.useState<'what' | 'start' | 'testnet'>('what');
  const [quickTarget, setQuickTarget] = React.useState('');
  const activeGuide = GUIDE_TABS.find((t) => t.id === guideTab)!;
  const missionPct = Math.round((completedMissions / 7) * 100);

  const handleQuickScan = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = quickTarget.trim();
    if (cleaned.startsWith('0x') && !cleaned.includes('::')) {
      setScannedAddress(cleaned);
    }
    if (cleaned) {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('scan', cleaned);
      window.history.replaceState(null, '', nextUrl.toString());
    }
    setShieldTab('deep');
    setDistrict('shield');
  };

  return (
    <div className="mx-auto flex w-full max-w-[1240px] flex-col gap-5 pb-10">
      {/* Row 1: Crisp Midnight Teal KPI Strip with Icon Medallions & Mission Bar */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="frost-panel rounded-2xl px-4 py-4 transition hover:border-[#B6F92B]/40">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium text-[#8FB2B4]">Clean Water Funded</p>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#2DD4BF]/14 text-[#2DD4BF]">
              <Droplets className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="tabular-mono mt-2.5 text-2xl font-semibold tracking-tight text-[#EEF5F2]">
            {(waterLiters / 1000).toFixed(1)}K <span className="text-sm font-normal text-[#8FB2B4]">L</span>
          </p>
          <p className="mt-1 text-[10px] text-[#5E868A]">5 solar borehole regions</p>
        </div>

        <div className="frost-panel rounded-2xl px-4 py-4 transition hover:border-[#B6F92B]/40">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium text-[#8FB2B4]">Sealed Proofs</p>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#B6F92B]/14 text-[#B6F92B]">
              <Database className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="tabular-mono mt-2.5 text-2xl font-semibold tracking-tight text-[#EEF5F2]">
            {artifacts.length} <span className="text-sm font-normal text-[#8FB2B4]">blobs</span>
          </p>
          <p className="mt-1 text-[10px] text-[#5E868A]">Walrus SHA-256 verified</p>
        </div>

        <div className="frost-panel rounded-2xl px-4 py-4 transition hover:border-[#B6F92B]/40">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium text-[#8FB2B4]">Threats Logged</p>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#FB7185]/14 text-[#FB7185]">
              <Shield className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="tabular-mono mt-2.5 text-2xl font-semibold tracking-tight text-[#EEF5F2]">
            {threats.length} <span className="text-sm font-normal text-[#8FB2B4]">items</span>
          </p>
          <p className="mt-1 text-[10px] text-[#5E868A]">AEGIS v2 live protection</p>
        </div>

        <div className="frost-panel rounded-2xl px-4 py-4 transition hover:border-[#B6F92B]/40">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium text-[#8FB2B4]">Mission Progress</p>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#B6F92B]/14 text-[#B6F92B]">
              <Trophy className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="tabular-mono mt-2.5 text-2xl font-semibold tracking-tight text-[#EEF5F2]">
            {completedMissions}/7 <span className="text-sm font-medium text-[#B6F92B]">{totalXp} XP</span>
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#06191F]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#2DD4BF] to-[#B6F92B] transition-all duration-300"
              style={{ width: `${Math.max(6, missionPct)}%` }}
            />
          </div>
        </div>
      </div>

      {/* Row 2: Highlighted Core Purpose Hero + Instant Quick-Scan Launcher */}
      <div className="relative overflow-hidden rounded-2xl border border-[#235E6B] bg-gradient-to-br from-[#0D343D] via-[#09272F] to-[#061B21] p-5 shadow-[0_18px_46px_rgba(0,10,14,0.45)]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full bg-[#B6F92B]/12 blur-3xl"
        />
        <div className="relative flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#B6F92B]/35 bg-[#B6F92B]/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#B6F92B]">
              <Sparkles className="h-3 w-3" /> Core Purpose · Guest Sandbox Ready
            </span>
            <h2 className="mt-2.5 text-lg font-semibold tracking-tight text-[#EEF5F2] sm:text-xl">
              Audit Sui tokens live, route across 6 DEXes, verify with 5 AI Yetis, and fund clean water.
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#8FB2B4]">
              Paste a coin CA or wallet below to jump straight into AEGIS v2 — zero wallet sign-in or paid API keys required.
            </p>
            <form onSubmit={handleQuickScan} className="mt-3.5 flex flex-col gap-2 sm:flex-row">
              <div className="flex flex-1 items-center gap-2 rounded-xl border border-[#1E545F] bg-[#05181D]/90 px-3 py-2 focus-within:border-[#B6F92B]/70">
                <Search className="h-3.5 w-3.5 shrink-0 text-[#B6F92B]" />
                <input
                  value={quickTarget}
                  onChange={(e) => setQuickTarget(e.target.value)}
                  placeholder="Paste URL, 0x... CA, wallet, or tx digest"
                  className="tabular-mono w-full bg-transparent text-xs text-[#EEF5F2] placeholder:text-[#5E868A] outline-none"
                  aria-label="Quick scan Sui coin or wallet address"
                />
              </div>
              <button
                type="submit"
                className="gold-cta inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition"
              >
                Open Shield Scan
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2 lg:flex-col lg:items-stretch">
            <button
              type="button"
              onClick={() => { setShieldTab('cleaner'); setDistrict('shield'); }}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#B6F92B]/50 bg-[#123A24] px-4 py-2.5 text-xs font-semibold text-[#B6F92B] transition hover:bg-[#194E30]"
            >
              Reclaim Locked SUI
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setDistrict('vault')}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#235E6B] bg-[#0B2A32] px-4 py-2 text-xs font-semibold text-[#EEF5F2] transition hover:border-[#B6F92B]/55 hover:text-[#B6F92B]"
            >
              Open Yeti Runway
            </button>
            <button
              type="button"
              onClick={() => setDistrict('squad')}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#16424B] bg-[#071E24] px-4 py-2 text-xs font-medium text-[#8FB2B4] transition hover:border-[#235E6B] hover:text-[#EEF5F2]"
            >
              Launch AI Squad
            </button>
            {onOpen3D && (
              <button
                type="button"
                onClick={onOpen3D}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#16424B] bg-[#06191F] px-3 py-2 text-xs font-medium text-[#8FB2B4] transition hover:border-[#2DD4BF]/50 hover:text-[#2DD4BF]"
              >
                <Box className="h-3.5 w-3.5 text-[#2DD4BF]" /> 3D View
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Row 3: Main 2-Column Content (Guide Tabs + Stepped Neon-Lime Chart | Latest Activity) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="flex flex-col gap-5 lg:col-span-8">
          {/* Interactive Tabbed Guide Card */}
          <div className="frost-panel rounded-2xl p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#16424B] pb-3">
              <div>
                <h3 className="text-[15px] font-semibold text-[#EEF5F2]">Guide &amp; Platform Overview</h3>
                <p className="mt-0.5 text-xs text-[#8FB2B4]">{activeGuide.headline}</p>
              </div>
              <div className="flex gap-1 rounded-xl border border-[#16424B] bg-[#06191F] p-0.5" role="tablist">
                {GUIDE_TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={guideTab === t.id}
                    onClick={() => setGuideTab(t.id)}
                    className={`rounded-lg px-3 py-1.5 text-[11px] font-medium transition ${
                      guideTab === t.id
                        ? 'bg-[#B6F92B] font-semibold text-[#041418]'
                        : 'text-[#8FB2B4] hover:text-[#EEF5F2]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {activeGuide.points.map((pt) => (
                <div
                  key={pt.title}
                  className="rounded-xl border border-[#16424B] bg-[#06191F] p-3.5 transition hover:border-[#235E6B]"
                >
                  <p className="text-xs font-semibold text-[#EEF5F2]">{pt.title}</p>
                  <p className="mt-1 break-words text-[11px] leading-relaxed text-[#8FB2B4]">{pt.desc}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Stepped Neon-Lime → Deep-Teal Solar Well Capacity Chart */}
          <div className="frost-panel rounded-2xl p-5">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-[15px] font-semibold text-[#EEF5F2]">Solar Well Capacity</h3>
                <p className="text-xs text-[#8FB2B4]">Clean water distribution model (thousand liters · sandbox baseline)</p>
              </div>
              <button
                type="button"
                onClick={() => setDistrict('wellspring')}
                className="inline-flex items-center gap-1 rounded-full border border-[#16424B] bg-[#06191F] px-3 py-1 text-[11px] font-medium text-[#2DD4BF] transition hover:border-[#2DD4BF]/50"
              >
                Open map <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="relative flex h-44 items-end gap-2.5 border-b border-[#16424B] pb-0.5 pt-4">
              {WELL_SERIES.map((bar) => (
                <div key={bar.label} className="group flex flex-1 flex-col items-center gap-1.5">
                  <span className="tabular-mono text-[10px] font-semibold text-[#B6F92B] opacity-0 transition group-hover:opacity-100">
                    {bar.liters}K
                  </span>
                  <div
                    className="gold-bar-fill w-full rounded-t-[6px] border-t border-[#ECFFB5]/80 transition-all duration-300 group-hover:brightness-110"
                    style={{ height: `${Math.max(20, bar.pct * 1.42)}px` }}
                  />
                </div>
              ))}
            </div>
            <div className="mt-2.5 flex gap-2.5">
              {WELL_SERIES.map((bar) => (
                <span key={bar.label} className="flex-1 truncate text-center text-[10px] font-medium text-[#8FB2B4]">
                  {bar.label}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Right Activity & Status Column */}
        <div className="flex flex-col gap-5 lg:col-span-4">
          <div className="frost-panel flex flex-1 flex-col rounded-2xl p-5">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-[#EEF5F2]">Latest Activity</h3>
              <button
                type="button"
                onClick={() => setHubOpen(true)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#B6F92B] hover:underline"
              >
                <Trophy className="h-3 w-3" /> Missions
              </button>
            </div>
            <div className="space-y-4">
              <div className="border-b border-[#133A43] pb-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-xs font-medium text-[#EEF5F2]">
                    <span className="h-2 w-2 rounded-full bg-[#B6F92B] shadow-[0_0_8px_rgba(182,249,43,0.6)]" />
                    AEGIS v2 Live
                  </span>
                  <span className="text-[10px] text-[#5E868A]">Mainnet</span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[#8FB2B4]">
                  Live TreasuryCap, DenyCapV2, round-trip honeypot test &amp; Wallet Hot-Cap Shield ready.
                </p>
              </div>
              <div className="border-b border-[#133A43] pb-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-xs font-medium text-[#EEF5F2]">
                    <span className="h-2 w-2 rounded-full bg-[#2DD4BF]" />
                    Testnet Contract Live
                  </span>
                  <span className="text-[10px] text-[#5E868A]">Epoch 1322</span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[#8FB2B4]">
                  citadel_core verified on Sui Testnet via GraphQL (0x116b…dba6).
                </p>
              </div>
              <div className="border-b border-[#133A43] pb-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-xs font-medium text-[#EEF5F2]">
                    <span className="h-2 w-2 rounded-full bg-[#2DD4BF]" />
                    Yeti Runway Ready
                  </span>
                  <span className="text-[10px] text-[#5E868A]">6 looks</span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[#8FB2B4]">
                  Studio-rendered canonical Yetis with pin inspection and custom loadout saving.
                </p>
              </div>
              {recent.slice(0, 3).map((ev) => (
                <div key={ev.id} className="border-b border-[#133A43] pb-3 last:border-b-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-medium text-[#EEF5F2]">{ev.event.type}</span>
                    <span className="text-[10px] text-[#B6F92B]">Live</span>
                  </div>
                  <p className="mt-0.5 text-[10px] text-[#8FB2B4]">Synced across workspace modules.</p>
                </div>
              ))}
            </div>
          </div>

          <div className="frost-panel rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#EEF5F2]">Network Status</span>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#B6F92B]">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#B6F92B]" /> Operational
              </span>
            </div>
            <p className="mt-1.5 text-[11px] text-[#8FB2B4]">
              GraphQL &amp; 6 DEX quotes live · PQC signing runs locally in your browser · Zero keys stored.
            </p>
          </div>
        </div>
      </div>

      {/* Row 4: Bottom 4-Tile Core Workspaces Launchpad */}
      <div>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#EEF5F2]">Core Workspaces</h3>
          <button
            type="button"
            onClick={() => setHubOpen(true)}
            className="inline-flex items-center gap-1 text-[11px] text-[#8FB2B4] hover:text-[#B6F92B]"
          >
            View Missions <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { id: 'shield' as const, title: 'Security Shield v2', meta: 'Honeypot & hot-cap scan', icon: Shield },
            { id: 'deepbook' as const, title: 'Multi-DEX Router', meta: '6 live Mainnet venues', icon: Sparkles },
            { id: 'squad' as const, title: 'AI Squad', meta: '5 ML-DSA-65 agents', icon: Radio },
            { id: 'walrus' as const, title: 'Walrus Storage', meta: 'Permanent proof blobs', icon: Database },
          ].map((tile) => {
            const Icon = tile.icon;
            return (
              <button
                key={tile.id}
                type="button"
                onClick={() => setDistrict(tile.id)}
                className="frost-panel group flex items-center justify-between rounded-2xl px-4 py-3.5 text-left transition hover:-translate-y-0.5 hover:border-[#B6F92B]/55"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#16424B] bg-[#06191F] text-[#B6F92B] transition group-hover:bg-[#B6F92B] group-hover:text-[#041418]">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-[#EEF5F2]">{tile.title}</p>
                    <p className="text-[11px] text-[#8FB2B4]">{tile.meta}</p>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-[#8FB2B4] transition group-hover:translate-x-0.5 group-hover:text-[#B6F92B]" />
              </button>
            );
          })}
        </div>
      </div>

      {/* Honest provenance footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8FB2B4]">
        <span className="inline-flex items-center gap-1.5">
          <Droplets className="h-3.5 w-3.5 text-[#2DD4BF]" />
          Sandbox metrics are clearly labeled; Mainnet DEX quotes, Testnet package reads &amp; ML-DSA-65 proofs execute live.
        </span>
        <a
          href="https://suiscan.xyz/testnet/object/0x116b99aef1f7f187ebe8d7a7a007befc6e1ba7f125aaa99407eec37f080fdba6"
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-[#B6F92B] hover:underline"
        >
          Inspect citadel_core on SuiScan →
        </a>
      </div>
    </div>
  );
};

// Keep named export compatibility for any existing imports
export const SanctuaryPanel = SanctuaryOverview;
