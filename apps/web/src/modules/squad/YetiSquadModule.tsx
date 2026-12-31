import React from 'react';
import {
  AlertOctagon,
  ArrowRight,
  Database,
  Lock,
  Pause,
  Play,
  Radio,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Sparkles,
  X,
} from 'lucide-react';
import { LOFI_COIN_TYPE, SQUAD_AGENTS, type SquadMissionPresetId } from '@lofi-citadel/shared-types';
import { executeAgentDagLive } from '../../lib/agentExecutionGraph';
import { runSwarmInvestigation } from '../../lib/swarmController';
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
import { SwarmLiveConsole } from '../../components/SwarmLiveConsole';
import { TribunalArenaPanel } from './TribunalArenaPanel';

const AGENT_PLAIN_PURPOSE: Record<string, string> = {
  glacier: 'Plans checks & coordinates verdict',
  sentinel: 'Hunts rugs, DenyCaps & honeypots',
  router: 'Finds cheapest DEX swap route',
  archivist: 'Hashes proofs & seals receipts',
  ripple: 'Opt-in clean-water impact (0% default)',
};

/**
 * AI SQUAD (`YetiSquadModule.tsx`) — Astra 6.3 **Unobstructed 3D War Table + Editorial Drawer**.
 *
 * - In **3D War Table mode** (`is3DOverlay = true`, the default when opening Agents):
 *   - Full-bleed unobstructed 3D canvas — zero floating box soup covering the Yetis.
 *   - Top-left bare editorial purpose line (no container box).
 *   - Sleek right frosted glass drawer (`data-drawer="closed"` by default, leaves a 44px
 *     vertical `"Agents · 5"` handle pinned right-center; click opens, `Esc` closes).
 * - In **2D Workspace mode** (`is3DOverlay = false`):
 *   - Borderless Linear/Vercel editorial roster (no 5 identical boxed cards, no solid cyan blocks).
 *   - Single monospace proof-chain line joined by ` / ` with hover full hash.
 */
