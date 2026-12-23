# LOFI CITADEL — 7 Sui Move 2024 Packages

| Package | Role | Error Range |
| :--- | :--- | :--- |
| `citadel_core` | `ProtocolConfig`, `AdminCap`, 24h timelock, `CircuitBreaker`, BPS caps | `1001–1099` |
| `walrus_oracle` | `WalrusBlobProof`, DAG edges, audit superseding chains, attestations | `2001–2099` |
| `yeti_legends` | Dynamic `YetiPass` NFT (`sui::display`), capped XP, quests, referrals | `3001–3099` |
| `deepbook_forge` | Atomic `1%–5%` Foundation water split, `ForgeReceipt`, DCA/limit escrow | `4001–4099` |
| `water_steward` | Evolving `WaterStewardBadge`, `donate_sui`, well facility milestones | `5001–5099` |
| `glacial_trials` | Blake2b-256 commit-reveal 1v1 PvP escrow (`180s` timeout), `sui::random` sparring | `6001–6099` |
| `kiosk_bridge` | Zero-custody Kiosk ownership verification & Mystic Yeti perk bitmask | `7001–7099` |

## Publish Order (Testnet / Mainnet)
1. `citadel_core` (update published address in downstream `Move.toml`)
2. `walrus_oracle`, `yeti_legends`, `deepbook_forge`, `water_steward`, `glacial_trials`
3. `kiosk_bridge` (standalone)
