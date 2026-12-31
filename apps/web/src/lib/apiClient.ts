/**
 * Typed Backend API Client (`apiClient.ts`) connecting to:
 *  - `api-gateway` (Fastify + SQLite 3 WAL, default `/api` proxy -> `127.0.0.1:8010`)
 *  - `ai-orchestrator` (FastAPI Python `/v1/squad/mission`, `/v1/copilot/chat`, etc.)
 *
 * Gracefully degrades to instant deterministic in-browser SDK execution when
 * hosted statically or when local services aren't running — zero broken screens!
 */
import type {
  L2BookSnapshot,
  MoveCapabilityAudit,
  SquadMissionPresetId,
  SquadMissionResult,
  ThreatCrystalRecord,
  YetiLoadoutState,
} from '@lofi-citadel/shared-types';
import type { QuantumExposureReport } from '@lofi-citadel/pqc-core';

export interface BackendHealthState {
  online: boolean;
  mode: 'live_sqlite' | 'sandbox';
  latencyMs: number;
  aiOnline: boolean;
  memoryUsedMb: number;
  activeWsClients: number;
  paused: boolean;
  checkedAtMs: number;
}

const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '').trim().replace(/\/+$/, '');
/** Only attempt optional backend `/api/*` requests when `VITE_API_BASE_URL` is configured. */
export const IS_GATEWAY_CONFIGURED = API_BASE.length > 0;

