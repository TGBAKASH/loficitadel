import { z } from 'zod';

/**
 * Reusable Mission Engine & Persistent Yeti Progression Schemas (`missions.ts`).
 * Unlocks & XP derive strictly from real completed district events — never arbitrary toggles.
 */

export const MissionDifficultySchema = z.enum(['initiate', 'guardian', 'legend']);
export type MissionDifficulty = z.infer<typeof MissionDifficultySchema>;

export const MissionTriggerKindSchema = z.enum([
  'shield_audit',
  'shield_homoglyph_or_poison',
  'deepbook_swap_sim',
  'walrus_outage_recover',
  'walrus_pin',
  'squad_veto_caught',
  'trials_win',
  'wellspring_donate',
  'flurry_export',
  'pqc_sign',
]);
export type MissionTriggerKind = z.infer<typeof MissionTriggerKindSchema>;

export const MissionStepSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string().min(1),
  districtId: z.enum([
    'sanctuary',
    'walrus',
    'vault',
    'deepbook',
    'wellspring',
    'shield',
    'flurry',
    'trials',
    'squad',
    'sdk',
    'ops',
  ]),
  triggerKind: MissionTriggerKindSchema,
  targetCount: z.number().int().positive(),
});
export type MissionStep = z.infer<typeof MissionStepSchema>;

export const MissionDefinitionSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  summary: z.string().min(1),
  difficulty: MissionDifficultySchema,
  xpReward: z.number().int().positive(),
  badgeId: z.string().min(1),
  unlockArchetypeId: z.string().optional(),
  unlockCosmeticLabel: z.string().optional(),
  requirements: z.array(z.string()),
  steps: z.array(MissionStepSchema).min(1),
});
export type MissionDefinition = z.infer<typeof MissionDefinitionSchema>;

export const AchievementDefinitionSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string().min(1),
  accent: z.enum(['ice', 'aqua', 'gold', 'rose']),
});
export type AchievementDefinition = z.infer<typeof AchievementDefinitionSchema>;

export const MissionHistoryRecordSchema = z.object({
  missionId: z.string(),
  title: z.string(),
  xpAwarded: z.number().int().nonnegative(),
  verificationHash: z.string(),
  completedAtMs: z.number().int().nonnegative(),
});
export type MissionHistoryRecord = z.infer<typeof MissionHistoryRecordSchema>;

export const CitadelProfileStateSchema = z.object({
  displayName: z.string().min(1).max(48),
  totalXp: z.number().int().nonnegative(),
  stepProgress: z.record(z.string(), z.number().int().nonnegative()),
  completedMissionIds: z.array(z.string()),
  claimedMissionIds: z.array(z.string()),
  unlockedBadges: z.array(z.string()),
  unlockedCosmetics: z.array(z.string()),
  unlockedArchetypes: z.array(z.string()),
  history: z.array(MissionHistoryRecordSchema),
  streakDays: z.number().int().positive(),
  lastActiveDayKey: z.string(),
});
export type CitadelProfileState = z.infer<typeof CitadelProfileStateSchema>;

