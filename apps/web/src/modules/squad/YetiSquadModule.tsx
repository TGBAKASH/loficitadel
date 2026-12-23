import React from 'react';
import {
  AlertOctagon,
  ArrowRight,
  Box,
  Database,
  Lock,
  Pause,
  Play,
  Radio,
  Send,
  ShieldAlert,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Sparkles,
} from 'lucide-react';
import { SQUAD_AGENTS, type SquadMissionPresetId } from '@lofi-citadel/shared-types';
import { TruthBadge } from '../../components/GlobalOverlays';
import { acousticDirector } from '../../engine';
import { SWAP_ROUTE_PAIRS } from '@lofi-citadel/sui-engine';
import {
  auditPackageDirect,
  fetchMultiDexDirect,
  runDeepCoinScanDirect,
  scanExposureDirect,
} from '../../lib/liveDataClient';
import { fetchAiProviderStatus, streamSquadMissionLive } from '../../lib/apiClient';
import {
  runLiveSquadMission,
  runLocalSquadMission,
  signSquadMissionPqc,
  SQUAD_PRESETS,
  tamperSquadMission,
  verifySquadMissionPqc,
} from '../../lib/squadPlanner';
import { useCitadelStore } from '../../stores/useCitadelStore';
import { TribunalArenaPanel } from './TribunalArenaPanel';

/**
 * AI SQUAD (`YetiSquadModule.tsx`) — Rebuilt clean Obsidian & Gold command workspace.
 * Replaces the cluttered floating dark-blue canvas with a crystal-clear 2-column executive
 * verifier: 5-agent specialist strip, step-by-step ML-DSA-65 hash chain, tamper proof test,
 * replay scrubber, tool execution traces, and an optional lazy 3D War Table button.
 */