async function fetchJsonWithTimeout<T>(
  url: string,
  init: RequestInit = {},
  timeoutMs = 2800,
): Promise<T | null> {
  if (!IS_GATEWAY_CONFIGURED) return null;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function probeBackendHealth(): Promise<BackendHealthState> {
  if (!IS_GATEWAY_CONFIGURED) {
    return {
      online: false,
      mode: 'sandbox',
      latencyMs: 0,
      aiOnline: false,
      memoryUsedMb: 0,
      activeWsClients: 0,
      paused: false,
      checkedAtMs: Date.now(),
    };
  }
  const started = performance.now();
  const data = await fetchJsonWithTimeout<{
    ok: boolean;
    memoryUsedMb?: number;
    activeWsClients?: number;
    aiSocketHealthy?: boolean;
    paused?: boolean;
  }>(`${API_BASE}/api/health`, { method: 'GET' }, 1800);

  if (!data?.ok) {
    return {
      online: false,
      mode: 'sandbox',
      latencyMs: 0,
      aiOnline: false,
      memoryUsedMb: 0,
      activeWsClients: 0,
      paused: false,
      checkedAtMs: Date.now(),
    };
  }
  return {
    online: true,
    mode: 'live_sqlite',
    latencyMs: Math.max(1, Math.round(performance.now() - started)),
    aiOnline: Boolean(data.aiSocketHealthy),
    memoryUsedMb: data.memoryUsedMb ?? 0,
    activeWsClients: data.activeWsClients ?? 0,
    paused: Boolean(data.paused),
    checkedAtMs: Date.now(),
  };
}

export async function requestSquadMissionLive(params: {
  preset: SquadMissionPresetId;
  query: string;
  targetId?: string;
  mode: 'simple' | 'pro';
}): Promise<SquadMissionResult | null> {
  const data = await fetchJsonWithTimeout<{ mission?: SquadMissionResult }>(
    `${API_BASE}/api/squad/mission`,
    {
      method: 'POST',
      body: JSON.stringify(params),
    },
    4500,
  );
  return data?.mission ?? null;
}

export interface SquadProviderStatus {
  activeProvider: string;
  activeModel: string;
  liveLlmAvailable: boolean;
  tools: string[];
}

export async function fetchAiProviderStatus(): Promise<SquadProviderStatus | null> {
  if (IS_GATEWAY_CONFIGURED) {
    return fetchJsonWithTimeout<SquadProviderStatus>(`${API_BASE}/api/ai/providers`, { method: 'GET' }, 2200);
  }
  return {
    activeProvider: 'workers_ai_edge',
    activeModel: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    liveLlmAvailable: true,
    tools: ['sui_graphql_cap_and_abi_scan', 'dexscreener_pool_depth', 'mysten_4list_blocklist'],
  };
}

function normalizeSquadAgentId(raw: unknown): SquadMissionResult['posts'][number]['from'] {
  if (raw === 'forensics') return 'archivist';
  if (raw === 'glacier' || raw === 'sentinel' || raw === 'router' || raw === 'archivist' || raw === 'ripple') {
    return raw;
  }
  return 'archivist';
}

function normalizeSquadPost(raw: unknown, fallbackStep: number): SquadMissionResult['posts'][number] {
  const p = (raw ?? {}) as Record<string, unknown>;
  const rawTo = p.to;
  const to: SquadMissionResult['posts'][number]['to'] =
    rawTo === 'all' || rawTo === 'user' ? rawTo : normalizeSquadAgentId(rawTo);
  const rawStatus = p.status;
  const status: SquadMissionResult['posts'][number]['status'] =
    rawStatus === 'warning'
      ? 'needs_you'
      : rawStatus === 'waiting' || rawStatus === 'working' || rawStatus === 'needs_you' || rawStatus === 'veto' || rawStatus === 'verified'
        ? rawStatus
        : 'verified';
  const rawKind = p.kind;
  const kind: SquadMissionResult['posts'][number]['kind'] =
    rawKind === 'ruling'
      ? 'verdict'
      : rawKind === 'dispatch' || rawKind === 'finding' || rawKind === 'challenge' || rawKind === 'veto' || rawKind === 'proof' || rawKind === 'verdict'
        ? rawKind
        : 'finding';
  return {
    ...(p as unknown as SquadMissionResult['posts'][number]),
    id: String(p.id ?? `sse_post_${fallbackStep}`),
    stepIndex: typeof p.stepIndex === 'number' ? p.stepIndex : fallbackStep,
    from: normalizeSquadAgentId(p.from),
    to,
    kind,
    status,
    headline: String(p.headline ?? 'Squad update'),
    summarySimple: String(p.summarySimple ?? ''),
    summaryPro: String(p.summaryPro ?? ''),
    toolName: String(p.toolName ?? 'glacier_edge'),
    durationMs: typeof p.durationMs === 'number' ? p.durationMs : 1,
    xmlWrapped: Boolean(p.xmlWrapped),
    timestampMs: typeof p.timestampMs === 'number' ? p.timestampMs : Date.now(),
  };
}

export async function streamSquadMissionLive(
  params: {
    preset: SquadMissionPresetId;
    query: string;
    targetId?: string;
    mode: 'simple' | 'pro';
    network?: 'mainnet' | 'testnet';
  },
  callbacks: {
    onMeta?: (meta: { provider: string; model: string; isLiveLlm: boolean }) => void;
    onPost?: (post: SquadMissionResult['posts'][number]) => void;
    onTool?: (tool: string, result: unknown) => void;
    onWarning?: (message: string) => void;
    signal?: AbortSignal;
  } = {},
): Promise<SquadMissionResult | null> {
  const endpoint = IS_GATEWAY_CONFIGURED
    ? `${API_BASE}/api/squad/mission/stream`
    : '/api/edge/ai/squad-stream';
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      signal: callbacks.signal,
    });
    if (!res.ok || !res.body) return null;
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const collectedPosts: Array<SquadMissionResult['posts'][number]> = [];
    let completedMission: SquadMissionResult | null = null;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? '';
      for (const block of blocks) {
        const lines = block.split(/\r?\n/);
        const eventLine = lines.find((l) => l.startsWith('event: '));
        const dataLine = lines.find((l) => l.startsWith('data: '));
        if (!eventLine || !dataLine) continue;
        const evName = eventLine.slice(7).trim();
        try {
          const payload = JSON.parse(dataLine.slice(6)) as Record<string, unknown>;
          if (evName === 'meta') {
            callbacks.onMeta?.(payload as { provider: string; model: string; isLiveLlm: boolean });
          } else if (evName === 'post') {
            const rawPost = payload.post ?? payload;
            const normPost = normalizeSquadPost(rawPost, collectedPosts.length);
            collectedPosts.push(normPost);
            callbacks.onPost?.(normPost);
          } else if (evName === 'tool') {
            callbacks.onTool?.(String(payload.tool ?? 'tool'), payload.result);
          } else if (evName === 'warning' && payload.message) {
            callbacks.onWarning?.(String(payload.message));
          } else if (evName === 'complete' || evName === 'done') {
            const rawMission = (payload.mission ?? payload) as Partial<SquadMissionResult> & {
              posts?: unknown[];
            };
            const normPosts = Array.isArray(rawMission.posts)
              ? rawMission.posts.map((p, idx) => normalizeSquadPost(p, idx))
              : collectedPosts;
            if (rawMission.missionId || normPosts.length > 0) {
              completedMission = {
                ...(rawMission as SquadMissionResult),
                missionId: String(rawMission.missionId ?? `ai_debate_${Date.now().toString(36)}`),
                preset: rawMission.preset ?? params.preset,
                title: String(rawMission.title ?? `Live Debate: ${params.query || params.targetId || 'Target'}`),
                targetLabel: String(rawMission.targetLabel ?? params.targetId ?? params.query),
                verdict: rawMission.verdict ?? 'CAUTION',
                vetoed: Boolean(rawMission.vetoed),
                summarySimple: String(rawMission.summarySimple ?? normPosts[normPosts.length - 1]?.summarySimple ?? ''),
                summaryPro: String(rawMission.summaryPro ?? normPosts[normPosts.length - 1]?.summaryPro ?? ''),
                posts: normPosts,
                dagSha256: String(rawMission.dagSha256 ?? ''),
                walrusBlobId: String(rawMission.walrusBlobId ?? ''),
              };
            }
          }
        } catch {
          // ignore malformed event chunk
        }
      }
    }
    return completedMission;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return null;
    return null;
  }
}

