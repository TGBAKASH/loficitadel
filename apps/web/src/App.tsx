import React from 'react';
import {
  Activity,
  BarChart3,
  Bot,
  Box,
  Camera,
  Code2,
  Crown,
  Database,
  Globe,
  Grid2x2,
  Keyboard,
  LayoutDashboard,
  Menu,
  Moon,
  Radio,
  Search,
  Settings2,
  Shield,
  SlidersHorizontal,
  Sun,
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
  ModeSwitch,
  ToastStack,
  TxDryRunDrawer,
  type CommandItem,
} from './design-system';
import { acousticDirector } from './engine';
import { LOCALE_META, translate } from './i18n';
import { probeBackendHealth } from './lib/apiClient';
import { useCitadelStore } from './stores/useCitadelStore';
import { useMissionStore } from './stores/useMissionStore';
import { BootSplashController } from './components/BootSplash';
import { AmbientBackdrop } from './components/AmbientBackdrop';
import { SanctuaryOverview } from './modules/sanctuary/SanctuaryModule';
import { MissionHubDrawer } from './modules/missions/MissionHubDrawer';
import {
  AudioMixerPopover,
  CinemaRestorePill,
  NetworkSwitchPill,
  ShortcutsModal,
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
  <div className="glass-deck mx-auto w-full max-w-md p-6 text-xs" style={{ color: 'var(--text-secondary)' }}>
    <div className="mb-2 h-2.5 w-24 rounded-full" style={{ background: 'var(--glass-border)' }} />
    <div className="mb-3 h-4 w-48 rounded-full" style={{ background: 'var(--glass-border)' }} />
    <div className="h-16 w-full rounded-xl" style={{ background: 'var(--glass-inset)' }} />
  </div>
);

interface NavEntry {
  id: CitadelDistrictId;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
  group: 'Primary' | 'Ecosystem' | 'Studio' | 'Developer';
  shortcut: string;
  primary?: boolean;
  matchesDistricts?: readonly CitadelDistrictId[];
}

const NAV_ITEMS: NavEntry[] = [
  { id: 'sanctuary', label: 'Overview', desc: 'Cinematic glass home & inspect launcher', icon: LayoutDashboard, group: 'Primary', shortcut: '1', primary: true },
  { id: 'squad', label: 'Agents', desc: 'AI Squad, Yeti Tribunal & Yeti Runway', icon: Radio, group: 'Primary', shortcut: '2', primary: true, matchesDistricts: ['squad', 'vault'] },
  { id: 'shield', label: 'Security', desc: 'Incinerator, Guardrail Vault & Deep Scan', icon: Shield, group: 'Primary', shortcut: '6', primary: true },
  { id: 'deepbook', label: 'Markets', desc: 'Multi-DEX router & DeepBook V3', icon: BarChart3, group: 'Ecosystem', shortcut: '5', primary: true },
  { id: 'walrus', label: 'Archive', desc: 'Walrus blobs & SHA-256 proofs', icon: Database, group: 'Ecosystem', shortcut: '3' },
  { id: 'wellspring', label: 'Impact', desc: 'Clean water boreholes & ledger', icon: Globe, group: 'Ecosystem', shortcut: '7' },
  { id: 'flurry', label: 'Creative Studio', desc: 'Lighting stage & portrait export', icon: Camera, group: 'Studio', shortcut: '8' },
  { id: 'trials', label: 'Arena', desc: 'Commit-reveal Yeti boss duels', icon: Swords, group: 'Studio', shortcut: '9' },
  { id: 'sdk', label: 'SDK Hub', desc: 'Developer snippets & API docs', icon: Code2, group: 'Developer', shortcut: '0' },
  { id: 'ops', label: 'Operations', desc: 'Telemetry, isolation & circuit breaker', icon: Activity, group: 'Developer', shortcut: '-' },
];

const PRIMARY_NAV = NAV_ITEMS.filter((n) => n.primary);
const SECONDARY_NAV = NAV_ITEMS.filter((n) => !n.primary);
const THEME_STORAGE_KEY = 'lofi-citadel-theme';

