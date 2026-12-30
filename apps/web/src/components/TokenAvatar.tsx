import React from 'react';
import { getCoinMetadataLive, fetchDexScreenerTokenLive, padSuiHex64 } from '@lofi-citadel/sui-engine';

/**
 * Live Sui Token Avatar (`TokenAvatar.tsx`):
 *  1. Displays explicit `iconUrl` (from GeckoTerminal / DexScreener) if passed
 *  2. Uses instant verified CDN icon map for all major Sui ecosystem coins & memecoins
 *  3. Resolves live on-chain `CoinMetadata.iconUrl` (rewriting `ipfs://` across HTTPS IPFS gateways)
 *  4. Falls back to DexScreener `info.imageUrl` when on-chain metadata lacks an image
 *  5. Falls back gracefully to a tinted monogram only if all image sources fail
 */

function normCoinKey(raw: string): string {
  const parts = raw.trim().split('::');
  if (parts.length !== 3) return raw.trim().toLowerCase();
  return `${padSuiHex64(parts[0]!)}::${parts[1]!.toLowerCase()}::${parts[2]!.toLowerCase()}`;
}

const LOFI_YETI_ICON_PRIMARY =
  'https://cdn.dexscreener.com/cms/images/af69e4eebc3ebb04d6440799c415e2640107fe923411c3b39a55563745553460?width=256&height=256&quality=90&format=auto';
const LOFI_YETI_ICON_ONCHAIN = 'https://i.ibb.co/fM8QZXh/LOFI-PFP.png';

export const VERIFIED_SUI_TOKEN_ICONS: Readonly<Record<string, string>> = {
  SUI: 'https://coin-images.coingecko.com/coins/images/26375/large/sui-ocean-square.png?1727791290',
  LOFI: LOFI_YETI_ICON_PRIMARY,
  USDC: 'https://coin-images.coingecko.com/coins/images/6319/large/USDC.png?1769615602',
  USDT: 'https://coin-images.coingecko.com/coins/images/325/large/Tether.png',
  WAL: 'https://cdn.dexscreener.com/cms/images/ee23ea64dbf653448db0f4c6b028d13ff91d1704aec7a44cf752e8bf002e4480?width=256&height=256&quality=90&format=auto',
  DEEP: 'https://coin-images.coingecko.com/coins/images/50648/large/DEEP_Logo_256x256_px_%282%29.png?1728612340',
  CETUS: 'https://cdn.dexscreener.com/cms/images/0f8ea11888b60cd099bb0be84471c80fd58c32bbc13d060d265d2d2a92a394cd?width=256&height=256&quality=90&format=auto',
  BLUE: 'https://cdn.dexscreener.com/cms/images/5ac34272bdc655a3cad77059ed745b1189463608f90642f47ca79e0c8cd279fd?width=256&height=256&quality=90&format=auto',
  BLUB: 'https://cdn.dexscreener.com/cms/images/a226b2bd5ac8224293fa3f6d9a64a63e6bf76fe4e87d24e890ac93cf98e238a2?width=256&height=256&quality=90&format=auto',
  HIPPO: 'https://cdn.dexscreener.com/cms/images/360f0b08356022d96707efb8c59192a41bf0c037d5292e9a923dc86e13a4471f?width=256&height=256&quality=90&format=auto',
  SUDENG: 'https://cdn.dexscreener.com/cms/images/360f0b08356022d96707efb8c59192a41bf0c037d5292e9a923dc86e13a4471f?width=256&height=256&quality=90&format=auto',
  FUD: 'https://cdn.dexscreener.com/cms/images/9e05872c94596cff8f7859940f402b257f9bcbedf837f8dea09e648c0f5dc5c0?width=256&height=256&quality=90&format=auto',
  NS: 'https://cdn.dexscreener.com/cms/images/17ee6d6595e0e36127cd6706e4f7da0ab5dc81b7fae5aec5e3e4a6a9653b02de?width=256&height=256&quality=90&format=auto',
  SCA: 'https://coin-images.coingecko.com/coins/images/34648/large/sca.png?1705592307',
  SEND: 'https://cdn.dexscreener.com/cms/images/9954559c1cddf2519f191080088af00457fd1dd29f740ec79f1ad2ed2009a721?width=256&height=256&quality=90&format=auto',
  AFSUI: 'https://cdn.dexscreener.com/cms/images/4e1cdbef7dc289222d7eaa87a5e98fdc58a8dcaf4a5bbf3c80c9ea6d403ab728?width=256&height=256&quality=90&format=auto',
  HASUI: 'https://coin-images.coingecko.com/coins/images/33512/large/hasui.png?1740451722',
  MAGMA: 'https://coin-images.coingecko.com/coins/images/71100/large/magma.png?1765796989',
  AFTERMATH: 'https://cdn.dexscreener.com/cms/images/4e1cdbef7dc289222d7eaa87a5e98fdc58a8dcaf4a5bbf3c80c9ea6d403ab728?width=256&height=256&quality=90&format=auto',
};

