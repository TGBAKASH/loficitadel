/// Shared error code registry and helper accessors for the Lofi Citadel
/// protocol suite.
///
/// Code ranges reserved across all 7 Move packages:
/// - `1000..1099`: `citadel_core` (config, timelock, circuit breaker, registry)
/// - `2000..2099`: `walrus_oracle` (blob proofs, DAG lineage, attestations)
/// - `3000..3099`: `yeti_legends` (YetiPass NFT, XP caps, quests, referrals)
/// - `4000..4099`: `deepbook_forge` (impact splits, dust forge, intent vault)
/// - `5000..5099`: `water_steward` (donations, badges, clean water facilities)
/// - `6000..6099`: `glacial_trials` (commit-reveal arena, AI sparring)
/// - `7000..7099`: `kiosk_bridge` (kiosk custody checks, perk attestations)
module citadel_core::errors;

// --- citadel_core error codes (1000..1099) ---
const ENotAdmin: u64 = 1000;
const EProtocolPaused: u64 = 1001;
const EProtocolAlreadyPaused: u64 = 1002;
const EProtocolNotPaused: u64 = 1003;
const EVersionMismatch: u64 = 1004;
const EInvalidVersionUpgrade: u64 = 1005;
const EFeeBpsOutOfRange: u64 = 1006;
const EFeeBpsExceedsMaxCap: u64 = 1007;
const EInvalidTimelockDelay: u64 = 1008;
const EUpdateNotFound: u64 = 1009;
const EUpdateNotReady: u64 = 1010;
const EUpdateAlreadyExecuted: u64 = 1011;
const EUpdateCancelled: u64 = 1012;
const EInvalidUpdateKind: u64 = 1013;
const EZeroAddress: u64 = 1014;
const EEmptyModuleKey: u64 = 1015;
const EArithmeticOverflow: u64 = 1016;
const EAlreadyAuthorized: u64 = 1017;
const ENotAuthorized: u64 = 1018;
const EModuleKeyAlreadyRegistered: u64 = 1019;
const EModuleKeyNotFound: u64 = 1020;
const EInvalidBpsBounds: u64 = 1021;
const EEmptyReason: u64 = 1022;
const EMissingUpdatePayload: u64 = 1023;
const ERegistryVersionMismatch: u64 = 1024;
const EInvalidPackageId: u64 = 1025;
const EMaxAuthorizedReached: u64 = 1026;
const EInvalidConfigCap: u64 = 1027;
const EInvalidRegistryCap: u64 = 1028;
const EZeroAmount: u64 = 1029;

/// Maximum global safe BPS value (100% = 10,000 bps).
const BPS_DENOMINATOR: u64 = 10_000;

/// Absolute hard ceiling on protocol fee splits (500 bps = 5.00%).
const HARD_MAX_FEE_BPS: u64 = 500;

/// Minimum allowed impact split when an impact fee is enabled (100 bps = 1.00%).
const DEFAULT_MIN_IMPACT_BPS: u64 = 100;

/// Canonical 24-hour timelock duration in milliseconds.
const DEFAULT_TIMELOCK_MS: u64 = 86_400_000;

/// Minimum timelock floor to prevent bypassing governance delay (1 hour).
const MIN_TIMELOCK_MS: u64 = 3_600_000;

/// Maximum timelock ceiling to prevent permanently bricking updates (30 days).
const MAX_TIMELOCK_MS: u64 = 2_592_000_000;

/// Official Lofi Foundation Clean Water Treasury on Sui.
const FOUNDATION_TREASURY: address =
    @0xb1a99b2135e594ed62506352a79362a146dda11398cacb187cb42533b66ce69c;

/// Maximum u64 represented in u128 for overflow assertions.
const MAX_U64_AS_U128: u128 = 18_446_744_073_709_551_615;

// --- Constants accessors ---

