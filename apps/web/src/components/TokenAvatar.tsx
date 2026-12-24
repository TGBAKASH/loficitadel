import React from 'react';
import { getCoinMetadataLive } from '@lofi-citadel/sui-engine';

/**
 * Live Sui Token Avatar (`TokenAvatar.tsx`):
 *  1. Displays explicit `iconUrl` (from DexScreener / curated metadata) if passed
 *  2. Resolves live on-chain `CoinMetadata.iconUrl` via `getCoinMetadataLive` and caches it
 *  3. Provides crisp monochrome-safe vector brand emblems for major Sui ecosystem tokens
 *  4. Gracefully falls back to a tinted 2-letter monogram on any 404 or CSP miss
 */

const BRAND_COLORS: Record<string, { bg: string; fg: string }> = {
  SUI: { bg: '#0284C7', fg: '#FFFFFF' },
  LOFI: { bg: '#0EA5E9', fg: '#FFFFFF' },
  USDC: { bg: '#2775CA', fg: '#FFFFFF' },
  USDT: { bg: '#26A17B', fg: '#FFFFFF' },
  WAL: { bg: '#10B981', fg: '#FFFFFF' },
  DEEP: { bg: '#0F172A', fg: '#38BDF8' },
  CETUS: { bg: '#0D9488', fg: '#FFFFFF' },
  BLUB: { bg: '#2563EB', fg: '#FFFFFF' },
  HIPPO: { bg: '#F59E0B', fg: '#0F172A' },
  FUD: { bg: '#DC2626', fg: '#FFFFFF' },
  NS: { bg: '#475569', fg: '#FFFFFF' },
  SCA: { bg: '#0369A1', fg: '#FFFFFF' },
  AFSUI: { bg: '#0891B2', fg: '#FFFFFF' },
  HASUI: { bg: '#14B8A6', fg: '#FFFFFF' },
  SEND: { bg: '#EA580C', fg: '#FFFFFF' },
};

const metadataIconCache = new Map<string, string | null>();
const pendingIconRequests = new Map<string, Promise<string | null>>();

function hashColor(symbol: string): { bg: string; fg: string } {
  const palette = [
    { bg: '#0284C7', fg: '#FFFFFF' },
    { bg: '#0D9488', fg: '#FFFFFF' },
    { bg: '#059669', fg: '#FFFFFF' },
    { bg: '#D97706', fg: '#FFFFFF' },
    { bg: '#334155', fg: '#FFFFFF' },
    { bg: '#2563EB', fg: '#FFFFFF' },
    { bg: '#BE123C', fg: '#FFFFFF' },
  ];
  let h = 0;
  for (let i = 0; i < symbol.length; i += 1) h = (h * 31 + symbol.charCodeAt(i)) >>> 0;
  return palette[h % palette.length]!;
}

async function resolveOnChainIcon(coinType: string, network: 'mainnet' | 'testnet'): Promise<string | null> {
  const key = `${network}:${coinType.toLowerCase()}`;
  if (metadataIconCache.has(key)) return metadataIconCache.get(key) ?? null;
  let pending = pendingIconRequests.get(key);
  if (!pending) {
    pending = getCoinMetadataLive(coinType, network)
      .then((meta) => {
        const raw = meta?.iconUrl?.trim() || null;
        const safe = raw && (raw.startsWith('https://') || raw.startsWith('data:image/')) ? raw : null;
        metadataIconCache.set(key, safe);
        return safe;
      })
      .catch(() => {
        metadataIconCache.set(key, null);
        return null;
      })
      .finally(() => {
        pendingIconRequests.delete(key);
      });
    pendingIconRequests.set(key, pending);
  }
  return pending;
}

function renderBrandGlyph(symUpper: string): React.ReactNode | null {
  if (symUpper === 'SUI') {
    return (
      <svg viewBox="0 0 24 24" className="h-[58%] w-[58%]" fill="currentColor" aria-hidden="true">
        <path d="M12 2.4c-3.2 4.3-6.5 8-6.5 11.4a6.5 6.5 0 0 0 13 0c0-3.4-3.3-7.1-6.5-11.4zm0 15.6a4.1 4.1 0 0 1-3.9-2.8 4.4 4.4 0 0 1 1.6-4.7c.2-.2.6-.1.7.2.4 1.3 1.4 2.1 2.7 2.5 1.1.3 1.9 1.1 2 2.1a3.9 3.9 0 0 1-3.1 2.7z" />
      </svg>
    );
  }
  if (symUpper === 'USDC' || symUpper === 'USDT') {
    return (
      <span className="text-[0.68em] font-bold leading-none">$</span>
    );
  }
  return null;
}

export const TokenAvatar: React.FC<{
  symbol: string;
  coinType?: string;
  iconUrl?: string | null;
  network?: 'mainnet' | 'testnet';
  size?: number;
  className?: string;
}> = ({ symbol, coinType, iconUrl, network = 'mainnet', size = 28, className = '' }) => {
  const symUpper = symbol.trim().toUpperCase();
  const [resolvedUrl, setResolvedUrl] = React.useState<string | null>(() => {
    if (iconUrl && (iconUrl.startsWith('https://') || iconUrl.startsWith('data:image/'))) return iconUrl;
    if (symUpper === 'LOFI') return '/logo-1024.png';
    return null;
  });
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    setFailed(false);
    if (iconUrl && (iconUrl.startsWith('https://') || iconUrl.startsWith('data:image/'))) {
      setResolvedUrl(iconUrl);
      return;
    }
    if (symUpper === 'LOFI') {
      setResolvedUrl('/logo-1024.png');
      return;
    }
    if (!coinType || symUpper === 'SUI' || !coinType.includes('::')) {
      setResolvedUrl(null);
      return;
    }
    let alive = true;
    void resolveOnChainIcon(coinType, network).then((url) => {
      if (alive && url) setResolvedUrl(url);
    });
    return () => { alive = false; };
  }, [coinType, iconUrl, network, symUpper]);

  const colors = BRAND_COLORS[symUpper] ?? hashColor(symUpper);
  const glyph = renderBrandGlyph(symUpper);
  const fontSize = Math.max(9, Math.round(size * 0.36));

  if (resolvedUrl && !failed) {
    return (
      <img
        src={resolvedUrl}
        alt={symUpper}
        width={size}
        height={size}
        loading="lazy"
        onError={() => setFailed(true)}
        className={`shrink-0 rounded-full object-cover ${className}`}
        style={{
          width: size,
          height: size,
          border: '1px solid var(--line)',
          background: symUpper === 'DEEP' || symUpper === 'SBLUB' ? '#0f172a' : 'var(--surface-inset)',
        }}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold tracking-[-0.02em] ${className}`}
      style={{
        width: size,
        height: size,
        background: colors.bg,
        color: colors.fg,
        fontSize,
        border: '1px solid rgba(255,255,255,0.18)',
      }}
    >
      {glyph ?? symUpper.slice(0, 2)}
    </span>
  );
};
