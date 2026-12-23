import { z } from 'zod';

export const OracleHealthSchema = z.object({
  host: z.string(),
  timestampMs: z.number().int().min(0),
  uptimeSeconds: z.number().min(0),
  memoryUsedMb: z.number().min(0),
  memoryLimitMb: z.number().positive(),
  cpuPercent: z.number().min(0).max(100),
  sqliteWalSizeMb: z.number().min(0),
  activeWsClients: z.number().int().min(0),
  aiSocketHealthy: z.boolean(),
  cgroupSource: z.enum(['linux_cgroup_v2', 'process_rss_dev']),
});
export type OracleHealth = z.infer<typeof OracleHealthSchema>;

export const RpcEndpointStatusSchema = z.object({
  id: z.string(),
  label: z.string(),
  network: z.enum(['mainnet', 'testnet']),
  kind: z.enum(['sui_rpc', 'sui_graphql', 'walrus_publisher', 'walrus_aggregator']),
  healthy: z.boolean(),
  latencyMs: z.number().min(0),
  errorRatePct: z.number().min(0).max(100),
  lastCheckedMs: z.number().int().min(0),
});
export type RpcEndpointStatus = z.infer<typeof RpcEndpointStatusSchema>;

export const RpcQuorumSchema = z.object({
  healthyCount: z.number().int().min(0),
  totalCount: z.number().int().min(0),
  quorumMet: z.boolean(),
  endpoints: z.array(RpcEndpointStatusSchema),
});
export type RpcQuorum = z.infer<typeof RpcQuorumSchema>;

export const RateLimitMetricsSchema = z.object({
  windowSeconds: z.number().int().positive(),
  totalRequests: z.number().int().min(0),
  blockedRequests: z.number().int().min(0),
  buckets: z.array(
    z.object({
      routeGroup: z.string(),
      requests: z.number().int().min(0),
      blocked: z.number().int().min(0),
    }),
  ),
});
export type RateLimitMetrics = z.infer<typeof RateLimitMetricsSchema>;

export const CircuitBreakerStateSchema = z.object({
  paused: z.boolean(),
  reason: z.string().optional(),
  updatedBy: z.string(),
  updatedAtIso: z.string(),
  affectedModules: z.array(z.string()),
});
export type CircuitBreakerState = z.infer<typeof CircuitBreakerStateSchema>;

export const WsEventUnionSchema = z.discriminatedUnion('channel', [
  z.object({
    channel: z.literal('deepbook'),
    poolKey: z.string(),
    midPrice: z.number().positive(),
    spreadBps: z.number().min(0),
    whaleWallDetected: z.boolean(),
    timestampMs: z.number().int(),
  }),
  z.object({
    channel: z.literal('foundation'),
    siteId: z.string(),
    donorAddress: z.string(),
    amountSui: z.number().positive(),
    litersFunded: z.number().min(0),
    timestampMs: z.number().int(),
  }),
  z.object({
    channel: z.literal('trials'),
    trialId: z.string(),
    eventKind: z.enum(['created', 'joined', 'committed', 'revealed', 'settled', 'timeout_claimed']),
    timestampMs: z.number().int(),
  }),
  z.object({
    channel: z.literal('telemetry'),
    memoryUsedMb: z.number().min(0),
    rpcQuorumMet: z.boolean(),
    paused: z.boolean(),
    timestampMs: z.number().int(),
  }),
  z.object({
    channel: z.literal('alert'),
    severity: z.enum(['info', 'warning', 'critical']),
    title: z.string(),
    message: z.string(),
    timestampMs: z.number().int(),
  }),
]);
export type WsEventUnion = z.infer<typeof WsEventUnionSchema>;
