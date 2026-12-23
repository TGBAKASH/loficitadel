import React from 'react';
import { Sparkles, CheckCircle2 } from 'lucide-react';
import {
  LOFI_OFFICIAL_LINKS,
  MYSTIC_SAMPLE_PRESETS,
  TRADEPORT_COLLECTION_SNAPSHOT,
  YETI_ANIMATION_ACTIONS,
  YETI_ARCHETYPES,
  YETI_AURA_TRAITS,
  YETI_BACK_TRAITS,
  YETI_EYE_TRAITS,
  YETI_FACE_PAD_HEX,
  YETI_FACE_PAD_IDS,
  YETI_HEADGEAR_TRAITS,
  YETI_MOUTH_TRAITS,
  type CitadelDistrictId,
  type YetiAnimationAction,
  type YetiAuraTrait,
  type YetiBackTrait,
  type YetiEyeTrait,
  type YetiFacePadId,
  type YetiHeadGearTrait,
  type YetiMouthTrait,
} from '@lofi-citadel/shared-types';
import {
  computeLegendsXp,
  generateMysticCatalogSample,
  getDefaultLeaderboard,
  getDefaultQuests,
  getTierDistribution,
  rollLoadoutFromSeed,
} from '@lofi-citadel/sui-engine';
import { FrostPanel, TelemetryMetric } from '../../design-system';
import { fetchLiveMysticYetis } from '../../lib/apiClient';
import { computeLevelFromXp } from '../../lib/missionEngine';
import { TruthBadge } from '../../components/GlobalOverlays';
import { acousticDirector } from '../../engine';
import { translate } from '../../i18n';
import { useCitadelStore } from '../../stores/useCitadelStore';
import { useMissionStore } from '../../stores/useMissionStore';

