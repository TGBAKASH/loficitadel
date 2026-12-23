import {
  CITADEL_MISSIONS,
  CitadelProfileStateSchema,
  type CitadelProfileState,
  type MissionDefinition,
  type MissionTriggerKind,
} from '@lofi-citadel/shared-types';
import type { CitadelEvent } from '../stores/citadelBus';

/**
 * Reusable Event-Driven Mission Engine & RPG Progression Calculator (`missionEngine.ts`).
 * Pure functions keep state transitions deterministic, auditable, and unit-testable.
 */

export interface LevelProgress {
  level: number;
  title: string;
  currentLevelXp: number;
  nextLevelXp: number;
  progressRatio: number;
}

const RANK_TITLES: readonly string[] = [
  'Frost Initiate',
  'Glacier Scout',
  'Cryo Analyst',
  'Shield Warden',
  'DeepBook Router',
  'Archivist Prime',
  'Sentinel Commander',
  'Mythic Sovereign',
];

export function getTodayDayKey(nowMs = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function createInitialProfile(displayName = 'guest-yeti.sui', nowMs = Date.now()): CitadelProfileState {
  return {
    displayName,
    totalXp: 0,
    stepProgress: {},
    completedMissionIds: [],
    claimedMissionIds: [],
    unlockedBadges: [],
    unlockedCosmetics: ['Classic White Fur Coat'],
    unlockedArchetypes: ['classic_dp'],
    history: [],
    streakDays: 1,
    lastActiveDayKey: getTodayDayKey(nowMs),
  };
}

export function validateProfileState(candidate: unknown): candidate is CitadelProfileState {
  return CitadelProfileStateSchema.safeParse(candidate).success;
}

export function computeLevelFromXp(totalXp: number): LevelProgress {
  const safe = Math.max(0, Math.floor(totalXp));
  const xpPerLevel = 450;
  const level = Math.floor(safe / xpPerLevel) + 1;
  const currentLevelXp = safe % xpPerLevel;
  const title = RANK_TITLES[Math.min(RANK_TITLES.length - 1, Math.floor((level - 1) / 1))] ?? 'Mythic Sovereign';
  return {
    level,
    title,
    currentLevelXp,
    nextLevelXp: xpPerLevel,
    progressRatio: currentLevelXp / xpPerLevel,
  };
}

export function mapEventToTriggerKinds(event: CitadelEvent): MissionTriggerKind[] {
  switch (event.type) {
    case 'shield.audit_completed':
      return ['shield_audit'];
    case 'shield.homoglyph_tested':
      return ['shield_homoglyph_or_poison'];
    case 'shield.pqc_signed':
      return ['pqc_sign'];
    case 'deepbook.swap_simulated':
      return ['deepbook_swap_sim'];
    case 'walrus.reconstructed':
      return ['walrus_outage_recover'];
    case 'walrus.crystal_pinned':
      return ['walrus_pin'];
    case 'squad.veto_triggered':
      return ['squad_veto_caught'];
    case 'trials.finished':
      return event.winner === 'player' ? ['trials_win'] : [];
    case 'wellspring.donation_fired':
      return ['wellspring_donate'];
    case 'flurry.exported':
      return ['flurry_export'];
    default:
      return [];
  }
}

export interface MissionEvalResult {
  profile: CitadelProfileState;
  changed: boolean;
  newlyCompleted: MissionDefinition[];
}

export function evaluateBusEventForMissions(
  current: CitadelProfileState,
  event: CitadelEvent,
  catalog: readonly MissionDefinition[] = CITADEL_MISSIONS,
  nowMs = Date.now(),
): MissionEvalResult {
  const triggers = mapEventToTriggerKinds(event);
  if (triggers.length === 0) {
    return { profile: current, changed: false, newlyCompleted: [] };
  }

  const nextStepProgress = { ...current.stepProgress };
  const completedSet = new Set(current.completedMissionIds);
  const newlyCompleted: MissionDefinition[] = [];
  let changed = false;

  for (const mission of catalog) {
    if (completedSet.has(mission.id)) continue;

    for (const step of mission.steps) {
      if (triggers.includes(step.triggerKind)) {
        const prev = nextStepProgress[step.id] ?? 0;
        if (prev < step.targetCount) {
          nextStepProgress[step.id] = prev + 1;
          changed = true;
        }
      }
    }

    const allStepsDone = mission.steps.every((step) => (nextStepProgress[step.id] ?? 0) >= step.targetCount);
    if (allStepsDone) {
      completedSet.add(mission.id);
      newlyCompleted.push(mission);
      changed = true;
    }
  }

  if (!changed) {
    return { profile: current, changed: false, newlyCompleted: [] };
  }

  const today = getTodayDayKey(nowMs);
  const yesterday = getTodayDayKey(nowMs - 86_400_000);
  const nextStreak =
    current.lastActiveDayKey === today
      ? current.streakDays
      : current.lastActiveDayKey === yesterday
        ? current.streakDays + 1
        : 1;

  return {
    profile: {
      ...current,
      stepProgress: nextStepProgress,
      completedMissionIds: [...completedSet],
      streakDays: nextStreak,
      lastActiveDayKey: today,
    },
    changed: true,
    newlyCompleted,
  };
}

function deterministicReceiptHash(missionId: string, completedAtMs: number): string {
  let h = 2166136261;
  const input = `${missionId}:${completedAtMs}:citadel-v1`;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `msn_${(h >>> 0).toString(16).padStart(8, '0')}_${completedAtMs.toString(36)}`;
}

export function claimMissionReward(
  current: CitadelProfileState,
  missionId: string,
  catalog: readonly MissionDefinition[] = CITADEL_MISSIONS,
  nowMs = Date.now(),
): { profile: CitadelProfileState; awarded: MissionDefinition | null } {
  const mission = catalog.find((m) => m.id === missionId);
  if (!mission) return { profile: current, awarded: null };
  if (!current.completedMissionIds.includes(missionId)) return { profile: current, awarded: null };
  if (current.claimedMissionIds.includes(missionId)) return { profile: current, awarded: null };

  const badges = new Set(current.unlockedBadges);
  badges.add(mission.badgeId);
  const cosmetics = new Set(current.unlockedCosmetics);
  if (mission.unlockCosmeticLabel) cosmetics.add(mission.unlockCosmeticLabel);
  const archetypes = new Set(current.unlockedArchetypes);
  if (mission.unlockArchetypeId) archetypes.add(mission.unlockArchetypeId);

  return {
    awarded: mission,
    profile: {
      ...current,
      totalXp: current.totalXp + mission.xpReward,
      claimedMissionIds: [...current.claimedMissionIds, missionId],
      unlockedBadges: [...badges],
      unlockedCosmetics: [...cosmetics],
      unlockedArchetypes: [...archetypes],
      history: [
        {
          missionId: mission.id,
          title: mission.title,
          xpAwarded: mission.xpReward,
          verificationHash: deterministicReceiptHash(mission.id, nowMs),
          completedAtMs: nowMs,
        },
        ...current.history,
      ].slice(0, 50),
    },
  };
}
