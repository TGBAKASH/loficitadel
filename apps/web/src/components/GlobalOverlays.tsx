import React from 'react';
import { Keyboard, SlidersHorizontal, X, Eye, Radio, Wallet, ShieldCheck, Globe } from 'lucide-react';
import type { DataOriginBadge, NetworkMode } from '@lofi-citadel/shared-types';
import { connectSuiWallet, discoverSuiWallets, isValidSuiAddress, type DiscoveredSuiWallet } from '../lib/walletStandard';
import { useCitadelStore } from '../stores/useCitadelStore';

export const TruthBadge: React.FC<{ origin: DataOriginBadge; className?: string }> = ({ origin, className = '' }) => {
  const dotColors: Record<DataOriginBadge, string> = {
    LIVE_MAINNET: 'var(--ok)',
    LIVE_TESTNET: 'var(--accent)',
    CLIENT_REAL_CRYPTO: 'var(--accent)',
    LOCAL_SANDBOX: 'var(--text-muted)',
  };
  const labels: Record<DataOriginBadge, string> = {
    LIVE_MAINNET: 'Live Mainnet',
    LIVE_TESTNET: 'Live Testnet',
    CLIENT_REAL_CRYPTO: 'Real PQC',
    LOCAL_SANDBOX: 'Sandbox',
  };
  return (
    <span
      className={`tabular-mono inline-flex items-center gap-1.5 rounded-[3px] px-2 py-0.5 text-[10px] font-medium ${className}`}
      style={{
        border: '1px solid var(--line)',
        background: 'transparent',
        color: 'var(--text-secondary)',
      }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: dotColors[origin] }} />
      {labels[origin]}
    </span>
  );
};

