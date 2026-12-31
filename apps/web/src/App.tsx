import React from 'react';
import {
  Activity,
  BarChart3,
  Bot,
  Box,
  Code2,
  Database,
  Globe,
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
  Volume2,
  VolumeX,
  Wallet,
  X,
} from 'lucide-react';
import type { CitadelDistrictId } from '@lofi-citadel/shared-types';
import {
  CommandPalette,
  ModeSwitch,
  SlidingTabs,
  ToastStack,
  TxDryRunDrawer,
  type CommandItem,
} from './design-system';
import { acousticDirector } from './engine';
import { LOCALE_META, translate } from './i18n';
import { probeBackendHealth } from './lib/apiClient';
import { scanWalletRebatesDirect } from './lib/liveDataClient';
import { useCitadelStore } from './stores/useCitadelStore';
import { BootSplashController } from './components/BootSplash';
import { AmbientBackdrop } from './components/AmbientBackdrop';
import { IglooScrollBackdrop } from './components/IglooScrollBackdrop';
import { ElevationRuler } from './components/ElevationRuler';
import { Overview3DHud } from './components/Overview3DHud';
import { SanctuaryOverview } from './modules/sanctuary/SanctuaryModule';
import {
  AudioMixerPopover,
  CinemaRestorePill,
  NetworkSwitchPill,
  ShortcutsModal,
  WalletConnectModal,
} from './components/GlobalOverlays';
import type { VerdictCardInput } from './components/ArcticVerdictCardModal';
const TxExecutionModal = React.lazy(() =>
  import('./components/TxExecutionModal').then((m) => ({ default: m.TxExecutionModal })),
);
const ArcticVerdictCardModal = React.lazy(() =>
  import('./components/ArcticVerdictCardModal').then((m) => ({ default: m.ArcticVerdictCardModal })),
);
import {
  ChainHeartbeatStrip,
  SplitWorkspaceContainer,
  ViewModeToggle,
  type ViewSurfaceMode,
} from './components/WorkspaceShell';
import {
  parseRouteFromLocation,
  pushAppRoute,
  syncDepthFromPopState,
} from './lib/router';
import { attachScrollEngine, type ScrollEngineHandle } from './lib/scrollEngine';

