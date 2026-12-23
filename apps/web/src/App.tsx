import React from 'react';
import {
  Activity,
  BarChart3,
  Bot,
  Box,
  Camera,
  Code2,
  Command,
  Crown,
  Database,
  Globe,
  LayoutDashboard,
  Menu,
  Radio,
  Shield,
  SlidersHorizontal,
  Swords,
  Trophy,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from 'lucide-react';
import type { CitadelDistrictId } from '@lofi-citadel/shared-types';
import {
  CommandPalette,
  LocaleSwitch,
  ModeSwitch,
  ToastStack,
  TxDryRunDrawer,
  type CommandItem,
} from './design-system';
import { acousticDirector } from './engine';
import { translate } from './i18n';
import { probeBackendHealth } from './lib/apiClient';
import { useCitadelStore } from './stores/useCitadelStore';
import { useMissionStore } from './stores/useMissionStore';
import { computeLevelFromXp } from './lib/missionEngine';
import { BootSplashController } from './components/BootSplash';
import { SanctuaryOverview } from './modules/sanctuary/SanctuaryModule';
import { MissionHubDrawer } from './modules/missions/MissionHubDrawer';
import {
  AudioMixerPopover,
  CinemaRestorePill,
  NetworkSwitchPill,
  ShortcutsModal,
  SquadLivePill,
  WalletConnectModal,
} from './components/GlobalOverlays';
import { readInitialScanParam } from './lib/universalInput';

const CitadelCanvas = React.lazy(() =>
  import('./components/CitadelCanvas').then((m) => ({ default: m.CitadelCanvas })),
);
const YetiRunwayModule = React.lazy(() =>
  import('./modules/runway/YetiRunwayModule').then((m) => ({ default: m.YetiRunwayModule })),
);
const YetiSquadPanel = React.lazy(() =>
  import('./modules/squad/YetiSquadModule').then((m) => ({ default: m.YetiSquadPanel })),
);
const WalrusArchivePanel = React.lazy(() =>
  import('./modules/walrus/WalrusArchiveModule').then((m) => ({ default: m.WalrusArchivePanel })),
);
const DeepBookPanel = React.lazy(() =>
  import('./modules/deepbook/DeepBookModule').then((m) => ({ default: m.DeepBookPanel })),
);
const YetiShieldPanel = React.lazy(() =>
  import('./modules/shield/YetiShieldModule').then((m) => ({ default: m.YetiShieldPanel })),
);
const WellspringPanel = React.lazy(() =>
  import('./modules/wellspring/WellspringModule').then((m) => ({ default: m.WellspringPanel })),
);
const FlurryStudioPanel = React.lazy(() =>
  import('./modules/flurry/FlurryStudioModule').then((m) => ({ default: m.FlurryStudioPanel })),
);
const GlacialTrialsPanel = React.lazy(() =>
  import('./modules/trials/GlacialTrialsModule').then((m) => ({ default: m.GlacialTrialsPanel })),
);
const SdkHubPanel = React.lazy(() =>
  import('./modules/sdk/SdkHubModule').then((m) => ({ default: m.SdkHubPanel })),
);
const OpsConsolePanel = React.lazy(() =>
  import('./modules/ops/OpsConsoleModule').then((m) => ({ default: m.OpsConsolePanel })),
);
const CopilotDock = React.lazy(() =>
  import('./modules/copilot/CopilotDock').then((m) => ({ default: m.CopilotDock })),
);

const PanelFallback: React.FC = () => (
  <div className="mx-auto w-full max-w-md rounded-xl border border-[#16424B] bg-[#0B272E] p-5 text-xs text-[#8FB2B4]">
    <div className="mb-2 h-3 w-24 animate-pulse rounded bg-[#16424B]" />
    <div className="mb-3 h-5 w-48 animate-pulse rounded bg-[#16424B]" />
    <div className="h-16 w-full animate-pulse rounded-lg bg-[#071E24]" />
  </div>
);

interface NavEntry {
  id: CitadelDistrictId;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
  group: 'Core' | 'Ecosystem' | 'Create';
  shortcut: string;
}

const NAV_ITEMS: NavEntry[] = [
  { id: 'sanctuary', label: 'Overview', desc: 'Platform summary, guide, and live Testnet activity.', icon: LayoutDashboard, group: 'Core', shortcut: '1' },
  { id: 'vault', label: 'Yeti Runway', desc: 'Six canonical LOFI Yetis on an interactive 3D ring.', icon: Crown, group: 'Core', shortcut: '4' },
  { id: 'squad', label: 'AI Squad', desc: 'Five specialist agents with ML-DSA-65 signed verification.', icon: Radio, group: 'Core', shortcut: '2' },
  { id: 'walrus', label: 'Walrus Storage', desc: 'Upload, inspect, and SHA-256 verify proof blobs.', icon: Database, group: 'Ecosystem', shortcut: '3' },
  { id: 'shield', label: 'Security Shield', desc: 'Move bytecode X-Ray, Clear Signing, and quantum check.', icon: Shield, group: 'Ecosystem', shortcut: '6' },
  { id: 'deepbook', label: 'DeepBook Market', desc: 'Order-book depth, liquidity splits, and replay.', icon: BarChart3, group: 'Ecosystem', shortcut: '5' },
  { id: 'wellspring', label: 'Clean Water', desc: 'Solar water wells and clean liters funded worldwide.', icon: Globe, group: 'Ecosystem', shortcut: '7' },
  { id: 'flurry', label: 'Photo Studio', desc: 'Stage Yetis with studio lighting and export shots.', icon: Camera, group: 'Create', shortcut: '8' },
  { id: 'trials', label: 'Arena Duels', desc: 'Commit-reveal boss duels and replay history.', icon: Swords, group: 'Create', shortcut: '9' },
  { id: 'sdk', label: 'SDK Hub', desc: 'Developer integration snippets and security grade.', icon: Code2, group: 'Create', shortcut: '0' },
  { id: 'ops', label: 'Ops Console', desc: 'Circuit breaker, telemetry, and isolation checks.', icon: Activity, group: 'Create', shortcut: '-' },
];

const NAV_GROUPS: Array<NavEntry['group']> = ['Core', 'Ecosystem', 'Create'];

export const App: React.FC = () => {
  const district = useCitadelStore((s) => s.activeDistrict);
  const setDistrict = useCitadelStore((s) => s.setDistrict);
  const mode = useCitadelStore((s) => s.mode);
  const setMode = useCitadelStore((s) => s.setMode);
  const locale = useCitadelStore((s) => s.locale);
  const setLocale = useCitadelStore((s) => s.setLocale);
  const walletConnected = useCitadelStore((s) => s.walletConnected);
  const connectedWalletName = useCitadelStore((s) => s.connectedWalletName);
  const persona = useCitadelStore((s) => s.persona);
  const muted = useCitadelStore((s) => s.muted);
  const setMuted = useCitadelStore((s) => s.setMuted);
  const commandOpen = useCitadelStore((s) => s.commandOpen);
  const setCommandOpen = useCitadelStore((s) => s.setCommandOpen);
  const copilotOpen = useCitadelStore((s) => s.copilotOpen);
  const setCopilotOpen = useCitadelStore((s) => s.setCopilotOpen);
  const shortcutsOpen = useCitadelStore((s) => s.shortcutsOpen);
  const setShortcutsOpen = useCitadelStore((s) => s.setShortcutsOpen);
  const mixerOpen = useCitadelStore((s) => s.mixerOpen);
  const setMixerOpen = useCitadelStore((s) => s.setMixerOpen);
  const cinemaMode = useCitadelStore((s) => s.cinemaMode);
  const setCinemaMode = useCitadelStore((s) => s.setCinemaMode);
  const setBackendStatus = useCitadelStore((s) => s.setBackendStatus);
  const dryRunReceipt = useCitadelStore((s) => s.dryRunReceipt);
  const setDryRunReceipt = useCitadelStore((s) => s.setDryRunReceipt);
  const circuitBreakerPaused = useCitadelStore((s) => s.circuitBreakerPaused);
  const missionProfile = useMissionStore((s) => s.profile);
  const setMissionHubOpen = useMissionStore((s) => s.setHubOpen);
  const missionLevel = React.useMemo(() => computeLevelFromXp(missionProfile.totalXp), [missionProfile.totalXp]);
  const toasts = useCitadelStore((s) => s.toasts);
  const dismissToast = useCitadelStore((s) => s.dismissToast);
  const pushToast = useCitadelStore((s) => s.pushToast);

  const [walletModalOpen, setWalletModalOpen] = React.useState(false);
  const [sidebarOpen, setSidebarOpen] = React.useState(false);
  // Lazy on-demand 3D View! Zero startup WebGL lag until user explicitly asks for 3D!
  const [view3D, setView3D] = React.useState(false);

  const activeMeta = NAV_ITEMS.find((n) => n.id === district) ?? NAV_ITEMS[0]!;
  const supports3D = district !== 'vault' && district !== 'sdk' && district !== 'ops';

  // Auto-open Security Shield Universal Checker when visiting via `?scan=...` shareable link
  React.useEffect(() => {
    if (readInitialScanParam()) {
      setDistrict('shield');
    }
  }, [setDistrict]);

  // Close 3D view when switching into Runway or pure-tool tabs
  React.useEffect(() => {
    if (!supports3D && view3D) setView3D(false);
  }, [supports3D, view3D]);

  React.useEffect(() => {
    let active = true;
    const probe = async () => {
      const status = await probeBackendHealth();
      if (active) setBackendStatus(status.mode, status.latencyMs);
    };
    void probe();
    const timer = window.setInterval(() => void probe(), 45_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [setBackendStatus]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen(!commandOpen);
        return;
      }
      if (e.key === 'Escape') {
        setCommandOpen(false);
        setShortcutsOpen(false);
        setMixerOpen(false);
        setWalletModalOpen(false);
        setSidebarOpen(false);
        if (cinemaMode) setCinemaMode(false);
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;

      const lower = e.key.toLowerCase();
      const navMatch = NAV_ITEMS.find((n) => n.shortcut === e.key);
      if (navMatch) {
        setDistrict(navMatch.id);
        return;
      }
      if (lower === 'h') setCinemaMode(!cinemaMode);
      else if (lower === 'p') setMode(mode === 'simple' ? 'pro' : 'simple');
      else if (lower === 'm') {
        const next = !muted;
        setMuted(next);
        acousticDirector.setMuted(next);
      } else if (e.key === '?') setShortcutsOpen(!shortcutsOpen);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    commandOpen,
    shortcutsOpen,
    cinemaMode,
    mode,
    muted,
    setCommandOpen,
    setShortcutsOpen,
    setMixerOpen,
    setCinemaMode,
    setMode,
    setMuted,
    setDistrict,
  ]);

  const commands: CommandItem[] = React.useMemo(
    () => [
      ...NAV_ITEMS.map((item) => ({
        id: `nav-${item.id}`,
        label: item.label,
        category: item.group,
        hint: `[${item.shortcut}]`,
        district: item.id,
        action: () => setDistrict(item.id),
      })),
      {
        id: 'cmd-toggle-3d',
        label: view3D ? 'Switch to Clean Dashboard View' : 'Open Interactive 3D View',
        category: 'View',
        action: () => setView3D((v) => !v),
      },
      {
        id: 'cmd-copilot',
        label: 'Toggle AI Copilot Dock',
        category: 'Assistant',
        action: () => setCopilotOpen(!copilotOpen),
      },
      {
        id: 'cmd-missions',
        label: 'Open Mission Command Center',
        category: 'Progress',
        action: () => setMissionHubOpen(true),
      },
    ],
    [view3D, copilotOpen, setDistrict, setCopilotOpen, setMissionHubOpen],
  );

  const selectDistrict = (id: CitadelDistrictId) => {
    setDistrict(id);
    setSidebarOpen(false);
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#041418] text-[#EEF5F2]">
      <BootSplashController />

      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#020A0D]/75 backdrop-blur-xs lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Deep Midnight Teal Sidebar */}
      {!cinemaMode && (
        <aside
          aria-label="Citadel Navigation"
          className={`fixed inset-y-0 left-0 z-50 flex w-[240px] shrink-0 flex-col border-r border-[#16424B] bg-[#071E24] transition-transform duration-200 lg:static lg:translate-x-0 ${
            sidebarOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          {/* Brand Header */}
          <div className="flex h-16 items-center justify-between border-b border-[#16424B] px-4">
            <button
              type="button"
              onClick={() => selectDistrict('sanctuary')}
              className="flex items-center gap-2.5 text-left"
              aria-label="LOFI CITADEL"
            >
              <div className="relative">
                <img
                  src="/logo-1024.png"
                  alt="LOFI CITADEL"
                  className="h-8 w-8 rounded-xl border border-[#B6F92B]/40 object-cover shadow-[0_0_16px_rgba(182,249,43,0.16)]"
                />
                <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#071E24] bg-[#B6F92B]" />
              </div>
              <div>
                <p className="text-[13px] font-semibold tracking-tight text-[#EEF5F2]">LOFI CITADEL</p>
                <p className="text-[10px] font-medium text-[#2DD4BF]">AEGIS v2 · Sui Live</p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="text-[#8FB2B4] hover:text-[#EEF5F2] lg:hidden"
              aria-label="Close navigation menu"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Grouped Navigation */}
          <nav aria-label="Citadel Districts" className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
            {NAV_GROUPS.map((group) => (
              <div key={group}>
                <p className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#5E868A]">
                  {group}
                </p>
                <div className="space-y-0.5">
                  {NAV_ITEMS.filter((n) => n.group === group).map((item) => {
                    const Icon = item.icon;
                    const active = district === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => selectDistrict(item.id)}
                        aria-label={item.label}
                        aria-current={active ? 'page' : undefined}
                        className={`relative flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] font-medium transition ${
                          active
                            ? 'bg-gradient-to-r from-[#B6F92B]/15 via-[#103840]/90 to-transparent text-[#EEF5F2]'
                            : 'text-[#8FB2B4] hover:bg-[#0D2C34] hover:text-[#EEF5F2]'
                        }`}
                      >
                        {active && (
                          <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-full bg-[#B6F92B] shadow-[0_0_10px_rgba(182,249,43,0.65)]" />
                        )}
                        <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#B6F92B]' : 'text-[#5E868A]'}`} />
                        <span className="truncate">{item.label}</span>
                        {item.id === 'shield' && (
                          <span className="ml-auto rounded-full bg-[#B6F92B]/18 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wider text-[#B6F92B]">
                            v2
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>

          {/* Bottom Sidebar Footer */}
          <div className="space-y-1.5 border-t border-[#16424B] p-3">
            <button
              type="button"
              onClick={() => setMissionHubOpen(true)}
              className="flex w-full items-center justify-between rounded-xl border border-[#16424B] bg-[#0B272E] px-3 py-2 text-xs font-medium text-[#EEF5F2] transition hover:border-[#B6F92B]/45"
            >
              <span className="inline-flex items-center gap-2">
                <Trophy className="h-3.5 w-3.5 text-[#B6F92B]" />
                Missions
              </span>
              <span className="tabular-mono text-[10px] font-semibold text-[#B6F92B]">
                L{missionLevel.level} · {missionProfile.completedMissionIds.length}/7
              </span>
            </button>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const next = !muted;
                  setMuted(next);
                  acousticDirector.setMuted(next);
                }}
                aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#16424B] bg-[#06191F] py-1.5 text-[11px] text-[#8FB2B4] hover:text-[#EEF5F2]"
              >
                {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5 text-[#2DD4BF]" />}
                <span>{muted ? 'Muted' : 'Audio'}</span>
              </button>
              <button
                type="button"
                onClick={() => setMixerOpen(!mixerOpen)}
                aria-label="Open audio mixer"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#16424B] bg-[#06191F] text-[#8FB2B4] hover:text-[#EEF5F2]"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setCopilotOpen(!copilotOpen)}
                aria-label="Toggle AI Copilot"
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#B6F92B]/35 bg-[#123821] px-2.5 text-[11px] font-semibold text-[#B6F92B] transition hover:bg-[#194A2C]"
              >
                <Bot className="h-3.5 w-3.5" />
                <span>AI</span>
              </button>
            </div>
          </div>
        </aside>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Clean Solid Top Header */}
        {!cinemaMode && (
          <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-[#16424B] bg-[#071E24]/92 px-4 backdrop-blur-md sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#16424B] bg-[#0B272E] text-[#EEF5F2] lg:hidden"
                aria-label="Open navigation menu"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="min-w-0">
                <h1 className="truncate text-[15px] font-semibold tracking-tight text-[#EEF5F2] sm:text-base">
                  {activeMeta.label}
                </h1>
                <p className="hidden truncate text-[11px] text-[#8FB2B4] sm:block">{activeMeta.desc}</p>
              </div>
              {circuitBreakerPaused && (
                <button
                  type="button"
                  onClick={() => setDistrict('ops')}
                  className="tabular-mono rounded-full border border-[#682439] bg-[#2B111A] px-2.5 py-0.5 text-[10px] font-semibold text-[#FB7185]"
                >
                  PAUSED
                </button>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <SquadLivePill />
              <NetworkSwitchPill />
              {supports3D && (
                <button
                  type="button"
                  onClick={() => setView3D((v) => !v)}
                  className={`hidden h-8 items-center gap-1.5 rounded-full border px-3 text-[11px] font-medium transition sm:inline-flex ${
                    view3D
                      ? 'border-[#B6F92B]/60 bg-[#123A24] text-[#B6F92B]'
                      : 'border-[#16424B] bg-[#0B272E] text-[#8FB2B4] hover:border-[#235E6B] hover:text-[#EEF5F2]'
                  }`}
                >
                  <Box className="h-3.5 w-3.5" />
                  <span>{view3D ? 'Close 3D' : '3D View'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setCommandOpen(true)}
                className="hidden h-8 items-center gap-1.5 rounded-full border border-[#16424B] bg-[#0B272E] px-3 text-[11px] text-[#8FB2B4] transition hover:border-[#235E6B] hover:text-[#EEF5F2] xl:inline-flex"
              >
                <Command className="h-3.5 w-3.5 text-[#B6F92B]" />
                <span>Search</span>
                <kbd className="tabular-mono rounded border border-[#16424B] bg-[#06191F] px-1 text-[9px] text-[#8FB2B4]">⌘K</kbd>
              </button>
              <div className="hidden md:block">
                <ModeSwitch
                  mode={mode}
                  onChange={setMode}
                  simpleLabel={translate(locale, 'mode.simple')}
                  proLabel={translate(locale, 'mode.pro')}
                />
              </div>
              <LocaleSwitch locale={locale} onChange={setLocale} />
              <button
                type="button"
                onClick={() => setWalletModalOpen(true)}
                className="gold-cta inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[11px] font-semibold transition"
              >
                <Wallet className="h-3.5 w-3.5" />
                <span className="max-w-[84px] truncate sm:max-w-none">
                  {walletConnected ? (connectedWalletName ?? persona.suins) : 'Guest'}
                </span>
              </button>
            </div>
          </header>
        )}

        {/* Active Page Canvas */}
        <main className="citadel-atmosphere relative flex-1 overflow-hidden">
          {/* Optional On-Demand WebGL2 3D Background (never blocks initial load!) */}
          {view3D && supports3D && (
            <div className="absolute inset-0 z-0">
              <React.Suspense fallback={<div className="flex h-full items-center justify-center text-xs text-[#8FB2B4]">Loading 3D scene…</div>}>
                <CitadelCanvas />
              </React.Suspense>
            </div>
          )}
          <div id="citadel-callouts" className="pointer-events-none absolute inset-0 z-10 overflow-hidden" />

          {/* Flagship Full-Bleed Yeti Runway Carousel */}
          {district === 'vault' ? (
            <div className="h-full w-full overflow-hidden">
              <React.Suspense fallback={<div className="p-8"><PanelFallback /></div>}>
                <YetiRunwayModule />
              </React.Suspense>
            </div>
          ) : view3D && supports3D ? (
            /* Floating side panel when user explicitly enables 3D View */
            !cinemaMode && (
              <div className="pointer-events-none relative z-20 flex h-full items-start justify-start overflow-hidden p-4">
                <div className="ambrel-scope pointer-events-auto max-h-[calc(100vh-110px)] overflow-y-auto pr-1">
                  <React.Suspense fallback={<PanelFallback />}>
                    {district === 'sanctuary' && (
                      <div className="w-[380px] rounded-xl border border-[#16424B] bg-[#0B272E]/95 p-4 backdrop-blur-md">
                        <h3 className="text-sm font-semibold text-[#EEF5F2]">3D Sanctuary View</h3>
                        <p className="mt-1 text-xs text-[#8FB2B4]">Orbit the fortress with mouse drag. Close 3D to return to the fast Overview dashboard.</p>
                        <button type="button" onClick={() => setView3D(false)} className="gold-cta mt-3 w-full rounded-lg py-2 text-xs font-semibold">
                          Back to Dashboard
                        </button>
                      </div>
                    )}
                    {district === 'squad' && <YetiSquadPanel onOpen3D={() => setView3D(false)} />}
                    {district === 'walrus' && <WalrusArchivePanel />}
                    {district === 'deepbook' && <DeepBookPanel />}
                    {district === 'shield' && <YetiShieldPanel />}
                    {district === 'wellspring' && <WellspringPanel />}
                    {district === 'flurry' && <FlurryStudioPanel />}
                    {district === 'trials' && <GlacialTrialsPanel />}
                  </React.Suspense>
                </div>
              </div>
            )
          ) : (
            /* Clean, Zero-Lag Scrollable Executive Workspace */
            <div className="ambrel-scope h-full w-full overflow-y-auto px-4 py-6 sm:px-7 sm:py-6">
              <React.Suspense fallback={<PanelFallback />}>
                {district === 'sanctuary' && <SanctuaryOverview onOpen3D={() => setView3D(true)} />}
                {district === 'squad' && <YetiSquadPanel onOpen3D={() => setView3D(true)} />}
                {district === 'walrus' && (
                  <div className="mx-auto max-w-[1060px]"><WalrusArchivePanel /></div>
                )}
                {district === 'deepbook' && (
                  <div className="mx-auto max-w-[1060px]"><DeepBookPanel /></div>
                )}
                {district === 'shield' && (
                  <div className="mx-auto max-w-[1080px]"><YetiShieldPanel /></div>
                )}
                {district === 'wellspring' && (
                  <div className="mx-auto max-w-[1060px]"><WellspringPanel /></div>
                )}
                {district === 'flurry' && (
                  <div className="mx-auto max-w-[1060px]">
                    <div className="mb-4 flex items-center justify-between rounded-xl border border-[#16424B] bg-[#0B272E] px-4 py-3">
                      <p className="text-xs text-[#8FB2B4]">Enable 3D View to stage and capture live WebGL portraits.</p>
                      <button type="button" onClick={() => setView3D(true)} className="gold-cta rounded-lg px-3 py-1.5 text-xs font-semibold">
                        Open 3D Stage
                      </button>
                    </div>
                    <FlurryStudioPanel />
                  </div>
                )}
                {district === 'trials' && (
                  <div className="mx-auto max-w-[1060px]"><GlacialTrialsPanel /></div>
                )}
                {district === 'sdk' && (
                  <div className="mx-auto max-w-[1060px]"><SdkHubPanel /></div>
                )}
                {district === 'ops' && (
                  <div className="mx-auto max-w-[1060px]"><OpsConsolePanel /></div>
                )}
              </React.Suspense>
            </div>
          )}
        </main>
      </div>

      {/* Global Overlays */}
      <div className="ambrel-scope">
        <MissionHubDrawer />
      </div>
      {!cinemaMode && copilotOpen && (
        <React.Suspense fallback={null}>
          <div className="ambrel-scope">
            <CopilotDock />
          </div>
        </React.Suspense>
      )}
      {!cinemaMode && <AudioMixerPopover />}
      <ShortcutsModal />
      <WalletConnectModal open={walletModalOpen} onClose={() => setWalletModalOpen(false)} />
      <CinemaRestorePill />
      <CommandPalette
        open={commandOpen}
        items={commands}
        placeholder={translate(locale, 'command.placeholder')}
        emptyLabel={translate(locale, 'command.empty')}
        onClose={() => setCommandOpen(false)}
      />
      <TxDryRunDrawer
        receipt={dryRunReceipt}
        onClose={() => setDryRunReceipt(null)}
        onConfirm={() => {
          pushToast({
            tone: 'success',
            title: 'Simulation Approved',
            message: 'Ready for non-custodial wallet signature on Sui.',
          });
        }}
      />
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
};
