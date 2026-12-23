import React from 'react';
import {
  Swords,
  Lock,
  Play,
  Pause,
  SkipForward,
} from 'lucide-react';
import { getArchetypeSpec, type YetiArchetypeId, type YetiStance } from '@lofi-citadel/shared-types';
import { FrostPanel, TelemetryMetric } from '../../design-system';
import { translate } from '../../i18n';
import { acousticDirector } from '../../engine';
import { useCitadelStore } from '../../stores/useCitadelStore';
import { sha256HexBrowser } from '../shared/securityHelpers';

const PAYOFF: Record<YetiStance, Record<YetiStance, -1 | 0 | 1>> = {
  Cryo: { Cryo: 0, Gale: 1, Tectonic: 1, Aurora: -1 },
  Gale: { Cryo: -1, Gale: 0, Tectonic: 1, Aurora: -1 },
  Tectonic: { Cryo: -1, Gale: -1, Tectonic: 0, Aurora: 1 },
  Aurora: { Cryo: 1, Gale: 1, Tectonic: -1, Aurora: 0 },
};

const STANCES: YetiStance[] = ['Cryo', 'Gale', 'Tectonic', 'Aurora'];
const BOSS_LADDER: Array<{
  id: YetiArchetypeId;
  title: string;
  maxHp: number;
  bias: YetiStance;
}> = [
  { id: 'cryo_crystal', title: 'Frost Scout', maxHp: 90, bias: 'Cryo' },
  { id: 'glitch_snowboard', title: 'Gale Rider', maxHp: 100, bias: 'Gale' },
  { id: 'obsidian_magma', title: 'Obsidian Warden', maxHp: 115, bias: 'Tectonic' },
  { id: 'xray_spectral', title: 'X-Ray Phantom', maxHp: 125, bias: 'Aurora' },
  { id: 'paladin_gold', title: 'Solar Sovereign', maxHp: 140, bias: 'Aurora' },
];