export const YetiVaultPanel: React.FC = () => {
  const locale = useCitadelStore((s) => s.locale);
  const persona = useCitadelStore((s) => s.persona);
  const networkMode = useCitadelStore((s) => s.networkMode);
  const xpBonus = useCitadelStore((s) => s.xpBonus);
  const storeUnlocked = useCitadelStore((s) => s.unlockedArchetypes);
  const missionProfile = useMissionStore((s) => s.profile);
  const artifacts = useCitadelStore((s) => s.artifacts);
  const pinArtifact = useCitadelStore((s) => s.pinArtifact);
  const pushToast = useCitadelStore((s) => s.pushToast);
  const yetiLoadout = useCitadelStore((s) => s.yetiLoadout);
  const setYetiLoadout = useCitadelStore((s) => s.setYetiLoadout);
  const applyYetiArchetype = useCitadelStore((s) => s.applyYetiArchetype);
  const toggleRenderStyle = useCitadelStore((s) => s.toggleYetiRenderStyle);
  const vaultThawed = useCitadelStore((s) => s.vaultThawed);
  const setVaultThawState = useCitadelStore((s) => s.setVaultThawState);
  const completeQuest = useCitadelStore((s) => s.completeQuest);
  const completedQuests = useCitadelStore((s) => s.completedQuests);
  const claimedQuests = useCitadelStore((s) => s.claimedQuests);
  const claimQuest = useCitadelStore((s) => s.claimQuest);
  const setDistrict = useCitadelStore((s) => s.setDistrict);

  const [tab, setTab] = React.useState<'atelier' | 'reveal' | 'nft' | 'quests'>('atelier');
  const [revealSeed, setRevealSeed] = React.useState('sui-glacier-2026');
  const [lastRevealTraits, setLastRevealTraits] = React.useState<Array<{ category: string; value: string; rarityPercent: number }>>([]);
  const [nftAddress, setNftAddress] = React.useState(persona.address);
  const [nftStatus, setNftStatus] = React.useState<string | null>(null);
  const [nftOrigin, setNftOrigin] = React.useState<'LIVE_MAINNET' | 'LIVE_TESTNET' | 'LOCAL_SANDBOX'>('LOCAL_SANDBOX');
  const [ownedYetis, setOwnedYetis] = React.useState<Array<{ objectId: string; name: string; loadout: typeof yetiLoadout }>>([]);
  const [kioskOnly, setKioskOnly] = React.useState(false);

  const items = React.useMemo(() => {
    const all = generateMysticCatalogSample(12);
    return kioskOnly ? all.filter((i) => i.inKiosk) : all;
  }, [kioskOnly]);
  const quests = getDefaultQuests();
  const leaders = getDefaultLeaderboard();
  const tiers = getTierDistribution();
  // `claimMission` already forwards mission XP into `citadel.xpBonus`, so compute one single source of truth.
  const xp =
    computeLegendsXp({
      lofiBalance: persona.lofiBalance,
      mysticTiers: persona.mysticCount > 0 ? ['Tier 1', 'Tier 2'] : [],
      donatedSui: persona.donatedSui,
      auditsPinned: artifacts.filter((a) => a.kind === 'audit').length,
      walrusPins: artifacts.length,
      trialsWon: 4,
    }) + xpBonus;
  const rankInfo = React.useMemo(() => computeLevelFromXp(missionProfile.totalXp), [missionProfile.totalXp]);
  const unlockedSet = React.useMemo(
    () => new Set<string>([...storeUnlocked, ...missionProfile.unlockedArchetypes]),
    [storeUnlocked, missionProfile.unlockedArchetypes],
  );

  const handleThawReveal = () => {
    const rolled = rollLoadoutFromSeed(revealSeed.trim() || `yeti-${Date.now()}`);
    setYetiLoadout(rolled.loadout);
    setVaultThawState(true, revealSeed, rolled.tier);
    setLastRevealTraits(rolled.traits);
    completeQuest('q-thaw-reveal');
    acousticDirector.playThawCrack();
    pushToast({
      tone: 'success',
      title: `Thawed ${rolled.tier}!`,
      message: `${rolled.loadout.editionLabel} — ${rolled.traits.length} TradePort traits rolled.`,
    });
  };

  const handleLoadLiveYetis = async () => {
    const net = networkMode === 'testnet' ? 'testnet' : 'mainnet';
    setNftStatus(`Querying Sui GraphQL (${net})…`);
    const res = await fetchLiveMysticYetis(nftAddress.trim(), net);
    if (res?.live && res.items) {
      setNftOrigin(res.dataOrigin === 'LIVE_MAINNET' ? 'LIVE_MAINNET' : 'LIVE_TESTNET');
      setOwnedYetis(res.items.map((x) => ({ objectId: x.objectId, name: x.name, loadout: x.loadout })));
      if (res.items[0]) {
        setYetiLoadout(res.items[0].loadout);
        setNftStatus(`Loaded ${res.items.length} real MysticYeti NFT(s) in ${res.latencyMs ?? 0}ms.`);
      } else {
        setNftStatus(`0 MysticYetis held on ${net} — pick a verified TradePort sample below.`);
      }
    } else {
      setNftOrigin('LOCAL_SANDBOX');
      setNftStatus('Gateway offline — displaying TradePort verified sample presets.');
    }
  };

  return (
    <div className="pointer-events-auto flex w-full max-w-md flex-col gap-3 pr-0.5 sm:pr-1">
      <FrostPanel
        eyebrow="5,555 MYSTIC YETIS · CANONICAL 3D ATELIER"
        title={translate(locale, 'vault.title')}
        subtitle={translate(locale, 'vault.subtitle')}
        variant="gold"
      >
        <div className="mb-2.5 grid grid-cols-2 gap-2">
          <TelemetryMetric label={`YetiPass · LVL ${rankInfo.level}`} value={xp.toLocaleString()} accent="gold" caption={rankInfo.title} />
          <TelemetryMetric label="Floor (TradePort)" value={`${TRADEPORT_COLLECTION_SNAPSHOT.floorSui} SUI`} accent="ice" caption={`${unlockedSet.size}/${YETI_ARCHETYPES.length} unlocked`} />
        </div>

        <div className="mb-2.5 flex gap-1 rounded-xl bg-[#05090F]/60 p-1">
          {([
            ['atelier', 'Atelier'],
            ['reveal', 'Reveal'],
            ['nft', 'Real NFT'],
            ['quests', 'Quests'],
          ] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`flex-1 rounded-lg py-1 text-[10px] font-semibold transition-colors duration-100 ${
                tab === k ? 'bg-[#F59E0B] text-[#05090F]' : 'text-[#7B95B5] hover:text-[#EDF4FC]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'atelier' && (
          <div className="max-h-[46vh] space-y-2.5 overflow-y-auto pr-1 text-[10px]">
            <div className="flex items-center justify-between rounded-xl border border-[#BADCFF]/12 bg-[#05090F]/55 px-2.5 py-1.5">
              <span className="font-semibold text-[#EDF4FC]">Render Style</span>
              <button
                type="button"
                onClick={toggleRenderStyle}
                className="rounded-lg bg-[#38BDF8] px-2.5 py-1 text-[10px] font-bold text-[#05090F]"
              >
                {yetiLoadout.renderStyle === 'comic_cel' ? 'Comic Ink Cel' : 'Studio PBR'}
              </button>
            </div>

            <div>
              <p className="mb-1 text-[9px] font-semibold uppercase tracking-[0.12em] text-[#7B95B5]">
                12 Top-Tier Archetypes (TradePort 1/1 &amp; X Posts)
              </p>
              <div className="grid grid-cols-2 gap-1">
                {YETI_ARCHETYPES.map((a) => {
                  const active = yetiLoadout.archetypeId === a.id;
                  const unlocked = unlockedSet.has(a.id);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => applyYetiArchetype(a.id)}
                      title={unlocked ? `${a.name} — Permanently unlocked` : `${a.name} — Sandbox preview (unlock via Missions)`}
                      className={`flex items-center justify-between gap-1 rounded-lg border px-2 py-1.5 text-left transition ${
                        active
                          ? 'border-[#F59E0B] bg-[#F59E0B]/15 text-[#EDF4FC]'
                          : 'border-[#BADCFF]/10 bg-[#05090F]/45 text-[#7B95B5] hover:text-[#EDF4FC]'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/25" style={{ backgroundColor: a.furHex }} />
                        <span className="truncate font-semibold">{a.name}</span>
                      </span>
                      {unlocked && <CheckCircle2 className="h-2.5 w-2.5 shrink-0 text-[#2DD4BF]" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="mb-1 text-[9px] font-semibold uppercase tracking-[0.12em] text-[#7B95B5]">Face Pads (TradePort Share)</p>
              <div className="flex flex-wrap gap-1">
                {YETI_FACE_PAD_IDS.map((pid) => {
                  const spec = YETI_FACE_PAD_HEX[pid];
                  return (
                    <button
                      key={pid}
                      type="button"
                      onClick={() => setYetiLoadout({ facePad: pid as YetiFacePadId })}
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-semibold ${
                        yetiLoadout.facePad === pid ? 'border-white text-[#EDF4FC]' : 'border-[#BADCFF]/15 text-[#7B95B5]'
                      }`}
                    >
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: spec.hex }} />
                      {spec.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="space-y-0.5">
                <span className="text-[9px] uppercase text-[#7B95B5]">Mouth</span>
                <select
                  value={yetiLoadout.mouth}
                  onChange={(e) => setYetiLoadout({ mouth: e.target.value as YetiMouthTrait })}
                  className="w-full rounded-lg border border-[#BADCFF]/15 bg-[#05090F]/80 px-2 py-1 text-[10px] text-[#EDF4FC]"
                >
                  {YETI_MOUTH_TRAITS.map((m) => (
                    <option key={m} value={m}>{m.replace('_', ' ')}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-0.5">
                <span className="text-[9px] uppercase text-[#7B95B5]">Eyes</span>
                <select
                  value={yetiLoadout.eyes}
                  onChange={(e) => setYetiLoadout({ eyes: e.target.value as YetiEyeTrait })}
                  className="w-full rounded-lg border border-[#BADCFF]/15 bg-[#05090F]/80 px-2 py-1 text-[10px] text-[#EDF4FC]"
                >
                  {YETI_EYE_TRAITS.map((m) => (
                    <option key={m} value={m}>{m.replace('_', ' ')}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-0.5">
                <span className="text-[9px] uppercase text-[#7B95B5]">Head Gear</span>
                <select
                  value={yetiLoadout.headGear}
                  onChange={(e) => setYetiLoadout({ headGear: e.target.value as YetiHeadGearTrait })}
                  className="w-full rounded-lg border border-[#BADCFF]/15 bg-[#05090F]/80 px-2 py-1 text-[10px] text-[#EDF4FC]"
                >
                  {YETI_HEADGEAR_TRAITS.map((m) => (
                    <option key={m} value={m}>{m.replace('_', ' ')}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-0.5">
                <span className="text-[9px] uppercase text-[#7B95B5]">Apparel / Back</span>
                <select
                  value={yetiLoadout.backGear}
                  onChange={(e) => setYetiLoadout({ backGear: e.target.value as YetiBackTrait })}
                  className="w-full rounded-lg border border-[#BADCFF]/15 bg-[#05090F]/80 px-2 py-1 text-[10px] text-[#EDF4FC]"
                >
                  {YETI_BACK_TRAITS.map((m) => (
                    <option key={m} value={m}>{m.replace('_', ' ')}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-0.5">
                <span className="text-[9px] uppercase text-[#7B95B5]">Aura</span>
                <select
                  value={yetiLoadout.aura}
                  onChange={(e) => setYetiLoadout({ aura: e.target.value as YetiAuraTrait })}
                  className="w-full rounded-lg border border-[#BADCFF]/15 bg-[#05090F]/80 px-2 py-1 text-[10px] text-[#EDF4FC]"
                >
                  {YETI_AURA_TRAITS.map((m) => (
                    <option key={m} value={m}>{m.replace('_', ' ')}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-0.5">
                <span className="text-[9px] uppercase text-[#7B95B5]">Pose</span>
                <select
                  value={yetiLoadout.action}
                  onChange={(e) => setYetiLoadout({ action: e.target.value as YetiAnimationAction })}
                  className="w-full rounded-lg border border-[#BADCFF]/15 bg-[#05090F]/80 px-2 py-1 text-[10px] text-[#EDF4FC]"
                >
                  {YETI_ANIMATION_ACTIONS.map((m) => (
                    <option key={m} value={m}>{m.replace(/_/g, ' ')}</option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        )}

        {tab === 'reveal' && (
          <div className="space-y-2.5 text-xs">
            <p className="text-[11px] text-[#7B95B5]">
              Recreates Mystic Yetis&apos; Frozen → Reveal mechanic. Encase the 3D monolith, then crack it open deterministically!
            </p>
            <input
              value={revealSeed}
              onChange={(e) => setRevealSeed(e.target.value)}
              placeholder="Seed / Wallet / Walrus Blob ID..."
              className="tabular-mono w-full rounded-xl border border-[#BADCFF]/15 bg-[#05090F]/75 px-3 py-2 text-[10px] text-[#EDF4FC]"
            />
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setVaultThawState(false, revealSeed, null);
                  acousticDirector.playNodeOutage();
                }}
                className="flex-1 rounded-xl border border-[#38BDF8]/40 bg-[#38BDF8]/12 py-2 text-[11px] font-semibold text-[#38BDF8]"
              >
                {vaultThawed ? 'Freeze Monolith' : 'Frozen Ready'}
              </button>
              <button
                type="button"
                onClick={handleThawReveal}
                className="flex-1 rounded-xl bg-[#F59E0B] py-2 text-[11px] font-bold text-[#05090F]"
              >
                Thaw &amp; Reveal
              </button>
            </div>
            {lastRevealTraits.length > 0 && (
              <div className="space-y-1.5 rounded-xl border border-[#2DD4BF]/25 bg-[#05090F]/65 p-2.5">
                <div className="grid grid-cols-2 gap-1 text-[9px]">
                  {lastRevealTraits.slice(0, 6).map((tr) => (
                    <div key={tr.category} className="rounded bg-white/5 px-2 py-1">
                      <span className="text-[#7B95B5]">{tr.category}: </span>
                      <span className="font-semibold text-[#EDF4FC]">{tr.value}</span>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const bid = `rvl_${Date.now().toString(36)}`;
                    pinArtifact({ blobId: bid, title: `Thaw Reveal (${yetiLoadout.editionLabel ?? 'Yeti'})`, kind: 'certificate', entropyScore: 0.81 });
                    pushToast({ tone: 'success', title: 'Reveal Proof Pinned', message: `${bid} anchored in Walrus DAG.` });
                  }}
                  className="w-full rounded-lg bg-[#2DD4BF] py-1.5 text-[10px] font-semibold text-[#05090F]"
                >
                  Pin Reveal Proof to Walrus
                </button>
              </div>
            )}
          </div>
        )}

        {tab === 'nft' && (
          <div className="max-h-[46vh] space-y-2 overflow-y-auto pr-1 text-[10px]">
            <div className="flex items-center justify-between gap-2">
              <TruthBadge origin={nftOrigin} />
              <a
                href={LOFI_OFFICIAL_LINKS.tradeportMysticYetis}
                target="_blank"
                rel="noreferrer"
                className="text-[10px] font-semibold text-[#38BDF8] underline"
              >
                TradePort ↗
              </a>
            </div>
            <p className="tabular-mono text-[9px] text-[#7B95B5]">
              Snapshot {TRADEPORT_COLLECTION_SNAPSHOT.snapshotDate}: {TRADEPORT_COLLECTION_SNAPSHOT.supply.toLocaleString()} supply ·{' '}
              {TRADEPORT_COLLECTION_SNAPSHOT.listedCount} listed ({TRADEPORT_COLLECTION_SNAPSHOT.listedPct}%) · Top Bid {TRADEPORT_COLLECTION_SNAPSHOT.topBidSui} SUI
            </p>
            <div className="grid grid-cols-5 gap-1">
              {tiers.map((t) => (
                <div key={t.tier} className="rounded-lg border border-[#BADCFF]/10 bg-[#05090F]/55 p-1.5 text-center">
                  <p className="truncate text-[8px] font-bold" style={{ color: t.accent }}>{t.tier}</p>
                  <p className="tabular-mono text-[9px] text-[#EDF4FC]">{t.sharePct}%</p>
                </div>
              ))}
            </div>
            <div className="flex gap-1.5">
              <input
                value={nftAddress}
                onChange={(e) => setNftAddress(e.target.value)}
                className="tabular-mono min-w-0 flex-1 rounded-xl border border-[#BADCFF]/15 bg-[#05090F]/75 px-2.5 py-1.5 text-[9px] text-[#EDF4FC]"
                aria-label="Sui wallet for MysticYeti lookup"
              />
              <button
                type="button"
                onClick={() => void handleLoadLiveYetis()}
                className="rounded-xl bg-[#38BDF8] px-2.5 py-1.5 text-[10px] font-semibold text-[#05090F]"
              >
                Load Real NFT
              </button>
            </div>
            {nftStatus && <p className="tabular-mono text-[9px] text-[#2DD4BF]">{nftStatus}</p>}
            {ownedYetis.map((y) => (
              <button
                key={y.objectId}
                type="button"
                onClick={() => setYetiLoadout(y.loadout)}
                className="flex w-full items-center justify-between rounded-lg border border-[#2DD4BF]/35 bg-[#2DD4BF]/10 px-2.5 py-1.5 text-left"
              >
                <span className="font-semibold text-[#EDF4FC]">{y.name}</span>
                <span className="tabular-mono text-[9px] text-[#2DD4BF]">WEAR</span>
              </button>
            ))}
            <p className="pt-1 text-[9px] font-semibold uppercase tracking-[0.12em] text-[#7B95B5]">
              Sample Presets (TradePort Rank #1 Tributes)
            </p>
            <div className="grid grid-cols-1 gap-1">
              {MYSTIC_SAMPLE_PRESETS.slice(0, 8).map((p) => (
                <button
                  key={p.edition}
                  type="button"
                  onClick={() => applyYetiArchetype(p.archetypeId, p.label)}
                  className="flex items-center justify-between rounded-lg border border-[#BADCFF]/10 bg-[#05090F]/55 px-2.5 py-1.5 text-left hover:border-[#F59E0B]/40"
                >
                  <span className="truncate font-semibold text-[#EDF4FC]">{p.label}</span>
                  <span className="tabular-mono ml-2 shrink-0 text-[9px] text-[#F59E0B]">{p.tier}</span>
                </button>
              ))}
            </div>
            <label className="mt-1 flex cursor-pointer items-center justify-between rounded-lg border border-[#BADCFF]/10 bg-[#05090F]/45 px-2.5 py-1.5 text-[10px] text-[#EDF4FC]">
              <span>{translate(locale, 'vault.kioskToggle')}</span>
              <input type="checkbox" checked={kioskOnly} onChange={(e) => setKioskOnly(e.target.checked)} className="accent-[#38BDF8]" />
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              {items.slice(0, 4).map((item) => (
                <div key={item.objectId} className="rounded-lg border border-[#BADCFF]/10 bg-[#05090F]/55 p-2">
                  <p className="truncate text-[10px] font-semibold text-[#EDF4FC]">{item.name}</p>
                  <p className="tabular-mono text-[8px] text-[#7B95B5]">{item.tier} · #{item.rarityRank}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'quests' && (
          <div className="space-y-1.5">
            {quests.map((q) => {
              const done = Boolean(completedQuests[q.id]);
              const claimed = Boolean(claimedQuests[q.id]);
              return (
                <div key={q.id} className="flex items-center justify-between rounded-xl border border-[#BADCFF]/10 bg-[#05090F]/45 px-3 py-2">
                  <p className="flex min-w-0 items-center gap-1.5 pr-2 text-[11px] font-medium text-[#EDF4FC]">
                    {done || claimed ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#2DD4BF]" /> : <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#F59E0B]" />}
                    <span className="truncate">{q.title}</span>
                  </p>
                  {claimed ? (
                    <span className="tabular-mono shrink-0 rounded-lg bg-[#2DD4BF]/15 px-2 py-1 text-[10px] font-semibold text-[#2DD4BF]">
                      DONE
                    </span>
                  ) : done ? (
                    <button
                      type="button"
                      onClick={() => claimQuest(q.id, q.xpReward)}
                      className="tabular-mono shrink-0 rounded-lg bg-[#F59E0B] px-2 py-1 text-[10px] font-semibold text-[#05090F] hover:brightness-110"
                    >
                      Claim +{q.xpReward}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setDistrict(q.districtId as CitadelDistrictId)}
                      className="tabular-mono shrink-0 rounded-lg border border-[#38BDF8]/40 bg-[#38BDF8]/12 px-2 py-1 text-[10px] font-semibold text-[#38BDF8] hover:bg-[#38BDF8]/22"
                    >
                      Go →
                    </button>
                  )}
                </div>
              );
            })}
            <div className="mt-2 space-y-1 border-t border-[#BADCFF]/10 pt-2">
              {leaders.slice(0, 3).map((l) => (
                <div key={l.rank} className="flex items-center justify-between text-[11px]">
                  <span className="tabular-mono text-[#7B95B5]">#{l.rank} <span className="text-[#EDF4FC]">{l.suins}</span></span>
                  <span className="tabular-mono text-[#2DD4BF]">{l.totalXp.toLocaleString()} XP</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </FrostPanel>
    </div>
  );
};