export const CITADEL_MISSIONS: readonly MissionDefinition[] = [
  {
    id: 'mission-audit-move-package',
    title: 'Audit a Sui Move Package',
    summary: 'Inspect capabilities, verify burned TreasuryCap status, and pin an immutable dossier crystal.',
    difficulty: 'initiate',
    xpReward: 400,
    badgeId: 'ach-move-auditor',
    unlockArchetypeId: 'cryo_crystal',
    unlockCosmeticLabel: 'Auditor Cryo Monocle',
    requirements: ['Open Yeti Shield & run a Move package scan', 'Pin an audit crystal in Walrus Archive'],
    steps: [
      {
        id: 'step-shield-scan',
        title: 'Run Move Bytecode X-Ray',
        description: 'Scan $LOFI or any 0x Move package in Yeti Shield.',
        districtId: 'shield',
        triggerKind: 'shield_audit',
        targetCount: 1,
      },
      {
        id: 'step-audit-pin',
        title: 'Anchor Audit Evidence',
        description: 'Pin an audit dossier or mission receipt to the Walrus DAG.',
        districtId: 'walrus',
        triggerKind: 'walrus_pin',
        targetCount: 1,
      },
    ],
  },
  {
    id: 'mission-investigate-wallet',
    title: 'Investigate a Suspicious Threat',
    summary: 'Flag phishing lures or vanity-spoofed addresses and reinforce your wallet posture with PQC.',
    difficulty: 'guardian',
    xpReward: 500,
    badgeId: 'ach-threat-hunter',
    unlockArchetypeId: 'xray_spectral',
    unlockCosmeticLabel: 'Sentinel Scanner Visor',
    requirements: ['Run homoglyph or anti-clipper check in Tx Firewall', 'Sign a hybrid ML-DSA-65 readiness certificate'],
    steps: [
      {
        id: 'step-poison-check',
        title: 'Catch Spoof or Homoglyph',
        description: 'Test a spoofed vanity address or confusable token lure in Yeti Shield.',
        districtId: 'shield',
        triggerKind: 'shield_homoglyph_or_poison',
        targetCount: 1,
      },
      {
        id: 'step-pqc-sign',
        title: 'Sign Hybrid PQ Certificate',
        description: 'Generate an Ed25519 + ML-DSA-65 certificate in AEGIS-Q Quantum tab.',
        districtId: 'shield',
        triggerKind: 'pqc_sign',
        targetCount: 1,
      },
    ],
  },
  {
    id: 'mission-deepbook-liquidity',
    title: 'Analyse DeepBook Liquidity',
    summary: 'Inspect the grounded 3D L2 depth canyon and dry-run a Dust-to-$LOFI swap with clean-water split.',
    difficulty: 'initiate',
    xpReward: 350,
    badgeId: 'ach-glacier-router',
    unlockArchetypeId: 'deep_sea_mariner',
    unlockCosmeticLabel: 'Glacier Router Crest',
    requirements: ['Simulate a Dust-to-$LOFI swap PTB in DeepBook Glacier'],
    steps: [
      {
        id: 'step-dust-sim',
        title: 'Simulate DustForge PTB',
        description: 'Preview a dry-run swap with clean-water split in DeepBook Glacier.',
        districtId: 'deepbook',
        triggerKind: 'deepbook_swap_sim',
        targetCount: 1,
      },
    ],
  },
  {
    id: 'mission-walrus-verify',
    title: 'Verify a Walrus Artifact',
    summary: 'Take storage nodes offline in the 3D Red Stuff rack and mathematically reconstruct the original bytes.',
    difficulty: 'guardian',
    xpReward: 550,
    badgeId: 'ach-redstuff-survivor',
    unlockArchetypeId: 'obsidian_magma',
    unlockCosmeticLabel: 'Red Stuff Survivor Badge',
    requirements: ['Reconstruct shards after a simulated multi-node outage'],
    steps: [
      {
        id: 'step-redstuff-recover',
        title: 'Survive Node Outage',
        description: 'Crash nodes in Walrus Archive and verify GF(2⁸) recovery.',
        districtId: 'walrus',
        triggerKind: 'walrus_outage_recover',
        targetCount: 1,
      },
    ],
  },
  {
    id: 'mission-defend-malicious-tx',
    title: 'Defend Against a Rug Mission',
    summary: 'Dispatch YETI SQUAD against a high-risk target and verify SENTINEL catches and vetoes the threat.',
    difficulty: 'guardian',
    xpReward: 600,
    badgeId: 'ach-veto-commander',
    unlockArchetypeId: 'nightcrawler',
    unlockCosmeticLabel: 'Veto Commander Sigil',
    requirements: ['Trigger a SENTINEL VETO inside YETI SQUAD'],
    steps: [
      {
        id: 'step-squad-veto',
        title: 'Trigger SENTINEL VETO',
        description: 'Run "Test Rug Veto" or "Red-Team Attack" in YETI SQUAD.',
        districtId: 'squad',
        triggerKind: 'squad_veto_caught',
        targetCount: 1,
      },
    ],
  },
  {
    id: 'mission-glacial-trial',
    title: 'Conquer a Glacial Trial',
    summary: 'Outplay an elemental archetype boss in the 3D hex arena and record your replay.',
    difficulty: 'legend',
    xpReward: 700,
    badgeId: 'ach-arena-victor',
    unlockArchetypeId: 'paladin_gold',
    unlockCosmeticLabel: 'Frost Champion Laurel',
    requirements: ['Win any boss duel in Glacial Trials 3D Arena'],
    steps: [
      {
        id: 'step-trial-win',
        title: 'Defeat an Arena Boss',
        description: 'Reduce an opposing boss HP to 0 in Glacial Trials.',
        districtId: 'trials',
        triggerKind: 'trials_win',
        targetCount: 1,
      },
    ],
  },
  {
    id: 'mission-clean-water-impact',
    title: 'Clean-Water Impact Mission',
    summary: 'Inspect solar well infrastructure, fund clean water liters, and export a creator card celebrating the impact.',
    difficulty: 'initiate',
    xpReward: 500,
    badgeId: 'ach-water-steward',
    unlockArchetypeId: 'liquid_water',
    unlockCosmeticLabel: 'Wellspring Steward Mantle',
    requirements: ['Record a clean-water impact session in The Wellspring', 'Export a card/PNG/WebM in Flurry Studio'],
    steps: [
      {
        id: 'step-wellspring-fund',
        title: 'Fund Clean-Water Cert',
        description: 'Generate an impact certificate in The Wellspring.',
        districtId: 'wellspring',
        triggerKind: 'wellspring_donate',
        targetCount: 1,
      },
      {
        id: 'step-flurry-share',
        title: 'Export Flurry Studio Media',
        description: 'Export a PNG, Collage, GIF, or WebM in Flurry Studio.',
        districtId: 'flurry',
        triggerKind: 'flurry_export',
        targetCount: 1,
      },
    ],
  },
];

export const CITADEL_ACHIEVEMENTS: readonly AchievementDefinition[] = [
  { id: 'ach-move-auditor', title: 'Move Auditor', description: 'Completed a Move bytecode audit & anchored proof.', accent: 'ice' },
  { id: 'ach-threat-hunter', title: 'Threat Hunter', description: 'Caught phishing lures & signed a hybrid PQ cert.', accent: 'rose' },
  { id: 'ach-glacier-router', title: 'Glacier Router', description: 'Simulated DeepBook Dust-to-$LOFI clean-water routing.', accent: 'aqua' },
  { id: 'ach-redstuff-survivor', title: 'Red Stuff Survivor', description: 'Rebuilt Walrus shards across a multi-node outage.', accent: 'gold' },
  { id: 'ach-veto-commander', title: 'Veto Commander', description: 'Blocked a rug mission via SENTINEL VETO.', accent: 'rose' },
  { id: 'ach-arena-victor', title: 'Arena Victor', description: 'Defeated an archetype boss in Glacial Trials.', accent: 'gold' },
  { id: 'ach-water-steward', title: 'Water Steward', description: 'Championed clean water & creator storytelling.', accent: 'aqua' },
];
