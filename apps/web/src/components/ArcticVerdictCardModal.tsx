import React from 'react';
import { Copy, Download, ExternalLink, RefreshCw, Share2, X } from 'lucide-react';
import { formatUsdCompact } from '@lofi-citadel/sui-engine';

export interface VerdictCardInput {
  kind: 'wallet' | 'coin';
  target: string;
  label: string;
  reclaimableSui?: number;
  spamDodged?: number;
  objectsCount?: number;
  portfolioUsd?: number;
  liquidityUsd?: number;
  verdict?: string;
}

type CardAspect = 'x_16_9' | 'ig_4_5';

export const ArcticVerdictCardModal: React.FC<{
  open: boolean;
  input: VerdictCardInput | null;
  onClose: () => void;
}> = ({ open, input, onClose }) => {
  const [tone, setTone] = React.useState<'flex' | 'roast'>('flex');
  const [aspect, setAspect] = React.useState<CardAspect>('x_16_9');
  const [showUsd, setShowUsd] = React.useState(false); // Privacy-first: OFF by default!
  const [busy, setBusy] = React.useState(false);
  const [archetype, setArchetype] = React.useState('Diamond Yeti');
  const [tagline, setTagline] = React.useState('Verified live on Sui Mainnet — zero guesswork.');
  const [provenance, setProvenance] = React.useState<string>('DETERMINISTIC');
  const [copiedMsg, setCopiedMsg] = React.useState<string | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);

  const fetchCopy = React.useCallback(async (cardInput: VerdictCardInput, mode: 'flex' | 'roast') => {
    setBusy(true);
    try {
      const res = await fetch('/api/edge/ai/roast-card', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          kind: cardInput.kind,
          label: cardInput.label,
          reclaimableSui: cardInput.reclaimableSui ?? 0,
          spamDodged: cardInput.spamDodged ?? 0,
          objectsCount: cardInput.objectsCount ?? 0,
          liquidityUsd: cardInput.liquidityUsd ?? 0,
          verdict: cardInput.verdict,
        }),
      });
      if (res.ok) {
        const j = (await res.json()) as { archetype?: string; tagline?: string; provenance?: string };
        if (j.archetype) setArchetype(j.archetype);
        if (j.tagline) setTagline(j.tagline);
        setProvenance(j.provenance === 'LIVE_WORKERS_AI' ? 'WORKERS AI' : 'VERIFIED STATS');
        return;
      }
    } catch {
      // Offline / Vite preview fallback grounded strictly in real stats
    } finally {
      setBusy(false);
    }
    if (cardInput.kind === 'wallet') {
      const rent = cardInput.reclaimableSui ?? 0;
      const spam = cardInput.spamDodged ?? 0;
      if (mode === 'roast') {
        setArchetype(rent > 0.05 ? 'Rent Philanthropist' : spam > 0 ? 'Spam Magnet Yeti' : 'Clean-Ice Minimalist');
        setTagline(
          rent > 0.05
            ? `Leaving ${rent.toFixed(4)} SUI locked in empty coin accounts like a charity.`
            : spam > 0
              ? `Dodged ${spam} sketchy airdrop(s) and somehow kept walking.`
              : 'Spotless Sui wallet — barely gave the Yeti anything to roast.',
        );
      } else {
        setArchetype(spam > 0 ? 'Blizzard Survivor' : 'Diamond Yeti');
        setTagline(`${rent.toFixed(4)} SUI reclaimable · ${spam} risky object(s) flagged live.`);
      }
    } else {
      setArchetype(cardInput.verdict === 'AVOID' ? 'Thin Ice Alert' : 'Arctic Outpost');
      setTagline(`${cardInput.label} checked live · ${cardInput.liquidityUsd ? formatUsdCompact(cardInput.liquidityUsd) : 'Live'} pool cash.`);
    }
    setProvenance('VERIFIED STATS');
  }, []);

  React.useEffect(() => {
    if (!open || !input) return;
    void fetchCopy(input, tone);
  }, [open, input, tone, fetchCopy]);

  // High-DPI Svalbard Midnight Aurora Canvas Renderer (1200x675 X or 1080x1350 Instagram)
  React.useEffect(() => {
    if (!open || !input || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const W = aspect === 'x_16_9' ? 1200 : 1080;
    const H = aspect === 'x_16_9' ? 675 : 1350;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Deep Svalbard midnight backdrop + subtle polar aurora glow (zero generic neon slop)
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#050c17');
    bg.addColorStop(0.55, '#0a182b');
    bg.addColorStop(1, '#07101d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const aurora = ctx.createRadialGradient(W * 0.82, H * 0.18, 20, W * 0.82, H * 0.18, W * 0.55);
    aurora.addColorStop(0, tone === 'roast' ? 'rgba(229, 154, 60, 0.20)' : 'rgba(124, 196, 223, 0.22)');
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

    const padX = aspect === 'x_16_9' ? 84 : 80;
    const headerY = aspect === 'x_16_9' ? 100 : 120;

    // Brand mark
    ctx.fillStyle = '#7cc4df';
    ctx.font = '600 20px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('GLACIER  ·  SUI MAINNET VERIFIED', padX, headerY);

    ctx.fillStyle = tone === 'roast' ? '#f2b461' : '#5ec29f';
    ctx.font = '600 18px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = 'right';
    ctx.fillText(tone === 'roast' ? 'YETI ROAST MODE' : 'ARCTIC FLEX MODE', W - padX, headerY);
    ctx.textAlign = 'left';

    // Target snippet
    const shortTarget =
      input.target.length > 26 ? `${input.target.slice(0, 12)}…${input.target.slice(-8)}` : input.target;
    ctx.fillStyle = '#93abc4';
    ctx.font = '500 22px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText(`${input.kind === 'wallet' ? 'WALLET' : 'TOKEN'}  ${shortTarget}`, padX, headerY + 56);

    // Hero Archetype headline
    const heroY = aspect === 'x_16_9' ? 260 : 340;
    ctx.fillStyle = '#f4f7fb';
    ctx.font = aspect === 'x_16_9' ? '400 74px Georgia, "Times New Roman", serif' : '400 84px Georgia, "Times New Roman", serif';
    ctx.fillText(archetype, padX, heroY);

    // Wrapped tagline
    ctx.fillStyle = '#c0d2e6';
    ctx.font = aspect === 'x_16_9' ? '400 28px "Plus Jakarta Sans", system-ui, sans-serif' : '400 34px "Plus Jakarta Sans", system-ui, sans-serif';
    const maxLineW = W - padX * 2;
    const words = tagline.split(' ');
    let line = '';
    let ly = heroY + (aspect === 'x_16_9' ? 56 : 74);
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width > maxLineW) {
        ctx.fillText(line, padX, ly);
        line = w;
        ly += aspect === 'x_16_9' ? 38 : 48;
      } else {
        line = test;
      }
    }
    if (line) ctx.fillText(line, padX, ly);

    // 3 Verified On-Chain Metric Pillars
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
            { label: 'SAFETY VERDICT', value: input.verdict ?? 'CHECKED', accent: input.verdict === 'AVOID' ? '#f28397' : '#5ec29f' },
            { label: 'POOL LIQUIDITY', value: input.liquidityUsd ? formatUsdCompact(input.liquidityUsd) : 'Unverified' },
            { label: 'TOKEN', value: input.label.slice(0, 10) },
          ];

    const gridY = aspect === 'x_16_9' ? 445 : 740;
    const cols = aspect === 'x_16_9' ? 3 : 1;
    const cellW = (W - padX * 2) / cols;
    metrics.forEach((m, idx) => {
      const mx = aspect === 'x_16_9' ? padX + idx * cellW : padX;
      const my = aspect === 'x_16_9' ? gridY : gridY + idx * 145;
      ctx.fillStyle = 'rgba(188, 214, 236, 0.14)';
      ctx.fillRect(mx, my - 26, aspect === 'x_16_9' ? cellW - 28 : W - padX * 2, 2);
      ctx.fillStyle = '#8fa6bf';
      ctx.font = '600 16px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(m.label, mx, my + 8);
      ctx.fillStyle = m.accent ?? '#f4f7fb';
      ctx.font = aspect === 'x_16_9' ? '600 36px "JetBrains Mono", ui-monospace, monospace' : '600 46px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillText(m.value, mx, my + (aspect === 'x_16_9' ? 58 : 68));
    });

    // Footer viral CTA
    const footY = H - 72;
    ctx.fillStyle = '#7cc4df';
    ctx.font = '600 20px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('Check your own wallet rent (0% fee) & coin safety:', padX, footY - 12);
    ctx.fillStyle = '#f4f7fb';
    ctx.font = '500 22px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText('loficitadel.tgbakash64.workers.dev/card', padX, footY + 20);
  }, [open, input, tone, aspect, showUsd, archetype, tagline]);

  if (!open || !input) return null;

  const shareUrl = `${typeof window !== 'undefined' ? window.location.origin : 'https://loficitadel.tgbakash64.workers.dev'}/card/${encodeURIComponent(input.target)}`;
  const tweetText =
    input.kind === 'wallet'
      ? `My Sui wallet got graded "${archetype}" on @GLACIER — ${(input.reclaimableSui ?? 0).toFixed(4)} SUI locked rent waiting to claim (0% fee). Check yours:`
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
        className="max-h-[92vh] w-full max-w-[780px] space-y-4 overflow-y-auto rounded-xl p-5"
        style={{ background: 'var(--surface-raised)', border: '1px solid var(--line-strong)', color: 'var(--text-primary)' }}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Share2 className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            <h3 className="text-sm font-semibold">Shareable Arctic Verdict Card</h3>
            <span className="tabular-mono rounded px-1.5 py-0.5 text-[9.5px] font-semibold" style={{ background: 'var(--surface-inset)', color: 'var(--text-muted)' }}>
              {busy ? 'Generating…' : provenance}
            </span>
          </div>
          <button type="button" onClick={onClose} aria-label="Close share card modal" className="btn-secondary inline-flex h-8 w-8 items-center justify-center rounded-full">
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
              X / Twitter (16:9)
            </button>
            <button
              type="button"
              onClick={() => setAspect('ig_4_5')}
              className="rounded-md px-2.5 py-1 text-[11px]"
              style={aspect === 'ig_4_5' ? { background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--accent-line)' } : { background: 'var(--surface-inset)', color: 'var(--text-secondary)' }}
            >
              Instagram (4:5)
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
            aria-label={`GLACIER ${tone} card preview for ${input.label}`}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px]" style={{ color: 'var(--ok)' }}>{copiedMsg ?? 'Privacy-safe default: USD net worth hidden.'}</span>
          <div className="flex flex-wrap items-center gap-2">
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
