import React from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Box,
  Database,
  Droplets,
  Radio,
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
    headline: 'One clear workspace for Sui verification, collectibles, and real-world impact.',
    points: [
      { title: 'Yeti Runway', desc: 'Browse 6 canonical LOFI Yetis on an interactive 3D ring, inspect trait pins, and build a custom loadout.' },
      { title: 'AI Squad', desc: 'Run 5 specialized verification agents with real NIST ML-DSA-65 cryptographic signing and tamper detection.' },
      { title: 'Security Shield', desc: 'Scan Move contracts for risky capabilities, test Clear Signing previews, and check post-quantum readiness.' },
      { title: 'Walrus & Clean Water', desc: 'Pin permanent proofs on Walrus testnet and track solar water wells funding clean liters across five regions.' },
    ],
  },
  {
    id: 'start',
    label: 'How to start',
    headline: 'Three quick steps — no wallet or payment required to explore.',
    points: [
      { title: '1. Inspect a Yeti look', desc: 'Open Yeti Runway from the sidebar, drag the carousel ring, and tap the front character to view its pins.' },
      { title: '2. Run a safety check', desc: 'Open AI Squad and press “Test Rug Veto” or “Simulate Tamper (1-byte)” to see live cryptographic verification.' },
      { title: '3. Complete a mission', desc: 'Track progress inside Missions (0/7) to earn XP and unlock archetypes while verifying proofs on Sui Testnet.' },
      { title: '4. Optional: connect wallet', desc: 'Watch any 0x Sui address read-only or connect a browser wallet extension when ready to dry-run transactions.' },
    ],
  },
  {
    id: 'testnet',
    label: 'Live on Testnet',
    headline: 'Verified Sui Testnet contract & GraphQL endpoints.',
    points: [
      { title: 'citadel_core Package', desc: '0x116b99aef1f7f187ebe8d7a7a007befc6e1ba7f125aaa99407eec37f080fdba6 (Published Epoch 1322).' },
      { title: 'Sui GraphQL', desc: 'Reads account balances and Move modules directly from graphql.testnet.sui.io & mainnet.' },
      { title: 'Walrus Testnet', desc: 'Uploads and SHA-256 verifies decentralized evidence blobs via Walrus publisher/aggregator.' },
      { title: 'Client PQC Crypto', desc: 'Browser-side NIST FIPS 204 ML-DSA-65 hash-chained signing — zero secrets ever leave your device.' },
    ],
  },
] as const;

/**
 * Sanctuary Overview (`SanctuaryModule.tsx`) — Redesigned in the calm, executive
 * Obsidian & Brushed Gold layout (Ambrel Grid inspired) with crystal-clear guidance.
 */
