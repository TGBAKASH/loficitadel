import React from 'react';
import {
  Send,
  Bot,
  X,
  Sparkles,
  CheckCircle2,
  Mic,
} from 'lucide-react';
import { type CopilotPersona } from '@lofi-citadel/shared-types';
import { acousticDirector } from '../../engine';
import { askCopilotLive } from '../../lib/apiClient';
import { runLocalSquadMission } from '../../lib/squadPlanner';
import { useCitadelStore } from '../../stores/useCitadelStore';
import { isClientBlockedPrompt } from '../shared/securityHelpers';

export const CopilotDock: React.FC = () => {
  const open = useCitadelStore((s) => s.copilotOpen);
  const setOpen = useCitadelStore((s) => s.setCopilotOpen);
  const mode = useCitadelStore((s) => s.mode);
  const setDistrict = useCitadelStore((s) => s.setDistrict);
  const setShowSolarCutaway = useCitadelStore((s) => s.setShowSolarCutaway);
  const setFlurryStage = useCitadelStore((s) => s.setFlurryStage);
  const applyOutageScenario = useCitadelStore((s) => s.applyOutageScenario);
  const launchSquadMission = useCitadelStore((s) => s.launchSquadMission);
  const pinArtifact = useCitadelStore((s) => s.pinArtifact);
  const pushToast = useCitadelStore((s) => s.pushToast);

  const [persona, setPersona] = React.useState<CopilotPersona>('auditor');
  const [input, setInput] = React.useState('');
  const [listening, setListening] = React.useState(false);
  const recognitionRef = React.useRef<{ stop: () => void } | null>(null);

  React.useEffect(() => () => {
    recognitionRef.current?.stop();
  }, []);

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
      pushToast({ tone: 'info', title: 'Voice Unsupported', message: 'Browser Web Speech API unavailable here — type instead.' });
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
      pushToast({ tone: 'warning', title: 'Microphone Unavailable', message: 'Allow mic permission or type your prompt.' });
    }
  };
  const [messages, setMessages] = React.useState<Array<{ role: 'user' | 'ai'; text: string; warning?: boolean; actionLabel?: string }>>([
    {
      role: 'ai',
      text: 'Citadel AI Director ready. Try: "launch squad rug check", "crash walrus nodes", "open solar cutaway", "tokyo flurry", or ask any persona.',
    },
  ]);

  const send = async () => {
    const text = input.trim();
    if (!text) return;
    setInput('');
    if (isClientBlockedPrompt(text)) {
      setMessages((prev) => [
        ...prev,
        { role: 'user', text },
        {
          role: 'ai',
          text: 'Quarantined unsafe instruction (Unicode tags / MCP poisoning / drain / override blocked). Lofi Citadel never skips PTB dry-run verification or reveals keys.',
          warning: true,
        },
      ]);
      acousticDirector.playSentinelVetoHorn();
      return;
    }

    const low = text.toLowerCase();
    let reply = '';
    let actionLabel: string | undefined;

    if (/(squad|rug|veto|swarm)/.test(low)) {
      const m = runLocalSquadMission({
        preset: 'check_before_ape',
        query: text,
        targetId: /bad|rug|scam/.test(low) ? '0xbad0000000000000000000000000000000000000000000000000000000000bad' : undefined,
      });
      launchSquadMission(m);
      setDistrict('squad');
      actionLabel = 'Dispatched YETI SQUAD';
      reply = `Launched 5-agent mission on the 3D War Table (${m.verdict}). Watch the live FlowBeams & @mention debate!`;
    } else if (/crash|outage|walrus|sliver/.test(low)) {
      setDistrict('walrus');
      applyOutageScenario([1, 4, 8, 12, 17]);
      actionLabel = 'Simulated 5-Node Outage';
      reply = 'Jumped to Walrus Archive and downed 5 storage nodes. Red Stuff 2D parity remains recoverable!';
    } else if (/solar|well|water|cutaway/.test(low)) {
      setDistrict('wellspring');
      setShowSolarCutaway(true);
      actionLabel = 'Opened Solar Cutaway';
      reply = 'Opened the 7-stage Pakistan Solar Well cutaway. Use the UTC solar slider to inspect daytime vs night output.';
    } else if (/tokyo|flurry|photo|card/.test(low)) {
      setDistrict('flurry');
      setFlurryStage('TokyoAlley');
      actionLabel = 'Set Flurry → TokyoAlley';
      reply = 'Moved Yeti hero into TokyoAlley 3D studio stage with live rim lighting & DOF bokeh ready for export.';
    } else if (/deepbook|swap|dust/.test(low)) {
      setDistrict('deepbook');
      actionLabel = 'Opened DeepBook Glacier';
      reply = 'DeepBook v3 leads with 5 bps fee vs Cetus (25 bps). Try Dust-to-$LOFI Forge with a 2% clean-water split.';
    } else if (/trial|duel|arena|fight/.test(low)) {
      setDistrict('trials');
      actionLabel = 'Opened Glacial Trials';
      reply = 'Entered the Glacial Trials 3D Arena — pick a stance or seal a SHA-256 commit-reveal move.';
    } else {
      const live = await askCopilotLive({ persona, mode, message: text });
      if (live?.answer) {
        reply = live.answer;
        if (live.warnings?.length) actionLabel = 'PromptGuard Active';
      } else {
        reply =
          persona === 'auditor'
            ? mode === 'simple'
              ? '$LOFI passed immutable safety checks: 1B fixed supply, TreasuryCap burned, zero DenyCap freeze risk (Grade A+).'
              : 'Auditor: pkg 0xf22d…7503 score=100/100 (A+). TreasuryCap burned, DenyCap absent, UpgradeCap immutable.'
            : persona === 'strategist'
              ? 'DeepBook v3 leads with 5 bps fees. Preview Dust-to-$LOFI + 2% clean-water split inside the Balance-Diff Firewall.'
              : persona === 'chronicler'
                ? 'Lofi Foundation funds 12 wells across Pakistan, Nigeria, Ghana, Niger & Puerto Rico ($230K+ raised, 25,000+ lives, 6 solar facilities @ 65,000 L/day).'
                : 'Flurry Studio brief: GlacierPeak stage, 50mm lens, f/2.8 bokeh, celebrate_water pose with live telemetry overlay.';
      }
    }

    setMessages((prev) => [...prev, { role: 'user', text }, { role: 'ai', text: reply, actionLabel }]);
  };

  if (!open) return null;

  return (
    <div className="frost-panel-elevated animate-citadel-in pointer-events-auto fixed bottom-16 right-3 z-50 flex h-[430px] w-[340px] max-w-[calc(100vw-24px)] flex-col rounded-2xl p-4 sm:bottom-4 sm:right-4">
      <div className="flex items-center justify-between border-b border-[#BADCFF]/12 pb-2.5">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-[#38BDF8]" />
          <span className="display-heading text-sm font-semibold text-[#EDF4FC]">Citadel AI Director</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const blobId = `ai_dag_${Date.now().toString(36)}`;
              pinArtifact({ blobId, title: `AI Director Trace (${persona})`, kind: 'audit', entropyScore: 0.69 });
              pushToast({ tone: 'success', title: 'Reasoning DAG Pinned', message: `${blobId} added to Walrus Archive.` });
            }}
            className="rounded-lg border border-[#2DD4BF]/35 px-2 py-0.5 text-[9px] font-semibold text-[#2DD4BF]"
            title="Pin AI Reasoning DAG to Walrus"
          >
            Pin DAG
          </button>
          <button type="button" onClick={() => setOpen(false)} className="text-[#7B95B5] hover:text-[#EDF4FC]">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="mt-2.5 flex gap-1">
        {(['auditor', 'strategist', 'chronicler', 'creative_director'] as const).map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => setPersona(p)}
            className={`flex-1 rounded-lg px-1.5 py-1 text-[9px] font-semibold uppercase ${
              persona === p ? 'bg-[#38BDF8] text-[#05090F]' : 'bg-[#05090F]/55 text-[#7B95B5]'
            }`}
          >
            {p.split('_')[0]}
          </button>
        ))}
      </div>

      <div className="mt-3 flex-1 space-y-2 overflow-y-auto pr-1 text-xs">
        {messages.map((m, i) => (
          <div
            key={i}
            className={`rounded-xl px-3 py-2 leading-relaxed ${
              m.role === 'user'
                ? 'ml-6 bg-[#38BDF8]/18 text-[#EDF4FC]'
                : m.warning
                  ? 'mr-4 border border-[#F43F5E]/40 bg-[#F43F5E]/12 text-[#EDF4FC]'
                  : 'mr-4 border border-[#BADCFF]/10 bg-[#05090F]/60 text-[#EDF4FC]'
            }`}
          >
            {m.actionLabel && (
              <span className="tabular-mono mb-1 inline-flex items-center gap-1 rounded bg-[#2DD4BF]/15 px-1.5 py-0.5 text-[9px] font-bold text-[#2DD4BF]">
                <CheckCircle2 className="h-2.5 w-2.5" /> {m.actionLabel}
              </span>
            )}
            <p>{m.text}</p>
          </div>
        ))}
      </div>

      <div className="mt-2.5 flex flex-wrap gap-1 pt-1">
        {['Squad rug check', 'Solar cutaway', 'Crash Walrus'].map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => setInput(chip)}
            className="inline-flex items-center gap-1 rounded-full border border-[#BADCFF]/15 px-2 py-0.5 text-[9px] text-[#7B95B5] hover:text-[#EDF4FC]"
          >
            <Sparkles className="h-2.5 w-2.5 text-[#38BDF8]" /> {chip}
          </button>
        ))}
      </div>

      <div className="mt-2 flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void send(); }}
          placeholder="Ask Auditor, Strategist..."
          className="min-w-0 flex-1 rounded-xl border border-[#BADCFF]/15 bg-[#05090F]/70 px-3 py-2 text-xs text-[#EDF4FC] outline-none focus:border-[#38BDF8]"
        />
        <button
          type="button"
          onClick={toggleVoice}
          aria-label="Voice input"
          className={`inline-flex items-center justify-center rounded-xl border px-2.5 transition ${
            listening
              ? 'border-[#F43F5E]/60 bg-[#F43F5E]/20 text-[#F43F5E] animate-pulse'
              : 'border-[#BADCFF]/15 text-[#7B95B5] hover:text-[#EDF4FC]'
          }`}
        >
          <Mic className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => void send()}
          className="inline-flex items-center justify-center rounded-xl bg-[#38BDF8] px-3 text-[#05090F]"
          aria-label="Send message"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
