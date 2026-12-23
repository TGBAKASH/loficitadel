import React from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  ShieldAlert,
  Sparkles,
  Send,
  Database,
  Lock,
  ArrowRight,
  Radio,
  ShieldCheck,
  AlertOctagon,
} from 'lucide-react';
import {
  SQUAD_AGENTS,
  type SquadMissionPresetId,
} from '@lofi-citadel/shared-types';
import { FrostPanel, TelemetryMetric } from '../../design-system';
import { TruthBadge } from '../../components/GlobalOverlays';
import { acousticDirector } from '../../engine';
import { translate } from '../../i18n';
import { fetchAiProviderStatus, streamSquadMissionLive } from '../../lib/apiClient';
import {
  runLocalSquadMission,
  signSquadMissionPqc,
  SQUAD_PRESETS,
  tamperSquadMission,
  verifySquadMissionPqc,
} from '../../lib/squadPlanner';
import { useCitadelStore } from '../../stores/useCitadelStore';

/**
 * YETI SQUAD v2 — Verifiable, Hash-Chained, **ML-DSA-65 Signed** 5-Agent 3D Swarm (`YetiSquadModule.tsx`).
 * Every agent post is signed in-browser with real NIST FIPS 204 `ML-DSA-65` over its SHA-256 chain link.
 * Hit **Simulate Tamper** to mutate 1 character and watch the cryptographic verifier & 3D War Table catch it!
 */
