import { create } from 'zustand';
import {
  DEFAULT_YETI_LOADOUT,
  DEMO_PERSONAS,
  getArchetypeSpec,
  type BuilderCardPreset,
  type CitadelDistrictId,
  type DataOriginBadge,
  type DemoPersona,
  type L2BookSnapshot,
  type NetworkMode,
  type PqcPosture,
  type PtbSimulationReceipt,
  type SquadMissionPresetId,
  type SquadMissionResult,
  type SupportedLocale,
  type ThreatCrystalRecord,
  type YetiAnimationAction,
  type YetiArchetypeId,
  type YetiEquippedProps,
  type YetiLoadoutState,
  type YetiRenderStyle,
  type YetiStance,
} from '@lofi-citadel/shared-types';
import type { DeepCoinSecurityReport } from '@lofi-citadel/sui-engine';
import { createEmptyBookSnapshot } from '@lofi-citadel/sui-engine';
import type { QualityPreset } from '../engine';
import { acousticDirector } from '../engine';
import { pushAppRoute } from '../lib/router';
import type { ToastItem } from '../design-system';
import { citadelBus } from './citadelBus';
import { runLocalSquadMission } from '../lib/squadPlanner';
import { savePersisted } from '../lib/persistence';
import type { WalletTxHistoryRecord } from '../lib/walletStandard';
import type { TxExecutionRequest } from '../components/TxExecutionModal';

export interface WalrusArtifactEntry {
  blobId: string;
  title: string;
  kind: 'audit' | 'certificate' | 'replay' | 'flurry' | 'mission' | 'capsule' | 'quilt';
  parentBlobId?: string;
  entropyScore: number;
  createdAtMs: number;
}

export interface DonationRecord {
  id: string;
  siteId: string;
  amountSui: number;
  litersFunded: number;
  source: 'direct' | 'dust_forge_split' | 'squad_batch';
  donorLabel: string;
  timestampMs: number;
}

export interface TrialReplayEntry {
  id: string;
  walrusBlobId: string;
  winner: 'player' | 'opponent' | 'draw';
  turns: Array<{ round: number; playerStance: YetiStance; aiStance: YetiStance; outcome: -1 | 0 | 1 }>;
  createdAtMs: number;
}

export interface FlurryLightingState {
  keyIntensity: number;
  rimIntensity: number;
  rimColor: string;
  bounceIntensity: number;
  apertureFStop: number;
  dofEnabled: boolean;
  showTelemetryOverlay: boolean;
  showSurvivorBadge: boolean;
}

export interface SwarmPoolMetric {
  readonly dexId: string;
  readonly pairLabel: string;
  readonly liquidityUsd: number;
  readonly volume24hUsd: number;
  readonly priceUsd: number;
  readonly url: string;
}

export interface SwarmInvestigationEvent {
  readonly id: string;
  readonly agent: 'glacier' | 'sentinel' | 'router' | 'archivist' | 'ripple';
  readonly status: 'working' | 'ok' | 'warn' | 'risk';
  readonly line: string;
  readonly atMs: number;
}

export interface SwarmHandoffMessage {
  readonly id: string;
  readonly from: 'glacier' | 'sentinel' | 'router' | 'archivist' | 'ripple';
  readonly to: 'glacier' | 'sentinel' | 'router' | 'archivist' | 'ripple' | 'all';
  readonly topic: string;
  readonly detail: string;
  readonly badge: string;
  readonly status: 'working' | 'ok' | 'warn' | 'risk';
  readonly atMs: number;
}

export interface SwarmInvestigationState {
  readonly target: string;
  readonly kind: 'idle' | 'coin_type' | 'hex_id' | 'url' | 'tx_digest' | 'ticker';
  readonly network: 'mainnet' | 'testnet';
  readonly status: 'idle' | 'running' | 'done' | 'error';
  readonly activeAgent: 'glacier' | 'sentinel' | 'router' | 'archivist' | 'ripple' | null;
  readonly verdict: 'neutral' | 'verified' | 'tradeable' | 'caution' | 'risk';
  readonly title: string;
  readonly summaryLines: string[];
  readonly totalLiquidityUsd: number;
  readonly totalVolume24hUsd: number;
  readonly priceUsd: number;
  readonly priceChange24h: number;
  readonly fdvUsd: number;
  readonly exitRetentionPct: number | null;
  readonly bestDexUrl?: string;
  readonly pools: SwarmPoolMetric[];
  readonly events: SwarmInvestigationEvent[];
  readonly handoffs: SwarmHandoffMessage[];
  readonly activeHandoffIndex: number;
  readonly handoffPlaying: boolean;
  readonly officialContract?: { status: 'verified_official' | 'impersonator_suspect' | 'unverified'; protocolName?: string; officialUrl?: string; reason: string };
  readonly selectedPoolIndex: number | null;
  readonly updatedAtMs: number;
}

export const IDLE_SWARM_STATE: SwarmInvestigationState = {
  target: '',
  kind: 'idle',
  network: 'mainnet',
  status: 'idle',
  activeAgent: null,
  verdict: 'neutral',
  title: 'Ready to investigate',
  summaryLines: ['Paste any Sui coin CA, memecoin ticker, wallet address, URL, or tx digest.'],
  totalLiquidityUsd: 0,
  totalVolume24hUsd: 0,
  priceUsd: 0,
  priceChange24h: 0,
  fdvUsd: 0,
  exitRetentionPct: null,
  pools: [],
  events: [],
  handoffs: [],
  activeHandoffIndex: -1,
  handoffPlaying: false,
  selectedPoolIndex: null,
  updatedAtMs: 0,
};

