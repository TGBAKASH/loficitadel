import React from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, useProgress } from '@react-three/drei';
import * as THREE from 'three';
import type { CitadelDistrictId, MoveCapabilityAudit } from '@lofi-citadel/shared-types';
import { buildHolderClusterReport, buildPresetLofiAudit, type DeepCoinSecurityReport } from '@lofi-citadel/sui-engine';
import {
  ARCTIC_VOID_HEX,
  CitadelCameraRig,
  PostFXPipeline,
  SANCTUARY_TOUR_KEYFRAMES,
  StudioEnvironmentController,
  applySplitViewportFrustum,
  computeAspectFitPosition,
  sharedQualityGovernor,
  type DistrictId,
} from '../engine';
import { useCitadelStore } from '../stores/useCitadelStore';
import { SanctuaryWorld } from '../scenes/sanctuary/SanctuaryWorld';
import { YetiRunningLoader } from './YetiRunningLoader';
import { ErrorBoundary, ReducedMotionFallback } from '../design-system';

const WalrusArchiveWorld = React.lazy(() =>
  import('../scenes/walrus-archive/WalrusArchiveWorld').then((m) => ({ default: m.WalrusArchiveWorld })),
);
const DeepBookWorld = React.lazy(() =>
  import('../scenes/deepbook-glacier/DeepBookWorld').then((m) => ({ default: m.DeepBookWorld })),
);
const WellspringWorld = React.lazy(() =>
  import('../scenes/wellspring-globe/WellspringWorld').then((m) => ({ default: m.WellspringWorld })),
);
const ShieldGraphWorld = React.lazy(() =>
  import('../scenes/shield-graph/ShieldGraphWorld').then((m) => ({ default: m.ShieldGraphWorld })),
);
const FlurryStudioWorld = React.lazy(() =>
  import('../scenes/flurry-studio/FlurryStudioWorld').then((m) => ({ default: m.FlurryStudioWorld })),
);
const GlacialArenaWorld = React.lazy(() =>
  import('../scenes/glacial-trials/GlacialArenaWorld').then((m) => ({ default: m.GlacialArenaWorld })),
);
const SquadWarTableWorld = React.lazy(() =>
  import('../scenes/yeti-squad/SquadWarTableWorld').then((m) => ({ default: m.SquadWarTableWorld })),
);

const CAMERA_BY_DISTRICT: Record<CitadelDistrictId, { pos: [number, number, number]; target: [number, number, number] }> = {
  sanctuary: { pos: [0.0, 3.6, 14.6], target: [0.0, 2.4, 0.5] },
  squad: { pos: [0, 4.2, 13.5], target: [0, 1.75, -1.0] },
  walrus: { pos: [0.0, 5.6, 16.4], target: [0.0, 2.5, 0] },
  vault: { pos: [0.0, 3.8, 13.0], target: [0.0, 1.95, 0.2] },
  deepbook: { pos: [0.0, 12.8, 20.4], target: [0.0, 1.0, 0] },
  shield: { pos: [0.0, 2.6, 14.6], target: [0.0, 1.4, 0] },
  wellspring: { pos: [0.0, 2.6, 12.6], target: [0.0, 0.3, 0] },
  flurry: { pos: [0.0, 2.75, 10.6], target: [0.0, 2.0, 0] },
  trials: { pos: [0.0, 5.0, 14.2], target: [0.0, 1.7, 0] },
  sdk: { pos: [0.0, 8.6, 19.2], target: [0.0, 1.8, 0] },
  ops: { pos: [0.0, 12.4, 18.8], target: [0.0, 1.4, 0] },
  info: { pos: [0.0, 3.6, 14.6], target: [0.0, 2.4, 0.5] },
};