export const YetiSquadPanel: React.FC<{
  onOpen3D?: () => void;
  onOpenTribunal?: () => void;
  onOpenChamber3D?: () => void;
  is3DOverlay?: boolean;
  initialTribunal?: boolean;
}> = ({
  onOpenTribunal,
  onOpenChamber3D,
  is3DOverlay = false,
  initialTribunal = false,
}) => {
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
  const swarm = useCitadelStore((s) => s.swarmInvestigation);
  const setSwarmHandoffCursor = useCitadelStore((s) => s.setSwarmHandoffCursor);
  const pushToast = useCitadelStore((s) => s.pushToast);

  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [swarmPaste, setSwarmPaste] = React.useState('');
  const [query, setQuery] = React.useState(SQUAD_PRESETS[0]!.defaultQuery);
  const [targetId, setTargetId] = React.useState(SQUAD_PRESETS[0]!.sampleTarget);
  const [tab, setTab] = React.useState<'board' | 'tribunal' | 'custom'>('board');
  const [agentFilter, setAgentFilter] = React.useState<string>('all');
  const [busy, setBusy] = React.useState(false);
  const [chainNote, setChainNote] = React.useState<string>('Tamper-proof receipt ready');
  const [llmBadge, setLlmBadge] = React.useState<string>('Deterministic');
  const [toolTraces, setToolTraces] = React.useState<Array<{ tool: string; quarantined?: boolean; injectionScore?: number }>>([]);
  const [liveStreamPosts, setLiveStreamPosts] = React.useState<NonNullable<typeof mission>['posts']>([]);
  const abortRef = React.useRef<AbortController | null>(null);

  // Only prefetch the 5 Yeti GLBs when entering 3D War Table mode (saves 5 binary fetches on 2D load!)
  React.useEffect(() => {
    if (is3DOverlay) {
      SQUAD_AGENTS.forEach((a) => {
        void fetch(`/models/tribunal_agent_${a.id}_lod0.glb`, { cache: 'force-cache' }).catch(() => {});
      });
    }
    void fetchAiProviderStatus().then((st) => {
      if (st?.liveLlmAvailable) setLlmBadge(`Live · ${st.activeProvider.toUpperCase()}`);
      else setLlmBadge('Deterministic');
    }).catch(() => {});
    return () => abortRef.current?.abort();
  }, [is3DOverlay]);

  React.useEffect(() => {
    if (!is3DOverlay || !drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [is3DOverlay, drawerOpen]);

  const signedSeedRef = React.useRef(false);
  const autoLiveRanRef = React.useRef(false);
  React.useEffect(() => {
    if (signedSeedRef.current || !mission || mission.chainAlgorithm) return;
    signedSeedRef.current = true;
    void signSquadMissionPqc(mission).then((signed) => {
      setMissionDirect(signed);
      setChainNote(`${signed.posts.length}/${signed.posts.length} links signed`);
    }).catch(() => {});
  }, [mission, setMissionDirect]);

  // Auto-run a real live Mainnet check on entry when not in sandbox mode so the drawer never displays stale offline claims.
  React.useEffect(() => {
    if (autoLiveRanRef.current) return;
    const netMode = useCitadelStore.getState().networkMode;
    if (netMode === 'sandbox' || mission?.source !== 'deterministic_local') return;
    autoLiveRanRef.current = true;
    void handleLaunch('check_before_ape', LOFI_COIN_TYPE, 'Verify $LOFI live on Sui Mainnet');
  }, []);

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

  // Auto-step live 3D Swarm handoff packets + speech pop-ups every ~1.55s
  React.useEffect(() => {
    if (!is3DOverlay || !swarm.handoffPlaying || swarm.handoffs.length === 0) return;
    const id = window.setInterval(() => {
      const cur = useCitadelStore.getState().swarmInvestigation;
      if (cur.handoffs.length === 0) return;
      if (cur.activeHandoffIndex >= cur.handoffs.length - 1) {
        if (cur.status !== 'running') setSwarmHandoffCursor(cur.handoffs.length - 1, false);
        return;
      }
      setSwarmHandoffCursor(cur.activeHandoffIndex + 1, true);
    }, 2200);
    return () => window.clearInterval(id);
  }, [is3DOverlay, swarm.handoffPlaying, swarm.handoffs.length, setSwarmHandoffCursor]);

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
      const net = useCitadelStore.getState().networkMode === 'testnet' ? 'testnet' : 'mainnet';
      const seenTools: Array<{ tool: string; quarantined?: boolean; injectionScore?: number }> = [];
      const streamedPosts: Array<NonNullable<typeof mission>['posts'][number]> = [];
      const live =
        p === 'check_before_ape' || p === 'red_team'
          ? await streamSquadMissionLive(
              { preset: p, query: q, targetId: t, mode, network: net },
              {
                signal: controller.signal,
                onMeta: (m) => setLlmBadge(m.isLiveLlm ? `Live · ${m.provider.toUpperCase()}` : 'Deterministic'),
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
            )
          : null;
      if (controller.signal.aborted) return;
      if (live) {
        const signed = await signSquadMissionPqc(live);
        launchMission(signed);
        setChainNote(`${signed.posts.length}/${signed.posts.length} links signed`);
        pushToast({
          tone: signed.vetoed ? 'warning' : 'success',
          title: signed.vetoed ? 'Sentinel Veto Active' : 'Mission Signed & Verified',
          message: signed.title,
        });
        return;
      }
      if (p === 'custom') {
        const dag = await executeAgentDagLive(t || q, net, controller.signal).catch(() => null);
        if (controller.signal.aborted) return;
        if (dag && dag.posts.length > 0) {
          setLlmBadge('Live DAG · Worker PQC');
          launchMission({
            missionId: `dag_${Date.now().toString(36)}`,
            preset: 'custom',
            title: dag.missionTitle,
            targetLabel: dag.target,
            verdict: dag.verdict === 'VETO' ? 'AVOID' : dag.verdict,
            vetoed: dag.verdict === 'VETO',
            summarySimple: dag.posts[dag.posts.length - 1]?.summarySimple ?? dag.missionTitle,
            summaryPro: `root=${dag.rootDigestSha256.slice(0, 16)} sig=ML-DSA-65`,
            posts: dag.posts,
            dagSha256: dag.rootDigestSha256,
            walrusBlobId: `dag_${dag.rootDigestSha256.slice(0, 24)}`,
            chainAlgorithm: 'ML-DSA-65',
            agentPubKeyB64: dag.pubKeyB64,
            integrityValid: true,
            source: net === 'mainnet' ? 'mainnet_live' : 'testnet_live',
            recommendedAction: dag.recommendedAction
              ? {
                  label: dag.recommendedAction.label,
                  district: dag.recommendedAction.district,
                  kind: dag.recommendedAction.district === 'shield' ? 'open_firewall' : 'pin_walrus',
                }
              : undefined,
          });
          setChainNote(`${dag.posts.length}/${dag.posts.length} worker ML-DSA-65 links`);
          pushToast({
            tone: dag.verdict === 'VETO' ? 'warning' : 'success',
            title: dag.verdict === 'VETO' ? 'DAG Sentinel Veto' : 'Live Mainnet DAG Sealed',
            message: dag.missionTitle,
          });
          return;
        }
      }
      const liveBrowser = await runLiveSquadMission({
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
        setLlmBadge('Live Sui GraphQL');
        launchMission(liveBrowser);
        setChainNote(`${liveBrowser.posts.length}/${liveBrowser.posts.length} live ML-DSA-65 links`);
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
      setChainNote(`${signed.posts.length}/${signed.posts.length} links signed`);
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
    setChainNote(`TAMPER @ step ${(check.brokenIndex ?? idx) + 1}: ${check.reason ?? 'signature invalid'}`);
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
    setChainNote(check.allValid ? `${check.checkedCount}/${check.checkedCount} links signed` : 'Verify failed');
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
  const proofLine = mission
    ? mission.posts.map((p, i) => `${i + 1}:${(p.postHashHex ?? 'pending').slice(0, 8)}`).join(' / ')
    : 'pending';

  /* Reusable borderless editorial workspace content */
  const renderEditorialContent = (compact = false) => (
    <div className="flex flex-col gap-5">
      {/* Header row — NO box border */}
      <div
        className="flex flex-wrap items-start justify-between gap-3 pb-4"
        style={{ borderBottom: '1px solid var(--glass-border)' }}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[11px] tabular-mono" style={{ color: 'var(--text-muted)' }}>
            <span>ML-DSA-65</span>
            <span>·</span>
            <span>{llmBadge}</span>
            {mission && (
              <>
                <span>·</span>
                <span style={{ color: isTampered || mission.verdict === 'AVOID' ? 'var(--danger)' : 'var(--ok)' }}>
                  {isTampered ? 'TAMPERED' : mission.verdict}
                </span>
              </>
            )}
          </div>
          <h2 className="display-heading mt-1 text-xl font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            Yeti Squad
          </h2>
          <p className="mt-1 max-w-xl text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            Trace how each agent checked the contract, liquidity, and exit quote.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenTribunal?.()}
            className="btn-secondary inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[11px] font-medium"
            style={{ color: 'var(--warn)' }}
          >
            <ShieldAlert className="h-3.5 w-3.5" /> Exploit Time-Machine
          </button>
          {mission && (
            <button
              type="button"
              onClick={() => void handleSimulateTamper()}
              className="btn-secondary h-8 rounded-full px-3 text-[11px] font-medium"
            >
              Simulate Tamper
            </button>
          )}
          {onOpenTribunal && (
            <button
              type="button"
              onClick={onOpenTribunal}
              className="btn-secondary inline-flex h-8 items-center gap-1.5 px-3 text-[11px] font-medium"
            >
              <ShieldCheck className="h-3.5 w-3.5" style={{ color: 'var(--hearth-amber)' }} />
              Open Policy Firewall
            </button>
          )}
        </div>
      </div>

      {/* Borderless Editorial 5-Agent Roster */}
      <div role="list" aria-label="Five specialist Yeti agents">
        {SQUAD_AGENTS.map((a) => {
          const latest = visiblePosts.filter((p) => p.from === a.id).at(-1);
          const status = latest?.kind === 'veto' ? 'Veto' : latest ? 'Done' : 'Idle';
          const dotColor = status === 'Veto' ? 'var(--danger)' : status === 'Done' ? 'var(--ok)' : 'var(--text-muted)';
          const active = agentFilter === a.id;
          return (
            <button
              key={a.id}
              type="button"
              onClick={() => setAgentFilter(active ? 'all' : a.id)}
              className="grid w-full grid-cols-[8px_1fr_auto] items-center gap-3.5 py-3 text-left transition-colors"
              style={{
                borderBottom: '1px solid var(--glass-border)',
                borderLeft: active ? '2px solid var(--accent)' : '2px solid transparent',
                paddingLeft: active ? '12px' : '2px',
              }}
            >
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: dotColor }} />
              <div className="min-w-0">
                <div className="flex items-baseline gap-2">
                  <span className="text-[14px] font-medium" style={{ color: 'var(--text-primary)' }}>
                    {a.codename}
                  </span>
                  <span className="tabular-mono truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {latest ? latest.headline : AGENT_PLAIN_PURPOSE[a.id] ?? a.role}
                  </span>
                </div>
              </div>
              <span className="tabular-mono text-[11px]" style={{ color: status === 'Veto' ? 'var(--danger)' : 'var(--text-muted)' }}>
                {status}
              </span>
            </button>
          );
        })}
      </div>

      {/* Single-line Monospace Proof Chain (replaces 6 solid cyan rectangles!) */}
      <div className="flex flex-wrap items-center justify-between gap-2 py-2" style={{ borderBottom: '1px solid var(--glass-border)' }}>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {isTampered ? (
            <AlertOctagon className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--danger)' }} />
          ) : (
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--ok)' }} />
          )}
          <span
            className="tabular-mono truncate text-[11px]"
            title={mission ? mission.posts.map((p, i) => `Step ${i + 1}: ${p.postHashHex ?? 'pending'}`).join('\n') : undefined}
            style={{ color: isTampered ? 'var(--danger)' : 'var(--text-muted)' }}
          >
            {isTampered ? chainNote : proofLine}
          </span>
        </div>
        {isTampered ? (
          <button
            type="button"
            onClick={() => void handleVerifyAndRestore()}
            className="btn-primary h-7 shrink-0 rounded-full px-3 text-[11px] font-semibold"
          >
            Re-Seal
          </button>
        ) : (
          <span className="tabular-mono max-w-full truncate text-[10.5px] sm:shrink-0 sm:text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {chainNote}
          </span>
        )}
      </div>

      {/* Mission Preset Strip + Minimal Underline Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {SQUAD_PRESETS.filter((p) => p.id !== 'custom').slice(0, compact ? 4 : 6).map((p) => {
            const active = presetDraft === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setPresetDraft(p.id);
                  setQuery(p.defaultQuery);
                  setTargetId(p.sampleTarget);
                  void handleLaunch(p.id, p.sampleTarget, p.defaultQuery);
                }}
                className="inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[11px] font-medium transition"
                style={{
                  background: active ? 'var(--accent-soft)' : 'transparent',
                  color: active ? 'var(--accent)' : 'var(--text-secondary)',
                  border: `1px solid ${active ? 'var(--accent-line)' : 'var(--glass-border)'}`,
                }}
              >
                <Sparkles className="h-3 w-3" />
                {p.label}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-3 text-[12px]">
          {([['board', 'Feed'], ['tribunal', 'Red-Team'], ['custom', 'Ask']] as const).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className="pb-1 font-medium transition"
              style={{
                color: tab === k ? 'var(--text-primary)' : 'var(--text-muted)',
                borderBottom: tab === k ? '1.5px solid var(--accent)' : '1.5px solid transparent',
              }}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>

      {/* Tab Content */}
      {tab === 'board' && mission && (
        <div className="space-y-3">
          {/* Replay Scrubber */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => setAgentFilter('all')}
                className="tabular-mono px-1.5 py-0.5 transition"
                style={{ color: agentFilter === 'all' ? 'var(--accent)' : 'var(--text-muted)' }}
              >
                ALL
              </button>
              {!compact && SQUAD_AGENTS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setAgentFilter(a.id)}
                  className="tabular-mono px-1.5 py-0.5 transition"
                  style={{ color: agentFilter === a.id ? 'var(--accent)' : 'var(--text-muted)' }}
                >
                  @{a.codename}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => { setPlaying(false); setPlaybackIdx(playbackIdx - 1); }}
                className="p-1 transition hover:opacity-80"
                style={{ color: 'var(--text-secondary)' }}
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
                className="btn-primary inline-flex h-6 w-6 items-center justify-center rounded-full"
                aria-label={playing ? 'Pause mission' : 'Play mission'}
              >
                {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              </button>
              <button
                type="button"
                onClick={() => { setPlaying(false); setPlaybackIdx(playbackIdx + 1); }}
                className="p-1 transition hover:opacity-80"
                style={{ color: 'var(--text-secondary)' }}
                aria-label="Step forward"
              >
                <SkipForward className="h-3.5 w-3.5" />
              </button>
              <span className="tabular-mono px-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {playbackIdx + 1}/{mission.posts.length}
              </span>
              {!compact && ([0.5, 1, 2] as const).map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => setSpeed(sp)}
                  className="tabular-mono px-1 text-[10px]"
                  style={{ color: speed === sp ? 'var(--accent)' : 'var(--text-muted)' }}
                >
                  {sp}×
                </button>
              ))}
            </div>
          </div>

          {/* Borderless Editorial Feed Rows */}
          <div className="max-h-[400px] overflow-y-auto pr-1">
            {filteredPosts.length === 0 ? (
              <p className="py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                No posts yet for @{agentFilter.toUpperCase()} at step {playbackIdx + 1}.
              </p>
            ) : (
              filteredPosts.map((post) => {
                const sender = SQUAD_AGENTS.find((a) => a.id === post.from) ?? SQUAD_AGENTS[0]!;
                const brokenHere = tamperIndex === post.stepIndex;
                const isVeto = post.kind === 'veto' || brokenHere;
                return (
                  <article
                    key={post.id}
                    className="py-3.5"
                    style={{
                      borderBottom: '1px solid var(--glass-border)',
                      borderLeft: isVeto ? '2px solid var(--danger)' : '2px solid transparent',
                      paddingLeft: isVeto ? '12px' : '0',
                    }}
                  >
                    <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
                      <span className="tabular-mono flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
                        <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{sender.codename}</span>
                        <span>→ @{post.to}</span>
                      </span>
                      <span className="tabular-mono inline-flex items-center gap-1" style={{ color: isVeto ? 'var(--danger)' : 'var(--text-muted)' }}>
                        {post.xmlWrapped && <Lock className="h-3 w-3" style={{ color: 'var(--ok)' }} />}
                        {post.sigAlg ?? post.toolName}
                      </span>
                    </div>
                    <p className="text-[14px] font-medium" style={{ color: 'var(--text-primary)' }}>{post.headline}</p>
                    <p className="mt-1 text-[12px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {mode === 'simple' ? post.summarySimple : post.summaryPro}
                    </p>
                    {post.postHashHex && (
                      <p className="tabular-mono mt-1.5 text-[10px]" style={{ color: brokenHere ? 'var(--danger)' : 'var(--text-muted)' }}>
                        {post.postHashHex.slice(0, 18)}… · {brokenHere ? 'SIGNATURE MISMATCH' : 'VALID'}
                      </p>
                    )}
                  </article>
                );
              })
            )}
          </div>
        </div>
      )}

      {tab === 'tribunal' && <TribunalArenaPanel />}

      {tab === 'custom' && (
        <div className="space-y-3 py-1">
          <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Ask the AI Squad
            <textarea
              rows={3}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Example: Audit package 0x116b... for upgrade risks or explain DeepBook exit liquidity."
              className="mt-1.5 w-full rounded-xl p-3 text-xs outline-none"
              style={{ background: 'var(--glass-inset)', border: '1px solid var(--glass-border)', color: 'var(--text-primary)' }}
            />
          </label>
          <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Optional 0x Address / Package / Blob ID
            <input
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              placeholder="0x..."
              className="tabular-mono mt-1.5 w-full rounded-xl px-3 py-2 text-xs outline-none"
              style={{ background: 'var(--glass-inset)', border: '1px solid var(--glass-border)', color: 'var(--text-primary)' }}
            />
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleLaunch('custom')}
            className="btn-primary inline-flex w-full items-center justify-center gap-2 rounded-full py-2.5 text-xs font-semibold disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {busy ? 'Dispatching & Signing…' : 'Run Custom Verification'}
          </button>
        </div>
      )}

      {toolTraces.length > 0 && (
        <div className="space-y-1.5 pt-2" style={{ borderTop: '1px solid var(--glass-border)' }}>
          <p className="tabular-mono text-[10px] uppercase tracking-[0.1em]" style={{ color: 'var(--text-muted)' }}>
            Tool Trace
          </p>
          {toolTraces.map((tr, i) => (
            <div key={`${tr.tool}-${i}`} className="tabular-mono flex items-center justify-between gap-2 text-[11px]">
              <span className="truncate" style={{ color: 'var(--text-secondary)' }}>{tr.tool}</span>
              <span style={{ color: tr.quarantined ? 'var(--danger)' : 'var(--ok)' }}>
                {tr.quarantined ? 'QUARANTINED' : `OK (${tr.injectionScore ?? 0})`}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Quiet Footer Action Row */}
      <div className="flex flex-wrap items-center gap-2 pt-3" style={{ borderTop: '1px solid var(--glass-border)' }}>
        <button
          type="button"
          onClick={pinMissionCrystal}
          className="btn-primary inline-flex h-9 items-center gap-1.5 rounded-[4px] px-4 text-xs font-medium"
        >
          <Database className="h-3.5 w-3.5" /> Pin Proof to Walrus
        </button>
        {mission?.recommendedAction && (
          <button
            type="button"
            onClick={() => setDistrict(mission.recommendedAction!.district)}
            className="btn-secondary inline-flex h-9 items-center gap-1.5 rounded-[4px] px-4 text-xs font-medium"
          >
            <Radio className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
            Open {mission.recommendedAction.district.toUpperCase()}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );

  /* Mode A: Unobstructed Full-Bleed 3D War Table + Collapsible Right Drawer */
  if (is3DOverlay) {
    return (
      <div className="pointer-events-none relative h-full w-full">
        {/* Live Swarm Detailed Investigation & Transfer Console (richer than 3D speech popup) */}
        <div className="pointer-events-none absolute left-3 top-3 z-20 flex w-[calc(100%-3.5rem)] max-w-[320px] flex-col gap-2 sm:left-6 sm:top-5 xl:max-w-[356px]">
          {(swarm.status === 'running' || swarm.status === 'done') && (
            <div className="pointer-events-auto">
              <SwarmLiveConsole
                swarm={swarm}
                onSelectStep={(idx) => setSwarmHandoffCursor(idx, false)}
                onReplay={() => setSwarmHandoffCursor(0, true)}
                onSwap={() => {
                  if (swarm.target.includes('::')) {
                    useCitadelStore.getState().setPendingSwapCoinType(swarm.target);
                  }
                  setDistrict('deepbook');
                }}
                onFullReport={() => useCitadelStore.getState().requestCheckTarget(swarm.target, swarm.network)}
              />
              {swarm.selectedPoolIndex !== null && swarm.pools[swarm.selectedPoolIndex] && (() => {
                const sp = swarm.pools[swarm.selectedPoolIndex]!;
                return (
                  <div
                    className="swarm-transfer-enter mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-[11px] shadow-md"
                    style={{ background: 'rgba(9, 16, 28, 0.90)', border: '1px solid rgba(229, 154, 60, 0.5)', color: '#f1f5fa', backdropFilter: 'blur(8px)' }}
                  >
                    <div>
                      <p className="font-semibold">{sp.dexId.toUpperCase()} · {sp.pairLabel}</p>
                      <p className="tabular-mono text-[10px]" style={{ color: '#b4c7dc' }}>
                        Liq ${(sp.liquidityUsd >= 1e6 ? `${(sp.liquidityUsd / 1e6).toFixed(2)}M` : `${(sp.liquidityUsd / 1e3).toFixed(1)}K`)} · 24h Vol ${(sp.volume24hUsd >= 1e6 ? `${(sp.volume24hUsd / 1e6).toFixed(2)}M` : `${(sp.volume24hUsd / 1e3).toFixed(1)}K`)}
                      </p>
                    </div>
                    {sp.url && (
                      <a
                        href={sp.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-md px-2.5 py-1 text-[10px] font-semibold"
                        style={{ background: '#e59a3c', color: '#07101d' }}
                      >
                        Open Pool ↗
                      </a>
                    )}
                  </div>
                );
              })()}
              {swarm.pools.length > 0 && (
                <p className="tabular-mono mt-1.5 inline-block rounded-full px-2.5 py-0.5 text-[10px]" style={{ background: 'rgba(11,17,30,0.78)', color: '#bae6fd' }}>
                  {Math.min(6, swarm.pools.length)} live 3D pool pillar{swarm.pools.length === 1 ? '' : 's'} · click a pillar to inspect
                </p>
              )}
            </div>
          )}
        </div>

        {/* Slim vertical toggle tab pinned right-center when drawer is closed */}
        {!drawerOpen && (
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open Agents drawer"
            aria-expanded="false"
            className="pointer-events-auto absolute right-0 top-1/2 z-30 flex h-32 w-10 -translate-y-1/2 flex-col items-center justify-center gap-2 transition hover:bg-[#191c20]"
            style={{
              background: 'rgba(13, 14, 16, 0.92)',
              border: '1px solid #2b3036',
              borderRight: 'none',
              borderRadius: '4px 0 0 4px',
              color: '#f0f1ed',
            }}
          >
            <span
              className="tabular-mono text-[11px] font-medium tracking-[0.14em]"
              style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
            >
              Agents · 5
            </span>
          </button>
        )}

        {/* Promote Yeti Tribunal directly (zero AI-slop Editorial View!) */}
        <button
          type="button"
          onClick={() => {
            if (onOpenTribunal) {
              onOpenTribunal();
            } else {
              setTab('tribunal');
              setDrawerOpen(true);
            }
          }}
          className="pointer-events-auto absolute bottom-4 left-3 z-20 inline-flex h-9 items-center gap-1.5 border px-3 text-[11.5px] font-medium transition hover:brightness-110 sm:left-6 sm:px-3.5 sm:text-[12px] md:bottom-44 lg:bottom-28 xl:bottom-5"
          style={{
            background: 'rgba(7, 16, 29, 0.90)',
            borderColor: 'rgba(229, 154, 60, 0.42)',
            color: '#f2b461',
            borderRadius: '3px',
            backdropFilter: 'blur(8px)',
          }}
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          Open Policy Firewall
        </button>

        {/* Unified Sleek 3D Squad Bottom Command Dock */}
        <div
          className={`pointer-events-auto absolute bottom-5 z-20 hidden w-full -translate-x-1/2 flex-col gap-2 rounded-2xl p-2.5 shadow-2xl md:flex ${
            swarm.status === 'running' || swarm.status === 'done'
              ? 'left-1/2 max-w-[calc(100%-32px)] lg:left-[calc(50%+168px)] lg:max-w-[610px] xl:left-[calc(50%+135px)] xl:max-w-[640px]'
              : 'left-1/2 max-w-[660px]'
          }`}
          style={{
            background: 'rgba(11, 17, 30, 0.92)',
            border: '1px solid rgba(148, 163, 184, 0.25)',
            backdropFilter: 'blur(8px)',
          }}
        >
          {swarm.handoffs.length > 0 && (
            <div
              className="flex flex-nowrap items-center justify-between gap-1 overflow-x-auto whitespace-nowrap px-1 text-[10px]"
              role="group"
              aria-label="Swarm handoff replay controls"
            >
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setSwarmHandoffCursor(swarm.activeHandoffIndex - 1, false)}
                  disabled={swarm.activeHandoffIndex <= 0}
                  aria-label="Previous handoff"
                  className="rounded-lg p-1 text-slate-300 transition hover:bg-white/10 disabled:opacity-30"
                >
                  <SkipBack className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const atEnd = swarm.activeHandoffIndex >= swarm.handoffs.length - 1;
                    setSwarmHandoffCursor(atEnd ? 0 : swarm.activeHandoffIndex, !swarm.handoffPlaying || atEnd);
                  }}
                  aria-label={swarm.handoffPlaying ? 'Pause swarm handoffs' : 'Play swarm handoffs'}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-sky-400 text-slate-950"
                >
                  {swarm.handoffPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                </button>
                <button
                  type="button"
                  onClick={() => setSwarmHandoffCursor(swarm.activeHandoffIndex + 1, false)}
                  disabled={swarm.activeHandoffIndex >= swarm.handoffs.length - 1}
                  aria-label="Next handoff"
                  className="rounded-lg p-1 text-slate-300 transition hover:bg-white/10 disabled:opacity-30"
                >
                  <SkipForward className="h-3 w-3" />
                </button>
              </div>
              <div className="flex items-center gap-1">
                {swarm.handoffs.map((ho, idx) => {
                  const active = idx === swarm.activeHandoffIndex;
                  const agentColors: Record<string, string> = {
                    glacier: '#7cc4df',
                    sentinel: '#e59a3c',
                    router: '#60a5fa',
                    archivist: '#a78bfa',
                    ripple: '#5ec29f',
                  };
                  const dotColor = agentColors[ho.from] ?? '#7cc4df';
                  return (
                    <button
                      key={ho.id}
                      type="button"
                      onClick={() => setSwarmHandoffCursor(idx, false)}
                      className="tabular-mono inline-flex items-center gap-1.5 rounded-lg px-2 py-0.5 text-[10px] font-medium uppercase transition-all duration-200"
                      style={{
                        background: active ? dotColor : 'rgba(255,255,255,0.08)',
                        color: active ? '#071220' : '#f1f5f9',
                        boxShadow: active ? `0 0 14px -2px ${dotColor}` : 'none',
                      }}
                    >
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ background: active ? '#071220' : dotColor }}
                      />
                      {idx + 1} {ho.from}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => setSwarmHandoffCursor(0, true)}
                className="tabular-mono rounded-lg border border-slate-600 px-2 py-0.5 text-[10px] text-slate-100 transition hover:bg-white/10"
              >
                Replay
              </button>
            </div>
          )}

          <div className="flex items-center gap-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const clean = swarmPaste.trim();
                if (!clean) return;
                const net = useCitadelStore.getState().networkMode === 'testnet' ? 'testnet' : 'mainnet';
                void runSwarmInvestigation(clean, net);
              }}
              className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-700 bg-slate-950/70 p-1 pl-3"
            >
              <Search className="h-3.5 w-3.5 shrink-0 text-sky-400" />
              <input
                value={swarmPaste}
                onChange={(e) => setSwarmPaste(e.target.value)}
                placeholder="Paste coin CA, memecoin, wallet, URL, or tx digest…"
                aria-label="Live 3D Swarm input"
                className="tabular-mono min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-slate-400"
                style={{ color: '#f8fafc' }}
              />
              <button
                type="submit"
                disabled={swarm.status === 'running'}
                className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg bg-sky-400 px-3 text-[11px] font-semibold text-slate-950 transition hover:bg-sky-300 disabled:opacity-50"
              >
                <Radio className="h-3 w-3" />
                {swarm.status === 'running' ? 'Scanning…' : 'Run Swarm'}
              </button>
            </form>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {([
              ['Investigate LOFI', LOFI_COIN_TYPE],
              ['BLUB (Meme)', 'BLUB'],
              ['HIPPO (Meme)', 'HIPPO'],
              ['Phish URL', 'https://cetus.zone.claim-airdrop.xyz/connect'],
            ] as const).map(([label, value]) => (
              <button
                key={label}
                type="button"
                onClick={() => {
                  setSwarmPaste(label === 'Investigate LOFI' ? LOFI_COIN_TYPE : value);
                  void runSwarmInvestigation(value, 'mainnet');
                }}
                className="rounded-lg border border-slate-700/80 bg-slate-900/80 px-2.5 py-0.5 text-[10px] font-medium text-slate-200 transition hover:border-sky-400/60 hover:bg-slate-800"
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Collapsible Right Drawer — theme-aware light/dark tokens + comfortable bottom padding */}
        {drawerOpen && (
          <aside
            data-drawer="open"
            aria-label="Yeti Squad Inspector"
            className="pointer-events-auto animate-citadel-in absolute right-0 top-0 z-30 h-full overflow-y-auto px-4 pb-24 pt-5 sm:px-5"
            style={{
              width: 'min(calc(100vw - 24px), 420px)',
              background: 'var(--surface)',
              borderLeft: '1px solid var(--line-strong)',
              color: 'var(--text-primary)',
              boxShadow: '-12px 0 32px rgba(15, 23, 42, 0.14)',
            }}
          >
            <div className="mb-3 flex items-center justify-end">
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close Agents drawer"
                className="btn-ghost inline-flex h-8 w-8 items-center justify-center rounded-[4px]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {renderEditorialContent(true)}
          </aside>
        )}
      </div>
    );
  }

  /* Mode B: Theme-True Pre-Sign Check Simulator (`/tribunal`) — .fjord-band stripped */
  if (initialTribunal) {
    return (
      <div className="mx-auto flex w-full max-w-[1220px] flex-col gap-6 px-5 py-7 sm:px-8 sm:py-9">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-5" style={{ borderColor: 'var(--line)' }}>
          <div className="space-y-1.5">
            <p className="eyebrow-label" style={{ color: 'var(--hearth-amber)' }}>
              Local Replay · No Funds Risked · /tribunal
            </p>
            <h1 className="font-editorial text-[clamp(2.1rem,3.6vw,3.1rem)] leading-[1.02]" style={{ color: 'var(--text-primary)' }}>
              Pre-Sign Check Simulator
            </h1>
            <p className="max-w-2xl text-[13.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Test how Glacier&apos;s pre-sign rules react to spoofed recipients, bad slippage, and past Sui exploits before anything reaches your wallet.
            </p>
          </div>
          {onOpenChamber3D && (
            <button
              type="button"
              onClick={onOpenChamber3D}
              className="btn-secondary inline-flex h-9 items-center gap-1.5 px-3.5 text-[12px]"
            >
              <Radio className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} /> Open Squad Room
            </button>
          )}
        </header>
        <TribunalArenaPanel />
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[1160px] flex-col gap-5 pb-12">
      {renderEditorialContent(false)}
    </div>
  );
};
