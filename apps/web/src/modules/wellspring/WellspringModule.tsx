import React from 'react';
import { Droplets, Sun } from 'lucide-react';
import { FOUNDATION_BENCHMARKS, FOUNDATION_SITES, LOFI_FOUNDATION_TREASURY } from '@lofi-citadel/shared-types';
import { FrostPanel, TelemetryMetric, AddressPill } from '../../design-system';
import { ArcticImagePlate } from '../../components/ArcticImagePlate';
import { translate } from '../../i18n';
import { acousticDirector } from '../../engine';
import {
  buildSuiDonationTx,
  dryRunSuiTransaction,
} from '../../lib/suiTxBuilder';
import {
  buildDirectWaterDonationPtb,
  estimateWaterLitersFromLivePrices,
  fetchLiveFoundationLedger,
  type FoundationLiveSnapshot,
} from '../../lib/waterDonationLive';
import { fetchDexScreenerTokenDirect, fetchFoundationDirect, fetchLiveSuiUsdPrice } from '../../lib/liveDataClient';
import { LOFI_COIN_TYPE } from '@lofi-citadel/shared-types';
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
  const [donateCoin, setDonateCoin] = React.useState<'SUI' | 'LOFI' | 'USDC'>('SUI');
  const [liveSuiUsd, setLiveSuiUsd] = React.useState<number>(0);
  const [liveLofiUsd, setLiveLofiUsd] = React.useState<number>(0);
  const [priceLoading, setPriceLoading] = React.useState(true);
  const [liveTreasurySui, setLiveTreasurySui] = React.useState<string | null>(null);
  const [liveLedger, setLiveLedger] = React.useState<FoundationLiveSnapshot | null>(null);
  const [ledgerLoading, setLedgerLoading] = React.useState(true);
  const [dryRunNote, setDryRunNote] = React.useState<string | null>(null);
  const [dryRunning, setDryRunning] = React.useState(false);
  const networkMode = useCitadelStore((s) => s.networkMode);
  const walletAddress = useCitadelStore((s) => s.walletAddress);
  const openTxProposal = useCitadelStore((s) => s.openTxProposal);
  const site = FOUNDATION_SITES.find((s) => s.id === selectedSiteId) ?? FOUNDATION_SITES[0]!;
  const liters = estimateWaterLitersFromLivePrices(donateCoin, donateSui, {
    suiUsd: liveSuiUsd,
    lofiUsd: liveLofiUsd,
  });
  const activeStage = SOLAR_STAGES[solarStageIndex] ?? SOLAR_STAGES[0]!;

  React.useEffect(() => {
    let alive = true;
    const net = networkMode === 'testnet' ? 'testnet' : 'mainnet';
    setPriceLoading(true);
    setLedgerLoading(true);
    void Promise.all([
      fetchLiveSuiUsdPrice(),
      fetchDexScreenerTokenDirect(LOFI_COIN_TYPE),
    ])
      .then(([suiPx, lofiInfo]) => {
        if (!alive) return;
        const suiUsd = suiPx.live && suiPx.price > 0 ? suiPx.price : 0;
        const lofiUsd = lofiInfo?.found && lofiInfo.priceUsd > 0 ? lofiInfo.priceUsd : 0;
        if (suiUsd > 0) setLiveSuiUsd(suiUsd);
        if (lofiUsd > 0) setLiveLofiUsd(lofiUsd);
        setPriceLoading(false);
        return fetchLiveFoundationLedger(net, 10, { suiUsd, lofiUsd }).then((snap) => {
          if (alive) setLiveLedger(snap);
        });
      })
      .catch(() => {})
      .finally(() => {
        if (alive) {
          setPriceLoading(false);
          setLedgerLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [networkMode]);

  const handleCheckLiveTreasury = async () => {
    const net = networkMode === 'testnet' ? 'testnet' : 'mainnet';
    const [direct, suiPrice] = await Promise.all([
      fetchFoundationDirect(net),
      fetchLiveSuiUsdPrice(),
    ]);
    if (direct.live && direct.summary) {
      const usdPart =
        suiPrice.live && suiPrice.price > 0
          ? `~$${(direct.summary.suiBalance * suiPrice.price).toFixed(2)} USD · `
          : '';
      setLiveTreasurySui(`${direct.summary.suiBalance.toFixed(2)} SUI (${usdPart}${direct.summary.totalSampledTxs} recent txs · ${direct.dataOrigin})`);
      pushToast({ tone: 'success', title: `LIVE Treasury (${net})`, message: `${direct.summary.suiBalance.toFixed(2)} SUI read via Sui GraphQL.` });
      return;
    }
    const res = await fetchLiveFoundation(net);
    if (res?.live && res.summary) {
      setLiveTreasurySui(`${res.summary.suiBalance.toFixed(2)} SUI (${res.summary.totalSampledTxs} recent txs · ${res.dataOrigin})`);
      pushToast({ tone: 'success', title: `Live Treasury (${net})`, message: `${res.summary.suiBalance.toFixed(2)} SUI verified read-only.` });
    } else {
      setLiveTreasurySui('Sui GraphQL unreachable — live balance unavailable right now.');
    }
  };

  const handleTestnetDryRun = async () => {
    setDryRunning(true);
    const probeSui = 0.1;
    const senderNote = walletAddress ? 'connected wallet' : 'public Testnet probe sender (no wallet connected)';
    setDryRunNote(`Simulating Testnet probe (${probeSui} SUI) using ${senderNote}…`);
    try {
      const sender = walletAddress ?? '0xf33a75cc150c87efdfb0c17c1df5ccc1c0f16c5024b59be2bdf242284b3ba8ff';
      const mist = BigInt(Math.round(probeSui * 1e9));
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
        setDryRunNote(`DRY-RUN PASS (Testnet 0.10 SUI probe) · compGas=${sim.gasComputationMist} MIST · storage=${sim.gasStorageMist} MIST · changes=${sim.balanceChanges.length}`);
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
      <rect width="960" height="540" fill="#0d0e10"/>
      <rect x="28" y="28" width="904" height="484" rx="8" fill="#131518" stroke="#262a2f" stroke-width="2"/>
      <text x="72" y="106" fill="#d49a3a" font-family="monospace" font-size="16" letter-spacing="3">LOFI FOUNDATION · CLEAN WATER ESTIMATE CERTIFICATE</text>
      <text x="72" y="182" fill="#f0f1ed" font-family="sans-serif" font-size="48" font-weight="700">${escapeXml(liters.toLocaleString())} Liters</text>
      <text x="72" y="232" fill="#a0a6ad" font-family="sans-serif" font-size="22">${escapeXml(site.country)} — ${escapeXml(site.region)}</text>
      <text x="72" y="302" fill="#6ea8e0" font-family="monospace" font-size="18">Contribution: ${donateSui} ${escapeXml(donateCoin)}  ·  Treasury: ${LOFI_FOUNDATION_TREASURY.slice(0, 14)}…69c</text>
      <text x="72" y="346" fill="#a0a6ad" font-family="monospace" font-size="14">Timestamp: ${new Date().toISOString()}</text>
      <text x="72" y="454" fill="#d49a3a" font-family="monospace" font-size="15">ESTIMATE ONLY — NOT AN ON-CHAIN RECEIPT</text>
    </svg>`;
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lofi-water-cert-${site.id}-${donateSui}${donateCoin.toLowerCase()}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFireDonationAndCert = () => {
    if (liters <= 0) {
      pushToast({
        tone: 'warning',
        title: 'Live Price Needed',
        message: 'Wait for a live token price before generating an estimate certificate.',
      });
      return;
    }
    const suiEquivalent =
      donateCoin === 'SUI'
        ? donateSui
        : donateCoin === 'USDC' && liveSuiUsd > 0
          ? donateSui / liveSuiUsd
          : donateCoin === 'LOFI' && liveSuiUsd > 0 && liveLofiUsd > 0
            ? (donateSui * liveLofiUsd) / liveSuiUsd
            : 0;
    recordDonation({
      siteId: site.id,
      amountSui: Number(suiEquivalent.toFixed(4)),
      litersFunded: liters,
      source: 'direct',
      donorLabel: 'anonymous-donor',
    });
    const blobId = `wat_${site.id.replace('-', '')}_${Date.now().toString(36)}`;
    pinArtifact({
      blobId,
      title: `${liters.toLocaleString()} L Water Cert (${site.country})`,
      kind: 'certificate',
      entropyScore: 0.61,
    });
    downloadCertificateSvg();
    pushToast({
      tone: 'success',
      title: 'Estimate Certificate Downloaded',
      message: `${donateSui} ${donateCoin} estimate for ${site.country} (~${liters.toLocaleString()} L) — not an on-chain receipt.`,
    });
  };

  return (
    <div className="pointer-events-auto flex w-full max-w-full flex-col gap-3 pr-0.5 sm:pr-1">
      <FrostPanel
        eyebrow="LOFI FOUNDATION · PUBLIC TREASURY"
        title={translate(locale, 'wellspring.title')}
        subtitle={translate(locale, 'wellspring.subtitle')}
        variant="aqua"
      >
        <div className="mb-6">
          <ArcticImagePlate
            src="/arctic/glacier_ridge_dusk.webp"
            alt="Arctic glacier freshwater basin in twilight"
            caption="Solar water wells funded across 5 regions — public treasury receipts on Sui."
            meta="5 ACTIVE REGIONS"
            aspectClass="aspect-[16/9]"
            priority
            className="max-w-xl"
          />
        </div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <AddressPill
            address={LOFI_FOUNDATION_TREASURY}
            label="0xb1a9…69c"
            explorerUrl={`https://suiscan.xyz/mainnet/account/${LOFI_FOUNDATION_TREASURY}`}
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCheckLiveTreasury()}
              className="btn-secondary rounded-[4px] px-2.5 py-1 text-[10px] font-medium"
            >
              Live Balance
            </button>
            <button
              type="button"
              onClick={() => {
                setShowCutaway(!showCutaway);
                acousticDirector.playWaterDrop();
              }}
              className="btn-secondary inline-flex items-center gap-1.5 rounded-[4px] px-2.5 py-1 text-[11px] font-medium"
            >
              <Sun className="h-3.5 w-3.5" style={{ color: 'var(--warn)' }} />
              {showCutaway ? 'Earth Globe' : 'Solar Cutaway'}
            </button>
          </div>
        </div>
        {liveTreasurySui && <p className="tabular-mono mb-2 text-[10px]" style={{ color: 'var(--ok)' }}>{liveTreasurySui}</p>}

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <TelemetryMetric label="Raised (Reported)" value={`$${(FOUNDATION_BENCHMARKS.totalRaisedUsd / 1000).toFixed(0)}K+`} accent="aqua" caption="Historical milestone" />
          <TelemetryMetric label="Lives (Reported)" value={`${(FOUNDATION_BENCHMARKS.livesImpacted / 1000).toFixed(0)}K+`} accent="ice" caption="Historical milestone" />
          <div className="col-span-2 sm:col-span-1">
            <TelemetryMetric
              label="Treasury (Live SUI)"
              value={
                liveLedger && Number.isFinite(Number(liveLedger.suiBalance))
                  ? `${Number(liveLedger.suiBalance).toLocaleString(undefined, { maximumFractionDigits: 2 })} SUI`
                  : ledgerLoading
                    ? 'Loading…'
                    : 'Unavailable'
              }
              accent="gold"
              caption={
                liveLedger && Number.isFinite(Number(liveLedger.usdcBalance))
                  ? `+$${Number(liveLedger.usdcBalance).toFixed(2)} USDC · ex. wWAL`
                  : undefined
              }
            />
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-3 text-[10px]" style={{ color: 'var(--text-muted)' }}>
          <a href="https://www.lofifoundation.com/project" target="_blank" rel="noopener noreferrer" className="hover:underline" style={{ color: 'var(--accent)' }}>
            Official project sites (Umerkot, Kharan, Jacobabad, Puerto Rico) ↗
          </a>
          <a href="https://donate.lofifoundation.com" target="_blank" rel="noopener noreferrer" className="hover:underline" style={{ color: 'var(--accent)' }}>
            Live impact dashboard ↗
          </a>
        </div>

        {/* UTC Solar Terminator Control */}
        <div className="mt-3">
          <div className="mb-1 flex justify-between text-[10px]">
            <span style={{ color: 'var(--text-secondary)' }}>UTC Solar Time</span>
            <span className="tabular-mono" style={{ color: 'var(--warn)' }}>{String(solarHourUtc).padStart(2, '0')}:00 UTC</span>
          </div>
          <input
            type="range"
            min={0}
            max={23}
            value={solarHourUtc}
            onChange={(e) => setSolarHourUtc(Number(e.target.value))}
            className="w-full"
            style={{ accentColor: 'var(--warn)' }}
            aria-label="UTC solar terminator hour"
          />
        </div>

        {showCutaway ? (
          <div className="mt-3 space-y-2 rounded-[4px] border p-3" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
            <p className="text-[10px] font-medium uppercase tracking-[0.12em]" style={{ color: 'var(--text-muted)' }}>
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
                  className={idx === solarStageIndex ? 'btn-primary rounded-[4px] px-2 py-1 text-[10px] font-medium' : 'btn-secondary rounded-[4px] px-2 py-1 text-[10px]'}
                >
                  {idx + 1}. {st.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-primary)' }}>{activeStage.info}</p>
          </div>
        ) : (
          <>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {FOUNDATION_SITES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedSiteId(s.id)}
                  className={s.id === site.id ? 'btn-primary rounded-[4px] px-2.5 py-1 text-[10px] font-medium' : 'btn-secondary rounded-[4px] px-2.5 py-1 text-[10px]'}
                >
                  {s.country}
                </button>
              ))}
            </div>
            <div className="mt-2.5 rounded-[4px] border p-3" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
              <p className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>{site.country} — {site.region}</p>
              <p className="mt-1 text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{site.summary}</p>
              <div className="tabular-mono mt-2 flex gap-4 text-[10px]" style={{ color: 'var(--ok)' }}>
                <span>{site.dailyLiters.toLocaleString()} L/day</span>
                <span>{site.residentsServed.toLocaleString()} residents</span>
                <span>{site.facilities} site(s)</span>
              </div>
            </div>
          </>
        )}
      </FrostPanel>

      <FrostPanel eyebrow="IMPACT CALCULATOR &amp; RECEIPTS" title={translate(locale, 'wellspring.impactCalc')}>
        <div className="mb-1 flex justify-between text-xs">
          <span style={{ color: 'var(--text-secondary)' }}>Contribution ({donateCoin})</span>
          <span className="tabular-mono font-medium" style={{ color: 'var(--ok)' }}>
            {donateSui} {donateCoin} ≈ {liters > 0 ? `${liters.toLocaleString()} L` : priceLoading ? 'loading live price…' : 'price unavailable'}
            {donateCoin === 'SUI' && liveSuiUsd > 0 ? ` ($${(donateSui * liveSuiUsd).toFixed(2)})` : ''}
            {donateCoin === 'LOFI' && liveLofiUsd > 0 ? ` ($${(donateSui * liveLofiUsd).toFixed(2)})` : ''}
            {donateCoin === 'USDC' ? ` ($${donateSui.toFixed(2)})` : ''}
          </span>
        </div>
        <input
          type="range"
          min={1}
          max={250}
          value={donateSui}
          aria-label={`Clean-water contribution amount in ${donateCoin}`}
          onChange={(e) => setDonateSui(Number(e.target.value))}
          className="w-full"
          style={{ accentColor: 'var(--ok)' }}
        />
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <select
            value={donateCoin}
            onChange={(e) => setDonateCoin(e.target.value as 'SUI' | 'LOFI' | 'USDC')}
            className="h-9 rounded-[4px] px-2.5 text-xs"
            style={{ background: 'var(--bg)', border: '1px solid var(--line)', color: 'var(--text-primary)' }}
            aria-label="Donation token"
          >
            <option value="SUI">SUI</option>
            <option value="LOFI">LOFI</option>
            <option value="USDC">USDC</option>
          </select>
          <button
            type="button"
            onClick={() => {
              const targetNet = networkMode === 'testnet' ? 'testnet' : 'mainnet';
              openTxProposal({
                id: `donate_${Date.now()}`,
                title: `Donate ${donateSui} ${donateCoin} to Clean Water`,
                subtitle: `Direct non-custodial transfer to LOFI_FOUNDATION_TREASURY (${site.country})`,
                kind: 'water_donate',
                network: targetNet,
                expectedRecipient: LOFI_FOUNDATION_TREASURY,
                actualRecipient: LOFI_FOUNDATION_TREASURY,
                metadataSummary: {
                  Amount: `${donateSui} ${donateCoin}`,
                  Site: `${site.region}, ${site.country}`,
                  EstLiters: liters > 0 ? `${liters.toLocaleString()} L` : 'Unavailable (no live price)',
                },
                buildTx: async (senderAddress) => {
                  const built = await buildDirectWaterDonationPtb(
                    {
                      senderAddress,
                      amountUi: donateSui,
                      coinSymbol: donateCoin,
                      siteId: site.id,
                      livePrices: { suiUsd: liveSuiUsd, lofiUsd: liveLofiUsd },
                    },
                    targetNet,
                  );
                  return built.tx;
                },
                onConfirmed: () => {
                  void fetchLiveFoundationLedger(targetNet, 10, { suiUsd: liveSuiUsd, lofiUsd: liveLofiUsd }).then(setLiveLedger);
                },
              });
            }}
            className="btn-primary inline-flex flex-1 items-center justify-center gap-1.5 rounded-[4px] px-4 py-2 text-xs font-medium"
          >
            <Droplets className="h-4 w-4" />
            Simulate &amp; Sign Donation
          </button>
          <button
            type="button"
            disabled={dryRunning}
            onClick={() => void handleTestnetDryRun()}
            className="btn-secondary rounded-[4px] px-3 py-2 text-xs font-medium disabled:opacity-50"
          >
            {dryRunning ? 'Simulating…' : 'Testnet Probe'}
          </button>
          <button
            type="button"
            onClick={handleFireDonationAndCert}
            className="btn-secondary rounded-[4px] px-3 py-2 text-xs font-medium"
          >
            Estimate Cert
          </button>
        </div>
        {dryRunNote && <p className="tabular-mono mt-2 text-[10px] leading-snug" style={{ color: 'var(--ok)' }}>{dryRunNote}</p>}

        {/* Live On-Chain Verified Incoming Treasury Ledger */}
        {liveLedger && liveLedger.recentDonations.length > 0 && (
          <div className="mt-3 space-y-1 border-t pt-2.5" style={{ borderColor: 'var(--line)' }}>
            <div className="flex items-center justify-between text-[10px]">
              <span className="uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                Verified {liveLedger.network} Treasury Receipts ({Number.isFinite(Number(liveLedger.suiBalance)) ? `${Number(liveLedger.suiBalance).toLocaleString(undefined, { maximumFractionDigits: 2 })} SUI` : liveLedger.suiBalance})
              </span>
              <span className="tabular-mono" style={{ color: 'var(--ok)' }}>{liveLedger.dataOrigin}</span>
            </div>
            <div className="max-h-28 space-y-1 overflow-y-auto">
              {liveLedger.recentDonations.slice(0, 5).map((r) => (
                <a
                  key={`${r.digest}-${r.coinSymbol}`}
                  href={r.explorerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tabular-mono flex items-center justify-between text-[10px] hover:underline"
                >
                  <span style={{ color: 'var(--text-secondary)' }}>{r.sender.slice(0, 8)}…{r.sender.slice(-4)}</span>
                  <span style={{ color: 'var(--ok)' }}>{r.formattedAmount} (~{r.estimatedLiters.toLocaleString()} L) ↗</span>
                </a>
              ))}
            </div>
          </div>
        )}

        <div className="mt-3 max-h-24 space-y-1 overflow-y-auto border-t pt-2" style={{ borderColor: 'var(--line)' }}>
          {donations.length === 0 ? (
            <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
              No local session donations yet — live on-chain receipts appear above directly from Sui GraphQL (cumulative session: {cumulativeLiters.toLocaleString()} L).
            </p>
          ) : (
            donations.slice(0, 4).map((d) => (
              <div key={d.id} className="tabular-mono flex items-center justify-between text-[10px]">
                <span style={{ color: 'var(--text-primary)' }}>{d.donorLabel}</span>
                <span style={{ color: 'var(--ok)' }}>+{d.litersFunded.toLocaleString()} L ({d.source === 'dust_forge_split' ? 'Dust' : 'Direct'})</span>
              </div>
            ))
          )}
        </div>
      </FrostPanel>
    </div>
  );
};