function liveReportToAuditGraph(report: DeepCoinSecurityReport, fallback: MoveCapabilityAudit): MoveCapabilityAudit {
  const pkgId = report.packageId;
  const label = report.metadata?.symbol ? `${report.metadata.symbol} Pkg` : `${pkgId.slice(0, 6)}…`;
  const nodes: MoveCapabilityAudit['graph']['nodes'] = [
    {
      id: 'pkg-root',
      label,
      kind: 'package',
      riskLevel: report.honeypot.verdict === 'HONEYPOT_RISK' ? 'critical' : 'safe',
      x: 0,
      y: 0,
      z: 0,
    },
  ];
  const edges: MoveCapabilityAudit['graph']['edges'] = [];

  report.packageInfo.moduleNames.slice(0, 5).forEach((modName, idx, arr) => {
    const angle = (idx / Math.max(1, arr.length)) * Math.PI * 2;
    const id = `mod-${idx}`;
    nodes.push({
      id,
      label: modName.slice(0, 14),
      kind: 'module',
      riskLevel: 'info',
      x: Math.cos(angle) * 2.1,
      y: 0.35 + (idx % 2 === 0 ? 0.25 : -0.25),
      z: Math.sin(angle) * 2.1,
    });
    edges.push({ source: 'pkg-root', target: id, relation: 'contains', weight: 1 });
  });

  report.capOwnership.slice(0, 5).forEach((cap, idx, arr) => {
    const angle = (idx / Math.max(1, arr.length)) * Math.PI * 2 + Math.PI / 5;
    const id = `cap-${idx}`;
    const isUnsafe =
      (cap.capType === 'DenyCap' || cap.capType === 'DenyCapV2') && cap.ownerKind !== 'Immutable';
    const isWarn = cap.capType === 'TreasuryCap' && cap.ownerKind !== 'Immutable';
    nodes.push({
      id,
      label: `${cap.capType} (${cap.ownerKind})`,
      kind: 'capability',
      riskLevel: isUnsafe ? 'critical' : isWarn ? 'medium' : 'safe',
      x: Math.cos(angle) * 3.45,
      y: isUnsafe ? 1.05 : isWarn ? 0.55 : -0.35,
      z: Math.sin(angle) * 3.45,
    });
    edges.push({ source: 'pkg-root', target: id, relation: 'guards', weight: isUnsafe ? 3 : isWarn ? 2 : 1 });
  });

  if (nodes.length <= 1) return fallback;
  return {
    ...fallback,
    packageId: pkgId,
    symbol: report.metadata?.symbol,
    graph: { packageId: pkgId, nodes, edges },
  };
}

const MOBILE_CAMERA_BY_DISTRICT: Record<CitadelDistrictId, { pos: [number, number, number]; target: [number, number, number] }> = {
  sanctuary: { pos: [0, 8.6, 29.5], target: [0, -0.8, 0] },
  squad: { pos: [0, 6.2, 22.0], target: [0, 1.2, -1.0] },
  walrus: { pos: [0, 7.6, 24.0], target: [0, 0.4, 0] },
  vault: { pos: [0, 4.4, 18.5], target: [0, 0.4, 0.2] },
  deepbook: { pos: [0, 16.5, 29.0], target: [0, -1.0, 0] },
  shield: { pos: [0, 4.2, 19.5], target: [0, 0.0, 0] },
  wellspring: { pos: [0, 3.0, 18.0], target: [0, -1.2, 0] },
  flurry: { pos: [0, 3.1, 14.8], target: [0, 0.6, 0] },
  trials: { pos: [0, 6.2, 21.0], target: [0, -0.2, 0] },
  sdk: { pos: [0, 9.5, 26.5], target: [0, -0.4, 0] },
  ops: { pos: [0, 13.5, 25.0], target: [0, -0.6, 0] },
  info: { pos: [0, 8.6, 29.5], target: [0, -0.8, 0] },
};

function toEnvDistrict(d: CitadelDistrictId): DistrictId {
  if (d === 'sdk' || d === 'ops' || d === 'squad' || d === 'info') return 'sanctuary';
  return d;
}

