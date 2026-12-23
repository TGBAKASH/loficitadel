import React from 'react';
import { Award, CheckCircle2, ArrowRight, Sparkles, ShieldCheck, History, Trophy } from 'lucide-react';
import {
  CITADEL_ACHIEVEMENTS,
  CITADEL_MISSIONS,
  type CitadelDistrictId,
} from '@lofi-citadel/shared-types';
import { ModalShell, ProgressBar, StatusChip } from '../../design-system';
import { computeLevelFromXp } from '../../lib/missionEngine';
import { useMissionStore } from '../../stores/useMissionStore';
import { useCitadelStore } from '../../stores/useCitadelStore';

/**
 * Verifiable Mission Command Center & Persistent Yeti Progression (`MissionHubDrawer.tsx`).
 * Every step tracks real cross-district actions emitted over `citadelBus`.
 */
export const MissionHubDrawer: React.FC = () => {
  const open = useMissionStore((s) => s.hubOpen);
  const setOpen = useMissionStore((s) => s.setHubOpen);
  const profile = useMissionStore((s) => s.profile);
  const claimMission = useMissionStore((s) => s.claimMission);
  const setDistrict = useCitadelStore((s) => s.setDistrict);

  const [tab, setTab] = React.useState<'missions' | 'unlocks' | 'achievements' | 'history'>('missions');
  const lvl = React.useMemo(() => computeLevelFromXp(profile.totalXp), [profile.totalXp]);
  const completedCount = profile.completedMissionIds.length;
  const claimableCount = profile.completedMissionIds.filter((id) => !profile.claimedMissionIds.includes(id)).length;

  return (
    <ModalShell
      open={open}
      onClose={() => setOpen(false)}
      eyebrow="VERIFIABLE PROGRESSION · PERSISTENT PROFILE"
      title="Mission Command Center"
      maxWidthClass="max-w-2xl"
    >
      {/* Persistent Rank / Level Header */}
      <div className="mb-4 rounded-[4px] border p-3.5" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="tabular-mono text-[10px] font-medium uppercase tracking-[0.14em]" style={{ color: 'var(--warn)' }}>
              LVL {lvl.level} · {lvl.title}
            </p>
            <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
              {profile.displayName} <span className="tabular-mono text-[11px] font-normal" style={{ color: 'var(--text-secondary)' }}>· {profile.totalXp.toLocaleString()} XP · {profile.streakDays}d streak</span>
            </p>
          </div>
          <div className="flex gap-1.5">
            <StatusChip label={`${completedCount}/${CITADEL_MISSIONS.length} DONE`} tone="aqua" />
            {claimableCount > 0 && <StatusChip label={`${claimableCount} CLAIM`} tone="gold" pulse />}
          </div>
        </div>
        <ProgressBar
          className="mt-2.5"
          value={lvl.currentLevelXp}
          max={lvl.nextLevelXp}
          tone="aqua"
          label={`Next rank in ${lvl.nextLevelXp - lvl.currentLevelXp} XP`}
          showValue
        />
      </div>

      {/* Tabs */}
      <div className="mb-3 flex gap-1 rounded-[4px] border p-1" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
        {([
          ['missions', `Missions (${CITADEL_MISSIONS.length})`],
          ['unlocks', `Unlocks (${profile.unlockedCosmetics.length})`],
          ['achievements', `Badges (${profile.unlockedBadges.length})`],
          ['history', `History (${profile.history.length})`],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`flex-1 rounded-[4px] py-1.5 text-[10px] font-medium transition ${
              tab === key ? 'btn-primary' : 'btn-secondary'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'missions' && (
        <div className="space-y-2.5">
          {CITADEL_MISSIONS.map((mission) => {
            const done = profile.completedMissionIds.includes(mission.id);
            const claimed = profile.claimedMissionIds.includes(mission.id);
            const diffTone =
              mission.difficulty === 'legend'
                ? 'gold'
                : mission.difficulty === 'guardian'
                  ? 'ice'
                  : 'aqua';
            const totalTarget = mission.steps.reduce((acc, s) => acc + s.targetCount, 0);
            const totalDone = mission.steps.reduce(
              (acc, s) => acc + Math.min(s.targetCount, profile.stepProgress[s.id] ?? 0),
              0,
            );

            return (
              <div
                key={mission.id}
                className="rounded-[4px] border p-3 transition"
                style={{
                  borderColor: claimed ? 'var(--ok)' : done ? 'var(--warn)' : 'var(--line)',
                  background: 'var(--bg)',
                }}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex flex-wrap items-center gap-1.5">
                      <StatusChip label={mission.difficulty} tone={diffTone} />
                      <StatusChip label={`+${mission.xpReward} XP`} tone="gold" />
                      {claimed && <StatusChip label="VERIFIED" tone="aqua" />}
                    </div>
                    <h3 className="text-xs font-medium sm:text-sm" style={{ color: 'var(--text-primary)' }}>{mission.title}</h3>
                    <p className="mt-0.5 text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{mission.summary}</p>
                  </div>
                  {claimed ? (
                    <span className="inline-flex items-center gap-1 rounded-[4px] border px-2.5 py-1.5 text-[10px] font-medium" style={{ borderColor: 'var(--ok)', color: 'var(--ok)' }}>
                      <CheckCircle2 className="h-3.5 w-3.5" /> Claimed
                    </span>
                  ) : done ? (
                    <button
                      type="button"
                      onClick={() => claimMission(mission.id)}
                      className="btn-primary inline-flex items-center gap-1 rounded-[4px] px-3 py-1.5 text-[10px] font-medium"
                    >
                      <Sparkles className="h-3.5 w-3.5" /> Claim Reward
                    </button>
                  ) : null}
                </div>

                <ProgressBar className="mt-2.5" value={totalDone} max={totalTarget} tone={done ? 'gold' : 'ice'} />

                <div className="mt-2.5 space-y-1.5">
                  {mission.steps.map((step) => {
                    const count = Math.min(step.targetCount, profile.stepProgress[step.id] ?? 0);
                    const stepDone = count >= step.targetCount;
                    return (
                      <div
                        key={step.id}
                        className="flex items-center justify-between gap-2 rounded-[4px] border px-2.5 py-1.5"
                        style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}
                      >
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 text-[10px] font-medium" style={{ color: 'var(--text-primary)' }}>
                            {stepDone ? (
                              <CheckCircle2 className="h-3 w-3 shrink-0" style={{ color: 'var(--ok)' }} />
                            ) : (
                              <ShieldCheck className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                            )}
                            <span className="truncate">{step.title}</span>
                            <span className="tabular-mono" style={{ color: 'var(--text-muted)' }}>({count}/{step.targetCount})</span>
                          </p>
                          <p className="truncate pl-4 text-[9px]" style={{ color: 'var(--text-secondary)' }}>{step.description}</p>
                        </div>
                        {!stepDone && (
                          <button
                            type="button"
                            onClick={() => {
                              setDistrict(step.districtId as CitadelDistrictId);
                              setOpen(false);
                            }}
                            className="btn-secondary inline-flex shrink-0 items-center gap-1 rounded-[4px] px-2 py-1 text-[9px] font-medium"
                          >
                            Launch <ArrowRight className="h-2.5 w-2.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
                {mission.unlockCosmeticLabel && (
                  <p className="mt-2 text-[9px]" style={{ color: 'var(--text-muted)' }}>
                    Unlock: <span className="font-medium" style={{ color: 'var(--warn)' }}>{mission.unlockCosmeticLabel}</span>
                    {mission.unlockArchetypeId && <> · Archetype <span className="tabular-mono" style={{ color: 'var(--accent)' }}>{mission.unlockArchetypeId}</span></>}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {tab === 'unlocks' && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {profile.unlockedCosmetics.map((cos) => (
            <div key={cos} className="flex items-center gap-2 rounded-[4px] border px-3 py-2.5" style={{ borderColor: 'var(--ok)', background: 'var(--bg)' }}>
              <Sparkles className="h-4 w-4" style={{ color: 'var(--ok)' }} />
              <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>{cos}</span>
            </div>
          ))}
          {profile.unlockedArchetypes.map((arch) => (
            <div key={arch} className="flex items-center justify-between rounded-[4px] border px-3 py-2.5" style={{ borderColor: 'var(--accent)', background: 'var(--bg)' }}>
              <span className="tabular-mono text-xs font-medium" style={{ color: 'var(--accent)' }}>{arch}</span>
              <StatusChip label="EQUIP IN VAULT" tone="ice" />
            </div>
          ))}
        </div>
      )}

      {tab === 'achievements' && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {CITADEL_ACHIEVEMENTS.map((ach) => {
            const unlocked = profile.unlockedBadges.includes(ach.id);
            return (
              <div
                key={ach.id}
                className={`rounded-[4px] border p-3 ${unlocked ? '' : 'opacity-60'}`}
                style={{ borderColor: unlocked ? 'var(--warn)' : 'var(--line)', background: 'var(--bg)' }}
              >
                <div className="flex items-center gap-2">
                  {unlocked ? <Trophy className="h-4 w-4" style={{ color: 'var(--warn)' }} /> : <Award className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />}
                  <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>{ach.title}</span>
                </div>
                <p className="mt-1 text-[10px]" style={{ color: 'var(--text-secondary)' }}>{ach.description}</p>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'history' && (
        <div className="space-y-1.5">
          {profile.history.length === 0 ? (
            <p className="rounded-[4px] border py-8 text-center text-xs" style={{ borderColor: 'var(--line)', background: 'var(--bg)', color: 'var(--text-muted)' }}>
              Complete and claim your first mission to build verifiable history.
            </p>
          ) : (
            profile.history.map((h) => (
              <div key={h.verificationHash} className="flex items-center justify-between gap-2 rounded-[4px] border px-3 py-2" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                    <History className="h-3.5 w-3.5" style={{ color: 'var(--ok)' }} /> {h.title}
                  </p>
                  <p className="tabular-mono truncate text-[9px]" style={{ color: 'var(--text-muted)' }}>
                    {h.verificationHash} · {new Date(h.completedAtMs).toLocaleString()}
                  </p>
                </div>
                <StatusChip label={`+${h.xpAwarded} XP`} tone="gold" />
              </div>
            ))
          )}
        </div>
      )}
    </ModalShell>
  );
};