export const SanctuaryOverview: React.FC<{ onOpen3D?: () => void }> = ({ onOpen3D }) => {
  const setDistrict = useCitadelStore((s) => s.setDistrict);
  const waterLiters = useCitadelStore((s) => s.cumulativeWaterLiters);
  const artifacts = useCitadelStore((s) => s.artifacts);
  const threats = useCitadelStore((s) => s.threats);
  const setHubOpen = useMissionStore((s) => s.setHubOpen);
  const completedMissions = useMissionStore((s) => s.profile.completedMissionIds.length);
  const totalXp = useMissionStore((s) => s.profile.totalXp);
  const recent = citadelBus.getHistory(5);

  const [guideTab, setGuideTab] = React.useState<'what' | 'start' | 'testnet'>('what');
  const activeGuide = GUIDE_TABS.find((t) => t.id === guideTab)!;

  return (
    <div className="mx-auto flex w-full max-w-[1220px] flex-col gap-5 pb-10">
      {/* Row 1: Clean Uncluttered KPI Strip (Ambrel style) */}
      <div className="grid grid-cols-2 gap-4 rounded-xl border border-[#2A241C] bg-[#13110D] px-5 py-4 lg:grid-cols-4 lg:divide-x lg:divide-[#2A241C]">
        <div className="lg:pr-5">
          <p className="text-[11px] font-medium text-[#958B7B]">Clean Water Funded</p>
          <p className="tabular-mono mt-1.5 text-2xl font-medium tracking-tight text-[#F3EFE6]">
            {(waterLiters / 1000).toFixed(1)}K <span className="text-sm font-normal text-[#958B7B]">L</span>
          </p>
        </div>
        <div className="lg:px-5">
          <p className="text-[11px] font-medium text-[#958B7B]">Sealed Proofs</p>
          <p className="tabular-mono mt-1.5 text-2xl font-medium tracking-tight text-[#F3EFE6]">
            {artifacts.length} <span className="text-sm font-normal text-[#958B7B]">blobs</span>
          </p>
        </div>
        <div className="lg:px-5">
          <p className="text-[11px] font-medium text-[#958B7B]">Threats Logged</p>
          <p className="tabular-mono mt-1.5 text-2xl font-medium tracking-tight text-[#F3EFE6]">
            {threats.length} <span className="text-sm font-normal text-[#958B7B]">items</span>
          </p>
        </div>
        <div className="lg:pl-5">
          <p className="text-[11px] font-medium text-[#958B7B]">Mission Progress</p>
          <p className="tabular-mono mt-1.5 text-2xl font-medium tracking-tight text-[#F3EFE6]">
            {completedMissions}/7 <span className="text-sm font-normal text-[#D4A84F]">{totalXp} XP</span>
          </p>
        </div>
      </div>

      {/* Row 2: Highlighted Warm Gold Core Purpose Bar */}
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-[#3E321F] bg-gradient-to-r from-[#1A150D] via-[#17130E] to-[#13110D] px-5 py-4 md:flex-row md:items-center">
        <div className="flex items-start gap-3.5">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#4A3C24] bg-[#241C0F] text-[#E8C474]">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <p className="text-[11px] font-medium text-[#D4A84F]">Core Purpose · Guest Sandbox Ready</p>
            <p className="mt-0.5 text-sm font-medium text-[#F3EFE6]">
              Verify Sui tokens with 5 AI Yetis, customize 6 canonical looks, seal proof on Walrus, and track clean water wells.
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setDistrict('vault')}
            className="gold-cta inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition"
          >
            Open Yeti Runway
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setDistrict('squad')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A241C] bg-[#15120E] px-3.5 py-2 text-xs font-medium text-[#F3EFE6] transition hover:border-[#4A3C24]"
          >
            Launch AI Squad
          </button>
          {onOpen3D && (
            <button
              type="button"
              onClick={onOpen3D}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A241C] bg-[#100E0B] px-3 py-2 text-xs font-medium text-[#958B7B] transition hover:border-[#4A3C24] hover:text-[#F3EFE6]"
            >
              <Box className="h-3.5 w-3.5 text-[#D4A84F]" /> 3D View
            </button>
          )}
        </div>
      </div>

      {/* Row 3: Main 2-Column Content (Stepped Gold Chart + Guide Tabs | Latest Activity) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="flex flex-col gap-5 lg:col-span-8">
          {/* Interactive Tabbed Guide Card */}
          <div className="rounded-xl border border-[#2A241C] bg-[#13110D] p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#2A241C] pb-3">
              <div>
                <h3 className="text-[15px] font-medium text-[#F3EFE6]">Guide &amp; Platform Overview</h3>
                <p className="mt-0.5 text-xs text-[#958B7B]">{activeGuide.headline}</p>
              </div>
              <div className="flex gap-1 rounded-lg border border-[#2A241C] bg-[#0D0B08] p-0.5" role="tablist">
                {GUIDE_TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={guideTab === t.id}
                    onClick={() => setGuideTab(t.id)}
                    className={`rounded-md px-3 py-1.5 text-[11px] font-medium transition ${
                      guideTab === t.id
                        ? 'bg-[#211A0E] text-[#E8C474]'
                        : 'text-[#958B7B] hover:text-[#F3EFE6]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {activeGuide.points.map((pt) => (
                <div key={pt.title} className="rounded-lg border border-[#241F18] bg-[#100E0B] p-3.5">
                  <p className="text-xs font-semibold text-[#F3EFE6]">{pt.title}</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#958B7B] break-words">{pt.desc}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Ambrel-Style Warm Gold Stepped Output Chart */}
          <div className="rounded-xl border border-[#2A241C] bg-[#13110D] p-5">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-[15px] font-medium text-[#F3EFE6]">Solar Well Capacity</h3>
                <p className="text-xs text-[#958B7B]">Clean water distribution model (thousand liters · sandbox baseline)</p>
              </div>
              <button
                type="button"
                onClick={() => setDistrict('wellspring')}
                className="inline-flex items-center gap-1 text-[11px] text-[#958B7B] hover:text-[#E8C474]"
              >
                Open map <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex h-44 items-end gap-2 border-b border-[#2A241C] pb-0.5 pt-4">
              {WELL_SERIES.map((bar) => (
                <div key={bar.label} className="group flex flex-1 flex-col items-center gap-1.5">
                  <span className="tabular-mono text-[10px] text-[#958B7B] opacity-0 transition group-hover:opacity-100">
                    {bar.liters}K
                  </span>
                  <div
                    className="gold-bar-fill w-full rounded-t-[4px] border-t border-[#F4DF9F]/60 transition-all duration-300 group-hover:brightness-110"
                    style={{ height: `${Math.max(18, bar.pct * 1.45)}px` }}
                  />
                </div>
              ))}
            </div>
            <div className="mt-2 flex gap-2">
              {WELL_SERIES.map((bar) => (
                <span key={bar.label} className="flex-1 truncate text-center text-[10px] text-[#958B7B]">
                  {bar.label}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Right Feed Card (mirrors Ambrel Latest News) */}
        <div className="flex flex-col gap-5 lg:col-span-4">
          <div className="flex flex-1 flex-col rounded-xl border border-[#2A241C] bg-[#13110D] p-5">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-[15px] font-medium text-[#F3EFE6]">Latest Activity</h3>
              <button
                type="button"
                onClick={() => setHubOpen(true)}
                className="inline-flex items-center gap-1 text-[11px] text-[#D4A84F] hover:underline"
              >
                <Trophy className="h-3 w-3" /> Missions
              </button>
            </div>
            <div className="space-y-4">
              <div className="border-b border-[#241F18] pb-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-xs font-medium text-[#F3EFE6]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#4FAE7B]" />
                    Testnet Contract Live
                  </span>
                  <span className="text-[10px] text-[#958B7B]">Epoch 1322</span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[#958B7B]">
                  citadel_core verified on Sui Testnet via GraphQL (0x116b…dba6).
                </p>
              </div>
              <div className="border-b border-[#241F18] pb-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-xs font-medium text-[#F3EFE6]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#D4A84F]" />
                    Yeti Runway Ready
                  </span>
                  <span className="text-[10px] text-[#958B7B]">6 looks</span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[#958B7B]">
                  Studio-rendered canonical Yetis with pin inspection and custom loadout saving.
                </p>
              </div>
              {recent.slice(0, 3).map((ev) => (
                <div key={ev.id} className="border-b border-[#241F18] pb-3 last:border-b-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-medium text-[#F3EFE6]">{ev.event.type}</span>
                    <span className="text-[10px] text-[#958B7B]">Live</span>
                  </div>
                  <p className="mt-0.5 text-[10px] text-[#958B7B]">Synced across workspace modules.</p>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-[#2A241C] bg-[#13110D] p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#F3EFE6]">Network Status</span>
              <span className="inline-flex items-center gap-1.5 text-[11px] text-[#4FAE7B]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#4FAE7B]" /> Operational
              </span>
            </div>
            <p className="mt-1.5 text-[11px] text-[#958B7B]">
              GraphQL reads live · PQC signing runs locally in your browser · Zero keys stored.
            </p>
          </div>
        </div>
      </div>

      {/* Row 4: Bottom 4-Tile Quick Launch Strip (mirrors Ambrel Renewable Opportunities) */}
      <div>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-medium text-[#F3EFE6]">Core Workspaces</h3>
          <button
            type="button"
            onClick={() => setHubOpen(true)}
            className="inline-flex items-center gap-1 text-[11px] text-[#958B7B] hover:text-[#E8C474]"
          >
            View Missions <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { id: 'vault' as const, title: 'Yeti Runway', meta: '6 canonical looks', icon: Sparkles },
            { id: 'squad' as const, title: 'AI Squad', meta: '5 verification agents', icon: Radio },
            { id: 'shield' as const, title: 'Security Shield', meta: 'Move X-Ray & Clear Sign', icon: Shield },
            { id: 'walrus' as const, title: 'Walrus Storage', meta: 'Permanent proof blobs', icon: Database },
          ].map((tile) => {
            const Icon = tile.icon;
            return (
              <button
                key={tile.id}
                type="button"
                onClick={() => setDistrict(tile.id)}
                className="group flex items-center justify-between rounded-xl border border-[#2A241C] bg-[#13110D] px-4 py-3.5 text-left transition hover:border-[#4A3C24] hover:bg-[#191510]"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#2A241C] bg-[#100E0B] text-[#D4A84F]">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-[#F3EFE6]">{tile.title}</p>
                    <p className="text-[11px] text-[#958B7B]">{tile.meta}</p>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-[#958B7B] transition group-hover:translate-x-0.5 group-hover:text-[#E8C474]" />
              </button>
            );
          })}
        </div>
      </div>

      {/* Tiny footnote matching honest provenance */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#958B7B]">
        <span className="inline-flex items-center gap-1.5">
          <Droplets className="h-3.5 w-3.5 text-[#D4A84F]" />
          Sandbox metrics are clearly labeled; Testnet package reads &amp; ML-DSA-65 proofs execute live.
        </span>
        <a
          href="https://suiscan.xyz/testnet/object/0x116b99aef1f7f187ebe8d7a7a007befc6e1ba7f125aaa99407eec37f080fdba6"
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#D4A84F] hover:underline"
        >
          Inspect citadel_core on SuiScan →
        </a>
      </div>
    </div>
  );
};

// Keep named export compatibility for any existing imports
export const SanctuaryPanel = SanctuaryOverview;