const VERIFIED_BY_COINTYPE: Readonly<Record<string, string>> = {
  [normCoinKey('0x2::sui::SUI')]: VERIFIED_SUI_TOKEN_ICONS.SUI!,
  [normCoinKey('0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI')]: VERIFIED_SUI_TOKEN_ICONS.LOFI!,
  [normCoinKey('0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC')]: VERIFIED_SUI_TOKEN_ICONS.USDC!,
  [normCoinKey('0xc060006111016b8a020ad5b33834984a437aaa7d3c74c18e09a95d48aceab08c::coin::COIN')]: VERIFIED_SUI_TOKEN_ICONS.USDT!,
  [normCoinKey('0x356a26eb9e012a68958082340d4c4116e7f55615cf27affcff209cf0ae544f59::wal::WAL')]: VERIFIED_SUI_TOKEN_ICONS.WAL!,
  [normCoinKey('0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::DEEP')]: VERIFIED_SUI_TOKEN_ICONS.DEEP!,
  [normCoinKey('0x06864a6f921804860930db6ddbe2e16acdf8504495ea7481637a1c8b9a8fe54b::cetus::CETUS')]: VERIFIED_SUI_TOKEN_ICONS.CETUS!,
  [normCoinKey('0xe1b45a0e641b9955a20aa0ad1c1f4ad86aad8afb07296d4085e349a50e90bdca::blue::BLUE')]: VERIFIED_SUI_TOKEN_ICONS.BLUE!,
  [normCoinKey('0xfa7ac3951fdca92c5200d468d31a365eb03b2be9936fde615e69f0c1274ad3a0::BLUB::BLUB')]: VERIFIED_SUI_TOKEN_ICONS.BLUB!,
  [normCoinKey('0x8993129d72e733985f7f1a00396cbd055bad6f817fee36576ce483c8bbb8b87b::sudeng::SUDENG')]: VERIFIED_SUI_TOKEN_ICONS.HIPPO!,
  [normCoinKey('0x76cb819b01abed502bee8a702b4c2d547532c12f25001c9dea795a5e631c26f1::fud::FUD')]: VERIFIED_SUI_TOKEN_ICONS.FUD!,
  [normCoinKey('0x5145494a5f5100e645e4b0aa950fa6b68f614e8c59e17bc5ded3495123a79178::ns::NS')]: VERIFIED_SUI_TOKEN_ICONS.NS!,
  [normCoinKey('0x7016aae72cfc67f2fadf55769c0a7dd54291a583b63051a5ed71081cce836ac6::sca::SCA')]: VERIFIED_SUI_TOKEN_ICONS.SCA!,
  [normCoinKey('0xb45fcfcc2cc07ce0702cc2d229621e046c906ef14d9b25e8e4d25f6e8763fef7::send::SEND')]: VERIFIED_SUI_TOKEN_ICONS.SEND!,
  [normCoinKey('0xf325ce1300e8dac124071d3152c5c5ee6174914f8bc2161e88329cf579246efc::afsui::AFSUI')]: VERIFIED_SUI_TOKEN_ICONS.AFSUI!,
  [normCoinKey('0xbde4ba4c2e274a60ce15c1cfff9e5c42e41654ac8b6d906a57efa4bd3c29f47d::hasui::HASUI')]: VERIFIED_SUI_TOKEN_ICONS.HASUI!,
  [normCoinKey('0x9f854b3ad20f8161ec0886f15f4a1752bf75d22261556f14cc8d3a1c5d50e529::magma::MAGMA')]: VERIFIED_SUI_TOKEN_ICONS.MAGMA!,
};

const LOFI_CDN_FALLBACK = LOFI_YETI_ICON_ONCHAIN;

const IPFS_GATEWAYS = [
  'https://ipfs.filebase.io/ipfs/',
  'https://gateway.pinata.cloud/ipfs/',
] as const;

function normalizeIconUrls(raw?: string | null): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('ipfs://')) {
    const cid = trimmed.slice('ipfs://'.length).replace(/^ipfs\//, '');
    return cid && /^[a-zA-Z0-9._\-/]+$/.test(cid)
      ? IPFS_GATEWAYS.map((gw) => `${gw}${cid}`)
      : [];
  }
  // Block protocol-relative `//evil.example` URLs while permitting local root paths.
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return [trimmed];
  }
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return [trimmed];
  }
  if (trimmed.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === 'https:' ? [parsed.toString()] : [];
    } catch {
      return [];
    }
  }
  return [];
}

