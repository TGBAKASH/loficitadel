import React from 'react';
import { Keyboard, SlidersHorizontal, X, Eye, Radio, Wallet, ShieldCheck, Globe } from 'lucide-react';
import type { DataOriginBadge, NetworkMode } from '@lofi-citadel/shared-types';
import { connectSuiWallet, discoverSuiWallets, isValidSuiAddress, type DiscoveredSuiWallet } from '../lib/walletStandard';
import { useCitadelStore } from '../stores/useCitadelStore';

export const TruthBadge: React.FC<{ origin: DataOriginBadge; className?: string }> = ({ origin, className = '' }) => {
  const styles: Record<DataOriginBadge, string> = {
    LIVE_MAINNET: 'border-[#1B5E5B] bg-[#0A2E31] text-[#2DD4BF]',
    LIVE_TESTNET: 'border-[#266B6F] bg-[#123A24] text-[#CCFF5E]',
    CLIENT_REAL_CRYPTO: 'border-[#1B5E5B] bg-[#0A2E31] text-[#2DD4BF]',
    LOCAL_SANDBOX: 'border-[#1E545F] bg-[#0C2B32] text-[#B4CDCC]',
  };
  const labels: Record<DataOriginBadge, string> = {
    LIVE_MAINNET: 'LIVE MAINNET',
    LIVE_TESTNET: 'LIVE TESTNET',
    CLIENT_REAL_CRYPTO: 'REAL PQC CRYPTO',
    LOCAL_SANDBOX: 'SANDBOX',
  };
  return (
    <span className={`tabular-mono inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[9px] font-medium ${styles[origin]} ${className}`}>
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
  const dot =
    networkMode === 'mainnet'
      ? 'bg-[#2DD4BF]'
      : networkMode === 'testnet'
        ? 'bg-[#B6F92B]'
        : 'bg-[#8FB2B4]';
  return (
    <button
      type="button"
      onClick={cycle}
      className="tabular-mono hidden h-8 items-center gap-1.5 rounded-full border border-[#16424B] bg-[#0A242B] px-2.5 text-[10px] font-medium uppercase text-[#EEF5F2] transition hover:border-[#266B6F] sm:inline-flex"
      title="Cycle network mode: Testnet / Mainnet / Sandbox"
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      <Globe className="h-3 w-3 text-[#8FB2B4]" />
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
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
    >
      <div
        className="frost-panel-elevated animate-citadel-in w-full max-w-sm rounded-xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between border-b border-[#16424B] pb-2.5">
          <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#EEF5F2]">
            <Wallet className="h-4 w-4 text-[#B6F92B]" /> Connect or Watch Sui Address
          </span>
          <button type="button" onClick={onClose} aria-label="Close wallet modal" className="text-[#8FB2B4] hover:text-[#EEF5F2]">
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mb-3 text-[11px] leading-relaxed text-[#8FB2B4]">
          Read-only safe by default — zero seed phrases, zero blind signing. Watch any 0x address or connect a Sui Wallet Standard extension.
        </p>

        {walletAddress && (
          <div className="mb-3 rounded-xl border border-[#1B5E5B] bg-[#0A2E31] p-2.5 text-[11px]">
            <p className="font-semibold text-[#2DD4BF]">Active: {connectedName ?? 'Guest Sandbox'}</p>
            <p className="tabular-mono truncate text-[10px] text-[#EEF5F2]">{walletAddress}</p>
            <button
              type="button"
              onClick={() => { setConnectedWallet(null, null); onClose(); }}
              className="mt-2 rounded-lg border border-[#682439] px-2.5 py-1 text-[10px] text-[#FB7185]"
            >
              Disconnect
            </button>
          </div>
        )}

        <div className="mb-3 space-y-2">
          <input
            value={watchAddr}
            onChange={(e) => setWatchAddr(e.target.value)}
            placeholder="Paste any 0x Sui address (read-only scan)"
            className="tabular-mono w-full rounded-lg border border-[#16424B] bg-[#06191F] px-3 py-2 text-[11px] text-[#EEF5F2] outline-none focus:border-[#B6F92B]"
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
            className="gold-cta w-full rounded-lg py-2 text-xs font-semibold"
          >
            Watch Address (Read-Only)
          </button>
        </div>

        {wallets.length > 0 && (
          <div className="mb-3 space-y-1.5">
            <p className="text-[10px] uppercase tracking-[0.12em] text-[#8FB2B4]">Detected Browser Wallets</p>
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
                className="flex w-full items-center gap-2 rounded-lg border border-[#16424B] bg-[#06191F] px-3 py-2 text-xs font-medium text-[#EEF5F2] hover:border-[#266B6F]"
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
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#16424B] py-2 text-xs font-medium text-[#EEF5F2] hover:bg-[#10353E]"
        >
          <ShieldCheck className="h-3.5 w-3.5 text-[#B6F92B]" /> Toggle Guest Sandbox Persona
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
    ? 'Squad · Tamper'
    : playing
      ? 'Squad · Live'
      : vetoed
        ? 'Squad · Veto'
        : 'Squad · Ready';
  const dot = tampered || vetoed ? 'bg-[#FB7185]' : playing ? 'bg-[#CCFF5E]' : 'bg-[#2DD4BF]';

  return (
    <button
      type="button"
      onClick={() => setDistrict('squad')}
      className="hidden h-8 items-center gap-1.5 rounded-full border border-[#16424B] bg-[#0A242B] px-3 text-[11px] font-medium text-[#EEF5F2] transition hover:border-[#266B6F] md:inline-flex"
      title="Open AI Squad verification workspace"
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dot} ${playing || tampered ? 'animate-pulse' : ''}`} />
      <Radio className="h-3 w-3 text-[#8FB2B4]" />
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
    <div className="frost-panel-elevated animate-citadel-in pointer-events-auto fixed right-5 top-16 z-50 w-64 rounded-xl p-4">
      <div className="mb-3 flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#EEF5F2]">
          <SlidersHorizontal className="h-3.5 w-3.5 text-[#B6F92B]" /> Audio Mixer
        </span>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close audio mixer" className="text-[#8FB2B4] hover:text-[#EEF5F2]">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <button
        type="button"
        onClick={() => setMuted(!muted)}
        className={`mb-3 w-full rounded-lg py-1.5 text-[11px] font-semibold ${
          muted ? 'gold-cta' : 'border border-[#1B5E5B] bg-[#0A2E31] text-[#2DD4BF]'
        }`}
      >
        {muted ? 'Enable Audio' : 'Audio Live (Mute)'}
      </button>

      <div className="space-y-2.5 text-[11px]">
        {(['ambience', 'foley', 'alerts', 'arena'] as const).map((ch) => (
          <div key={ch}>
            <div className="mb-1 flex justify-between text-[#8FB2B4]">
              <span className="capitalize">{ch}</span>
              <span className="tabular-mono text-[#EEF5F2]">{Math.round(channels[ch] * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={channels[ch]}
              aria-label={`${ch} audio volume`}
              onChange={(e) => setChannel(ch, Number(e.target.value))}
              className="w-full accent-[#B6F92B]"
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
    ['1 – 9 / 0 / -', 'Switch between workspace pages'],
    ['⌘K / Ctrl+K', 'Open Command Palette search'],
    ['H', 'Toggle Cinema Mode (3D view)'],
    ['C', 'Toggle 3D callout labels'],
    ['P', 'Switch Simple / Pro mode'],
    ['M', 'Mute / unmute audio'],
    ['?', 'Show keyboard shortcuts'],
    ['Esc', 'Close active drawer or modal'],
  ];

  return (
    <div
      className="fixed inset-0 z-[85] flex items-center justify-center bg-black/75 p-4"
      onClick={() => setOpen(false)}
    >
      <div
        className="frost-panel-elevated animate-citadel-in w-full max-w-md rounded-xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between border-b border-[#16424B] pb-2.5">
          <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#EEF5F2]">
            <Keyboard className="h-4 w-4 text-[#B6F92B]" /> Keyboard Shortcuts
          </span>
          <button type="button" onClick={() => setOpen(false)} aria-label="Close shortcuts modal" className="text-[#8FB2B4] hover:text-[#EEF5F2]">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-2 text-xs">
          {rows.map(([key, desc]) => (
            <div key={key} className="flex items-center justify-between gap-3">
              <kbd className="tabular-mono shrink-0 rounded-md border border-[#16424B] bg-[#06191F] px-2 py-0.5 text-[10px] text-[#CCFF5E]">
                {key}
              </kbd>
              <span className="text-right text-[#8FB2B4]">{desc}</span>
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
      className="frost-panel pointer-events-auto fixed bottom-4 right-4 z-50 inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium text-[#EEF5F2] hover:border-[#266B6F]"
    >
      <Eye className="h-3.5 w-3.5 text-[#B6F92B]" /> Exit Cinema Mode (H)
    </button>
  );
};
