# LOFI CITADEL — Sui Testnet Deployments

**Updated:** 2026-12-23 (Sui CLI `1.86.1-a303423c9359`, Epoch `1322`, Network: `testnet`)  
**Deployer Address:** `0xf33a75cc150c87efdfb0c17c1df5ccc1c0f16c5024b59be2bdf242284b3ba8ff`

## Published Live on Sui Testnet

| Package | Status | Package ID | Tx Digest | Created Objects |
| :--- | :---: | :--- | :--- | :--- |
| **`citadel_core`** | **LIVE TESTNET** | `0x116b99aef1f7f187ebe8d7a7a007befc6e1ba7f125aaa99407eec37f080fdba6` | `5Q67wmk1cobTpf4yZEjwM1Jwg7wHq184PysK19HJNDy6` | `UpgradeCap`: `0x3dc1773547d6fb65254caa71b674b2c85813453b406aebee3aaa2f240ebd4cd0`<br>`AdminCap`: `0x776b99e2ecfb5daa693dc12bc69fb4ad4a2723d86d8f7b46410c074c25daffb1`<br>`ProtocolConfig`: `0xfa684fe0696775dcb6e95b6c77bbc5883587541fe6235b7f05e58c90ef3e9d26` |

- **Exact Gas Cost:** `1,051,000,000` MIST computation + `109,364,000` MIST storage = **`1.160364 SUI`** (`move/citadel_core/Published.toml` written by Sui CLI).
- **Live Explorer:** `https://suiscan.xyz/testnet/tx/5Q67wmk1cobTpf4yZEjwM1Jwg7wHq184PysK19HJNDy6`
- **Live Package:** `https://suiscan.xyz/testnet/object/0x116b99aef1f7f187ebe8d7a7a007befc6e1ba7f125aaa99407eec37f080fdba6`

## Not Yet Published (Pending Testnet Faucet Gas)

| Package | Status | Notes |
| :--- | :---: | :--- |
| `aegis_vault` | Tested (`6/6`) | Needs ~`1.2 SUI` publish gas budget |
| `kiosk_bridge` | Tested (`1/1`) | Needs ~`1.2 SUI` publish gas budget (dry-run min was `1.031 SUI`) |
| `deepbook_forge` | Tested (`4/4`) | Depends on `citadel_core` (`Published.toml` present) |
| `glacial_trials` | Tested (`2/2`) | Depends on `citadel_core` |
| `walrus_oracle` | Tested (`5/5`) | Depends on `citadel_core` |
| `water_steward` | Tested (`3/3`) | Depends on `citadel_core` |
| `yeti_legends` | Tested (`2/2`) | **Display V2 migrated** (`sui::display_registry::new_with_publisher` returning composable `DisplayCap<YetiPass>` — zero Display V1 deprecation warnings) |

## Remaining Wallet Balance & Public RPC Note
- Remaining balance after publishing `citadel_core`: `0.854 SUI` (gasCoin `0x74f4...fd16`) + `0.788 SUI` (address balance) — not enough in either single bucket for another `~1.16 SUI` publish without topping up again.
- **Important 2026 Sui Network Finding:** `https://fullnode.testnet.sui.io:443` returned `-32601` stating *"JSON-RPC on public fullnodes has been deprecated. Please migrate to gRPC or GraphQL endpoints."* Meanwhile **`https://graphql.testnet.sui.io/graphql`** works live (`epochId: 1322`, `referenceGasPrice: 1000`).
