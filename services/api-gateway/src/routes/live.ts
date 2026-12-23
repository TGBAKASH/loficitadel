import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { BlobIdSchema, SuiObjectIdSchema } from '@lofi-citadel/shared-types';
import {
  auditNormalizedMovePackage,
  dryRunRawTxBytesLive,
  fetchAddressExposureLive,
  fetchDeepBookOrderbookLive,
  fetchFoundationTreasuryLive,
  fetchMultiDexRoutesLive,
  fetchNormalizedPackageLive,
  SWAP_ROUTE_PAIRS,
  fetchWalletBalancesLive,
  fetchWalletMysticYetisLive,
  mapOnChainAttributesToLoadout,
  type SuiNetwork,
} from '@lofi-citadel/sui-engine';
import { WalrusHttpClient, compileBlobCrystal } from '@lofi-citadel/walrus-sdk';
import {
  base64ToBytes,
  scoreQuantumExposure,
  utf8ToBytes,
  verifyMlDsa65,
} from '@lofi-citadel/pqc-core';
import type { CitadelDatabase } from '../db/database.js';

/**
 * Cached Live Mainnet/Testnet Read Spine + Crowd-Immune Threat Crystal Routes.
 * Strictly SSRF-allowlisted via `DualNetworkSuiClient` & `WalrusNodePool`.
 * Every response explicitly states `live: boolean` and `dataOrigin` — zero hidden mocks!
 */

const TTL_MS = 20_000;
const cache = new Map<string, { expiresAt: number; payload: unknown }>();

function getCached<T>(key: string): T | null {
  const hit = cache.get(key);
  if (!hit || hit.expiresAt < Date.now()) return null;
  return hit.payload as T;
}

function setCached(key: string, payload: unknown, ttlMs = TTL_MS): void {
  if (cache.size > 128) {
    const first = cache.keys().next().value;
    if (first) cache.delete(first);
  }
  cache.set(key, { expiresAt: Date.now() + ttlMs, payload });
}

function parseNetwork(raw: string): SuiNetwork | null {
  return raw === 'mainnet' || raw === 'testnet' ? raw : null;
}

