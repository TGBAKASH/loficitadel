import React from 'react';
import {
  ArrowUp,
  Bot,
  Copy,
  Maximize2,
  Mic,
  Minimize2,
  RotateCw,
  Square,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { acousticDirector } from '../../engine';
import {
  BOT_SLASH_COMMANDS,
  clearBotCache,
  executeBotIntent,
  type BotCard,
  type BotToolStep,
} from '../../lib/copilotEngine';
import { useCitadelStore } from '../../stores/useCitadelStore';
import { BotCardView, type BotCardActions } from './BotCards';
import { compileAndSimulateSwapPtb } from '@lofi-citadel/sui-engine';
import { buildDirectWaterDonationPtb } from '../../lib/waterDonationLive';
import { LOFI_FOUNDATION_TREASURY } from '@lofi-citadel/shared-types';

interface ActionCardPlan {
  label: string;
  district: 'shield' | 'deepbook';
  shieldTab?: 'deep' | 'cleaner' | 'firewall';
  target?: string;
  amountSui?: number;
  maxSlippagePct?: number;
  status: 'SENTINEL_VETO' | 'VERIFIED_ACTION_PLAN';
}

interface TranscriptEntry {
  id: string;
  requestId?: string;
  query: string;
  timestampMs: number;
  card: BotCard;
  steps: BotToolStep[];
  followUps: string[];
  actionCard?: ActionCardPlan;
  fromCache?: boolean;
}

const STORAGE_KEY = 'lofi_citadel_bot_transcript_v2';
const MAX_SAVED_ENTRIES = 25;
const TRANSCRIPT_TTL_MS = 24 * 60 * 60 * 1000;

function loadTranscript(): TranscriptEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const cutoff = Date.now() - TRANSCRIPT_TTL_MS;
    return parsed
      .filter(
        (e): e is TranscriptEntry =>
          Boolean(
            e &&
              typeof e === 'object' &&
              'id' in e &&
              'card' in e &&
              'timestampMs' in e &&
              typeof (e as TranscriptEntry).timestampMs === 'number' &&
              (e as TranscriptEntry).timestampMs >= cutoff,
          ),
      )
      .slice(-MAX_SAVED_ENTRIES);
  } catch {
    return [];
  }
}

function saveTranscript(entries: TranscriptEntry[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(-MAX_SAVED_ENTRIES)));
  } catch {
    // ignore storage quota errors
  }
}

function formatAgoShort(tsMs: number): string {
  const diffMin = Math.max(1, Math.round((Date.now() - tsMs) / 60_000));
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 48) return `${diffHr}h ago`;
  return `${Math.round(diffHr / 24)}d ago`;
}

function statusToUnifiedVerdict(card: BotCard): 'SAFE' | 'CAUTION' | 'AVOID' | null {
  if (card.kind !== 'coin_verdict') return null;
  if (card.status === 'verified') return 'SAFE';
  if (card.status === 'caution') return 'CAUTION';
  return 'AVOID';
}

function findRiskDeltaNote(entries: readonly TranscriptEntry[], idx: number): string | null {
  const cur = entries[idx];
  if (!cur) return null;
  const curV = statusToUnifiedVerdict(cur.card);
  if (!curV) return null;
  const qNorm = cur.query.trim().toLowerCase();
  if (!qNorm) return null;
  for (let i = idx - 1; i >= 0; i--) {
    const prev = entries[i]!;
    const prevV = statusToUnifiedVerdict(prev.card);
    if (prevV && prev.query.trim().toLowerCase() === qNorm) {
      if (prevV === curV) return `Last checked ${formatAgoShort(prev.timestampMs)}: unchanged (${curV})`;
      return `Last checked ${formatAgoShort(prev.timestampMs)}: ${prevV} → ${curV}`;
    }
  }
  return null;
}

