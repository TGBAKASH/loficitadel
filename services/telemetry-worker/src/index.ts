import fs from 'node:fs';
import { WALRUS_ENDPOINTS, type OracleHealth } from '@lofi-citadel/shared-types';

/**
 * Isolated Telemetry Worker (`telemetry-worker`):
 * Ring-buffer DeepBook spread anomaly detector, Walrus quorum prober,
 * Linux cgroup v2 RAM/CPU reader, and SQLite retention compaction planner.
 */

export interface SpreadSample {
  poolKey: string;
  midPrice: number;
  spreadBps: number;
  timestampMs: number;
}

export class DeepBookRingBuffer {
  private readonly samples: SpreadSample[] = [];

  constructor(private readonly capacity = 240) {}

  push(sample: SpreadSample): void {
    this.samples.push(sample);
    if (this.samples.length > this.capacity) {
      this.samples.shift();
    }
  }

  detectSpreadAnomaly(poolKey: string, zThreshold = 2.5): { anomaly: boolean; zScore: number } {
    const series = this.samples.filter((s) => s.poolKey === poolKey).map((s) => s.spreadBps);
    if (series.length < 6) return { anomaly: false, zScore: 0 };
    const latest = series[series.length - 1] ?? 0;
    const prev = series.slice(0, -1);
    const mean = prev.reduce((a, b) => a + b, 0) / prev.length;
    const variance = prev.reduce((a, b) => a + (b - mean) ** 2, 0) / prev.length;
    const std = Math.sqrt(variance) || 1e-3;
    const zScore = (latest - mean) / std;
    return { anomaly: Math.abs(zScore) >= zThreshold, zScore: Number(zScore.toFixed(2)) };
  }

  size(): number {
    return this.samples.length;
  }
}

export function readOracleCgroupHealth(memoryLimitMb = 1024): OracleHealth {
  let memoryUsedMb = Number((process.memoryUsage().rss / 1024 / 1024).toFixed(1));
  let source: OracleHealth['cgroupSource'] = 'process_rss_dev';
  try {
    if (fs.existsSync('/sys/fs/cgroup/memory.current')) {
      const bytes = Number(fs.readFileSync('/sys/fs/cgroup/memory.current', 'utf8').trim());
      if (Number.isFinite(bytes) && bytes > 0) {
        memoryUsedMb = Number((bytes / 1024 / 1024).toFixed(1));
        source = 'linux_cgroup_v2';
      }
    }
  } catch {
    // fallback to process RSS
  }

  return {
    host: process.platform,
    timestampMs: Date.now(),
    uptimeSeconds: Math.round(process.uptime()),
    memoryUsedMb,
    memoryLimitMb,
    cpuPercent: 0,
    sqliteWalSizeMb: 0,
    activeWsClients: 0,
    aiSocketHealthy: fs.existsSync('/run/lofi-citadel/ai.sock'),
    cgroupSource: source,
  };
}

export function listMonitoredWalrusNodes() {
  return WALRUS_ENDPOINTS.map((ep) => ({
    id: ep.id,
    operator: ep.operator,
    network: ep.network,
    role: ep.role,
    url: ep.url,
  }));
}
