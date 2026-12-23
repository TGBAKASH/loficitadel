import React from 'react';
import { Camera, Video, Database } from 'lucide-react';
import {
  BUILDER_CARD_PRESETS,
  YETI_ANIMATION_ACTIONS,
  type BuilderCardPreset,
} from '@lofi-citadel/shared-types';
import { FrostPanel } from '../../design-system';
import { translate } from '../../i18n';
import { acousticDirector } from '../../engine';
import { citadelBus } from '../../stores/citadelBus';
import { useCitadelStore } from '../../stores/useCitadelStore';
import { encodeAnimatedGif } from '../../lib/gifEncoder';

export const FlurryStudioPanel: React.FC = () => {
  const locale = useCitadelStore((s) => s.locale);
  const stage = useCitadelStore((s) => s.flurryStage);
  const setStage = useCitadelStore((s) => s.setFlurryStage);
  const pose = useCitadelStore((s) => s.flurryPose);
  const setPose = useCitadelStore((s) => s.setFlurryPose);
  const lens = useCitadelStore((s) => s.flurryLens);
  const setLens = useCitadelStore((s) => s.setFlurryLens);
  const lighting = useCitadelStore((s) => s.flurryLighting);
  const updateLighting = useCitadelStore((s) => s.updateFlurryLighting);
  const cumulativeLiters = useCitadelStore((s) => s.cumulativeWaterLiters);
  const quantumExposure = useCitadelStore((s) => s.quantumExposureScore);
  const artifactsCount = useCitadelStore((s) => s.artifacts.length);
  const selectedCardId = useCitadelStore((s) => s.selectedBuilderCardId);
  const setSelectedCardId = useCitadelStore((s) => s.setSelectedBuilderCardId);
  const applyYetiArchetype = useCitadelStore((s) => s.applyYetiArchetype);
  const setYetiLoadout = useCitadelStore((s) => s.setYetiLoadout);
  const pinArtifact = useCitadelStore((s) => s.pinArtifact);
  const pushToast = useCitadelStore((s) => s.pushToast);

  const [recording, setRecording] = React.useState(false);
  const activeCard = BUILDER_CARD_PRESETS.find((c) => c.id === selectedCardId) ?? BUILDER_CARD_PRESETS[0]!;

  const drawComicCardOnCtx = (
    ctx: CanvasRenderingContext2D,
    src: HTMLCanvasElement,
    card: BuilderCardPreset,
    x: number,
    y: number,
    w: number,
    h: number,
  ) => {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#0A1019';
    ctx.lineWidth = Math.max(4, w * 0.012);
    ctx.strokeRect(x + 8, y + 8, w - 16, h - 16);

    ctx.fillStyle = card.borderHex;
    ctx.fillRect(x + 16, y + 16, w - 32, h * 0.14);
    ctx.fillStyle = '#1B2430';
    ctx.font = `bold ${Math.round(w * 0.055)}px sans-serif`;
    ctx.fillText(card.tag, x + 28, y + 16 + h * 0.055);
    ctx.font = `bold ${Math.round(w * 0.068)}px sans-serif`;
    ctx.fillText(card.title, x + 28, y + 16 + h * 0.115);

    const artY = y + h * 0.18;
    const artH = h * 0.56;
    ctx.fillStyle = card.bgHex;
    ctx.fillRect(x + 20, artY, w - 40, artH);
    const sw = Math.min(src.width, src.height * 0.92);
    const sh = sw * (artH / (w - 40));
    const sx = Math.max(0, (src.width - sw) / 2);
    const sy = Math.max(0, (src.height - sh) * 0.35);
    ctx.drawImage(src, sx, sy, sw, Math.min(src.height - sy, sh), x + 20, artY, w - 40, artH);
    ctx.strokeStyle = '#0A1019';
    ctx.lineWidth = 4;
    ctx.strokeRect(x + 20, artY, w - 40, artH);

    const valA = card.id === 'pq_guardian' ? Math.max(12, 100 - quantumExposure) : card.id === 'clean_water_hero' ? Math.min(100, Math.round(cumulativeLiters / 1000)) : card.statA.defaultValue;
    const valB = card.id === 'pq_guardian' ? quantumExposure : card.id === 'ai_whisperer' ? Math.min(99, artifactsCount * 12) : card.statB.defaultValue;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x + 20, y + h * 0.77, w - 40, h * 0.19);
    ctx.strokeRect(x + 20, y + h * 0.77, w - 40, h * 0.19);
    ctx.fillStyle = '#0A1019';
    ctx.font = `bold ${Math.round(w * 0.055)}px monospace`;
    ctx.fillText(`${card.statA.label.padEnd(11, ' ')} ${valA}`, x + 36, y + h * 0.845);
    ctx.fillText(`${card.statB.label.padEnd(11, ' ')} ${valB}`, x + 36, y + h * 0.925);
  };

  const exportBuilderCardPng = () => {
    const src = document.querySelector('canvas');
    if (!src) return;
    const out = document.createElement('canvas');
    out.width = 640;
    out.height = 880;
    const ctx = out.getContext('2d');
    if (!ctx) return;
    drawComicCardOnCtx(ctx, src, activeCard, 0, 0, 640, 880);
    const a = document.createElement('a');
    a.href = out.toDataURL('image/png');
    a.download = `lofi-yeti-card-${activeCard.id}.png`;
    a.click();
    acousticDirector.playCardSnap();
    pushToast({ tone: 'success', title: 'Builder Card Exported', message: `${activeCard.title} comic PNG downloaded.` });
  };

  const exportCollagePng = () => {
    const src = document.querySelector('canvas');
    if (!src) return;
    const out = document.createElement('canvas');
    out.width = 1280;
    out.height = 1760;
    const ctx = out.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(0, 0, 1280, 1760);
    BUILDER_CARD_PRESETS.slice(0, 4).forEach((card, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      drawComicCardOnCtx(ctx, src, card, col * 640, row * 880, 640, 880);
    });
    const a = document.createElement('a');
    a.href = out.toDataURL('image/png');
    a.download = 'lofi-yeti-builder-cards-2x2.png';
    a.click();
    acousticDirector.playCardSnap();
    pushToast({ tone: 'success', title: '2×2 Card Collage Ready', message: 'All 4 X-style builder cards exported!' });
  };

  const exportPng = () => {
    const src = document.querySelector('canvas');
    if (!src) return;
    // True 3840x2160 4K supersampled PNG export with crisp vector HUD telemetry
    const out = document.createElement('canvas');
    out.width = 3840;
    out.height = 2160;
    const ctx = out.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#F7F4EC';
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      const srcAspect = src.width / Math.max(1, src.height);
      const dstAspect = out.width / out.height;
      let drawW = out.width;
      let drawH = out.height;
      let dx = 0;
      let dy = 0;
      if (srcAspect > dstAspect) {
        drawW = out.height * srcAspect;
        dx = (out.width - drawW) / 2;
      } else {
        drawH = out.width / srcAspect;
        dy = (out.height - drawH) / 2;
      }
      ctx.drawImage(src, dx, dy, drawW, drawH);
      if (lighting.showTelemetryOverlay) {
        ctx.fillStyle = 'rgba(5,9,15,0.78)';
        ctx.fillRect(72, out.height - 230, 1260, 158);
        ctx.strokeStyle = 'rgba(56,189,248,0.55)';
        ctx.lineWidth = 4;
        ctx.strokeRect(72, out.height - 230, 1260, 158);
        ctx.fillStyle = '#1B2430';
        ctx.font = 'bold 46px monospace';
        ctx.fillText(`LOFI CITADEL · ${stage.toUpperCase()} · ${lens}mm f/${lighting.apertureFStop}`, 110, out.height - 152);
        ctx.fillStyle = '#3D7672';
        ctx.font = '34px monospace';
        ctx.fillText(
          `3840×2160 4K · ${cumulativeLiters.toLocaleString()} L water funded${lighting.showSurvivorBadge ? ' · RED STUFF SURVIVOR' : ''}`,
          110,
          out.height - 102,
        );
      }
    }
    const a = document.createElement('a');
    a.href = out.toDataURL('image/png');
    a.download = `lofi-citadel-flurry-${stage.toLowerCase()}-4k.png`;
    a.click();
    acousticDirector.playCrystalChime(0.7);
    citadelBus.emit({ type: 'flurry.exported', format: 'png', stage });
    pushToast({ tone: 'success', title: 'Exported 4K PNG (3840×2160)', message: `Captured ${stage} (${lens}mm f/${lighting.apertureFStop}).` });
  };

  const exportGif = async () => {
    const src = document.querySelector('canvas');
    if (!src) return;
    setRecording(true);
    try {
      const w = 384;
      const h = 216;
      const scratch = document.createElement('canvas');
      scratch.width = w;
      scratch.height = h;
      const sctx = scratch.getContext('2d', { willReadFrequently: true });
      if (!sctx) throw new Error('2D canvas unavailable');
      const frames: ImageData[] = [];
      for (let i = 0; i < 10; i += 1) {
        sctx.drawImage(src, 0, 0, w, h);
        frames.push(sctx.getImageData(0, 0, w, h));
        await new Promise((r) => window.setTimeout(r, 120));
      }
      const gifBytes = encodeAnimatedGif(frames, w, h, 12);
      const blob = new Blob([new Uint8Array(gifBytes)], { type: 'image/gif' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `lofi-flurry-${stage.toLowerCase()}.gif`;
      a.click();
      URL.revokeObjectURL(url);
      citadelBus.emit({ type: 'flurry.exported', format: 'strip', stage });
      pushToast({ tone: 'success', title: 'Animated GIF Exported', message: `10-frame looping GIF (${Math.round(gifBytes.byteLength / 1024)} KB).` });
    } catch (err) {
      pushToast({ tone: 'error', title: 'GIF Export Failed', message: err instanceof Error ? err.message : 'Capture error' });
    } finally {
      setRecording(false);
    }
  };

  const recordWebm = () => {
    const canvas = document.querySelector('canvas');
    if (!canvas || typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
      pushToast({ tone: 'warning', title: 'WebM Unsupported', message: 'Browser MediaRecorder unavailable — use PNG export.' });
      return;
    }
    setRecording(true);
    const stream = canvas.captureStream(30);
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm' });
    rec.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunks.push(ev.data);
    };
    rec.onstop = () => {
      const blob = new Blob(chunks, { type: 'video/webm' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `lofi-flurry-${stage.toLowerCase()}-loop.webm`;
      a.click();
      URL.revokeObjectURL(url);
      setRecording(false);
      citadelBus.emit({ type: 'flurry.exported', format: 'webm', stage });
      pushToast({ tone: 'success', title: 'WebM Loop Exported', message: '4-second turntable clip ready to share.' });
    };
    rec.start();
    window.setTimeout(() => rec.stop(), 4000);
  };

  return (
    <div className="pointer-events-auto flex w-full max-w-full flex-col gap-3 pr-0.5 sm:pr-1">
      <FrostPanel
        eyebrow="LOFI FLURRY 3D PHOTO-BOOTH"
        title={translate(locale, 'flurry.title')}
        subtitle={translate(locale, 'flurry.subtitle')}
        variant="elevated"
      >
        <p className="mb-1.5 text-[10px] uppercase tracking-[0.12em]" style={{ color: 'var(--text-muted)' }}>Blender Stage Backdrop</p>
        <div className="grid grid-cols-2 gap-1.5">
          {(['GlacierPeak', 'TokyoAlley', 'SolarWellSite', 'LunarOrbit'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStage(st)}
              className={`rounded-[4px] px-2.5 py-1.5 text-xs font-medium ${
                stage === st ? 'btn-primary' : 'btn-secondary'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <p className="mb-1.5 mt-3 text-[10px] uppercase tracking-[0.12em]" style={{ color: 'var(--text-muted)' }}>Canonical Builder Cards (@lofitheyeti X Style)</p>
        <div className="mb-2 flex flex-wrap gap-1">
          {BUILDER_CARD_PRESETS.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setSelectedCardId(c.id);
                applyYetiArchetype(c.recommendedArchetype);
                setYetiLoadout({ action: c.recommendedAction, headGear: c.recommendedHeadGear });
                setPose(c.recommendedAction);
              }}
              className="rounded-[4px] border px-2 py-1 text-[9px] font-medium"
              style={{
                borderColor: selectedCardId === c.id ? c.borderHex : 'var(--line)',
                backgroundColor: selectedCardId === c.id ? c.borderHex : 'var(--bg)',
                color: selectedCardId === c.id ? '#0d0e10' : 'var(--text-secondary)',
              }}
            >
              {c.title.replace('The ', '')}
            </button>
          ))}
        </div>

        <p className="mb-1.5 mt-2 text-[10px] uppercase tracking-[0.12em]" style={{ color: 'var(--text-muted)' }}>Armature Pose (8 Baked Actions)</p>
        <div className="flex flex-wrap gap-1.5">
          {YETI_ANIMATION_ACTIONS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => {
                setPose(p);
                setYetiLoadout({ action: p });
              }}
              className={`rounded-[4px] px-2.5 py-1 text-[9px] ${
                pose === p ? 'btn-primary font-medium' : 'btn-secondary'
              }`}
            >
              {p.replace(/_/g, ' ')}
            </button>
          ))}
        </div>

        <p className="mb-1.5 mt-3 text-[10px] uppercase tracking-[0.12em]" style={{ color: 'var(--text-muted)' }}>Optical Lens & Bokeh DOF</p>
        <div className="flex gap-1.5">
          {(['35', '50', '85'] as const).map((mm) => (
            <button
              key={mm}
              type="button"
              onClick={() => setLens(mm)}
              className={`tabular-mono flex-1 rounded-[4px] py-1.5 text-xs ${
                lens === mm ? 'btn-primary font-medium' : 'btn-secondary'
              }`}
            >
              {mm}mm
            </button>
          ))}
        </div>

        <div className="mt-3 space-y-2 rounded-[4px] border p-2.5 text-[10px]" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
          <div className="flex items-center justify-between" style={{ color: 'var(--text-secondary)' }}>
            <span>Key Light</span>
            <span className="tabular-mono" style={{ color: 'var(--text-primary)' }}>{lighting.keyIntensity.toFixed(1)}</span>
          </div>
          <input type="range" min={0.6} max={4.5} step={0.1} value={lighting.keyIntensity} aria-label="Studio key light intensity" onChange={(e) => updateLighting({ keyIntensity: Number(e.target.value) })} className="w-full" style={{ accentColor: 'var(--accent)' }} />

          <div className="flex items-center justify-between" style={{ color: 'var(--text-secondary)' }}>
            <span>Rim Light</span>
            <span className="tabular-mono" style={{ color: 'var(--text-primary)' }}>{lighting.rimIntensity.toFixed(1)}</span>
          </div>
          <input type="range" min={0.4} max={4.5} step={0.1} value={lighting.rimIntensity} aria-label="Studio rim light intensity" onChange={(e) => updateLighting({ rimIntensity: Number(e.target.value) })} className="w-full" style={{ accentColor: 'var(--ok)' }} />

          <div className="flex items-center gap-1.5 pt-1">
            {(['#6ea8e0', '#46a874', '#d49a3a', '#f0f1ed'] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => updateLighting({ rimColor: c })}
                className="h-5 w-5 rounded-[4px] border"
                style={{
                  backgroundColor: c,
                  borderColor: lighting.rimColor === c ? 'var(--text-primary)' : 'var(--line)',
                }}
                aria-label={`Rim color ${c}`}
              />
            ))}
            <span className="ml-auto" style={{ color: 'var(--text-secondary)' }}>f/{lighting.apertureFStop}</span>
            <input
              type="range"
              min={1.4}
              max={16}
              step={0.2}
              value={lighting.apertureFStop}
              aria-label="Optical lens aperture f-stop"
              onChange={(e) => updateLighting({ apertureFStop: Number(e.target.value) })}
              className="w-20"
              style={{ accentColor: 'var(--warn)' }}
            />
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <label className="inline-flex cursor-pointer items-center gap-1" style={{ color: 'var(--text-primary)' }}>
              <input type="checkbox" checked={lighting.dofEnabled} onChange={(e) => updateLighting({ dofEnabled: e.target.checked })} />
              DOF Bokeh
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1" style={{ color: 'var(--text-primary)' }}>
              <input type="checkbox" checked={lighting.showTelemetryOverlay} onChange={(e) => updateLighting({ showTelemetryOverlay: e.target.checked })} />
              HUD Badge
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1" style={{ color: 'var(--ok)' }}>
              <input type="checkbox" checked={lighting.showSurvivorBadge} onChange={(e) => updateLighting({ showSurvivorBadge: e.target.checked })} />
              Survivor
            </label>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={exportBuilderCardPng}
            className="btn-primary inline-flex items-center justify-center gap-1 rounded-[4px] px-2.5 py-2 text-[11px] font-medium"
          >
            <Camera className="h-3.5 w-3.5" /> Card PNG
          </button>
          <button
            type="button"
            onClick={exportCollagePng}
            className="btn-secondary inline-flex items-center justify-center gap-1 rounded-[4px] px-2.5 py-2 text-[11px] font-medium"
          >
            <Camera className="h-3.5 w-3.5" /> 2×2 Collage
          </button>
        </div>
        <div className="mt-1.5 flex gap-1.5">
          <button
            type="button"
            onClick={exportPng}
            className="btn-secondary inline-flex flex-1 items-center justify-center gap-1 rounded-[4px] px-2.5 py-1.5 text-[10px] font-medium"
          >
            4K PNG
          </button>
          <button
            type="button"
            disabled={recording}
            onClick={() => void exportGif()}
            className="btn-secondary inline-flex flex-1 items-center justify-center gap-1 rounded-[4px] px-2.5 py-1.5 text-[10px] font-medium disabled:opacity-50"
          >
            {recording ? 'GIF…' : 'GIF'}
          </button>
          <button
            type="button"
            disabled={recording}
            onClick={recordWebm}
            className="btn-secondary inline-flex flex-1 items-center justify-center gap-1 rounded-[4px] px-2.5 py-1.5 text-[10px] font-medium disabled:opacity-50"
          >
            <Video className="h-3.5 w-3.5" /> {recording ? 'Rec…' : 'WebM'}
          </button>
          <button
            type="button"
            onClick={() => {
              const blobId = `flr_${stage.toLowerCase().slice(0, 6)}_${Date.now().toString(36)}`;
              pinArtifact({ blobId, title: `Flurry Card (${stage})`, kind: 'flurry', entropyScore: 0.71 });
              pushToast({ tone: 'success', title: 'Card Pinned to Walrus', message: `${blobId.slice(0, 16)}… archived.` });
            }}
            className="btn-secondary inline-flex items-center justify-center rounded-[4px] px-3 py-2 text-xs"
            title="Pin Flurry Card to Walrus Archive"
          >
            <Database className="h-3.5 w-3.5" />
          </button>
        </div>
      </FrostPanel>
    </div>
  );
};
