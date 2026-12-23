import React from 'react';
import { Keyboard, SlidersHorizontal, X, Eye, Radio, Wallet, ShieldCheck, Globe } from 'lucide-react';
import type { DataOriginBadge, NetworkMode } from '@lofi-citadel/shared-types';
import { connectSuiWallet, discoverSuiWallets, isValidSuiAddress, type DiscoveredSuiWallet } from '../lib/walletStandard';
import { useCitadelStore } from '../stores/useCitadelStore';

/**
 * Persistent Top-Bar Squad Live Pill + Network Switcher + TruthBadge +
 * Optional Sui Wallet Standard Modal + Audio Mixer + Shortcuts + Cinema Pill.
 */

export const TruthBadge: React.FC<{ origin: DataOriginBadge; className?: string }> = ({ origin, className = '' }) => {
  const styles: Record<DataOriginBadge, string> = {
    LIVE_MAINNET: 'border-[#2DD4BF]/45 bg-[#2DD4BF]/14 text-[#2DD4BF]',
    LIVE_TESTNET: 'border-[#38BDF8]/45 bg-[#38BDF8]/14 text-[#38BDF8]',
    CLIENT_REAL_CRYPTO: 'border-[#2DD4BF]/40 bg-[#0A1D28]/90 text-[#2DD4BF]',
    LOCAL_SANDBOX: 'border-[#F59E0B]/40 bg-[#F59E0B]/12 text-[#F59E0B]',
  };
  const labels: Record<DataOriginBadge, string> = {
    LIVE_MAINNET: 'LIVE MAINNET',
    LIVE_TESTNET: 'LIVE TESTNET',
    CLIENT_REAL_CRYPTO: 'REAL PQC CRYPTO',
    LOCAL_SANDBOX: 'SANDBOX',
  };
  return (
    <span className={`tabular-mono inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-bold ${styles[origin]} ${className}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {labels[origin]}
    </span>
  );
};

export const NetworkSwitchPill: React.FC = () => {
  const networkMode = useCitadelStore((s) => s.networkMode);
  const setNetworkMode = useCitadelStore((s) => s.setNetworkMode);
  const cycle = () => {
    const order: NetworkMode[] = ['testnet', 'mainnet', 'sandbox'];
    const next = order[(order.indexOf(networkMode) + 1) % order.length]!;
    setNetworkMode(next);
  };
  const color =
    networkMode === 'mainnet'
      ? 'border-[#2DD4BF]/45 bg-[#060D18]/85 text-[#2DD4BF] backdrop-blur-md'
      : networkMode === 'testnet'
        ? 'border-[#38BDF8]/45 bg-[#060D18]/85 text-[#38BDF8] backdrop-blur-md'
        : 'border-[#F59E0B]/45 bg-[#060D18]/85 text-[#F59E0B] backdrop-blur-md';
  return (
    <button
      type="button"
      onClick={cycle}
      className={`tabular-mono hidden items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase transition hover:brightness-110 sm:inline-flex ${color}`}
      title="Cycle network mode: Testnet / Mainnet / Sandbox"
    >
      <Globe className="h-3 w-3" />
      {networkMode}
    </button>
  );
};

export const WalletConnectModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const connectedName = useCitadelStore((s) => s.connectedWalletName);
  const walletAddress = useCitadelStore((s) => s.walletAddress);
  const setConnectedWallet = useCitadelStore((s) => s.setConnectedWallet);
  const toggleWalletDemo = useCitadelStore((s) => s.toggleWalletDemo);
  const pushToast = useCitadelStore((s) => s.pushToast);

  const [wallets, setWallets] = React.useState<DiscoveredSuiWallet[]>([]);
  const [watchAddr, setWatchAddr] = React.useState('');

  React.useEffect(() => {
    if (open) setWallets(discoverSuiWallets());
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="frost-panel-elevated animate-citadel-in w-full max-w-sm rounded-2xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between border-b border-[#BADCFF]/12 pb-2.5">
          <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#EDF4FC]">
            <Wallet className="h-4 w-4 text-[#38BDF8]" /> Connect or Watch Sui Address
          </span>
          <button type="button" onClick={onClose} aria-label="Close wallet modal" className="text-[#7B95B5] hover:text-[#EDF4FC]">
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mb-3 text-[11px] leading-relaxed text-[#7B95B5]">
          Read-only safe by default — zero seed phrases, zero blind signing. Watch any `0x` address or connect a Sui Wallet Standard extension.
        </p>

        {walletAddress && (
          <div className="mb-3 rounded-xl border border-[#2DD4BF]/35 bg-[#2DD4BF]/10 p-2.5 text-[11px]">
            <p className="font-semibold text-[#2DD4BF]">Active: {connectedName ?? 'Guest Sandbox'}</p>
            <p className="tabular-mono truncate text-[10px] text-[#EDF4FC]">{walletAddress}</p>
            <button
              type="button"
              onClick={() => { setConnectedWallet(null, null); onClose(); }}
              className="mt-2 rounded-lg border border-[#F43F5E]/40 px-2.5 py-1 text-[10px] text-[#F43F5E]"
            >
              Disconnect
            </button>
          </div>
        )}

        <div className="mb-3 space-y-1.5">
          <input
            value={watchAddr}
            onChange={(e) => setWatchAddr(e.target.value)}
            placeholder="Paste any 0x Sui address (read-only scan)"
            className="tabular-mono w-full rounded-xl border border-[#BADCFF]/15 bg-[#05090F]/80 px-3 py-2 text-[10px] text-[#EDF4FC]"
          />
          <button
            type="button"
            onClick={() => {
              const addr = watchAddr.trim();
              if (isValidSuiAddress(addr)) {
                setConnectedWallet(addr, 'Read-Only Watch');
                pushToast({ tone: 'success', title: 'Read-Only Watch Active', message: `${addr.slice(0, 12)}… loaded for Quantum X-Ray.` });
                onClose();
              } else {
                pushToast({ tone: 'warning', title: 'Invalid Address', message: 'Enter a valid 0x Sui address.' });
              }
            }}
            className="w-full rounded-xl bg-[#38BDF8] py-2 text-xs font-semibold text-[#05090F]"
          >
            Watch Address (Read-Only)
          </button>
        </div>

        {wallets.length > 0 && (
          <div className="mb-3 space-y-1.5">
            <p className="text-[10px] uppercase tracking-[0.12em] text-[#7B95B5]">Detected Browser Wallets</p>
            {wallets.map((w) => (
              <button
                key={w.name}
                type="button"
                onClick={async () => {
                  try {
                    const addr = await connectSuiWallet(w);
                    if (addr) {
                      setConnectedWallet(addr, w.name);
                      pushToast({ tone: 'success', title: `${w.name} Connected`, message: `${addr.slice(0, 12)}…` });
                      onClose();
                    }
                  } catch (err) {
                    pushToast({ tone: 'error', title: 'Connect Cancelled', message: String(err) });
                  }
                }}
                className="flex w-full items-center gap-2 rounded-xl border border-[#BADCFF]/15 bg-[#05090F]/60 px-3 py-2 text-xs font-medium text-[#EDF4FC] hover:border-[#38BDF8]/50"
              >
                {w.icon && <img src={w.icon} alt="" className="h-4 w-4 rounded" />}
                <span>{w.name}</span>
              </button>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={() => { toggleWalletDemo(); onClose(); }}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#2DD4BF]/35 py-2 text-xs font-semibold text-[#2DD4BF] hover:bg-[#2DD4BF]/10"
        >
          <ShieldCheck className="h-3.5 w-3.5" /> Toggle Guest Sandbox Persona
        </button>
      </div>
    </div>
  );
};

export const SquadLivePill: React.FC = () => {
  const mission = useCitadelStore((s) => s.squadMission);
  const playing = useCitadelStore((s) => s.squadPlaying);
  const tamperIdx = useCitadelStore((s) => s.squadTamperIndex);
  const setDistrict = useCitadelStore((s) => s.setDistrict);
  const vetoed = Boolean(mission?.vetoed);
  const tampered = tamperIdx !== null || mission?.integrityValid === false;

  const label = tampered
    ? 'SQUAD · TAMPER'
    : playing
      ? 'SQUAD · LIVE'
      : vetoed
        ? 'SQUAD · VETO'
        : 'SQUAD · READY';
  const color = tampered || vetoed
    ? 'border-[#F43F5E]/50 bg-[#060D18]/85 text-[#F43F5E] backdrop-blur-md'
    : playing
      ? 'border-[#38BDF8]/50 bg-[#060D18]/85 text-[#38BDF8] backdrop-blur-md'
      : 'border-[#2DD4BF]/45 bg-[#060D18]/85 text-[#2DD4BF] backdrop-blur-md';

  return (
    <button
      type="button"
      onClick={() => setDistrict('squad')}
      className={`tabular-mono hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold transition hover:brightness-110 md:inline-flex ${color}`}
      title="Open YETI SQUAD 3D Swarm War Table"
    >
      <Radio className={`h-3 w-3 ${playing || tampered ? 'animate-pulse' : ''}`} />
      <span>{label}</span>
    </button>
  );
};

export const AudioMixerPopover: React.FC = () => {
  const open = useCitadelStore((s) => s.mixerOpen);
  const setOpen = useCitadelStore((s) => s.setMixerOpen);
  const channels = useCitadelStore((s) => s.audioChannels);
  const setChannel = useCitadelStore((s) => s.setAudioChannel);
  const muted = useCitadelStore((s) => s.muted);
  const setMuted = useCitadelStore((s) => s.setMuted);

  if (!open) return null;
  return (
    <div className="frost-panel-elevated animate-citadel-in pointer-events-auto fixed right-4 top-16 z-50 w-64 rounded-2xl p-4">
      <div className="mb-3 flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#EDF4FC]">
          <SlidersHorizontal className="h-3.5 w-3.5 text-[#38BDF8]" /> Acoustic Mixer v2
        </span>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close audio mixer" className="text-[#7B95B5] hover:text-[#EDF4FC]">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <button
        type="button"
        onClick={() => setMuted(!muted)}
        className={`mb-3 w-full rounded-xl py-1.5 text-[11px] font-semibold ${
          muted ? 'bg-[#38BDF8] text-[#05090F]' : 'border border-[#2DD4BF]/35 bg-[#2DD4BF]/12 text-[#2DD4BF]'
        }`}
      >
        {muted ? 'Enable Spatial Audio' : 'Audio LIVE (Click to Mute)'}
      </button>

      <div className="space-y-2.5 text-[11px]">
        {(['ambience', 'foley', 'alerts', 'arena'] as const).map((ch) => (
          <div key={ch}>
            <div className="mb-1 flex justify-between text-[#7B95B5]">
              <span className="capitalize">{ch}</span>
              <span className="tabular-mono text-[#EDF4FC]">{Math.round(channels[ch] * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={channels[ch]}
              aria-label={`${ch} audio volume`}
              onChange={(e) => setChannel(ch, Number(e.target.value))}
              className="w-full accent-[#38BDF8]"
            />
          </div>
        ))}
      </div>
    </div>
  );
};

export const ShortcutsModal: React.FC = () => {
  const open = useCitadelStore((s) => s.shortcutsOpen);
  const setOpen = useCitadelStore((s) => s.setShortcutsOpen);
  if (!open) return null;

  const rows: Array<[string, string]> = [
    ['1 – 9 / 0 / -', 'Jump across Citadel districts (2 = YETI SQUAD)'],
    ['⌘K / Ctrl+K', 'Open Command Palette & AI search'],
    ['H', 'Toggle Cinema Mode (spotless 4K B-roll capture)'],
    ['C', 'Toggle 3D diegetic world callout pins'],
    ['P', 'Switch Simple / Pro mode'],
    ['M', 'Mute / unmute Acoustic Engine v2'],
    ['?', 'Open this Shortcuts reference'],
    ['Esc', 'Close active drawer or modal'],
  ];

  return (
    <div
      className="fixed inset-0 z-[85] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={() => setOpen(false)}
    >
      <div
        className="frost-panel-elevated animate-citadel-in w-full max-w-md rounded-2xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between border-b border-[#BADCFF]/12 pb-2.5">
          <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#EDF4FC]">
            <Keyboard className="h-4 w-4 text-[#38BDF8]" /> Keyboard Shortcuts
          </span>
          <button type="button" onClick={() => setOpen(false)} aria-label="Close shortcuts modal" className="text-[#7B95B5] hover:text-[#EDF4FC]">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-2 text-xs">
          {rows.map(([key, desc]) => (
            <div key={key} className="flex items-center justify-between gap-3">
              <kbd className="tabular-mono shrink-0 rounded-md border border-[#BADCFF]/20 bg-[#05090F]/80 px-2 py-0.5 text-[10px] text-[#38BDF8]">
                {key}
              </kbd>
              <span className="text-right text-[#7B95B5]">{desc}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export const CinemaRestorePill: React.FC = () => {
  const cinema = useCitadelStore((s) => s.cinemaMode);
  const setCinema = useCitadelStore((s) => s.setCinemaMode);
  if (!cinema) return null;
  return (
    <button
      type="button"
      onClick={() => setCinema(false)}
      className="frost-panel pointer-events-auto fixed bottom-4 right-4 z-50 inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium text-[#EDF4FC] opacity-75 transition hover:opacity-100"
    >
      <Eye className="h-3.5 w-3.5 text-[#38BDF8]" /> Exit Cinema Mode (H)
    </button>
  );
};
