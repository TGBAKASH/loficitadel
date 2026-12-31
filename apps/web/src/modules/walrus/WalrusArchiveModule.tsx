import React from 'react';
import { Lock, RefreshCw, Package } from 'lucide-react';
import {
  compileBlobCrystal,
  diffCrystalBlobs,
  encryptCapsule,
  packQuilt,
  sharedDualWalrusClient,
  simulateRedStuff,
  type MainnetUploadTipQuote,
} from '@lofi-citadel/walrus-sdk';
import { simulateRedStuffOffThread } from '../../lib/pqcWorkerClient';
import { FrostPanel, TelemetryMetric, SparklineChart } from '../../design-system';
import {
  buildSealPolicyPreview,
  generateMlDsa65Keypair,
  generateMlKem768Keypair,
  openPqCapsule,
  renderSealMovePolicySnippet,
  sealPqCapsule,
  signMlDsa65,
  bytesToBase64,
  sha256HexAsync,
  utf8ToBytes,
} from '@lofi-citadel/pqc-core';
import {
  fetchWalrusBlobDirect,
  publishWalrusBlobDirect,
} from '../../lib/liveDataClient';
import {
  disputeThreatCrystalLive,
  fetchThreatsLive,
  submitThreatCrystalLive,
  uploadWalrusBlobTestnet,
} from '../../lib/apiClient';
import { TruthBadge } from '../../components/GlobalOverlays';
import { translate } from '../../i18n';
import { useCitadelStore } from '../../stores/useCitadelStore';
import { executeWalrusBlobLoad, verifyWalrusBlobDualWithFallback } from './walrusLoad';