export const NetworkSwitchPill: React.FC = () => {
  const networkMode = useCitadelStore((s) => s.networkMode);
  const setNetworkMode = useCitadelStore((s) => s.setNetworkMode);
  const [open, setOpen] = React.useState(false);

  const dot =
    networkMode === 'mainnet'
      ? 'bg-[#46a874]'
      : networkMode === 'testnet'
        ? 'bg-[#6ea8e0]'
        : 'bg-[#858a90]';

  const options: Array<{ id: NetworkMode; label: string; meta: string }> = [
    { id: 'mainnet', label: 'Mainnet', meta: 'Live Sui data + clear-signed PTBs' },
    { id: 'testnet', label: 'Testnet', meta: 'Published Move contracts & Walrus' },
    { id: 'sandbox', label: 'Sandbox', meta: 'Local deterministic mode' },
  ];

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="btn-secondary inline-flex h-8 items-center gap-1.5 rounded-[4px] px-2.5 text-[11px] font-medium"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Network: ${networkMode}`}
      >
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />
        <Globe className="hidden h-3 w-3 opacity-70 sm:inline" />
        <span className="tabular-mono sm:hidden">
          {networkMode === 'mainnet' ? 'MN' : networkMode === 'testnet' ? 'TN' : 'SB'}
        </span>
        <span className="hidden capitalize sm:inline">{networkMode}</span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} aria-hidden="true" />
          <div
            role="menu"
            className="frost-panel-elevated animate-citadel-in absolute right-0 top-9 z-50 w-52 rounded-lg p-1"
          >
            {options.map((opt) => (
              <button
                key={opt.id}
                role="menuitem"
                type="button"
                onClick={() => {
                  setNetworkMode(opt.id);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left transition ${
                  networkMode === opt.id ? 'bg-[#D4CFC2] text-[#1B2430]' : 'text-[#43505C] hover:bg-[#E5DFD2] hover:text-[#1B2430]'
                }`}
              >
                <div>
                  <p className="text-xs font-medium text-[#1B2430]">{opt.label}</p>
                  <p className="text-[10px] text-[#5E6A75]">{opt.meta}</p>
                </div>
                {networkMode === opt.id && <span className="h-1.5 w-1.5 rounded-full bg-[#4D7EAF]" />}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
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
      className="fixed inset-0 z-[90] flex items-center justify-center bg-[#1B2430]/45 p-4"
      onClick={onClose}
    >
      <div
        className="frost-panel-elevated animate-citadel-in w-full max-w-sm rounded-[10px] p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between border-b border-[#D4CFC2] pb-2.5">
          <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#1B2430]">
            <Wallet className="h-4 w-4 text-[#43505C]" /> Connect or Watch Sui Address
          </span>
          <button type="button" onClick={onClose} aria-label="Close wallet modal" className="text-[#43505C] hover:text-[#1B2430]">
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mb-3 text-xs leading-relaxed text-[#43505C]">
          Read-only safe by default — zero seed phrases, zero blind signing. Watch any 0x address or connect a Sui Wallet Standard extension.
        </p>

        {walletAddress && (
          <div className="mb-3 rounded-lg border border-[#D4CFC2] bg-[#F7F4EC] p-3 text-xs">
            <p className="font-medium text-[#3D7672]">Active: {connectedName ?? 'Guest Sandbox'}</p>
            <p className="tabular-mono mt-0.5 truncate text-[11px] text-[#1B2430]">{walletAddress}</p>
            <button
              type="button"
              onClick={() => { setConnectedWallet(null, null); onClose(); }}
              className="btn-danger mt-2.5 rounded-md px-2.5 py-1 text-[11px] font-medium"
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
            className="tabular-mono w-full rounded-md border border-[#D4CFC2] bg-[#F7F4EC] px-3 py-2 text-xs text-[#1B2430] placeholder:text-[#5E6A75] outline-none focus:border-[#4D7EAF]"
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
            className="btn-primary w-full rounded-md py-2 text-xs font-semibold"
          >
            Watch Address (Read-Only)
          </button>
        </div>

        {wallets.length > 0 && (
          <div className="mb-3 space-y-1.5">
            <p className="text-[11px] font-medium text-[#5E6A75]">Detected Browser Wallets</p>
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
                className="btn-secondary flex w-full items-center gap-2 rounded-md px-3 py-2 text-xs font-medium"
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
          className="btn-secondary inline-flex w-full items-center justify-center gap-1.5 rounded-md py-2 text-xs font-medium"
        >
          <ShieldCheck className="h-3.5 w-3.5 text-[#4D7EAF]" /> Toggle Guest Sandbox Persona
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
  const dot = tampered || vetoed ? 'bg-[#B05C74]' : playing ? 'bg-[#4D7EAF]' : 'bg-[#3D7672]';

  return (
    <button
      type="button"
      onClick={() => setDistrict('squad')}
      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#D4CFC2] bg-[#FFFDF7] px-2.5 text-[11px] font-medium text-[#1B2430] transition hover:border-[#8D959C]"
      title="Open AI Squad verification workspace"
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      <Radio className="h-3 w-3 text-[#5E6A75]" />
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
    <div className="frost-panel-elevated animate-citadel-in pointer-events-auto fixed right-5 top-14 z-50 w-64 rounded-[10px] p-4">
      <div className="mb-3 flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1B2430]">
          <SlidersHorizontal className="h-3.5 w-3.5 text-[#43505C]" /> Audio Mixer
        </span>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close audio mixer" className="text-[#43505C] hover:text-[#1B2430]">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <button
        type="button"
        onClick={() => setMuted(!muted)}
        className={`mb-3 w-full rounded-md py-1.5 text-[11px] font-medium ${
          muted ? 'btn-primary' : 'btn-secondary'
        }`}
      >
        {muted ? 'Enable Audio' : 'Mute Audio'}
      </button>

      <div className="space-y-2.5 text-[11px]">
        {(['ambience', 'foley', 'alerts', 'arena'] as const).map((ch) => (
          <div key={ch}>
            <div className="mb-1 flex justify-between text-[#43505C]">
              <span className="capitalize">{ch}</span>
              <span className="tabular-mono text-[#1B2430]">{Math.round(channels[ch] * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={channels[ch]}
              aria-label={`${ch} audio volume`}
              onChange={(e) => setChannel(ch, Number(e.target.value))}
              className="w-full accent-[#4D7EAF]"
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
      className="fixed inset-0 z-[85] flex items-center justify-center bg-[#1B2430]/45 p-4"
      onClick={() => setOpen(false)}
    >
      <div
        className="frost-panel-elevated animate-citadel-in w-full max-w-md rounded-[10px] p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between border-b border-[#D4CFC2] pb-2.5">
          <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#1B2430]">
            <Keyboard className="h-4 w-4 text-[#43505C]" /> Keyboard Shortcuts
          </span>
          <button type="button" onClick={() => setOpen(false)} aria-label="Close shortcuts modal" className="text-[#43505C] hover:text-[#1B2430]">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="divide-y divide-[#D4CFC2] text-xs">
          {rows.map(([key, desc]) => (
            <div key={key} className="flex items-center justify-between gap-3 py-2">
              <kbd className="tabular-mono shrink-0 rounded border border-[#D4CFC2] bg-[#F7F4EC] px-2 py-0.5 text-[10px] text-[#1B2430]">
                {key}
              </kbd>
              <span className="text-right text-[#43505C]">{desc}</span>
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
      className="frost-panel pointer-events-auto fixed bottom-4 right-4 z-50 inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium text-[#1B2430] hover:border-[#8D959C]"
    >
      <Eye className="h-3.5 w-3.5 text-[#4D7EAF]" /> Exit Cinema Mode (H)
    </button>
  );
};