export const GlacialTrialsPanel: React.FC = () => {
  const locale = useCitadelStore((s) => s.locale);
  const triggerTrialClash = useCitadelStore((s) => s.triggerTrialClash);
  const saveTrialReplay = useCitadelStore((s) => s.saveTrialReplay);
  const trialReplays = useCitadelStore((s) => s.trialReplays);
  const setDistrict = useCitadelStore((s) => s.setDistrict);
  const setFlurryPose = useCitadelStore((s) => s.setFlurryPose);
  const yetiLoadout = useCitadelStore((s) => s.yetiLoadout);
  const bossIdx = useCitadelStore((s) => s.bossLadderIndex);
  const setBossIdx = useCitadelStore((s) => s.setBossLadderIndex);
  const defeatedBosses = useCitadelStore((s) => s.defeatedBosses);
  const markBossDefeated = useCitadelStore((s) => s.markBossDefeated);
  const unlockArchetype = useCitadelStore((s) => s.unlockArchetype);
  const pushToast = useCitadelStore((s) => s.pushToast);

  const playerSpec = getArchetypeSpec(yetiLoadout.archetypeId);
  const bossMeta = BOSS_LADDER[bossIdx % BOSS_LADDER.length]!;
  const bossSpec = getArchetypeSpec(bossMeta.id);
  // Real stat link from equipped Runway / Vault Yeti archetype into Arena Duel combat!
  const playerPowerBonus = Math.max(0, Math.round((playerSpec.stats.speed + playerSpec.stats.intelligence - 170) / 3));
  const playerDefenseBonus = Math.max(0, Math.round((playerSpec.stats.stamina - 85) / 2));
  const clashDmg = 24 + playerPowerBonus;
  const takenDmg = Math.max(12, 22 - playerDefenseBonus);

  const [tab, setTab] = React.useState<'arena' | 'commit' | 'replays'>('arena');
  const [difficulty, setDifficulty] = React.useState<'scout' | 'tactician' | 'grandmaster'>('tactician');
  const [round, setRound] = React.useState(1);
  const [playerHp, setPlayerHp] = React.useState(100);
  const [aiHp, setAiHp] = React.useState(bossMeta.maxHp);
  const [turns, setTurns] = React.useState<Array<{ round: number; playerStance: YetiStance; aiStance: YetiStance; outcome: -1 | 0 | 1 }>>([]);
  const [log, setLog] = React.useState<string>(`Facing ${bossMeta.title} (${bossMeta.bias} specialist) — pick a stance.`);

  // Commit-reveal PvP sandbox state
  const [commitStance, setCommitStance] = React.useState<YetiStance>('Cryo');
  const [commitSalt, setCommitSalt] = React.useState('glacier-salt-42');
  const [revealSalt, setRevealSalt] = React.useState('glacier-salt-42');
  const [verifyMsg, setVerifyMsg] = React.useState<string | null>(null);
  const [commitHash, setCommitHash] = React.useState<string | null>(null);
  const [countdown, setCountdown] = React.useState(180);
  const [revealed, setRevealed] = React.useState(false);

  // Replay Theater state
  const [activeReplayIdx, setActiveReplayIdx] = React.useState(0);
  const [replayStep, setReplayStep] = React.useState(0);
  const [replayPlaying, setReplayPlaying] = React.useState(false);

  React.useEffect(() => {
    if (!commitHash || revealed) return;
    const t = window.setInterval(() => setCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearInterval(t);
  }, [commitHash, revealed]);

  React.useEffect(() => {
    if (!replayPlaying) return;
    const rep = trialReplays[activeReplayIdx];
    if (!rep) return;
    const t = window.setInterval(() => {
      setReplayStep((s) => {
        if (s >= rep.turns.length - 1) {
          setReplayPlaying(false);
          return s;
        }
        const next = rep.turns[s + 1];
        if (next) triggerTrialClash(next.playerStance, next.aiStance, next.outcome);
        return s + 1;
      });
    }, 900);
    return () => window.clearInterval(t);
  }, [replayPlaying, trialReplays, activeReplayIdx, triggerTrialClash]);

  const evByStance = React.useMemo(() => {
    const oppHist = turns.map((t) => t.aiStance);
    const freq: Record<YetiStance, number> = { Cryo: 1, Gale: 1, Tectonic: 1, Aurora: 1 };
    oppHist.forEach((s) => { freq[s] += 1; });
    const tot = Object.values(freq).reduce((a, b) => a + b, 0);
    return STANCES.map((s) => ({
      stance: s,
      ev: STANCES.reduce((acc, opp) => acc + (freq[opp] / tot) * PAYOFF[s][opp], 0),
    }));
  }, [turns]);

  const playStance = (stance: YetiStance) => {
    if (playerHp === 0 || aiHp === 0) return;
    const aiPick =
      difficulty === 'scout'
        ? (round % 2 === 1 ? bossMeta.bias : STANCES[(round + stance.length) % 4]!)
        : difficulty === 'tactician'
          ? (round % 3 === 1 ? bossMeta.bias : STANCES[(round * 3 + stance.length + bossIdx) % 4]!)
          : STANCES.reduce((best, cand) => (PAYOFF[cand][stance] > PAYOFF[best][stance] ? cand : best), bossMeta.bias);
    const outcome = PAYOFF[stance][aiPick];
    triggerTrialClash(stance, aiPick, outcome);

    const nextAiHp = outcome === 1 ? Math.max(0, aiHp - clashDmg) : aiHp;
    const nextPlHp = outcome === -1 ? Math.max(0, playerHp - takenDmg) : playerHp;
    const nextTurns = [...turns, { round, playerStance: stance, aiStance: aiPick, outcome }];
    setAiHp(nextAiHp);
    setPlayerHp(nextPlHp);
    setTurns(nextTurns);
    setRound((r) => r + 1);
    setLog(
      outcome === 1
        ? `R${round}: ${playerSpec.name}'s ${stance} shattered ${aiPick}! (-${clashDmg} AI HP)`
        : outcome === -1
          ? `R${round}: AI's ${aiPick} countered ${stance}. (-${takenDmg} HP, armor -${playerDefenseBonus})`
          : `R${round}: Elemental clash! Both chose ${stance}.`,
    );

    if (nextAiHp === 0 || nextPlHp === 0) {
      saveTrialReplay({
        walrusBlobId: `rep_${Date.now().toString(36)}_${nextTurns.length}`,
        winner: nextAiHp === 0 ? 'player' : 'opponent',
        turns: nextTurns,
      });
      if (nextAiHp === 0) {
        markBossDefeated(bossIdx);
        unlockArchetype(bossSpec.id);
        pushToast({
          tone: 'success',
          title: `Boss Cleared: ${bossMeta.title}!`,
          message: `Defeated ${bossSpec.name} — advancing Boss Ladder.`,
        });
        const nextIdx = (bossIdx + 1) % BOSS_LADDER.length;
        setBossIdx(nextIdx);
        setAiHp(BOSS_LADDER[nextIdx]!.maxHp);
      }
    }
  };

  const activeReplay = trialReplays[activeReplayIdx];

  return (
    <div className="pointer-events-auto flex w-full max-w-sm flex-col gap-3 pr-0.5 sm:pr-1">
      <FrostPanel
        eyebrow="COMMIT-REVEAL PVP · ADAPTIVE AI ARENA"
        title={translate(locale, 'trials.title')}
        subtitle={translate(locale, 'trials.subtitle')}
        variant="elevated"
      >
        <div className="mb-2.5 flex gap-1 rounded-xl bg-[#05090F]/65 p-1">
          {([
            ['arena', 'AI Spar'],
            ['commit', 'Commit-Reveal'],
            ['replays', `Replays (${trialReplays.length})`],
          ] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`flex-1 rounded-lg py-1 text-[10px] font-semibold ${
                tab === k ? 'bg-[#38BDF8] text-[#05090F]' : 'text-[#7B95B5] hover:text-[#EDF4FC]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'arena' && (
          <>
            <div className="mb-2 rounded-xl border-2 border-[#38BDF8]/40 bg-[#05090F]/80 p-2">
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-bold tracking-wider text-[#EDF4FC]">[LOFI] {playerSpec.name.toUpperCase()}</span>
                <span className="tabular-mono text-[#F59E0B]">VS {bossMeta.title.toUpperCase()}</span>
              </div>
              <div className="tabular-mono mt-1 flex justify-between text-[9px] text-[#2DD4BF]">
                <span>STAMINA [{playerSpec.stats.stamina}]</span>
                <span>SPEED [{playerSpec.stats.speed}]</span>
                <span>BIAS [{bossMeta.bias.toUpperCase()}]</span>
              </div>
              <div className="mt-1.5 flex gap-1">
                {BOSS_LADDER.map((boss, i) => {
                  const beaten = defeatedBosses.includes(i);
                  return (
                  <button
                    key={boss.id}
                    type="button"
                    onClick={() => {
                      setBossIdx(i);
                      setPlayerHp(100);
                      setAiHp(boss.maxHp);
                      setTurns([]);
                      setRound(1);
                      setLog(`Facing ${boss.title} (${boss.bias} specialist) — pick a stance.`);
                    }}
                    className={`flex-1 rounded py-0.5 text-[8px] font-bold ${
                      i === bossIdx ? 'bg-[#F59E0B] text-[#05090F]' : beaten ? 'border border-[#2DD4BF]/50 text-[#2DD4BF]' : 'border border-[#BADCFF]/15 text-[#7B95B5]'
                    }`}
                  >
                    B{i + 1}{beaten ? '✓' : ''}
                  </button>
                  );
                })}
              </div>
            </div>

            <div className="mb-2 flex gap-1">
              {(['scout', 'tactician', 'grandmaster'] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDifficulty(d)}
                  className={`flex-1 rounded-md py-1 text-[9px] font-bold uppercase ${
                    difficulty === d ? 'bg-[#2DD4BF] text-[#05090F]' : 'border border-[#BADCFF]/15 text-[#7B95B5]'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <TelemetryMetric label="Your Yeti HP" value={playerHp} accent="aqua" />
              <TelemetryMetric label="Rival AI HP" value={aiHp} accent="gold" />
            </div>
            <p className="mt-2.5 rounded-xl border border-[#BADCFF]/12 bg-[#05090F]/55 px-3 py-2 text-xs text-[#EDF4FC]">
              {log}
            </p>
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              {STANCES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => playStance(s)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#38BDF8]/30 bg-[#38BDF8]/10 px-3 py-2 text-xs font-semibold text-[#EDF4FC] transition hover:bg-[#38BDF8]/25"
                >
                  <Swords className="h-3.5 w-3.5 text-[#38BDF8]" />
                  {s}
                </button>
              ))}
            </div>
            {/* AI Coach Expected Value Bars */}
            <div className="mt-3 space-y-1 border-t border-[#BADCFF]/10 pt-2">
              <p className="text-[9px] uppercase tracking-[0.12em] text-[#7B95B5]">AI Coach EV Estimate</p>
              {evByStance.map(({ stance, ev }) => (
                <div key={stance} className="flex items-center gap-2 text-[10px]">
                  <span className="w-16 text-[#EDF4FC]">{stance}</span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#05090F]">
                    <div
                      className={`h-full ${ev >= 0 ? 'bg-[#2DD4BF]' : 'bg-[#F43F5E]'}`}
                      style={{ width: `${Math.min(100, Math.max(8, (ev + 1) * 50))}%` }}
                    />
                  </div>
                  <span className="tabular-mono w-10 text-right text-[#7B95B5]">{ev >= 0 ? `+${ev.toFixed(2)}` : ev.toFixed(2)}</span>
                </div>
              ))}
            </div>
            {(playerHp === 0 || aiHp === 0) && (
              <div className="mt-2.5 flex gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setPlayerHp(100);
                    setAiHp(bossMeta.maxHp);
                    setRound(1);
                    setTurns([]);
                    setLog(`Arena reset — facing ${bossMeta.title}.`);
                  }}
                  className="flex-1 rounded-xl bg-[#2DD4BF] py-2 text-xs font-semibold text-[#05090F]"
                >
                  Rematch
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFlurryPose('strike_combo');
                    setDistrict('flurry');
                  }}
                  className="flex-1 rounded-xl border border-[#38BDF8]/40 py-2 text-xs font-semibold text-[#38BDF8]"
                >
                  Send to Flurry
                </button>
              </div>
            )}
          </>
        )}

        {tab === 'commit' && (
          <div className="space-y-2.5 text-xs">
            <p className="text-[11px] text-[#7B95B5]">
              Seal your move using WebCrypto SHA-256 (`stance||salt`) before your rival picks — matching Move `glacial_trials::arena`.
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              {STANCES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setCommitStance(s)}
                  className={`rounded-lg py-1.5 text-[11px] font-semibold ${commitStance === s ? 'bg-[#38BDF8] text-[#05090F]' : 'border border-[#BADCFF]/15 text-[#EDF4FC]'}`}
                >
                  {s}
                </button>
              ))}
            </div>
            <input
              value={commitSalt}
              onChange={(e) => setCommitSalt(e.target.value)}
              className="tabular-mono w-full rounded-xl border border-[#BADCFF]/15 bg-[#05090F]/75 px-3 py-1.5 text-[10px] text-[#EDF4FC]"
            />
            <button
              type="button"
              onClick={async () => {
                const h = await sha256HexBrowser(`${commitStance}||${commitSalt}`);
                setCommitHash(h);
                setRevealSalt(commitSalt);
                setVerifyMsg(null);
                setCountdown(180);
                setRevealed(false);
                acousticDirector.playUiClick('confirm');
              }}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#38BDF8] py-2 text-xs font-semibold text-[#05090F]"
            >
              <Lock className="h-3.5 w-3.5" /> Seal SHA-256 Commitment
            </button>
            {commitHash && (
              <div className="space-y-2 rounded-xl border border-[#2DD4BF]/30 bg-[#05090F]/75 p-2.5">
                <p className="tabular-mono break-all text-[10px] text-[#2DD4BF]">{commitHash}</p>
                <input
                  value={revealSalt}
                  onChange={(e) => setRevealSalt(e.target.value)}
                  placeholder="Reveal salt"
                  className="tabular-mono w-full rounded-lg border border-[#BADCFF]/15 bg-[#05090F] px-2 py-1 text-[9px] text-[#EDF4FC]"
                  aria-label="Reveal salt preimage"
                />
                <div className="flex items-center justify-between gap-1.5">
                  <span className="tabular-mono text-[10px] text-[#F59E0B]">TTL: {countdown}s</span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={async () => {
                        const bad = await sha256HexBrowser(`${commitStance}||wrong-salt`);
                        setVerifyMsg(bad === commitHash ? 'Unexpected match' : 'REJECTED: Wrong salt fails SHA-256 preimage check.');
                        acousticDirector.playSentinelVetoHorn();
                      }}
                      className="rounded-lg border border-[#F43F5E]/40 px-2 py-1 text-[9px] font-semibold text-[#F43F5E]"
                    >
                      Test Wrong Salt
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const check = await sha256HexBrowser(`${commitStance}||${revealSalt}`);
                        if (check !== commitHash) {
                          setVerifyMsg('REJECTED: Reveal preimage mismatch — cheating prevented.');
                          acousticDirector.playSentinelVetoHorn();
                          return;
                        }
                        setRevealed(true);
                        setVerifyMsg(`VERIFIED: Preimage matches committed hash (${commitStance}).`);
                        triggerTrialClash(commitStance, bossMeta.bias, PAYOFF[commitStance][bossMeta.bias]);
                      }}
                      className="rounded-lg bg-[#2DD4BF] px-2.5 py-1 text-[10px] font-semibold text-[#05090F]"
                    >
                      {revealed ? `Revealed` : 'Reveal Move'}
                    </button>
                  </div>
                </div>
                {verifyMsg && (
                  <p className={`tabular-mono text-[9px] ${verifyMsg.startsWith('REJECTED') ? 'text-[#F43F5E]' : 'text-[#2DD4BF]'}`}>{verifyMsg}</p>
                )}
              </div>
            )}
          </div>
        )}

        {tab === 'replays' && (
          <div className="space-y-2 text-xs">
            {trialReplays.length === 0 ? (
              <p className="rounded-xl border border-[#BADCFF]/10 bg-[#05090F]/55 p-3 text-[11px] text-[#7B95B5]">
                Finish an AI Spar match to auto-archive a Walrus 3D Replay here.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap gap-1">
                  {trialReplays.map((rep, idx) => (
                    <button
                      key={rep.id}
                      type="button"
                      onClick={() => { setActiveReplayIdx(idx); setReplayStep(0); setReplayPlaying(false); }}
                      className={`tabular-mono rounded-lg px-2 py-1 text-[10px] ${idx === activeReplayIdx ? 'bg-[#38BDF8] text-[#05090F]' : 'border border-[#BADCFF]/15 text-[#7B95B5]'}`}
                    >
                      #{idx + 1} ({rep.winner})
                    </button>
                  ))}
                </div>
                {activeReplay && (
                  <div className="rounded-xl border border-[#BADCFF]/12 bg-[#05090F]/70 p-2.5">
                    <p className="tabular-mono text-[10px] text-[#2DD4BF]">Blob: {activeReplay.walrusBlobId}</p>
                    <p className="mt-1 text-[11px] text-[#EDF4FC]">
                      Turn {replayStep + 1}/{activeReplay.turns.length}: {activeReplay.turns[replayStep]?.playerStance} vs {activeReplay.turns[replayStep]?.aiStance}
                    </p>
                    <div className="mt-2 flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => setReplayPlaying((v) => !v)}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-[#38BDF8] py-1.5 text-[10px] font-semibold text-[#05090F]"
                      >
                        {replayPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                        {replayPlaying ? 'Pause' : 'Play'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const next = Math.min(activeReplay.turns.length - 1, replayStep + 1);
                          setReplayStep(next);
                          const t = activeReplay.turns[next];
                          if (t) triggerTrialClash(t.playerStance, t.aiStance, t.outcome);
                        }}
                        className="inline-flex items-center justify-center rounded-lg border border-[#BADCFF]/20 px-3 py-1.5 text-[10px] text-[#EDF4FC]"
                      >
                        <SkipForward className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </FrostPanel>
    </div>
  );
};
