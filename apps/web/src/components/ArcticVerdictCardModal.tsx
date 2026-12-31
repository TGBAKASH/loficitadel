import React from 'react';
import { Copy, Download, ExternalLink, RefreshCw, Share2, X } from 'lucide-react';
import { formatUsdCompact } from '@lofi-citadel/sui-engine';
import { drawQrOnCanvas } from '../lib/qrCanvas';
import { publishWalrusBlobDirect } from '../lib/liveDataClient';
import { useCitadelStore } from '../stores/useCitadelStore';

export interface VerdictCardInput {
  kind: 'wallet' | 'coin';
  network?: 'mainnet' | 'testnet';
  target: string;
  label: string;
  reclaimableSui?: number;
  spamDodged?: number;
  objectsCount?: number;
  portfolioUsd?: number;
  liquidityUsd?: number;
  verdict?: string;
  mystenBlocked?: boolean;
  hasActiveDenyCap?: boolean;
  hasMutableTreasuryCap?: boolean;
  exitRetentionPct?: number | null;
}

type CardAspect = 'x_16_9' | 'ig_4_5' | 'ig_9_16';

const BANNED_INSULT_RE =
  /\b(loser|losers|zero|crypto\s*zero|broke|idiot|idiots|poor|stupid|clown|clowns|rekt|spamming|spammer|trash|garbage|scammer|dumb|worthless|pathetic|moron|noob|poverty|failed)\b/i;

function buildSafeCopy(cardInput: VerdictCardInput, mode: 'flex' | 'roast'): { archetype: string; tagline: string } {
  if (cardInput.kind === 'wallet') {
    const rent = cardInput.reclaimableSui ?? 0;
    const spam = cardInput.spamDodged ?? 0;
    if (mode === 'roast') {
      return {
        archetype: rent > 0.05 ? 'Rent Philanthropist' : spam > 0 ? 'Scam-Dodging Yeti' : 'Clean-Ice Minimalist',
        tagline:
          rent > 0.05
            ? `Tipping Sui validators ${rent.toFixed(4)} SUI in empty coin rent — reclaim it at 0% fee.`
            : spam > 0
              ? `Sidestepped ${spam} sketchy airdrop(s) and kept crossing the glacier.`
              : 'Spotless Sui wallet — barely a speck of dust left to reclaim.',
      };
    }
    return {
      archetype: spam > 0 ? 'Blizzard Survivor' : 'Diamond-Glacier Holder',
      tagline: `${rent.toFixed(4)} SUI reclaimable · ${spam} risky object(s) flagged live.`,
    };
  }
  return {
    archetype:
      cardInput.verdict === 'AVOID'
        ? 'Thin Ice Warning'
        : cardInput.verdict === 'UNVERIFIED'
          ? 'Unverified Address'
          : (cardInput.liquidityUsd ?? 0) >= 250_000
            ? 'Deep Glacier Pool'
            : 'Early-Trail Scout',
    tagline:
      cardInput.verdict === 'UNVERIFIED'
        ? `Unable to verify ${cardInput.label} on Sui ${(cardInput.network ?? 'mainnet').toUpperCase()} — double-check the address.`
        : `${cardInput.label} checked live · ${cardInput.liquidityUsd ? `${formatUsdCompact(cardInput.liquidityUsd)} pool liquidity` : 'Liquidity unavailable'}.`,
  };
}

