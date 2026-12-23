# LOFI CITADEL — Sui Testnet Deployments

**Updated:** 2026-12-23 (Sui CLI `1.86.1-a303423c9359`, Epoch `1322`, Network: `testnet`)  
**Deployer Address:** `0xf33a75cc150c87efdfb0c17c1df5ccc1c0f16c5024b59be2bdf242284b3ba8ff`

## Published Live on Sui Testnet

| Package | Status | Package ID | Tx Digest | Created Objects |
| :--- | :---: | :--- | :--- | :--- |
| **`citadel_core`** | **LIVE TESTNET** | `0x116b99aef1f7f187ebe8d7a7a007befc6e1ba7f125aaa99407eec37f080fdba6` | `5Q67wmk1cobTpf4yZEjwM1Jwg7wHq184PysK19HJNDy6` | `UpgradeCap`: `0x3dc1773547d6fb65254caa71b674b2c85813453b406aebee3aaa2f240ebd4cd0`<br>`AdminCap`: `0x776b99e2ecfb5daa693dc12bc69fb4ad4a2723d86d8f7b46410c074c25daffb1`<br>`ProtocolConfig`: `0xfa684fe0696775dcb6e95b6c77bbc5883587541fe6235b7f05e58c90ef3e9d26` |
| **`aegis_vault`** | **LIVE TESTNET** | `0x3d275c08ebc2536688222d801c9cae73a54a0cef1644e34d037a63e035f6d770` | `77uUh65vAmKvEggRPAmJquu1SXcCdwiK3pj9mUS8qYn` | `UpgradeCap`: `0x5b643c0ca420bf4a8387d5150ff5b167c20de09068ca3db45d48374cd62357f1`<br>`RegistryAdminCap`: `0x5c5fa7fa04d41d726bba230faa1dc943f43f39a1e85106a9506ca31d31f86d47`<br>`ThreatRegistry` (shared): `0xd67e23da3f79d917bbb391a93aec97d73e0f5e46257f7271c1da0c757b8284f3`<br>Demo `PolicyVault`: `0x51e639448410f28b8878b36804057e123476b84c82e69487b2d6163fd94254c9` (tx `56jTfWRyxzQFwS7A1YvetFmiYaWbZspwvPfZk3rjrPNB`, cap `0.50 SUI/24h`, max slippage `1.50%`) |

- **`citadel_core` Gas:** `1,051,000,000` MIST computation + `109,364,000` MIST storage = **`1.160364 SUI`** (`move/citadel_core/Published.toml`).
- **`aegis_vault` Gas:** `1,085,019,200` MIST (`1.085019 SUI`, Checkpoint `421142162`, `move/aegis_vault/Published.toml`).
- **Live Explorer:**
  - `citadel_core`: `https://suiscan.xyz/testnet/object/0x116b99aef1f7f187ebe8d7a7a007befc6e1ba7f125aaa99407eec37f080fdba6`
  - `aegis_vault`: `https://suiscan.xyz/testnet/object/0x3d275c08ebc2536688222d801c9cae73a54a0cef1644e34d037a63e035f6d770`
  - `aegis_vault` Publish Tx: `https://suiscan.xyz/testnet/tx/77uUh65vAmKvEggRPAmJquu1SXcCdwiK3pj9mUS8qYn`
- **Live Validator Enforcement Proof (`tests/integration/live-network.test.ts`):**
  - `0.10 SUI` spend (`≤ 0.50 SUI` cap) → **`VALIDATOR: SUCCESS`**
  - `5.00 SUI` rogue AI spend (`> 0.50 SUI` cap) → **`MoveAbort #7` (`ESpendCapExceeded`)**
  - Stranger pause attempt (`0x...beef`) → **Blocked by Sui `OBJECT_OWNERSHIP_GUARD`**

## Not Yet Published (Pending Additional Testnet Faucet Gas)

| Package | Status | Notes |
| :--- | :---: | :--- |
| `kiosk_bridge` | Tested (`1/1`) | Needs ~`1.2 SUI` publish gas budget (dry-run min was `1.031 SUI`) |
| `deepbook_forge` | Tested (`4/4`) | Depends on `citadel_core` (`Published.toml` present) |
| `glacial_trials` | Tested (`2/2`) | Depends on `citadel_core` |
| `walrus_oracle` | Tested (`5/5`) | Depends on `citadel_core` |
| `water_steward` | Tested (`3/3`) | Depends on `citadel_core` |
| `yeti_legends` | Tested (`2/2`) | **Display V2 migrated** (`sui::display_registry::new_with_publisher` returning composable `DisplayCap<YetiPass>` — zero Display V1 deprecation warnings) |

## Remaining Wallet Balance & Public RPC Note
- Remaining balance after publishing `citadel_core`: `0.854 SUI` (gasCoin `0x74f4...fd16`) + `0.788 SUI` (address balance) — not enough in either single bucket for another `~1.16 SUI` publish without topping up again.
- **Important 2026 Sui Network Finding:** `https://fullnode.testnet.sui.io:443` returned `-32601` stating *"JSON-RPC on public fullnodes has been deprecated. Please migrate to gRPC or GraphQL endpoints."* Meanwhile **`https://graphql.testnet.sui.io/graphql`** works live (`epochId: 1322`, `referenceGasPrice: 1000`).