public fun bps_denominator(): u64 { BPS_DENOMINATOR }
public fun hard_max_fee_bps(): u64 { HARD_MAX_FEE_BPS }
public fun default_min_impact_bps(): u64 { DEFAULT_MIN_IMPACT_BPS }
public fun default_timelock_ms(): u64 { DEFAULT_TIMELOCK_MS }
public fun min_timelock_ms(): u64 { MIN_TIMELOCK_MS }
public fun max_timelock_ms(): u64 { MAX_TIMELOCK_MS }
public fun foundation_treasury(): address { FOUNDATION_TREASURY }
public fun max_u64_as_u128(): u128 { MAX_U64_AS_U128 }

// --- Error code accessors ---

public fun e_not_admin(): u64 { ENotAdmin }
public fun e_protocol_paused(): u64 { EProtocolPaused }
public fun e_protocol_already_paused(): u64 { EProtocolAlreadyPaused }
public fun e_protocol_not_paused(): u64 { EProtocolNotPaused }
public fun e_version_mismatch(): u64 { EVersionMismatch }
public fun e_invalid_version_upgrade(): u64 { EInvalidVersionUpgrade }
public fun e_fee_bps_out_of_range(): u64 { EFeeBpsOutOfRange }
public fun e_fee_bps_exceeds_max_cap(): u64 { EFeeBpsExceedsMaxCap }
public fun e_invalid_timelock_delay(): u64 { EInvalidTimelockDelay }
public fun e_update_not_found(): u64 { EUpdateNotFound }
public fun e_update_not_ready(): u64 { EUpdateNotReady }
public fun e_update_already_executed(): u64 { EUpdateAlreadyExecuted }
public fun e_update_cancelled(): u64 { EUpdateCancelled }
public fun e_invalid_update_kind(): u64 { EInvalidUpdateKind }
public fun e_zero_address(): u64 { EZeroAddress }
public fun e_empty_module_key(): u64 { EEmptyModuleKey }
public fun e_arithmetic_overflow(): u64 { EArithmeticOverflow }
public fun e_already_authorized(): u64 { EAlreadyAuthorized }
public fun e_not_authorized(): u64 { ENotAuthorized }
public fun e_module_key_already_registered(): u64 { EModuleKeyAlreadyRegistered }
public fun e_module_key_not_found(): u64 { EModuleKeyNotFound }
public fun e_invalid_bps_bounds(): u64 { EInvalidBpsBounds }
public fun e_empty_reason(): u64 { EEmptyReason }
public fun e_missing_update_payload(): u64 { EMissingUpdatePayload }
public fun e_registry_version_mismatch(): u64 { ERegistryVersionMismatch }
public fun e_invalid_package_id(): u64 { EInvalidPackageId }
public fun e_max_authorized_reached(): u64 { EMaxAuthorizedReached }
public fun e_invalid_config_cap(): u64 { EInvalidConfigCap }
public fun e_invalid_registry_cap(): u64 { EInvalidRegistryCap }
public fun e_zero_amount(): u64 { EZeroAmount }

/// Safe BPS multiplication using `u128` intermediate math.
/// Aborts on invalid BPS (> 10,000) or if the result overflows `u64`.
public fun safe_mul_bps(amount: u64, bps: u64): u64 {
    assert!(bps <= BPS_DENOMINATOR, EFeeBpsOutOfRange);
    let result = ((amount as u128) * (bps as u128)) / (BPS_DENOMINATOR as u128);
    assert!(result <= MAX_U64_AS_U128, EArithmeticOverflow);
    result as u64
}

/// Safe `u64` addition that aborts with `EArithmeticOverflow` instead of
/// relying on opaque VM arithmetic traps.
public fun safe_add_u64(a: u64, b: u64): u64 {
    let sum = (a as u128) + (b as u128);
    assert!(sum <= MAX_U64_AS_U128, EArithmeticOverflow);
    sum as u64
}

/// Safe `mul_div` using `u128` intermediates: `(a * b) / denom`.
public fun safe_mul_div(a: u64, b: u64, denom: u64): u64 {
    assert!(denom > 0, EZeroAmount);
    let prod = (a as u128) * (b as u128);
    let result = prod / (denom as u128);
    assert!(result <= MAX_U64_AS_U128, EArithmeticOverflow);
    result as u64
}
