# LOFI CITADEL — Open-Source Embeddable SDK & API Guide

## 1. `@lofi-citadel/embed-walrus-3d`
Drop an interactive, refracting 3D Walrus Blob crystal into any React or vanilla TypeScript web app.

```tsx
import { WalrusCrystal3D } from '@lofi-citadel/embed-walrus-3d';

export function ArtifactPreview({ blobId }: { blobId: string }) {
  return (
    <WalrusCrystal3D
      blobId={blobId}
      size={320}
      explode={0.25}
      interactive
      theme="arctic"
    />
  );
}
```

Vanilla mount helper:
```ts
import { mountWalrusCrystal } from '@lofi-citadel/embed-walrus-3d';

const handle = mountWalrusCrystal(document.getElementById('crystal')!, {
  blobId: 'demo_blob_lofi_citadel_v1_0001',
  autoRotate: true,
});
// handle.setExplode(0.6);
// handle.dispose();
```

## 2. `@lofi-citadel/embed-sui-shield`
Headless Move capability auditor & risk badge widget for wallets, DEXs, and explorers.

```ts
import { auditCoinPackage } from '@lofi-citadel/embed-sui-shield';

const audit = await auditCoinPackage(
  '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503',
  { network: 'mainnet' },
);
console.log(audit.grade, audit.overallScore, audit.treasuryCapBurned);
```

## 3. REST & WebSocket Endpoints (`services/api-gateway`, default `127.0.0.1:8010`)
- `GET /api/health` — service, SQLite WAL & AI socket health
- `GET /api/openapi.json` — live OpenAPI 3.1 schema
- `GET /api/squad/presets` — 5 specialist Yeti agents & mission presets
- `POST /api/squad/mission` — launch `check_before_ape`, `quantum_audit`, `red_team`, `glow_up`, `make_viral`, or `custom` swarm missions
- `GET /api/walrus/blobs/:blobId` — metadata + crystal blueprint
- `POST /api/walrus/blobs` — pin mission/audit/certificate crystal metadata
- `POST /api/walrus/redstuff/simulate` — GF(256) 2D erasure-coding recovery run
- `GET /api/threats` & `POST /api/threats` — Crowd-Immune Threat Crystal Network (`ML-DSA-65` verified)
- `POST /api/threats/:id/dispute` — anti-Sybil dispute vote (1 per actor IP, quarantine at 3)
- `GET /api/deepbook/book/:poolKey` — live/snapshot L2 depth + whale walls
- `GET /api/deepbook/quotes` — DeepBook v3 vs Cetus/Turbos/Aftermath route comparison
- `POST /api/deepbook/dust-simulate` — strict Zod-validated Dust-to-`$LOFI` + water split dry-run
- `POST /api/shield/audit` — Move capability audit & 3D graph topology
- `POST /api/shield/spam-scan` — bounded (≤ 50 items) homoglyph & phishing scanner
- `GET /api/foundation/summary` — Lofi Foundation 5-country clean-water metrics
- `POST /api/ai/copilot` — prompt-hardened AI Copilot proxy
- `GET /api/live/{package,exposure,balances,yetis}/:network/:id` — cached read-only Sui RPC/GraphQL endpoints (`mainnet` | `testnet`)
- `GET /api/live/deepbook/:network/:poolKey` & `GET /api/live/walrus/:network/:blobId` — cached read-only DeepBook & Walrus proxies
- `GET /api/live/foundation/:network` & `POST /api/live/dryrun/:network` — live treasury & raw tx dry-run firewall
- `GET /api/ops/telemetry` & `POST /api/ops/circuit-breaker` — admin-token-gated telemetry & pause switch
- `POST /api/webhooks/verify` — HMAC-SHA256 + timestamp + nonce replay verifier
- `WS /ws` — Origin-allowlisted real-time channels (`deepbook`, `foundation`, `trials`, `telemetry`, `alert`)

## 4. HMAC Webhook Signature Verification
Every inbound/outbound signed webhook includes `X-Citadel-Timestamp`, `X-Citadel-Nonce`, and `X-Citadel-Signature: sha256=<hex>` computed over `${timestamp}.${nonce}.${rawBody}` (or `${timestamp}.${rawBody}` without nonce):

```ts
import crypto from 'node:crypto';

export function verifyWebhook(secret: string, ts: string, nonce: string, rawBody: string, sig: string): boolean {
  const ageMs = Math.abs(Date.now() - Number(ts));
  if (!Number.isFinite(ageMs) || ageMs > 5 * 60 * 1000) return false;
  const payload = nonce ? `${ts}.${nonce}.${rawBody}` : `${ts}.${rawBody}`;
  const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(payload).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(sig);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
```