const StudioPipelineBridge: React.FC<{
  district: CitadelDistrictId;
  resolvedTier: 'ultra' | 'balanced' | 'smooth' | '2d';
  shadowMapSize: 2048 | 1024 | 0;
  flurryLens: '35' | '50' | '85';
  flurryDofEnabled: boolean;
  flurryAperture: number;
  flurryKeyIntensity: number;
  flurryRimIntensity: number;
  flurryRimColor: string;
}> = ({
  district,
  resolvedTier,
  shadowMapSize,
  flurryLens,
  flurryDofEnabled,
  flurryAperture,
  flurryKeyIntensity,
  flurryRimIntensity,
  flurryRimColor,
}) => {
  const { gl, scene, camera, size } = useThree();
  const envRef = React.useRef<StudioEnvironmentController | null>(null);
  const fxRef = React.useRef<PostFXPipeline | null>(null);
  const failedFxRef = React.useRef(false);
  const initShadowRef = React.useRef(shadowMapSize);
  const initTierRef = React.useRef(resolvedTier);

  React.useEffect(() => {
    const initSmooth = initTierRef.current === 'smooth' || initTierRef.current === '2d';
    const env = new StudioEnvironmentController(gl, toEnvDistrict(district), initShadowRef.current);
    env.attachToScene(scene, true);
    envRef.current = env;

    try {
      const fx = new PostFXPipeline(gl, {
        width: size.width,
        height: size.height,
        dpr: initSmooth ? 1 : Math.min(window.devicePixelRatio || 1, 2),
        bloom: { enabled: !initSmooth, threshold: 1.15, strength: 0.30, radius: 0.42 },
        ao: { enabled: initTierRef.current === 'ultra', radius: 1.35, intensity: 0.85, bias: 0.08, edgeAccent: 0.18, maxDistance: 55 },
        dof: { enabled: false, focusDistance: 9.6, focusRange: 5.5, maxBlurPx: 5.0, bokehBoost: 0.35 },
        finish: { chromaticAberration: 0.0004, vignetteStrength: 0.24, vignetteSoftness: 0.72, ditherAmount: 0.0018, vignetteColorHex: ARCTIC_VOID_HEX },
        directRenderOnly: initSmooth,
      });
      fxRef.current = fx;
    } catch {
      failedFxRef.current = true;
      fxRef.current = null;
    }

    return () => {
      fxRef.current?.dispose();
      fxRef.current = null;
      envRef.current?.dispose();
      envRef.current = null;
    };
    // Initialize once per WebGL renderer instance
  }, [gl, scene]);

  React.useEffect(() => {
    envRef.current?.setPreset(toEnvDistrict(district), false);
    envRef.current?.setShadowMapSize(shadowMapSize);
    if (district === 'flurry' && envRef.current) {
      envRef.current.keyLight.intensity = flurryKeyIntensity;
      envRef.current.rimLight.intensity = flurryRimIntensity;
      envRef.current.rimLight.color.set(flurryRimColor);
    }
    if (fxRef.current) {
      const isSmooth = resolvedTier === 'smooth' || resolvedTier === '2d';
      const isUltra = resolvedTier === 'ultra';
      fxRef.current.setDirectRenderOnly(isSmooth);
      fxRef.current.setBloomConfig({
        enabled: !isSmooth,
        threshold: 1.15,
        strength: district === 'deepbook' ? 0.26 : 0.32,
        radius: 0.44,
      });
      fxRef.current.setAoConfig({ enabled: isUltra });
      const maxBlur = flurryAperture <= 2.0 ? 3.2 : flurryAperture <= 4.0 ? 1.8 : 0.7;
      fxRef.current.setDofConfig({
        enabled: district === 'flurry' && flurryDofEnabled && !isSmooth,
        focusDistance: 10.65,
        focusRange: flurryLens === '85' ? 6.5 : flurryLens === '50' ? 9.5 : 13.0,
        maxBlurPx: maxBlur,
      });
    }
  }, [district, resolvedTier, shadowMapSize, flurryLens, flurryDofEnabled, flurryAperture, flurryKeyIntensity, flurryRimIntensity, flurryRimColor]);

  React.useEffect(() => {
    const isSmooth = resolvedTier === 'smooth' || resolvedTier === '2d';
    fxRef.current?.resize(size.width, size.height, isSmooth ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  }, [size.width, size.height, resolvedTier]);

  useFrame((_state, delta) => {
    envRef.current?.update(delta);
    if (district === 'flurry' && envRef.current) {
      envRef.current.keyLight.intensity = flurryKeyIntensity;
      envRef.current.rimLight.intensity = flurryRimIntensity;
      envRef.current.rimLight.color.set(flurryRimColor);
    }
    if (district === 'flurry' && fxRef.current && flurryDofEnabled && resolvedTier !== 'smooth' && resolvedTier !== '2d') {
      const heroDist = camera.position.distanceTo(new THREE.Vector3(0, 1.9, 0));
      fxRef.current.setDofConfig({ focusDistance: heroDist });
    }
    if (fxRef.current && !failedFxRef.current) {
      fxRef.current.render(scene, camera as THREE.PerspectiveCamera, gl.getContext().isContextLost());
    } else {
      gl.render(scene, camera);
    }
  }, 1);

  return null;
};

const CameraAndTelemetryBridge: React.FC<{
  district: CitadelDistrictId;
  tourActive: boolean;
  entranceActive: boolean;
  entranceProgress: number;
  showCutaway: boolean;
  splitLeftOcclusion: number;
  controlsRef: React.RefObject<React.ComponentRef<typeof OrbitControls> | null>;
}> = ({ district, tourActive, entranceActive, entranceProgress, showCutaway, splitLeftOcclusion, controlsRef }) => {
  const { camera, size } = useThree();
  const rigRef = React.useRef(new CitadelCameraRig());
  const lookVecRef = React.useRef(new THREE.Vector3());
  const transitioningRef = React.useRef(false);
  const timerRef = React.useRef(0);
  const isPortrait = size.width / Math.max(1, size.height) < 0.85;

  React.useEffect(() => {
    applySplitViewportFrustum(
      camera as THREE.PerspectiveCamera,
      size.width,
      size.height,
      isPortrait ? 0 : splitLeftOcclusion,
    );
  }, [camera, size.width, size.height, isPortrait, splitLeftOcclusion]);

  React.useEffect(() => {
    if (entranceActive) {
      // Multi-act flythrough through the Mountain Fortress gates straight to the Hero Yeti
      const p = entranceProgress;
      const z = THREE.MathUtils.lerp(isPortrait ? 34 : 29, isPortrait ? 24 : 17.5, p);
      const y = THREE.MathUtils.lerp(isPortrait ? 13.5 : 12.2, isPortrait ? 7.6 : 5.8, Math.pow(p, 0.85)) + Math.sin(p * Math.PI) * 1.4;
      const x = Math.sin(p * Math.PI * 1.4) * (isPortrait ? 2.2 : 4.2) * (1 - p);
      const lookY = THREE.MathUtils.lerp(3.2, 2.0, p);
      const lookZ = THREE.MathUtils.lerp(7.5, 0, Math.min(1, p * 1.25));
      rigRef.current.setTarget([x, y, z], [0, lookY, lookZ]);
      transitioningRef.current = true;
      timerRef.current = 0;
      return;
    }
    if (tourActive) {
      rigRef.current.startTour(SANCTUARY_TOUR_KEYFRAMES, 24);
      transitioningRef.current = true;
      return;
    }
    rigRef.current.stopTour();
    const aspect = size.width / Math.max(1, size.height);
    const rawSpec =
      district === 'wellspring' && showCutaway
        ? isPortrait
          ? { pos: [0.2, 6.8, 17.5] as [number, number, number], target: [0.0, -0.6, 0] as [number, number, number] }
          : { pos: [0.0, 5.2, 13.0] as [number, number, number], target: [0.0, 0.8, 0] as [number, number, number] }
        : isPortrait
          ? MOBILE_CAMERA_BY_DISTRICT[district]
          : CAMERA_BY_DISTRICT[district];
    const fitPos = isPortrait ? rawSpec.pos : computeAspectFitPosition(rawSpec.pos, rawSpec.target, aspect);
    rigRef.current.setTarget(fitPos, rawSpec.target);
    transitioningRef.current = true;
    timerRef.current = 0;
  }, [district, tourActive, entranceActive, entranceProgress, showCutaway, isPortrait, size.width, size.height]);

  useFrame((_state, delta) => {
    sharedQualityGovernor.recordFrame(delta * 1000);
    if (tourActive || entranceActive || transitioningRef.current) {
      rigRef.current.update(camera as THREE.PerspectiveCamera, lookVecRef.current, delta);
      controlsRef.current?.target.copy(lookVecRef.current);
      if (!tourActive && !entranceActive) {
        timerRef.current += delta;
        if (timerRef.current > 1.2) transitioningRef.current = false;
      }
    }
  });

  return null;
};

const SceneLoadProgressBadge: React.FC = () => {
  const { active, progress, item, loaded, total } = useProgress();
  const [settled, setSettled] = React.useState(false);

  React.useEffect(() => {
    if (active && progress < 99) {
      setSettled(false);
      return;
    }
    const id = window.setTimeout(() => setSettled(true), 280);
    return () => window.clearTimeout(id);
  }, [active, progress]);

  if (settled && (!active || progress >= 99)) return null;
  const pct = Math.max(4, Math.round(progress));
  const cleanName = item ? item.split('/').pop()?.replace(/_lod\d\.glb$/i, '').replace(/_/g, ' ') : '';

  return (
    <div
      className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center transition-opacity duration-300"
      style={{
        opacity: !active || progress >= 99 ? 0 : 1,
        background: 'color-mix(in oklab, var(--bg) 82%, transparent)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
      }}
    >
      <YetiRunningLoader
        label="Loading Scene"
        sublabel={total > 0 ? `${loaded}/${total} models${cleanName ? ` · ${cleanName}` : ''}` : 'Preparing Yeti specialists…'}
        progressPct={pct}
      />
    </div>
  );
};

export const CitadelCanvas: React.FC<{ splitLeftOcclusion?: number }> = ({
  splitLeftOcclusion = 0,
}) => {
  const district = useCitadelStore((s) => s.activeDistrict);
  const qualityPreset = useCitadelStore((s) => s.qualityPreset);
  const setQualityPreset = useCitadelStore((s) => s.setQualityPreset);
  const updateGpuMetrics = useCitadelStore((s) => s.updateGpuMetrics);
  const tourActive = useCitadelStore((s) => s.tourActive);
  const entranceActive = useCitadelStore((s) => s.entranceActive);
  const entranceProgress = useCitadelStore((s) => s.entranceProgress);
  const setDistrict = useCitadelStore((s) => s.setDistrict);
  const activeBlobId = useCitadelStore((s) => s.activeBlobId);
  const offlineNodes = useCitadelStore((s) => s.offlineSliverNodes);
  const explode = useCitadelStore((s) => s.crystalExplode);
  const toggleSliverNode = useCitadelStore((s) => s.toggleSliverNode);
  const bookReplayFrames = useCitadelStore((s) => s.bookReplayFrames);
  const replayHourIndex = useCitadelStore((s) => s.replayHourIndex);
  const showSolarCutaway = useCitadelStore((s) => s.showSolarCutaway);
  const selectedSiteId = useCitadelStore((s) => s.selectedSiteId);
  const setSelectedSiteId = useCitadelStore((s) => s.setSelectedSiteId);
  const flurryStage = useCitadelStore((s) => s.flurryStage);
  const flurryPose = useCitadelStore((s) => s.flurryPose);
  const flurryLens = useCitadelStore((s) => s.flurryLens);
  const flurryLighting = useCitadelStore((s) => s.flurryLighting);
  const activeTrialStance = useCitadelStore((s) => s.activeTrialStance);
  const trialPulse = useCitadelStore((s) => s.trialPulse);
  const shieldViewMode = useCitadelStore((s) => s.shieldViewMode);
  const shieldSplitView = useCitadelStore((s) => s.shieldSplitView);
  const lastLiveAuditReport = useCitadelStore((s) => s.lastLiveAuditReport);
  const swarm = useCitadelStore((s) => s.swarmInvestigation);

  const controlsRef = React.useRef<React.ComponentRef<typeof OrbitControls> | null>(null);

  const presetAudit = React.useMemo(() => buildPresetLofiAudit(), []);
  const activeAudit = React.useMemo(
    () => (lastLiveAuditReport ? liveReportToAuditGraph(lastLiveAuditReport, presetAudit) : presetAudit),
    [lastLiveAuditReport, presetAudit],
  );
  const liveClusters = React.useMemo(() => {
    // NEVER convert DEX liquidity pools into fake whale holder clusters!
    // Use real holder/cluster data only when supplied by an actual holder-forensics scan.
    return buildHolderClusterReport(swarm.target || '0x0', []);
  }, [swarm.target]);

  const [qCfg, setQCfg] = React.useState(() => sharedQualityGovernor.getConfig());

  React.useEffect(() => {
    sharedQualityGovernor.setPreset(qualityPreset);
  }, [qualityPreset]);

  React.useEffect(() => {
    return sharedQualityGovernor.subscribe((cfg) => {
      setQCfg(cfg);
      updateGpuMetrics(cfg.resolvedTier, cfg.fpsEstimate, cfg.p95FrameMs);
    });
  }, [updateGpuMetrics]);

  const isSmooth = qCfg.resolvedTier === 'smooth';
  const clampedShadowSize: 2048 | 1024 | 0 =
    qCfg.shadowMapSize >= 2048 ? 2048 : qCfg.shadowMapSize >= 1024 ? 1024 : 0;

  if (qualityPreset === '2d') {
    return (
      <ReducedMotionFallback
        title="2D Glacier Fallback Active"
        subtitle="All Glacier analytics, direct-chain pool checks, Bubble Map proofs, and 0%-fee Sui Rent Refunds remain 100% interactive with zero GPU load."
        onEnable3D={() => setQualityPreset('auto')}
      />
    );
  }

  return (
    <ErrorBoundary onFallback2D={() => setQualityPreset('2d')}>
      <div className="relative h-full w-full">
        <SceneLoadProgressBadge />
        {district === 'shield' && shieldSplitView !== 'swarm' && !lastLiveAuditReport && (
          <div
            className="pointer-events-none absolute left-3 top-3 z-20 rounded-md px-2.5 py-1 text-[10.5px] font-medium"
            style={{
              background: 'rgba(10, 18, 29, 0.78)',
              border: '1px solid var(--warn)',
              color: 'var(--warn)',
            }}
          >
            PRESET SAMPLE GRAPH — Run a live scan to replace with on-chain data
          </div>
        )}
        <Canvas
          shadows={qCfg.shadowMapSize > 0}
          dpr={isSmooth ? 1 : [1, qCfg.dpr]}
          camera={{ position: [0, 6.2, 16.5], fov: 44, near: 0.1, far: 120 }}
          gl={{
            antialias: !isSmooth,
            powerPreference: isSmooth ? 'low-power' : 'high-performance',
            preserveDrawingBuffer: false,
            toneMapping: THREE.AgXToneMapping,
            toneMappingExposure: 1.04,
          }}
          className="h-full w-full"
        >
        <StudioPipelineBridge
          district={district}
          resolvedTier={qCfg.resolvedTier}
          shadowMapSize={clampedShadowSize}
          flurryLens={flurryLens}
          flurryDofEnabled={flurryLighting.dofEnabled}
          flurryAperture={flurryLighting.apertureFStop}
          flurryKeyIntensity={flurryLighting.keyIntensity}
          flurryRimIntensity={flurryLighting.rimIntensity}
          flurryRimColor={flurryLighting.rimColor}
        />
        <CameraAndTelemetryBridge
          district={district}
          tourActive={tourActive}
          entranceActive={entranceActive}
          entranceProgress={entranceProgress}
          showCutaway={showSolarCutaway}
          splitLeftOcclusion={splitLeftOcclusion}
          controlsRef={controlsRef}
        />

        <React.Suspense fallback={null}>
          {district === 'sanctuary' || district === 'sdk' || district === 'ops' ? (
            <SanctuaryWorld onSelectDistrict={(id) => setDistrict(id)} />
          ) : district === 'squad' ? (
            <SquadWarTableWorld />
          ) : district === 'walrus' ? (
            <WalrusArchiveWorld
              blobId={activeBlobId}
              offlineNodes={offlineNodes}
              explode={explode}
              onToggleNode={toggleSliverNode}
            />
          ) : district === 'deepbook' ? (
            <DeepBookWorld frames={bookReplayFrames} activeFrameIndex={replayHourIndex} />
          ) : district === 'wellspring' ? (
            <WellspringWorld
              showCutaway={showSolarCutaway}
              selectedSiteId={selectedSiteId}
              onSelectSite={setSelectedSiteId}
            />
          ) : district === 'shield' ? (
            shieldSplitView === 'swarm' ? (
              <SquadWarTableWorld />
            ) : (
              <ShieldGraphWorld audit={activeAudit} clusters={liveClusters} viewMode={shieldViewMode} />
            )
          ) : district === 'flurry' ? (
            <FlurryStudioWorld stage={flurryStage} pose={flurryPose} />
          ) : (
            <GlacialArenaWorld playerStance={activeTrialStance} clashPulse={trialPulse} />
          )}
        </React.Suspense>

        <OrbitControls
          ref={controlsRef}
          enableDamping
          dampingFactor={0.07}
          maxPolarAngle={Math.PI * 0.49}
          minDistance={3.0}
          maxDistance={40}
        />
        </Canvas>
      </div>
    </ErrorBoundary>
  );
};