export const ArcticVerdictCardModal: React.FC<{
  open: boolean;
  input: VerdictCardInput | null;
  onClose: () => void;
}> = ({ open, input, onClose }) => {
  const setDistrict = useCitadelStore((s) => s.setDistrict);
  const setShieldTab = useCitadelStore((s) => s.setShieldTab);

  const [tone, setTone] = React.useState<'flex' | 'roast'>('flex');
  const [aspect, setAspect] = React.useState<CardAspect>('x_16_9');
  const [showUsd, setShowUsd] = React.useState(false); // Privacy-first: OFF by default
  const [busy, setBusy] = React.useState(false);
  const [archetype, setArchetype] = React.useState('Diamond-Glacier Holder');
  const [tagline, setTagline] = React.useState('Checking live Sui data…');
  const [provenance, setProvenance] = React.useState<string>('CHECKING LIVE');
  const [copiedMsg, setCopiedMsg] = React.useState<string | null>(null);
  const [anchoring, setAnchoring] = React.useState(false);
  const [anchoredBlobId, setAnchoredBlobId] = React.useState<string | null>(null);
  const [anchoredSha256, setAnchoredSha256] = React.useState<string | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);

  React.useEffect(() => {
    setAnchoredBlobId(null);
    setAnchoredSha256(null);
  }, [input?.target, input?.kind, input?.verdict]);

  const anchorReceiptToWalrus = React.useCallback(async () => {
    if (!input || anchoring) return;
    setAnchoring(true);
    try {
      const payload = JSON.stringify({
        schema: 'glacier-check-receipt/v1',
        kind: input.kind,
        network: input.network ?? 'mainnet',
        target: input.target,
        label: input.label,
        verdict: input.verdict ?? 'UNVERIFIED',
        archetype,
        liquidityUsd: input.liquidityUsd ?? null,
        exitRetentionPct: input.exitRetentionPct ?? null,
        mystenBlocked: Boolean(input.mystenBlocked),
        hasActiveDenyCap: Boolean(input.hasActiveDenyCap),
        hasMutableTreasuryCap: Boolean(input.hasMutableTreasuryCap),
        anchoredAtIso: new Date().toISOString(),
      });
      const bytes = new TextEncoder().encode(payload);
      const res = await publishWalrusBlobDirect(bytes, 'application/json', 1);
      if (res.live && res.blobId) {
        setAnchoredBlobId(res.blobId);
        setAnchoredSha256(res.sha256 ?? null);
        setCopiedMsg(
          `Anchored to Walrus Testnet: ${res.blobId.slice(0, 12)}…${res.sha256 ? ` (sha256:${res.sha256.slice(0, 10)}…)` : ''}`,
        );
      } else {
        setCopiedMsg(res.error ?? 'Walrus Testnet publisher unavailable right now.');
      }
    } catch {
      setCopiedMsg('Walrus Testnet anchor failed.');
    } finally {
      setAnchoring(false);
    }
  }, [input, anchoring, archetype]);

  const fetchSeqRef = React.useRef(0);

  const fetchCopy = React.useCallback(async (cardInput: VerdictCardInput, mode: 'flex' | 'roast') => {
    const seq = ++fetchSeqRef.current;
    const safe = buildSafeCopy(cardInput, mode);
    setArchetype(safe.archetype);
    setTagline(safe.tagline);
    setProvenance(cardInput.verdict === 'UNVERIFIED' ? 'UNVERIFIED' : 'CHECKING LIVE');
    setBusy(true);
    try {
      const res = await fetch('/api/edge/ai/roast-card', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          kind: cardInput.kind,
          network: cardInput.network ?? 'mainnet',
          label: cardInput.label,
          reclaimableSui: cardInput.reclaimableSui ?? 0,
          spamDodged: cardInput.spamDodged ?? 0,
          objectsCount: cardInput.objectsCount ?? 0,
          liquidityUsd: Math.round(cardInput.liquidityUsd ?? 0),
          verdict: cardInput.verdict,
        }),
      });
      if (seq !== fetchSeqRef.current) return;
      if (res.ok) {
        const j = (await res.json()) as { archetype?: string; tagline?: string; provenance?: string };
        if (seq !== fetchSeqRef.current) return;
        if (j.archetype && j.tagline && !BANNED_INSULT_RE.test(j.archetype) && !BANNED_INSULT_RE.test(j.tagline)) {
          setArchetype(j.archetype);
          setTagline(j.tagline);
          setProvenance(
            cardInput.verdict === 'UNVERIFIED'
              ? 'UNVERIFIED'
              : j.provenance === 'LIVE_WORKERS_AI'
                ? 'LIVE AI'
                : 'ON-CHAIN DATA',
          );
          return;
        }
      }
    } catch {
      // Offline / Vite preview fallback grounded strictly in real stats
    } finally {
      if (seq === fetchSeqRef.current) setBusy(false);
    }
    if (seq !== fetchSeqRef.current) return;
    setArchetype(safe.archetype);
    setTagline(safe.tagline);
    setProvenance(cardInput.verdict === 'UNVERIFIED' ? 'UNVERIFIED' : 'ON-CHAIN DATA');
  }, []);

  const latestInputRef = React.useRef<VerdictCardInput | null>(input);
  latestInputRef.current = input;
  const roundedLiqUsd = Math.round(input?.liquidityUsd ?? 0);
  const inputKind = input?.kind;
  const inputNetwork = input?.network;
  const inputTarget = input?.target;
  const inputLabel = input?.label;
  const inputVerdict = input?.verdict;

  React.useEffect(() => {
    if (!open || !latestInputRef.current) return;
    void fetchCopy(latestInputRef.current, tone);
  }, [open, inputKind, inputNetwork, inputTarget, inputLabel, inputVerdict, roundedLiqUsd, tone, fetchCopy]);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://loficitadel.tgbakash64.workers.dev';
  const netQuery = input?.network === 'testnet' ? '?net=testnet' : '';
  const shareUrl = input ? `${origin}/card/${encodeURIComponent(input.target)}${netQuery}` : origin;
  const displaySlug = input
    ? input.target.length > 26
      ? `${input.target.slice(0, 12)}…${input.target.slice(-8)}`
      : input.target
    : '';
  // Never silently truncate full coinType/address to a colliding ticker URL!
  // Use raw canonical `::` path form if it fits QR Version 6-L (134 bytes); otherwise skip QR honestly.
  const canonicalPathUrl = input ? `${origin}/card/${input.target}${netQuery}` : origin;
  const enc = new TextEncoder();
  const qrPayload =
    enc.encode(shareUrl).byteLength <= 134
      ? shareUrl
      : enc.encode(canonicalPathUrl).byteLength <= 134
        ? canonicalPathUrl
        : null;

  // High-DPI Midnight Aurora Canvas Renderer (16:9 X, 4:5 IG Feed, 9:16 IG Story)
  React.useEffect(() => {
    if (!open || !input || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const W = aspect === 'x_16_9' ? 1200 : 1080;
    const H = aspect === 'x_16_9' ? 675 : aspect === 'ig_4_5' ? 1350 : 1920;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const isWide = aspect === 'x_16_9';
    const isStory = aspect === 'ig_9_16';

    // Deep midnight backdrop + subtle polar aurora glow
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#050c17');
    bg.addColorStop(0.55, '#0a182b');
    bg.addColorStop(1, '#07101d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const aurora = ctx.createRadialGradient(W * 0.82, H * 0.18, 20, W * 0.82, H * 0.18, W * 0.55);
    aurora.addColorStop(0, tone === 'roast' ? 'rgba(229, 154, 60, 0.22)' : 'rgba(124, 196, 223, 0.22)');
    aurora.addColorStop(0.6, 'rgba(14, 104, 79, 0.08)');
    aurora.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aurora;
    ctx.fillRect(0, 0, W, H);

    // Subtle mountain ridge silhouette
    ctx.fillStyle = 'rgba(188, 214, 236, 0.05)';
    ctx.beginPath();
    ctx.moveTo(0, H);
    ctx.lineTo(0, H * 0.78);
    ctx.lineTo(W * 0.24, H * 0.64);
    ctx.lineTo(W * 0.45, H * 0.74);
    ctx.lineTo(W * 0.72, H * 0.58);
    ctx.lineTo(W, H * 0.73);
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();

    // Outer ice hairline frame
    ctx.strokeStyle = 'rgba(188, 214, 236, 0.22)';
    ctx.lineWidth = 2;
    ctx.strokeRect(36, 36, W - 72, H - 72);

    const padX = isWide ? 80 : 80;
    const headerY = isWide ? 96 : isStory ? 180 : 120;

    ctx.fillStyle = '#7cc4df';
    ctx.font = '600 20px "Plus Jakarta Sans", system-ui, sans-serif';
    const netLabel = (input.network ?? 'mainnet').toUpperCase();
    const isFlagged = Boolean(input.mystenBlocked || input.verdict === 'AVOID');
    ctx.fillText(`GLACIER  ·  SUI ${netLabel} ${isFlagged ? 'ALERT' : 'CHECK'}`, padX, headerY);

    ctx.fillStyle = tone === 'roast' ? '#f2b461' : '#5ec29f';
    ctx.font = '600 18px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = 'right';
    ctx.fillText(tone === 'roast' ? 'YETI ROAST MODE' : 'ARCTIC FLEX MODE', W - padX, headerY);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#93abc4';
    ctx.font = '500 22px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText(`${input.kind === 'wallet' ? 'WALLET' : 'TOKEN'}  ${displaySlug}`, padX, headerY + 54);

    // Hero Archetype headline
    const heroY = isWide ? 248 : isStory ? 440 : 340;
    ctx.fillStyle = '#f4f7fb';
    ctx.font = isWide ? '400 72px Georgia, "Times New Roman", serif' : '400 84px Georgia, "Times New Roman", serif';
    ctx.fillText(archetype, padX, heroY);

    // Wrapped tagline
    ctx.fillStyle = '#c0d2e6';
    ctx.font = isWide ? '400 26px "Plus Jakarta Sans", system-ui, sans-serif' : '400 34px "Plus Jakarta Sans", system-ui, sans-serif';
    const maxLineW = W - padX * 2;
    const words = tagline.split(' ');
    let line = '';
    let ly = heroY + (isWide ? 54 : 74);
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width > maxLineW) {
        ctx.fillText(line, padX, ly);
        line = w;
        ly += isWide ? 36 : 48;
      } else {
        line = test;
      }
    }
    if (line) ctx.fillText(line, padX, ly);

    // Verified on-chain safety badges
    const metrics: Array<{ label: string; value: string; accent?: string }> =
      input.kind === 'wallet'
        ? [
            { label: 'FREE SUI RENT WAITING', value: `${(input.reclaimableSui ?? 0).toFixed(4)} SUI`, accent: '#f2b461' },
            { label: 'SCAM / SPAM FLAGGED', value: String(input.spamDodged ?? 0), accent: (input.spamDodged ?? 0) > 0 ? '#f28397' : '#5ec29f' },
            showUsd && input.portfolioUsd
              ? { label: 'PORTFOLIO VALUE', value: formatUsdCompact(input.portfolioUsd) }
              : { label: 'OBJECTS INSPECTED', value: String(input.objectsCount ?? 0) },
          ]
        : [
            {
              label: 'SAFETY / MYSTEN STATUS',
              value: input.mystenBlocked ? 'BLOCKLISTED' : input.verdict ?? 'CHECKED',
              accent:
                input.mystenBlocked || input.verdict === 'AVOID'
                  ? '#f28397'
                  : input.verdict === 'CAUTION' || input.verdict === 'UNVERIFIED'
                    ? '#f2b461'
                    : '#5ec29f',
            },
            {
              label: 'MINT / FREEZE CAPS',
              value:
                input.verdict === 'UNVERIFIED'
                  ? 'UNVERIFIED'
                  : input.hasActiveDenyCap
                    ? 'FREEZE LIVE'
                    : input.hasMutableTreasuryCap
                      ? 'MINTABLE'
                      : 'NONE / LOCKED',
              accent:
                input.hasActiveDenyCap
                  ? '#f28397'
                  : input.verdict === 'UNVERIFIED' || input.hasMutableTreasuryCap
                    ? '#f2b461'
                    : '#5ec29f',
            },
            {
              label: input.exitRetentionPct !== null && input.exitRetentionPct !== undefined ? 'EXIT RETENTION / LIQ' : 'POOL LIQUIDITY',
              value:
                input.exitRetentionPct !== null && input.exitRetentionPct !== undefined
                  ? `${input.exitRetentionPct.toFixed(1)}% · ${input.liquidityUsd ? formatUsdCompact(input.liquidityUsd) : 'Unavail.'}`
                  : input.liquidityUsd
                    ? formatUsdCompact(input.liquidityUsd)
                    : 'Unverified',
            },
          ];

    const gridY = isWide ? 415 : isStory ? 920 : 720;
    const cols = isWide ? 3 : 1;
    const cellW = (W - padX * 2) / cols;
    metrics.forEach((m, idx) => {
      const mx = isWide ? padX + idx * cellW : padX;
      const my = isWide ? gridY : gridY + idx * (isStory ? 180 : 145);
      ctx.fillStyle = 'rgba(188, 214, 236, 0.14)';
      ctx.fillRect(mx, my - 26, isWide ? cellW - 28 : W - padX * 2, 2);
      ctx.fillStyle = '#8fa6bf';
      ctx.font = '600 15px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(m.label, mx, my + 8);
      ctx.fillStyle = m.accent ?? '#f4f7fb';
      ctx.font = isWide ? '600 28px "JetBrains Mono", ui-monospace, monospace' : '600 44px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillText(m.value, mx, my + (isWide ? 52 : 66));
    });

    // Footer viral CTA + real scannable QR code linking to `/card/<target>`
    const qrSize = isWide ? 104 : isStory ? 180 : 136;
    const footY = isWide ? H - 78 : isStory ? H - 170 : H - 108;
    const qrX = W - padX - qrSize;
    const qrY = H - (isWide ? 152 : isStory ? 280 : 204);
    const drewQr = qrPayload ? drawQrOnCanvas(ctx, qrPayload, qrX, qrY, qrSize) : false;
    if (!drewQr) {
      ctx.fillStyle = 'rgba(188, 214, 236, 0.08)';
      ctx.strokeStyle = 'rgba(188, 214, 236, 0.25)';
      ctx.lineWidth = 1.5;
      ctx.fillRect(qrX, qrY, qrSize, qrSize);
      ctx.strokeRect(qrX, qrY, qrSize, qrSize);
      ctx.fillStyle = '#93abc4';
      ctx.font = '600 12px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('URL TOO LONG', qrX + qrSize / 2, qrY + qrSize / 2 - 6);
      ctx.fillText('USE COPY LINK', qrX + qrSize / 2, qrY + qrSize / 2 + 12);
      ctx.textAlign = 'left';
    }

    ctx.fillStyle = '#7cc4df';
    ctx.font = isWide ? '600 19px "Plus Jakarta Sans", system-ui, sans-serif' : '600 24px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('Check your own wallet rent (0% fee) & coin safety:', padX, footY - 12);
    ctx.fillStyle = '#f4f7fb';
    ctx.font = isWide ? '500 20px "JetBrains Mono", ui-monospace, monospace' : '500 22px "JetBrains Mono", ui-monospace, monospace';
    const hostLabel = origin.replace(/^https?:\/\//, '');
    ctx.fillText(`${hostLabel}/card/${displaySlug}`.slice(0, isWide ? 52 : 42), padX, footY + 20);
  }, [open, input, tone, aspect, showUsd, archetype, tagline, displaySlug, origin, qrPayload]);

  if (!open || !input) return null;

  // No unverified @mention handle until user provides their official X handle
  const tweetText =
    input.kind === 'wallet'
      ? `My Sui wallet got "${archetype}" on GLACIER — ${(input.reclaimableSui ?? 0).toFixed(4)} SUI locked rent waiting to claim (0% fee). Check yours free:`
      : `Checked $${input.label} live on GLACIER: "${archetype}" — ${tagline}`;
  const xIntentUrl = `https://x.com/intent/tweet?text=${encodeURIComponent(tweetText)}&url=${encodeURIComponent(shareUrl)}`;

  const downloadPng = () => {
    const c = canvasRef.current;
    if (!c) return;
    const link = document.createElement('a');
    link.download = `glacier-${tone}-${input.label.toLowerCase().replace(/[^a-z0-9]/g, '')}-${aspect}.png`;
    link.href = c.toDataURL('image/png');
    link.click();
    setCopiedMsg('PNG downloaded!');
    window.setTimeout(() => setCopiedMsg(null), 2000);
  };

  const copyImage = async () => {
    const c = canvasRef.current;
    if (!c) return;
    try {
      const blob = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, 'image/png'));
      if (blob && typeof ClipboardItem !== 'undefined') {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setCopiedMsg('Image copied! Paste into X or Instagram.');
      } else {
        await navigator.clipboard.writeText(shareUrl);
        setCopiedMsg('Share link copied!');
      }
    } catch {
      await navigator.clipboard?.writeText(shareUrl).catch(() => {});
      setCopiedMsg('Share link copied!');
    }
    window.setTimeout(() => setCopiedMsg(null), 2400);
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-4"
      style={{ background: 'rgba(4, 9, 18, 0.78)', backdropFilter: 'blur(8px)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Shareable Arctic Verdict Card"
    >
      <div
        className="max-h-[92dvh] w-full max-w-[820px] space-y-4 overflow-y-auto rounded-xl p-4 sm:p-5"
        style={{ background: 'var(--surface-raised)', border: '1px solid var(--line-strong)', color: 'var(--text-primary)' }}
      >
        <div className="flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Share2 className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
            <h3 className="text-sm font-semibold">Shareable Arctic Verdict Card</h3>
            <span className="tabular-mono shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[9.5px] font-semibold" style={{ background: 'var(--surface-inset)', color: 'var(--text-muted)' }}>
              {busy ? 'Generating…' : provenance}
            </span>
          </div>
          <button type="button" onClick={onClose} aria-label="Close share card modal" className="btn-secondary inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTone('flex')}
              className="rounded-md px-3 py-1 font-medium"
              style={tone === 'flex' ? { background: 'var(--btn-bg)', color: 'var(--btn-fg)' } : { background: 'var(--surface-inset)', color: 'var(--text-secondary)' }}
            >
              Arctic Flex
            </button>
            <button
              type="button"
              onClick={() => setTone('roast')}
              className="rounded-md px-3 py-1 font-medium"
              style={tone === 'roast' ? { background: 'var(--hearth-amber-bright)', color: '#07101d' } : { background: 'var(--surface-inset)', color: 'var(--text-secondary)' }}
            >
              Yeti Roast
            </button>
            <span className="mx-1 opacity-30">|</span>
            <button
              type="button"
              onClick={() => setAspect('x_16_9')}
              className="rounded-md px-2.5 py-1 text-[11px]"
              style={aspect === 'x_16_9' ? { background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--accent-line)' } : { background: 'var(--surface-inset)', color: 'var(--text-secondary)' }}
            >
              X (16:9)
            </button>
            <button
              type="button"
              onClick={() => setAspect('ig_4_5')}
              className="rounded-md px-2.5 py-1 text-[11px]"
              style={aspect === 'ig_4_5' ? { background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--accent-line)' } : { background: 'var(--surface-inset)', color: 'var(--text-secondary)' }}
            >
              IG Feed (4:5)
            </button>
            <button
              type="button"
              onClick={() => setAspect('ig_9_16')}
              className="rounded-md px-2.5 py-1 text-[11px]"
              style={aspect === 'ig_9_16' ? { background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--accent-line)' } : { background: 'var(--surface-inset)', color: 'var(--text-secondary)' }}
            >
              IG Story (9:16)
            </button>
          </div>

          <div className="flex items-center gap-3">
            {input.kind === 'wallet' && (
              <label className="flex cursor-pointer items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                <input type="checkbox" checked={showUsd} onChange={(e) => setShowUsd(e.target.checked)} />
                Show USD $
              </label>
            )}
            <button type="button" onClick={() => void fetchCopy(input, tone)} className="inline-flex items-center gap-1 text-[11px] hover:underline" style={{ color: 'var(--accent)' }}>
              <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} /> Reroll
            </button>
          </div>
        </div>

        <div className="flex justify-center overflow-hidden rounded-lg border p-2" style={{ borderColor: 'var(--line)', background: '#050c17' }}>
          <canvas
            ref={canvasRef}
            className="h-auto max-h-[420px] w-auto max-w-full rounded"
            aria-label={`GLACIER ${tone} card for ${input.label}`}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[11px]" style={{ color: 'var(--ok)' }}>{copiedMsg ?? 'Privacy-safe default: USD net worth hidden.'}</span>
            <button
              type="button"
              onClick={() => {
                onClose();
                setShieldTab('cleaner');
                setDistrict('shield');
              }}
              className="text-[11px] font-medium hover:underline"
              style={{ color: 'var(--accent)' }}
            >
              Check Your Own Wallet Free →
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {anchoredBlobId ? (
              <a
                href={`https://aggregator.walrus-testnet.walrus.space/v1/blobs/${encodeURIComponent(anchoredBlobId)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[11px] font-medium"
                title={anchoredSha256 ? `SHA-256: ${anchoredSha256}` : 'Open Walrus Testnet receipt'}
              >
                Walrus: {anchoredBlobId.slice(0, 8)}… <ExternalLink className="h-3 w-3" />
              </a>
            ) : (
              <button
                type="button"
                onClick={() => void anchorReceiptToWalrus()}
                disabled={anchoring}
                className="btn-secondary inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[11px] font-medium disabled:opacity-60"
                title="Uploads a JSON check receipt (SHA-256) to Walrus Testnet storage"
              >
                {anchoring ? 'Anchoring…' : 'Anchor Check Receipt (SHA-256 · Walrus Testnet)'}
              </button>
            )}
            <button type="button" onClick={() => void copyImage()} className="btn-secondary inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium">
              <Copy className="h-3.5 w-3.5" /> Copy Image
            </button>
            <button type="button" onClick={downloadPng} className="btn-secondary inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium">
              <Download className="h-3.5 w-3.5" /> Download PNG
            </button>
            <a
              href={xIntentUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-xs font-medium"
            >
              Post on X <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
