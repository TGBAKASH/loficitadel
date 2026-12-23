import { WALRUS_ENDPOINTS, type OfficialWalrusEndpoint } from '@lofi-citadel/shared-types';

/**
 * Multi-endpoint Walrus Publisher/Aggregator pool with EWMA latency tracking
 * and per-node circuit breakers for reliable Testnet & Mainnet failover.
 */

export interface NodeHealth {
  endpoint: OfficialWalrusEndpoint;
  healthy: boolean;
  ewmaLatencyMs: number;
  consecutiveFailures: number;
  cooldownUntilMs: number;
  totalRequests: number;
  totalFailures: number;
}

export class WalrusNodePool {
  private readonly nodes: Map<string, NodeHealth> = new Map();
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;

  constructor(
    endpoints: readonly OfficialWalrusEndpoint[] = WALRUS_ENDPOINTS,
    failureThreshold = 3,
    cooldownMs = 30_000,
  ) {
    this.failureThreshold = failureThreshold;
    this.cooldownMs = cooldownMs;
    for (const ep of endpoints) {
      this.nodes.set(ep.id, {
        endpoint: ep,
        healthy: true,
        ewmaLatencyMs: 250,
        consecutiveFailures: 0,
        cooldownUntilMs: 0,
        totalRequests: 0,
        totalFailures: 0,
      });
    }
  }

  getRankedEndpoints(
    network: 'testnet' | 'mainnet',
    role: 'publisher' | 'aggregator',
    nowMs = Date.now(),
  ): OfficialWalrusEndpoint[] {
    const candidates: NodeHealth[] = [];
    for (const n of this.nodes.values()) {
      if (n.endpoint.network !== network || n.endpoint.role !== role) continue;
      if (!n.healthy && nowMs >= n.cooldownUntilMs) {
        n.healthy = true;
        n.consecutiveFailures = 0;
      }
      if (n.healthy) candidates.push(n);
    }
    const list =
      candidates.length > 0
        ? candidates
        : [...this.nodes.values()].filter(
            (n) => n.endpoint.network === network && n.endpoint.role === role,
          );
    return list
      .sort((a, b) => a.ewmaLatencyMs / a.endpoint.weight - b.ewmaLatencyMs / b.endpoint.weight)
      .map((n) => n.endpoint);
  }

  recordSuccess(id: string, latencyMs: number): void {
    const n = this.nodes.get(id);
    if (!n) return;
    n.totalRequests += 1;
    n.consecutiveFailures = 0;
    n.healthy = true;
    n.ewmaLatencyMs = n.ewmaLatencyMs * 0.72 + Math.max(1, latencyMs) * 0.28;
  }

  recordFailure(id: string, nowMs = Date.now()): void {
    const n = this.nodes.get(id);
    if (!n) return;
    n.totalRequests += 1;
    n.totalFailures += 1;
    n.consecutiveFailures += 1;
    if (n.consecutiveFailures >= this.failureThreshold) {
      n.healthy = false;
      n.cooldownUntilMs = nowMs + this.cooldownMs;
    }
  }

  snapshot(): NodeHealth[] {
    return [...this.nodes.values()].map((n) => ({ ...n }));
  }
}