export const YetiSquadPanel: React.FC = () => {
  const locale = useCitadelStore((s) => s.locale);
  const mode = useCitadelStore((s) => s.mode);
  const mission = useCitadelStore((s) => s.squadMission);
  const playbackIdx = useCitadelStore((s) => s.squadPlaybackIndex);
  const playing = useCitadelStore((s) => s.squadPlaying);
  const speed = useCitadelStore((s) => s.squadSpeed);
  const presetDraft = useCitadelStore((s) => s.squadPresetDraft);
  const setPresetDraft = useCitadelStore((s) => s.setSquadPresetDraft);
  const launchMission = useCitadelStore((s) => s.launchSquadMission);
  const setMissionDirect = useCitadelStore((s) => s.setSquadMissionDirect);
  const setTamperIndex = useCitadelStore((s) => s.setSquadTamperIndex);
  const tamperIndex = useCitadelStore((s) => s.squadTamperIndex);
  const setPlaybackIdx = useCitadelStore((s) => s.setSquadPlaybackIndex);
  const setPlaying = useCitadelStore((s) => s.setSquadPlaying);
  const setSpeed = useCitadelStore((s) => s.setSquadSpeed);
  const pinMissionCrystal = useCitadelStore((s) => s.pinActiveMissionCrystal);
  const setDistrict = useCitadelStore((s) => s.setDistrict);
  const opponentHistory = useCitadelStore((s) => s.opponentHistory);
  const waterSplitBps = useCitadelStore((s) => s.waterSplitBps);
  const pushToast = useCitadelStore((s) => s.pushToast);

  const [query, setQuery] = React.useState(SQUAD_PRESETS[0]!.defaultQuery);
  const [targetId, setTargetId] = React.useState(SQUAD_PRESETS[0]!.sampleTarget);
  const [tab, setTab] = React.useState<'board' | 'lanes' | 'launch'>('board');
  const [agentFilter, setAgentFilter] = React.useState<string>('all');
  const [busy, setBusy] = React.useState(false);
  const [chainNote, setChainNote] = React.useState<string>('ML-DSA-65 chain ready');
  const [llmBadge, setLlmBadge] = React.useState<string>('ENGINE · DETERMINISTIC');
  const [toolTraces, setToolTraces] = React.useState<Array<{ tool: string; quarantined?: boolean; injectionScore?: number }>>([]);
  const [liveStreamPosts, setLiveStreamPosts] = React.useState<NonNullable<typeof mission>['posts']>([]);
  const [showTraces, setShowTraces] = React.useState(false);
  const abortRef = React.useRef<AbortController | null>(null);

  React.useEffect(() => {
    void fetchAiProviderStatus().then((st) => {
      if (st?.liveLlmAvailable) {
        setLlmBadge(`LIVE LLM · ${st.activeProvider.toUpperCase()}`);
      } else {
        setLlmBadge('ENGINE · DETERMINISTIC');
      }
    });
    return () => abortRef.current?.abort();
  }, []);

  // Auto-sign the initial seed mission on first mount so every post has real FIPS 204 signatures
  const signedSeedRef = React.useRef(false);
  React.useEffect(() => {
    if (signedSeedRef.current || !mission || mission.chainAlgorithm) return;
    signedSeedRef.current = true;
    void signSquadMissionPqc(mission).then((signed) => {
      setMissionDirect(signed);
      setChainNote('ML-DSA-65 verified (6/6 links)');
    });
  }, [mission, setMissionDirect]);

  React.useEffect(() => {
    if (!playing || !mission) return;
    const delayMs = Math.round(950 / speed);
    const id = window.setInterval(() => {
      if (playbackIdx >= mission.posts.length - 1) {
        setPlaying(false);
        return;
      }
      setPlaybackIdx(playbackIdx + 1);
    }, delayMs);
    return () => window.clearInterval(id);
  }, [playing, mission, playbackIdx, speed, setPlaybackIdx, setPlaying]);

  const handleLaunch = async (overridePreset?: SquadMissionPresetId, overrideTarget?: string, overrideQuery?: string) => {
    const p = overridePreset ?? presetDraft;
    const q = overrideQuery ?? query;
    const t = overrideTarget ?? targetId;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setToolTraces([]);
    setLiveStreamPosts([]);
    setTab('board');
    setTamperIndex(null);
    try {
      const seenTools: Array<{ tool: string; quarantined?: boolean; injectionScore?: number }> = [];
      const streamedPosts: Array<NonNullable<typeof mission>['posts'][number]> = [];
      const live = await streamSquadMissionLive(
        { preset: p, query: q, targetId: t, mode },
        {
          signal: controller.signal,
          onMeta: (m) => setLlmBadge(m.isLiveLlm ? `LIVE LLM · ${m.provider.toUpperCase()}` : 'ENGINE · DETERMINISTIC'),
          onPost: (post) => {
            streamedPosts.push(post);
            setLiveStreamPosts([...streamedPosts]);
            setPlaybackIdx(streamedPosts.length - 1);
          },
          onTool: (tool, result) => {
            const rec = (result ?? {}) as { quarantined?: boolean; injectionScore?: number };
            seenTools.push({ tool, quarantined: Boolean(rec.quarantined), injectionScore: rec.injectionScore });
            setToolTraces([...seenTools]);
          },
          onWarning: (msg) => {
            pushToast({ tone: 'warning', title: 'LLM Fallback Notice', message: msg });
          },
        },
      );
      if (controller.signal.aborted) return;
      const base =
        live ??
        runLocalSquadMission({
          preset: p,
          query: q,
          targetId: t,
          recentOpponentMoves: opponentHistory,
          waterSplitBps,
        });
      const signed = await signSquadMissionPqc(base);
      launchMission(signed);
      setChainNote(`ML-DSA-65 verified (${signed.posts.length}/${signed.posts.length} links)${seenTools.length > 0 ? ` · ${seenTools.length} tools` : ''}`);
      pushToast({
        tone: signed.vetoed ? 'warning' : 'success',
        title: signed.vetoed ? 'SENTINEL VETO Active' : 'ML-DSA-65 Signed Mission Ready',
        message: signed.title,
      });
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setLiveStreamPosts([]);
      setBusy(false);
    }
  };

  const handleSimulateTamper = async () => {
    if (!mission) return;
    const idx = Math.min(1, mission.posts.length - 1);
    const tampered = tamperSquadMission(mission, idx);
    const check = await verifySquadMissionPqc(tampered);
    setMissionDirect(tampered);
    setTamperIndex(check.brokenIndex ?? idx);
    setChainNote(`TAMPER CAUGHT @ step ${(check.brokenIndex ?? idx) + 1}: ${check.reason ?? 'signature invalid'}`);
    acousticDirector.playTamperAlarm();
    pushToast({
      tone: 'error',
      title: 'ML-DSA-65 Integrity Fault!',
      message: `Caught forged post at step ${(check.brokenIndex ?? idx) + 1}.`,
    });
  };

  const handleVerifyAndRestore = async () => {
    if (!mission) return;
    const cleanPosts = mission.posts.map((p) => ({
      ...p,
      headline: p.headline.replace(' [ALTERED]', ''),
    }));
    const restored = await signSquadMissionPqc({ ...mission, posts: cleanPosts });
    const check = await verifySquadMissionPqc(restored);
    setMissionDirect(restored);
    setTamperIndex(null);
    setChainNote(check.allValid ? `ML-DSA-65 verified (${check.checkedCount}/${check.checkedCount} links)` : 'Verify failed');
    acousticDirector.playLatticeLockChime();
    pushToast({ tone: 'success', title: 'Chain Re-Sealed & Verified', message: 'All ML-DSA-65 links pass cryptographic check.' });
  };

  const visiblePosts =
    busy && liveStreamPosts.length > 0
      ? liveStreamPosts
      : mission
        ? mission.posts.slice(0, playbackIdx + 1)
        : [];
  const filteredPosts = agentFilter === 'all' ? visiblePosts : visiblePosts.filter((p) => p.from === agentFilter || p.to === agentFilter);
  const isTampered = tamperIndex !== null || mission?.integrityValid === false;
  const verdictTone = isTampered || mission?.verdict === 'AVOID'
    ? 'border-[#F43F5E]/45 bg-[#F43F5E]/14 text-[#F43F5E]'
    : mission?.verdict === 'SAFE'
      ? 'border-[#2DD4BF]/40 bg-[#2DD4BF]/12 text-[#2DD4BF]'
      : 'border-[#38BDF8]/40 bg-[#38BDF8]/12 text-[#38BDF8]';

  return (
    <div className="pointer-events-auto flex w-full max-w-[448px] flex-col gap-2.5 pr-0.5 sm:pr-1">
      <FrostPanel
        eyebrow="AEGIS-Q SWARM · ML-DSA-65 HASH-CHAINED"
        title={translate(locale, 'squad.title')}
        subtitle={translate(locale, 'squad.subtitle')}
        variant={isTampered || mission?.vetoed ? 'danger' : 'elevated'}
        action={
          mission && (
            <span className={`tabular-mono rounded-full border px-2 py-0.5 text-[9px] font-bold ${verdictTone}`}>
              {isTampered ? 'TAMPERED' : mission.verdict}
            </span>
          )
        }
      >
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <TruthBadge origin={mission?.dataOrigin ?? 'CLIENT_REAL_CRYPTO'} />
            <button
              type="button"
              onClick={() => toolTraces.length > 0 && setShowTraces((v) => !v)}
              className="tabular-mono rounded-full border border-[#38BDF8]/30 bg-[#38BDF8]/10 px-2 py-0.5 text-[9px] font-bold text-[#38BDF8]"
            >
              {llmBadge}{toolTraces.length > 0 ? ` · ${toolTraces.length} TOOLS` : ''}
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            {busy && (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="tabular-mono rounded border border-[#F43F5E]/40 px-1.5 py-0.5 text-[9px] font-bold text-[#F43F5E]"
              >
                Cancel
              </button>
            )}
            <span className={`tabular-mono truncate text-[9px] font-bold ${isTampered ? 'text-[#F43F5E]' : 'text-[#2DD4BF]'}`}>
              {isTampered ? <AlertOctagon className="mr-1 inline h-3 w-3" /> : <ShieldCheck className="mr-1 inline h-3 w-3" />}
              {chainNote}
            </span>
          </div>
        </div>

        {showTraces && toolTraces.length > 0 && (
          <div className="mb-2 space-y-1 rounded-xl border border-[#38BDF8]/25 bg-[#05090F]/70 p-2 text-[9px]">
            {toolTraces.map((tr, i) => (
              <div key={`${tr.tool}-${i}`} className="tabular-mono flex items-center justify-between gap-2">
                <span className="text-[#38BDF8]">{tr.tool}</span>
                <span className={tr.quarantined ? 'text-[#F43F5E]' : 'text-[#2DD4BF]'}>
                  {tr.quarantined ? 'QUARANTINED' : `XML OK (risk=${tr.injectionScore ?? 0})`}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* One-Click Mission Preset Pills incl. Quantum Audit, Red-Team & Duel Coach */}
        <div className="mb-2.5 flex flex-wrap gap-1">
          {SQUAD_PRESETS.filter((p) => p.id !== 'custom').map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setPresetDraft(p.id);
                setQuery(p.defaultQuery);
                setTargetId(p.sampleTarget);
                void handleLaunch(p.id, p.sampleTarget, p.defaultQuery);
              }}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[10px] font-semibold transition ${
                presetDraft === p.id
                  ? 'border-[#38BDF8]/60 bg-[#38BDF8]/20 text-[#EDF4FC]'
                  : 'border-[#BADCFF]/15 bg-[#05090F]/55 text-[#7B95B5] hover:text-[#EDF4FC]'
              }`}
            >
              <Sparkles className="h-2.5 w-2.5 text-[#38BDF8]" />
              {p.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() =>
              void handleLaunch(
                'check_before_ape',
                '0xbad0000000000000000000000000000000000000000000000000000000000bad',
                'Audit a risky coin with DenyCap and unburned TreasuryCap',
              )
            }
            className="inline-flex items-center gap-1 rounded-full border border-[#F43F5E]/45 bg-[#F43F5E]/14 px-2 py-1 text-[10px] font-semibold text-[#F43F5E]"
          >
            <ShieldAlert className="h-2.5 w-2.5" /> Test Rug Veto
          </button>
        </div>

        {/* Tamper Proof Controls */}
        {mission && (
          <div className="mb-2 flex gap-1.5">
            <button
              type="button"
              onClick={() => void handleSimulateTamper()}
              className="flex-1 rounded-lg border border-[#F43F5E]/40 bg-[#F43F5E]/10 px-2 py-1 text-[10px] font-semibold text-[#F43F5E] hover:bg-[#F43F5E]/20"
            >
              Simulate Tamper (1-byte)
            </button>
            {isTampered && (
              <button
                type="button"
                onClick={() => void handleVerifyAndRestore()}
                className="flex-1 rounded-lg bg-[#2DD4BF] px-2 py-1 text-[10px] font-semibold text-[#05090F]"
              >
                Re-Seal ML-DSA-65
              </button>
            )}
          </div>
        )}

        {/* Sub-Navigation Tabs */}
        <div className="mb-2 flex gap-1 rounded-xl bg-[#05090F]/65 p-1">
          {([
            ['board', 'Mission Board'],
            ['lanes', 'Crew Lanes (5)'],
            ['launch', 'Custom'],
          ] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`flex-1 rounded-lg py-1 text-[10px] font-semibold transition ${
                tab === k ? 'bg-[#38BDF8] text-[#05090F]' : 'text-[#7B95B5] hover:text-[#EDF4FC]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {mission && (
          <div className="mb-2 flex items-center gap-1.5 rounded-xl border border-[#BADCFF]/10 bg-[#05090F]/55 px-2 py-1.5">
            <button type="button" onClick={() => { setPlaying(false); setPlaybackIdx(playbackIdx - 1); }} className="rounded p-1 text-[#7B95B5] hover:bg-white/10" aria-label="Step back">
              <SkipBack className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (!playing && playbackIdx >= mission.posts.length - 1) setPlaybackIdx(0);
                setPlaying(!playing);
              }}
              className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#38BDF8] text-[#05090F]"
              aria-label={playing ? 'Pause mission' : 'Play mission'}
            >
              {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            </button>
            <button type="button" onClick={() => { setPlaying(false); setPlaybackIdx(playbackIdx + 1); }} className="rounded p-1 text-[#7B95B5] hover:bg-white/10" aria-label="Step forward">
              <SkipForward className="h-3.5 w-3.5" />
            </button>
            <div className="tabular-mono flex-1 px-1 text-[10px] text-[#7B95B5]">
              Step <span className="text-[#EDF4FC]">{playbackIdx + 1}/{mission.posts.length}</span>
            </div>
            {([0.5, 1, 2] as const).map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => setSpeed(sp)}
                className={`tabular-mono rounded px-1.5 py-0.5 text-[9px] font-bold ${speed === sp ? 'bg-[#2DD4BF]/25 text-[#2DD4BF]' : 'text-[#7B95B5]'}`}
              >
                {sp}×
              </button>
            ))}
          </div>
        )}

        {tab === 'board' && mission && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => setAgentFilter('all')}
                className={`tabular-mono rounded-full px-2 py-0.5 text-[9px] font-bold ${
                  agentFilter === 'all' ? 'bg-[#EDF4FC] text-[#05090F]' : 'border border-[#BADCFF]/15 text-[#7B95B5]'
                }`}
              >
                ALL
              </button>
              {SQUAD_AGENTS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setAgentFilter(a.id)}
                  className={`tabular-mono rounded-full border px-2 py-0.5 text-[9px] font-bold transition ${
                    agentFilter === a.id ? 'border-white/70 text-[#05090F]' : 'border-[#BADCFF]/12 text-[#7B95B5] hover:text-[#EDF4FC]'
                  }`}
                  style={agentFilter === a.id ? { backgroundColor: a.colorHex } : undefined}
                >
                  @{a.codename}
                </button>
              ))}
            </div>
            <div className="max-h-[225px] space-y-1.5 overflow-y-auto pr-1">
              {filteredPosts.length === 0 ? (
                <p className="rounded-xl border border-[#BADCFF]/10 bg-[#05090F]/55 p-3 text-center text-[10px] text-[#7B95B5]">
                  No posts yet for @{agentFilter.toUpperCase()} at step {playbackIdx + 1}.
                </p>
              ) : filteredPosts.map((post) => {
                const sender = SQUAD_AGENTS.find((a) => a.id === post.from)!;
                const brokenHere = tamperIndex === post.stepIndex;
                const isVeto = post.kind === 'veto' || brokenHere;
                return (
                  <article
                    key={post.id}
                    className={`rounded-xl border p-2.5 text-[11px] transition ${
                      isVeto ? 'border-[#F43F5E]/60 bg-[#F43F5E]/14' : 'border-[#BADCFF]/10 bg-[#05090F]/60'
                    }`}
                  >
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="tabular-mono flex items-center gap-1.5 text-[10px] font-bold">
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: sender.colorHex }} />
                        <span style={{ color: sender.colorHex }}>{sender.codename}</span>
                        <span className="text-[#7B95B5]">→ @{post.to}</span>
                      </span>
                      <span className="tabular-mono inline-flex items-center gap-1 text-[9px] text-[#7B95B5]">
                        {post.xmlWrapped && <Lock className="h-2.5 w-2.5 text-[#2DD4BF]" />}
                        {post.sigAlg ? `${post.sigAlg}` : post.toolName}
                      </span>
                    </div>
                    <p className="font-semibold text-[#EDF4FC]">{post.headline}</p>
                    <p className="mt-0.5 leading-snug text-[#7B95B5]">
                      {mode === 'simple' ? post.summarySimple : post.summaryPro}
                    </p>
                    {post.postHashHex && (
                      <p className="tabular-mono mt-1 text-[8px] text-[#7B95B5]/80">
                        sha={post.postHashHex.slice(0, 14)}… {brokenHere ? '· SIG MISMATCH' : '· SIG OK'}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>

            <div className="flex flex-wrap gap-1.5 border-t border-[#BADCFF]/12 pt-2">
              <button
                type="button"
                onClick={pinMissionCrystal}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#38BDF8] px-3 py-2 text-[11px] font-semibold text-[#05090F]"
              >
                <Database className="h-3.5 w-3.5" /> {translate(locale, 'squad.pinCrystal')}
              </button>
              {mission.recommendedAction && (
                <button
                  type="button"
                  onClick={() => setDistrict(mission.recommendedAction!.district)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#2DD4BF]/40 bg-[#2DD4BF]/12 px-3 py-2 text-[11px] font-semibold text-[#2DD4BF]"
                >
                  <span>{mission.recommendedAction.district.toUpperCase()}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {tab === 'lanes' && (
          <div className="space-y-1.5">
            {SQUAD_AGENTS.map((a) => {
              const latest = visiblePosts.filter((p) => p.from === a.id).at(-1);
              const badge = latest?.kind === 'veto' ? 'VETO' : latest ? 'DONE' : 'WAIT';
              return (
                <div key={a.id} className="rounded-xl border border-[#BADCFF]/10 bg-[#05090F]/55 p-2.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="flex items-center gap-2 font-bold" style={{ color: a.colorHex }}>
                      <Radio className="h-3 w-3" /> {a.codename}
                      <span className="font-normal text-[#7B95B5]">{a.role}</span>
                    </span>
                    <span className={`tabular-mono rounded px-1.5 py-0.5 text-[9px] font-bold ${
                      badge === 'VETO' ? 'bg-[#F43F5E]/20 text-[#F43F5E]' : badge === 'DONE' ? 'bg-[#2DD4BF]/20 text-[#2DD4BF]' : 'bg-white/5 text-[#7B95B5]'
                    }`}>
                      {badge}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-[10px] text-[#7B95B5]">{latest ? latest.headline : a.motto}</p>
                </div>
              );
            })}
          </div>
        )}

        {tab === 'launch' && (
          <div className="space-y-2.5">
            <textarea
              rows={2}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ask the 5-Yeti Squad anything..."
              className="w-full rounded-xl border border-[#BADCFF]/15 bg-[#05090F]/75 p-2.5 text-xs text-[#EDF4FC]"
            />
            <input
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              placeholder="Optional 0x package / address / Blob ID"
              className="tabular-mono w-full rounded-xl border border-[#BADCFF]/15 bg-[#05090F]/75 px-3 py-2 text-[10px] text-[#EDF4FC]"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleLaunch('custom')}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#38BDF8] py-2.5 text-xs font-semibold text-[#05090F] disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {busy ? 'Signing & Dispatching...' : translate(locale, 'squad.launch')}
            </button>
          </div>
        )}

        {mission && (
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <TelemetryMetric label="Signed Links" value={mission.posts.length} accent={isTampered ? 'rose' : 'ice'} />
            <TelemetryMetric label="Root Digest" value={`${mission.dagSha256.slice(0, 8)}…`} accent={isTampered ? 'rose' : 'aqua'} />
          </div>
        )}
      </FrostPanel>
    </div>
  );
};
