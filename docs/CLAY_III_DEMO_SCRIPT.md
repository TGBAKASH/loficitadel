# GLACIER (LOFI CITADEL) — CLAY Hackathon III Demo Script & Submission Pack

- **Track:** CLAY Hackathon III (`https://hackathon.lofitheyeti.com`)
- **Runtime Target:** `< 5:00` (`~3:30–4:15` recommended)
- **Live URL (Track A):** `https://loficitadel.tgbakash64.workers.dev`
- **Public GitHub Repo:** `https://github.com/TGBAKASH/loficitadel`
- **Mainnet Proof #1 (Rent Reclaim, 0% fee):** `BJSpWr6BwNXTBdd8LiqwCTA6AeTkK9C8f88EWFSG8KkM` (`+887,901 MIST` net reclaimed)
- **Mainnet Proof #2 (Swap Output Parity):** `7VtBdM8bLBa1G6cxyo7TwKvEZWBXekfPCUNhsiTjRyfe` (`99.7779%` swap output / `99.6588%` all-in after gas)
- **Track B (`move/glacier_guard` v2):** `74/74` Move tests passing — strictly `DEFERRED_AUDIT_MULTISIG` (held pending external audit + 2-of-3 hardware multisig; never hot-wallet published)

## Shot-by-Shot Storyboard (`4:15`)

| Timecode | Route / Scene | Visual Action | Voiceover Cue |
| :--- | :--- | :--- | :--- |
| `0:00–0:25` | **Home (`/`) & Arctic Sanctuary** | Open sunlit Arctic snow daylight landing view, scroll gently into twilight dusk, scan `Trending`, `Net Flow (24h)` (real executed buys − sells), `New Launches`, and `DeepBook Pairs`, and open `/info` glossary tooltip. | *"Meet GLACIER — a non-custodial Sui Mainnet forensics, market intelligence, and pre-sign safety suite with zero wallet required to browse and zero fake fallback data."* |
| `0:25–1:15` | **Universal Inspector (`/check`)** | Check `LOFI` and `BLUB` across Move Authority (`TreasuryCap` immutable / `DenyCap` / `UpgradeCap`), 24h Candles & Wash-Trade Tape, Insider Bubble Cluster Map (`PARTIAL SAMPLE` clearly labeled), `$25–$5,000` Exit Cliff, Direct-Chain Pool Cash vs Paper Depth, Pool Integrity Rules 8 & 9, and Share Card → `Anchor Check Receipt (SHA-256 · Walrus Testnet)`. | *"Paste any contract, wallet, ticker, or URL. GLACIER checks caps directly from Sui validators, runs round-trip exit-tax and LP/creator concentration rules, labels partial samples honestly, and anchors SHA-256 receipts on Walrus Testnet."* |
| `1:15–1:55` | **Rent Refund & Markets (`/markets`)** | Switch to `Rent Refund` (zero default wallet, `0%` fee — cite Mainnet Proof #1 `+887,901 MIST`), then open `/markets` showing `119` verified tokens / `200` filtered AMM pools, DeepBook v3 orderbooks (`27` pools), and official DEX deep-links (`Cetus`, `Aftermath`, `FlowX`, `Momentum`). | *"Reclaim locked storage rent with 0% protocol fee, inspect real DeepBook v3 books, and route through official DEX links — proven live at 99.7779% swap output / 99.6588% all-in after gas."* |
| `1:55–2:45` | **Policy Firewall (`/tribunal`) & `YETI SQUAD` (`/squad`)** | Step through the 4 real Sui incident replays (`Cetus May 2025` honestly labeled out of scope, `Nemo Sep 2025`, `Typus Oct 2025`, `Kai Dec 2026`), click `Run All 15 Checks` (`15/15 Blocked`, `SIMULATED_RED_TEAM`), then click `Test Normal Swap` and open `/squad` (`ML-DSA-65` tamper test). | *"Before signing, test real Sui incident patterns and 15 deterministic local policy mutations. Track B's `glacier_guard v2` passes 74/74 Move tests and stays strictly `DEFERRED_AUDIT_MULTISIG` until audited."* |
| `2:45–3:30` | **Storage (`/archive`), Impact (`/impact`) & Studio** | Inspect 3D Walrus crystal & GF(2⁸) Red Stuff erasure recovery, `ML-KEM-768 + AES-256-GCM` PQ Capsule, the clean-water solar well diorama, and Flurry Studio card exports. | *"Every Walrus crystal runs real Red Stuff recovery and NIST post-quantum encryption alongside transparent clean-water tracking."* |
| `3:30–4:15` | **Developers (`/sdk`), Status (`/ops`) & Close** | Preview keyless composable Edge APIs (`/api/edge/v1/*`), provenance/trust matrix, and close on the live Mainnet proofs + GitHub Actions green checks. | *"Built with 63 Blender 4.2 GLBs, 16 custom GLSL shaders, 74/74 `glacier_guard` Move tests, 343 passing Vitest tests, isolated server-only edge rules, and 0 high npm vulnerabilities. Welcome to GLACIER."* |

## Submission Form Copy
- **Title:** `GLACIER (LOFI CITADEL) — Non-Custodial Sui Token Forensics, Pool Integrity & Pre-Sign Firewall`
- **Short Tagline:** `Live zero-custody Sui Mainnet token checker, 10-rule Pool Integrity Guard, 0%-fee rent refund, DeepBook v3 terminal, Walrus SHA-256 receipts, and AEGIS-Q post-quantum Move safety.`
- **1:1 Logo Spec:** High-contrast `#05090F` abyssal slate badge with faceted cyan/cobalt `#38BDF8` glacial crystal crown and subtle aqua `#2DD4BF` drop core (`1024×1024` PNG).

## Final Verification Checklist (`2026-12-31`)
- [x] Track A live at `https://loficitadel.tgbakash64.workers.dev` with both Mainnet proof transactions verified on-chain
- [x] `move/glacier_guard` v2 passes `74/74` Move tests (`DEFERRED_AUDIT_MULTISIG`); 9 legacy packages in `move/experimental/` pass `50/50` (`QUARANTINED_PROTOTYPE`)
- [x] Vitest passes `48 passed | 1 skipped (49)` files / `343 passed | 17 skipped (360)` tests; Python `pytest` passes `25 passed`; Rust enclave prototype passes `4/4`
- [x] `verify:shaders` passes `16/16`, `verify:zero-rule-leak` passes (`576` dist files, `0` leaks, `forensics.worker=18.7 KB`), `no-fake-fallbacks-check` passes `10/10`, `npm audit --omit=dev --audit-level=high` reports `0 vulnerabilities`
- [ ] Optional manual items: upload submission video (`< 5:00`) to `hackathon.lofitheyeti.com`, complete external Move audit + 2-of-3 hardware multisig before publishing `glacier_guard` v2
