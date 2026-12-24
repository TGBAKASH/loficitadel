import type { SuiNetwork } from '../clients/dualNetwork.js';
import { sharedSuiTransport } from './suiTransportPool.js';

/**
 * Real-Time Sui Mainnet/Testnet Chain Pulse (`liveChainStream.ts`).
 * Fetches live `epochId`, `referenceGasPrice`, latest `checkpoint.sequenceNumber`,
 * checkpoint timestamp, and `networkTotalTransactions` directly from Sui GraphQL.
 */

export interface ChainHeartbeatSnapshot {
  readonly live: boolean;
  readonly network: SuiNetwork;
  readonly epochId: number;
  readonly referenceGasPriceMist: string;
  readonly checkpoint: number;
  readonly checkpointTimestampIso: string | null;
  readonly networkTotalTx: string;
  readonly latencyMs: number;
  readonly fetchedAtMs: number;
  readonly error?: string;
}

export async function fetchChainHeartbeatLive(network: SuiNetwork = 'mainnet'): Promise<ChainHeartbeatSnapshot> {
  const started = Date.now();
  try {
    const res = await sharedSuiTransport.graphql<{
      epoch?: { epochId?: number; referenceGasPrice?: string };
      checkpoint?: {
        sequenceNumber?: number;
        timestamp?: string;
        networkTotalTransactions?: string;
      };
    }>(
      network,
      `query ChainPulse {
        epoch {
          epochId
          referenceGasPrice
        }
        checkpoint {
          sequenceNumber
          timestamp
          networkTotalTransactions
        }
      }`,
      {},
      { timeoutMs: 5500, maxRetries: 1 },
    );

    return {
      live: true,
      network,
      epochId: Number(res.data?.epoch?.epochId ?? 0),
      referenceGasPriceMist: String(res.data?.epoch?.referenceGasPrice ?? '1000'),
      checkpoint: Number(res.data?.checkpoint?.sequenceNumber ?? 0),
      checkpointTimestampIso: res.data?.checkpoint?.timestamp ?? null,
      networkTotalTx: String(res.data?.checkpoint?.networkTotalTransactions ?? '0'),
      latencyMs: Math.max(1, Date.now() - started),
      fetchedAtMs: Date.now(),
    };
  } catch (err) {
    return {
      live: false,
      network,
      epochId: 0,
      referenceGasPriceMist: '0',
      checkpoint: 0,
      checkpointTimestampIso: null,
      networkTotalTx: '0',
      latencyMs: Math.max(1, Date.now() - started),
      fetchedAtMs: Date.now(),
      error: err instanceof Error ? err.message : 'Sui GraphQL unreachable',
    };
  }
}

export function startChainHeartbeatSubscription(
  network: SuiNetwork,
  onUpdate: (snap: ChainHeartbeatSnapshot) => void,
  intervalMs = 6500,
): () => void {
  let active = true;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const tick = async () => {
    if (!active) return;
    const isHidden =
      typeof document !== 'undefined' &&
      typeof document.visibilityState === 'string' &&
      document.visibilityState === 'hidden';
    if (!isHidden) {
      const snap = await fetchChainHeartbeatLive(network);
      if (active) onUpdate(snap);
    }
    if (active) {
      timer = setTimeout(() => void tick(), intervalMs);
    }
  };

  const onVis = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      if (timer) clearTimeout(timer);
      void tick();
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVis);
  }
  void tick();

  return () => {
    active = false;
    if (timer) clearTimeout(timer);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVis);
    }
  };
}