const CitadelCanvas = React.lazy(() =>
  import('./components/CitadelCanvas').then((m) => ({ default: m.CitadelCanvas })),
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
const SdkHubPanel = React.lazy(() =>
  import('./modules/sdk/SdkHubModule').then((m) => ({ default: m.SdkHubPanel })),
);
const OpsConsolePanel = React.lazy(() =>
  import('./modules/ops/OpsConsoleModule').then((m) => ({ default: m.OpsConsolePanel })),
);
const InfoGlossaryPanel = React.lazy(() =>
  import('./modules/info/InfoGlossaryModule').then((m) => ({ default: m.InfoGlossaryPanel })),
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

class RouteErrorBoundary extends React.Component<
  { resetKey: string; children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { resetKey: string; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(err: Error) {
    return { hasError: true, message: err?.message || 'Unexpected rendering error' };
  }

  override componentDidUpdate(prevProps: { resetKey: string }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, message: '' });
    }
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div
          className="mx-auto my-12 w-full max-w-md rounded-lg border p-6 text-center text-xs"
          style={{ borderColor: 'var(--line-strong)', background: 'var(--surface)', color: 'var(--text-primary)' }}
        >
          <p className="text-sm font-semibold">This view hit an unexpected error</p>
          <p className="mt-1.5 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="btn-primary mt-4 rounded-[4px] px-4 py-1.5 text-xs font-medium"
          >
            Reload Glacier
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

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
  { id: 'sanctuary', label: 'Home', desc: 'Live Sui tokens, memecoins & quick tools', icon: LayoutDashboard, group: 'Primary', shortcut: '1', primary: true },
  { id: 'squad', label: 'Squad', desc: 'Live multi-angle token & contract review', icon: Radio, group: 'Primary', shortcut: '2', primary: true, matchesDistricts: ['squad', 'vault'] },
  { id: 'shield', label: 'Check', desc: 'Token checker & free rent refund', icon: Shield, group: 'Primary', shortcut: '3', primary: true },
  { id: 'deepbook', label: 'Markets', desc: 'Live 8-DEX quotes & active DeepBook pools', icon: BarChart3, group: 'Ecosystem', shortcut: '4', primary: true },
  { id: 'walrus', label: 'Storage', desc: 'Saved audit proof files (Walrus)', icon: Database, group: 'Ecosystem', shortcut: '5' },
  { id: 'wellspring', label: 'Impact', desc: 'Clean water donations ledger', icon: Globe, group: 'Ecosystem', shortcut: '6' },
  { id: 'sdk', label: 'Developers', desc: 'Developer snippets & API tools', icon: Code2, group: 'Developer', shortcut: '7' },
  { id: 'ops', label: 'Status', desc: 'System health & emergency controls', icon: Activity, group: 'Developer', shortcut: '8' },
];

const PRIMARY_NAV = NAV_ITEMS.filter((n) => n.primary);
const THEME_STORAGE_KEY = 'glacier-theme-v1';

export const App: React.FC = () => {
  const district = useCitadelStore((s) => s.activeDistrict);
  const setDistrict = useCitadelStore((s) => s.setDistrict);
  const setShieldTab = useCitadelStore((s) => s.setShieldTab);
  const shieldSplitView = useCitadelStore((s) => s.shieldSplitView);
  const setShieldSplitView = useCitadelStore((s) => s.setShieldSplitView);
  const mode = useCitadelStore((s) => s.mode);
  const setMode = useCitadelStore((s) => s.setMode);
  const locale = useCitadelStore((s) => s.locale);
  const setLocale = useCitadelStore((s) => s.setLocale);
  const walletConnected = useCitadelStore((s) => s.walletConnected);
  const connectedWalletName = useCitadelStore((s) => s.connectedWalletName);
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
  const pendingTxProposal = useCitadelStore((s) => s.pendingTxProposal);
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
    return 'light';
  });
  // Option 1: Carry Home's current sky mood (Sunlit vs Twilight Dusk) smoothly onto Check/Markets
  const [carriedMood, setCarriedMood] = React.useState<'dark' | 'light' | null>(null);
  const lastHomeDuskTRef = React.useRef<number>(0);
  const prevDistrictRef = React.useRef<CitadelDistrictId>(district);
  const [walletModalOpen, setWalletModalOpen] = React.useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [prefsOpen, setPrefsOpen] = React.useState(false);
  const [surfaceMode, setSurfaceMode] = React.useState<ViewSurfaceMode>('terminal');
  const [lensSweepKey, setLensSweepKey] = React.useState<number>(0);
  const [splitRatio, setSplitRatio] = React.useState<number>(0.48);
  const [scrollZone, setScrollZone] = React.useState<number>(0);
  const [squadSubTab, setSquadSubTab] = React.useState<'chamber' | 'tribunal'>('chamber');
  const [deepLinkCard, setDeepLinkCard] = React.useState<VerdictCardInput | null>(null);
  const mainScrollRef = React.useRef<HTMLDivElement>(null);
  const scrollEngineRef = React.useRef<ScrollEngineHandle | null>(null);
  const view3D = surfaceMode !== 'terminal';
  const switchSurfaceMode = React.useCallback((next: ViewSurfaceMode) => {
    setSurfaceMode((cur) => {
      if (cur !== next) setLensSweepKey((k) => k + 1);
      return next;
    });
  }, []);
  const setView3D = React.useCallback((next: boolean | ((prev: boolean) => boolean)) => {
    setSurfaceMode((cur) => {
      const resolved = typeof next === 'function' ? next(cur !== 'terminal') : next;
      const target: ViewSurfaceMode = resolved ? 'stage' : 'terminal';
      if (cur !== target) setLensSweepKey((k) => k + 1);
      return target;
    });
  }, []);

  const isIglooAmbientPage = district === 'shield' || district === 'deepbook';
  const supports3D = district !== 'vault' && district !== 'sdk' && district !== 'ops';
  const effectiveTheme: 'dark' | 'light' = isIglooAmbientPage ? (carriedMood ?? theme) : theme;

  // Attach zero-re-render damped-spring GPU scroll driver (runs at native 60/120Hz outside React!)
  React.useEffect(() => {
    const el = mainScrollRef.current;
    if (!el || surfaceMode === 'split' || (view3D && supports3D) || district === 'vault') {
      scrollEngineRef.current?.destroy();
      scrollEngineRef.current = null;
      return;
    }
    const engine = attachScrollEngine(el, {
      isHome: district === 'sanctuary',
      isDark: effectiveTheme === 'dark',
      onZoneChange: (z) => {
        if (district === 'sanctuary') {
          lastHomeDuskTRef.current = z.duskT;
          setScrollZone(z.zoneIndex);
        }
      },
    });
    scrollEngineRef.current = engine;
    return () => {
      engine.destroy();
      if (scrollEngineRef.current === engine) scrollEngineRef.current = null;
    };
    // Re-attach cleanly when scrolling container remounts on route/view switches
  }, [district, squadSubTab, surfaceMode, view3D, supports3D, effectiveTheme]);

  React.useEffect(() => {
    const prev = prevDistrictRef.current;
    prevDistrictRef.current = district;
    // Leaving Home -> carry whatever sky the user was currently viewing into Check / Markets
    if (prev === 'sanctuary' && (district === 'shield' || district === 'deepbook')) {
      const liveDusk = scrollEngineRef.current?.getDuskT() ?? lastHomeDuskTRef.current;
      const homeLookedDark = theme === 'dark' || liveDusk >= 0.45;
      setCarriedMood(homeLookedDark ? 'dark' : 'light');
    } else if (prev === 'squad' && (district === 'shield' || district === 'deepbook')) {
      // Fix Full Report / Swap from 3D Squad Chamber: ALWAYS exit 3D stage to readable Terminal report!
      setCarriedMood('dark');
      switchSurfaceMode('terminal');
    } else if (district === 'sanctuary') {
      // Returning to Home always opens cleanly at top (0m) following the user's saved theme
      setCarriedMood(null);
      lastHomeDuskTRef.current = theme === 'dark' ? 1 : 0;
      setScrollZone(theme === 'dark' ? 3 : 0);
    }
  }, [district, theme, switchSurfaceMode]);

  React.useEffect(() => {
    // Keep DOM theme & dusk tokens synchronized immediately with zero flash
    document.documentElement.setAttribute('data-theme', effectiveTheme);
    document.documentElement.setAttribute('data-scrolled-dusk', effectiveTheme === 'dark' ? '1' : '0');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', effectiveTheme === 'dark' ? '#07101D' : '#F6F8FB');
    if (mainScrollRef.current) mainScrollRef.current.scrollTop = 0;
    scrollEngineRef.current?.reset({ isDark: effectiveTheme === 'dark', isHome: district === 'sanctuary' });
  }, [district, effectiveTheme]);

  const handleJumpElevation = React.useCallback((stopId: string) => {
    const el = document.getElementById(`elevation-${stopId}`);
    if (!el) return;
    if (scrollEngineRef.current) {
      scrollEngineRef.current.scrollToElement(el, 12, 820);
    } else {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  React.useEffect(() => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const toggleTheme = () => {
    const next: 'dark' | 'light' = effectiveTheme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    setCarriedMood(next);
    lastHomeDuskTRef.current = next === 'dark' ? 1 : 0;
  };

  // Unlock Web Audio smoothly on the user's very first interaction (Chrome autoplay rule)
  React.useEffect(() => {
    const unlock = () => {
      acousticDirector.unlockOnGesture();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock, { once: true, passive: true });
    window.addEventListener('keydown', unlock, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Hydrate initial route from real URL + wire Chrome Back / Forward (`popstate`)
  const applyParsedRoute = React.useCallback((parsed: ReturnType<typeof parseRouteFromLocation>) => {
    const st = useCitadelStore.getState();
    if (parsed.district === 'squad') {
      const sub = parsed.squadSubTab ?? 'chamber';
      setSquadSubTab(sub);
      st.setDistrict('squad');
      setSurfaceMode(sub === 'tribunal' ? 'terminal' : 'stage');
      return;
    }
    if (parsed.district === 'shield') {
      if (parsed.shieldTab === 'cleaner') {
        if (parsed.address) st.setPendingRefundAddress(parsed.address);
        st.setShieldTab('cleaner');
      } else if (parsed.shieldTab === 'firewall') {
        st.setShieldTab('firewall');
      } else {
        st.setShieldTab('deep');
        if (parsed.query) {
          useCitadelStore.setState({
            activeScanTarget: parsed.query,
            activeScanNetwork: parsed.network ?? (st.networkMode === 'testnet' ? 'testnet' : 'mainnet'),
          });
        }
        if (parsed.cardTarget) {
          const tgt = parsed.cardTarget.trim();
          const isWallet = /^0x[0-9a-fA-F]{32,64}$/.test(tgt);
          const label = isWallet
            ? `${tgt.slice(0, 6)}…${tgt.slice(-4)}`
            : (tgt.includes('::') ? tgt.split('::')[2] : tgt) ?? tgt;
          setDeepLinkCard({
            kind: isWallet ? 'wallet' : 'coin',
            network: parsed.network ?? 'mainnet',
            target: tgt,
            label,
          });
          // Hydrate real on-chain card stats in background for `/card/:target`
          const cardNet = parsed.network ?? 'mainnet';
          const hydrateAsCoinOrPkg = () => {
            void fetch('/api/edge/ai/interrogate', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ target: tgt, network: cardNet }),
            })
              .then((r) => (r.ok ? r.json() : null))
              .then((j: { verdict?: string; symbol?: string; evidenceSummary?: { liquidityUsd?: number | null; mystenBlocked?: boolean; hasActiveDenyCap?: boolean; hasMutableTreasuryCap?: boolean } } | null) => {
                if (!j) return;
                setDeepLinkCard((cur) =>
                  cur && cur.target === tgt
                    ? {
                        ...cur,
                        kind: 'coin',
                        label: j.symbol || cur.label,
                        liquidityUsd: j.evidenceSummary?.liquidityUsd ?? undefined,
                        verdict:
                          j.verdict === 'EXPLOIT_OR_RUG_VECTOR'
                            ? 'AVOID'
                            : j.verdict === 'UNVERIFIED'
                              ? 'UNVERIFIED'
                              : j.verdict === 'PRIVILEGED_CAUTION'
                                ? 'CAUTION'
                                : 'CHECKED',
                        mystenBlocked: j.evidenceSummary?.mystenBlocked,
                        hasActiveDenyCap: j.evidenceSummary?.hasActiveDenyCap,
                        hasMutableTreasuryCap: j.evidenceSummary?.hasMutableTreasuryCap,
                      }
                    : cur,
                );
              })
              .catch(() => {});
          };
          if (!isWallet) {
            hydrateAsCoinOrPkg();
          } else {
            void scanWalletRebatesDirect(tgt, cardNet, { maxPages: 6 })
              .then((res) => {
                if (!res.live || (res.report.totalObjectsSampled === 0 && (!res.report.suiTotalBalanceMist || res.report.suiTotalBalanceMist === '0'))) {
                  hydrateAsCoinOrPkg();
                  return;
                }
                setDeepLinkCard((cur) =>
                  cur && cur.target === tgt
                    ? {
                        ...cur,
                        reclaimableSui: res.report.netEstimatedRebateSui,
                        spamDodged: res.report.suspiciousJunk.length,
                        objectsCount: res.report.totalObjectsSampled,
                        verdict: res.report.suspiciousJunk.length > 0 ? 'CAUTION' : 'CHECKED',
                      }
                    : cur,
                );
              })
              .catch(() => hydrateAsCoinOrPkg());
          }
        }
      }
    } else if (parsed.district === 'deepbook') {
      if (parsed.pool) st.setPendingDeepBookPool(parsed.pool);
      if (parsed.swapCoinType) st.setPendingSwapCoinType(parsed.swapCoinType);
    }
    st.setDistrict(parsed.district);
    setSurfaceMode('terminal');
  }, []);

  React.useEffect(() => {
    const initial = parseRouteFromLocation();
    if (initial.district !== 'sanctuary' || initial.query || initial.address || initial.pool) {
      applyParsedRoute(initial);
    }
    const onPop = (e: PopStateEvent) => {
      syncDepthFromPopState(e.state);
      applyParsedRoute(parseRouteFromLocation());
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [applyParsedRoute]);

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

  // Warm-prefetch primary route chunks during browser idle so tab switches stay instant
  React.useEffect(() => {
    const prefetch = () => {
      void import('./modules/deepbook/DeepBookModule');
      void import('./modules/shield/YetiShieldModule');
      void import('./modules/squad/YetiSquadModule');
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(prefetch, { timeout: 2000 });
      return () => w.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(prefetch, 1200);
    return () => window.clearTimeout(timer);
  }, []);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key === '/') {
        e.preventDefault();
        setCopilotOpen(!copilotOpen);
        return;
      }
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
        setMobileMenuOpen(false);
        setPrefsOpen(false);
        if (cinemaMode) setCinemaMode(false);
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;

      const lower = e.key.toLowerCase();
      if (e.key === '9') { setSquadSubTab('tribunal'); setSurfaceMode('terminal'); pushAppRoute({ district: 'squad', squadSubTab: 'tribunal' }); setDistrict('squad'); return; }
      const navMatch = NAV_ITEMS.find((n) => n.shortcut === e.key);
      if (navMatch) { pushAppRoute({ district: navMatch.id }); setDistrict(navMatch.id); return; }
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
  }, [commandOpen, copilotOpen, shortcutsOpen, cinemaMode, mode, muted, setCommandOpen, setCopilotOpen, setShortcutsOpen, setMixerOpen, setCinemaMode, setMode, setMuted, setDistrict]);

  const commands: CommandItem[] = React.useMemo(
    () => [
      ...NAV_ITEMS.map((item) => ({
        id: `nav-${item.id}`,
        label: item.label,
        category: item.group,
        hint: `[${item.shortcut}]`,
        district: item.id,
        action: () => selectDistrict(item.id),
      })),
      { id: 'nav-tribunal', label: 'Policy Firewall & Exploit Check', category: 'Agents', district: 'squad', action: () => selectDistrict('squad', undefined, 'tribunal') },
      { id: 'nav-incinerator', label: 'Sui Rent Reclaimer', category: 'Security', district: 'shield', action: () => { setShieldTab('cleaner'); selectDistrict('shield', 'cleaner'); } },
      { id: 'nav-firewall', label: 'Pre-Sign Tx Firewall', category: 'Security', district: 'shield', action: () => { setShieldTab('firewall'); selectDistrict('shield'); } },
      { id: 'cmd-theme', label: effectiveTheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode', category: 'Appearance', action: toggleTheme },
      { id: 'cmd-toggle-3d', label: view3D ? 'Close 3D World View' : 'Launch Interactive 3D World', category: 'View', action: () => setView3D((v) => !v) },
      { id: 'cmd-copilot', label: 'Toggle Glacier AI', category: 'Assistant', action: () => setCopilotOpen(!copilotOpen) },
    ],
    [view3D, copilotOpen, effectiveTheme, setDistrict, setShieldTab, setCopilotOpen],
  );

  const selectDistrict = (
    id: CitadelDistrictId,
    shieldTabOverride?: 'deep' | 'cleaner' | 'firewall',
    squadSubOverride?: 'chamber' | 'tribunal',
  ) => {
    // Snapshot Home's sky darkness synchronously before district switches (prevents any 1-frame flash)
    if (district === 'sanctuary' && (id === 'shield' || id === 'deepbook')) {
      const liveDusk = scrollEngineRef.current?.getDuskT() ?? lastHomeDuskTRef.current;
      const homeLookedDark = theme === 'dark' || liveDusk >= 0.45;
      setCarriedMood(homeLookedDark ? 'dark' : 'light');
    } else if (id === 'sanctuary') {
      setCarriedMood(null);
      lastHomeDuskTRef.current = theme === 'dark' ? 1 : 0;
    }
    setDistrict(id);
    if (id === 'squad') {
      const sub = squadSubOverride ?? 'chamber';
      setSquadSubTab(sub);
      setSurfaceMode(sub === 'tribunal' ? 'terminal' : 'stage');
      setMobileMenuOpen(false);
      pushAppRoute({ district: 'squad', squadSubTab: sub });
      return;
    }
    setSurfaceMode('terminal');
    setMobileMenuOpen(false);
    pushAppRoute({ district: id, shieldTab: shieldTabOverride });
  };

  return (
    <div className="citadel-atmosphere relative flex h-dvh w-screen flex-col overflow-hidden" style={{ color: 'var(--text-primary)' }}>
      <AmbientBackdrop />
      {(district === 'sanctuary' || district === 'shield' || district === 'deepbook') && !view3D ? (
        <IglooScrollBackdrop
          variant={district === 'sanctuary' ? 'hero-scroll' : 'ambient-page'}
          isDark={effectiveTheme === 'dark'}
        />
      ) : (
        <div className="dusk-sky-layer" aria-hidden="true" />
      )}
      <BootSplashController />

      {/* Architectural Arctic Header — hairlines, serif brand wordmark, Sunlit/Dusk switch */}
      {!cinemaMode && (
        <header className="glacier-header relative z-40 flex h-14 shrink-0 items-center justify-between gap-2 px-2.5 sm:gap-4 sm:px-6 lg:px-10">
          {/* Left: Brand + Desktop Sliding Underline Navigation */}
          <div className="flex h-full min-w-0 shrink-0 items-center gap-4 lg:gap-7">
            <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="btn-secondary inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg lg:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => selectDistrict('sanctuary')}
                className="flex shrink-0 items-center gap-2 text-left transition hover:opacity-80"
                aria-label="Glacier"
              >
                <img
                  src="/glacier-mark.svg"
                  alt="Glacier"
                  className="h-6 w-6 shrink-0 object-contain"
                />
                <span className="font-editorial hidden shrink-0 whitespace-nowrap text-[22px] leading-none tracking-[0.01em] min-[460px]:inline" style={{ color: 'var(--text-primary)' }}>
                  Glacier
                </span>
              </button>
              {circuitBreakerPaused && (
                <button
                  type="button"
                  onClick={() => selectDistrict('ops')}
                  className="rounded-[4px] border px-2 py-0.5 text-[11px] font-medium"
                  style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}
                >
                  Paused
                </button>
              )}
            </div>

            <nav aria-label="Glacier Districts" className="hidden h-full items-center lg:flex">
              {(() => {
                const matchedPrimary = PRIMARY_NAV.find(
                  (item) => district === item.id || Boolean(item.matchesDistricts?.includes(district)),
                );
                const activeSecondary = !matchedPrimary
                  ? NAV_ITEMS.find((item) => item.id === district)
                  : undefined;
                const navTabs = activeSecondary
                  ? [...PRIMARY_NAV, activeSecondary].map((item) => ({ id: item.id, label: item.label }))
                  : PRIMARY_NAV.map((item) => ({ id: item.id, label: item.label }));
                return (
                  <SlidingTabs
                    variant="underline"
                    ariaLabel="Primary navigation"
                    value={matchedPrimary?.id ?? activeSecondary?.id ?? 'sanctuary'}
                    onChange={(id) => {
                      if (id === 'squad') {
                        void import('./scenes/yeti-squad/SquadWarTableWorld');
                      }
                      selectDistrict(id);
                    }}
                    tabs={navTabs}
                    className="h-full border-b-0"
                  />
                );
              })()}
            </nav>
          </div>

          {/* Right: Quiet Flat Utilities */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {/* Show 3D/Split toggle ONLY inside dedicated 3D rooms (keeps Home/Check/Markets clean!) */}
            <ViewModeToggle
              mode={surfaceMode}
              supports3D={supports3D && (district === 'squad' || district === 'walrus')}
              onChange={switchSurfaceMode}
            />
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              aria-label="Search commands"
              className="btn-secondary inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] xl:w-auto xl:gap-2 xl:px-2.5"
            >
              <Search className="h-3.5 w-3.5" style={{ color: 'var(--text-secondary)' }} />
              <span className="hidden text-[12px] xl:inline" style={{ color: 'var(--text-secondary)' }}>Search</span>
              <kbd className="tabular-mono hidden text-[10px] xl:inline" style={{ color: 'var(--text-muted)' }}>⌘K</kbd>
            </button>

            <NetworkSwitchPill />

            <button
              type="button"
              onClick={() => setCopilotOpen(!copilotOpen)}
              aria-label="Ask Glacier AI"
              aria-pressed={copilotOpen}
              title="Glacier AI · Live (Ctrl+/)"
              className="btn-secondary relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg px-0 text-[12px] font-medium xl:w-auto xl:gap-1.5 xl:px-2.5"
              style={copilotOpen ? { borderColor: 'var(--accent)', color: 'var(--accent)' } : undefined}
            >
              <span className="absolute right-1 top-1 h-1.5 w-1.5 shrink-0 rounded-full xl:static" style={{ background: 'var(--ok)' }} />
              <Bot className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">Ask AI</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !muted;
                setMuted(next);
                acousticDirector.setMuted(next);
                if (!next) acousticDirector.playCopyChime();
              }}
              aria-label={muted ? 'Unmute sound effects' : 'Mute sound effects'}
              title={muted ? 'Sound Off — click to enable' : 'Sound On — click to mute (M)'}
              className="btn-secondary hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg min-[380px]:inline-flex"
              style={!muted ? { color: 'var(--accent)' } : undefined}
            >
              {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={effectiveTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={effectiveTheme === 'dark' ? 'Light mode' : 'Dark mode'}
              className="btn-secondary hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg sm:inline-flex"
            >
              {effectiveTheme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>

            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setPrefsOpen((v) => !v)}
                aria-label="Workspace preferences"
                aria-expanded={prefsOpen}
                className="btn-secondary inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px]"
              >
                <Settings2 className="h-3.5 w-3.5" />
              </button>
              {prefsOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setPrefsOpen(false)} aria-hidden="true" />
                  <div
                    className="frost-panel-elevated animate-citadel-in absolute right-0 top-10 z-50 w-64 max-w-[calc(100vw-20px)] space-y-3 rounded-[6px] p-3.5 shadow-xl"
                    style={{ background: 'var(--bg)', border: '1px solid var(--line-strong)' }}
                  >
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
                            className="tabular-mono rounded-[3px] px-2 py-0.5 text-[10px] uppercase transition"
                            style={
                              locale === code
                                ? { background: 'var(--btn-bg)', color: 'var(--btn-fg)' }
                                : { color: 'var(--text-muted)' }
                            }
                          >
                            {code}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-0.5 border-t pt-2" style={{ borderColor: 'var(--line)' }}>
                      {supports3D && (district === 'squad' || district === 'walrus') && (
                        <button type="button" onClick={() => { setView3D((v) => !v); setPrefsOpen(false); }} className="flex w-full items-center justify-between rounded-[4px] px-2.5 py-2 text-xs transition hover:opacity-75">
                          <span className="inline-flex items-center gap-2"><Box className="h-3.5 w-3.5" style={{ color: 'var(--text-secondary)' }} /> 3D World</span>
                          <span style={{ color: 'var(--text-muted)' }}>{view3D ? 'On' : 'Off'}</span>
                        </button>
                      )}
                      <button type="button" onClick={() => { const next = !muted; setMuted(next); acousticDirector.setMuted(next); }} className="flex w-full items-center justify-between rounded-[4px] px-2.5 py-2 text-xs transition hover:opacity-75">
                        <span className="inline-flex items-center gap-2">{muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" style={{ color: 'var(--ok)' }} />} Audio</span>
                        <span style={{ color: muted ? 'var(--text-muted)' : 'var(--ok)' }}>{muted ? 'Muted' : 'On'}</span>
                      </button>
                      <button type="button" onClick={() => { setMixerOpen(!mixerOpen); setPrefsOpen(false); }} className="flex w-full items-center gap-2 rounded-[4px] px-2.5 py-2 text-xs transition hover:opacity-75">
                        <SlidersHorizontal className="h-3.5 w-3.5" /> Audio Mixer
                      </button>
                      <button type="button" onClick={() => { setCopilotOpen(!copilotOpen); setPrefsOpen(false); }} className="flex w-full items-center justify-between rounded-[4px] px-2.5 py-2 text-xs transition hover:opacity-75">
                        <span className="inline-flex items-center gap-2"><Bot className="h-3.5 w-3.5" style={{ color: 'var(--ok)' }} /> Glacier AI</span>
                        <span className="inline-flex items-center gap-1.5 font-medium" style={{ color: 'var(--ok)' }}>
                          <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--ok)' }} />
                          {copilotOpen ? 'Live · Open' : 'Live · Ready'}
                        </span>
                      </button>
                      <button type="button" onClick={() => { setShortcutsOpen(true); setPrefsOpen(false); }} className="flex w-full items-center justify-between rounded-[4px] px-2.5 py-2 text-xs transition hover:opacity-75">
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
              aria-label={walletConnected ? (connectedWalletName ?? 'Connected wallet') : 'Connect wallet'}
              className="btn-primary inline-flex h-8 w-8 shrink-0 items-center justify-center gap-1.5 rounded-[4px] text-[12px] font-medium sm:w-auto sm:px-3.5"
            >
              <Wallet className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden max-w-[110px] truncate sm:inline">
                {walletConnected ? (connectedWalletName ?? 'Connected') : 'Connect'}
              </span>
            </button>
          </div>
        </header>
      )}

      {/* Mobile Glass Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setMobileMenuOpen(false)} aria-hidden="true" />
          <aside
            className="frost-panel-elevated animate-citadel-in relative z-10 flex h-full w-[280px] flex-col rounded-none rounded-r-3xl p-4 shadow-2xl"
            style={{ background: 'var(--bg)', borderRight: '1px solid var(--line-strong)' }}
          >
            <div className="mb-4 flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <img src="/glacier-mark.svg" alt="Glacier" className="h-6 w-6 rounded-md" />
                <span className="display-heading text-sm font-bold tracking-[-0.01em]">Glacier</span>
              </div>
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
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3" style={{ borderColor: 'var(--glass-border)' }}>
              <button type="button" onClick={() => { setMobileMenuOpen(false); setCopilotOpen(true); }} className="inline-flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--ok)' }}>
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--ok)' }} /> Ask Glacier AI
              </button>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const next = !muted;
                    setMuted(next);
                    acousticDirector.setMuted(next);
                    if (!next) acousticDirector.playCopyChime();
                  }}
                  aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                  className="btn-secondary inline-flex h-7 w-7 items-center justify-center rounded-full"
                >
                  {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                </button>
                <button type="button" onClick={toggleTheme} className="btn-secondary rounded-full px-3 py-1 text-xs font-medium">
                  {effectiveTheme === 'dark' ? 'Light' : 'Dark'}
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Contextual Sub-Nav when inside Squad / Policy Firewall */}
      {!cinemaMode && district === 'squad' && (
        <div className="glacier-header relative z-30 flex h-10 shrink-0 items-center justify-start gap-7 px-4 sm:px-6 lg:px-10">
          <button
            type="button"
            onClick={() => selectDistrict('squad', undefined, 'chamber')}
            className="flex h-full items-center gap-1.5 border-b text-[12px] font-medium transition-colors"
            style={{
              color: squadSubTab === 'chamber' ? 'var(--text-primary)' : 'var(--text-secondary)',
              borderBottomColor: squadSubTab === 'chamber' ? 'var(--hearth-amber)' : 'transparent',
            }}
          >
            <Radio className="h-3.5 w-3.5" /> Debate Room
          </button>
          <button
            type="button"
            onClick={() => selectDistrict('squad', undefined, 'tribunal')}
            className="flex h-full items-center gap-1.5 border-b text-[12px] font-medium transition-colors"
            style={{
              color: squadSubTab === 'tribunal' ? 'var(--text-primary)' : 'var(--text-secondary)',
              borderBottomColor: squadSubTab === 'tribunal' ? 'var(--hearth-amber)' : 'transparent',
            }}
          >
            <Shield className="h-3.5 w-3.5" /> Policy Firewall
          </button>
        </div>
      )}

      {/* Scroll-progress hairline bar driven by --sy */}
      {!cinemaMode && (
        <div className="relative h-[2px] w-full shrink-0 overflow-hidden" style={{ background: 'transparent' }} aria-hidden="true">
          <div className="scroll-progress-line h-full w-full" />
        </div>
      )}

      {/* Main Content Stage */}
      <main className="relative z-10 flex-1 overflow-hidden">
        {lensSweepKey > 0 && <div key={lensSweepKey} className="ice-lens-sweep" aria-hidden="true" />}
        {surfaceMode === 'split' && supports3D ? (
          <div key="surface-split" className="mode-stage-enter h-full w-full">
          <SplitWorkspaceContainer
            splitRatio={splitRatio}
            onResize={setSplitRatio}
            leftPane={
              <RouteErrorBoundary resetKey={`${district}-split`}>
                <React.Suspense fallback={<PanelFallback />}>
                  {district === 'sanctuary' && <SanctuaryOverview onOpen3D={() => switchSurfaceMode('stage')} isSplitPane />}
                  {district === 'squad' && <YetiSquadPanel onOpen3D={() => switchSurfaceMode('stage')} />}
                  {district === 'walrus' && <WalrusArchivePanel />}
                  {district === 'deepbook' && <DeepBookPanel />}
                  {district === 'shield' && (
                    <YetiShieldPanel onOpenSwarm3D={() => { setDistrict('squad'); switchSurfaceMode('split'); }} />
                  )}
                  {district === 'wellspring' && <WellspringPanel />}
                </React.Suspense>
              </RouteErrorBoundary>
            }
            rightPane={
              <div className="relative h-full w-full">
                <React.Suspense fallback={<div className="flex h-full items-center justify-center text-xs" style={{ color: 'var(--text-secondary)' }}>Loading 3D world…</div>}>
                  <CitadelCanvas splitLeftOcclusion={0} />
                </React.Suspense>
                {district === 'shield' && (
                  <div className="absolute right-4 top-4 z-20 inline-flex items-center gap-1 rounded-xl p-1 shadow-md" style={{ background: 'var(--rail-bg)', border: '1px solid var(--line-strong)', backdropFilter: 'blur(10px)' }}>
                    <button
                      type="button"
                      onClick={() => setShieldSplitView('graph')}
                      className="rounded-lg px-2.5 py-1 text-[11px] font-medium transition"
                      style={{
                        background: shieldSplitView === 'graph' ? 'var(--accent)' : 'transparent',
                        color: shieldSplitView === 'graph' ? 'var(--accent-ink)' : 'var(--text-secondary)',
                      }}
                    >
                      3D Contract Graph
                    </button>
                    <button
                      type="button"
                      onClick={() => setShieldSplitView('swarm')}
                      className="rounded-lg px-2.5 py-1 text-[11px] font-medium transition"
                      style={{
                        background: shieldSplitView === 'swarm' ? 'var(--accent)' : 'transparent',
                        color: shieldSplitView === 'swarm' ? 'var(--accent-ink)' : 'var(--text-secondary)',
                      }}
                    >
                      AI Squad
                    </button>
                  </div>
                )}
                <div id="citadel-callouts" className="pointer-events-none absolute inset-0 z-10 overflow-hidden" />
              </div>
            }
          />
          </div>
        ) : (
          <>
            {view3D && supports3D && (
              <div className="absolute inset-0 z-0">
                <React.Suspense fallback={<div className="flex h-full items-center justify-center text-xs" style={{ color: 'var(--text-secondary)' }}>Loading 3D world…</div>}>
                  <CitadelCanvas splitLeftOcclusion={district === 'squad' || cinemaMode ? 0 : 0.24} />
                </React.Suspense>
              </div>
            )}
            <div id="citadel-callouts" className="pointer-events-none absolute inset-0 z-10 overflow-hidden" />

            {district === 'squad' && squadSubTab === 'chamber' && view3D && supports3D ? (
              !cinemaMode && (
                <div key="surface-squad-3d" className="glass-scope mode-stage-enter pointer-events-none absolute inset-0 z-20 overflow-hidden">
                  <React.Suspense fallback={<PanelFallback />}>
                    <YetiSquadPanel
                      is3DOverlay
                      onOpenTribunal={() => selectDistrict('squad', undefined, 'tribunal')}
                    />
                  </React.Suspense>
                </div>
              )
            ) : view3D && supports3D ? (
              !cinemaMode && (
                <div key={`surface-stage-${district}`} className="mode-stage-enter pointer-events-none relative z-20 flex h-full items-start justify-start overflow-hidden p-4 sm:p-6">
                  <div className={`glass-scope pointer-events-auto max-h-[calc(100vh-110px)] overflow-y-auto pr-1 ${district === 'sanctuary' ? '' : 'stage-3d-overlay-panel p-5'}`}>
                    {district !== 'sanctuary' && (
                      <div className="mb-2 flex items-center justify-end">
                        <button
                          type="button"
                          onClick={() => switchSurfaceMode('terminal')}
                          className="inline-flex h-6 items-center gap-1 rounded-[4px] border px-2 text-[10.5px] font-medium text-[#b4c7dc] transition hover:bg-white/10 hover:text-white"
                          style={{ borderColor: 'rgba(188, 214, 236, 0.22)' }}
                        >
                          ← Exit 3D Stage
                        </button>
                      </div>
                    )}
                    <React.Suspense fallback={<PanelFallback />}>
                      {district === 'sanctuary' && (
                        <Overview3DHud
                          onBack={() => switchSurfaceMode('terminal')}
                          onLaunchSwarm={(raw) => {
                            useCitadelStore.getState().requestCheckTarget(raw);
                          }}
                        />
                      )}
                      {district === 'walrus' && <WalrusArchivePanel />}
                      {district === 'deepbook' && <DeepBookPanel />}
                      {district === 'shield' && (
                        <YetiShieldPanel
                          onOpenSwarm3D={() => { setSquadSubTab('chamber'); setDistrict('squad'); switchSurfaceMode('stage'); }}
                        />
                      )}
                      {district === 'wellspring' && <WellspringPanel />}
                    </React.Suspense>
                  </div>
                </div>
              )
            ) : (
              <div
                id="workspace-scroll-container"
                ref={mainScrollRef}
                key={`${district}-${squadSubTab}-${surfaceMode}`}
                className="workspace-pane mode-stage-enter relative z-10 h-full w-full overflow-y-auto"
              >
                {district === 'sanctuary' && !cinemaMode && (
                  <ElevationRuler activeZone={scrollZone} onJump={handleJumpElevation} />
                )}
                <RouteErrorBoundary resetKey={`${district}-${squadSubTab}`}>
                  <React.Suspense fallback={<PanelFallback />}>
                    {district === 'sanctuary' ? (
                      <SanctuaryOverview
                        onOpen3D={() => switchSurfaceMode('stage')}
                        onOpenTribunal={() => selectDistrict('squad', undefined, 'tribunal')}
                      />
                    ) : (
                      <div className="glass-scope px-3 py-5 sm:px-8 sm:py-9 lg:px-12">
                        {district === 'squad' && (
                          <YetiSquadPanel
                            initialTribunal={squadSubTab === 'tribunal'}
                            onOpenTribunal={() => selectDistrict('squad', undefined, 'tribunal')}
                            onOpenChamber3D={() => selectDistrict('squad', undefined, 'chamber')}
                          />
                        )}
                        {district === 'walrus' && <div className="mx-auto max-w-[1160px]"><WalrusArchivePanel /></div>}
                        {district === 'deepbook' && (
                          <div className="igloo-glass-panel mx-auto max-w-[1180px] p-3.5 sm:p-7">
                            <DeepBookPanel />
                          </div>
                        )}
                        {district === 'shield' && (
                          <div className="igloo-glass-panel mx-auto max-w-[1180px] p-3.5 sm:p-7">
                            <YetiShieldPanel
                              onOpenSwarm3D={() => { setSquadSubTab('chamber'); setDistrict('squad'); switchSurfaceMode('stage'); }}
                            />
                          </div>
                        )}
                        {district === 'wellspring' && <div className="mx-auto max-w-[1160px]"><WellspringPanel /></div>}
                        {district === 'sdk' && <div className="mx-auto max-w-[1120px]"><SdkHubPanel /></div>}
                        {district === 'ops' && <div className="mx-auto max-w-[1120px]"><OpsConsolePanel /></div>}
                        {district === 'info' && <InfoGlossaryPanel />}
                      </div>
                    )}
                  </React.Suspense>
                </RouteErrorBoundary>
              </div>
            )}
          </>
        )}
      </main>
      {!cinemaMode && <ChainHeartbeatStrip />}

      <div className="glass-scope">
        {!cinemaMode && copilotOpen && <React.Suspense fallback={null}><CopilotDock /></React.Suspense>}
        {!cinemaMode && <AudioMixerPopover />}
        <ShortcutsModal />
        <WalletConnectModal open={walletModalOpen} onClose={() => setWalletModalOpen(false)} />
        {pendingTxProposal && (
          <React.Suspense fallback={null}>
            <TxExecutionModal />
          </React.Suspense>
        )}
        <CinemaRestorePill />
        <CommandPalette
          open={commandOpen}
          items={commands}
          placeholder="Jump or paste 0x / URL…"
          emptyLabel={translate(locale, 'command.empty')}
          onInspectQuery={(raw) => {
            useCitadelStore.getState().requestCheckTarget(raw);
          }}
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
        {deepLinkCard !== null && (
          <React.Suspense fallback={null}>
            <ArcticVerdictCardModal
              open
              input={deepLinkCard}
              onClose={() => setDeepLinkCard(null)}
            />
          </React.Suspense>
        )}
      </div>
    </div>
  );
};
