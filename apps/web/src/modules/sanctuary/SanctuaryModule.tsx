import React from 'react';
import { Play, Square, ArrowRight, Radio, Trophy, Sparkles } from 'lucide-react';
import { DEMO_PERSONAS } from '@lofi-citadel/shared-types';
import { FrostPanel, TelemetryMetric } from '../../design-system';
import { translate } from '../../i18n';
import { useCitadelStore } from '../../stores/useCitadelStore';
import { useMissionStore } from '../../stores/useMissionStore';
import { citadelBus } from '../../stores/citadelBus';

export const SanctuaryPanel: React.FC = () => {
  const locale = useCitadelStore((s) => s.locale);
  const mode = useCitadelStore((s) => s.mode);
  const persona = useCitadelStore((s) => s.persona);
  const selectPersona = useCitadelStore((s) => s.selectPersona);
  const tourActive = useCitadelStore((s) => s.tourActive);
  const setTourActive = useCitadelStore((s) => s.setTourActive);
  const setDistrict = useCitadelStore((s) => s.setDistrict);
  const replayEntrance = useCitadelStore((s) => s.replayEntrance);
  const setHubOpen = useMissionStore((s) => s.setHubOpen);
  const completedMissions = useMissionStore((s) => s.profile.completedMissionIds.length);
  const waterLiters = useCitadelStore((s) => s.cumulativeWaterLiters);
  const artifacts = useCitadelStore((s) => s.artifacts);
  const recent = citadelBus.getHistory(3);

  return (
    <div className="pointer-events-auto flex w-full max-w-sm flex-col gap-3 pr-0.5 sm:pr-1">
      <FrostPanel
        eyebrow="GRAND GLACIAL SANCTUARY · PMREM + AGX"
        title={translate(locale, 'sanctuary.heroTitle')}
        subtitle={translate(locale, 'sanctuary.heroSubtitle')}
        variant="elevated"
      >
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setDistrict('squad')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#38BDF8] px-3.5 py-2 text-xs font-semibold text-[#05090F] transition hover:bg-[#7DD3FC]"
          >
            <Radio className="h-3.5 w-3.5" />
            Launch Yeti Squad
          </button>
          <button
            type="button"
            onClick={() => setHubOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#F59E0B]/45 bg-[#F59E0B]/15 px-3 py-2 text-xs font-semibold text-[#F59E0B] transition hover:bg-[#F59E0B]/25"
          >
            <Trophy className="h-3.5 w-3.5" />
            Missions ({completedMissions}/7)
          </button>
          <button
            type="button"
            onClick={() => setTourActive(!tourActive)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#BADCFF]/20 px-3 py-2 text-xs font-medium text-[#EDF4FC] transition hover:border-[#38BDF8]/50 hover:bg-white/5"
          >
            {tourActive ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {translate(locale, tourActive ? 'sanctuary.stopTour' : 'sanctuary.startTour')}
          </button>
          <button
            type="button"
            onClick={() => replayEntrance()}
            className="inline-flex items-center gap-1 rounded-xl border border-[#BADCFF]/15 px-2.5 py-2 text-[11px] text-[#7B95B5] transition hover:border-[#38BDF8]/40 hover:text-[#EDF4FC]"
            title="Replay cinematic fortress entrance"
          >
            <Sparkles className="h-3 w-3" /> Intro
          </button>
        </div>

        <div className="mt-3.5 grid grid-cols-3 gap-2">
          <TelemetryMetric label="GLB Assets" value="55" accent="ice" />
          <TelemetryMetric label="Water L" value={`${(waterLiters / 1000).toFixed(1)}K`} accent="aqua" />
          <TelemetryMetric label="Crystals" value={artifacts.length} accent="gold" />
        </div>
      </FrostPanel>

      <FrostPanel eyebrow="ZERO-WALLET 1-CLICK SANDBOX" title={translate(locale, 'sanctuary.pickPersona')}>
        <div className="space-y-1.5">
          {DEMO_PERSONAS.map((p) => {
            const active = p.id === persona.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => selectPersona(p.id)}
                className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left transition ${
                  active
                    ? 'border-[#38BDF8]/55 bg-[#38BDF8]/12'
                    : 'border-[#BADCFF]/10 bg-[#05090F]/45 hover:border-[#BADCFF]/25'
                }`}
              >
                <div className="min-w-0 pr-2">
                  <p className="text-xs font-semibold text-[#EDF4FC]">{p.label}</p>
                  <p className="truncate text-[10px] text-[#7B95B5]">
                    {mode === 'pro' ? `${p.suins} · ${p.lofiBalance.toLocaleString()} LOFI` : p.roleSummary}
                  </p>
                </div>
                <ArrowRight className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-[#38BDF8]' : 'text-[#7B95B5]'}`} />
              </button>
            );
          })}
        </div>
      </FrostPanel>

      {recent.length > 0 && (
        <FrostPanel eyebrow="LIVE NERVOUS SYSTEM FEED" padded={false} className="px-3.5 py-2.5">
          <div className="space-y-1">
            {recent.map((ev) => (
              <p key={ev.id} className="tabular-mono truncate text-[10px] text-[#7B95B5]">
                <span className="text-[#2DD4BF]">●</span> {ev.event.type}
              </p>
            ))}
          </div>
        </FrostPanel>
      )}
    </div>
  );
};
