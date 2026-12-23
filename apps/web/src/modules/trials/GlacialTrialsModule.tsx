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
    <div className="pointer-events-auto flex w-full max-w-full flex-col gap-3 pr-0.5 sm:pr-1">
      <FrostPanel
        eyebrow="COMMIT-REVEAL PVP · ADAPTIVE AI ARENA"
        title={translate(locale, 'trials.title')}
        subtitle={translate(locale, 'trials.subtitle')}
        variant="elevated"
      >
        <div className="mb-2.5 flex gap-1 rounded-[4px] border p-1" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
          {([
            ['arena', 'AI Spar'],
            ['commit', 'Commit-Reveal'],
            ['replays', `Replays (${trialReplays.length})`],
          ] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`flex-1 rounded-[4px] py-1 text-[10px] font-medium ${
                tab === k ? 'btn-primary' : 'btn-secondary'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'arena' && (
          <>
            <div className="mb-2 rounded-[4px] border p-2" style={{ borderColor: 'var(--line-strong)', background: 'var(--bg)' }}>
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-medium tracking-wider" style={{ color: 'var(--text-primary)' }}>[LOFI] {playerSpec.name.toUpperCase()}</span>
                <span className="tabular-mono" style={{ color: 'var(--warn)' }}>VS {bossMeta.title.toUpperCase()}</span>
              </div>
              <div className="tabular-mono mt-1 flex justify-between text-[9px]" style={{ color: 'var(--ok)' }}>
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
                    className={`flex-1 rounded-[4px] py-0.5 text-[9px] font-medium ${i === bossIdx ? 'btn-primary' : 'btn-secondary'}`}
                    style={i !== bossIdx && beaten ? { borderColor: 'var(--ok)', color: 'var(--ok)' } : undefined}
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
                  className={`flex-1 rounded-[4px] py-1 text-[9px] font-medium uppercase ${
                    difficulty === d ? 'btn-primary' : 'btn-secondary'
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
            <p className="mt-2.5 rounded-[4px] border px-3 py-2 text-xs" style={{ borderColor: 'var(--line)', background: 'var(--bg)', color: 'var(--text-primary)' }}>
              {log}
            </p>
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              {STANCES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => playStance(s)}
                  className="btn-secondary inline-flex items-center justify-center gap-1.5 rounded-[4px] px-3 py-2 text-xs font-medium"
                >
                  <Swords className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                  {s}
                </button>
              ))}
            </div>
            {/* AI Coach Expected Value Bars */}
            <div className="mt-3 space-y-1 border-t pt-2" style={{ borderColor: 'var(--line)' }}>
              <p className="text-[9px] uppercase tracking-[0.12em]" style={{ color: 'var(--text-muted)' }}>AI Coach EV Estimate</p>
              {evByStance.map(({ stance, ev }) => (
                <div key={stance} className="flex items-center gap-2 text-[10px]">
                  <span className="w-16" style={{ color: 'var(--text-primary)' }}>{stance}</span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-[2px]" style={{ background: 'var(--bg)' }}>
                    <div
                      className="h-full"
                      style={{
                        width: `${Math.min(100, Math.max(8, (ev + 1) * 50))}%`,
                        background: ev >= 0 ? 'var(--ok)' : 'var(--danger)',
                      }}
                    />
                  </div>
                  <span className="tabular-mono w-10 text-right" style={{ color: 'var(--text-secondary)' }}>{ev >= 0 ? `+${ev.toFixed(2)}` : ev.toFixed(2)}</span>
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
                  className="btn-primary flex-1 rounded-[4px] py-2 text-xs font-medium"
                >
                  Rematch
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFlurryPose('strike_combo');
                    setDistrict('flurry');
                  }}
                  className="btn-secondary flex-1 rounded-[4px] py-2 text-xs font-medium"
                >
                  Send to Flurry
                </button>
              </div>
            )}
          </>
        )}

        {tab === 'commit' && (
          <div className="space-y-2.5 text-xs">
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              Local preview of WebCrypto SHA-256 (<code className="tabular-mono">stance||salt</code>) — keep move + salt local until reveal.
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              {STANCES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setCommitStance(s)}
                  className={`rounded-[4px] py-1.5 text-[11px] font-medium ${commitStance === s ? 'btn-primary' : 'btn-secondary'}`}
                >
                  {s}
                </button>
              ))}
            </div>
            <input
              value={commitSalt}
              onChange={(e) => setCommitSalt(e.target.value)}
              className="tabular-mono w-full rounded-[4px] border px-3 py-1.5 text-[10px] outline-none"
              style={{ borderColor: 'var(--line)', background: 'var(--bg)', color: 'var(--text-primary)' }}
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
              className="btn-primary inline-flex w-full items-center justify-center gap-1.5 rounded-[4px] py-2 text-xs font-medium"
            >
              <Lock className="h-3.5 w-3.5" /> Seal SHA-256 Commitment
            </button>
            {commitHash && (
              <div className="space-y-2 rounded-[4px] border p-2.5" style={{ borderColor: 'var(--ok)', background: 'var(--bg)' }}>
                <p className="tabular-mono break-all text-[10px]" style={{ color: 'var(--ok)' }}>{commitHash}</p>
                <input
                  value={revealSalt}
                  onChange={(e) => setRevealSalt(e.target.value)}
                  placeholder="Reveal salt"
                  className="tabular-mono w-full rounded-[4px] border px-2 py-1 text-[10px] outline-none"
                  style={{ borderColor: 'var(--line)', background: 'var(--surface)', color: 'var(--text-primary)' }}
                  aria-label="Reveal salt preimage"
                />
                <div className="flex items-center justify-between gap-1.5">
                  <span className="tabular-mono text-[10px]" style={{ color: 'var(--warn)' }}>TTL: {countdown}s</span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={async () => {
                        const bad = await sha256HexBrowser(`${commitStance}||wrong-salt`);
                        setVerifyMsg(bad === commitHash ? 'Unexpected match' : 'REJECTED: Wrong salt fails SHA-256 preimage check.');
                        acousticDirector.playSentinelVetoHorn();
                      }}
                      className="btn-secondary rounded-[4px] px-2 py-1 text-[9px] font-medium"
                      style={{ color: 'var(--danger)' }}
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
                      className="btn-primary rounded-[4px] px-2.5 py-1 text-[10px] font-medium"
                    >
                      {revealed ? `Revealed` : 'Reveal Move'}
                    </button>
                  </div>
                </div>
                {verifyMsg && (
                  <p className="tabular-mono text-[9px]" style={{ color: verifyMsg.startsWith('REJECTED') ? 'var(--danger)' : 'var(--ok)' }}>{verifyMsg}</p>
                )}
              </div>
            )}
          </div>
        )}

        {tab === 'replays' && (
          <div className="space-y-2 text-xs">
            {trialReplays.length === 0 ? (
              <p className="rounded-[4px] border p-3 text-[11px]" style={{ borderColor: 'var(--line)', background: 'var(--bg)', color: 'var(--text-secondary)' }}>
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
                      className={`tabular-mono rounded-[4px] px-2 py-1 text-[10px] ${idx === activeReplayIdx ? 'btn-primary' : 'btn-secondary'}`}
                    >
                      #{idx + 1} ({rep.winner})
                    </button>
                  ))}
                </div>
                {activeReplay && (
                  <div className="rounded-[4px] border p-2.5" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
                    <p className="tabular-mono text-[10px]" style={{ color: 'var(--ok)' }}>Blob: {activeReplay.walrusBlobId}</p>
                    <p className="mt-1 text-[11px]" style={{ color: 'var(--text-primary)' }}>
                      Turn {replayStep + 1}/{activeReplay.turns.length}: {activeReplay.turns[replayStep]?.playerStance} vs {activeReplay.turns[replayStep]?.aiStance}
                    </p>
                    <div className="mt-2 flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => setReplayPlaying((v) => !v)}
                        className="btn-primary inline-flex flex-1 items-center justify-center gap-1 rounded-[4px] py-1.5 text-[10px] font-medium"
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
                        className="btn-secondary inline-flex items-center justify-center rounded-[4px] px-3 py-1.5 text-[10px]"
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