function normalizeIconUrl(raw?: string | null): string | null {
  return normalizeIconUrls(raw)[0] ?? null;
}

const BRAND_COLORS: Record<string, { bg: string; fg: string }> = {
  SUI: { bg: '#0284C7', fg: '#FFFFFF' },
  LOFI: { bg: '#0EA5E9', fg: '#FFFFFF' },
  USDC: { bg: '#2775CA', fg: '#FFFFFF' },
  USDT: { bg: '#26A17B', fg: '#FFFFFF' },
  WAL: { bg: '#0F172A', fg: '#99EFE4' },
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

const iconCache = new Map<string, string | null>();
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

function getKnownIcon(symUpper: string, coinType?: string): string | null {
  if (coinType && coinType.includes('::')) {
    // Strictly match by exact normalized coinType so copycat tickers can NEVER wear official icons!
    return VERIFIED_BY_COINTYPE[normCoinKey(coinType)] ?? null;
  }
  return VERIFIED_SUI_TOKEN_ICONS[symUpper] ?? null;
}

async function resolveRemoteIcon(coinType: string, network: 'mainnet' | 'testnet'): Promise<string | null> {
  const key = `${network}:${normCoinKey(coinType)}`;
  if (iconCache.has(key)) return iconCache.get(key) ?? null;
  let pending = pendingIconRequests.get(key);
  if (!pending) {
    pending = (async () => {
      try {
        const meta = await getCoinMetadataLive(coinType, network);
        const safe = normalizeIconUrl(meta?.iconUrl);
        if (safe) {
          iconCache.set(key, safe);
          return safe;
        }
      } catch {
        // fallback below to DexScreener
      }
      if (network === 'mainnet') {
        try {
          const ds = await fetchDexScreenerTokenLive(coinType);
          const dsIcon = normalizeIconUrl(ds.iconUrl);
          if (dsIcon) {
            iconCache.set(key, dsIcon);
            return dsIcon;
          }
        } catch {
          // ignore
        }
      }
      iconCache.set(key, null);
      return null;
    })().finally(() => {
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
    return <span className="text-[0.68em] font-bold leading-none">$</span>;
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
  const candidates = React.useMemo(() => {
    const list: string[] = [];
    for (const u of normalizeIconUrls(iconUrl)) {
      if (!list.includes(u)) list.push(u);
    }
    const known = getKnownIcon(symUpper, coinType);
    if (known && !list.includes(known)) list.push(known);
    const isVerifiedLofi =
      symUpper === 'LOFI' &&
      (!coinType ||
        !coinType.includes('::') ||
        normCoinKey(coinType) ===
          normCoinKey('0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI'));
    if (isVerifiedLofi && !list.includes(LOFI_CDN_FALLBACK)) list.push(LOFI_CDN_FALLBACK);
    return list;
  }, [coinType, iconUrl, symUpper]);

  const [remoteUrl, setRemoteUrl] = React.useState<string | null>(null);
  const [failedUrls, setFailedUrls] = React.useState<Record<string, boolean>>({});

  React.useEffect(() => {
    setRemoteUrl(null);
    if (candidates.length > 0) return;
    if (!coinType || !coinType.includes('::')) return;
    let alive = true;
    void resolveRemoteIcon(coinType, network).then((url) => {
      if (alive && url) setRemoteUrl(url);
    }).catch(() => {});
    return () => {
      alive = false;
    };
  }, [candidates.length, coinType, network]);

  const allUrls = React.useMemo(
    () => (remoteUrl && !candidates.includes(remoteUrl) ? [...candidates, remoteUrl] : candidates),
    [candidates, remoteUrl],
  );
  const activeUrl = allUrls.find((u) => !failedUrls[u]) ?? null;

  const colors = BRAND_COLORS[symUpper] ?? hashColor(symUpper);
  const glyph = renderBrandGlyph(symUpper);
  const fontSize = Math.max(9, Math.round(size * 0.36));

  if (activeUrl) {
    return (
      <img
        src={activeUrl}
        alt={symUpper}
        width={size}
        height={size}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => {
          setFailedUrls((prev) => ({ ...prev, [activeUrl]: true }));
          if (coinType && coinType.includes('::') && !remoteUrl) {
            void resolveRemoteIcon(coinType, network).then((u) => {
              if (u && u !== activeUrl) setRemoteUrl(u);
            }).catch(() => {});
          }
        }}
        className={`shrink-0 rounded-full object-cover ${className}`}
        style={{
          width: size,
          height: size,
          border: '1px solid var(--line)',
          background: symUpper === 'DEEP' || symUpper === 'WAL' || symUpper === 'BLUB' ? '#0f172a' : 'var(--surface-inset)',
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