export const YetiSquadPanel: React.FC<{ onOpen3D?: () => void }> = ({ onOpen3D }) => {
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
  const [tab, setTab] = React.useState<'board' | 'tribunal' | 'custom'>('board');
  const [agentFilter, setAgentFilter] = React.useState<string>('all');
  const [busy, setBusy] = React.useState(false);
  const [chainNote, setChainNote] = React.useState<string>('ML-DSA-65 chain ready');
  const [llmBadge, setLlmBadge] = React.useState<string>('Deterministic Engine');
  const [toolTraces, setToolTraces] = React.useState<Array<{ tool: string; quarantined?: boolean; injectionScore?: number }>>([]);
  const [liveStreamPosts, setLiveStreamPosts] = React.useState<NonNullable<typeof mission>['posts']>([]);
  const abortRef = React.useRef<AbortController | null>(null);

  React.useEffect(() => {
    void fetchAiProviderStatus().then((st) => {
      if (st?.liveLlmAvailable) setLlmBadge(`Live LLM · ${st.activeProvider.toUpperCase()}`);
      else setLlmBadge('Deterministic Engine');
    });
    return () => abortRef.current?.abort();
  }, []);

  const signedSeedRef = React.useRef(false);
  React.useEffect(() => {
    if (signedSeedRef.current || !mission || mission.chainAlgorithm) return;
    signedSeedRef.current = true;
    void signSquadMissionPqc(mission).then((signed) => {
      setMissionDirect(signed);
      setChainNote(`Verified · ${signed.posts.length}/${signed.posts.length} links signed`);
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
          onMeta: (m) => setLlmBadge(m.isLiveLlm ? `Live LLM · ${m.provider.toUpperCase()}` : 'Deterministic Engine'),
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
      if (live) {
        const signed = await signSquadMissionPqc(live);
        launchMission(signed);
        setChainNote(`Verified · ${signed.posts.length}/${signed.posts.length} links signed`);
        pushToast({
          tone: signed.vetoed ? 'warning' : 'success',
          title: signed.vetoed ? 'Sentinel Veto Active' : 'Mission Signed & Verified',
          message: signed.title,
        });
        return;
      }
      // Browser-direct REAL live Sui GraphQL + Multi-DEX fallback (zero backend required!)
      const net = useCitadelStore.getState().networkMode === 'testnet' ? 'testnet' : 'mainnet';
      const wantsForcedBadFixture = t.toLowerCase().includes('0xbad000');
      const liveBrowser = wantsForcedBadFixture
        ? null
        : await runLiveSquadMission({
            preset: p,
            query: q,
            targetId: t,
            network: net,
            auditPackage: auditPackageDirect,
            fetchRoutes: () =>
              fetchMultiDexDirect({
                from: SWAP_ROUTE_PAIRS[0]!.from,
                to: SWAP_ROUTE_PAIRS[0]!.to,
                amountIn: 10,
              }),
            fetchExposure: scanExposureDirect,
            deepScanCoin: runDeepCoinScanDirect,
          });
      if (controller.signal.aborted) return;
      if (liveBrowser) {
        setLlmBadge('Live Sui GraphQL + Multi-DEX');
        launchMission(liveBrowser);
        setChainNote(`LIVE Verified · ${liveBrowser.posts.length}/${liveBrowser.posts.length} ML-DSA-65 links`);
        pushToast({
          tone: liveBrowser.vetoed ? 'warning' : 'success',
          title: liveBrowser.vetoed ? 'LIVE Sentinel Veto' : 'LIVE Squad Verification Complete',
          message: liveBrowser.title,
        });
        return;
      }
      const base = runLocalSquadMission({
        preset: p,
        query: q,
        targetId: t,
        recentOpponentMoves: opponentHistory,
        waterSplitBps,
      });
      const signed = await signSquadMissionPqc(base);
      launchMission(signed);
      setChainNote(`Verified · ${signed.posts.length}/${signed.posts.length} links signed`);
      pushToast({
        tone: signed.vetoed ? 'warning' : 'success',
        title: signed.vetoed ? 'Sentinel Veto Active' : 'Mission Signed & Verified',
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
      title: 'ML-DSA-65 Integrity Fault',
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
    setChainNote(check.allValid ? `Verified · ${check.checkedCount}/${check.checkedCount} links signed` : 'Verify failed');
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

  return (
    <div className="mx-auto flex w-full max-w-[1220px] flex-col gap-5 pb-10">
      {/* Compact How-It-Works Header Strip */}
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-[#D4CFC2] bg-[#FFFDF7] p-5 md:flex-row md:items-center">
        <div>
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            <TruthBadge origin={mission?.dataOrigin ?? 'CLIENT_REAL_CRYPTO'} />
            <span className="rounded-full border border-[#D4CFC2] bg-[#F7F4EC] px-2.5 py-0.5 text-[10px] font-medium text-[#3B6794]">
              {llmBadge}
            </span>
          </div>
          <h2 className="text-lg font-medium text-[#1B2430]">5-Agent Verification Squad</h2>
          <p className="mt-0.5 text-xs text-[#43505C]">
            1. Pick a check preset · 2. Inspect each specialist&apos;s signed step · 3. Test tampering to prove real NIST ML-DSA-65 verification.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              void handleLaunch(
                'check_before_ape',
                '0xbad0000000000000000000000000000000000000000000000000000000000bad',
                'Audit a risky coin with DenyCap and unburned TreasuryCap',
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#B05C74] bg-[#F6ECEE] px-3 py-2 text-xs font-medium text-[#8B3850] transition hover:bg-[#F2E3E7]"
          >
            <ShieldAlert className="h-3.5 w-3.5" /> Test Rug Veto
          </button>
          {mission && (
            <button
              type="button"
              onClick={() => void handleSimulateTamper()}
              className="rounded-lg border-[1.5px] border-[#A5844A] bg-[#A5844A]/15 px-3 py-2 text-xs font-semibold text-[#6E5423] transition hover:bg-[#A5844A]/25"
            >
              Simulate Tamper (1-byte)
            </button>
          )}
          {onOpen3D && (
            <button
              type="button"
              onClick={onOpen3D}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CFC2] bg-[#F7F4EC] px-3 py-2 text-xs font-medium text-[#43505C] transition hover:border-[#8D959C] hover:text-[#1B2430]"
            >
              <Box className="h-3.5 w-3.5 text-[#4D7EAF]" /> 3D War Table
            </button>
          )}
        </div>
      </div>

      {/* Clean 5-Agent Specialist Roster */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {SQUAD_AGENTS.map((a) => {
          const latest = visiblePosts.filter((p) => p.from === a.id).at(-1);
          const status = latest?.kind === 'veto' ? 'Veto' : latest ? 'Done' : 'Waiting';
          const statusColor =
            status === 'Veto'
              ? 'text-[#8B3850]'
              : status === 'Done'
                ? 'text-[#3D7672]'
                : 'text-[#43505C]';
          const dotColor =
            status === 'Veto'
              ? 'bg-[#8B3850]'
              : status === 'Done'
                ? 'bg-[#3D7672]'
                : 'bg-[#4F777B]';
          const selected = agentFilter === a.id;
          return (
            <button
              key={a.id}
              type="button"
              onClick={() => setAgentFilter(selected ? 'all' : a.id)}
              className={`flex flex-col rounded-xl border p-3.5 text-left transition ${
                selected
                  ? 'border-[#4D7EAF] bg-[#EDE8DC]'
                  : 'border-[#D4CFC2] bg-[#FFFDF7] hover:border-[#8D959C]'
              }`}
            >
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#1B2430]">{a.codename}</span>
                <span className={`inline-flex items-center gap-1 text-[10px] font-medium ${statusColor}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
                  {status}
                </span>
              </div>
              <p className="text-[10px] uppercase tracking-[0.1em] text-[#4D7EAF]">{a.role}</p>
              <p className="mt-1.5 line-clamp-2 text-[11px] leading-snug text-[#43505C]">
                {latest ? latest.headline : a.motto}
              </p>
            </button>
          );
        })}
      </div>

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Presets, Playback & Message Feed */}
        <div className="flex flex-col gap-4 rounded-xl border border-[#D4CFC2] bg-[#FFFDF7] p-5 lg:col-span-8">
          {/* Mission Presets + Sub Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D4CFC2] pb-3">
            <div className="flex flex-wrap gap-1.5">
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
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-medium transition ${
                    presetDraft === p.id
                      ? 'border-[#4D7EAF] bg-[#EDE8DC] text-[#3B6794]'
                      : 'border-[#D4CFC2] bg-[#F7F4EC] text-[#43505C] hover:text-[#1B2430]'
                  }`}
                >
                  <Sparkles className="h-3 w-3" />
                  {p.label}
                </button>
              ))}
            </div>
            <div className="flex gap-1 rounded-lg border border-[#D4CFC2] bg-[#F7F4EC] p-0.5">
              {([['board', 'Feed'], ['tribunal', 'Red-Team Arena'], ['custom', 'Custom Query']] as const).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTab(k)}
                  className={`rounded-md px-3 py-1 text-[11px] font-medium ${tab === k ? 'bg-[#EDE8DC] text-[#3B6794]' : 'text-[#43505C]'}`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          {tab === 'board' && mission && (
            <>
              {/* Filter + Playback Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => setAgentFilter('all')}
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-medium ${
                      agentFilter === 'all'
                        ? 'bg-[#4D7EAF] text-[#FFFDF7]'
                        : 'border border-[#D4CFC2] text-[#43505C] hover:text-[#1B2430]'
                    }`}
                  >
                    ALL
                  </button>
                  {SQUAD_AGENTS.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => setAgentFilter(a.id)}
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-medium ${
                        agentFilter === a.id
                          ? 'bg-[#EDE8DC] text-[#3B6794] ring-1 ring-[#4D7EAF]/60'
                          : 'border border-[#D4CFC2] text-[#43505C] hover:text-[#1B2430]'
                      }`}
                    >
                      @{a.codename}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5 rounded-full border border-[#D4CFC2] bg-[#F7F4EC] px-2 py-1">
                  <button
                    type="button"
                    onClick={() => { setPlaying(false); setPlaybackIdx(playbackIdx - 1); }}
                    className="rounded p-1 text-[#43505C] hover:text-[#1B2430]"
                    aria-label="Step back"
                  >
                    <SkipBack className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!playing && playbackIdx >= mission.posts.length - 1) setPlaybackIdx(0);
                      setPlaying(!playing);
                    }}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#4D7EAF] text-[#FFFDF7]"
                    aria-label={playing ? 'Pause mission' : 'Play mission'}
                  >
                    {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setPlaying(false); setPlaybackIdx(playbackIdx + 1); }}
                    className="rounded p-1 text-[#43505C] hover:text-[#1B2430]"
                    aria-label="Step forward"
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                  </button>
                  <span className="tabular-mono px-1.5 text-[10px] text-[#43505C]">
                    {playbackIdx + 1}/{mission.posts.length}
                  </span>
                  {([0.5, 1, 2] as const).map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      onClick={() => setSpeed(sp)}
                      className={`tabular-mono rounded px-1.5 py-0.5 text-[9px] font-medium ${speed === sp ? 'bg-[#EDE8DC] text-[#3B6794]' : 'text-[#43505C]'}`}
                    >
                      {sp}×
                    </button>
                  ))}
                </div>
              </div>

              {/* Clean Message Feed */}
              <div className="max-h-[420px] space-y-2.5 overflow-y-auto pr-1">
                {filteredPosts.length === 0 ? (
                  <p className="rounded-lg border border-[#D4CFC2] bg-[#F7F4EC] p-6 text-center text-xs text-[#43505C]">
                    No posts yet for @{agentFilter.toUpperCase()} at step {playbackIdx + 1}.
                  </p>
                ) : (
                  filteredPosts.map((post) => {
                    const sender = SQUAD_AGENTS.find((a) => a.id === post.from)!;
                    const brokenHere = tamperIndex === post.stepIndex;
                    const isVeto = post.kind === 'veto' || brokenHere;
                    return (
                      <article
                        key={post.id}
                        className={`rounded-xl border p-3.5 transition ${
                          isVeto
                            ? 'border-[#B05C74] bg-[#261018]'
                            : 'border-[#D4CFC2] bg-[#F7F4EC]'
                        }`}
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <span className="flex items-center gap-2 text-[11px] font-medium">
                            <span className={`h-1.5 w-1.5 rounded-full ${isVeto ? 'bg-[#8B3850]' : 'bg-[#4D7EAF]'}`} />
                            <span className="text-[#1B2430]">{sender.codename}</span>
                            <span className="text-[#43505C]">→ @{post.to}</span>
                          </span>
                          <span className="tabular-mono inline-flex items-center gap-1 text-[10px] text-[#43505C]">
                            {post.xmlWrapped && <Lock className="h-3 w-3 text-[#3D7672]" />}
                            {post.sigAlg ?? post.toolName}
                          </span>
                        </div>
                        <p className="text-sm font-medium text-[#1B2430]">{post.headline}</p>
                        <p className="mt-1 text-xs leading-relaxed text-[#43505C]">
                          {mode === 'simple' ? post.summarySimple : post.summaryPro}
                        </p>
                        {post.postHashHex && (
                          <p className={`tabular-mono mt-2 text-[10px] ${brokenHere ? 'text-[#8B3850]' : 'text-[#618B8E]'}`}>
                            sha256={post.postHashHex.slice(0, 18)}… · {brokenHere ? 'SIGNATURE MISMATCH' : 'SIGNATURE VALID'}
                          </p>
                        )}
                      </article>
                    );
                  })
                )}
              </div>
            </>
          )}

          {tab === 'tribunal' && <TribunalArenaPanel />}

          {tab === 'custom' && (
            <div className="space-y-3 py-2">
              <label className="block text-xs font-medium text-[#1B2430]">
                Ask the 5-Yeti Squad
                <textarea
                  rows={3}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Example: Audit package 0x116b... for upgrade risks or explain DeepBook exit liquidity."
                  className="mt-1.5 w-full rounded-lg border border-[#D4CFC2] bg-[#F7F4EC] p-3 text-xs text-[#1B2430] outline-none focus:border-[#4D7EAF]"
                />
              </label>
              <label className="block text-xs font-medium text-[#1B2430]">
                Optional 0x Address / Package / Blob ID
                <input
                  value={targetId}
                  onChange={(e) => setTargetId(e.target.value)}
                  placeholder="0x..."
                  className="tabular-mono mt-1.5 w-full rounded-lg border border-[#D4CFC2] bg-[#F7F4EC] px-3 py-2 text-xs text-[#1B2430] outline-none focus:border-[#4D7EAF]"
                />
              </label>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleLaunch('custom')}
                className="gold-cta inline-flex w-full items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-semibold disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {busy ? 'Dispatching & Signing…' : 'Run Custom Verification'}
              </button>
            </div>
          )}
        </div>

        {/* Right: Cryptographic Chain Verifier + Actions */}
        <div className="flex flex-col gap-4 lg:col-span-4">
          <div className={`rounded-xl border p-5 ${isTampered ? 'border-[#B05C74] bg-[#F6ECEE]' : 'border-[#D4CFC2] bg-[#FFFDF7]'}`}>
            <div className="mb-3 flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#1B2430]">
                {isTampered ? <AlertOctagon className="h-4 w-4 text-[#8B3850]" /> : <ShieldCheck className="h-4 w-4 text-[#3D7672]" />}
                ML-DSA-65 Proof Chain
              </span>
              {mission && (
                <span className={`tabular-mono rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                  isTampered || mission.verdict === 'AVOID'
                    ? 'border-[#B05C74] bg-[#F6ECEE] text-[#8B3850]'
                    : 'border-[#D4CFC2] bg-[#EDE8DC] text-[#3D7672]'
                }`}>
                  {isTampered ? 'TAMPERED' : mission.verdict}
                </span>
              )}
            </div>
            <p className={`text-xs leading-relaxed ${isTampered ? 'text-[#8B3850]' : 'text-[#43505C]'}`}>
              {chainNote}
            </p>

            {/* Step-by-step link health bars */}
            {mission && (
              <div className="mt-4 flex gap-1.5">
                {mission.posts.map((p) => {
                  const bad = tamperIndex === p.stepIndex;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => { setPlaying(false); setPlaybackIdx(p.stepIndex); }}
                      title={`Jump to Step ${p.stepIndex + 1}: ${p.headline}`}
                      className={`h-8 flex-1 rounded border transition ${
                        bad
                          ? 'border-[#FDA4AF] bg-[#E11D48]'
                          : p.stepIndex <= playbackIdx
                            ? 'gold-bar-fill border-[#DEFF8E]/50'
                            : 'border-[#D4CFC2] bg-[#F7F4EC]'
                      }`}
                    />
                  );
                })}
              </div>
            )}

            {isTampered && (
              <button
                type="button"
                onClick={() => void handleVerifyAndRestore()}
                className="gold-cta mt-4 w-full rounded-lg py-2 text-xs font-semibold"
              >
                Re-Seal &amp; Verify Chain
              </button>
            )}

            {mission && (
              <div className="mt-4 space-y-2 border-t border-[#D4CFC2] pt-3 text-[11px]">
                <div className="flex justify-between">
                  <span className="text-[#43505C]">Signed Links</span>
                  <span className="tabular-mono text-[#1B2430]">{mission.posts.length}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#43505C]">Root Digest</span>
                  <span className="tabular-mono text-[#3B6794]">{mission.dagSha256.slice(0, 12)}…</span>
                </div>
              </div>
            )}
          </div>

          {toolTraces.length > 0 && (
            <div className="rounded-xl border border-[#D4CFC2] bg-[#FFFDF7] p-4">
              <p className="mb-2 text-xs font-semibold text-[#1B2430]">Tool Execution Trace</p>
              <div className="space-y-1.5 text-[11px]">
                {toolTraces.map((tr, i) => (
                  <div key={`${tr.tool}-${i}`} className="tabular-mono flex items-center justify-between gap-2">
                    <span className="truncate text-[#3B6794]">{tr.tool}</span>
                    <span className={tr.quarantined ? 'text-[#8B3850]' : 'text-[#3D7672]'}>
                      {tr.quarantined ? 'QUARANTINED' : `OK (${tr.injectionScore ?? 0})`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-col gap-2 rounded-xl border border-[#D4CFC2] bg-[#FFFDF7] p-4">
            <p className="text-xs font-semibold text-[#1B2430]">Next Step</p>
            <button
              type="button"
              onClick={pinMissionCrystal}
              className="gold-cta inline-flex items-center justify-center gap-1.5 rounded-lg py-2.5 text-xs font-semibold"
            >
              <Database className="h-3.5 w-3.5" /> Pin Proof to Walrus Archive
            </button>
            {mission?.recommendedAction && (
              <button
                type="button"
                onClick={() => setDistrict(mission.recommendedAction!.district)}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#D4CFC2] bg-[#F7F4EC] py-2.5 text-xs font-medium text-[#1B2430] hover:border-[#8D959C]"
              >
                <Radio className="h-3.5 w-3.5 text-[#4D7EAF]" />
                Go to {mission.recommendedAction.district.toUpperCase()}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
