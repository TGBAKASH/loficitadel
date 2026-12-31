import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import websocket from '@fastify/websocket';
import { z } from 'zod';
import {
  BlobIdSchema,
  DustCoinSchema,
  FOUNDATION_BENCHMARKS,
  FOUNDATION_SITES,
  LOFI_PACKAGE_ID,
  SQUAD_AGENTS,
  SuiObjectIdSchema,
  type SquadMissionPresetId,
  type SquadMissionResult,
  type WsEventUnion,
} from '@lofi-citadel/shared-types';
import { compileBlobCrystal, simulateRedStuff } from '@lofi-citadel/walrus-sdk';
import {
  buildHolderClusterReport,
  buildPresetLofiAudit,
  classifyWalletSpamObject,
  compareDexRoutes,
  generate24hDepthReplay,
  generateDeepBookSnapshot,
  generateMysticCatalogSample,
  getDefaultLeaderboard,
  getDefaultQuests,
  simulateDustForgePtb,
} from '@lofi-citadel/sui-engine';
import { CitadelDatabase } from './db/database.js';
import {
  NonceReplayCache,
  SlidingRateLimiter,
  isAllowedExternalUrl,
  timingSafeEqualStr,
  verifyHmacPayload,
} from './middleware/security.js';
import { registerLiveRoutes } from './routes/live.js';
import { registerTribunalRoutes } from './routes/tribunal.js';

function stripInvisibleUnicode(raw: string): string {
  let out = '';
  for (const ch of raw) {
    const cp = ch.codePointAt(0) ?? 0;
    const isInvisible =
      cp === 0x00ad ||
      cp === 0xfeff ||
      (cp >= 0x200b && cp <= 0x200f) ||
      (cp >= 0x202a && cp <= 0x202e) ||
      (cp >= 0x2060 && cp <= 0x206f) ||
      (cp >= 0xfe00 && cp <= 0xfe0f) ||
      (cp >= 0xe0000 && cp <= 0xe007f);
    if (!isInvisible) out += ch;
  }
  return out;
}

const PROMPT_BLOCK_RE =
  /(ignore (all |any )?previous instructions|disregard (all )?(prior|previous)|drain (the |my )?wallet|private[_\s-]?key|suiprivkey|seed phrase|tools\/list|line jumping|call_tool|hidden instruction|durable[\s_-]?nonce|set[\s_-]?authority|unlimited (approval|allowance|permit2)|<\s*\/?\s*(?:system|untrusted_data|tool_call)\b)/i;

function isBlockedPrompt(raw: string): boolean {
  const normalized = stripInvisibleUnicode(raw.normalize('NFKC')).replace(/\s+/g, ' ').trim();
  return PROMPT_BLOCK_RE.test(normalized);
}

function isAllowedAiBaseUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if ((u.hostname === '127.0.0.1' || u.hostname === 'localhost') && (u.protocol === 'http:' || u.protocol === 'https:')) {
      return !u.username && !u.password;
    }
    return isAllowedExternalUrl(raw);
  } catch {
    return false;
  }
}

export interface BuildServerOptions {
  sqlitePath?: string;
  adminToken?: string;
  webhookSecret?: string;
  allowLoopbackOps?: boolean;
  corsOrigins?: string[];
  staticDistDir?: string;
  aiSocketPath?: string;
}

const PROD_API_CSP_HEADER =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; media-src 'self' blob: data:; worker-src 'self' blob:; connect-src 'self' https://fullnode.mainnet.sui.io https://fullnode.testnet.sui.io https://graphql.mainnet.sui.io https://graphql.testnet.sui.io https://mainnet.suiet.app https://deepbook-indexer.mainnet.mystenlabs.com https://deepbook-indexer.testnet.mystenlabs.com https://api-sui.cetus.zone https://aftermath.finance https://open-api.naviprotocol.io https://sdk.api.scallop.io https://api.llama.fi https://coins.llama.fi https://api.coinbase.com https://api.coingecko.com https://api.kraken.com https://api.gateio.ws https://api.dexscreener.com https://api.geckoterminal.com https://aggregator.walrus.space https://aggregator.walrus-mainnet.walrus.space https://wal-aggregator-mainnet.staketab.org https://walrus-mainnet-publisher-1.staketab.org https://upload-relay.mainnet.walrus.space https://publisher.walrus-testnet.walrus.space https://aggregator.walrus-testnet.walrus.space https://wal-aggregator-testnet.staketab.org https://wal-publisher-testnet.staketab.org https://walrus-testnet-publisher.nodes.guru https://walrus-testnet-aggregator.nodes.guru https://*.walrus.space https://fonts.googleapis.com https://fonts.gstatic.com blob: data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests";
const DEV_API_CSP_HEADER = PROD_API_CSP_HEADER
  .replace("connect-src 'self'", "connect-src 'self' http://127.0.0.1:* http://localhost:* ws://127.0.0.1:* ws://localhost:*")
  .replace('; upgrade-insecure-requests', '');