export const App: React.FC = () => {
  const district = useCitadelStore((s) => s.activeDistrict);
  const setDistrict = useCitadelStore((s) => s.setDistrict);
  const setShieldTab = useCitadelStore((s) => s.setShieldTab);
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
  const toasts = useCitadelStore((s) => s.toasts);
  const dismissToast = useCitadelStore((s) => s.dismissToast);
  const pushToast = useCitadelStore((s) => s.pushToast);

  const [theme, setTheme] = React.useState<'dark' | 'light'>(() => {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // ignore storage errors
    }
    return 'dark';
  });
  const [walletModalOpen, setWalletModalOpen] = React.useState(false);
  const [moreOpen, setMoreOpen] = React.useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [prefsOpen, setPrefsOpen] = React.useState(false);
  const [view3D, setView3D] = React.useState(false);

  // Spring-gliding active nav pill (Astra 6.3: offsetLeft/offsetWidth + ResizeObserver)
  const navContainerRef = React.useRef<HTMLElement>(null);
  const navBtnRefs = React.useRef<Record<string, HTMLButtonElement | null>>({});
  const [pillStyle, setPillStyle] = React.useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });
  const activeNavKey = PRIMARY_NAV.find(
    (n) => n.id === district || n.matchesDistricts?.includes(district),
  )?.id ?? 'explore';

  React.useLayoutEffect(() => {
    const measure = () => {
      const container = navContainerRef.current;
      const btn = navBtnRefs.current[activeNavKey];
      if (!container || !btn) return;
      setPillStyle((prev) => ({
        left: btn.offsetLeft,
        width: btn.offsetWidth,
        ready: prev.ready || btn.offsetWidth > 0,
      }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (navContainerRef.current) ro.observe(navContainerRef.current);
    return () => ro.disconnect();
  }, [activeNavKey]);

  const handleMainScroll = React.useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const norm = Math.min(1, e.currentTarget.scrollTop / 180);
    document.documentElement.style.setProperty('--sy', norm.toFixed(3));
  }, []);

  React.useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0B0D10' : '#F7F4EC');
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));

  const supports3D = district !== 'vault' && district !== 'sdk' && district !== 'ops';
  const secondaryActive = SECONDARY_NAV.some((n) => n.id === district);

  React.useEffect(() => {
    if (readInitialScanParam()) setDistrict('shield');
  }, [setDistrict]);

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
        setMoreOpen(false);
        setMobileMenuOpen(false);
        setPrefsOpen(false);
        if (cinemaMode) setCinemaMode(false);
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;

      const lower = e.key.toLowerCase();
      if (e.key === '4') { setDistrict('vault'); return; }
      const navMatch = NAV_ITEMS.find((n) => n.shortcut === e.key);
      if (navMatch) { setDistrict(navMatch.id); return; }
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
  }, [commandOpen, shortcutsOpen, cinemaMode, mode, muted, setCommandOpen, setShortcutsOpen, setMixerOpen, setCinemaMode, setMode, setMuted, setDistrict]);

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
      { id: 'nav-runway', label: 'Yeti Runway (3D Look Carousel)', category: 'Agents', hint: '[4]', district: 'vault', action: () => setDistrict('vault') },
      { id: 'nav-incinerator', label: 'Incinerator (Reclaim SUI Rent)', category: 'Security', district: 'shield', action: () => { setShieldTab('cleaner'); setDistrict('shield'); } },
      { id: 'nav-guardrail', label: 'Guardrail Vault (Testnet Policy)', category: 'Security', district: 'shield', action: () => { setShieldTab('vault'); setDistrict('shield'); } },
      { id: 'cmd-theme', label: theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode', category: 'Appearance', action: toggleTheme },
      { id: 'cmd-toggle-3d', label: view3D ? 'Close 3D World View' : 'Launch Interactive 3D World', category: 'View', action: () => setView3D((v) => !v) },
      { id: 'cmd-copilot', label: 'Toggle AI Copilot Dock', category: 'Assistant', action: () => setCopilotOpen(!copilotOpen) },
      { id: 'cmd-missions', label: 'Open Mission Command Center', category: 'Progress', action: () => setMissionHubOpen(true) },
    ],
    [view3D, copilotOpen, theme, setDistrict, setShieldTab, setCopilotOpen, setMissionHubOpen],
  );

  const selectDistrict = (id: CitadelDistrictId) => {
    setDistrict(id);
    setView3D(id === 'squad');
    setMoreOpen(false);
    setMobileMenuOpen(false);
  };

  return (
    <div className="citadel-atmosphere relative flex h-screen w-screen flex-col overflow-hidden" style={{ color: 'var(--text-primary)' }}>
      <AmbientBackdrop />
      <BootSplashController />

      {/* Top 56px Floating Cinematic Glass Utility Rail (NO heavy sidebar!) */}
      {!cinemaMode && (
        <header className="glass-rail relative z-40 flex h-14 shrink-0 items-center justify-between gap-3 px-4 sm:px-6">
          {/* Left: Brand */}
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="btn-secondary inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => selectDistrict('sanctuary')}
              className="flex min-w-0 items-center gap-2.5 text-left transition hover:opacity-85"
              aria-label="LOFI CITADEL"
            >
              <img
                src="/logo-1024.png"
                alt="LOFI CITADEL"
                className="h-7 w-7 shrink-0 rounded-lg object-cover"
                style={{ boxShadow: '0 4px 14px rgba(0,0,0,0.28)' }}
              />
              <span className="display-heading hidden truncate text-[15px] font-semibold tracking-tight sm:inline" style={{ color: 'var(--text-primary)' }}>
                LOFI CITADEL
              </span>
            </button>
            {circuitBreakerPaused && (
              <button
                type="button"
                onClick={() => selectDistrict('ops')}
                className="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                style={{ background: 'rgba(255,107,107,0.16)', color: 'var(--danger)' }}
              >
                Paused
              </button>
            )}
          </div>

          {/* Center: Spring-Gliding Pill Navigation (desktop) */}
          <nav
            ref={navContainerRef}
            aria-label="Citadel Districts"
            className="relative hidden items-center gap-1 rounded-full p-1 lg:flex"
            style={{ background: 'var(--glass-inset)', border: '1px solid var(--glass-border)' }}
          >
            {pillStyle.width > 0 && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute bottom-1 top-1 left-0 rounded-full"
                style={{
                  transform: `translate3d(${pillStyle.left}px, 0, 0)`,
                  width: `${pillStyle.width}px`,
                  background: 'var(--glass-bg-strong)',
                  boxShadow: 'inset 0 1px 0 var(--glass-specular), 0 4px 14px rgba(0,0,0,0.16)',
                  transition: pillStyle.ready
                    ? 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1), width 420ms cubic-bezier(0.22, 1, 0.36, 1)'
                    : 'none',
                  willChange: 'transform, width',
                }}
              />
            )}
            {PRIMARY_NAV.map((item) => {
              const active = district === item.id || Boolean(item.matchesDistricts?.includes(district));
              return (
                <button
                  key={item.id}
                  ref={(el) => { navBtnRefs.current[item.id] = el; }}
                  type="button"
                  onClick={() => selectDistrict(item.id)}
                  aria-label={item.label}
                  aria-current={active ? 'page' : undefined}
                  className="relative z-10 rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors duration-200"
                  style={{ color: active ? 'var(--text-primary)' : 'var(--text-secondary)' }}
                >
                  {item.label}
                </button>
              );
            })}

            {/* More Dropdown for Archive / Impact / Studio / Arena / SDK / Ops */}
            <div className="relative z-10">
              <button
                ref={(el) => { navBtnRefs.current['explore'] = el; }}
                type="button"
                onClick={() => { setMoreOpen((v) => !v); setPrefsOpen(false); }}
                aria-label="More workspaces"
                aria-expanded={moreOpen}
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors duration-200"
                style={{ color: secondaryActive || moreOpen ? 'var(--text-primary)' : 'var(--text-secondary)' }}
              >
                <Grid2x2 className="h-3.5 w-3.5" />
                <span>Explore</span>
              </button>

              {moreOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setMoreOpen(false)} aria-hidden="true" />
                  <div className="frost-panel-elevated animate-citadel-in absolute right-0 top-11 z-50 w-72 p-2">
                    {SECONDARY_NAV.map((item) => {
                      const Icon = item.icon;
                      const active = district === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => selectDistrict(item.id)}
                          aria-label={item.label}
                          className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition hover:opacity-100"
                          style={{
                            background: active ? 'var(--accent-soft)' : 'transparent',
                            color: active ? 'var(--accent)' : 'var(--text-primary)',
                          }}
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          <div className="min-w-0">
                            <p className="text-[13px] font-medium">{item.label}</p>
                            <p className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>{item.desc}</p>
                          </div>
                        </button>
                      );
                    })}
                    <div className="mt-1 border-t pt-1" style={{ borderColor: 'var(--glass-border)' }}>
                      <button
                        type="button"
                        onClick={() => { setMoreOpen(false); selectDistrict('vault'); }}
                        className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-[13px] font-medium transition"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <Crown className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
                        <span>Yeti Runway (3D Lookbook)</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </nav>

          {/* Right: Quiet Utilities (Search, Network, Dark/Light Mode, Prefs, Wallet) */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              aria-label="Search commands"
              className="btn-secondary inline-flex h-9 w-9 items-center justify-center rounded-full xl:w-auto xl:gap-2 xl:px-3"
            >
              <Search className="h-3.5 w-3.5" style={{ color: 'var(--text-secondary)' }} />
              <span className="hidden text-xs xl:inline" style={{ color: 'var(--text-secondary)' }}>Search</span>
              <kbd className="tabular-mono hidden text-[10px] xl:inline" style={{ color: 'var(--text-muted)' }}>⌘K</kbd>
            </button>

            <NetworkSwitchPill />

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
              className="btn-secondary inline-flex h-9 w-9 items-center justify-center rounded-full"
            >
              {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => { setPrefsOpen((v) => !v); setMoreOpen(false); }}
                aria-label="Workspace preferences"
                aria-expanded={prefsOpen}
                className="btn-secondary inline-flex h-9 w-9 items-center justify-center rounded-full"
              >
                <Settings2 className="h-3.5 w-3.5" />
              </button>
              {prefsOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setPrefsOpen(false)} aria-hidden="true" />
                  <div className="frost-panel-elevated animate-citadel-in absolute right-0 top-11 z-50 w-64 space-y-3 p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>Mode</span>
                      <ModeSwitch
                        mode={mode}
                        onChange={setMode}
                        simpleLabel={translate(locale, 'mode.simple')}
                        proLabel={translate(locale, 'mode.pro')}
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>Language</span>
                      <div className="flex gap-1">
                        {(['en', 'es', 'zh', 'ko'] as const).map((code) => (
                          <button
                            key={code}
                            type="button"
                            onClick={() => setLocale(code)}
                            title={LOCALE_META[code].nativeLabel}
                            className="tabular-mono rounded-full px-2 py-0.5 text-[10px] uppercase transition"
                            style={
                              locale === code
                                ? { background: 'var(--accent)', color: 'var(--accent-ink)' }
                                : { color: 'var(--text-muted)' }
                            }
                          >
                            {code}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-0.5 border-t pt-2" style={{ borderColor: 'var(--glass-border)' }}>
                      {supports3D && (
                        <button type="button" onClick={() => { setView3D((v) => !v); setPrefsOpen(false); }} className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs transition hover:bg-white/10">
                          <span className="inline-flex items-center gap-2"><Box className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} /> 3D World</span>
                          <span style={{ color: 'var(--text-muted)' }}>{view3D ? 'On' : 'Off'}</span>
                        </button>
                      )}
                      <button type="button" onClick={() => { setMissionHubOpen(true); setPrefsOpen(false); }} className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs transition hover:bg-white/10">
                        <span className="inline-flex items-center gap-2"><Trophy className="h-3.5 w-3.5" style={{ color: 'var(--warn)' }} /> Missions</span>
                        <span className="tabular-mono" style={{ color: 'var(--text-muted)' }}>{missionProfile.completedMissionIds.length}/7</span>
                      </button>
                      <button type="button" onClick={() => { const next = !muted; setMuted(next); acousticDirector.setMuted(next); }} className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs transition hover:bg-white/10">
                        <span className="inline-flex items-center gap-2">{muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" style={{ color: 'var(--ok)' }} />} Audio</span>
                        <span style={{ color: 'var(--text-muted)' }}>{muted ? 'Muted' : 'Live'}</span>
                      </button>
                      <button type="button" onClick={() => { setMixerOpen(!mixerOpen); setPrefsOpen(false); }} className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs transition hover:bg-white/10">
                        <SlidersHorizontal className="h-3.5 w-3.5" /> Audio Mixer
                      </button>
                      <button type="button" onClick={() => { setCopilotOpen(!copilotOpen); setPrefsOpen(false); }} className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs transition hover:bg-white/10">
                        <span className="inline-flex items-center gap-2"><Bot className="h-3.5 w-3.5" /> AI Copilot</span>
                        <span style={{ color: 'var(--text-muted)' }}>{copilotOpen ? 'Open' : 'Closed'}</span>
                      </button>
                      <button type="button" onClick={() => { setShortcutsOpen(true); setPrefsOpen(false); }} className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs transition hover:bg-white/10">
                        <span className="inline-flex items-center gap-2"><Keyboard className="h-3.5 w-3.5" /> Shortcuts</span>
                        <kbd className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>?</kbd>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setWalletModalOpen(true)}
              aria-label={walletConnected ? (connectedWalletName ?? persona.suins) : 'Guest wallet menu'}
              className="btn-primary inline-flex h-9 w-9 items-center justify-center gap-1.5 rounded-full text-xs font-semibold sm:w-auto sm:px-4"
            >
              <Wallet className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden max-w-[110px] truncate sm:inline">
                {walletConnected ? (connectedWalletName ?? persona.suins) : 'Connect'}
              </span>
            </button>
          </div>
        </header>
      )}

      {/* Mobile Glass Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setMobileMenuOpen(false)} aria-hidden="true" />
          <aside className="frost-panel-elevated animate-citadel-in relative z-10 flex h-full w-[280px] flex-col rounded-none rounded-r-3xl p-4">
            <div className="mb-4 flex items-center justify-between px-1">
              <span className="display-heading text-sm font-semibold tracking-[0.06em]">LOFI CITADEL</span>
              <button type="button" onClick={() => setMobileMenuOpen(false)} aria-label="Close navigation menu" className="btn-ghost rounded-full p-1.5">
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav aria-label="Mobile navigation" className="flex-1 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = district === item.id || Boolean(item.matchesDistricts?.includes(district));
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectDistrict(item.id)}
                    aria-label={item.label}
                    className="flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left text-sm font-medium transition"
                    style={
                      active
                        ? { background: 'var(--accent-soft)', color: 'var(--accent)' }
                        : { color: 'var(--text-secondary)' }
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="mt-3 flex items-center justify-between border-t pt-3" style={{ borderColor: 'var(--glass-border)' }}>
              <button type="button" onClick={() => { setMobileMenuOpen(false); setMissionHubOpen(true); }} className="inline-flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                <Trophy className="h-3.5 w-3.5" style={{ color: 'var(--warn)' }} /> Missions {missionProfile.completedMissionIds.length}/7
              </button>
              <button type="button" onClick={toggleTheme} className="btn-secondary rounded-full px-3 py-1 text-xs font-medium">
                {theme === 'dark' ? 'Light' : 'Dark'}
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Contextual Glass Sub-Nav when inside Agents / Yeti Runway */}
      {!cinemaMode && (district === 'squad' || district === 'vault') && (
        <div className="glass-rail flex h-11 shrink-0 items-center justify-center gap-1 px-4">
          <button
            type="button"
            onClick={() => { setDistrict('squad'); setView3D(true); }}
            className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-medium transition"
            style={
              district === 'squad'
                ? { background: 'var(--accent-soft)', color: 'var(--accent)' }
                : { color: 'var(--text-secondary)' }
            }
          >
            <Radio className="h-3.5 w-3.5" /> AI Squad
          </button>
          <button
            type="button"
            onClick={() => setDistrict('vault')}
            className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-medium transition"
            style={
              district === 'vault'
                ? { background: 'var(--accent-soft)', color: 'var(--accent)' }
                : { color: 'var(--text-secondary)' }
            }
          >
            <Crown className="h-3.5 w-3.5" /> Yeti Runway
          </button>
          <button
            type="button"
            onClick={() => setMissionHubOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-medium transition"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Trophy className="h-3.5 w-3.5" /> Missions ({missionProfile.completedMissionIds.length}/7)
          </button>
        </div>
      )}

      {/* Main Content Stage */}
      <main className="relative z-10 flex-1 overflow-hidden">
        {view3D && supports3D && (
          <div className="absolute inset-0 z-0">
            <React.Suspense fallback={<div className="flex h-full items-center justify-center text-xs" style={{ color: 'var(--text-secondary)' }}>Loading 3D world…</div>}>
              <CitadelCanvas />
            </React.Suspense>
          </div>
        )}
        <div id="citadel-callouts" className="pointer-events-none absolute inset-0 z-10 overflow-hidden" />

        {district === 'vault' ? (
          <div className="glass-scope h-full w-full overflow-hidden">
            <React.Suspense fallback={<div className="p-8"><PanelFallback /></div>}>
              <YetiRunwayModule />
            </React.Suspense>
          </div>
        ) : district === 'squad' && view3D && supports3D ? (
          !cinemaMode && (
            <div className="glass-scope pointer-events-none absolute inset-0 z-20 overflow-hidden">
              <React.Suspense fallback={<PanelFallback />}>
                <YetiSquadPanel is3DOverlay onOpen3D={() => setView3D(false)} />
              </React.Suspense>
            </div>
          )
        ) : view3D && supports3D ? (
          !cinemaMode && (
            <div className="pointer-events-none relative z-20 flex h-full items-start justify-start overflow-hidden p-4 sm:p-6">
              <div className="glass-scope pointer-events-auto max-h-[calc(100vh-110px)] overflow-y-auto pr-1">
                <React.Suspense fallback={<PanelFallback />}>
                  {district === 'sanctuary' && (
                    <div className="glass-deck w-[340px] p-5">
                      <h3 className="display-heading text-base font-semibold">3D Glacier View</h3>
                      <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>Drag to orbit the fortress. Close 3D to return to the glass command deck.</p>
                      <button type="button" onClick={() => setView3D(false)} className="btn-primary mt-4 w-full rounded-full py-2.5 text-xs font-semibold">
                        Back to Overview
                      </button>
                    </div>
                  )}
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
          <div key={district} onScroll={handleMainScroll} className="page-enter h-full w-full overflow-y-auto px-4 py-6 sm:px-8 sm:py-8">
            <React.Suspense fallback={<PanelFallback />}>
              {district === 'sanctuary' ? (
                <SanctuaryOverview onOpen3D={() => setView3D(true)} />
              ) : (
                <div className="glass-scope">
                  {district === 'squad' && <YetiSquadPanel onOpen3D={() => setView3D(true)} />}
                  {district === 'walrus' && <div className="mx-auto max-w-[1060px]"><WalrusArchivePanel /></div>}
                  {district === 'deepbook' && <div className="mx-auto max-w-[1060px]"><DeepBookPanel /></div>}
                  {district === 'shield' && <div className="mx-auto max-w-[1080px]"><YetiShieldPanel /></div>}
                  {district === 'wellspring' && <div className="mx-auto max-w-[1060px]"><WellspringPanel /></div>}
                  {district === 'flurry' && (
                    <div className="mx-auto max-w-[1060px]">
                      <div className="glass-deck mb-5 flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                        <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Open the 3D stage to light and capture live WebGL Yeti portraits.</p>
                        <div className="flex shrink-0 items-center gap-2">
                          <button type="button" onClick={() => setDistrict('vault')} className="btn-secondary rounded-full px-4 py-2 text-xs font-medium">Yeti Runway</button>
                          <button type="button" onClick={() => setView3D(true)} className="btn-primary rounded-full px-4 py-2 text-xs font-semibold">Open 3D Stage</button>
                        </div>
                      </div>
                      <FlurryStudioPanel />
                    </div>
                  )}
                  {district === 'trials' && <div className="mx-auto max-w-[1060px]"><GlacialTrialsPanel /></div>}
                  {district === 'sdk' && <div className="mx-auto max-w-[1060px]"><SdkHubPanel /></div>}
                  {district === 'ops' && <div className="mx-auto max-w-[1060px]"><OpsConsolePanel /></div>}
                </div>
              )}
            </React.Suspense>
          </div>
        )}
      </main>

      <div className="glass-scope">
        <MissionHubDrawer />
        {!cinemaMode && copilotOpen && <React.Suspense fallback={null}><CopilotDock /></React.Suspense>}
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
    </div>
  );
};
