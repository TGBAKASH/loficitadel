/// AEGIS-Q Policy Vault — stores a user's declared Post-Quantum security posture,
/// bounded autonomous-agent spend/slippage cap, emergency pause switch, and
/// anchored ML-DSA-65 / SLH-DSA key fingerprint on Sui.
module aegis_vault::policy_vault;

use sui::clock::Clock;
use sui::event;

const POSTURE_CLASSICAL: u8 = 0;
const POSTURE_HYBRID_MLDSA65: u8 = 1;
const POSTURE_COLD_SLHDSA: u8 = 2;

const MAX_SLIPPAGE_BPS_CAP: u64 = 500;
const MIN_FINGERPRINT_LEN: u64 = 8;
const MAX_FINGERPRINT_LEN: u64 = 128;

const ENotOwner: u64 = 1;
const EInvalidPosture: u64 = 2;
const EDowngradeBlocked: u64 = 3;
const EInvalidFingerprint: u64 = 4;
const EInvalidSlippageCap: u64 = 5;
const EVaultPaused: u64 = 6;
const ESpendCapExceeded: u64 = 7;
const EInvalidCap: u64 = 8;
const EInvalidGuardian: u64 = 9;

public struct PolicyVault has key, store {
    id: UID,
    owner: address,
    guardian: address,
    posture: u8,
    pq_key_fingerprint: vector<u8>,
    daily_spend_cap_mist: u64,
    spent_today_mist: u64,
    last_reset_ms: u64,
    max_slippage_bps: u64,
    paused: bool,
    rotation_count: u64,
    last_receipt_sha256: vector<u8>,
}

public struct VaultCreatedEvent has copy, drop {
    vault_id: ID,
    owner: address,
    posture: u8,
    daily_spend_cap_mist: u64,
}

public struct PostureUpgradedEvent has copy, drop {
    vault_id: ID,
    old_posture: u8,
    new_posture: u8,
    rotation_count: u64,
}

public struct VaultPauseToggledEvent has copy, drop {
    vault_id: ID,
    actor: address,
    paused: bool,
}

public struct ReceiptAnchoredEvent has copy, drop {
    vault_id: ID,
    receipt_sha256: vector<u8>,
}

/// Convenience entry wrapper allowing wallets & CLI to mint an owned PolicyVault in 1 call.
#[allow(lint(self_transfer))]
public fun create_vault_entry(
    guardian: address,
    daily_spend_cap_mist: u64,
    max_slippage_bps: u64,
    clock: &Clock,
    ctx: &mut TxContext,
) {
    let vault = create_vault(guardian, daily_spend_cap_mist, max_slippage_bps, clock, ctx);
    transfer::public_transfer(vault, ctx.sender());
}

public fun create_vault(
    guardian: address,
    daily_spend_cap_mist: u64,
    max_slippage_bps: u64,
    clock: &Clock,
    ctx: &mut TxContext,
): PolicyVault {
    assert!(max_slippage_bps > 0 && max_slippage_bps <= MAX_SLIPPAGE_BPS_CAP, EInvalidSlippageCap);
    assert!(daily_spend_cap_mist > 0, EInvalidCap);
    let uid = object::new(ctx);
    let vault_id = object::uid_to_inner(&uid);
    let owner = ctx.sender();
    assert!(guardian != @0x0 && guardian != owner, EInvalidGuardian);
    event::emit(VaultCreatedEvent {
        vault_id,
        owner,
        posture: POSTURE_CLASSICAL,
        daily_spend_cap_mist,
    });
    PolicyVault {
        id: uid,
        owner,
        guardian,
        posture: POSTURE_CLASSICAL,
        pq_key_fingerprint: vector[],
        daily_spend_cap_mist,
        spent_today_mist: 0,
        last_reset_ms: clock.timestamp_ms(),
        max_slippage_bps,
        paused: false,
        rotation_count: 0,
        last_receipt_sha256: vector[],
    }
}