export async function askCopilotLive(params: {
  persona: 'auditor' | 'strategist' | 'chronicler' | 'creative_director';
  mode: 'simple' | 'pro';
  message: string;
}): Promise<{ answer: string; warnings: string[]; dryRunRequired: boolean } | null> {
  return fetchJsonWithTimeout<{ answer: string; warnings: string[]; dryRunRequired: boolean }>(
    `${API_BASE}/api/ai/copilot`,
    {
      method: 'POST',
      body: JSON.stringify(params),
    },
    2600,
  );
}

export async function fetchOpsTelemetryLive(adminToken?: string) {
  return fetchJsonWithTimeout<{
    health: {
      uptimeSeconds: number;
      memoryUsedMb: number;
      memoryLimitMb: number;
      cpuPercent: number;
      sqliteWalSizeMb: number;
      activeWsClients: number;
      aiSocketHealthy: boolean;
      cgroupSource: string;
    };
    rateLimits: { windowSeconds: number; totalRequests: number; blockedRequests: number };
    circuitBreaker: { paused: boolean; reason?: string; updatedAtIso: string };
    auditEvents: Array<{ id: number; actor: string; action: string; detail: string; timestamp_ms: number }>;
  }>(
    `${API_BASE}/api/ops/telemetry`,
    { headers: adminToken ? { 'x-admin-token': adminToken } : {} },
    2200,
  );
}

