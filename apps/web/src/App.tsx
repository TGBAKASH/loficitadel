import React from 'react';
import {
  Bot,
  Command,
  Volume2,
  VolumeX,
  Wallet,
  Compass,
  Radio,
  Database,
  Crown,
  BarChart3,
  Shield,
  Globe,
  Camera,
  Swords,
  Code2,
  Activity,
  SlidersHorizontal,
  Keyboard,
  Eye,
  Tag,
  Trophy,
} from 'lucide-react';
import type { CitadelDistrictId } from '@lofi-citadel/shared-types';
import {
  CommandPalette,
  LocaleSwitch,
  ModeSwitch,
  QualityBadge,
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
import { CitadelCanvas } from './components/CitadelCanvas';
import { CitadelEntrance } from './components/CitadelEntrance';
import { SanctuaryPanel } from './modules/sanctuary/SanctuaryModule';
import { MissionHubDrawer } from './modules/missions/MissionHubDrawer';
import {
  AudioMixerPopover,
  CinemaRestorePill,
  NetworkSwitchPill,
  ShortcutsModal,
  SquadLivePill,
  WalletConnectModal,
} from './components/GlobalOverlays';

const YetiSquadPanel = React.lazy(() =>
  import('./modules/squad/YetiSquadModule').then((m) => ({ default: m.YetiSquadPanel })),
);
const WalrusArchivePanel = React.lazy(() =>
  import('./modules/walrus/WalrusArchiveModule').then((m) => ({ default: m.WalrusArchivePanel })),
);
const YetiVaultPanel = React.lazy(() =>
  import('./modules/vault/YetiVaultModule').then((m) => ({ default: m.YetiVaultPanel })),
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
  <div className="frost-panel pointer-events-auto w-80 max-w-full rounded-2xl p-5 text-xs text-[#7B95B5]">
    <div className="mb-2 h-3 w-24 animate-pulse rounded bg-[#38BDF8]/20" />
    <div className="mb-3 h-5 w-48 animate-pulse rounded bg-[#EDF4FC]/15" />
    <div className="h-16 w-full animate-pulse rounded-xl bg-[#05090F]/55" />
  </div>
);

const NAV_ITEMS: Array<{
  id: CitadelDistrictId;
  labelKey: Parameters<typeof translate>[1];
  icon: React.ComponentType<{ className?: string }>;
  shortcut: string;
}> = [
  { id: 'sanctuary', labelKey: 'nav.sanctuary', icon: Compass, shortcut: '1' },
  { id: 'squad', labelKey: 'nav.squad', icon: Radio, shortcut: '2' },
  { id: 'walrus', labelKey: 'nav.walrus', icon: Database, shortcut: '3' },
  { id: 'vault', labelKey: 'nav.vault', icon: Crown, shortcut: '4' },
  { id: 'deepbook', labelKey: 'nav.deepbook', icon: BarChart3, shortcut: '5' },
  { id: 'shield', labelKey: 'nav.shield', icon: Shield, shortcut: '6' },
  { id: 'wellspring', labelKey: 'nav.wellspring', icon: Globe, shortcut: '7' },
  { id: 'flurry', labelKey: 'nav.flurry', icon: Camera, shortcut: '8' },
  { id: 'trials', labelKey: 'nav.trials', icon: Swords, shortcut: '9' },
  { id: 'sdk', labelKey: 'nav.sdk', icon: Code2, shortcut: '0' },
  { id: 'ops', labelKey: 'nav.ops', icon: Activity, shortcut: '-' },
];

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
  const [walletModalOpen, setWalletModalOpen] = React.useState(false);
  const qualityPreset = useCitadelStore((s) => s.qualityPreset);
  const resolvedQuality = useCitadelStore((s) => s.resolvedQuality);
  const fps = useCitadelStore((s) => s.fps);
  const p95Ms = useCitadelStore((s) => s.p95Ms);
  const setQualityPreset = useCitadelStore((s) => s.setQualityPreset);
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
  const showWorldCallouts = useCitadelStore((s) => s.showWorldCallouts);
  const setShowWorldCallouts = useCitadelStore((s) => s.setShowWorldCallouts);
  const setBackendStatus = useCitadelStore((s) => s.setBackendStatus);
  const dryRunReceipt = useCitadelStore((s) => s.dryRunReceipt);
  const setDryRunReceipt = useCitadelStore((s) => s.setDryRunReceipt);
  const circuitBreakerPaused = useCitadelStore((s) => s.circuitBreakerPaused);
  const entranceActive = useCitadelStore((s) => s.entranceActive);
  const replayEntrance = useCitadelStore((s) => s.replayEntrance);
  const missionProfile = useMissionStore((s) => s.profile);
  const setMissionHubOpen = useMissionStore((s) => s.setHubOpen);
  const missionLevel = React.useMemo(() => computeLevelFromXp(missionProfile.totalXp), [missionProfile.totalXp]);
  const toasts = useCitadelStore((s) => s.toasts);
  const dismissToast = useCitadelStore((s) => s.dismissToast);
  const pushToast = useCitadelStore((s) => s.pushToast);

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
        if (cinemaMode) setCinemaMode(false);
        return;
      }
      if (typing || entranceActive || e.metaKey || e.ctrlKey || e.altKey) return;

      const lower = e.key.toLowerCase();
      const navMatch = NAV_ITEMS.find((n) => n.shortcut === e.key);
      if (navMatch) {
        setDistrict(navMatch.id);
        return;
      }
      if (lower === 'h') setCinemaMode(!cinemaMode);
      else if (lower === 'c') setShowWorldCallouts(!showWorldCallouts);
      else if (lower === 'p') setMode(mode === 'simple' ? 'pro' : 'simple');
      else if (lower === 'm') {
        const next = !muted;
        setMuted(next);
        acousticDirector.setMuted(next);
      } else if (e.key === '?') {
        setShortcutsOpen(!shortcutsOpen);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    commandOpen,
    shortcutsOpen,
    cinemaMode,
    showWorldCallouts,
    entranceActive,
    mode,
    muted,
    setCommandOpen,
    setShortcutsOpen,
    setMixerOpen,
    setCinemaMode,
    setShowWorldCallouts,
    setMode,
    setMuted,
    setDistrict,
  ]);

  const commands: CommandItem[] = React.useMemo(
    () => [
      ...NAV_ITEMS.map((item) => ({
        id: `nav-${item.id}`,
        label: `Open ${translate(locale, item.labelKey)}`,
        category: 'District Navigation',
        hint: `[${item.shortcut}]`,
        district: item.id,
        action: () => setDistrict(item.id),
      })),
      {
        id: 'cmd-toggle-mode',
        label: `Switch to ${mode === 'simple' ? 'Pro Quant' : 'Simple Guide'} Mode`,
        category: 'Preferences',
        hint: '[P]',
        action: () => setMode(mode === 'simple' ? 'pro' : 'simple'),
      },
      {
        id: 'cmd-cinema',
        label: cinemaMode ? 'Exit Cinema Mode' : 'Enter Cinema Mode (Hide Chrome)',
        category: 'Studio View',
        hint: '[H]',
        action: () => setCinemaMode(!cinemaMode),
      },
      {
        id: 'cmd-callouts',
        label: showWorldCallouts ? 'Hide 3D Callout Pins' : 'Show 3D Callout Pins',
        category: 'Studio View',
        hint: '[C]',
        action: () => setShowWorldCallouts(!showWorldCallouts),
      },
      {
        id: 'cmd-copilot',
        label: 'Toggle AI Copilot Dock',
        category: 'AI Assistant',
        hint: '4 personas',
        action: () => setCopilotOpen(!copilotOpen),
      },
      {
        id: 'cmd-mixer',
        label: 'Toggle Acoustic Audio Mixer v2',
        category: 'Audio',
        hint: '4 buses',
        action: () => setMixerOpen(!mixerOpen),
      },
      {
        id: 'cmd-shortcuts',
        label: 'Show Keyboard Shortcuts',
        category: 'Help',
        hint: '[?]',
        action: () => setShortcutsOpen(true),
      },
      {
        id: 'cmd-replay-entrance',
        label: 'Replay Cinematic Fortress Entrance',
        category: 'Studio View',
        action: () => replayEntrance(),
      },
      {
        id: 'cmd-2d-mode',
        label: 'Toggle 2D Reduced-Motion Fallback',
        category: 'Accessibility',
        action: () => setQualityPreset(qualityPreset === '2d' ? 'auto' : '2d'),
      },
    ],
    [
      locale,
      mode,
      cinemaMode,
      showWorldCallouts,
      copilotOpen,
      mixerOpen,
      qualityPreset,
      setDistrict,
      setMode,
      setCinemaMode,
      setShowWorldCallouts,
      setCopilotOpen,
      setMixerOpen,
      setShortcutsOpen,
      replayEntrance,
      setQualityPreset,
    ],
  );

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#05090F] text-[#EDF4FC]">
      {/* Full-Bleed WebGL2 3D Canvas */}
      <div className="absolute inset-0 z-0">
        <CitadelCanvas />
      </div>

      {/* Dedicated z-10 overlay layer for projected 3D callouts (strictly behind panels/header/dock) */}
      <div id="citadel-callouts" className="pointer-events-none absolute inset-0 z-10 overflow-hidden" />

      {/* Top Arctic Swiss Command Bar */}
      {!cinemaMode && !entranceActive && (
        <header className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-2 p-2.5 sm:p-4">
          <div className="pointer-events-auto flex items-center gap-2">
            <button
              type="button"
              aria-label="LOFI CITADEL"
              onClick={() => setDistrict('sanctuary')}
              className="frost-panel flex items-center gap-2 rounded-full px-2.5 py-1.5 transition hover:border-[#38BDF8]/40 sm:px-3.5 sm:py-2"
            >
              <img
                src="/logo-1024.png"
                alt="LOFI CITADEL"
                className="h-6 w-6 rounded-full object-cover ring-1 ring-[#38BDF8]/35"
              />
              <span className="display-heading whitespace-nowrap text-xs font-bold tracking-tight text-[#EDF4FC] sm:text-sm">
                <span className="sm:hidden">LOFI</span>
                <span className="hidden sm:inline">{translate(locale, 'app.title')}</span>
              </span>
            </button>
            <SquadLivePill />
            <button
              type="button"
              onClick={() => setMissionHubOpen(true)}
              className="tabular-mono hidden items-center gap-1 rounded-full border border-[#F59E0B]/45 bg-[#060D18]/85 px-2.5 py-1 text-[10px] font-bold text-[#F59E0B] backdrop-blur-md transition hover:bg-[#F59E0B]/20 lg:inline-flex"
              title="Open Mission Command Center & Progression"
            >
              <Trophy className="h-3 w-3" />
              LVL {missionLevel.level} · {missionProfile.completedMissionIds.length}/7
            </button>
            <NetworkSwitchPill />
            {circuitBreakerPaused && (
              <button
                type="button"
                onClick={() => setDistrict('ops')}
                className="tabular-mono inline-flex items-center gap-1 rounded-full border border-[#F43F5E]/55 bg-[#F43F5E]/20 px-2.5 py-1 text-[10px] font-bold text-[#F43F5E] animate-pulse"
                title="Circuit Breaker active — click to open Ops Console"
              >
                PAUSED
              </button>
            )}
          </div>

          <div className="pointer-events-auto flex items-center justify-end gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className="frost-panel hidden items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] text-[#7B95B5] transition hover:text-[#EDF4FC] xl:inline-flex"
            >
              <Command className="h-3.5 w-3.5 text-[#38BDF8]" />
              <span>{translate(locale, 'command.open')}</span>
              <kbd className="tabular-mono rounded border border-[#BADCFF]/15 px-1 text-[9px]">⌘K</kbd>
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

            <div className="hidden lg:block">
              <QualityBadge
                preset={qualityPreset}
                resolvedTier={resolvedQuality}
                fps={fps}
                p95Ms={p95Ms}
                onSelect={setQualityPreset}
              />
            </div>

            <button
              type="button"
              onClick={() => setShowWorldCallouts(!showWorldCallouts)}
              className={`frost-panel hidden h-8 w-8 items-center justify-center rounded-full transition sm:inline-flex ${
                showWorldCallouts ? 'text-[#2DD4BF]' : 'text-[#7B95B5]'
              }`}
              title={translate(locale, 'common.callouts')}
              aria-label="Toggle 3D callout labels"
            >
              <Tag className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setCinemaMode(true)}
              className="frost-panel hidden h-8 w-8 items-center justify-center rounded-full text-[#7B95B5] hover:text-[#EDF4FC] sm:inline-flex"
              title={translate(locale, 'common.cinema')}
              aria-label="Enter Cinema Mode"
            >
              <Eye className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !muted;
                setMuted(next);
                acousticDirector.setMuted(next);
              }}
              className="frost-panel inline-flex h-8 w-8 items-center justify-center rounded-full text-[#7B95B5] hover:text-[#EDF4FC]"
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            >
              {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5 text-[#2DD4BF]" />}
            </button>

            <button
              type="button"
              onClick={() => setMixerOpen(!mixerOpen)}
              className={`frost-panel hidden h-8 w-8 items-center justify-center rounded-full transition sm:inline-flex ${
                mixerOpen ? 'text-[#38BDF8]' : 'text-[#7B95B5] hover:text-[#EDF4FC]'
              }`}
              title={translate(locale, 'common.audioMixer')}
              aria-label="Open audio mixer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              className="frost-panel hidden h-8 w-8 items-center justify-center rounded-full text-[#7B95B5] hover:text-[#EDF4FC] md:inline-flex"
              title={translate(locale, 'common.shortcuts')}
              aria-label="Keyboard shortcuts"
            >
              <Keyboard className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setCopilotOpen(!copilotOpen)}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-[#38BDF8]/35 bg-[#38BDF8]/15 px-2.5 text-[11px] font-semibold text-[#38BDF8] transition hover:bg-[#38BDF8]/25 sm:px-3"
            >
              <Bot className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">AI</span>
            </button>

            <button
              type="button"
              onClick={() => setWalletModalOpen(true)}
              className="inline-flex h-8 items-center gap-1 rounded-full bg-[#EDF4FC] px-2.5 text-[11px] font-semibold text-[#05090F] transition hover:bg-[#38BDF8] sm:px-3"
            >
              <Wallet className="h-3.5 w-3.5" />
              <span className="max-w-[78px] truncate sm:max-w-none">
                {walletConnected ? (connectedWalletName ?? persona.suins) : (
                  <>
                    <span className="sm:hidden">Guest</span>
                    <span className="hidden sm:inline">{translate(locale, 'wallet.guest')}</span>
                  </>
                )}
              </span>
            </button>
          </div>
        </header>
      )}

      {/* Active Module Floating Panel — scrollable bottom sheet on mobile, crisp left rail on desktop */}
      {!cinemaMode && !entranceActive && (
        <main className="pointer-events-none absolute inset-x-2.5 bottom-16 top-auto z-20 flex items-start justify-center sm:inset-x-5 sm:bottom-20 sm:top-20 sm:justify-start">
          <div className="pointer-events-auto max-h-[43vh] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl pr-0.5 sm:max-h-[calc(100vh-140px)] sm:w-auto sm:max-w-none sm:rounded-none sm:pr-1">
            <React.Suspense fallback={<PanelFallback />}>
              {district === 'sanctuary' && <SanctuaryPanel />}
              {district === 'squad' && <YetiSquadPanel />}
              {district === 'walrus' && <WalrusArchivePanel />}
              {district === 'vault' && <YetiVaultPanel />}
              {district === 'deepbook' && <DeepBookPanel />}
              {district === 'shield' && <YetiShieldPanel />}
              {district === 'wellspring' && <WellspringPanel />}
              {district === 'flurry' && <FlurryStudioPanel />}
              {district === 'trials' && <GlacialTrialsPanel />}
              {district === 'sdk' && <SdkHubPanel />}
              {district === 'ops' && <OpsConsolePanel />}
            </React.Suspense>
          </div>
        </main>
      )}

      {/* Bottom Floating District Dock */}
      {!cinemaMode && !entranceActive && (
        <nav
          aria-label="Citadel Districts"
          className="pointer-events-none absolute inset-x-0 bottom-2.5 z-30 flex justify-center px-2.5 sm:bottom-3 sm:px-3"
        >
          <div className="frost-panel pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-full p-1 sm:p-1.5">
            {NAV_ITEMS.map(({ id, labelKey, icon: Icon }) => {
              const active = district === id;
              const isSquad = id === 'squad';
              const label = translate(locale, labelKey);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setDistrict(id)}
                  aria-label={label}
                  aria-current={active ? 'page' : undefined}
                  title={label}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8] sm:px-3 ${
                    active
                      ? isSquad
                        ? 'bg-gradient-to-r from-[#38BDF8] to-[#2DD4BF] text-[#05090F] shadow-[0_0_22px_rgba(45,212,191,0.45)]'
                        : 'bg-[#38BDF8] text-[#05090F] shadow-[0_0_20px_rgba(56,189,248,0.4)]'
                      : isSquad
                        ? 'border border-[#2DD4BF]/30 text-[#2DD4BF] hover:bg-[#2DD4BF]/12'
                        : 'text-[#7B95B5] hover:bg-white/5 hover:text-[#EDF4FC]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="hidden lg:inline">{label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Global Overlays */}
      <CitadelEntrance />
      <MissionHubDrawer />
      {!cinemaMode && !entranceActive && copilotOpen && (
        <React.Suspense fallback={null}>
          <CopilotDock />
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
