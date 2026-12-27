# Experimental Hackathon Move Packages (Non-Mainnet)

These 9 original hackathon packages were preserved from GLACIER's earlier builds and moved here so auditors, HackenProof reviewers, and grant committees can focus 100% on the single lean Mainnet target package: **[`move/glacier_guard`](../glacier_guard/)**.

**None of the packages in `move/experimental/` are deployed to Sui Mainnet.**

- `aegis_vault` — earlier PolicyVault + threat registry draft (Testnet)
- `yeti_tribunal` — earlier AgentVault + `0x2::nitro_attestation` draft (Testnet; awaits AWS Nitro EC2 enclave)
- `citadel_core`, `deepbook_forge`, `glacial_trials`, `kiosk_bridge`, `walrus_oracle`, `water_steward`, `yeti_legends` — hackathon ecosystem prototypes

All packages remain pinned to `edition = "2024"` and exact Sui framework commit `a303423c935923b65499483aaf0a6c53b376cf37`, and continue to be compiled and tested by CI.
