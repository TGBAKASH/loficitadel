# LOFI CITADEL — Move 2024 Security Audit Notes

> [!NOTE]
> All 7 packages are authored in **Sui Move 2024 (`edition = "2024.beta"`)** with strict error registries, `u128` overflow-safe arithmetic, capability/witness access control, 24-hour timelocks, and emergency circuit breakers. Live Testnet `Package ID` values: `[TBD upon sui client publish]`.

## Package Matrix & Core Invariants

| Package | Error Codes | Critical Invariants |
| :--- | :--- | :--- |
| `citadel_core` | `1001–1099` | `split_bps ∈ [100, 500]` (1%–5%); 24h (`86,400,000 ms`) timelock on config mutations; `AdminCap`-gated pause circuit breaker; authorized module registry. |
| `walrus_oracle` | `2001–2099` | `content_kind ∈ [0..4]`; unique blob-ID index preventing duplicate anchors; immutable superseding chain (`previous_proof_id`); quorum attestations. |
| `yeti_legends` | `3001–3099` | `MAX_DAILY_XP = 5,000` cap per day; authorized XP source allowlist; once-only quest receipts keyed by `pass_id:quest_key`; self-referral hard abort; `sui::display` Walrus URL template. |
| `deepbook_forge` | `4001–4099` | Exact `u128` BPS split math (`gross * split_bps / 10_000`) routing directly to `0xb1a9…69c`; slippage floor `routed >= min_routed_floor`; cancelable/expirable non-custodial intent escrow. |
| `water_steward` | `5001–5099` | Non-zero donation check; direct pass-through to verified Foundation treasury; evolving `Bronze/Silver/Gold/Glacier` badge tiers; `65,000 L/day` benchmark metadata; Walrus certificate binding. |
| `glacial_trials` | `6001–6099` | Blake2b-256 `stance \|\| salt` commitment verification; self-match prohibited; stake parity asserted; `180_000 ms` anti-griefing reveal timeout claim; draw splits pot evenly; `sui::random` entry sparring trophy. |
| `kiosk_bridge` | `7001–7099` | Zero-custody Kiosk check (`kiosk::has_access` + `kiosk::has_item_with_type`); never withdraws user NFTs; deterministic perk bitmask (`1/3/7/15`). |

## Known Limitations & Mainnet Hardening Checklist
1. Execute `sui move test` across all 7 packages in CI/local with `sui` CLI installed.
2. Replace single `AdminCap` holder with a multi-sig (3-of-5) or Sui DAO governance object prior to Mainnet launch.
3. Obtain independent third-party audit (MoveBit / OtterSec) focusing on `glacial_trials` timeout edge cases and `yeti_legends` witness upgrade safety.
4. Bind deployed `citadel_core` Package ID into downstream `Move.toml` manifests before publishing dependent packages.