export function registerLiveRoutes(app: FastifyInstance, db: CitadelDatabase): void {
  // --- Live Move Package Normalized Bytecode X-Ray ---
  app.get<{ Params: { network: string; packageId: string } }>(
    '/api/live/package/:network/:packageId',
    async (req, reply) => {
      const net = parseNetwork(req.params.network);
      if (!net) return reply.code(400).send({ error: 'INVALID_NETWORK' });
      const parsedId = SuiObjectIdSchema.safeParse(req.params.packageId);
      if (!parsedId.success) return reply.code(400).send({ error: 'INVALID_PACKAGE_ID' });

      const key = `pkg:${net}:${parsedId.data}`;
      const cached = getCached(key);
      if (cached) return cached;

      try {
        const fetched = await fetchNormalizedPackageLive(parsedId.data, net);
        const audit = auditNormalizedMovePackage(fetched.input);
        const payload = {
          live: true,
          dataOrigin: net === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET',
          moduleCount: fetched.rawModuleCount,
          latencyMs: fetched.latencyMs,
          audit,
        };
        setCached(key, payload, 45_000);
        return payload;
      } catch (err) {
        return {
          live: false,
          dataOrigin: 'LOCAL_SANDBOX',
          error: err instanceof Error ? err.message : 'rpc_unavailable',
          fallbackRecommended: true,
        };
      }
    },
  );

  // --- Live Address Quantum Exposure Scan ---
  app.get<{ Params: { network: string; address: string } }>(
    '/api/live/exposure/:network/:address',
    async (req, reply) => {
      const net = parseNetwork(req.params.network);
      if (!net) return reply.code(400).send({ error: 'INVALID_NETWORK' });
      const parsedAddr = SuiObjectIdSchema.safeParse(req.params.address);
      if (!parsedAddr.success) return reply.code(400).send({ error: 'INVALID_ADDRESS' });

      const key = `exp:${net}:${parsedAddr.data}`;
      const cached = getCached(key);
      if (cached) return cached;

      try {
        const exp = await fetchAddressExposureLive(parsedAddr.data, net);
        const report = scoreQuantumExposure({
          address: exp.address,
          outboundTxCount: exp.outboundTxCount,
          suiBalance: exp.suiBalance,
          currentPosture: 'classical',
          dataSource: net === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET',
        });
        const payload = {
          live: true,
          dataOrigin: net === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET',
          exposure: exp,
          quantumReport: report,
        };
        setCached(key, payload, 20_000);
        return payload;
      } catch (err) {
        return {
          live: false,
          dataOrigin: 'LOCAL_SANDBOX',
          error: err instanceof Error ? err.message : 'rpc_unavailable',
          fallbackRecommended: true,
        };
      }
    },
  );

  // --- Live Wallet Coin Balances ---
  app.get<{ Params: { network: string; address: string } }>(
    '/api/live/balances/:network/:address',
    async (req, reply) => {
      const net = parseNetwork(req.params.network);
      if (!net) return reply.code(400).send({ error: 'INVALID_NETWORK' });
      const parsedAddr = SuiObjectIdSchema.safeParse(req.params.address);
      if (!parsedAddr.success) return reply.code(400).send({ error: 'INVALID_ADDRESS' });
      const key = `bal:${net}:${parsedAddr.data}`;
      const cached = getCached(key);
      if (cached) return cached;
      try {
        const balances = await fetchWalletBalancesLive(parsedAddr.data, net);
        const payload = {
          live: true,
          dataOrigin: net === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET',
          balances,
        };
        setCached(key, payload, 15_000);
        return payload;
      } catch (err) {
        return { live: false, dataOrigin: 'LOCAL_SANDBOX', error: err instanceof Error ? err.message : 'rpc_unavailable' };
      }
    },
  );

  // --- Live DeepBook v3 Orderbook Indexer ---
  app.get<{ Params: { network: string; poolKey: string } }>(
    '/api/live/deepbook/:network/:poolKey',
    async (req, reply) => {
      const net = parseNetwork(req.params.network);
      if (!net) return reply.code(400).send({ error: 'INVALID_NETWORK' });
      const poolKey = req.params.poolKey.replace(/[^A-Za-z0-9_]/g, '').slice(0, 32);
      if (!poolKey) return reply.code(400).send({ error: 'INVALID_POOL_KEY' });
      const key = `db:${net}:${poolKey}`;
      const cached = getCached(key);
      if (cached) return cached;

      try {
        const book = await fetchDeepBookOrderbookLive(poolKey, net);
        const payload = {
          live: true,
          dataOrigin: net === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET',
          book,
        };
        setCached(key, payload, 12_000);
        return payload;
      } catch (err) {
        return {
          live: false,
          dataOrigin: 'LOCAL_SANDBOX',
          error: err instanceof Error ? err.message : 'indexer_unavailable',
          fallbackRecommended: true,
        };
      }
    },
  );

  // --- Live Walrus Aggregator Lookup ---
  app.get<{ Params: { network: string; blobId: string } }>(
    '/api/live/walrus/:network/:blobId',
    async (req, reply) => {
      const net = parseNetwork(req.params.network);
      if (!net) return reply.code(400).send({ error: 'INVALID_NETWORK' });
      const parsedId = BlobIdSchema.safeParse(req.params.blobId);
      if (!parsedId.success) return reply.code(400).send({ error: 'INVALID_BLOB_ID' });

      try {
        const client = new WalrusHttpClient({ network: net, timeoutMs: 7000, maxBytes: 2 * 1024 * 1024 });
        const blob = await client.fetchBlob(parsedId.data);
        const sha256 = crypto.createHash('sha256').update(blob.bytes).digest('hex');
        return {
          live: true,
          dataOrigin: net === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET',
          blobId: blob.blobId,
          sizeBytes: blob.bytes.byteLength,
          contentType: blob.contentType,
          endpointUsed: blob.endpointUsed,
          latencyMs: blob.latencyMs,
          sha256,
          crystal: compileBlobCrystal(blob.blobId),
        };
      } catch (err) {
        return {
          live: false,
          dataOrigin: 'LOCAL_SANDBOX',
          error: err instanceof Error ? err.message : 'walrus_unavailable',
          fallbackRecommended: true,
        };
      }
    },
  );

  // --- Real Walrus Testnet Publisher Upload (`PUT /v1/blobs?epochs=...`) ---
  app.post('/api/live/walrus/testnet/upload', async (req, reply) => {
    const schema = z.object({
      payloadBase64: z.string().min(4).max(360_000).regex(/^[A-Za-z0-9+/=]+$/, 'Must be valid base64'),
      contentType: z.string().min(3).max(80).default('application/json'),
      epochs: z.number().int().min(1).max(20).default(3),
      title: z.string().min(1).max(120).default('Citadel Artifact'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_UPLOAD_PAYLOAD', details: parsed.error.issues });

    const bytes = Buffer.from(parsed.data.payloadBase64, 'base64');
    if (bytes.byteLength === 0 || bytes.byteLength > 256 * 1024) {
      return reply.code(400).send({ error: 'PAYLOAD_SIZE_OUT_OF_RANGE' });
    }
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');

    try {
      const client = new WalrusHttpClient({ network: 'testnet', timeoutMs: 10_000, maxBytes: 256 * 1024 });
      const stored = await client.storeBlob(new Uint8Array(bytes), parsed.data.epochs, parsed.data.contentType);
      db.insertBlob({
        blobId: stored.blobId,
        kind: 'audit',
        title: parsed.data.title,
        sizeBytes: stored.sizeBytes,
        mimeType: parsed.data.contentType,
        epochEnd: stored.endEpoch,
        entropyScore: 0.72,
        createdAtIso: new Date().toISOString(),
      });
      db.logAuditEvent('walrus', 'testnet_upload_success', `${stored.blobId}:${stored.sizeBytes}B`);
      return {
        live: true,
        dataOrigin: 'LIVE_TESTNET',
        blobId: stored.blobId,
        alreadyCertified: stored.alreadyCertified,
        endEpoch: stored.endEpoch,
        sizeBytes: stored.sizeBytes,
        endpointUsed: stored.endpointUsed,
        sha256,
        crystal: compileBlobCrystal(stored.blobId),
      };
    } catch (err) {
      return reply.code(502).send({
        live: false,
        dataOrigin: 'LOCAL_SANDBOX',
        sha256,
        error: err instanceof Error ? err.message : 'walrus_publisher_unavailable',
      });
    }
  });

  // --- DeepBook v3 Liquidity & Imbalance Analytics ---
  app.get<{ Params: { network: string; poolKey: string } }>(
    '/api/live/deepbook/:network/:poolKey/analytics',
    async (req, reply) => {
      const net = parseNetwork(req.params.network);
      if (!net) return reply.code(400).send({ error: 'INVALID_NETWORK' });
      const poolKey = req.params.poolKey.replace(/[^A-Za-z0-9_]/g, '').slice(0, 32);
      if (!poolKey) return reply.code(400).send({ error: 'INVALID_POOL_KEY' });
      try {
        const book = await fetchDeepBookOrderbookLive(poolKey, net);
        const bidDepth = book.bids.reduce((acc, lvl) => acc + lvl.quantity, 0);
        const askDepth = book.asks.reduce((acc, lvl) => acc + lvl.quantity, 0);
        const totalDepth = Math.max(1e-9, bidDepth + askDepth);
        const imbalanceRatio = (bidDepth - askDepth) / totalDepth;
        const whaleCount = book.bids.filter((b) => b.isWhaleWall).length + book.asks.filter((a) => a.isWhaleWall).length;
        const anomaly = Math.abs(imbalanceRatio) > 0.45 || book.spreadBps > 80;
        return {
          live: true,
          dataOrigin: net === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET',
          poolKey,
          midPrice: book.midPrice,
          spreadBps: book.spreadBps,
          bidDepth,
          askDepth,
          imbalanceRatio: Number(imbalanceRatio.toFixed(4)),
          whaleWalls: whaleCount,
          anomalyDetected: anomaly,
          anomalyReason: anomaly ? (book.spreadBps > 80 ? 'Elevated spread > 80 bps' : 'Strong orderbook imbalance') : 'Normal liquidity regime',
          modeledNotice: 'Imbalance and anomaly flags are computed analytically from live top-of-book depth.',
        };
      } catch (err) {
        return {
          live: false,
          dataOrigin: 'LOCAL_SANDBOX',
          poolKey,
          error: err instanceof Error ? err.message : 'indexer_unavailable',
        };
      }
    },
  );

  // --- Live Owned MysticYeti NFTs via Sui GraphQL ---
  app.get<{ Params: { network: string; address: string } }>(
    '/api/live/yetis/:network/:address',
    async (req, reply) => {
      const net = parseNetwork(req.params.network);
      if (!net) return reply.code(400).send({ error: 'INVALID_NETWORK' });
      const parsedAddr = SuiObjectIdSchema.safeParse(req.params.address);
      if (!parsedAddr.success) return reply.code(400).send({ error: 'INVALID_ADDRESS' });

      const key = `yetis:${net}:${parsedAddr.data}`;
      const cached = getCached(key);
      if (cached) return cached;

      try {
        const res = await fetchWalletMysticYetisLive(parsedAddr.data, net);
        const items = res.items.map((y) => ({
          ...y,
          loadout: mapOnChainAttributesToLoadout(y.attributes, y.name),
        }));
        const payload = {
          live: true,
          dataOrigin: net === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET',
          count: items.length,
          latencyMs: res.latencyMs,
          items,
        };
        setCached(key, payload, 25_000);
        return payload;
      } catch (err) {
        return {
          live: false,
          dataOrigin: 'LOCAL_SANDBOX',
          error: err instanceof Error ? err.message : 'graphql_unavailable',
          items: [],
        };
      }
    },
  );

  // --- Live Foundation Treasury Read-Only Summary ---
  app.get<{ Params: { network: string } }>(
    '/api/live/foundation/:network',
    async (req, reply) => {
      const net = parseNetwork(req.params.network);
      if (!net) return reply.code(400).send({ error: 'INVALID_NETWORK' });
      const key = `fnd:${net}`;
      const cached = getCached(key);
      if (cached) return cached;
      try {
        const summary = await fetchFoundationTreasuryLive(net);
        const payload = {
          live: true,
          dataOrigin: net === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET',
          summary,
        };
        setCached(key, payload, 30_000);
        return payload;
      } catch (err) {
        return { live: false, dataOrigin: 'LOCAL_SANDBOX', error: err instanceof Error ? err.message : 'rpc_unavailable' };
      }
    },
  );

  // --- Live Raw Tx Dry-Run Balance-Diff Firewall ---
  app.post<{ Params: { network: string } }>(
    '/api/live/dryrun/:network',
    async (req, reply) => {
      const net = parseNetwork(req.params.network);
      if (!net) return reply.code(400).send({ error: 'INVALID_NETWORK' });
      const schema = z.object({
        txBytesB64: z
          .string()
          .min(16)
          .max(120_000)
          .regex(/^[A-Za-z0-9+/=]+$/, 'Must be valid base64'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return reply.code(400).send({ error: 'INVALID_TX_BYTES' });

      try {
        const dryRun = await dryRunRawTxBytesLive(parsed.data.txBytesB64, net);
        return {
          live: true,
          dataOrigin: net === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET',
          dryRun,
        };
      } catch (err) {
        return reply.code(502).send({
          live: false,
          dataOrigin: 'LOCAL_SANDBOX',
          error: err instanceof Error ? err.message : 'dryrun_failed',
        });
      }
    },
  );

  // --- Crowd-Immune Threat Crystal Network ---
  app.get('/api/threats', async () => {
    const rows = db.listThreatCrystals(40);
    return {
      threats: rows.map((r) => ({
        id: String(r.id),
        walrusBlobId: String(r.walrus_blob_id),
        packageId: String(r.package_id),
        family: String(r.family),
        severity: String(r.severity),
        title: String(r.title),
        evidenceSummary: String(r.evidence_summary),
        deterministicProof: r.deterministic_proof === 1,
        parentBlobId: r.parent_blob_id ? String(r.parent_blob_id) : undefined,
        sha256Hex: String(r.sha256_hex),
        mlDsaSigB64: r.ml_dsa_sig_b64 ? String(r.ml_dsa_sig_b64) : undefined,
        signerPubKeyB64: r.signer_pub_key_b64 ? String(r.signer_pub_key_b64) : undefined,
        verified: r.verified === 1,
        disputeVotes: Number(r.dispute_votes ?? 0),
        quarantined: r.quarantined === 1,
        network: String(r.network),
        createdAtMs: Number(r.created_at_ms),
      })),
    };
  });

  app.post('/api/threats', async (req, reply) => {
    const schema = z.object({
      walrusBlobId: BlobIdSchema,
      packageId: SuiObjectIdSchema,
      family: z.enum(['denycap_freeze', 'mint_trap', 'homoglyph_bait', 'whale_cluster', 'drain_ptb', 'prompt_injection']),
      severity: z.enum(['low', 'medium', 'high', 'critical']),
      title: z.string().min(3).max(120),
      evidenceSummary: z.string().min(3).max(320),
      parentBlobId: BlobIdSchema.optional(),
      mlDsaSigB64: z.string().max(8000).optional(),
      signerPubKeyB64: z.string().max(6000).optional(),
      network: z.enum(['mainnet', 'testnet', 'sandbox']).default('testnet'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_THREAT_CRYSTAL', details: parsed.error.issues });

    const d = parsed.data;
    const sha256Hex = crypto
      .createHash('sha256')
      .update(`${d.packageId}:${d.family}:${d.title}:${d.evidenceSummary}`)
      .digest('hex');

    let sigVerified = false;
    if (d.mlDsaSigB64 && d.signerPubKeyB64) {
      try {
        sigVerified = verifyMlDsa65(
          base64ToBytes(d.mlDsaSigB64),
          utf8ToBytes(sha256Hex),
          base64ToBytes(d.signerPubKeyB64),
        );
      } catch {
        sigVerified = false;
      }
    }

    const id = `thr_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    db.insertThreatCrystal({
      id,
      walrusBlobId: d.walrusBlobId,
      packageId: d.packageId,
      family: d.family,
      severity: d.severity,
      title: d.title,
      evidenceSummary: d.evidenceSummary,
      deterministicProof: sigVerified,
      parentBlobId: d.parentBlobId,
      sha256Hex,
      mlDsaSigB64: d.mlDsaSigB64,
      signerPubKeyB64: d.signerPubKeyB64,
      verified: sigVerified,
      network: d.network,
      createdAtMs: Date.now(),
    });
    db.logAuditEvent('threat_net', 'crystal_submitted', `${id}:${d.family}:sig=${sigVerified}`);
    return { ok: true, id, sha256Hex, sigVerified };
  });

  app.post<{ Params: { id: string } }>('/api/threats/:id/dispute', async (req, reply) => {
    const id = req.params.id;
    if (!/^[A-Za-z0-9_-]{4,64}$/.test(id)) return reply.code(400).send({ error: 'INVALID_THREAT_ID' });
    const result = db.disputeThreatCrystal(id, req.ip);
    if (!result.found) return reply.code(404).send({ error: 'NOT_FOUND' });
    if (result.alreadyDisputed) {
      return reply.code(409).send({ error: 'ALREADY_DISPUTED', ...result });
    }
    return { ok: true, ...result };
  });

  // --- Live Multi-DEX Meta-Router (Cetus v3 + Turbos + Bluefin + DeepBook v3 + FlowX + Aftermath SOR) ---
  app.get<{ Querystring: { pair?: string; amount?: string } }>(
    '/api/live/router',
    async (req, reply) => {
      const pairId = (req.query.pair ?? 'SUI_LOFI').toUpperCase();
      const pair = SWAP_ROUTE_PAIRS.find((p) => p.id === pairId);
      if (!pair) return reply.code(400).send({ error: 'UNSUPPORTED_PAIR' });
      const amount = Number(req.query.amount ?? pair.defaultAmountIn);
      if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) {
        return reply.code(400).send({ error: 'INVALID_AMOUNT' });
      }
      const key = `router:${pair.id}:${amount}`;
      const cached = getCached(key);
      if (cached) return cached;
      const result = await fetchMultiDexRoutesLive({
        from: pair.from,
        to: pair.to,
        amountIn: amount,
        timeoutMs: 8000,
      });
      setCached(key, result, 15_000);
      return result;
    },
  );
}
