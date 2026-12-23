import React from 'react';
import { Droplets, Sun } from 'lucide-react';
import { FOUNDATION_BENCHMARKS, FOUNDATION_SITES, LOFI_FOUNDATION_TREASURY } from '@lofi-citadel/shared-types';
import { FrostPanel, TelemetryMetric, AddressPill } from '../../design-system';
import { translate } from '../../i18n';
import { acousticDirector } from '../../engine';
import {
  buildSuiDonationTx,
  dryRunSuiTransaction,
} from '../../lib/suiTxBuilder';
import { fetchFoundationDirect, fetchLiveSuiUsdPrice } from '../../lib/liveDataClient';
import { fetchLiveFoundation } from '../../lib/apiClient';
import { SOLAR_STAGES } from '../../scenes/wellspring-globe/WellspringWorld';
import { useCitadelStore } from '../../stores/useCitadelStore';
import { escapeXml } from '../shared/securityHelpers';

export const WellspringPanel: React.FC = () => {
  const locale = useCitadelStore((s) => s.locale);
  const showCutaway = useCitadelStore((s) => s.showSolarCutaway);
  const setShowCutaway = useCitadelStore((s) => s.setShowSolarCutaway);
  const solarStageIndex = useCitadelStore((s) => s.solarStageIndex);
  const setSolarStageIndex = useCitadelStore((s) => s.setSolarStageIndex);
  const solarHourUtc = useCitadelStore((s) => s.solarHourUtc);
  const setSolarHourUtc = useCitadelStore((s) => s.setSolarHourUtc);
  const selectedSiteId = useCitadelStore((s) => s.selectedSiteId);
  const setSelectedSiteId = useCitadelStore((s) => s.setSelectedSiteId);
  const donations = useCitadelStore((s) => s.donations);
  const cumulativeLiters = useCitadelStore((s) => s.cumulativeWaterLiters);
  const recordDonation = useCitadelStore((s) => s.recordDonation);
  const pinArtifact = useCitadelStore((s) => s.pinArtifact);
  const pushToast = useCitadelStore((s) => s.pushToast);

  const [donateSui, setDonateSui] = React.useState(25);
  const [liveTreasurySui, setLiveTreasurySui] = React.useState<string | null>(null);
  const [dryRunNote, setDryRunNote] = React.useState<string | null>(null);
  const [dryRunning, setDryRunning] = React.useState(false);
  const networkMode = useCitadelStore((s) => s.networkMode);
  const walletAddress = useCitadelStore((s) => s.walletAddress);
  const site = FOUNDATION_SITES.find((s) => s.id === selectedSiteId) ?? FOUNDATION_SITES[0]!;
  const liters = Math.round(donateSui * 850);
  const activeStage = SOLAR_STAGES[solarStageIndex] ?? SOLAR_STAGES[0]!;

  const handleCheckLiveTreasury = async () => {
    const net = networkMode === 'testnet' ? 'testnet' : 'mainnet';
    const [direct, suiPrice] = await Promise.all([
      fetchFoundationDirect(net),
      fetchLiveSuiUsdPrice(),
    ]);
    if (direct.live && direct.summary) {
      const usdEst = (direct.summary.suiBalance * suiPrice.price).toFixed(2);
      setLiveTreasurySui(`${direct.summary.suiBalance.toFixed(2)} SUI (~$${usdEst} USD · ${direct.summary.totalSampledTxs} recent txs · ${direct.dataOrigin})`);
      pushToast({ tone: 'success', title: `LIVE Treasury (${net})`, message: `${direct.summary.suiBalance.toFixed(2)} SUI read via Sui GraphQL.` });
      return;
    }
    const res = await fetchLiveFoundation(net);
    if (res?.live && res.summary) {
      setLiveTreasurySui(`${res.summary.suiBalance.toFixed(2)} SUI (${res.summary.totalSampledTxs} recent txs · ${res.dataOrigin})`);
      pushToast({ tone: 'success', title: `Live Treasury (${net})`, message: `${res.summary.suiBalance.toFixed(2)} SUI verified read-only.` });
    } else {
      setLiveTreasurySui('Sui GraphQL unreachable — displaying verified benchmark metrics.');
    }
  };

  const handleTestnetDryRun = async () => {
    setDryRunning(true);
    setDryRunNote('Building real @mysten/sui Transaction & simulating via Sui Testnet GraphQL…');
    try {
      const sender = walletAddress ?? '0xf33a75cc150c87efdfb0c17c1df5ccc1c0f16c5024b59be2bdf242284b3ba8ff';
      const mist = BigInt(Math.max(100_000_000, Math.round(Math.min(0.25, donateSui * 0.01) * 1e9)));
      const built = buildSuiDonationTx({
        recipient: LOFI_FOUNDATION_TREASURY,
        expectedRecipient: LOFI_FOUNDATION_TREASURY,
        amountMist: mist,
      });
      if (!built.ok) {
        setDryRunNote(`BLOCKED by Clear Signing Guard: ${built.error}`);
        return;
      }
      const sim = await dryRunSuiTransaction(built.tx, sender, 'testnet');
      if (sim.ok) {
        setDryRunNote(`DRY-RUN PASS (Testnet) · compGas=${sim.gasComputationMist} MIST · storage=${sim.gasStorageMist} MIST · changes=${sim.balanceChanges.length}`);
        pushToast({ tone: 'success', title: 'Sui Testnet Dry-Run Passed', message: `Real gas simulated: ${(Number(sim.netGasMist) / 1e9).toFixed(5)} SUI` });
      } else {
        setDryRunNote(`Testnet dry-run failed: ${sim.error ?? 'insufficient testnet balance or RPC error'}`);
      }
    } finally {
      setDryRunning(false);
    }
  };

  const downloadCertificateSvg = () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
      <rect width="960" height="540" fill="#05090F"/>
      <rect x="28" y="28" width="904" height="484" rx="28" fill="#0A1422" stroke="#2DD4BF" stroke-opacity="0.45" stroke-width="2"/>
      <text x="72" y="106" fill="#2DD4BF" font-family="monospace" font-size="16" letter-spacing="3">LOFI FOUNDATION · CLEAN WATER CERTIFICATE</text>
      <text x="72" y="182" fill="#EDF4FC" font-family="sans-serif" font-size="48" font-weight="700">${escapeXml(liters.toLocaleString())} Liters</text>
      <text x="72" y="232" fill="#7B95B5" font-family="sans-serif" font-size="22">${escapeXml(site.country)} — ${escapeXml(site.region)}</text>
      <text x="72" y="302" fill="#38BDF8" font-family="monospace" font-size="18">Contribution: ${donateSui} SUI  ·  Treasury: ${LOFI_FOUNDATION_TREASURY.slice(0, 14)}…69c</text>
      <text x="72" y="346" fill="#7B95B5" font-family="monospace" font-size="14">Timestamp: ${new Date().toISOString()}</text>
      <text x="72" y="454" fill="#2DD4BF" font-family="monospace" font-size="15">Verified by LOFI CITADEL · 6 Solar Facilities · 65,000 L/day</text>
    </svg>`;
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lofi-water-cert-${site.id}-${donateSui}sui.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFireDonationAndCert = () => {
    recordDonation({
      siteId: site.id,
      amountSui: donateSui,
      litersFunded: liters,
      source: 'direct',
      donorLabel: 'citadel-guest.sui',
    });
    const blobId = `wat_${site.id.replace('-', '')}_${Date.now().toString(36)}`;
    pinArtifact({
      blobId,
      title: `${liters.toLocaleString()} L Water Cert (${site.country})`,
      kind: 'certificate',
      parentBlobId: 'demo_blob_pk_solar_well_0002',
      entropyScore: 0.61,
    });
    downloadCertificateSvg();
    pushToast({
      tone: 'success',
      title: 'Certificate Downloaded & Pinned',
      message: `${donateSui} SUI arc fired to ${site.country} (~${liters.toLocaleString()} L).`,
    });
  };

  return (
    <div className="pointer-events-auto flex w-full max-w-md flex-col gap-3 pr-0.5 sm:pr-1">
      <FrostPanel
        eyebrow="LOFI FOUNDATION · VERIFIED TREASURY"
        title={translate(locale, 'wellspring.title')}
        subtitle={translate(locale, 'wellspring.subtitle')}
        variant="aqua"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <AddressPill
            address={LOFI_FOUNDATION_TREASURY}
            label="0xb1a9…69c"
            explorerUrl={`https://suiscan.xyz/mainnet/account/${LOFI_FOUNDATION_TREASURY}`}
          />
          <button
            type="button"
            onClick={() => void handleCheckLiveTreasury()}
            className="rounded-full border border-[#38BDF8]/35 px-2 py-1 text-[9px] font-semibold text-[#38BDF8]"
          >
            Live Balance
          </button>
          <button
            type="button"
            onClick={() => {
              setShowCutaway(!showCutaway);
              acousticDirector.playWaterDrop();
            }}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#2DD4BF]/40 bg-[#2DD4BF]/12 px-3 py-1 text-[11px] font-medium text-[#2DD4BF]"
          >
            <Sun className="h-3.5 w-3.5" />
            {showCutaway ? 'Earth Globe' : 'Solar Cutaway'}
          </button>
        </div>
        {liveTreasurySui && <p className="tabular-mono mb-2 text-[9px] text-[#2DD4BF]">{liveTreasurySui}</p>}

        <div className="grid grid-cols-3 gap-2">
          <TelemetryMetric label="Raised" value={`$${(FOUNDATION_BENCHMARKS.totalRaisedUsd / 1000).toFixed(0)}K+`} accent="aqua" />
          <TelemetryMetric label="Lives" value={`${(FOUNDATION_BENCHMARKS.livesImpacted / 1000).toFixed(0)}K+`} accent="ice" />
          <TelemetryMetric label="Session L" value={cumulativeLiters.toLocaleString()} accent="gold" />
        </div>

        {/* UTC Solar Terminator Control */}
        <div className="mt-3">
          <div className="mb-1 flex justify-between text-[10px]">
            <span className="text-[#7B95B5]">UTC Solar Time</span>
            <span className="tabular-mono text-[#F59E0B]">{String(solarHourUtc).padStart(2, '0')}:00 UTC</span>
          </div>
          <input
            type="range"
            min={0}
            max={23}
            value={solarHourUtc}
            onChange={(e) => setSolarHourUtc(Number(e.target.value))}
            className="w-full accent-[#F59E0B]"
            aria-label="UTC solar terminator hour"
          />
        </div>

        {showCutaway ? (
          <div className="mt-3 space-y-2 rounded-xl border border-[#2DD4BF]/25 bg-[#05090F]/65 p-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#2DD4BF]">
              7-Stage Solar Hub Inspector
            </p>
            <div className="flex flex-wrap gap-1">
              {SOLAR_STAGES.map((st, idx) => (
                <button
                  key={st.label}
                  type="button"
                  onClick={() => {
                    setSolarStageIndex(idx);
                    acousticDirector.playUiClick('soft');
                  }}
                  className={`rounded-lg px-2 py-1 text-[10px] font-medium ${
                    idx === solarStageIndex
                      ? 'bg-[#F59E0B] text-[#05090F]'
                      : 'border border-[#BADCFF]/15 text-[#7B95B5] hover:text-[#EDF4FC]'
                  }`}
                >
                  {idx + 1}. {st.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] leading-relaxed text-[#EDF4FC]">{activeStage.info}</p>
          </div>
        ) : (
          <>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {FOUNDATION_SITES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedSiteId(s.id)}
                  className={`rounded-full px-2.5 py-1 text-[10px] font-medium transition ${
                    s.id === site.id
                      ? 'bg-[#2DD4BF] text-[#05090F]'
                      : 'border border-[#BADCFF]/15 bg-[#05090F]/50 text-[#7B95B5] hover:text-[#EDF4FC]'
                  }`}
                >
                  {s.country}
                </button>
              ))}
            </div>
            <div className="mt-2.5 rounded-xl border border-[#2DD4BF]/20 bg-[#05090F]/55 p-3">
              <p className="text-xs font-semibold text-[#EDF4FC]">{site.country} — {site.region}</p>
              <p className="mt-1 text-[11px] leading-relaxed text-[#7B95B5]">{site.summary}</p>
              <div className="tabular-mono mt-2 flex gap-4 text-[10px] text-[#2DD4BF]">
                <span>{site.dailyLiters.toLocaleString()} L/day</span>
                <span>{site.residentsServed.toLocaleString()} residents</span>
                <span>{site.facilities} site(s)</span>
              </div>
            </div>
          </>
        )}
      </FrostPanel>

      <FrostPanel eyebrow="IMPACT CALCULATOR & LIVE DONOR WALL" title={translate(locale, 'wellspring.impactCalc')}>
        <div className="mb-1 flex justify-between text-xs">
          <span className="text-[#7B95B5]">Contribution (SUI)</span>
          <span className="tabular-mono font-semibold text-[#2DD4BF]">
            {donateSui} SUI ≈ {liters.toLocaleString()} L
          </span>
        </div>
        <input
          type="range"
          min={1}
          max={250}
          value={donateSui}
          aria-label="Clean-water donation contribution in SUI"
          onChange={(e) => setDonateSui(Number(e.target.value))}
          className="w-full accent-[#2DD4BF]"
        />
        <div className="mt-2.5 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={dryRunning}
            onClick={() => void handleTestnetDryRun()}
            className="flex-1 rounded-xl border border-[#38BDF8]/40 bg-[#38BDF8]/10 px-3 py-2 text-xs font-semibold text-[#38BDF8] disabled:opacity-50"
          >
            {dryRunning ? 'Simulating…' : 'Dry-Run Real Testnet Tx'}
          </button>
          <button
            type="button"
            onClick={handleFireDonationAndCert}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#2DD4BF] px-4 py-2 text-xs font-semibold text-[#05090F]"
          >
            <Droplets className="h-4 w-4" />
            Pin &amp; SVG Cert (Sandbox)
          </button>
        </div>
        {dryRunNote && <p className="tabular-mono mt-2 text-[10px] leading-snug text-[#2DD4BF]">{dryRunNote}</p>}

        <div className="mt-3 max-h-24 space-y-1 overflow-y-auto border-t border-[#BADCFF]/10 pt-2">
          {donations.slice(0, 4).map((d) => (
            <div key={d.id} className="tabular-mono flex items-center justify-between text-[10px]">
              <span className="text-[#EDF4FC]">{d.donorLabel}</span>
              <span className="text-[#2DD4BF]">+{d.litersFunded.toLocaleString()} L ({d.source === 'dust_forge_split' ? 'Dust' : 'Direct'})</span>
            </div>
          ))}
        </div>
      </FrostPanel>
    </div>
  );
};
