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
      <div className="mb-4 rounded-xl border border-[#4D7EAF]/25 bg-[#F7F4EC] p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="tabular-mono text-[10px] font-bold uppercase tracking-[0.14em] text-[#A5844A]">
              LVL {lvl.level} · {lvl.title}
            </p>
            <p className="text-sm font-semibold text-[#1B2430]">
              {profile.displayName} <span className="tabular-mono text-[11px] font-normal text-[#43505C]">· {profile.totalXp.toLocaleString()} XP · {profile.streakDays}d streak</span>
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
      <div className="mb-3 flex gap-1 rounded-xl bg-[#F7F4EC] p-1">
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
            className={`flex-1 rounded-lg py-1.5 text-[10px] font-semibold transition ${
              tab === key ? 'bg-[#4D7EAF] text-[#FFFDF7]' : 'text-[#43505C] hover:text-[#1B2430]'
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
                className={`rounded-xl border p-3 transition ${
                  claimed
                    ? 'border-[#3D7672]/30 bg-[#3D7672]/5'
                    : done
                      ? 'border-[#A5844A]/50 bg-[#A5844A]/10'
                      : 'border-[#D4CFC2] bg-[#F7F4EC]'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex flex-wrap items-center gap-1.5">
                      <StatusChip label={mission.difficulty} tone={diffTone} />
                      <StatusChip label={`+${mission.xpReward} XP`} tone="gold" />
                      {claimed && <StatusChip label="VERIFIED" tone="aqua" />}
                    </div>
                    <h3 className="text-xs font-bold text-[#1B2430] sm:text-sm">{mission.title}</h3>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-[#43505C]">{mission.summary}</p>
                  </div>
                  {claimed ? (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-[#3D7672]/15 px-2.5 py-1.5 text-[10px] font-bold text-[#3D7672]">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Claimed
                    </span>
                  ) : done ? (
                    <button
                      type="button"
                      onClick={() => claimMission(mission.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#A5844A] px-3 py-1.5 text-[10px] font-bold text-[#F7F4EC] transition hover:brightness-110"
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
                        className="flex items-center justify-between gap-2 rounded-lg border border-white/5 bg-white/[0.03] px-2.5 py-1.5"
                      >
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 text-[10px] font-semibold text-[#1B2430]">
                            {stepDone ? (
                              <CheckCircle2 className="h-3 w-3 shrink-0 text-[#3D7672]" />
                            ) : (
                              <ShieldCheck className="h-3 w-3 shrink-0 text-[#43505C]" />
                            )}
                            <span className="truncate">{step.title}</span>
                            <span className="tabular-mono text-[#43505C]">({count}/{step.targetCount})</span>
                          </p>
                          <p className="truncate pl-4 text-[9px] text-[#43505C]">{step.description}</p>
                        </div>
                        {!stepDone && (
                          <button
                            type="button"
                            onClick={() => {
                              setDistrict(step.districtId as CitadelDistrictId);
                              setOpen(false);
                            }}
                            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#4D7EAF]/35 bg-[#4D7EAF]/12 px-2 py-1 text-[9px] font-semibold text-[#4D7EAF] hover:bg-[#4D7EAF]/22"
                          >
                            Launch <ArrowRight className="h-2.5 w-2.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
                {mission.unlockCosmeticLabel && (
                  <p className="mt-2 text-[9px] text-[#43505C]">
                    Unlock: <span className="font-semibold text-[#A5844A]">{mission.unlockCosmeticLabel}</span>
                    {mission.unlockArchetypeId && <> · Archetype <span className="tabular-mono text-[#4D7EAF]">{mission.unlockArchetypeId}</span></>}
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
            <div key={cos} className="flex items-center gap-2 rounded-xl border border-[#3D7672]/30 bg-[#3D7672]/10 px-3 py-2.5">
              <Sparkles className="h-4 w-4 text-[#3D7672]" />
              <span className="text-xs font-semibold text-[#1B2430]">{cos}</span>
            </div>
          ))}
          {profile.unlockedArchetypes.map((arch) => (
            <div key={arch} className="flex items-center justify-between rounded-xl border border-[#4D7EAF]/30 bg-[#4D7EAF]/10 px-3 py-2.5">
              <span className="tabular-mono text-xs font-semibold text-[#4D7EAF]">{arch}</span>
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
                className={`rounded-xl border p-3 ${
                  unlocked ? 'border-[#A5844A]/40 bg-[#A5844A]/10' : 'border-[#D4CFC2] bg-[#F7F4EC] opacity-60'
                }`}
              >
                <div className="flex items-center gap-2">
                  {unlocked ? <Trophy className="h-4 w-4 text-[#A5844A]" /> : <Award className="h-4 w-4 text-[#43505C]" />}
                  <span className="text-xs font-bold text-[#1B2430]">{ach.title}</span>
                </div>
                <p className="mt-1 text-[10px] text-[#43505C]">{ach.description}</p>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'history' && (
        <div className="space-y-1.5">
          {profile.history.length === 0 ? (
            <p className="rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] py-8 text-center text-xs text-[#43505C]">
              Complete and claim your first mission to build verifiable history.
            </p>
          ) : (
            profile.history.map((h) => (
              <div key={h.verificationHash} className="flex items-center justify-between gap-2 rounded-xl border border-[#D4CFC2] bg-[#F7F4EC] px-3 py-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-[#1B2430]">
                    <History className="h-3.5 w-3.5 text-[#3D7672]" /> {h.title}
                  </p>
                  <p className="tabular-mono truncate text-[9px] text-[#43505C]">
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
