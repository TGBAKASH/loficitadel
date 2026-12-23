import { create } from 'zustand';
import type { CitadelProfileState, YetiArchetypeId } from '@lofi-citadel/shared-types';
import {
  claimMissionReward,
  createInitialProfile,
  evaluateBusEventForMissions,
  validateProfileState,
} from '../lib/missionEngine';
import { loadPersisted, savePersisted } from '../lib/persistence';
import { citadelBus } from './citadelBus';
import { useCitadelStore } from './useCitadelStore';
import { acousticDirector } from '../engine';

const STORAGE_KEY = 'citadel.profile.v1';
const STORAGE_VERSION = 1;

interface MissionStoreState {
  hubOpen: boolean;
  profile: CitadelProfileState;
  setHubOpen: (open: boolean) => void;
  claimMission: (missionId: string) => void;
  resetProfile: () => void;
}

const initialProfile = loadPersisted<CitadelProfileState>(
  STORAGE_KEY,
  STORAGE_VERSION,
  createInitialProfile(),
  validateProfileState,
);

export const useMissionStore = create<MissionStoreState>((set, get) => ({
  hubOpen: false,
  profile: initialProfile,
  setHubOpen: (hubOpen) => set({ hubOpen }),
  claimMission: (missionId) => {
    const res = claimMissionReward(get().profile, missionId);
    if (!res.awarded) return;
    savePersisted(STORAGE_KEY, STORAGE_VERSION, res.profile);
    set({ profile: res.profile });

    const citadel = useCitadelStore.getState();
    citadel.awardXp(res.awarded.xpReward, `Mission complete: ${res.awarded.title}`);
    if (res.awarded.unlockArchetypeId) {
      citadel.unlockArchetype(res.awarded.unlockArchetypeId as YetiArchetypeId);
    }
    acousticDirector.playReconstructionChord();
    citadel.pushToast({
      tone: 'success',
      title: `Mission Reward: +${res.awarded.xpReward} XP`,
      message: res.awarded.unlockCosmeticLabel
        ? `Unlocked ${res.awarded.unlockCosmeticLabel}!`
        : res.awarded.title,
    });
  },
  resetProfile: () => {
    const fresh = createInitialProfile();
    savePersisted(STORAGE_KEY, STORAGE_VERSION, fresh);
    set({ profile: fresh });
  },
}));

// Subscribe once to the shared Citadel Nervous System bus so real actions advance missions
let busBound = false;
if (!busBound) {
  busBound = true;
  citadelBus.subscribe((env) => {
    const cur = useMissionStore.getState().profile;
    const res = evaluateBusEventForMissions(cur, env.event);
    if (!res.changed) return;
    savePersisted(STORAGE_KEY, STORAGE_VERSION, res.profile);
    useMissionStore.setState({ profile: res.profile });
    const citadel = useCitadelStore.getState();
    for (const m of res.newlyCompleted) {
      acousticDirector.playCrystalChime(0.8);
      citadel.pushToast({
        tone: 'success',
        title: `Mission Ready: ${m.title}`,
        message: `Open Missions to claim +${m.xpReward} XP & unlock.`,
      });
    }
  });
}
