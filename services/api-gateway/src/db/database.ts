import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { FOUNDATION_SITES, type CircuitBreakerState } from '@lofi-citadel/shared-types';

/**
 * Embedded SQLite 3 WAL Repository (`database.ts`) using Node 22/24 native `node:sqlite`.
 * Zero external MongoDB dependency — full tenant isolation inside `data/citadel.sqlite`.
 */

const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS walrus_blobs (
  blob_id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  owner_address TEXT,
  size_bytes INTEGER NOT NULL,
  mime_type TEXT NOT NULL,
  epoch_end INTEGER NOT NULL DEFAULT 5,
  entropy_score REAL NOT NULL DEFAULT 0.5,
  anchored_tx_digest TEXT,
  created_at_iso TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS shield_audits (
  dossier_id TEXT PRIMARY KEY,
  package_id TEXT NOT NULL,
  score INTEGER NOT NULL,
  grade TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  walrus_blob_id TEXT,
  created_at_iso TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS foundation_donations (
  id TEXT PRIMARY KEY,
  tx_digest TEXT UNIQUE NOT NULL,
  donor_address TEXT NOT NULL,
  amount_sui REAL NOT NULL,
  liters_funded REAL NOT NULL,
  source TEXT NOT NULL,
  target_site_id TEXT NOT NULL,
  certificate_blob_id TEXT,
  timestamp_ms INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS trial_replays (
  replay_id TEXT PRIMARY KEY,
  walrus_blob_id TEXT,
  mode TEXT NOT NULL,
  player_address TEXT NOT NULL,
  winner TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at_iso TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS alert_subscriptions (
  id TEXT PRIMARY KEY,
  channel_kind TEXT NOT NULL,
  endpoint_url TEXT NOT NULL,
  event_filter TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at_iso TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL,
  timestamp_ms INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS relay_usage (
  ip_hash TEXT NOT NULL,
  day_key TEXT NOT NULL,
  sui_spent REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (ip_hash, day_key)
);
CREATE TABLE IF NOT EXISTS protocol_state (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at_iso TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS threat_crystals (
  id TEXT PRIMARY KEY,
  walrus_blob_id TEXT NOT NULL,
  package_id TEXT NOT NULL,
  family TEXT NOT NULL,
  severity TEXT NOT NULL,
  title TEXT NOT NULL,
  evidence_summary TEXT NOT NULL,
  deterministic_proof INTEGER NOT NULL DEFAULT 0,
  parent_blob_id TEXT,
  sha256_hex TEXT NOT NULL,
  ml_dsa_sig_b64 TEXT,
  signer_pub_key_b64 TEXT,
  verified INTEGER NOT NULL DEFAULT 0,
  dispute_votes INTEGER NOT NULL DEFAULT 0,
  quarantined INTEGER NOT NULL DEFAULT 0,
  network TEXT NOT NULL DEFAULT 'testnet',
  created_at_ms INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS threat_disputes (
  threat_id TEXT NOT NULL,
  voter_hash TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL,
  PRIMARY KEY (threat_id, voter_hash)
);
`;

export class CitadelDatabase {
  readonly db: DatabaseSync;
  readonly dbPath: string;

  constructor(dbPath = ':memory:') {
    this.dbPath = dbPath;
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec(SCHEMA_SQL);
    this.seedDefaults();
  }

  private seedDefaults(): void {
    const existing = this.db.prepare('SELECT COUNT(*) as c FROM walrus_blobs').get() as { c: number };
    if (existing.c === 0) {
      this.insertBlob({
        blobId: 'demo_blob_lofi_citadel_v1_0001',
        kind: 'audit',
        title: '$LOFI Immutable Coin Audit Dossier',
        ownerAddress: '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503',
        sizeBytes: 4280,
        mimeType: 'application/json',
        epochEnd: 12,
        entropyScore: 0.64,
        createdAtIso: new Date().toISOString(),
      });
      this.insertBlob({
        blobId: 'demo_blob_pk_solar_well_0002',
        kind: 'certificate',
        title: 'Tharparkar Solar Water Facility Certificate',
        ownerAddress: '0xb1a99b2135e594ed62506352a79362a146dda11398cacb187cb42533b66ce69c',
        sizeBytes: 2150,
        mimeType: 'application/json',
        epochEnd: 24,
        entropyScore: 0.58,
        createdAtIso: new Date().toISOString(),
      });
    }

    const donCount = this.db.prepare('SELECT COUNT(*) as c FROM foundation_donations').get() as { c: number };
    if (donCount.c === 0) {
      const now = Date.now();
      FOUNDATION_SITES.forEach((site, idx) => {
        this.insertDonation({
          id: `don_seed_${idx + 1}`,
          txDigest: `seed_digest_water_000${idx + 1}`,
          donorAddress: '0x000000000000000000000000000000000000000000000000000000000000c011',
          amountSui: 12 + idx * 18,
          litersFunded: (12 + idx * 18) * 850,
          source: idx % 2 === 0 ? 'direct' : 'dust_forge_split',
          targetSiteId: site.id,
          timestampMs: now - idx * 3_600_000,
        });
      });
    }

    const cb = this.db.prepare("SELECT value_json FROM protocol_state WHERE key = 'circuit_breaker'").get() as
      | { value_json: string }
      | undefined;
    if (!cb) {
      this.setCircuitBreaker({
        paused: false,
        updatedBy: 'system',
        updatedAtIso: new Date().toISOString(),
        affectedModules: ['citadel_core', 'deepbook_forge', 'water_steward', 'glacial_trials', 'aegis_vault'],
      });
    }

    const thCount = this.db.prepare('SELECT COUNT(*) as c FROM threat_crystals').get() as { c: number };
    if (thCount.c === 0) {
      const now = Date.now();
      this.insertThreatCrystal({
        id: 'thr_seed_denycap_01',
        walrusBlobId: 'demo_threat_denycap_0001',
        packageId: '0xbad0000000000000000000000000000000000000000000000000000000000bad',
        family: 'denycap_freeze',
        severity: 'critical',
        title: 'Sandbox Sample: Active DenyCap + MintCap',
        evidenceSummary: 'Reproducible demo fixture showing freeze & unlimited mint capabilities.',
        deterministicProof: true,
        sha256Hex: crypto.createHash('sha256').update('thr_seed_denycap_01').digest('hex'),
        verified: true,
        network: 'sandbox',
        createdAtMs: now - 7_200_000,
      });
      this.insertThreatCrystal({
        id: 'thr_seed_homoglyph_02',
        walrusBlobId: 'demo_threat_homoglyph_0002',
        packageId: '0x000000000000000000000000000000000000000000000000000000000000ba17',
        family: 'homoglyph_bait',
        severity: 'high',
        title: 'Sandbox Sample: Cyrillic "LОFI Voucher" Lure',
        evidenceSummary: 'Mixed Cyrillic O (U+041E) spoofing trusted $LOFI ticker with phishing lure.',
        deterministicProof: true,
        parentBlobId: 'demo_threat_denycap_0001',
        sha256Hex: crypto.createHash('sha256').update('thr_seed_homoglyph_02').digest('hex'),
        verified: true,
        network: 'sandbox',
        createdAtMs: now - 3_600_000,
      });
    }
  }

  insertBlob(row: {
    blobId: string;
    kind: string;
    title: string;
    ownerAddress?: string;
    sizeBytes: number;
    mimeType: string;
    epochEnd: number;
    entropyScore: number;
    anchoredTxDigest?: string;
    createdAtIso: string;
  }): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO walrus_blobs
         (blob_id, kind, title, owner_address, size_bytes, mime_type, epoch_end, entropy_score, anchored_tx_digest, created_at_iso)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        row.blobId,
        row.kind,
        row.title,
        row.ownerAddress ?? null,
        row.sizeBytes,
        row.mimeType,
        row.epochEnd,
        row.entropyScore,
        row.anchoredTxDigest ?? null,
        row.createdAtIso,
      );
  }

  listBlobs(limit = 30) {
    return this.db
      .prepare('SELECT * FROM walrus_blobs ORDER BY created_at_iso DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
  }

  insertDonation(d: {
    id: string;
    txDigest: string;
    donorAddress: string;
    amountSui: number;
    litersFunded: number;
    source: string;
    targetSiteId: string;
    certificateBlobId?: string;
    timestampMs: number;
  }): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO foundation_donations
         (id, tx_digest, donor_address, amount_sui, liters_funded, source, target_site_id, certificate_blob_id, timestamp_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        d.id,
        d.txDigest,
        d.donorAddress,
        d.amountSui,
        d.litersFunded,
        d.source,
        d.targetSiteId,
        d.certificateBlobId ?? null,
        d.timestampMs,
      );
  }

  listDonations(limit = 25) {
    return this.db
      .prepare('SELECT * FROM foundation_donations ORDER BY timestamp_ms DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
  }

  saveAudit(dossierId: string, packageId: string, score: number, grade: string, payloadJson: string, walrusBlobId?: string): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO shield_audits (dossier_id, package_id, score, grade, payload_json, walrus_blob_id, created_at_iso)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(dossierId, packageId, score, grade, payloadJson, walrusBlobId ?? null, new Date().toISOString());
  }

  saveReplay(replayId: string, mode: string, playerAddress: string, winner: string, payloadJson: string, walrusBlobId?: string): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO trial_replays (replay_id, walrus_blob_id, mode, player_address, winner, payload_json, created_at_iso)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(replayId, walrusBlobId ?? null, mode, playerAddress, winner, payloadJson, new Date().toISOString());
  }

  listReplays(limit = 20) {
    return this.db
      .prepare('SELECT replay_id, walrus_blob_id, mode, player_address, winner, created_at_iso FROM trial_replays ORDER BY created_at_iso DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
  }

  logAuditEvent(actor: string, action: string, detail: string): void {
    this.db
      .prepare('INSERT INTO audit_events (actor, action, detail, timestamp_ms) VALUES (?, ?, ?, ?)')
      .run(actor, action, detail.slice(0, 500), Date.now());
  }

  listAuditEvents(limit = 40) {
    return this.db
      .prepare('SELECT * FROM audit_events ORDER BY id DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
  }

  insertThreatCrystal(t: {
    id: string;
    walrusBlobId: string;
    packageId: string;
    family: string;
    severity: string;
    title: string;
    evidenceSummary: string;
    deterministicProof: boolean;
    parentBlobId?: string;
    sha256Hex: string;
    mlDsaSigB64?: string;
    signerPubKeyB64?: string;
    verified: boolean;
    network: string;
    createdAtMs: number;
  }): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO threat_crystals
         (id, walrus_blob_id, package_id, family, severity, title, evidence_summary, deterministic_proof,
          parent_blob_id, sha256_hex, ml_dsa_sig_b64, signer_pub_key_b64, verified, network, created_at_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        t.id,
        t.walrusBlobId,
        t.packageId,
        t.family,
        t.severity,
        t.title,
        t.evidenceSummary,
        t.deterministicProof ? 1 : 0,
        t.parentBlobId ?? null,
        t.sha256Hex,
        t.mlDsaSigB64 ?? null,
        t.signerPubKeyB64 ?? null,
        t.verified ? 1 : 0,
        t.network,
        t.createdAtMs,
      );
  }

  listThreatCrystals(limit = 30) {
    return this.db
      .prepare('SELECT * FROM threat_crystals ORDER BY created_at_ms DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
  }

  disputeThreatCrystal(
    id: string,
    voterKey?: string,
  ): { found: boolean; alreadyDisputed: boolean; disputeVotes: number; quarantined: boolean } {
    const row = this.db
      .prepare('SELECT dispute_votes, quarantined FROM threat_crystals WHERE id = ?')
      .get(id) as { dispute_votes: number; quarantined: number } | undefined;
    if (!row) return { found: false, alreadyDisputed: false, disputeVotes: 0, quarantined: false };
    if (voterKey) {
      const voterHash = crypto.createHash('sha256').update(`dispute:${id}:${voterKey}`).digest('hex').slice(0, 32);
      const exists = this.db
        .prepare('SELECT 1 FROM threat_disputes WHERE threat_id = ? AND voter_hash = ?')
        .get(id, voterHash);
      if (exists) {
        return {
          found: true,
          alreadyDisputed: true,
          disputeVotes: row.dispute_votes,
          quarantined: row.quarantined === 1,
        };
      }
      this.db
        .prepare('INSERT INTO threat_disputes (threat_id, voter_hash, created_at_ms) VALUES (?, ?, ?)')
        .run(id, voterHash, Date.now());
    }
    const votes = row.dispute_votes + 1;
    const quarantined = votes >= 3 ? 1 : row.quarantined;
    this.db
      .prepare('UPDATE threat_crystals SET dispute_votes = ?, quarantined = ? WHERE id = ?')
      .run(votes, quarantined, id);
    return { found: true, alreadyDisputed: false, disputeVotes: votes, quarantined: quarantined === 1 };
  }

  getCircuitBreaker(): CircuitBreakerState {
    const row = this.db.prepare("SELECT value_json FROM protocol_state WHERE key = 'circuit_breaker'").get() as
      | { value_json: string }
      | undefined;
    if (!row) {
      return {
        paused: false,
        updatedBy: 'system',
        updatedAtIso: new Date().toISOString(),
        affectedModules: ['citadel_core'],
      };
    }
    return JSON.parse(row.value_json) as CircuitBreakerState;
  }

  setCircuitBreaker(state: CircuitBreakerState): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO protocol_state (key, value_json, updated_at_iso) VALUES ('circuit_breaker', ?, ?)`,
      )
      .run(JSON.stringify(state), state.updatedAtIso);
  }

  consumeRelayBudget(rawIp: string, suiRequested: number, dailyCapSui = 0.05): { allowed: boolean; usedToday: number } {
    const ipHash = crypto.createHash('sha256').update(rawIp).digest('hex').slice(0, 24);
    const dayKey = new Date().toISOString().slice(0, 10);
    const existing = this.db
      .prepare('SELECT sui_spent FROM relay_usage WHERE ip_hash = ? AND day_key = ?')
      .get(ipHash, dayKey) as { sui_spent: number } | undefined;
    const spent = existing?.sui_spent ?? 0;
    if (spent + suiRequested > dailyCapSui) {
      return { allowed: false, usedToday: spent };
    }
    this.db
      .prepare(
        `INSERT OR REPLACE INTO relay_usage (ip_hash, day_key, sui_spent) VALUES (?, ?, ?)`,
      )
      .run(ipHash, dayKey, spent + suiRequested);
    return { allowed: true, usedToday: spent + suiRequested };
  }

  getWalSizeMb(): number {
    if (this.dbPath === ':memory:') return 0;
    try {
      const wal = `${this.dbPath}-wal`;
      return fs.existsSync(wal) ? Number((fs.statSync(wal).size / 1024 / 1024).toFixed(3)) : 0;
    } catch {
      return 0;
    }
  }

  close(): void {
    this.db.close();
  }
}