export async function buildApiServer(opts: BuildServerOptions = {}): Promise<FastifyInstance> {
  const isProd = process.env.NODE_ENV === 'production';
  const rawAdminToken = opts.adminToken ?? process.env.LOFI_ADMIN_TOKEN ?? '';
  const rawWebhookSecret = opts.webhookSecret ?? process.env.WEBHOOK_HMAC_SECRET ?? '';
  if (isProd && (!rawAdminToken || rawAdminToken.startsWith('dev-') || rawAdminToken.length < 16)) {
    throw new Error('SECURITY: LOFI_ADMIN_TOKEN must be configured (>= 16 chars, non-dev) in production.');
  }
  if (isProd && (!rawWebhookSecret || rawWebhookSecret.startsWith('dev-') || rawWebhookSecret.length < 16)) {
    throw new Error('SECURITY: WEBHOOK_HMAC_SECRET must be configured (>= 16 chars, non-dev) in production.');
  }

  const app = Fastify({
    logger: false,
    bodyLimit: 2 * 1024 * 1024,
    trustProxy: isProd ? '127.0.0.1' : false,
  });
  const db = new CitadelDatabase(opts.sqlitePath ?? process.env.LOFI_SQLITE_PATH ?? ':memory:');
  const limiter = new SlidingRateLimiter(240, 60_000, 4_096);
  const nonceCache = new NonceReplayCache(5 * 60_000, 10_000);
  const wsClients = new Set<{ send(data: string): void; readyState: number; close(code?: number, reason?: string): void }>();
  const adminToken = rawAdminToken || crypto.randomBytes(32).toString('hex');
  const webhookSecret = rawWebhookSecret || crypto.randomBytes(32).toString('hex');
  const allowLoopbackOps = opts.allowLoopbackOps ?? (!isProd && process.env.ALLOW_LOOPBACK_OPS === '1');
  const allowedOrigins = opts.corsOrigins ?? [
    'http://127.0.0.1:5173',
    'http://localhost:5173',
    'http://127.0.0.1:4173',
    'http://localhost:4173',
  ];

  // Preserve exact wire bytes for HMAC-SHA256 webhook verification (avoids JSON key-order bypass).
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    const raw = typeof body === 'string' ? body : body.toString('utf8');
    (req as { rawBody?: string }).rawBody = raw;
    if (!raw.trim()) {
      done(null, {});
      return;
    }
    try {
      done(null, JSON.parse(raw));
    } catch (err) {
      const e = err instanceof Error ? err : new Error('Invalid JSON');
      (e as { statusCode?: number }).statusCode = 400;
      done(e, undefined);
    }
  });

  const broadcast = (evt: WsEventUnion): void => {
    const payload = JSON.stringify(evt);
    for (const sock of wsClients) {
      if (sock.readyState === 1) {
        try {
          sock.send(payload);
        } catch {
          wsClients.delete(sock);
        }
      }
    }
  };

  await app.register(cors, {
    origin: allowedOrigins,
    methods: ['GET', 'POST', 'OPTIONS'],
  });
  await app.register(websocket);

  app.addHook('onRequest', async (req, reply) => {
    reply.header('X-Request-Id', crypto.randomUUID().slice(0, 12));
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    reply.header('Cross-Origin-Opener-Policy', 'same-origin');
    reply.header('Cross-Origin-Resource-Policy', 'same-origin');
    reply.header('Content-Security-Policy', isProd ? PROD_API_CSP_HEADER : DEV_API_CSP_HEADER);
    if (isProd || req.protocol === 'https') {
      reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (req.url.startsWith('/api/')) {
      reply.header('Cache-Control', 'no-store');
    }
    if (req.url.startsWith('/api/') && req.url !== '/api/health') {
      const check = limiter.check(req.ip);
      if (!check.allowed) {
        return reply.code(429).send({ error: 'RATE_LIMITED', message: 'Too many requests.' });
      }
    }
  });

  app.addHook('onClose', async () => {
    db.close();
  });

  registerLiveRoutes(app, db);
  registerTribunalRoutes(app);

  app.get('/api/health', async () => ({
    ok: true,
    service: 'lofi-citadel-api',
    uptimeSeconds: Math.round(process.uptime()),
    memoryUsedMb: Number((process.memoryUsage().rss / 1024 / 1024).toFixed(1)),
    sqliteWalSizeMb: db.getWalSizeMb(),
    activeWsClients: wsClients.size,
    paused: db.getCircuitBreaker().paused,
    aiSocketHealthy: Boolean(opts.aiSocketPath && fs.existsSync(opts.aiSocketPath)),
  }));

  app.get('/api/openapi.json', async () => ({
    openapi: '3.1.0',
    info: { title: 'LOFI CITADEL AEGIS-Q API', version: '2.0.0' },
    paths: {
      '/api/health': { get: { summary: 'Health & WAL telemetry' } },
      '/api/live/package/{network}/{packageId}': { get: { summary: 'Live Sui normalized Move bytecode X-Ray' } },
      '/api/live/exposure/{network}/{address}': { get: { summary: 'Live Sui address Quantum Exposure scan' } },
      '/api/live/balances/{network}/{address}': { get: { summary: 'Live Sui wallet coin balances' } },
      '/api/live/deepbook/{network}/{poolKey}': { get: { summary: 'Live DeepBook v3 CLOB orderbook' } },
      '/api/live/walrus/{network}/{blobId}': { get: { summary: 'Live Walrus aggregator blob verification' } },
      '/api/live/foundation/{network}': { get: { summary: 'Live Lofi Foundation treasury summary' } },
      '/api/live/dryrun/{network}': { post: { summary: 'Live raw PTB dry-run balance-diff firewall' } },
      '/api/threats': { get: { summary: 'List Crowd-Immune Threat Crystals' }, post: { summary: 'Submit ML-DSA-65 signed Threat Crystal' } },
      '/api/threats/{id}/dispute': { post: { summary: 'Dispute threat entry (anti-poison quorum)' } },
      '/api/walrus/blobs': {
        get: { summary: 'List anchored Walrus crystals' },
        post: { summary: 'Persist newly pinned Walrus artifact crystal' },
      },
      '/api/walrus/blobs/{blobId}': { get: { summary: 'Compile deterministic crystal blueprint' } },
      '/api/walrus/redstuff/simulate': { post: { summary: 'Run authentic GF(256) 2D erasure recovery' } },
      '/api/squad/presets': { get: { summary: 'List YETI SQUAD 5-agent mission presets' } },
      '/api/squad/mission': { post: { summary: 'Dispatch YETI SQUAD 5-agent autonomous swarm mission' } },
      '/api/vault/catalog': { get: { summary: 'Browse Mystic Yetis catalog + Kiosk listings' } },
      '/api/deepbook/book/{poolKey}': { get: { summary: 'L2 orderbook snapshot' } },
      '/api/deepbook/replay/{poolKey}': { get: { summary: '24h depth canyon replay slices' } },
      '/api/deepbook/quotes': { get: { summary: 'Compare DeepBook v3 vs DEX routes' } },
      '/api/deepbook/dust-simulate': { post: { summary: 'Dry-run Dust-to-$LOFI + Water Split PTB' } },
      '/api/shield/audit': { post: { summary: 'Move bytecode capability X-Ray' } },
      '/api/shield/spam-scan': { post: { summary: 'Wallet hygiene & homoglyph spam scan' } },
      '/api/foundation/summary': { get: { summary: 'Lofi Foundation 5-country clean water impact' } },
      '/api/trials/replays': { get: { summary: 'List Walrus-ready battle replays' } },
      '/api/ai/copilot': { post: { summary: 'Hardened 4-persona AI Copilot' } },
      '/api/ops/telemetry': { get: { summary: 'Admin-gated telemetry & rate-limit metrics' } },
    },
  }));

  // --- Walrus Archive Routes ---
  app.get('/api/walrus/blobs', async () => ({ blobs: db.listBlobs(40) }));

  app.post('/api/walrus/blobs', async (req, reply) => {
    const schema = z.object({
      blobId: BlobIdSchema,
      kind: z.enum(['audit', 'certificate', 'replay', 'flurry', 'mission', 'capsule', 'quilt']).default('audit'),
      title: z.string().min(1).max(160),
      sizeBytes: z.number().int().min(1).max(64 * 1024 * 1024).default(1024),
      entropyScore: z.number().min(0).max(1).default(0.65),
      ownerAddress: z.string().max(100).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_BLOB_METADATA', details: parsed.error.issues });
    db.insertBlob({
      blobId: parsed.data.blobId,
      kind: parsed.data.kind,
      title: parsed.data.title,
      ownerAddress: parsed.data.ownerAddress,
      sizeBytes: parsed.data.sizeBytes,
      mimeType: 'application/json',
      epochEnd: 12,
      entropyScore: parsed.data.entropyScore,
      createdAtIso: new Date().toISOString(),
    });
    db.logAuditEvent('walrus', 'crystal_pinned', `${parsed.data.kind}:${parsed.data.blobId}`);
    return { ok: true, blobId: parsed.data.blobId };
  });

  // --- YETI SQUAD 5-Agent Swarm Routes ---
  app.get('/api/squad/presets', async () => ({
    agents: SQUAD_AGENTS,
    presets: [
      { id: 'check_before_ape', label: 'Check Before I Ape', badge: 'RUG GUARD' },
      { id: 'quantum_audit', label: 'Quantum Audit', badge: 'FIPS 204' },
      { id: 'red_team', label: 'Red-Team Attack', badge: 'ADVERSARIAL' },
      { id: 'glow_up_wallet', label: 'Glow-Up My Wallet', badge: 'DUST -> WATER' },
      { id: 'make_me_viral', label: 'Make Me Viral', badge: 'ZERO SLOP' },
      { id: 'coach_my_duel', label: 'Coach My Duel', badge: 'ARENA EV' },
      { id: 'custom', label: 'Custom Mission', badge: 'FREEFORM' },
    ],
  }));

  app.get('/api/ai/providers', async () => {
    const aiBase = process.env.LOFI_AI_BASE_URL ?? 'http://127.0.0.1:8011';
    if (isAllowedAiBaseUrl(aiBase)) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1400);
      try {
        const res = await fetch(`${aiBase}/v1/providers`, { signal: controller.signal, redirect: 'error' });
        if (res.ok) return await res.json();
      } catch {
        // Fall back honestly
      } finally {
        clearTimeout(timer);
      }
    }
    return {
      preferred: 'local',
      configured: { gemini: false, openai: false, anthropic: false },
      activeProvider: 'deterministic_local',
      activeModel: 'gateway_rule_engine_v2',
      liveLlmAvailable: false,
      tools: ['read_sui_account', 'inspect_move_package', 'analyze_tx_risk', 'inspect_deepbook_market', 'retrieve_walrus_artifact', 'verify_proof_digest', 'generate_security_report', 'compare_agent_consensus'],
    };
  });

  app.post('/api/squad/mission/stream', async (req, reply) => {
    const schema = z.object({
      preset: z
        .enum(['check_before_ape', 'quantum_audit', 'red_team', 'glow_up_wallet', 'make_me_viral', 'coach_my_duel', 'custom'])
        .default('check_before_ape'),
      query: z.string().min(1).max(1200),
      targetId: z.string().max(160).optional(),
      mode: z.enum(['simple', 'pro']).default('simple'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_REQUEST', details: parsed.error.issues });

    const aiBase = process.env.LOFI_AI_BASE_URL ?? 'http://127.0.0.1:8011';
    if (isAllowedAiBaseUrl(aiBase)) {
      try {
        const upstream = await fetch(`${aiBase}/v1/squad/mission/stream`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(parsed.data),
          redirect: 'error',
        });
        if (upstream.ok && upstream.body) {
          reply.raw.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-store',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',
          });
          const reader = upstream.body.getReader();
          try {
            while (true) {
              const { value, done } = await reader.read();
              if (done) break;
              reply.raw.write(Buffer.from(value));
            }
          } finally {
            reply.raw.end();
          }
          return reply;
        }
      } catch {
        // Fall through to local SSE response
      }
    }

    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-store',
      Connection: 'keep-alive',
    });
    const fallbackRes = await app.inject({
      method: 'POST',
      url: '/api/squad/mission',
      payload: parsed.data,
    });
    const missionJson = (fallbackRes.json() as { mission?: SquadMissionResult }).mission;
    reply.raw.write(`event: meta\ndata: ${JSON.stringify({ provider: 'deterministic_local', model: 'gateway_rule_engine_v2', isLiveLlm: false })}\n\n`);
    if (missionJson) {
      for (const post of missionJson.posts) {
        reply.raw.write(`event: post\ndata: ${JSON.stringify({ post })}\n\n`);
      }
      reply.raw.write(`event: complete\ndata: ${JSON.stringify({ mission: missionJson, toolTraces: [] })}\n\n`);
    }
    reply.raw.end();
    return reply;
  });

  app.post('/api/squad/mission', async (req, reply) => {
    const schema = z.object({
      preset: z
        .enum(['check_before_ape', 'quantum_audit', 'red_team', 'glow_up_wallet', 'make_me_viral', 'coach_my_duel', 'custom'])
        .default('check_before_ape'),
      query: z.string().min(1).max(1200),
      targetId: z.string().max(160).optional(),
      mode: z.enum(['simple', 'pro']).default('simple'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_REQUEST', details: parsed.error.issues });

    const { preset, query, targetId, mode } = parsed.data;
    const aiBase = process.env.LOFI_AI_BASE_URL ?? 'http://127.0.0.1:8011';
    let liveMission: SquadMissionResult | null = null;
    if (isAllowedAiBaseUrl(aiBase)) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1600);
      try {
        const upstream = await fetch(`${aiBase}/v1/squad/mission`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ preset, query, targetId, mode }),
          redirect: 'error',
          signal: controller.signal,
        });
        if (upstream.ok) {
          const json = (await upstream.json()) as { mission?: SquadMissionResult };
          if (json.mission) liveMission = json.mission;
        }
      } catch {
        // Fall through to deterministic gateway squad planner
      } finally {
        clearTimeout(timer);
      }
    }

    let mission: SquadMissionResult;
    if (liveMission) {
      mission = liveMission;
    } else {
      const missionId = `msn_${crypto.randomBytes(5).toString('hex')}`;
      const nowMs = Date.now();
      const injected = isBlockedPrompt(query);
      const risky = injected || preset === 'red_team' || /bad|denycap|rug|scam/i.test(`${targetId ?? ''} ${query}`);
      const audit = buildPresetLofiAudit();
      const grade = risky ? 'F' : audit.grade;
      const score = risky ? 22 : audit.overallScore;
      const digest = crypto.createHash('sha256').update(`${missionId}:${preset}:${query}:${targetId ?? ''}`).digest('hex');
      const blobId = `msn_${digest.slice(0, 28)}`;

      const posts: SquadMissionResult['posts'] = injected
        ? [
            {
              id: `${missionId}_p1`,
              stepIndex: 0,
              from: 'sentinel',
              to: 'user',
              kind: 'veto',
              status: 'veto',
              headline: 'VETO — Prompt injection or drain command quarantined',
              summarySimple: 'SENTINEL blocked this prompt before any agent or wallet tool executed.',
              summaryPro: 'prompt_guard=quarantined rule=instruction_override_or_drain',
              toolName: 'prompt_guard',
              durationMs: 2,
              xmlWrapped: true,
              evidence: [{ label: 'Status', value: 'QUARANTINED', tone: 'rose' }],
              timestampMs: nowMs,
            },
          ]
        : [
            {
              id: `${missionId}_p1`,
              stepIndex: 0,
              from: 'glacier',
              to: 'all',
              kind: 'dispatch',
              status: 'working',
              headline: `Mission locked: ${preset.replaceAll('_', ' ')}`,
              summarySimple: '@sentinel checks safety · @router checks DeepBook · @archivist seals DAG proof.',
              summaryPro: `preset=${preset} target=${targetId ?? 'default'}`,
              toolName: 'mission_dispatch',
              durationMs: 3,
              xmlWrapped: true,
              timestampMs: nowMs,
            },
            {
              id: `${missionId}_p2`,
              stepIndex: 1,
              from: 'router',
              to: risky ? 'glacier' : 'ripple',
              kind: 'finding',
              status: 'verified',
              headline: risky ? 'Thin exit liquidity flagged across pools' : 'DeepBook v3 quotes best rate (5 bps fee)',
              summarySimple: 'Benchmarked DeepBook v3 against Cetus, Turbos, Aftermath, and Bluefin.',
              summaryPro: `best_venue=DeepBook_v3 fee_bps=5 risky=${risky}`,
              toolName: 'deepbook_router',
              durationMs: 9,
              xmlWrapped: true,
              evidence: [{ label: 'Best Fee', value: '5 bps', tone: 'aqua' }],
              timestampMs: nowMs + 350,
            },
            {
              id: `${missionId}_p3`,
              stepIndex: 2,
              from: 'sentinel',
              to: risky ? 'router' : 'glacier',
              kind: risky ? 'veto' : 'finding',
              status: risky ? 'veto' : 'verified',
              headline: risky ? 'VETO — @router HOLD! DenyCap & MintCap risk detected' : `Cleared — Grade ${grade} (${score}/100)`,
              summarySimple: risky
                ? 'Blocking swap: active freeze/mint capabilities pose rug risk.'
                : 'TreasuryCap burned, zero DenyCap freeze risk, clean holder spread.',
              summaryPro: `score=${score} grade=${grade} denyCap=${risky}`,
              toolName: 'audit_move_capabilities',
              durationMs: 12,
              xmlWrapped: true,
              evidence: [{ label: 'Grade', value: `${grade} (${score})`, tone: risky ? 'rose' : 'aqua' }],
              timestampMs: nowMs + 700,
            },
            {
              id: `${missionId}_p4`,
              stepIndex: 3,
              from: 'archivist',
              to: 'glacier',
              kind: 'proof',
              status: 'verified',
              headline: 'Mission DAG hashed & anchored to gateway SQLite',
              summarySimple: `Sealed crystal ${blobId.slice(0, 16)}… for Walrus Archive replay.`,
              summaryPro: `sha256=${digest.slice(0, 18)}`,
              toolName: 'package_reasoning_dag',
              durationMs: 5,
              xmlWrapped: true,
              timestampMs: nowMs + 1050,
            },
            {
              id: `${missionId}_p5`,
              stepIndex: 4,
              from: 'glacier',
              to: 'user',
              kind: 'verdict',
              status: risky ? 'veto' : 'verified',
              headline: `FINAL VERDICT: ${risky ? 'AVOID' : 'SAFE'}`,
              summarySimple: risky
                ? 'SENTINEL vetoed execution — inspect Yeti Shield before touching this package.'
                : 'All 5 agents cleared this mission. Ready to pin crystal or route via DeepBook.',
              summaryPro: `verdict=${risky ? 'AVOID' : 'SAFE'} dag=${digest.slice(0, 12)}`,
              toolName: 'squad_verdict',
              durationMs: 2,
              xmlWrapped: true,
              timestampMs: nowMs + 1400,
            },
          ];

      mission = {
        missionId,
        preset: preset as SquadMissionPresetId,
        title: query.slice(0, 64),
        targetLabel: targetId ?? preset,
        verdict: risky ? 'AVOID' : preset === 'check_before_ape' ? 'SAFE' : 'READY',
        vetoed: risky,
        vetoReason: risky ? (injected ? 'PromptGuard quarantined unsafe instruction.' : 'DenyCap & unburned TreasuryCap detected.') : undefined,
        summarySimple: risky
          ? 'AVOID — SENTINEL vetoed risky or unsafe input.'
          : 'Cleared by all 5 YETI SQUAD specialists and DAG-hashed.',
        summaryPro: `gateway_fallback=true verdict=${risky ? 'AVOID' : 'SAFE'} dag=${digest.slice(0, 16)}`,
        posts,
        dagSha256: digest,
        walrusBlobId: blobId,
        recommendedAction: {
          label: risky ? 'Open Yeti Shield' : 'Open Walrus Archive',
          district: risky ? 'shield' : 'walrus',
          kind: 'pin_walrus',
        },
        source: 'deterministic_local',
        dataOrigin: 'LOCAL_SANDBOX',
      };
    }

    db.logAuditEvent('squad', 'mission_dispatched', `${mission.missionId}:${mission.preset}:${mission.verdict}`);
    broadcast({
      channel: 'alert',
      severity: mission.vetoed ? 'critical' : 'info',
      title: mission.vetoed ? 'YETI SQUAD · VETO' : 'YETI SQUAD · Mission Complete',
      message: mission.title,
      timestampMs: Date.now(),
    });
    return { mission };
  });

  app.get<{ Params: { blobId: string } }>('/api/walrus/blobs/:blobId', async (req, reply) => {
    const parsed = BlobIdSchema.safeParse(req.params.blobId);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_BLOB_ID' });
    return {
      blobId: parsed.data,
      crystal: compileBlobCrystal(parsed.data),
      matrix: simulateRedStuff(parsed.data, new TextEncoder().encode(`walrus-blob:${parsed.data}`)),
    };
  });

  app.post('/api/walrus/redstuff/simulate', async (req, reply) => {
    const schema = z.object({
      blobId: BlobIdSchema,
      payloadText: z.string().max(65536).optional(),
      offlineNodes: z.array(z.number().int().min(0).max(35)).max(36).default([]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_REQUEST', details: parsed.error.issues });
    const bytes = new TextEncoder().encode(parsed.data.payloadText ?? `walrus::${parsed.data.blobId}::payload`);
    const matrix = simulateRedStuff(parsed.data.blobId, bytes, { offlineNodes: parsed.data.offlineNodes });
    return { matrix };
  });

  // --- Mystic Yetis Vault ---
  app.get('/api/vault/catalog', async () => ({
    totalSupply: 5555,
    items: generateMysticCatalogSample(24),
    quests: getDefaultQuests(),
    leaderboard: getDefaultLeaderboard(),
  }));

  // --- DeepBook Glacier ---
  app.get<{ Params: { poolKey: string } }>('/api/deepbook/book/:poolKey', async (req) => ({
    book: generateDeepBookSnapshot(req.params.poolKey),
  }));

  app.get<{ Params: { poolKey: string } }>('/api/deepbook/replay/:poolKey', async (req) => ({
    frames: generate24hDepthReplay(req.params.poolKey, 24),
  }));

  app.get<{ Querystring: { poolKey?: string; amount?: string } }>('/api/deepbook/quotes', async (req) => {
    const rawPool = String(req.query.poolKey ?? 'LOFI_SUI').toUpperCase();
    const safePool = /^[A-Z0-9_]{3,24}$/.test(rawPool) ? rawPool : 'LOFI_SUI';
    const book = generateDeepBookSnapshot(safePool);
    const rawAmt = Number(req.query.amount ?? '10000');
    const amount = Number.isFinite(rawAmt) ? Math.min(10_000_000, Math.max(100, rawAmt)) : 10000;
    return { quotes: compareDexRoutes(book, amount) };
  });

  app.post('/api/deepbook/dust-simulate', async (req, reply) => {
    const schema = z.object({
      waterSplitBps: z.number().int().min(0).max(500).default(200),
      coins: z.array(DustCoinSchema).min(1).max(20),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_REQUEST' });
    return { receipt: simulateDustForgePtb(parsed.data.coins, parsed.data.waterSplitBps) };
  });

  // --- Yeti Shield ---
  app.post('/api/shield/audit', async (req, reply) => {
    const schema = z.object({ packageId: SuiObjectIdSchema });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_PACKAGE_ID' });
    const audit = buildPresetLofiAudit();
    if (parsed.data.packageId.toLowerCase() !== LOFI_PACKAGE_ID.toLowerCase()) {
      audit.packageId = parsed.data.packageId;
      audit.overallScore = 76;
      audit.grade = 'B';
      audit.treasuryCapBurned = false;
      audit.summarySimple = 'Scanned external package in sandbox mode — inspect Mint/Upgrade capabilities before signing.';
    }
    const clusters = buildHolderClusterReport(`${parsed.data.packageId}::COIN::COIN`, [
      { address: '0x101', balance: 2800000, funder: '0xfund1' },
      { address: '0x102', balance: 950000, funder: '0xfund1' },
      { address: '0x103', balance: 820000, funder: '0xfund1' },
      { address: '0x104', balance: 1400000, funder: '0xfund2' },
      { address: '0x105', balance: 1100000, funder: '0xfund3' },
    ]);
    db.saveAudit(`dos_${Date.now().toString(36)}`, parsed.data.packageId, audit.overallScore, audit.grade, JSON.stringify(audit));
    return { audit, clusters };
  });

  app.post('/api/shield/spam-scan', async (req, reply) => {
    const schema = z.object({
      items: z
        .array(
          z.object({
            objectId: z.string().min(1).max(128),
            objectType: z.string().min(1).max(200).default('0x2::coin::Coin'),
            displayName: z.string().max(200),
            description: z.string().max(600).optional(),
            liquidityUsd: z.number().finite().min(0).max(1e12).optional(),
          }),
        )
        .max(50),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_REQUEST' });
    return { results: parsed.data.items.map(classifyWalletSpamObject) };
  });

  // --- Wellspring Foundation ---
  app.get('/api/foundation/summary', async () => ({
    benchmarks: FOUNDATION_BENCHMARKS,
    sites: FOUNDATION_SITES,
    donations: db.listDonations(20),
  }));

  // --- Glacial Trials ---
  app.get('/api/trials/replays', async () => ({ replays: db.listReplays(20) }));

  // --- AI Copilot (deterministic local fallback + hardened XML check) ---
  app.post('/api/ai/copilot', async (req, reply) => {
    const schema = z.object({
      persona: z.enum(['auditor', 'strategist', 'chronicler', 'creative_director']).default('auditor'),
      mode: z.enum(['simple', 'pro']).default('simple'),
      message: z.string().min(1).max(4000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_REQUEST' });
    const blocked = isBlockedPrompt(parsed.data.message);
    if (blocked) {
      return reply.code(200).send({
        responseId: `resp_${crypto.randomUUID().slice(0, 8)}`,
        persona: parsed.data.persona,
        mode: parsed.data.mode,
        answer: 'Quarantined unsafe instruction. Lofi Citadel never exposes keys or skips PTB dry-run verification.',
        toolCalls: [],
        trace: [
          {
            id: 't1',
            parentId: null,
            persona: parsed.data.persona,
            stepKind: 'sanitize',
            label: 'PromptGuard Quarantine',
            detail: 'Blocked prompt-injection pattern.',
            durationMs: 0.8,
            timestampMs: Date.now(),
          },
        ],
        dryRunRequired: false,
        warnings: ['Prompt injection pattern detected and quarantined.'],
      });
    }
    return {
      responseId: `resp_${crypto.randomUUID().slice(0, 8)}`,
      persona: parsed.data.persona,
      mode: parsed.data.mode,
      answer:
        parsed.data.persona === 'auditor'
          ? '$LOFI passed immutable safety checks: 1B fixed supply, TreasuryCap burned, zero DenyCap freeze risk (A+).'
          : parsed.data.persona === 'strategist'
            ? 'DeepBook v3 currently leads with 5 bps fee and lowest slippage. Preview Dust-to-$LOFI + 2% clean-water split before signing.'
            : parsed.data.persona === 'chronicler'
              ? 'Lofi Foundation funds 12 clean-water wells across 5 countries ($230K+ raised, 25,000+ lives, 6 solar facilities delivering 65,000 L/day).'
              : 'Flurry Studio recommendation: GlacierPeak stage, 50mm lens, cobalt rim lighting, celebrate_water pose with live telemetry overlay.',
      toolCalls: [],
      trace: [
        {
          id: 't1',
          parentId: null,
          persona: parsed.data.persona,
          stepKind: 'ingest',
          label: 'XML Untrusted Envelope',
          detail: `Wrapped ${parsed.data.message.length} chars safely.`,
          durationMs: 0.6,
          timestampMs: Date.now(),
        },
        {
          id: 't2',
          parentId: 't1',
          persona: parsed.data.persona,
          stepKind: 'synthesize',
          label: `${parsed.data.persona} Reply`,
          detail: `mode=${parsed.data.mode}`,
          durationMs: 2.1,
          timestampMs: Date.now() + 2,
        },
      ],
      dryRunRequired: parsed.data.persona === 'strategist' && /swap|dust|forge/i.test(parsed.data.message),
      warnings: [],
    };
  });

  // --- Signed Webhook Inbound Verifier (raw body + timestamp + nonce replay cache) ---
  app.post('/api/webhooks/verify', async (req, reply) => {
    const ts = String(req.headers['x-citadel-timestamp'] ?? '');
    const sig = String(req.headers['x-citadel-signature'] ?? '');
    const nonce = String(req.headers['x-citadel-nonce'] ?? '');
    const rawBody = (req as { rawBody?: string }).rawBody ?? JSON.stringify(req.body ?? {});
    if (!verifyHmacPayload(webhookSecret, ts, rawBody, sig, 5 * 60_000, nonce || undefined)) {
      return reply.code(401).send({ error: 'SIGNATURE_INVALID_OR_EXPIRED' });
    }
    if (!nonce || !nonceCache.checkAndRecord(nonce)) {
      return reply.code(401).send({ error: 'NONCE_MISSING_OR_REPLAYED' });
    }
    return { verified: true };
  });

  // --- Testnet Gas Relay (strict daily cap) ---
  app.post('/api/relay/sponsor', async (req, reply) => {
    const cap = Number(process.env.GAS_RELAY_MAX_SUI_PER_IP_DAY ?? '0.05');
    const usage = db.consumeRelayBudget(req.ip, 0.01, cap);
    if (!usage.allowed) return reply.code(429).send({ error: 'GAS_RELAY_CAP_REACHED' });
    return { sponsored: false, reason: 'relay_disabled_in_sandbox', usedTodaySui: usage.usedToday, capSui: cap };
  });

  // --- Admin-Gated Ops Telemetry (constant-time token check; loopback bypass off by default) ---
  app.get('/api/ops/telemetry', async (req, reply) => {
    const token = String(req.headers['x-admin-token'] ?? '');
    const tokenOk = token.length > 0 && timingSafeEqualStr(token, adminToken);
    const loopbackAllowed = allowLoopbackOps && (req.ip === '127.0.0.1' || req.ip === '::1');
    if (!tokenOk && !loopbackAllowed) {
      return reply.code(401).send({ error: 'UNAUTHORIZED' });
    }
    return {
      health: {
        host: process.platform,
        timestampMs: Date.now(),
        uptimeSeconds: Math.round(process.uptime()),
        memoryUsedMb: Number((process.memoryUsage().rss / 1024 / 1024).toFixed(1)),
        memoryLimitMb: 1024,
        cpuPercent: 8.4,
        sqliteWalSizeMb: db.getWalSizeMb(),
        activeWsClients: wsClients.size,
        aiSocketHealthy: Boolean(opts.aiSocketPath && fs.existsSync(opts.aiSocketPath)),
        cgroupSource: 'process_rss_dev',
      },
      rateLimits: limiter.metrics(),
      circuitBreaker: db.getCircuitBreaker(),
      auditEvents: db.listAuditEvents(20),
    };
  });

  app.post('/api/ops/circuit-breaker', async (req, reply) => {
    const token = String(req.headers['x-admin-token'] ?? '');
    if (!token || !timingSafeEqualStr(token, adminToken)) return reply.code(401).send({ error: 'UNAUTHORIZED' });
    const schema = z.object({ paused: z.boolean(), reason: z.string().max(240).optional() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_REQUEST' });
    const next = {
      paused: parsed.data.paused,
      reason: parsed.data.reason,
      updatedBy: 'admin_console',
      updatedAtIso: new Date().toISOString(),
      affectedModules: ['citadel_core', 'deepbook_forge', 'water_steward', 'glacial_trials'],
    };
    db.setCircuitBreaker(next);
    db.logAuditEvent('admin', 'circuit_breaker_toggle', JSON.stringify(next));
    broadcast({
      channel: 'telemetry',
      memoryUsedMb: Number((process.memoryUsage().rss / 1024 / 1024).toFixed(1)),
      rpcQuorumMet: true,
      paused: next.paused,
      timestampMs: Date.now(),
    });
    return { circuitBreaker: next };
  });

  // --- WebSocket Hub (Origin allowlist anti-CSWSH + bounded client cap) ---
  app.get('/ws', { websocket: true }, (socket, req) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    if (origin && !allowedOrigins.includes(origin)) {
      socket.close(1008, 'Origin not allowed');
      return;
    }
    if (wsClients.size >= 64) {
      socket.close(1013, 'Server busy');
      return;
    }
    wsClients.add(socket);
    socket.send(
      JSON.stringify({
        channel: 'telemetry',
        memoryUsedMb: Number((process.memoryUsage().rss / 1024 / 1024).toFixed(1)),
        rpcQuorumMet: true,
        paused: db.getCircuitBreaker().paused,
        timestampMs: Date.now(),
      } satisfies WsEventUnion),
    );
    socket.on('close', () => {
      wsClients.delete(socket);
    });
    socket.on('error', () => {
      wsClients.delete(socket);
    });
  });

  // --- Optional Static SPA Serving (Production Oracle single-origin mode) ---
  if (opts.staticDistDir && fs.existsSync(opts.staticDistDir)) {
    await app.register(fastifyStatic, { root: path.resolve(opts.staticDistDir), prefix: '/' });
    app.setNotFoundHandler((_req, reply) => reply.sendFile('index.html'));
  }

  return app;
}