export interface CitadelStoreState {
  activeDistrict: CitadelDistrictId;
  mode: 'simple' | 'pro';
  locale: SupportedLocale;
  persona: DemoPersona;
  walletConnected: boolean;
  walletAddress: string | null;
  qualityPreset: QualityPreset;
  resolvedQuality: string;
  fps: number;
  p95Ms: number;
  muted: boolean;
  audioChannels: { ambience: number; foley: number; alerts: number; arena: number };
  tourActive: boolean;
  entranceActive: boolean;
  entranceProgress: number;
  commandOpen: boolean;
  copilotOpen: boolean;
  shortcutsOpen: boolean;
  mixerOpen: boolean;
  cinemaMode: boolean;
  showWorldCallouts: boolean;
  backendMode: 'live_sqlite' | 'sandbox';
  backendLatencyMs: number;
  networkMode: NetworkMode;
  pqcPosture: PqcPosture;
  quantumExposureScore: number;
  scannedAddress: string;
  connectedWalletName: string | null;
  walrusViewMode: 'artifacts' | 'threats';
  threats: ThreatCrystalRecord[];
  disputedByMe: Record<string, boolean>;
  circuitBreakerPaused: boolean;
  circuitBreakerReason: string;
  dataOriginMap: Record<string, DataOriginBadge>;
  squadTamperIndex: number | null;
  dryRunReceipt: PtbSimulationReceipt | null;
  pendingTxProposal: TxExecutionRequest | null;
  txHistory: WalletTxHistoryRecord[];
  toasts: ToastItem[];

  // Shared Nervous System Ledgers
  artifacts: WalrusArtifactEntry[];
  donations: DonationRecord[];
  cumulativeWaterLiters: number;
  waterArcPulse: number;
  xpBonus: number;
  streakDays: number;
  equippedProps: YetiEquippedProps;
  yetiLoadout: YetiLoadoutState;
  unlockedArchetypes: YetiArchetypeId[];
  vaultThawed: boolean;
  vaultThawSeed: string;
  vaultThawTier: string | null;
  selectedBuilderCardId: BuilderCardPreset['id'];
  bossLadderIndex: number;
  defeatedBosses: number[];
  trialReplays: TrialReplayEntry[];
  opponentHistory: YetiStance[];

  // Module Interactive State
  activeBlobId: string;
  compareBlobId: string;
  offlineSliverNodes: number[];
  crystalExplode: number;
  walrusRepairPulse: number;
  selectedPoolKey: string;
  replayHourIndex: number;
  replayPlaying: boolean;
  waterSplitBps: number;
  showSolarCutaway: boolean;
  solarStageIndex: number;
  solarHourUtc: number;
  selectedSiteId: string;
  shieldSelectedNodeId: string | null;
  shieldViewMode: 'capabilities' | 'whales';
  shieldSplitView: 'graph' | 'swarm';
  lastLiveAuditReport: DeepCoinSecurityReport | null;
  shieldTab: 'cleaner' | 'vault' | 'deep' | 'wallet' | 'firewall' | 'xray' | 'quantum' | 'bench';
  flurryStage: 'GlacierPeak' | 'TokyoAlley' | 'SolarWellSite' | 'LunarOrbit';
  flurryLens: '35' | '50' | '85';
  flurryPose: YetiAnimationAction;
  flurryLighting: FlurryLightingState;
  activeTrialStance: YetiStance;
  activeAiStance: YetiStance;
  trialPulse: number;
  bookSnapshot: L2BookSnapshot;
  bookReplayFrames: Array<{ frameIndex: number; totalFrames: number; timestampMs: number; snapshot: L2BookSnapshot }>;
  completedQuests: Record<string, boolean>;
  claimedQuests: Record<string, boolean>;

  // YETI SQUAD Live 5-Agent Swarm State
  squadMission: SquadMissionResult | null;
  squadHistory: SquadMissionResult[];
  squadPlaybackIndex: number;
  squadPlaying: boolean;
  squadSpeed: 0.5 | 1 | 2;
  squadPresetDraft: SquadMissionPresetId;

  // Unified Scan & Event-Driven 5-Yeti Swarm State (zero stale results!)
  activeScanTarget: string;
  activeScanNetwork: 'mainnet' | 'testnet';
  pendingRefundAddress: string | null;
  pendingSwapCoinType: string | null;
  pendingDeepBookPool: string | null;
  scanRunId: number;
  swarmInvestigation: SwarmInvestigationState;

  // Actions
  setDistrict: (district: CitadelDistrictId) => void;
  setMode: (mode: 'simple' | 'pro') => void;
  setLocale: (locale: SupportedLocale) => void;
  selectPersona: (personaId: DemoPersona['id']) => void;
  toggleWalletDemo: () => void;
  setQualityPreset: (preset: QualityPreset) => void;
  updateGpuMetrics: (resolvedTier: string, fps: number, p95Ms: number) => void;
  setMuted: (muted: boolean) => void;
  setAudioChannel: (channel: 'ambience' | 'foley' | 'alerts' | 'arena', value: number) => void;
  setTourActive: (active: boolean) => void;
  setEntranceProgress: (progress: number) => void;
  completeEntrance: () => void;
  replayEntrance: () => void;
  setCommandOpen: (open: boolean) => void;
  setCopilotOpen: (open: boolean) => void;
  setShortcutsOpen: (open: boolean) => void;
  setMixerOpen: (open: boolean) => void;
  setCinemaMode: (enabled: boolean) => void;
  setShowWorldCallouts: (show: boolean) => void;
  setBackendStatus: (mode: 'live_sqlite' | 'sandbox', latencyMs: number) => void;
  setNetworkMode: (mode: NetworkMode) => void;
  setPqcPosture: (posture: PqcPosture) => void;
  setQuantumExposureScore: (score: number) => void;
  setScannedAddress: (addr: string) => void;
  setConnectedWallet: (address: string | null, walletName: string | null) => void;
  setWalrusViewMode: (mode: 'artifacts' | 'threats') => void;
  setDataOrigin: (key: string, origin: DataOriginBadge) => void;
  setBookSnapshotDirect: (book: L2BookSnapshot, origin: DataOriginBadge) => void;
  addThreatCrystal: (t: ThreatCrystalRecord) => void;
  setThreats: (list: ThreatCrystalRecord[]) => void;
  disputeThreatLocal: (id: string) => { alreadyDisputed: boolean; quarantined: boolean; votes: number };
  setCircuitBreakerPaused: (paused: boolean, reason?: string) => void;
  markBossDefeated: (idx: number) => void;
  setSquadTamperIndex: (idx: number | null) => void;
  setSquadMissionDirect: (mission: SquadMissionResult) => void;
  setDryRunReceipt: (receipt: PtbSimulationReceipt | null) => void;
  openTxProposal: (proposal: TxExecutionRequest) => void;
  closeTxProposal: () => void;
  recordTxHistory: (entry: WalletTxHistoryRecord) => void;
  pushToast: (toast: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: string) => void;