const QUICK_STARTERS: ReadonlyArray<{ readonly label: string; readonly prompt: string }> = [
  { label: 'Is BLUB safe to buy?', prompt: 'Is BLUB safe to buy?' },
  { label: '/check LOFI', prompt: '/check LOFI' },
  { label: 'Best price 10 SUI → LOFI', prompt: 'Best price for 10 SUI to LOFI' },
  { label: '/depth SUI/USDC', prompt: '/depth SUI/USDC' },
  {
    label: 'Scan my wallet rent (0% fee)',
    prompt: 'Check empty coin rent refund for my wallet',
  },
  { label: '/gas', prompt: '/gas' },
];

function formatTime(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export const CopilotDock: React.FC = () => {
  const open = useCitadelStore((s) => s.copilotOpen);
  const setOpen = useCitadelStore((s) => s.setCopilotOpen);
  const district = useCitadelStore((s) => s.activeDistrict);
  const networkMode = useCitadelStore((s) => s.networkMode);
  const activeScanTarget = useCitadelStore((s) => s.activeScanTarget);
  const walletConnected = useCitadelStore((s) => s.walletConnected);
  const connectedAddress = useCitadelStore((s) => s.walletAddress);
  const setDistrict = useCitadelStore((s) => s.setDistrict);
  const setShieldTab = useCitadelStore((s) => s.setShieldTab);
  const requestCheckTarget = useCitadelStore((s) => s.requestCheckTarget);
  const setPendingRefundAddress = useCitadelStore((s) => s.setPendingRefundAddress);
  const setPendingSwapCoinType = useCitadelStore((s) => s.setPendingSwapCoinType);
  const setPendingDeepBookPool = useCitadelStore((s) => s.setPendingDeepBookPool);
  const launchSquadMission = useCitadelStore((s) => s.launchSquadMission);
  const pinArtifact = useCitadelStore((s) => s.pinArtifact);
  const pushToast = useCitadelStore((s) => s.pushToast);

  const [entries, setEntries] = React.useState<TranscriptEntry[]>(() => loadTranscript());
  const [input, setInput] = React.useState('');
  const [expanded, setExpanded] = React.useState(false);
  const [running, setRunning] = React.useState(false);
  const [liveSteps, setLiveSteps] = React.useState<BotToolStep[]>([]);
  const [liveQuery, setLiveQuery] = React.useState('');
  const [slashIdx, setSlashIdx] = React.useState(0);
  const [listening, setListening] = React.useState(false);

  const abortRef = React.useRef<AbortController | null>(null);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const scrollRef = React.useRef<HTMLDivElement | null>(null);
  const recognitionRef = React.useRef<{ stop: () => void } | null>(null);

  React.useEffect(() => {
    saveTranscript(entries);
  }, [entries]);

  React.useEffect(() => {
    clearBotCache();
  }, [networkMode]);

  React.useEffect(() => {
    if (open) {
      window.setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [open]);

  React.useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [entries.length, liveSteps.length, running]);

  React.useEffect(
    () => () => {
      abortRef.current?.abort();
      recognitionRef.current?.stop();
    },
    [],
  );

  // Slash-command autocomplete matches
  const slashSuggestions = React.useMemo(() => {
    if (!input.startsWith('/') || input.includes(' ')) return [];
    const q = input.toLowerCase();
    return BOT_SLASH_COMMANDS.filter((c) => c.cmd.startsWith(q));
  }, [input]);

  React.useEffect(() => {
    setSlashIdx(0);
  }, [slashSuggestions.length]);

  const cancelRunning = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(false);
    setLiveSteps([]);
    setLiveQuery('');
  };

  const runPrompt = React.useCallback(
    async (rawText: string, forceRefresh = false) => {
      const clean = rawText.trim();
      if (!clean) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setInput('');
      setLiveQuery(clean);
      setLiveSteps([]);
      setRunning(true);

      try {
        // Pillar 2: Route natural-language (non-slash) prompts through live Workers AI Intent-to-PTB / Auto-Veto first!
        if (!clean.startsWith('/') && clean.length >= 6) {
          try {
            const aiRes = await fetch('/api/edge/ai/intent-ptb', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                prompt: clean,
                connectedAddress: walletConnected ? connectedAddress : null,
                network: networkMode === 'mainnet' ? 'mainnet' : 'testnet',
              }),
              signal: controller.signal,
            });
            if (aiRes.ok) {
              const plan = (await aiRes.json()) as {
                ok?: boolean;
                provenance?: string;
                status?: 'SENTINEL_VETO' | 'VERIFIED_ACTION_PLAN';
                headline?: string;
                explanation?: string;
                risks?: string[];
                action?: { label?: string; district?: 'shield' | 'deepbook'; shieldTab?: 'deep' | 'cleaner' | 'firewall'; target?: string };
              };
              if (plan.ok && plan.headline && !controller.signal.aborted) {
                const isVeto = plan.status === 'SENTINEL_VETO';
                if (isVeto) acousticDirector.playSentinelVetoHorn();
                else acousticDirector.playUiClick('confirm');
                const bullets = [
                  plan.explanation ?? '',
                  ...(plan.risks ?? []).slice(0, 3),
                ].filter(Boolean);
                const actionCard: ActionCardPlan | undefined =
                  plan.action?.label && plan.action.district
                    ? {
                        label: plan.action.label,
                        district: plan.action.district,
                        shieldTab: plan.action.shieldTab,
                        target: plan.action.target,
                        status: isVeto ? 'SENTINEL_VETO' : 'VERIFIED_ACTION_PLAN',
                      }
                    : undefined;
                setEntries((prev) => [
                  ...prev.slice(-(MAX_SAVED_ENTRIES - 1)),
                  {
                    id: `ai_${Date.now().toString(36)}`,
                    query: clean,
                    timestampMs: Date.now(),
                    card: {
                      kind: 'text',
                      provenance: plan.provenance === 'LIVE_WORKERS_AI' ? 'LIVE' : 'LOCAL',
                      text: `${isVeto ? '⛔ ' : '✅ '}${plan.headline}\n${bullets.map((b) => `• ${b}`).join('\n')}`,
                      suggestions: plan.action?.target
                        ? [`/check ${plan.action.target.slice(0, 24)}`, '/gas']
                        : ['/check LOFI', '/gas'],
                    },
                    actionCard,
                    steps: [
                      {
                        id: 'edge_ai_intent',
                        label: plan.provenance === 'LIVE_WORKERS_AI' ? 'AI Intent & Safety Check' : 'Intent & Safety Check',
                        state: isVeto ? 'error' : 'done',
                      },
                    ],
                    followUps: isVeto ? ['/check LOFI', '/help'] : ['Compare 10 SUI to LOFI', '/gas'],
                  },
                ]);
                return;
              }
            }
          } catch {
            // Static dev preview without Worker falls through cleanly to local command router below
          }
        }

        const res = await executeBotIntent(
          clean,
          {
            defaultNetwork: networkMode === 'mainnet' ? 'mainnet' : 'testnet',
            connectedAddress: walletConnected ? connectedAddress : null,
            activeScanTarget,
            activeDistrict: district,
          },
          {
            signal: controller.signal,
            forceRefresh,
            onSteps: (steps) => {
              if (!controller.signal.aborted) setLiveSteps(steps);
            },
          },
        );
        if (controller.signal.aborted) return;

        if (res.intent.kind === 'clear') {
          setEntries([]);
          return;
        }
        if (res.intent.kind === 'history') {
          const recent = entries.slice(-6).reverse().map((e) => e.query);
          setEntries((prev) => [
            ...prev.slice(-(MAX_SAVED_ENTRIES - 1)),
            {
              id: `bot_hist_${Date.now().toString(36)}`,
              query: clean,
              timestampMs: Date.now(),
              card: {
                kind: 'text',
                provenance: 'LOCAL',
                text: recent.length > 0 ? `Last ${recent.length} command(s):` : 'No commands in this session yet.',
                suggestions: recent,
              },
              steps: [],
              followUps: recent.slice(0, 2),
            },
          ]);
          return;
        }
        if (res.intent.kind === 'blocked') {
          acousticDirector.playSentinelVetoHorn();
        } else {
          acousticDirector.playUiClick('confirm');
        }
        if (res.intent.kind === 'navigate') {
          setDistrict(res.intent.district);
        }
        if (res.squadMission) {
          launchSquadMission(res.squadMission);
        }

        const entry: TranscriptEntry = {
          id: `bot_${res.requestId.slice(0, 12)}`,
          requestId: res.requestId,
          query: clean,
          timestampMs: Date.now(),
          card: res.card,
          steps: res.steps,
          followUps: res.followUps,
          fromCache: res.fromCache,
        };
        setEntries((prev) => [...prev.slice(-(MAX_SAVED_ENTRIES - 1)), entry]);
      } catch {
        if (!controller.signal.aborted) {
          setEntries((prev) => [
            ...prev.slice(-(MAX_SAVED_ENTRIES - 1)),
            {
              id: `bot_err_${Date.now().toString(36)}`,
              query: clean,
              timestampMs: Date.now(),
              card: { kind: 'text', provenance: 'LOCAL', text: 'Request failed before completing. Check network and retry.' },
              steps: [],
              followUps: ['/check LOFI', '/help'],
            },
          ]);
        }
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
        setRunning(false);
        setLiveSteps([]);
        setLiveQuery('');
      }
    },
    [networkMode, walletConnected, connectedAddress, activeScanTarget, district, entries, setDistrict, launchSquadMission],
  );

  const toggleVoice = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        onerror: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        onerror: () => void;
        start: () => void;
        stop: () => void;
      };
    };
    const Ctor = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (!Ctor) {
      pushToast({ tone: 'info', title: 'Voice unavailable', message: 'Browser Web Speech API is not available here.' });
      return;
    }
    const rec = new Ctor();
    recognitionRef.current = rec;
    rec.lang = 'en-US';
    rec.onresult = (ev) => {
      const txt = ev.results[0]?.[0]?.transcript ?? '';
      if (txt) setInput((prev) => `${prev ? `${prev} ` : ''}${txt}`);
    };
    rec.onend = () => {
      setListening(false);
      recognitionRef.current = null;
    };
    rec.onerror = () => {
      setListening(false);
      recognitionRef.current = null;
    };
    try {
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      recognitionRef.current = null;
    }
  };

  const actions: BotCardActions = React.useMemo(
    () => ({
      onOpenInspector: (target, net) => requestCheckTarget(target, net),
      onOpenSwarm: (target, net) => {
        requestCheckTarget(target, net);
        setDistrict('squad');
      },
      onOpenRefund: (address) => {
        setPendingRefundAddress(address);
        setShieldTab('cleaner');
        setDistrict('shield');
      },
      onOpenSwap: (coinType) => {
        setPendingSwapCoinType(coinType);
        setDistrict('deepbook');
      },
      onOpenOrderbook: (poolName) => {
        setPendingDeepBookPool(poolName);
        setDistrict('deepbook');
      },
      onSimulateSwapPtb: (card) => {
        const waterBps = useCitadelStore.getState().waterSplitBps;
        useCitadelStore.getState().openTxProposal({
          id: `bot_swap_${Date.now()}`,
          title: `Swap ${card.amountIn} ${card.fromSymbol} → ${card.toSymbol}`,
          subtitle: `Via ${card.bestVenue} · 0% protocol fee`,
          kind: 'swap',
          network: 'mainnet',
          metadataSummary: {
            'Input': `${card.amountIn} ${card.fromSymbol}`,
            'Est Out': `${card.bestOut.toFixed(4)} ${card.toSymbol}`,
            'Venue': card.bestVenue,
            ...(waterBps > 0 ? { 'Water Opt-In': `${(waterBps / 100).toFixed(2)}%` } : {}),
          },
          buildTx: async (senderAddress) => {
            const okQuotes = card.result.quotes.filter((q) => q.ok && q.amountOut > 0);
            const bestQuote =
              okQuotes.find((q) => q.isBest) ??
              okQuotes.reduce<(typeof okQuotes)[number] | undefined>(
                (best, q) => (!best || q.amountOut > best.amountOut ? q : best),
                undefined,
              );
            const isQuoteFresh =
              Number.isFinite(card.result.queriedAtMs) && Date.now() - card.result.queriedAtMs <= 30_000;
            const freshPreferredQuote = bestQuote
              ? isQuoteFresh
                ? bestQuote
                : { ...bestQuote, rawAftermathRoute: undefined }
              : undefined;
            const compiled = await compileAndSimulateSwapPtb({
              walletAddress: senderAddress,
              from: card.result.from,
              to: card.result.to,
              amountIn: card.amountIn,
              slippageBps: 100,
              preferredQuote: freshPreferredQuote,
              waterSplitBps: waterBps,
              allowRouterFallback: true,
            });
            if (!compiled.ok || !compiled.tx) {
              throw new Error(compiled.error ?? compiled.simulationError ?? 'Swap PTB build failed');
            }
            return compiled.tx;
          },
        });
      },
      onSimulateDonatePtb: (amount, symbol) => {
        const net = useCitadelStore.getState().networkMode === 'testnet' ? 'testnet' : 'mainnet';
        useCitadelStore.getState().openTxProposal({
          id: `bot_donate_${Date.now()}`,
          title: `Donate ${amount} ${symbol} to Clean Water`,
          subtitle: 'Direct transfer to Lofi Foundation Treasury (non-custodial)',
          kind: 'water_donate',
          network: net,
          expectedRecipient: LOFI_FOUNDATION_TREASURY,
          metadataSummary: { Amount: `${amount} ${symbol}`, Recipient: 'LOFI_FOUNDATION_TREASURY' },
          buildTx: async (senderAddress) => {
            const built = await buildDirectWaterDonationPtb({ senderAddress, amountUi: amount, coinSymbol: symbol }, net);
            return built.tx;
          },
        });
      },
      onNavigate: (d) => setDistrict(d),
      onRunCommand: (cmd) => void runPrompt(cmd),
      onCopy: (label, text) => {
        void navigator.clipboard?.writeText(text).catch(() => {});
        pushToast({ tone: 'success', title: `${label} copied`, message: text.slice(0, 48) });
      },
      onPinProof: (title, payload) => {
        const blobId = `bot_${Date.now().toString(36)}`;
        pinArtifact({ blobId, title, kind: 'audit', entropyScore: 0.72 });
        void navigator.clipboard?.writeText(JSON.stringify(payload, null, 2)).catch(() => {});
        pushToast({ tone: 'success', title: 'Pinned Locally in Archive', message: `${blobId} saved locally (publish live in Archive tab).` });
      },
    }),
    [requestCheckTarget, setDistrict, setPendingRefundAddress, setShieldTab, setPendingSwapCoinType, setPendingDeepBookPool, pushToast, pinArtifact, runPrompt],
  );

  const handleCopyTranscript = () => {
    const md = entries
      .map((e) => {
        const summary = JSON.stringify(e.card);
        return `> ${e.query}\n[${e.card.provenance}] ${e.card.kind}\n${summary}`;
      })
      .join('\n\n');
    void navigator.clipboard?.writeText(md).catch(() => {});
    pushToast({ tone: 'success', title: 'Transcript copied', message: `${entries.length} command(s) copied.` });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (slashSuggestions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashIdx((i) => (i + 1) % slashSuggestions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashIdx((i) => (i - 1 + slashSuggestions.length) % slashSuggestions.length);
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        const pick = slashSuggestions[slashIdx];
        if (pick) setInput(`${pick.cmd} `);
        return;
      }
      if (e.key === 'Enter' && slashSuggestions[slashIdx]) {
        const pick = slashSuggestions[slashIdx]!;
        if (pick.argMode === 'none') {
          e.preventDefault();
          void runPrompt(pick.cmd);
          return;
        }
        e.preventDefault();
        setInput(`${pick.cmd} `);
        return;
      }
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      void runPrompt(input);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  if (!open) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/35 backdrop-blur-[2px] sm:hidden"
        onClick={() => setOpen(false)}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-label="Glacier AI Assistant"
        className={`pointer-events-auto fixed inset-x-2 bottom-2 top-16 z-50 flex flex-col rounded-[6px] border sm:inset-auto sm:bottom-4 sm:right-4 sm:max-w-[calc(100vw-24px)] sm:rounded-[3px] ${
          expanded
            ? 'sm:h-[min(680px,calc(100dvh-96px-env(safe-area-inset-bottom)))] sm:w-[min(560px,calc(100vw-32px))]'
            : 'sm:h-[min(540px,calc(100dvh-96px-env(safe-area-inset-bottom)))] sm:w-[390px]'
        }`}
        style={{
          background: 'var(--rail-bg)',
          backdropFilter: 'blur(20px) saturate(140%)',
          borderColor: 'var(--line-strong)',
        }}
      >
      {/* Header */}
      <header
        className="flex h-11 shrink-0 items-center justify-between gap-2 px-3"
        style={{ borderBottom: '1px solid var(--line)', background: 'var(--bg)' }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <Bot className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-primary)' }} />
          <span className="truncate text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
            Glacier AI
          </span>
          <span className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium" style={{ background: 'var(--ok-bg)', color: 'var(--ok)' }}>
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--ok)' }} />
            Live
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {entries.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleCopyTranscript}
                title="Copy transcript"
                aria-label="Copy transcript"
                className="inline-flex h-7 w-7 items-center justify-center rounded-[4px] transition hover:bg-white/5"
                style={{ color: 'var(--text-secondary)' }}
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setEntries([])}
                title="Clear transcript"
                aria-label="Clear transcript"
                className="inline-flex h-7 w-7 items-center justify-center rounded-[4px] transition hover:bg-white/5"
                style={{ color: 'var(--text-secondary)' }}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            title={expanded ? 'Compact panel' : 'Expand panel'}
            aria-label={expanded ? 'Compact panel' : 'Expand panel'}
            className="hidden h-7 w-7 items-center justify-center rounded-[4px] transition hover:bg-white/5 sm:inline-flex"
            style={{ color: 'var(--text-secondary)' }}
          >
            {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close Command Bot"
            className="inline-flex h-7 w-7 items-center justify-center rounded-[4px] transition hover:bg-white/5"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Active context rail */}
      <div
        className="flex shrink-0 items-center justify-between gap-2 px-3 py-1.5 text-[11px]"
        style={{ borderBottom: '1px solid var(--line)', color: 'var(--text-muted)' }}
      >
        <span className="truncate">
          View: <span style={{ color: 'var(--text-secondary)' }}>{district}</span>
          {activeScanTarget ? ` · Target: ${activeScanTarget.slice(0, 12)}…` : ''}
        </span>
        <span className="tabular-mono shrink-0 text-[10px]">Ctrl+/</span>
      </div>

      {/* Transcript rows (flat hairline layout — no chat bubbles) */}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
        {entries.length === 0 && !running ? (
          <div className="space-y-4 p-4">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
                <Terminal className="h-3.5 w-3.5" style={{ color: 'var(--text-secondary)' }} /> Live Sui command runner
              </div>
              <p className="text-[12px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Paste any coin CA, wallet address, URL, tx digest — or type <span className="tabular-mono" style={{ color: 'var(--text-primary)' }}>/</span> for live commands. All calls run browser-direct.
              </p>
            </div>
            <div className="space-y-1">
              <div className="text-[10px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                Try
              </div>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_STARTERS.map((s) => (
                  <button
                    key={s.prompt}
                    type="button"
                    onClick={() => void runPrompt(s.prompt)}
                    className="btn-secondary max-w-full truncate rounded-[4px] px-2.5 py-1 text-[11px]"
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--line)' }}>
            {entries.map((entry, idx) => {
              const deltaNote = findRiskDeltaNote(entries, idx);
              return (
              <section key={entry.id} className="space-y-2 px-3 py-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="tabular-mono truncate text-[11px] font-medium" style={{ color: 'var(--text-primary)' }}>
                    &gt; {entry.query}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="tabular-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      {entry.fromCache ? 'cached · ' : ''}{formatTime(entry.timestampMs)}
                    </span>
                    <button
                      type="button"
                      onClick={() => void runPrompt(entry.query, true)}
                      title={`Refresh live${entry.requestId ? ` (${entry.requestId.slice(0, 8)})` : ''}`}
                      aria-label={`Refresh ${entry.query}`}
                      className="inline-flex h-5 w-5 items-center justify-center rounded-[4px] transition hover:bg-white/10"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <RotateCw className="h-2.5 w-2.5" />
                    </button>
                  </div>
                </div>
                {deltaNote && (
                  <p className="tabular-mono text-[10px]" style={{ color: deltaNote.includes('→') ? 'var(--warn)' : 'var(--text-muted)' }}>
                    Δ {deltaNote}
                  </p>
                )}

                {entry.steps.length > 0 && (
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    {entry.steps.map((st) => (
                      <span key={st.id} className="tabular-mono">
                        {st.state === 'error' ? '×' : '✓'} {st.label}
                        {st.durationMs ? ` (${st.durationMs}ms)` : ''}
                      </span>
                    ))}
                  </div>
                )}

                <BotCardView card={entry.card} actions={actions} />

                {entry.actionCard && (
                  <button
                    type="button"
                    onClick={() => {
                      const ac = entry.actionCard!;
                      const net = networkMode === 'mainnet' ? 'mainnet' : 'testnet';
                      if (ac.district === 'deepbook') {
                        if (ac.target && ac.target.includes('::')) {
                          setPendingSwapCoinType(ac.target);
                        }
                        setDistrict('deepbook');
                        return;
                      }
                      const tab = ac.shieldTab ?? 'deep';
                      setShieldTab(tab);
                      if (tab === 'cleaner') {
                        if (ac.target) setPendingRefundAddress(ac.target);
                        setDistrict('shield');
                      } else if (tab === 'firewall') {
                        setDistrict('shield');
                      } else if (ac.target) {
                        requestCheckTarget(ac.target, net);
                      } else {
                        setDistrict('shield');
                      }
                    }}
                    className={entry.actionCard.status === 'SENTINEL_VETO' ? 'btn-secondary inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[11px] font-medium' : 'btn-primary inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[11px] font-medium'}
                    style={entry.actionCard.status === 'SENTINEL_VETO' ? { borderColor: 'var(--danger)', color: 'var(--danger)' } : undefined}
                  >
                    {entry.actionCard.label} →
                  </button>
                )}

                {entry.followUps.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {entry.followUps.map((f) => {
                      const chipLabel = f.replace(/(0x[0-9a-fA-F]{6})[0-9a-fA-F]{12,}([0-9a-fA-F]{4})/g, '$1…$2');
                      return (
                        <button
                          key={f}
                          type="button"
                          title={f}
                          onClick={() => void runPrompt(f)}
                          className="tabular-mono max-w-full truncate rounded-[4px] border px-1.5 py-0.5 text-left text-[10px] transition hover:bg-white/5"
                          style={{ borderColor: 'var(--line)', color: 'var(--text-muted)' }}
                        >
                          {chipLabel}
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
              );
            })}

            {running && (
              <section className="space-y-1.5 px-3 py-3" aria-live="polite" aria-busy="true">
                <div className="tabular-mono text-[11px] font-medium" style={{ color: 'var(--text-primary)' }}>
                  &gt; {liveQuery}
                </div>
                <div className="space-y-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  {liveSteps.length === 0 ? (
                    <span>Routing command…</span>
                  ) : (
                    liveSteps.map((st) => (
                      <div key={st.id} className="tabular-mono flex items-center justify-between gap-2">
                        <span>
                          {st.state === 'running' ? '·' : st.state === 'error' ? '×' : '✓'} {st.label}
                        </span>
                        <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          {st.detail ?? (st.state === 'running' ? 'running' : `${st.durationMs ?? 0}ms`)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </section>
            )}
          </div>
        )}
      </div>

      {/* Slash autocomplete popover */}
      {slashSuggestions.length > 0 && (
        <div
          id="citadel-bot-slash-list"
          role="listbox"
          aria-label="Slash command suggestions"
          className="shrink-0 divide-y px-1 py-1"
          style={{ borderTop: '1px solid var(--line)', borderColor: 'var(--line)', background: 'var(--bg)' }}
        >
          {slashSuggestions.slice(0, 6).map((c, idx) => (
            <button
              key={c.cmd}
              id={`citadel-bot-opt-${idx}`}
              role="option"
              aria-selected={idx === slashIdx}
              type="button"
              onClick={() => {
                if (c.argMode === 'none') {
                  void runPrompt(c.cmd);
                } else {
                  setInput(`${c.cmd} `);
                  inputRef.current?.focus();
                }
              }}
              className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[4px] px-2 py-1.5 text-left text-[11px] sm:min-h-0"
              style={{
                background: idx === slashIdx ? 'var(--surface-hover)' : 'transparent',
                color: 'var(--text-primary)',
              }}
            >
              <span className="tabular-mono font-medium" style={{ color: 'var(--accent)' }}>{c.usage}</span>
              <span className="truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>{c.description}</span>
            </button>
          ))}
        </div>
      )}

      {/* Input row */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runPrompt(input);
        }}
        className="flex shrink-0 items-center gap-1.5 p-2"
        style={{ borderTop: '1px solid var(--line)', background: 'var(--bg)' }}
      >
        <input
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          role="combobox"
          aria-expanded={slashSuggestions.length > 0}
          aria-controls="citadel-bot-slash-list"
          aria-activedescendant={slashSuggestions.length > 0 ? `citadel-bot-opt-${slashIdx}` : undefined}
          aria-autocomplete="list"
          aria-label="Command Bot input"
          placeholder="Type / or paste CA / wallet / URL…"
          className="h-8 min-w-0 flex-1 rounded-[4px] border px-2.5 text-[12px] outline-none"
          style={{
            background: 'var(--surface)',
            borderColor: 'var(--line)',
            color: 'var(--text-primary)',
          }}
        />
        <button
          type="button"
          onClick={toggleVoice}
          aria-pressed={listening}
          aria-label={listening ? 'Stop voice input' : 'Voice input'}
          className="btn-secondary inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px]"
          style={listening ? { borderColor: 'var(--danger)', color: 'var(--danger)' } : undefined}
        >
          <Mic className="h-3.5 w-3.5" />
        </button>
        {running ? (
          <button
            type="button"
            onClick={cancelRunning}
            aria-label="Stop running command"
            className="btn-secondary inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px]"
          >
            <Square className="h-3 w-3" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!input.trim()}
            aria-label="Run command"
            className="btn-primary inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] disabled:opacity-40"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
        )}
      </form>
    </aside>
    </>
  );
};
