import { describe, expect, it } from 'vitest';
import { CITADEL_MISSIONS } from '@lofi-citadel/shared-types';
import {
  claimMissionReward,
  computeLevelFromXp,
  createInitialProfile,
  evaluateBusEventForMissions,
  validateProfileState,
} from '../../apps/web/src/lib/missionEngine.js';

describe('Mission Engine & Persistent Yeti Progression', () => {
  it('advances multi-step missions strictly from real bus events and unlocks rewards on claim', () => {
    const start = createInitialProfile('tester.sui', 1_700_000_000_000);
    expect(validateProfileState(start)).toBe(true);
    expect(computeLevelFromXp(0).level).toBe(1);

    // Step 1 of mission-audit-move-package
    const step1 = evaluateBusEventForMissions(start, {
      type: 'shield.audit_completed',
      packageId: '0x123',
      grade: 'A+',
      score: 100,
    });
    expect(step1.changed).toBe(true);
    expect(step1.newlyCompleted).toHaveLength(0);

    // Cannot claim before all steps complete
    const earlyClaim = claimMissionReward(step1.profile, 'mission-audit-move-package');
    expect(earlyClaim.awarded).toBeNull();

    // Step 2 completes the mission
    const step2 = evaluateBusEventForMissions(step1.profile, {
      type: 'walrus.crystal_pinned',
      blobId: 'demo_blob_1',
      title: 'Audit Dossier',
      kind: 'audit',
    });
    expect(step2.newlyCompleted.map((m) => m.id)).toContain('mission-audit-move-package');

    // Claiming grants XP, badge, cosmetic, archetype unlock, and receipt history
    const claimed = claimMissionReward(step2.profile, 'mission-audit-move-package', CITADEL_MISSIONS, 1_700_000_050_000);
    expect(claimed.awarded?.xpReward).toBe(400);
    expect(claimed.profile.totalXp).toBe(400);
    expect(claimed.profile.unlockedBadges).toContain('ach-move-auditor');
    expect(claimed.profile.unlockedArchetypes).toContain('cryo_crystal');
    expect(claimed.profile.unlockedCosmetics).toContain('Auditor Cryo Monocle');
    expect(claimed.profile.history).toHaveLength(1);
    expect(validateProfileState(claimed.profile)).toBe(true);

    // Duplicate claim is idempotent / rejected
    const dup = claimMissionReward(claimed.profile, 'mission-audit-move-package');
    expect(dup.awarded).toBeNull();
    expect(dup.profile.totalXp).toBe(400);
  });

  it('levels up smoothly and ignores unrelated events', () => {
    const start = createInitialProfile();
    const noop = evaluateBusEventForMissions(start, { type: 'ui.click', accent: 'soft' });
    expect(noop.changed).toBe(false);
    expect(computeLevelFromXp(900).level).toBe(3);
    expect(computeLevelFromXp(900).title).toBe('Cryo Analyst');
  });

  it('completes VET0 defense mission when SENTINEL triggers veto', () => {
    const start = createInitialProfile();
    const res = evaluateBusEventForMissions(start, {
      type: 'squad.veto_triggered',
      missionId: 'msn_1',
      reason: 'DenyCap detected',
    });
    expect(res.newlyCompleted.map((m) => m.id)).toContain('mission-defend-malicious-tx');
  });

  it('resets streak after missed days, increments on consecutive day, and completes DeepBook mission', () => {
    const day1 = Date.parse('2026-12-01T12:00:00Z');
    const day2 = Date.parse('2026-12-02T12:00:00Z');
    const day10 = Date.parse('2026-12-10T12:00:00Z');
    const p1 = createInitialProfile('streak.sui', day1);
    const p2 = evaluateBusEventForMissions(
      p1,
      { type: 'deepbook.swap_simulated', poolKey: 'LOFI_SUI', waterDonationSui: 0.2, litersFunded: 120, siteId: 'pk-thar' },
      CITADEL_MISSIONS,
      day2,
    );
    expect(p2.profile.streakDays).toBe(2);
    expect(p2.newlyCompleted.map((m) => m.id)).toContain('mission-deepbook-liquidity');

    const p3 = evaluateBusEventForMissions(
      p2.profile,
      { type: 'shield.pqc_signed', algorithm: 'ML-DSA-65' },
      CITADEL_MISSIONS,
      day10,
    );
    expect(p3.profile.streakDays).toBe(1);
  });
});