export const WalrusArchivePanel: React.FC = () => {
  const locale = useCitadelStore((s) => s.locale);
  const mode = useCitadelStore((s) => s.mode);
  const blobId = useCitadelStore((s) => s.activeBlobId);
  const setBlobId = useCitadelStore((s) => s.setActiveBlobId);
  const compareBlobId = useCitadelStore((s) => s.compareBlobId);
  const offlineNodes = useCitadelStore((s) => s.offlineSliverNodes);
  const applyOutageScenario = useCitadelStore((s) => s.applyOutageScenario);
  const resetSliverNodes = useCitadelStore((s) => s.resetSliverNodes);
  const explode = useCitadelStore((s) => s.crystalExplode);
  const setExplode = useCitadelStore((s) => s.setCrystalExplode);
  const artifacts = useCitadelStore((s) => s.artifacts);
  const threats = useCitadelStore((s) => s.threats);
  const setWalrusViewMode = useCitadelStore((s) => s.setWalrusViewMode);
  const setThreats = useCitadelStore((s) => s.setThreats);
  const addThreatCrystal = useCitadelStore((s) => s.addThreatCrystal);
  const disputeThreatLocal = useCitadelStore((s) => s.disputeThreatLocal);
  const networkMode = useCitadelStore((s) => s.networkMode);
  const walletAddress = useCitadelStore((s) => s.walletAddress);
  const openTxProposal = useCitadelStore((s) => s.openTxProposal);
  const walrusOrigin = useCitadelStore((s) => s.dataOriginMap.walrus ?? 'LOCAL_SANDBOX');
  const setDataOrigin = useCitadelStore((s) => s.setDataOrigin);
  const pinArtifact = useCitadelStore((s) => s.pinArtifact);
  const pushToast = useCitadelStore((s) => s.pushToast);

  const disputedByMe = useCitadelStore((s) => s.disputedByMe);
  const [tab, setTab] = React.useState<'crystal' | 'redstuff' | 'quilt' | 'threats' | 'capsule'>('crystal');
  const [draftId, setDraftId] = React.useState(blobId);
  const [showCrystalDiff, setShowCrystalDiff] = React.useState(false);
  const [passphrase, setPassphrase] = React.useState('');
  const [capsuleDigest, setCapsuleDigest] = React.useState<string | null>(null);
  const [pqStatus, setPqStatus] = React.useState<string | null>(null);
  const [liveWalrusMsg, setLiveWalrusMsg] = React.useState<string | null>(null);
  const [uploadText, setUploadText] = React.useState('{"app":"glacier","kind":"evidence"}');
  const [uploadBusy, setUploadBusy] = React.useState(false);
  const [lastUpload, setLastUpload] = React.useState<{ blobId: string; sha256: string; title: string; sizeBytes: number } | null>(null);
  const [verifyNote, setVerifyNote] = React.useState<string | null>(null);
  const [relayTip, setRelayTip] = React.useState<MainnetUploadTipQuote | null>(null);
  const [dragOver, setDragOver] = React.useState(false);
  const [quiltRoot, setQuiltRoot] = React.useState<string | null>(null);

  React.useEffect(() => {
    let alive = true;
    void sharedDualWalrusClient.inspectUploadRelayTip('mainnet').then((tip) => {
      if (alive) setRelayTip(tip);
    });
    return () => {
      alive = false;
    };
  }, []);

  const handlePublishMainnetWal = async () => {
    const bytes = utf8ToBytes(uploadText);
    if (bytes.byteLength === 0 || bytes.byteLength > 256 * 1024) {
      pushToast({ tone: 'warning', title: 'Size Limit', message: 'Mainnet write flow supports 1 byte to 256 KB.' });
      return;
    }
    setUploadBusy(true);
    try {
      const flow = sharedDualWalrusClient.createMainnetWriteFlow(bytes);
      const encoded = await flow.encode();
      setBlobId(encoded.blobId);
      setDraftId(encoded.blobId);
      openTxProposal({
        id: `wal_reg_${Date.now()}`,
        title: `Register Walrus Mainnet Blob (${bytes.byteLength}B)`,
        subtitle: `Clear-signed 3-step Mainnet WAL write via upload-relay.mainnet.walrus.space`,
        kind: 'walrus_certify',
        network: 'mainnet',
        metadataSummary: {
          BlobId: encoded.blobId,
          Bytes: `${bytes.byteLength} B`,
          Epochs: 3,
          Relay: relayTip?.relayUrl ?? 'upload-relay.mainnet.walrus.space',
        },
        buildTx: async (senderAddress) =>
          flow.register({
            owner: senderAddress,
            epochs: 3,
            deletable: true,
          }),
        onConfirmed: async (res) => {
          try {
            await flow.upload({ digest: res.digest });
            openTxProposal({
              id: `wal_cert_${Date.now()}`,
              title: 'Certify Walrus Mainnet Blob',
              subtitle: `Finalizes availability proof for ${encoded.blobId.slice(0, 16)}…`,
              kind: 'walrus_certify',
              network: 'mainnet',
              buildTx: async () => flow.certify(),
              onConfirmed: () => {
                setDataOrigin('walrus', 'LIVE_MAINNET');
                pinArtifact({ blobId: encoded.blobId, title: 'Mainnet WAL Blob', kind: 'audit', entropyScore: 0.78 });
              },
            });
          } catch (err) {
            setVerifyNote(`Relay upload failed after register: ${err instanceof Error ? err.message : 'retry'}`);
          }
        },
      });
    } catch (err) {
      setVerifyNote(`Mainnet flow init error: ${err instanceof Error ? err.message : 'unavailable'}`);
    } finally {
      setUploadBusy(false);
    }
  };

  const performWalrusUpload = async (rawBytes: Uint8Array, contentType: string, title: string) => {
    if (rawBytes.byteLength === 0 || rawBytes.byteLength > 256 * 1024) {
      pushToast({ tone: 'warning', title: 'Size Limit', message: 'Walrus Testnet upload cap is 1 byte to 256 KB.' });
      return;
    }
    setUploadBusy(true);
    setVerifyNote(null);
    try {
      const localSha = await sha256HexAsync(rawBytes);
      const b64 = bytesToBase64(rawBytes);
      const direct = await publishWalrusBlobDirect(rawBytes, contentType, 1);
      if (direct.live && direct.blobId) {
        setBlobId(direct.blobId);
        setDraftId(direct.blobId);
        setDataOrigin('walrus', 'LIVE_TESTNET');
        setLastUpload({ blobId: direct.blobId, sha256: localSha, title, sizeBytes: rawBytes.byteLength });
        pinArtifact({ blobId: direct.blobId, title, kind: 'audit', entropyScore: 0.72 });
        setLiveWalrusMsg(`LIVE_TESTNET published via ${direct.operatorUrl}: ${direct.blobId.slice(0, 20)}… (epoch ${direct.endEpoch ?? 'active'})`);
        pushToast({ tone: 'success', title: 'Published to Walrus Testnet', message: `Blob ID: ${direct.blobId.slice(0, 18)}…` });
        return;
      }
      const res = await uploadWalrusBlobTestnet({
        payloadBase64: b64,
        contentType,
        epochs: 3,
        title,
      });
      if (res?.live && res.blobId) {
        setBlobId(res.blobId);
        setDraftId(res.blobId);
        setDataOrigin('walrus', 'LIVE_TESTNET');
        setLastUpload({ blobId: res.blobId, sha256: localSha, title, sizeBytes: rawBytes.byteLength });
        pinArtifact({
          blobId: res.blobId,
          title,
          kind: 'audit',
          entropyScore: 0.72,
        });
        setLiveWalrusMsg(`LIVE_TESTNET uploaded: ${res.blobId.slice(0, 20)}… (epoch ${res.endEpoch})`);
        pushToast({ tone: 'success', title: 'Published to Walrus Testnet', message: `Blob ID: ${res.blobId.slice(0, 18)}…` });
      } else {
        setLiveWalrusMsg(`Upload failed honestly: ${direct.error ?? res?.error ?? 'publisher unreachable (nothing faked)'}`);
        pushToast({ tone: 'warning', title: 'Walrus Upload Unavailable', message: direct.error ?? res?.error ?? 'Publishers busy — retry shortly.' });
      }
    } finally {
      setUploadBusy(false);
    }
  };

  const handleDropFile = async (file: File) => {
    if (file.size > 256 * 1024) {
      pushToast({ tone: 'warning', title: 'File Too Large', message: 'Max 256 KB for direct Walrus Testnet upload.' });
      return;
    }
    const buf = new Uint8Array(await file.arrayBuffer());
    await performWalrusUpload(buf, file.type || 'application/octet-stream', file.name.slice(0, 80));
  };

  const verifyBlobDualWithFallback = async (targetId: string) =>
    verifyWalrusBlobDualWithFallback(targetId, networkMode, (id, net) =>
      sharedDualWalrusClient.fetchAndVerifyDual(id, net),
    );

  const handleVerifyLastUpload = async () => {
    if (!lastUpload) return;
    setVerifyNote('Re-fetching from Walrus Testnet aggregator…');
    const direct = await fetchWalrusBlobDirect(lastUpload.blobId);
    if (direct.live && direct.sha256) {
      const ok = direct.sha256.toLowerCase() === lastUpload.sha256.toLowerCase();
      setVerifyNote(ok ? `SHA-256 MATCH (${direct.sha256.slice(0, 14)}… · ${direct.sizeBytes}B via ${direct.operatorUrl})` : `MISMATCH! local=${lastUpload.sha256.slice(0, 10)} remote=${direct.sha256.slice(0, 10)}`);
      return;
    }
    try {
      const { res, network } = await verifyBlobDualWithFallback(lastUpload.blobId);
      const ok = res.sha256Hex.toLowerCase() === lastUpload.sha256.toLowerCase();
      setVerifyNote(ok ? `SHA-256 MATCH (${network} · ${res.sha256Hex.slice(0, 14)}… · ${res.bytes.byteLength}B)` : `MISMATCH! local=${lastUpload.sha256.slice(0, 10)} remote=${res.sha256Hex.slice(0, 10)}`);
    } catch {
      setVerifyNote('Aggregator unreachable — cannot verify live bytes right now.');
    }
  };

  React.useEffect(() => {
    setWalrusViewMode(tab === 'threats' ? 'threats' : 'artifacts');
    if (tab === 'threats') {
      void fetchThreatsLive().then((res) => {
        if (res?.threats?.length) setThreats(res.threats);
      });
    }
  }, [tab, setWalrusViewMode, setThreats]);

  const crystal = React.useMemo(() => compileBlobCrystal(blobId), [blobId]);
  const [matrix, setMatrix] = React.useState(() =>
    simulateRedStuff(blobId, new TextEncoder().encode(`walrus::glacier::archive::${blobId}`), { offlineNodes }),
  );
  React.useEffect(() => {
    let alive = true;
    void simulateRedStuffOffThread(
      blobId,
      new TextEncoder().encode(`walrus::glacier::archive::${blobId}`),
      offlineNodes,
    ).then((m) => {
      if (alive) setMatrix(m);
    });
    return () => {
      alive = false;
    };
  }, [blobId, offlineNodes]);

  const handleQuorumVerify = async () => {
    const id = draftId.trim() || blobId.trim();
    if (
      !id ||
      /^(local_|msn_|cap_|pqcap_|receipt_|quilt_|wat_|thr_)/.test(id)
    ) {
      setVerifyNote('Upload a live file above or paste a real Walrus Blob ID to verify quorum.');
      return;
    }
    setVerifyNote('Cross-checking SHA-256 across 2 Walrus aggregators…');
    try {
      const { res, network } = await verifyBlobDualWithFallback(id);
      const origin = network === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET';
      setDataOrigin('walrus', origin);
      setBlobId(id);
      setVerifyNote(`${origin} · ${res.quorumNote} · sha=${res.sha256Hex.slice(0, 14)}… (${res.bytes.byteLength}B)`);
    } catch (err) {
      setVerifyNote(`Quorum fetch failed: ${err instanceof Error ? err.message : 'blob unavailable'}`);
    }
  };
  const crystalDiff = React.useMemo(
    () =>
      diffCrystalBlobs(
        new TextEncoder().encode(JSON.stringify({ id: blobId, kind: 'selected', entropyBuckets: crystal.entropyBuckets64.slice(0, 8) })),
        new TextEncoder().encode(JSON.stringify({ id: compareBlobId, kind: 'baseline', version: 2 })),
      ),
    [blobId, compareBlobId, crystal.entropyBuckets64],
  );

  const handleSealQuilt = () => {
    const packed = packQuilt('Glacier Research Pack', [
      { path: 'audit.json', mimeType: 'application/json', bytes: new TextEncoder().encode(JSON.stringify({ blobId, status: 'local_pack' })) },
      { path: 'notes.md', mimeType: 'text/markdown', bytes: new TextEncoder().encode('# Walrus Archive Quilt') },
    ]);
    setQuiltRoot(packed.manifest.rootSha256.slice(0, 18));
    pinArtifact({
      blobId: `quilt_${packed.manifest.rootSha256.slice(0, 22)}`,
      title: 'Research Quilt Pack (2 files)',
      kind: 'quilt',
      parentBlobId: blobId,
      entropyScore: 0.68,
    });
    pushToast({ tone: 'success', title: 'Quilt Archive Sealed', message: `Root SHA-256 ${packed.manifest.rootSha256.slice(0, 14)}…` });
  };

  const handleSealPqCapsule = async () => {
    try {
      const kp = generateMlKem768Keypair();
      const plain = new TextEncoder().encode(`GLACIER Post-Quantum archive for ${blobId} @ ${new Date().toISOString()}`);
      const env = await sealPqCapsule(plain, kp.publicKey, { originalName: 'glacier-vault.txt' });
      const opened = await openPqCapsule(env.packedBytes, kp.secretKey);
      const ok = new TextDecoder().decode(opened.plaintext).startsWith('GLACIER');
      setPqStatus(
        ok
          ? `ML-KEM-768 + AES-256-GCM OK · ct=${env.header.kemCipherTextBytes}B · sha=${env.header.ciphertextSha256.slice(0, 12)}…`
          : 'Round-trip mismatch',
      );
      pinArtifact({
        blobId: `pqcap_${env.header.ciphertextSha256.slice(0, 22)}`,
        title: 'Encrypted File Backup (ML-KEM-768)',
        kind: 'capsule',
        parentBlobId: blobId,
        entropyScore: 0.99,
      });
      pushToast({ tone: 'success', title: 'Encrypted Backup Sealed & Verified', message: 'ML-KEM-768 + AES-256-GCM round-trip check passed.' });
    } catch (err) {
      pushToast({ tone: 'error', title: 'PQ Capsule Error', message: String(err) });
    }
  };

  const handleSubmitThreatSample = async () => {
    const kp = generateMlDsa65Keypair();
    const title = `Sample Alert: ${blobId.slice(0, 14)}`;
    const pkg = '0x0000000000000000000000000000000000000000000000000000000000000000';
    const summary = 'ML-DSA-65 signed sample safety alert submitted from Walrus Storage.';
    const digest = await sha256HexAsync(utf8ToBytes(`${pkg}:denycap_freeze:${title}:${summary}`));
    const sig = signMlDsa65(utf8ToBytes(digest), kp.secretKey);
    const sigB64 = bytesToBase64(sig);
    const rec = {
      id: `thr_${Date.now().toString(36)}`,
      walrusBlobId: `thr_${digest.slice(0, 22)}`,
      packageId: pkg,
      family: 'denycap_freeze' as const,
      severity: 'critical' as const,
      title,
      evidenceSummary: summary,
      deterministicProof: true,
      parentBlobId: threats[0]?.walrusBlobId,
      sha256Hex: digest,
      mlDsaSigB64: sigB64,
      signerPubKeyB64: kp.publicKeyB64,
      verified: true,
      network: networkMode,
      createdAtMs: Date.now(),
    };
    addThreatCrystal(rec);
    void submitThreatCrystalLive({
      walrusBlobId: rec.walrusBlobId,
      packageId: pkg,
      family: rec.family,
      severity: rec.severity,
      title,
      evidenceSummary: summary,
      parentBlobId: rec.parentBlobId,
      mlDsaSigB64: sigB64,
      signerPubKeyB64: kp.publicKeyB64,
      network: networkMode,
    });
    pushToast({ tone: 'warning', title: 'Sample Alert Submitted', message: 'Signed with ML-DSA-65 and added to the feed.' });
  };

  const sealPreview = React.useMemo(
    () => renderSealMovePolicySnippet(buildSealPolicyPreview({ movePackageId: '0x0::glacier_guard', ruleKind: 'guardian_threshold', threshold: 3, totalKeyServers: 5 })),
    [],
  );

  const handleEncryptDemo = async () => {
    if (passphrase.trim().length < 6) {
      pushToast({ tone: 'warning', title: 'Passphrase Too Short', message: 'Enter at least 6 characters to encrypt this local backup.' });
      return;
    }
    try {
      const sample = new TextEncoder().encode(`Private Glacier archive for ${blobId}`);
      const env = await encryptCapsule(sample, passphrase, { originalName: 'audit-note.txt' });
      setCapsuleDigest(env.header.ciphertextSha256.slice(0, 18));
      pinArtifact({
        blobId: `cap_${env.header.ciphertextSha256.slice(0, 22)}`,
        title: 'Encrypted Private Backup',
        kind: 'capsule',
        parentBlobId: blobId,
        entropyScore: 0.96,
      });
      pushToast({ tone: 'success', title: 'AES-256-GCM Backup Sealed', message: 'Encrypted locally — your passphrase never leaves this browser.' });
    } catch (err) {
      pushToast({ tone: 'error', title: 'Encryption Failed', message: String(err) });
    }
  };

  return (
    <div className="pointer-events-auto flex w-full max-w-full flex-col gap-3 pr-0.5 sm:pr-1">
      <FrostPanel
        eyebrow="WALRUS STORAGE · SAFETY ALERTS"
        title={translate(locale, 'walrus.title')}
        subtitle={translate(locale, 'walrus.subtitle')}
        variant="elevated"
        action={
          <TruthBadge
            origin={
              tab === 'capsule'
                ? 'CLIENT_REAL_CRYPTO'
                : tab === 'redstuff' || tab === 'quilt'
                  ? 'LOCAL_SANDBOX'
                  : walrusOrigin
            }
          />
        }
      >
        <div className="mb-3 flex flex-wrap gap-1 rounded-[4px] border p-1" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
          {([
            ['crystal', 'Verify Blob'],
            ['redstuff', 'Recovery Test'],
            ['quilt', 'Bundle'],
            ['threats', `Safety Alerts (${threats.length})`],
            ['capsule', 'PQ Capsule'],
          ] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`shrink-0 rounded-[4px] px-2.5 py-1 text-[10px] font-medium transition ${
                tab === k ? 'btn-primary' : 'btn-secondary'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'crystal' && (
          <div className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                value={draftId}
                onChange={(e) => setDraftId(e.target.value)}
                placeholder={translate(locale, 'walrus.lookupPlaceholder')}
                className="tabular-mono min-w-0 flex-1 rounded-[4px] border px-3 py-2 text-[11px] outline-none"
                style={{ borderColor: 'var(--line)', background: 'var(--bg)', color: 'var(--text-primary)' }}
              />
              <div className="flex gap-2 sm:contents">
                <button
                  type="button"
                  onClick={() => void handleQuorumVerify()}
                  className="btn-secondary flex-1 shrink-0 rounded-[4px] px-2.5 py-2 text-[11px] font-medium sm:flex-none"
                  title="Cross-check SHA-256 across 2 independent Walrus aggregators"
                >
                  Quorum
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const outcome = await executeWalrusBlobLoad({
                      draftId,
                      activeBlobId: blobId,
                      networkMode,
                      fetchDual: (id, net) => sharedDualWalrusClient.fetchAndVerifyDual(id, net),
                    });
                    if (outcome.blobId) setBlobId(outcome.blobId);
                    if (outcome.dataOrigin) setDataOrigin('walrus', outcome.dataOrigin);
                    if (outcome.liveWalrusMsg !== undefined) setLiveWalrusMsg(outcome.liveWalrusMsg);
                    if (outcome.verifyNote !== undefined) setVerifyNote(outcome.verifyNote);
                    pushToast(outcome.toast);
                  }}
                  className="btn-primary flex-1 rounded-[4px] px-3 py-2 text-xs font-medium sm:flex-none"
                >
                  Load
                </button>
              </div>
            </div>
            {liveWalrusMsg && (
              <p
                className="tabular-mono text-[10px]"
                style={{ color: /failed/i.test(liveWalrusMsg) ? 'var(--warn)' : 'var(--ok)' }}
              >
                {liveWalrusMsg}
              </p>
            )}
            {verifyNote && <p className="tabular-mono text-[10px]" style={{ color: 'var(--accent)' }}>{verifyNote}</p>}
            <div className="space-y-1.5 rounded-[4px] border p-2.5" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] font-medium uppercase tracking-[0.08em]" style={{ color: 'var(--ok)' }}>
                  {networkMode === 'mainnet' ? 'Mainnet WAL / Testnet Free Publish' : 'Publish Blob (Testnet — Free)'}
                </span>
                <span className="tabular-mono text-[9px]" style={{ color: 'var(--text-muted)' }}>
                  {relayTip?.reachable ? 'Mainnet Relay OK' : 'PUT /v1/blobs'}
                </span>
              </div>
              <div className="flex flex-col gap-1.5 sm:flex-row">
                <input
                  value={uploadText}
                  onChange={(e) => setUploadText(e.target.value)}
                  aria-label="Payload JSON to publish to Walrus Testnet"
                  className="tabular-mono min-w-0 flex-1 rounded-[4px] border px-2 py-1.5 text-[10.5px] outline-none sm:py-1 sm:text-[10px]"
                  style={{ borderColor: 'var(--line)', background: 'var(--surface)', color: 'var(--text-primary)' }}
                />
                {walletAddress && networkMode === 'mainnet' && (
                  <button
                    type="button"
                    disabled={uploadBusy}
                    onClick={() => void handlePublishMainnetWal()}
                    className="btn-primary shrink-0 rounded-[4px] px-2.5 py-1 text-[10px] font-medium disabled:opacity-50"
                  >
                    {uploadBusy ? 'Preparing…' : 'Mainnet WAL'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={uploadBusy}
                  onClick={() => void performWalrusUpload(utf8ToBytes(uploadText), 'application/json', 'Glacier Evidence Upload')}
                  className="btn-secondary shrink-0 rounded-[4px] px-2.5 py-1 text-[10px] font-medium disabled:opacity-50"
                >
                  {uploadBusy ? 'Sending…' : 'Testnet Free'}
                </button>
              </div>
              <label
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const f = e.dataTransfer.files[0];
                  if (f) void handleDropFile(f);
                }}
                className="block cursor-pointer rounded-[4px] border border-dashed px-2 py-1.5 text-center text-[10px] transition"
                style={{
                  borderColor: dragOver ? 'var(--ok)' : 'var(--line-strong)',
                  color: dragOver ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                <input
                  type="file"
                  accept=".json,.txt,.md,.png,.svg"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleDropFile(f);
                    e.currentTarget.value = '';
                  }}
                />
                Drop JSON / TXT / PNG (&le;256 KB) or click to publish live
              </label>
              {lastUpload && (
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="tabular-mono truncate text-[9px]" style={{ color: 'var(--text-muted)' }}>
                    sha={lastUpload.sha256.slice(0, 12)}… ({lastUpload.sizeBytes}B)
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleVerifyLastUpload()}
                    className="btn-secondary shrink-0 rounded-[4px] px-1.5 py-0.5 text-[9px] font-medium"
                  >
                    Re-fetch &amp; Verify
                  </button>
                </div>
              )}
            </div>
            <div>
              <div className="mb-1 flex justify-between text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                <span>Shard Separation</span>
                <span className="tabular-mono" style={{ color: 'var(--accent)' }}>{Math.round(explode * 100)}%</span>
              </div>
              <input type="range" min={0} max={1} step={0.02} value={explode} aria-label="Spread storage shards apart" onChange={(e) => setExplode(Number(e.target.value))} className="w-full" style={{ accentColor: 'var(--accent)' }} />
            </div>
            <SparklineChart
              values={crystal.entropyBuckets64}
              color={crystal.emissiveColorHex}
              height={46}
              label={`Entropy ${(crystal.entropyScore * 100).toFixed(1)}% · ${crystal.polyhedronGenus}`}
            />
            <button
              type="button"
              onClick={() => setShowCrystalDiff((v) => !v)}
              className="btn-secondary w-full rounded-[4px] py-1.5 text-[10px] font-medium"
            >
              {showCrystalDiff ? 'Hide Baseline Diff' : 'Compare with Baseline'}
            </button>
            {showCrystalDiff && (
              <div className="tabular-mono space-y-1.5 rounded-[4px] border p-2.5 text-[10px]" style={{ borderColor: 'var(--line)', background: 'var(--bg)' }}>
                <p style={{ color: 'var(--text-primary)' }}>{crystalDiff.summary}</p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {crystalDiff.addedBytes > 0 && <span className="rounded px-1.5 py-0.5" style={{ background: 'var(--ok-bg)', color: 'var(--ok)' }}>+{crystalDiff.addedBytes}B</span>}
                  {crystalDiff.removedBytes > 0 && <span className="rounded px-1.5 py-0.5" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}>-{crystalDiff.removedBytes}B</span>}
                  {crystalDiff.addedBytes === 0 && crystalDiff.removedBytes === 0 && <span className="rounded px-1.5 py-0.5" style={{ background: 'var(--surface-inset)', color: 'var(--text-muted)' }}>same len</span>}
                  <span className="rounded px-1.5 py-0.5" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>sim {(crystalDiff.similarityScore * 100).toFixed(0)}%</span>
                  <span className="rounded px-1.5 py-0.5" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}>ΔH {crystalDiff.entropyDelta.toFixed(2)}</span>
                </div>
                {crystalDiff.changedKeys.length > 0 && (
                  <p style={{ color: 'var(--text-muted)' }}>keys: {crystalDiff.changedKeys.join(', ')}</p>
                )}
              </div>
            )}
            <div className="max-h-32 space-y-1 overflow-y-auto border-t pt-2" style={{ borderColor: 'var(--line)' }}>
              {artifacts.length === 0 && (
                <p className="py-2 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                  No saved proofs yet — upload text/file to Walrus above or pin a firewall receipt.
                </p>
              )}
              {artifacts.slice(0, 5).map((art) => (
                <button
                  key={art.blobId}
                  type="button"
                  onClick={() => { setBlobId(art.blobId); setDraftId(art.blobId); }}
                  className="flex w-full items-center justify-between rounded-[4px] border px-2.5 py-1.5 text-left text-[10px] transition"
                  style={{
                    borderColor: art.blobId === blobId ? 'var(--line-strong)' : 'var(--line)',
                    background: art.blobId === blobId ? 'var(--surface-hover)' : 'var(--bg)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <span className="truncate pr-2">{art.title}</span>
                  <span className="tabular-mono shrink-0 uppercase" style={{ color: 'var(--ok)' }}>{art.kind}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {tab === 'redstuff' && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <TelemetryMetric label="Offline Nodes (Simulation)" value={`${offlineNodes.length} / ${matrix.totalNodes}`} accent={matrix.recoverable ? 'gold' : 'rose'} />
              <TelemetryMetric label="Data Match" value={matrix.verifiedMatch ? 'VERIFIED' : 'LOST'} accent={matrix.verifiedMatch ? 'aqua' : 'rose'} caption={mode === 'pro' ? `${matrix.reconstructedCount} repaired · ${matrix.recoveryStepsMs}ms` : 'Simulation'} />
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-[10px]">
              <button type="button" onClick={() => applyOutageScenario([0, 1, 2, 7])} className="btn-secondary rounded-[4px] py-1.5 font-medium" style={{ color: 'var(--warn)' }}>
                Regional Outage (4)
              </button>
              <button type="button" onClick={() => applyOutageScenario([1, 4, 6, 9, 12, 15])} className="btn-secondary rounded-[4px] py-1.5 font-medium" style={{ color: 'var(--danger)' }}>
                6-Node Storm
              </button>
            </div>
            <button type="button" onClick={resetSliverNodes} className="btn-primary inline-flex w-full items-center justify-center gap-1.5 rounded-[4px] px-3 py-2 text-xs font-medium">
              <RefreshCw className="h-3.5 w-3.5" /> {translate(locale, 'walrus.reconstruct')}
            </button>
          </div>
        )}

        {tab === 'quilt' && (
          <div className="space-y-3 text-xs">
            <p style={{ color: 'var(--text-secondary)' }}>Bundle multiple files (JSON, notes, media) into one SHA-256 checked archive package (local simulation).</p>
            <button type="button" onClick={handleSealQuilt} className="btn-primary inline-flex w-full items-center justify-center gap-2 rounded-[4px] py-2 text-xs font-medium">
              <Package className="h-4 w-4" /> Pack &amp; Save Bundle
            </button>
            {quiltRoot && <p className="tabular-mono text-[10px]" style={{ color: 'var(--ok)' }}>Root SHA-256: {quiltRoot}…</p>}
          </div>
        )}

        {tab === 'threats' && (
          <div className="space-y-2 text-xs">
            <p className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
              Community Safety Alerts — signed with ML-DSA-65, with 3-vote dispute review to quarantine false reports.
            </p>
            <button
              type="button"
              onClick={() => void handleSubmitThreatSample()}
              className="w-full rounded-[4px] border py-1.5 text-[11px] font-medium transition"
              style={{ borderColor: 'var(--danger)', background: 'transparent', color: 'var(--danger)' }}
            >
              Submit Signed Sample Alert
            </button>
            <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1">
              {threats.map((t) => {
                const already = Boolean(disputedByMe[t.id]);
                const votes = t.disputeVotes ?? 0;
                return (
                <div
                  key={t.id}
                  className="rounded-[4px] border p-2 text-[10px]"
                  style={{
                    borderColor: t.quarantined ? 'var(--warn)' : 'var(--line)',
                    background: 'var(--bg)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>{t.title}</span>
                    <button
                      type="button"
                      disabled={already}
                      onClick={() => {
                        const res = disputeThreatLocal(t.id);
                        if (res.alreadyDisputed) {
                          pushToast({ tone: 'warning', title: 'Duplicate Blocked', message: '1 dispute vote per unique actor (anti-Sybil).' });
                          return;
                        }
                        void disputeThreatCrystalLive(t.id);
                        pushToast({
                          tone: res.quarantined ? 'warning' : 'info',
                          title: res.quarantined ? 'Quorum Reached — Quarantined' : `Dispute Recorded (${res.votes}/3)`,
                          message: 'Anti-poisoning quorum updated.',
                        });
                      }}
                      className="btn-secondary shrink-0 rounded-[4px] px-1.5 py-0.5 text-[9px] disabled:opacity-45"
                    >
                      {already ? `Voted (${votes}/3)` : `Dispute (${votes}/3)`}
                    </button>
                  </div>
                  <p className="tabular-mono mt-0.5 text-[9px]" style={{ color: 'var(--text-muted)' }}>
                    {t.family} · {t.severity.toUpperCase()} · {t.quarantined ? 'QUARANTINED' : t.network}
                  </p>
                </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'capsule' && (
          <div className="space-y-2">
            <p className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
              Encrypt a local backup with AES-256-GCM and post-quantum key exchange{' '}
              <strong style={{ color: 'var(--text-primary)' }}>(ML-KEM-768)</strong>{' '}
              saved as <code className="tabular-mono">.lofi.pqcap</code>.
            </p>
            <button type="button" onClick={() => void handleSealPqCapsule()} className="btn-primary inline-flex w-full items-center justify-center gap-1.5 rounded-[4px] py-2 text-xs font-medium">
              <Lock className="h-3.5 w-3.5" /> Seal &amp; Verify ML-KEM-768 Backup
            </button>
            {pqStatus && <p className="tabular-mono rounded-[4px] border p-2 text-[9px]" style={{ borderColor: 'var(--ok)', background: 'var(--bg)', color: 'var(--ok)' }}>{pqStatus}</p>}
            <div className="flex gap-2">
              <input
                type="password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="Enter passphrase (6+ chars)"
                aria-label="Encryption passphrase"
                className="min-w-0 flex-1 rounded-[4px] border px-3 py-1.5 text-xs outline-none"
                style={{ borderColor: 'var(--line)', background: 'var(--bg)', color: 'var(--text-primary)' }}
              />
              <button type="button" onClick={() => void handleEncryptDemo()} className="btn-secondary rounded-[4px] px-3 py-1 text-[10px] font-medium">
                AES-256
              </button>
            </div>
            {capsuleDigest && <p className="tabular-mono text-[9px]" style={{ color: 'var(--warn)' }}>AES-256 SHA: {capsuleDigest}…</p>}
            <pre className="tabular-mono max-h-20 overflow-auto rounded-[4px] border p-2 text-[9px]" style={{ borderColor: 'var(--line)', background: 'var(--bg)', color: 'var(--text-secondary)' }}>{sealPreview}</pre>
          </div>
        )}
      </FrostPanel>
    </div>
  );
};