export async function probeOpenApiEndpoint(path: string, method: 'GET' | 'POST' = 'GET', body?: unknown) {
  if (!IS_GATEWAY_CONFIGURED) {
    return {
      ok: false,
      status: 0,
      latencyMs: 0,
      data: { error: 'Gateway disabled (set VITE_API_BASE_URL to connect an API server).' },
    };
  }
  const started = performance.now();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
      body: method === 'POST' && body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // keep raw
    }
    return {
      ok: res.ok,
      status: res.status,
      latencyMs: Math.round(performance.now() - started),
      data: parsed,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      latencyMs: Math.round(performance.now() - started),
      data: { error: err instanceof Error ? err.message : 'offline_sandbox' },
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function persistArtifactToBackend(payload: {
  blobId: string;
  kind: string;
  title: string;
  sizeBytes: number;
  entropyScore: number;
}) {
  return fetchJsonWithTimeout<{ ok: boolean }>(`${API_BASE}/api/walrus/blobs`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// --- GLACIER Live Mainnet/Testnet Read Spine & Threat Crystal Network ---

export async function fetchLivePackageAudit(packageId: string, network: 'mainnet' | 'testnet') {
  return fetchJsonWithTimeout<{
    live: boolean;
    dataOrigin: 'LIVE_MAINNET' | 'LIVE_TESTNET' | 'LOCAL_SANDBOX';
    moduleCount?: number;
    latencyMs?: number;
    audit?: MoveCapabilityAudit;
    error?: string;
  }>(`${API_BASE}/api/live/package/${network}/${encodeURIComponent(packageId)}`, {}, 6500);
}

export async function fetchLiveAddressExposure(address: string, network: 'mainnet' | 'testnet') {
  return fetchJsonWithTimeout<{
    live: boolean;
    dataOrigin: 'LIVE_MAINNET' | 'LIVE_TESTNET' | 'LOCAL_SANDBOX';
    exposure?: {
      address: string;
      network: string;
      suiBalance: number;
      outboundTxCount: number;
      hasOutboundTx: boolean;
      publicKeyLikelyExposed: boolean;
      coinTypesCount: number;
      recentDigests: string[];
      latencyMs: number;
    };
    quantumReport?: QuantumExposureReport;
    error?: string;
  }>(`${API_BASE}/api/live/exposure/${network}/${encodeURIComponent(address)}`, {}, 6500);
}

export async function fetchLiveDeepBookOrderbook(poolKey: string, network: 'mainnet' | 'testnet') {
  return fetchJsonWithTimeout<{
    live: boolean;
    dataOrigin: 'LIVE_MAINNET' | 'LIVE_TESTNET' | 'LOCAL_SANDBOX';
    book?: L2BookSnapshot;
    error?: string;
  }>(`${API_BASE}/api/live/deepbook/${network}/${encodeURIComponent(poolKey)}`, {}, 5500);
}

export async function fetchLiveWalrusBlob(blobId: string, network: 'mainnet' | 'testnet') {
  return fetchJsonWithTimeout<{
    live: boolean;
    dataOrigin: 'LIVE_MAINNET' | 'LIVE_TESTNET' | 'LOCAL_SANDBOX';
    blobId?: string;
    sizeBytes?: number;
    sha256?: string;
    latencyMs?: number;
    endpointUsed?: string;
    error?: string;
  }>(`${API_BASE}/api/live/walrus/${network}/${encodeURIComponent(blobId)}`, {}, 6500);
}

export async function fetchLiveFoundation(network: 'mainnet' | 'testnet') {
  return fetchJsonWithTimeout<{
    live: boolean;
    dataOrigin: 'LIVE_MAINNET' | 'LIVE_TESTNET' | 'LOCAL_SANDBOX';
    summary?: {
      treasuryAddress: string;
      suiBalance: number;
      recentTxDigests: string[];
      totalSampledTxs: number;
      latencyMs: number;
    };
    error?: string;
  }>(`${API_BASE}/api/live/foundation/${network}`, {}, 6500);
}

export async function dryRunRawTxLive(txBytesB64: string, network: 'mainnet' | 'testnet') {
  return fetchJsonWithTimeout<{
    live: boolean;
    dataOrigin: 'LIVE_MAINNET' | 'LIVE_TESTNET' | 'LOCAL_SANDBOX';
    dryRun?: {
      success: boolean;
      status: string;
      error?: string;
      gasComputationMist: string;
      gasStorageMist: string;
      gasRebateMist: string;
      balanceChanges: Array<{ owner: string; coinType: string; amount: string }>;
      objectChangesCount: number;
      createdCount: number;
      mutatedCount: number;
      deletedCount: number;
      latencyMs: number;
    };
    error?: string;
  }>(
    `${API_BASE}/api/live/dryrun/${network}`,
    { method: 'POST', body: JSON.stringify({ txBytesB64 }) },
    6500,
  );
}

export async function fetchThreatsLive() {
  return fetchJsonWithTimeout<{ threats: ThreatCrystalRecord[] }>(
    `${API_BASE}/api/threats`,
    {},
    3500,
  );
}

export async function submitThreatCrystalLive(payload: {
  walrusBlobId: string;
  packageId: string;
  family: ThreatCrystalRecord['family'];
  severity: ThreatCrystalRecord['severity'];
  title: string;
  evidenceSummary: string;
  parentBlobId?: string;
  mlDsaSigB64?: string;
  signerPubKeyB64?: string;
  network: 'mainnet' | 'testnet' | 'sandbox';
}) {
  return fetchJsonWithTimeout<{ ok: boolean; id?: string; sha256Hex?: string; sigVerified?: boolean }>(
    `${API_BASE}/api/threats`,
    { method: 'POST', body: JSON.stringify(payload) },
    4500,
  );
}

export async function fetchLiveMysticYetis(address: string, network: 'mainnet' | 'testnet') {
  return fetchJsonWithTimeout<{
    live: boolean;
    dataOrigin: 'LIVE_MAINNET' | 'LIVE_TESTNET' | 'LOCAL_SANDBOX';
    count?: number;
    latencyMs?: number;
    items?: Array<{
      objectId: string;
      name: string;
      imageUrl: string;
      attributes: Record<string, string>;
      loadout: YetiLoadoutState;
    }>;
    error?: string;
  }>(`${API_BASE}/api/live/yetis/${network}/${encodeURIComponent(address)}`, {}, 6500);
}

export async function disputeThreatCrystalLive(id: string) {
  return fetchJsonWithTimeout<{ ok: boolean; disputeVotes?: number; quarantined?: boolean }>(
    `${API_BASE}/api/threats/${encodeURIComponent(id)}/dispute`,
    { method: 'POST', body: '{}' },
    3500,
  );
}

export async function uploadWalrusBlobTestnet(params: {
  payloadBase64: string;
  contentType?: string;
  epochs?: number;
  title?: string;
}) {
  return fetchJsonWithTimeout<{
    live: boolean;
    dataOrigin: 'LIVE_TESTNET' | 'LOCAL_SANDBOX';
    blobId?: string;
    endEpoch?: number;
    sizeBytes?: number;
    sha256?: string;
    endpointUsed?: string;
    error?: string;
  }>(
    `${API_BASE}/api/live/walrus/testnet/upload`,
    { method: 'POST', body: JSON.stringify(params) },
    12_000,
  );
}

export async function setGatewayCircuitBreakerLive(
  paused: boolean,
  reason: string,
  adminToken: string,
): Promise<{ ok: boolean; status: number }> {
  if (!IS_GATEWAY_CONFIGURED) return { ok: false, status: 0 };
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(`${API_BASE}/api/ops/circuit-breaker`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
      body: JSON.stringify({ paused, reason }),
      signal: controller.signal,
    });
    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchDeepBookAnalyticsLive(poolKey: string, network: 'mainnet' | 'testnet') {
  return fetchJsonWithTimeout<{
    live: boolean;
    dataOrigin: 'LIVE_MAINNET' | 'LIVE_TESTNET' | 'LOCAL_SANDBOX';
    imbalanceRatio?: number;
    spreadBps?: number;
    whaleWalls?: number;
    anomalyDetected?: boolean;
    anomalyReason?: string;
    error?: string;
  }>(`${API_BASE}/api/live/deepbook/${network}/${encodeURIComponent(poolKey)}/analytics`, {}, 5500);
}