  pinArtifact: (entry: Omit<WalrusArtifactEntry, 'createdAtMs'>) => void;
  recordDonation: (d: Omit<DonationRecord, 'id' | 'timestampMs'>) => void;
  awardXp: (amount: number, reason: string) => void;
  toggleEquippedProp: (prop: keyof YetiEquippedProps) => void;
  setYetiLoadout: (partial: Partial<YetiLoadoutState>) => void;
  applyYetiArchetype: (archetypeId: YetiArchetypeId, editionLabel?: string) => void;
  toggleYetiRenderStyle: () => void;
  unlockArchetype: (archetypeId: YetiArchetypeId) => void;
  setVaultThawState: (thawed: boolean, seed?: string, tier?: string | null) => void;
  setSelectedBuilderCardId: (id: BuilderCardPreset['id']) => void;
  setBossLadderIndex: (idx: number) => void;
  saveTrialReplay: (replay: Omit<TrialReplayEntry, 'id' | 'createdAtMs'>) => void;

  setActiveBlobId: (blobId: string) => void;
  setCompareBlobId: (blobId: string) => void;
  toggleSliverNode: (index: number) => void;
  applyOutageScenario: (indices: number[]) => void;
  resetSliverNodes: () => void;
  setCrystalExplode: (value: number) => void;
  setPoolKey: (poolKey: string) => void;
  setReplayHourIndex: (idx: number) => void;
  setReplayPlaying: (playing: boolean) => void;
  setWaterSplitBps: (bps: number) => void;
  setShowSolarCutaway: (show: boolean) => void;
  setSolarStageIndex: (idx: number) => void;
  setSolarHourUtc: (hour: number) => void;
  setSelectedSiteId: (siteId: string) => void;
  setShieldSelectedNodeId: (id: string | null) => void;
  setShieldViewMode: (mode: 'capabilities' | 'whales') => void;
  setShieldSplitView: (mode: 'graph' | 'swarm') => void;
  setLastLiveAuditReport: (report: DeepCoinSecurityReport | null) => void;
  setShieldTab: (tab: CitadelStoreState['shieldTab']) => void;
  setFlurryStage: (stage: CitadelStoreState['flurryStage']) => void;
  setFlurryLens: (lens: CitadelStoreState['flurryLens']) => void;
  setFlurryPose: (pose: CitadelStoreState['flurryPose']) => void;
  updateFlurryLighting: (partial: Partial<FlurryLightingState>) => void;
  triggerTrialClash: (stance: YetiStance, aiStance?: YetiStance, outcome?: -1 | 0 | 1) => void;
  completeQuest: (questId: string) => void;
  claimQuest: (questId: string, rewardXp: number) => void;

  // YETI SQUAD Actions
  setSquadPresetDraft: (preset: SquadMissionPresetId) => void;
  launchSquadMission: (mission: SquadMissionResult) => void;
  setSquadPlaybackIndex: (idx: number) => void;
  setSquadPlaying: (playing: boolean) => void;
  setSquadSpeed: (speed: 0.5 | 1 | 2) => void;
  pinActiveMissionCrystal: () => void;

  // Unified Scan & Swarm Actions
  setPendingRefundAddress: (addr: string | null) => void;
  setPendingSwapCoinType: (coinType: string | null) => void;
  setPendingDeepBookPool: (poolKey: string | null) => void;
  requestCheckTarget: (target: string, network?: 'mainnet' | 'testnet') => void;
  beginScanRun: (target: string, network: 'mainnet' | 'testnet', kind: SwarmInvestigationState['kind']) => number;
  patchSwarmInvestigation: (runId: number, patch: Partial<SwarmInvestigationState>) => void;
  pushSwarmEvent: (runId: number, event: Omit<SwarmInvestigationEvent, 'id' | 'atMs'>) => void;
  pushSwarmHandoff: (runId: number, msg: Omit<SwarmHandoffMessage, 'id' | 'atMs'>) => void;
  setSwarmHandoffCursor: (index: number, playing?: boolean) => void;
  setSwarmSelectedPool: (index: number | null) => void;
  clearSwarmInvestigation: () => void;
}

const EMPTY_INITIAL_BOOK = createEmptyBookSnapshot('SUI_USDC');
const initialFrames = [
  { frameIndex: 0, totalFrames: 1, timestampMs: 0, snapshot: EMPTY_INITIAL_BOOK },
];
const SEED_MISSION = runLocalSquadMission({
  preset: 'check_before_ape',
  query: 'Offline fallback preview — click Run Swarm for live Sui Mainnet verification',
});

