import type { VerifiedDualFetchResult } from '@lofi-citadel/walrus-sdk';

export type WalrusLoadNetworkMode = 'mainnet' | 'testnet' | 'sandbox';

export interface WalrusBlobLoadResult {
  readonly ok: boolean;
  readonly blobId?: string;
  readonly dataOrigin?: 'LIVE_MAINNET' | 'LIVE_TESTNET' | 'LOCAL_SANDBOX';
  readonly liveWalrusMsg?: string;
  readonly verifyNote?: string | null;
  readonly toast: {
    readonly tone: 'success' | 'warning' | 'info';
    readonly title: string;
    readonly message: string;
  };
}

export type DualFetchFn = (
  blobId: string,
  network: 'mainnet' | 'testnet',
) => Promise<VerifiedDualFetchResult>;

export async function verifyWalrusBlobDualWithFallback(
  targetId: string,
  networkMode: WalrusLoadNetworkMode,
  fetchDual: DualFetchFn,
): Promise<{ res: VerifiedDualFetchResult; network: 'mainnet' | 'testnet' }> {
  const clean = targetId.trim();
  const primaryNet: 'mainnet' | 'testnet' = networkMode === 'testnet' ? 'testnet' : 'mainnet';
  const altNet: 'mainnet' | 'testnet' = primaryNet === 'mainnet' ? 'testnet' : 'mainnet';
  try {
    const res = await fetchDual(clean, primaryNet);
    return { res, network: primaryNet };
  } catch {
    const res = await fetchDual(clean, altNet);
    return { res, network: altNet };
  }
}

export async function executeWalrusBlobLoad(params: {
  draftId: string;
  activeBlobId: string;
  networkMode: WalrusLoadNetworkMode;
  fetchDual: DualFetchFn;
  nowMs?: () => number;
}): Promise<WalrusBlobLoadResult> {
  const id = params.draftId.trim() || params.activeBlobId.trim();
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(id)) {
    return {
      ok: false,
      toast: { tone: 'warning', title: 'Invalid Blob ID', message: 'Use 16-128 base64url chars.' },
    };
  }
  if (params.networkMode !== 'sandbox') {
    try {
      const clock = params.nowMs ?? (() => performance.now());
      const started = clock();
      const { res, network } = await verifyWalrusBlobDualWithFallback(id, params.networkMode, params.fetchDual);
      const origin = network === 'mainnet' ? 'LIVE_MAINNET' : 'LIVE_TESTNET';
      const latencyMs = Math.max(1, Math.round(clock() - started));
      return {
        ok: true,
        blobId: id,
        dataOrigin: origin,
        liveWalrusMsg: `${origin} · ${res.bytes.byteLength}B · ${latencyMs}ms`,
        verifyNote: `${origin} · ${res.quorumNote} · sha=${res.sha256Hex.slice(0, 14)}…`,
        toast: {
          tone: 'success',
          title: `Live Walrus Blob Fetched (${network})`,
          message: `${res.bytes.byteLength}B verified.`,
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'blob unavailable';
      return {
        ok: false,
        liveWalrusMsg: `Live fetch failed on Mainnet & Testnet: ${msg}`,
        verifyNote: null,
        toast: { tone: 'warning', title: 'Live Walrus Blob Unavailable', message: msg },
      };
    }
  }
  return {
    ok: true,
    blobId: id,
    dataOrigin: 'LOCAL_SANDBOX',
    liveWalrusMsg: 'Receipt compiled locally (offline mode).',
    verifyNote: null,
    toast: { tone: 'info', title: 'Walrus Proof Loaded', message: id.slice(0, 18) },
  };
}