/// Monotonic upgrade from Classical (0) -> Hybrid ML-DSA-65 (1) -> Cold SLH-DSA (2).
/// Prevents silent downgrade attacks unless explicitly recovered via separate flow.
public fun upgrade_posture(
    vault: &mut PolicyVault,
    new_posture: u8,
    pq_key_fingerprint: vector<u8>,
    ctx: &TxContext,
) {
    assert!(ctx.sender() == vault.owner, ENotOwner);
    assert!(!vault.paused, EVaultPaused);
    assert!(
        new_posture == POSTURE_HYBRID_MLDSA65 || new_posture == POSTURE_COLD_SLHDSA,
        EInvalidPosture,
    );
    assert!(new_posture >= vault.posture, EDowngradeBlocked);
    assert!(
        pq_key_fingerprint.length() >= MIN_FINGERPRINT_LEN
            && pq_key_fingerprint.length() <= MAX_FINGERPRINT_LEN,
        EInvalidFingerprint,
    );

    let old = vault.posture;
    vault.posture = new_posture;
    vault.pq_key_fingerprint = pq_key_fingerprint;
    vault.rotation_count = vault.rotation_count + 1;

    event::emit(PostureUpgradedEvent {
        vault_id: object::id(vault),
        old_posture: old,
        new_posture,
        rotation_count: vault.rotation_count,
    });
}

/// Records bounded autonomous agent spend within the daily cap (resets every 24h).
public fun check_and_consume_budget(
    vault: &mut PolicyVault,
    amount_mist: u64,
    clock: &Clock,
    ctx: &TxContext,
) {
    assert!(ctx.sender() == vault.owner, ENotOwner);
    assert!(!vault.paused, EVaultPaused);
    let now = clock.timestamp_ms();
    if ((now as u128) >= (vault.last_reset_ms as u128) + 86_400_000) {
        vault.spent_today_mist = 0;
        vault.last_reset_ms = now;
    };
    let next_spent = (vault.spent_today_mist as u128) + (amount_mist as u128);
    assert!(next_spent <= (vault.daily_spend_cap_mist as u128), ESpendCapExceeded);
    vault.spent_today_mist = next_spent as u64;
}

/// Owner OR designated guardian can hit the emergency pause immediately.
public fun set_paused(vault: &mut PolicyVault, paused: bool, ctx: &TxContext) {
    let sender = ctx.sender();
    if (paused) {
        assert!(sender == vault.owner || sender == vault.guardian, ENotOwner);
    } else {
        assert!(sender == vault.owner, ENotOwner);
    };
    vault.paused = paused;
    event::emit(VaultPauseToggledEvent {
        vault_id: object::id(vault),
        actor: sender,
        paused,
    });
}

public fun anchor_mission_receipt(
    vault: &mut PolicyVault,
    receipt_sha256: vector<u8>,
    ctx: &TxContext,
) {
    assert!(ctx.sender() == vault.owner, ENotOwner);
    assert!(!vault.paused, EVaultPaused);
    assert!(receipt_sha256.length() == 32, EInvalidFingerprint);
    vault.last_receipt_sha256 = receipt_sha256;
    event::emit(ReceiptAnchoredEvent {
        vault_id: object::id(vault),
        receipt_sha256,
    });
}

public fun posture(vault: &PolicyVault): u8 { vault.posture }
public fun is_paused(vault: &PolicyVault): bool { vault.paused }
public fun rotation_count(vault: &PolicyVault): u64 { vault.rotation_count }
public fun spent_today_mist(vault: &PolicyVault): u64 { vault.spent_today_mist }
public fun daily_spend_cap_mist(vault: &PolicyVault): u64 { vault.daily_spend_cap_mist }
public fun max_slippage_bps(vault: &PolicyVault): u64 { vault.max_slippage_bps }
public fun posture_classical(): u8 { POSTURE_CLASSICAL }
public fun posture_hybrid_mldsa65(): u8 { POSTURE_HYBRID_MLDSA65 }
public fun posture_cold_slhdsa(): u8 { POSTURE_COLD_SLHDSA }