export const useCitadelStore = create<CitadelStoreState>((set, get) => ({
  activeDistrict: 'sanctuary',
  mode: 'simple',
  locale: 'en',
  persona: DEMO_PERSONAS[0]!,
  walletConnected: false,
  walletAddress: null,
  qualityPreset: 'auto',
  resolvedQuality: 'balanced',
  fps: 60,
  p95Ms: 16.4,
  muted: acousticDirector.getMixer().masterMuted,
  audioChannels: { ambience: 0.14, foley: 0.52, alerts: 0.62, arena: 0.68 },
  tourActive: false,
  entranceActive: false,
  entranceProgress: 1,
  commandOpen: false,
  copilotOpen: false,
  shortcutsOpen: false,
  mixerOpen: false,
  cinemaMode: false,
  showWorldCallouts: true,
  backendMode: 'sandbox',
  backendLatencyMs: 0,
  networkMode: 'mainnet',
  pqcPosture: 'classical',
  quantumExposureScore: 56,
  scannedAddress: '',
  connectedWalletName: null,
  walrusViewMode: 'artifacts',
  threats: [
    {
      id: 'thr_seed_denycap_01',
      walrusBlobId: 'demo_threat_denycap_0001',
      packageId: '0xbad0000000000000000000000000000000000000000000000000000000000bad',
      family: 'denycap_freeze',
      severity: 'critical',
      title: 'Sample Threat: Active DenyCap + MintCap',
      evidenceSummary: 'Deterministic bytecode fixture proving freeze & unlimited mint capability.',
      deterministicProof: true,
      sha256Hex: 'a7f8c2d9e1b304567890abcdef1234567890abcdef1234567890abcdef123456',
      verified: true,
      network: 'sandbox',
      createdAtMs: Date.now() - 7_200_000,
    },
    {
      id: 'thr_seed_homoglyph_02',
      walrusBlobId: 'demo_threat_homoglyph_0002',
      packageId: '0x000000000000000000000000000000000000000000000000000000000000ba17',
      family: 'homoglyph_bait',
      severity: 'high',
      title: 'Sample Threat: Cyrillic "LОFI Voucher" Lure',
      evidenceSummary: 'Mixed Cyrillic O (U+041E) spoofing trusted $LOFI ticker with phishing lure.',
      deterministicProof: true,
      parentBlobId: 'demo_threat_denycap_0001',
      sha256Hex: 'b8e9d3c2f1a045678901bcdef2345678901bcdef2345678901bcdef23456789',
      verified: true,
      network: 'sandbox',
      createdAtMs: Date.now() - 3_600_000,
    },
  ],
  disputedByMe: {},
  circuitBreakerPaused: false,
  circuitBreakerReason: '',
  dataOriginMap: {
    deepbook: 'LOCAL_SANDBOX',
    shield: 'LOCAL_SANDBOX',
    walrus: 'LOCAL_SANDBOX',
    wellspring: 'LOCAL_SANDBOX',
    squad: 'CLIENT_REAL_CRYPTO',
  },
  squadTamperIndex: null,
  dryRunReceipt: null,
  pendingTxProposal: null,
  txHistory: [],
  toasts: [],

  artifacts: [
    { blobId: 'demo_blob_lofi_citadel_v1_0001', title: '$LOFI Audit Dossier v1', kind: 'audit', entropyScore: 0.64, createdAtMs: Date.now() - 86_400_000 },
    { blobId: 'demo_blob_pk_solar_well_0002', title: 'Tharparkar Solar Hub Cert', kind: 'certificate', parentBlobId: 'demo_blob_lofi_citadel_v1_0001', entropyScore: 0.58, createdAtMs: Date.now() - 43_200_000 },
    { blobId: SEED_MISSION.walrusBlobId, title: SEED_MISSION.title, kind: 'mission', parentBlobId: 'demo_blob_lofi_citadel_v1_0001', entropyScore: 0.72, createdAtMs: Date.now() - 3_600_000 },
  ],
  donations: [],
  cumulativeWaterLiters: 0,
  waterArcPulse: 0,
  xpBonus: 0,
  streakDays: 3,
  equippedProps: { crown: false, walrusHelm: false, cryoStaff: false, solarVest: false, auroraWings: false },
  yetiLoadout: DEFAULT_YETI_LOADOUT,
  unlockedArchetypes: ['classic_dp', 'liquid_water', 'volcanic_inferno', 'obsidian_magma', 'glitch_snowboard', 'cryo_crystal', 'gold_outline', 'xray_spectral', 'royal_sovereign', 'mariner_deep', 'nightcrawler', 'paladin_gold'],
  vaultThawed: true,
  vaultThawSeed: 'classic-dp-0001',
  vaultThawTier: null,
  selectedBuilderCardId: 'vibe_coder',
  bossLadderIndex: 0,
  defeatedBosses: [],
  trialReplays: [],
  opponentHistory: ['Cryo', 'Cryo', 'Tectonic'],

  activeBlobId: 'demo_blob_lofi_citadel_v1_0001',
  compareBlobId: 'demo_blob_pk_solar_well_0002',
  offlineSliverNodes: [2, 11],
  crystalExplode: 0.18,
  walrusRepairPulse: 0,
  selectedPoolKey: 'SUI_USDC',
  replayHourIndex: 23,
  replayPlaying: false,
  waterSplitBps: 0,
  showSolarCutaway: false,
  solarStageIndex: 0,
  solarHourUtc: 11,
  selectedSiteId: 'pk-thar',
  shieldSelectedNodeId: null,
  shieldViewMode: 'capabilities',
  shieldSplitView: 'graph',
  lastLiveAuditReport: null,
  shieldTab: 'cleaner',
  flurryStage: 'GlacierPeak',
  flurryLens: '50',
  flurryPose: 'grillz_flex',
  flurryLighting: {
    keyIntensity: 2.6,
    rimIntensity: 1.9,
    rimColor: '#38BDF8',
    bounceIntensity: 0.5,
    apertureFStop: 2.8,
    dofEnabled: true,
    showTelemetryOverlay: true,
    showSurvivorBadge: false,
  },
  activeTrialStance: 'Cryo',
  activeAiStance: 'Aurora',
  trialPulse: 0,
  bookSnapshot: EMPTY_INITIAL_BOOK,
  bookReplayFrames: initialFrames,
  completedQuests: {},
  claimedQuests: {},

  squadMission: SEED_MISSION,
  squadHistory: [SEED_MISSION],
  squadPlaybackIndex: SEED_MISSION.posts.length - 1,
  squadPlaying: false,
  squadSpeed: 1,
  squadPresetDraft: 'check_before_ape',
  activeScanTarget: '',
  activeScanNetwork: 'mainnet',
  pendingRefundAddress: null,
  pendingSwapCoinType: null,
  pendingDeepBookPool: null,
  scanRunId: 0,
  swarmInvestigation: IDLE_SWARM_STATE,

  setDistrict: (rawDistrict) => {
    // Remap removed legacy district IDs so zero buttons ever render a blank screen.
    const activeDistrict: CitadelDistrictId =
      rawDistrict === 'flurry'
        ? 'vault'
        : rawDistrict === 'trials'
          ? 'squad'
          : rawDistrict;
    set({ activeDistrict, tourActive: false });
    acousticDirector.transitionToDistrict(activeDistrict);
    citadelBus.emit({ type: 'district.changed', district: activeDistrict });
  },
  setMode: (mode) => {
    set({ mode });
    acousticDirector.playUiClick('soft');
  },
  setLocale: (locale) => {
    set({ locale });
    acousticDirector.playUiClick('soft');
  },
  selectPersona: (personaId) => {
    const found = DEMO_PERSONAS.find((p) => p.id === personaId) ?? DEMO_PERSONAS[0]!;
    set({ persona: found, mode: found.mode, activeDistrict: found.recommendedDistrict });
    acousticDirector.transitionToDistrict(found.recommendedDistrict);
    get().pushToast({ tone: 'info', title: `Switched to ${found.label}`, message: `${found.suins} · ${found.lofiBalance.toLocaleString()} $LOFI` });
  },
  toggleWalletDemo: () => {
    const cur = get().walletConnected;
    set({ walletConnected: !cur, walletAddress: !cur ? get().persona.address : null });
    acousticDirector.playUiClick(cur ? 'soft' : 'confirm');
  },
  setQualityPreset: (qualityPreset) => set({ qualityPreset }),
  updateGpuMetrics: (resolvedQuality, fps, p95Ms) => set({ resolvedQuality, fps, p95Ms }),
  setMuted: (muted) => {
    set({ muted });
    acousticDirector.setMuted(muted);
  },
  setAudioChannel: (channel, value) => {
    set((s) => ({ audioChannels: { ...s.audioChannels, [channel]: value } }));
    acousticDirector.setChannel(channel, value);
  },
  setTourActive: (tourActive) => set({ tourActive }),
  setCommandOpen: (commandOpen) => set({ commandOpen }),
  setCopilotOpen: (copilotOpen) => set({ copilotOpen }),
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
  setMixerOpen: (mixerOpen) => set({ mixerOpen }),
  setCinemaMode: (cinemaMode) => set({ cinemaMode }),
  setShowWorldCallouts: (showWorldCallouts) => set({ showWorldCallouts }),
  setBackendStatus: (backendMode, backendLatencyMs) => set({ backendMode, backendLatencyMs }),
  setNetworkMode: (networkMode) => {
    set({
      networkMode,
      pendingRefundAddress: null,
      pendingSwapCoinType: null,
      pendingDeepBookPool: null,
    });
    acousticDirector.playUiClick('soft');
  },
  setPqcPosture: (pqcPosture) => {
    const score = pqcPosture === 'cold_slhdsa' ? 0 : pqcPosture === 'hybrid_mldsa65' ? 8 : 56;
    set({ pqcPosture, quantumExposureScore: score });
    acousticDirector.playLatticeLockChime();
  },
  setQuantumExposureScore: (quantumExposureScore) => set({ quantumExposureScore }),
  setScannedAddress: (scannedAddress) => set({ scannedAddress }),
  setConnectedWallet: (walletAddress, connectedWalletName) =>
    set({
      walletAddress,
      connectedWalletName,
      walletConnected: Boolean(walletAddress),
      scannedAddress: walletAddress ?? get().persona.address,
    }),
  setWalrusViewMode: (walrusViewMode) => set({ walrusViewMode }),
  setDataOrigin: (key, origin) =>
    set((s) => ({ dataOriginMap: { ...s.dataOriginMap, [key]: origin } })),
  setBookSnapshotDirect: (bookSnapshot, origin) =>
    set((s) => {
      const samePool = s.bookReplayFrames.filter(
        (f) => f.snapshot.timestampMs > 0 && f.snapshot.poolKey === bookSnapshot.poolKey,
      );
      const nextRaw = [
        ...samePool,
        {
          frameIndex: samePool.length,
          totalFrames: Math.min(24, samePool.length + 1),
          timestampMs: bookSnapshot.timestampMs || Date.now(),
          snapshot: bookSnapshot,
        },
      ].slice(-24);
      const nextFrames = nextRaw.map((f, idx) => ({
        ...f,
        frameIndex: idx,
        totalFrames: nextRaw.length,
      }));
      return {
        bookSnapshot,
        bookReplayFrames: nextFrames,
        replayHourIndex: nextFrames.length - 1,
        dataOriginMap: { ...s.dataOriginMap, deepbook: origin },
      };
    }),
  addThreatCrystal: (t) =>
    set((s) => ({
      threats: [t, ...s.threats.filter((x) => x.id !== t.id)].slice(0, 32),
    })),
  setThreats: (threats) => set({ threats }),
  disputeThreatLocal: (id) => {
    const state = get();
    if (state.disputedByMe[id]) {
      const existing = state.threats.find((t) => t.id === id);
      return {
        alreadyDisputed: true,
        quarantined: Boolean(existing?.quarantined),
        votes: existing?.disputeVotes ?? 0,
      };
    }
    let nextVotes = 0;
    let nextQuarantined = false;
    set((s) => ({
      disputedByMe: { ...s.disputedByMe, [id]: true },
      threats: s.threats.map((t) => {
        if (t.id !== id) return t;
        nextVotes = (t.disputeVotes ?? 0) + 1;
        nextQuarantined = nextVotes >= 3 || Boolean(t.quarantined);
        return { ...t, disputeVotes: nextVotes, quarantined: nextQuarantined };
      }),
    }));
    acousticDirector.playUiClick('warn');
    return { alreadyDisputed: false, quarantined: nextQuarantined, votes: nextVotes };
  },
  setCircuitBreakerPaused: (circuitBreakerPaused, reason = '') => {
    set({ circuitBreakerPaused, circuitBreakerReason: reason });
    if (circuitBreakerPaused) {
      acousticDirector.playSentinelVetoHorn();
      get().pushToast({
        tone: 'warning',
        title: 'Circuit Breaker ACTIVE',
        message: reason || 'Glacier safety dome locked to alert state.',
      });
    } else {
      acousticDirector.playCrystalChime(0.75);
      get().pushToast({
        tone: 'success',
        title: 'Glacier Resumed',
        message: 'Circuit breaker cleared — normal operation active.',
      });
    }
    citadelBus.emit({ type: 'district.changed', district: get().activeDistrict });
  },
  markBossDefeated: (idx) =>
    set((s) => ({
      defeatedBosses: s.defeatedBosses.includes(idx) ? s.defeatedBosses : [...s.defeatedBosses, idx],
    })),
  setSquadTamperIndex: (squadTamperIndex) => set({ squadTamperIndex }),
  setSquadMissionDirect: (squadMission) => set({ squadMission }),
  setDryRunReceipt: (dryRunReceipt) => set({ dryRunReceipt }),
  pushToast: (toast) => {
    const id = `t_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { ...toast, id }] }));
    if (typeof window !== 'undefined') window.setTimeout(() => get().dismissToast(id), 4200);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  pinArtifact: (entry) => {
    const full: WalrusArtifactEntry = { ...entry, createdAtMs: Date.now() };
    set((s) => ({
      artifacts: [full, ...s.artifacts.filter((a) => a.blobId !== entry.blobId)].slice(0, 24),
      activeBlobId: entry.blobId,
    }));
    acousticDirector.playCrystalChime(0.65);
    citadelBus.emit({
      type: 'walrus.crystal_pinned',
      blobId: entry.blobId,
      title: entry.title,
      kind: entry.kind,
      parentBlobId: entry.parentBlobId,
    });
    get().awardXp(180, `Pinned ${entry.kind} crystal`);
  },
  recordDonation: (d) => {
    const rec: DonationRecord = {
      ...d,
      id: `don_${Date.now().toString(36)}`,
      timestampMs: Date.now(),
    };
    set((s) => ({
      donations: [rec, ...s.donations].slice(0, 24),
      cumulativeWaterLiters: s.cumulativeWaterLiters + d.litersFunded,
      waterArcPulse: s.waterArcPulse + 1,
      selectedSiteId: d.siteId,
    }));
    acousticDirector.playWaterDrop();
    citadelBus.emit({
      type: 'wellspring.donation_fired',
      siteId: d.siteId,
      amountSui: d.amountSui,
      litersFunded: d.litersFunded,
      source: d.source,
    });
    get().awardXp(Math.round(d.amountSui * 12), `Clean water donation (${d.litersFunded.toLocaleString()} L)`);
  },
  awardXp: (amount, reason) => {
    set((s) => ({ xpBonus: s.xpBonus + amount }));
    citadelBus.emit({ type: 'vault.xp_earned', amount, reason });
  },
  toggleEquippedProp: (prop) => {
    const next = !get().equippedProps[prop];
    set((s) => ({ equippedProps: { ...s.equippedProps, [prop]: next } }));
    acousticDirector.playUiClick('confirm');
    citadelBus.emit({ type: 'vault.prop_equipped', prop: String(prop), equipped: next });
  },
  setYetiLoadout: (partial) => {
    set((s) => ({
      yetiLoadout: { ...s.yetiLoadout, ...partial },
      flurryPose: partial.action ?? s.flurryPose,
    }));
    if (partial.action === 'grillz_flex' || partial.mouth === 'diamond_grillz') {
      acousticDirector.playGrillzTwinkle();
    } else {
      acousticDirector.playUiClick('confirm');
    }
  },
  applyYetiArchetype: (archetypeId, editionLabel) => {
    const spec = getArchetypeSpec(archetypeId);
    set((s) => ({
      yetiLoadout: {
        ...s.yetiLoadout,
        archetypeId: spec.id,
        facePad: spec.defaultFacePad,
        mouth: spec.defaultMouth,
        eyes: spec.defaultEyes,
        headGear: spec.defaultHeadGear,
        backGear: spec.defaultBackGear,
        aura: spec.defaultAura,
        action: spec.defaultAction,
        editionLabel: editionLabel ?? `${spec.tier.toUpperCase()} · ${spec.name.toUpperCase()}`,
      },
      flurryPose: spec.defaultAction,
      equippedProps: { crown: false, walrusHelm: false, cryoStaff: false, solarVest: false, auroraWings: false },
    }));
    const sfxKind =
      archetypeId === 'liquid_water' || archetypeId === 'mariner_deep'
        ? 'water'
        : archetypeId === 'volcanic_inferno' || archetypeId === 'obsidian_magma'
          ? 'inferno'
          : archetypeId === 'glitch_snowboard'
            ? 'glitch'
            : archetypeId === 'gold_outline' || archetypeId === 'paladin_gold' || archetypeId === 'royal_sovereign'
              ? 'gold'
              : 'ice';
    acousticDirector.playArchetypeShift(sfxKind);
  },
  toggleYetiRenderStyle: () => {
    const next: YetiRenderStyle = get().yetiLoadout.renderStyle === 'comic_cel' ? 'pbr' : 'comic_cel';
    set((s) => ({ yetiLoadout: { ...s.yetiLoadout, renderStyle: next } }));
    acousticDirector.playUiClick('soft');
  },
  unlockArchetype: (archetypeId) => {
    set((s) => ({
      unlockedArchetypes: s.unlockedArchetypes.includes(archetypeId)
        ? s.unlockedArchetypes
        : [...s.unlockedArchetypes, archetypeId],
    }));
  },
  setVaultThawState: (vaultThawed, seed, tier = null) =>
    set((s) => ({
      vaultThawed,
      vaultThawSeed: seed ?? s.vaultThawSeed,
      vaultThawTier: tier,
    })),
  setSelectedBuilderCardId: (selectedBuilderCardId) => {
    set({ selectedBuilderCardId });
    acousticDirector.playCardSnap();
  },
  setBossLadderIndex: (bossLadderIndex) => set({ bossLadderIndex }),
  saveTrialReplay: (replay) => {
    const full: TrialReplayEntry = {
      ...replay,
      id: `rep_${Date.now().toString(36)}`,
      createdAtMs: Date.now(),
    };
    set((s) => ({ trialReplays: [full, ...s.trialReplays].slice(0, 12) }));
    get().pinArtifact({
      blobId: replay.walrusBlobId,
      title: `Glacial Trial Replay (${replay.winner.toUpperCase()})`,
      kind: 'replay',
      entropyScore: 0.77,
    });
    citadelBus.emit({ type: 'trials.finished', winner: replay.winner, replayBlobId: replay.walrusBlobId });
  },

  setActiveBlobId: (activeBlobId) => {
    set({ activeBlobId });
    acousticDirector.playCrystalChime(0.42);
  },
  setCompareBlobId: (compareBlobId) => set({ compareBlobId }),
  toggleSliverNode: (index) =>
    set((s) => {
      const exists = s.offlineSliverNodes.includes(index);
      const next = exists
        ? s.offlineSliverNodes.filter((n) => n !== index)
        : [...s.offlineSliverNodes, index];
      if (!exists) acousticDirector.playNodeOutage();
      else acousticDirector.playCrystalChime(0.55);
      citadelBus.emit({ type: 'walrus.node_toggled', nodeIndex: index, offline: !exists, recoverable: next.length <= 8 });
      return {
        offlineSliverNodes: next,
        completedQuests: next.length >= 3 ? { ...s.completedQuests, 'q-walrus-crash': true } : s.completedQuests,
        flurryLighting: next.length >= 3 ? { ...s.flurryLighting, showSurvivorBadge: true } : s.flurryLighting,
      };
    }),
  applyOutageScenario: (indices) => {
    set({ offlineSliverNodes: indices });
    acousticDirector.playNodeOutage();
    if (indices.length >= 3) {
      set((s) => ({
        completedQuests: { ...s.completedQuests, 'q-walrus-crash': true },
        flurryLighting: { ...s.flurryLighting, showSurvivorBadge: true },
      }));
    }
  },
  resetSliverNodes: () => {
    const repaired = get().offlineSliverNodes.length;
    set((s) => ({ offlineSliverNodes: [], walrusRepairPulse: s.walrusRepairPulse + 1 }));
    acousticDirector.playReconstructionChord();
    citadelBus.emit({ type: 'walrus.reconstructed', repairedCount: repaired, durationMs: 2.4 });
  },
  setCrystalExplode: (crystalExplode) => set({ crystalExplode: Math.max(0, Math.min(1, crystalExplode)) }),
  setPoolKey: (selectedPoolKey) => {
    const emptyBook = createEmptyBookSnapshot(selectedPoolKey);
    const frames = [{ frameIndex: 0, totalFrames: 1, timestampMs: 0, snapshot: emptyBook }];
    set({
      selectedPoolKey,
      bookReplayFrames: frames,
      replayHourIndex: 0,
      bookSnapshot: emptyBook,
    });
    acousticDirector.playUiClick('soft');
  },
  setReplayHourIndex: (replayHourIndex) =>
    set((s) => {
      const clamped = Math.max(0, Math.min(s.bookReplayFrames.length - 1, replayHourIndex));
      return { replayHourIndex: clamped, bookSnapshot: s.bookReplayFrames[clamped]?.snapshot ?? s.bookSnapshot };
    }),
  setReplayPlaying: (replayPlaying) => set({ replayPlaying }),
  setWaterSplitBps: (waterSplitBps) => set({ waterSplitBps }),
  setShieldTab: (shieldTab) => set({ shieldTab }),
  setShowSolarCutaway: (showSolarCutaway) =>
    set((s) => ({
      showSolarCutaway,
      completedQuests: showSolarCutaway ? { ...s.completedQuests, 'q-water-impact': true } : s.completedQuests,
    })),
  setSolarStageIndex: (solarStageIndex) => set({ solarStageIndex }),
  setSolarHourUtc: (solarHourUtc) => set({ solarHourUtc }),
  setSelectedSiteId: (selectedSiteId) => set({ selectedSiteId }),
  setShieldSelectedNodeId: (shieldSelectedNodeId) => set({ shieldSelectedNodeId }),
  setShieldViewMode: (shieldViewMode) => set({ shieldViewMode }),
  setShieldSplitView: (shieldSplitView) => set({ shieldSplitView }),
  setLastLiveAuditReport: (lastLiveAuditReport) => set({ lastLiveAuditReport }),
  setFlurryStage: (flurryStage) => {
    set({ flurryStage });
    acousticDirector.playUiClick('soft');
  },
  setFlurryLens: (flurryLens) => set({ flurryLens }),
  setFlurryPose: (flurryPose) => set({ flurryPose }),
  updateFlurryLighting: (partial) => set((s) => ({ flurryLighting: { ...s.flurryLighting, ...partial } })),
  triggerTrialClash: (activeTrialStance, aiStance = 'Aurora', outcome = 0) => {
    set((s) => ({
      activeTrialStance,
      activeAiStance: aiStance,
      opponentHistory: [...s.opponentHistory.slice(-7), aiStance],
      trialPulse: s.trialPulse + 1,
      completedQuests: { ...s.completedQuests, 'q-trial-duel': true },
    }));
    acousticDirector.playElementalCast(activeTrialStance, outcome !== 0);
    citadelBus.emit({ type: 'trials.clash', stance: activeTrialStance, aiStance, outcome });
  },
  completeQuest: (questId) => set((s) => ({ completedQuests: { ...s.completedQuests, [questId]: true } })),
  claimQuest: (questId, rewardXp) => {
    if (get().claimedQuests[questId]) return;
    set((s) => ({ claimedQuests: { ...s.claimedQuests, [questId]: true } }));
    acousticDirector.playReconstructionChord();
    get().awardXp(rewardXp, `Claimed quest ${questId}`);
    get().pushToast({ tone: 'success', title: `+${rewardXp} XP Claimed`, message: 'Updated on your dynamic 3D YetiPass slab.' });
  },

  setEntranceProgress: (progress) => set({ entranceProgress: Math.max(0, Math.min(1, progress)) }),
  completeEntrance: () => {
    savePersisted('citadel.entrance.seen', 1, true);
    set({ entranceActive: false, entranceProgress: 1 });
  },
  replayEntrance: () => {
    set({ activeDistrict: 'sanctuary', entranceActive: true, entranceProgress: 0, tourActive: false, cinemaMode: false });
  },
  setSquadPresetDraft: (squadPresetDraft) => set({ squadPresetDraft }),
  launchSquadMission: (mission) => {
    set((s) => ({
      squadMission: mission,
      squadHistory: [mission, ...s.squadHistory.filter((m) => m.missionId !== mission.missionId)].slice(0, 10),
      squadPlaybackIndex: 0,
      squadPlaying: true,
      squadTamperIndex: null,
    }));
    acousticDirector.playSquadPing('glacier');
    citadelBus.emit({ type: 'squad.mission_started', missionId: mission.missionId, preset: mission.preset, title: mission.title });
    if (mission.vetoed) {
      citadelBus.emit({ type: 'squad.veto_triggered', missionId: mission.missionId, reason: mission.vetoReason ?? 'Risk detected' });
    }
  },
  setSquadPlaybackIndex: (idx) => {
    const m = get().squadMission;
    if (!m) return;
    const clamped = Math.max(0, Math.min(m.posts.length - 1, idx));
    const post = m.posts[clamped];
    set({ squadPlaybackIndex: clamped });
    if (post) {
      if (post.kind === 'veto') acousticDirector.playSentinelVetoHorn();
      else acousticDirector.playSquadPing(post.from);
      citadelBus.emit({
        type: 'squad.post_emitted',
        missionId: m.missionId,
        from: post.from,
        to: post.to,
        kind: post.kind,
        headline: post.headline,
      });
      if (clamped === m.posts.length - 1) {
        citadelBus.emit({ type: 'squad.mission_completed', missionId: m.missionId, verdict: m.verdict, walrusBlobId: m.walrusBlobId });
      }
    }
  },
  setSquadPlaying: (squadPlaying) => set({ squadPlaying }),
  setSquadSpeed: (squadSpeed) => set({ squadSpeed }),
  pinActiveMissionCrystal: () => {
    const m = get().squadMission;
    if (!m) return;
    get().pinArtifact({
      blobId: m.walrusBlobId,
      title: `Squad Mission: ${m.title}`,
      kind: 'mission',
      parentBlobId: 'demo_blob_lofi_citadel_v1_0001',
      entropyScore: 0.74,
    });
    get().pushToast({ tone: 'success', title: 'Mission Crystal Pinned', message: `${m.walrusBlobId.slice(0, 18)}… added to Walrus DAG.` });
  },
  setPendingRefundAddress: (pendingRefundAddress) => set({ pendingRefundAddress }),
  setPendingSwapCoinType: (pendingSwapCoinType) => set({ pendingSwapCoinType }),
  setPendingDeepBookPool: (pendingDeepBookPool) => set({ pendingDeepBookPool }),
  requestCheckTarget: (target, network) => {
    const clean = target.trim();
    if (!clean) return;
    const net = network ?? (get().networkMode === 'testnet' ? 'testnet' : 'mainnet');
    acousticDirector.playScanPulse();
    pushAppRoute({ district: 'shield', shieldTab: 'deep', query: clean, network: net });
    set({
      activeScanTarget: clean,
      activeScanNetwork: net,
      shieldTab: 'deep',
      activeDistrict: 'shield',
    });
  },
  beginScanRun: (target, network, kind) => {
    const nextId = get().scanRunId + 1;
    set({
      activeScanTarget: target,
      activeScanNetwork: network,
      scanRunId: nextId,
      swarmInvestigation: {
        ...IDLE_SWARM_STATE,
        target,
        network,
        kind,
        status: 'running',
        activeAgent: 'glacier',
        title: `Investigating ${target.length > 28 ? `${target.slice(0, 12)}…${target.slice(-8)}` : target}`,
        summaryLines: ['Running live checks across Sui GraphQL, DexScreener & DEX routers…'],
        events: [
          {
            id: `ev-${nextId}-start`,
            agent: 'glacier',
            status: 'working',
            line: `Dispatched ${kind.replace('_', ' ')} check on Sui ${network}.`,
            atMs: Date.now(),
          },
        ],
        handoffs: [
          {
            id: `ho-${nextId}-start`,
            from: 'glacier',
            to: kind === 'ticker' ? 'router' : kind === 'tx_digest' ? 'archivist' : 'sentinel',
            topic: 'Dispatch check',
            detail: `Checking ${target.length > 26 ? `${target.slice(0, 12)}…${target.slice(-6)}` : target}`,
            badge: network.toUpperCase(),
            status: 'working',
            atMs: Date.now(),
          },
        ],
        activeHandoffIndex: 0,
        handoffPlaying: true,
        updatedAtMs: Date.now(),
      },
    });
    return nextId;
  },
  patchSwarmInvestigation: (runId, patch) => {
    if (get().scanRunId !== runId) return;
    set((s) => ({
      swarmInvestigation: {
        ...s.swarmInvestigation,
        ...patch,
        updatedAtMs: Date.now(),
      },
    }));
  },
  pushSwarmEvent: (runId, event) => {
    if (get().scanRunId !== runId) return;
    set((s) => ({
      swarmInvestigation: {
        ...s.swarmInvestigation,
        activeAgent: event.agent,
        events: [
          ...s.swarmInvestigation.events.slice(-11),
          {
            ...event,
            id: `ev-${runId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            atMs: Date.now(),
          },
        ],
        updatedAtMs: Date.now(),
      },
    }));
  },
  pushSwarmHandoff: (runId, msg) => {
    if (get().scanRunId !== runId) return;
    set((s) => {
      const next = [
        ...s.swarmInvestigation.handoffs,
        {
          ...msg,
          id: `ho-${runId}-${s.swarmInvestigation.handoffs.length}-${Date.now()}`,
          atMs: Date.now(),
        },
      ];
      return {
        swarmInvestigation: {
          ...s.swarmInvestigation,
          handoffs: next,
          activeAgent: msg.from,
          // Keep playing from the current step so users SEE every handoff fly across the 3D scene!
          activeHandoffIndex: s.swarmInvestigation.activeHandoffIndex < 0 ? 0 : s.swarmInvestigation.activeHandoffIndex,
          handoffPlaying: true,
          updatedAtMs: Date.now(),
        },
      };
    });
  },
  setSwarmHandoffCursor: (index, playing) => {
    set((s) => {
      const len = s.swarmInvestigation.handoffs.length;
      if (len === 0) return s;
      const clamped = Math.max(0, Math.min(len - 1, index));
      const ho = s.swarmInvestigation.handoffs[clamped];
      return {
        swarmInvestigation: {
          ...s.swarmInvestigation,
          activeHandoffIndex: clamped,
          handoffPlaying: playing ?? s.swarmInvestigation.handoffPlaying,
          activeAgent: ho?.from ?? s.swarmInvestigation.activeAgent,
        },
      };
    });
  },
  setSwarmSelectedPool: (selectedPoolIndex) => {
    set((s) => ({
      swarmInvestigation: { ...s.swarmInvestigation, selectedPoolIndex },
    }));
  },
  clearSwarmInvestigation: () => {
    set((s) => ({
      activeScanTarget: '',
      scanRunId: s.scanRunId + 1,
      swarmInvestigation: IDLE_SWARM_STATE,
    }));
  },
  openTxProposal: (pendingTxProposal) => set({ pendingTxProposal }),
  closeTxProposal: () => set({ pendingTxProposal: null }),
  recordTxHistory: (entry) =>
    set((s) => ({
      txHistory: [entry, ...s.txHistory.filter((h) => h.id !== entry.id)].slice(0, 24),
    })),
}));
