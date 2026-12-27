/// GLACIER Guard — Lean, Auditable Sui Mainnet Pre-Sign Policy Vault
/// & Verifiable Audit Receipt Registry.
///
/// Mainnet Production Standards Applied (`docs.sui.io` + SlowMist Primer):
///   1. Strict Capability Pattern (`AdminCap` / `VaultOwnerCap`, zero raw `sender == @addr` admin checks)
///   2. Shared Object Versioning (`version: u64` + `migrate()` guarded by `&AdminCap`)
///   3. Bounded Object Sizes (unbounded nonces & receipts live inside `sui::table::Table`, never growing `vector`s)
///   4. Separation of Duties (`guardian != @0x0 && guardian != owner`)
///   5. Checked `u128` Arithmetic Only (zero bit-shift overflow helpers)
///   6. Complete Structured Events for Off-Chain Indexing & Alerting
module glacier_guard::guard_vault;

use sui::clock::Clock;
use sui::event;
use sui::table::{Self, Table};

const CURRENT_VERSION: u64 = 1;
const DAY_MS: u128 = 86_400_000;
const MAX_SLIPPAGE_BPS: u64 = 500;
const SHA256_LEN: u64 = 32;
const MIN_NONCE_LEN: u64 = 8;
const MAX_NONCE_LEN: u64 = 64;
const MAX_BLOB_ID_LEN: u64 = 128;

// Error codes
const EWrongVersion: u64 = 1;
const ENotAuthorized: u64 = 2;
const EVaultPaused: u64 = 3;
const EVaultRevoked: u64 = 4;
const EInvalidGuardian: u64 = 5;
const EInvalidRecipient: u64 = 6;
const EInvalidAmount: u64 = 7;
const EInvalidSlippage: u64 = 8;
const ESpendCapExceeded: u64 = 9;
const EPolicyExpired: u64 = 10;
const EInvalidNonce: u64 = 11;
const ENonceReplayed: u64 = 12;
const EInvalidHashLength: u64 = 13;
const EInvalidBlobIdLength: u64 = 14;
const EDuplicateReceipt: u64 = 15;
const ERegistryPaused: u64 = 16;
const EWrongVaultBinding: u64 = 17;
const EInvalidVersionUpgrade: u64 = 18;

/// Governance capability — transfer immediately to a 2-of-3 hardware multisig on Mainnet.
public struct AdminCap has key, store {
    id: UID,
}

/// Per-vault owner capability bound strictly to one `GuardVault` ID.
public struct VaultOwnerCap has key, store {
    id: UID,
    vault_id: ID,
}

/// Immutable receipt record anchored inside `GuardRegistry::receipts` Table.
public struct ReceiptRecord has copy, drop, store {
    vault_id: ID,
    receipt_sha256: vector<u8>,
    walrus_blob_id: vector<u8>,
    anchored_at_ms: u64,
    anchored_by: address,
}

/// Shared versioned registry storing verifiable SHA-256 + Walrus audit receipts.
public struct GuardRegistry has key {
    id: UID,
    version: u64,
    paused: bool,
    receipt_count: u64,
    receipts: Table<vector<u8>, ReceiptRecord>,
}

/// Restricted autonomous-agent / user pre-sign spend policy vault.
public struct GuardVault has key, store {
    id: UID,
    version: u64,
    owner: address,
    guardian: address,
    approved_recipient: address,
    daily_spend_cap_mist: u64,
    spent_today_mist: u64,
    last_reset_ms: u64,
    max_slippage_bps: u64,
    paused: bool,
    revoked: bool,
    execution_count: u64,
    used_nonces: Table<vector<u8>, bool>,
}

// Structured Events
public struct RegistryMigratedEvent has copy, drop {
    registry_id: ID,
    old_version: u64,
    new_version: u64,
}

public struct RegistryPauseEvent has copy, drop {
    registry_id: ID,
    paused: bool,
}

public struct VaultCreatedEvent has copy, drop {
    vault_id: ID,
    owner: address,
    guardian: address,
    daily_spend_cap_mist: u64,
    max_slippage_bps: u64,
}

public struct BudgetConsumedEvent has copy, drop {
    vault_id: ID,
    recipient: address,
    amount_mist: u64,
    slippage_bps: u64,
    spent_today_mist: u64,
    execution_count: u64,
    nonce: vector<u8>,
    policy_hash: vector<u8>,
}

public struct VaultPauseEvent has copy, drop {
    vault_id: ID,
    paused: bool,
    revoked: bool,
    actor: address,
}

public struct AuditReceiptAnchoredEvent has copy, drop {
    registry_id: ID,
    vault_id: ID,
    receipt_sha256: vector<u8>,
    walrus_blob_id: vector<u8>,
    anchored_at_ms: u64,
    anchored_by: address,
}

#[allow(lint(share_owned))]
fun init(ctx: &mut TxContext) {
    transfer::public_transfer(AdminCap { id: object::new(ctx) }, ctx.sender());
    transfer::share_object(GuardRegistry {
        id: object::new(ctx),
        version: CURRENT_VERSION,
        paused: false,
        receipt_count: 0,
        receipts: table::new(ctx),
    });
}

/// Pause or unpause global receipt anchoring during an incident response.
public fun set_registry_paused(
    registry: &mut GuardRegistry,
    _admin: &AdminCap,
    paused: bool,
) {
    assert!(registry.version == CURRENT_VERSION, EWrongVersion);
    registry.paused = paused;
    event::emit(RegistryPauseEvent {
        registry_id: object::id(registry),
        paused,
    });
}

/// Explicit monotonic shared-object migration hook for future package upgrades.
public fun migrate_registry(
    registry: &mut GuardRegistry,
    _admin: &AdminCap,
    new_version: u64,
) {
    assert!(new_version > registry.version, EInvalidVersionUpgrade);
    let old_version = registry.version;
    registry.version = new_version;
    event::emit(RegistryMigratedEvent {
        registry_id: object::id(registry),
        old_version,
        new_version,
    });
}

/// Create a restricted policy vault with a distinct guardian (separation of duties).
public fun create_vault(
    guardian: address,
    approved_recipient: address,
    daily_spend_cap_mist: u64,
    max_slippage_bps: u64,
    clock: &Clock,
    ctx: &mut TxContext,
): (GuardVault, VaultOwnerCap) {
    let owner = ctx.sender();
    assert!(guardian != @0x0 && guardian != owner, EInvalidGuardian);
    assert!(approved_recipient != @0x0, EInvalidRecipient);
    assert!(daily_spend_cap_mist > 0, EInvalidAmount);
    assert!(max_slippage_bps > 0 && max_slippage_bps <= MAX_SLIPPAGE_BPS, EInvalidSlippage);

    let uid = object::new(ctx);
    let vault_id = object::uid_to_inner(&uid);
    let vault = GuardVault {
        id: uid,
        version: CURRENT_VERSION,
        owner,
        guardian,
        approved_recipient,
        daily_spend_cap_mist,
        spent_today_mist: 0,
        last_reset_ms: clock.timestamp_ms(),
        max_slippage_bps,
        paused: false,
        revoked: false,
        execution_count: 0,
        used_nonces: table::new(ctx),
    };
    let cap = VaultOwnerCap {
        id: object::new(ctx),
        vault_id,
    };

    event::emit(VaultCreatedEvent {
        vault_id,
        owner,
        guardian,
        daily_spend_cap_mist,
        max_slippage_bps,
    });
    (vault, cap)
}

/// Validate and record a single policy-bounded execution step.
/// Enforces: version, non-revoked, non-paused, owner cap binding, TTL active,
/// non-zero amount, slippage ceiling, approved recipient, unique bounded nonce,
/// 32-byte policy hash, and checked `u128` 24h rolling cap.
public fun authorize_and_consume(
    vault: &mut GuardVault,
    owner_cap: &VaultOwnerCap,
    recipient: address,
    amount_mist: u64,
    slippage_bps: u64,
    expires_at_ms: u64,
    nonce: vector<u8>,
    policy_hash: vector<u8>,
    clock: &Clock,
) {
    assert!(vault.version == CURRENT_VERSION, EWrongVersion);
    assert!(owner_cap.vault_id == object::id(vault), EWrongVaultBinding);
    assert!(!vault.revoked, EVaultRevoked);
    assert!(!vault.paused, EVaultPaused);

    let now = clock.timestamp_ms();
    assert!(now <= expires_at_ms, EPolicyExpired);
    assert!(amount_mist > 0, EInvalidAmount);
    assert!(slippage_bps <= vault.max_slippage_bps, EInvalidSlippage);
    assert!(recipient == vault.approved_recipient, EInvalidRecipient);
    assert!(nonce.length() >= MIN_NONCE_LEN && nonce.length() <= MAX_NONCE_LEN, EInvalidNonce);
    assert!(!vault.used_nonces.contains(nonce), ENonceReplayed);
    assert!(policy_hash.length() == SHA256_LEN, EInvalidHashLength);

    if ((now as u128) >= (vault.last_reset_ms as u128) + DAY_MS) {
        vault.spent_today_mist = 0;
        vault.last_reset_ms = now;
    };

    let next_total = (vault.spent_today_mist as u128) + (amount_mist as u128);
    assert!(next_total <= (vault.daily_spend_cap_mist as u128), ESpendCapExceeded);

    vault.used_nonces.add(nonce, true);
    vault.spent_today_mist = next_total as u64;
    vault.execution_count = vault.execution_count + 1;

    event::emit(BudgetConsumedEvent {
        vault_id: object::id(vault),
        recipient,
        amount_mist,
        slippage_bps,
        spent_today_mist: vault.spent_today_mist,
        execution_count: vault.execution_count,
        nonce,
        policy_hash,
    });
}

/// Guardian OR owner may pause immediately; ONLY holder of bound `VaultOwnerCap` may unpause.
public fun pause_vault(vault: &mut GuardVault, ctx: &TxContext) {
    assert!(vault.version == CURRENT_VERSION, EWrongVersion);
    let sender = ctx.sender();
    assert!(sender == vault.owner || sender == vault.guardian, ENotAuthorized);
    vault.paused = true;
    event::emit(VaultPauseEvent {
        vault_id: object::id(vault),
        paused: true,
        revoked: vault.revoked,
        actor: sender,
    });
}

public fun unpause_vault(
    vault: &mut GuardVault,
    owner_cap: &VaultOwnerCap,
    ctx: &TxContext,
) {
    assert!(vault.version == CURRENT_VERSION, EWrongVersion);
    assert!(owner_cap.vault_id == object::id(vault), EWrongVaultBinding);
    assert!(!vault.revoked, EVaultRevoked);
    vault.paused = false;
    event::emit(VaultPauseEvent {
        vault_id: object::id(vault),
        paused: false,
        revoked: vault.revoked,
        actor: ctx.sender(),
    });
}

/// Permanently revoke autonomous authority (irreversible emergency kill switch).
public fun revoke_vault(vault: &mut GuardVault, ctx: &TxContext) {
    assert!(vault.version == CURRENT_VERSION, EWrongVersion);
    let sender = ctx.sender();
    assert!(sender == vault.owner || sender == vault.guardian, ENotAuthorized);
    vault.revoked = true;
    vault.paused = true;
    event::emit(VaultPauseEvent {
        vault_id: object::id(vault),
        paused: true,
        revoked: true,
        actor: sender,
    });
}

/// Anchor an immutable SHA-256 + Walrus blob ID audit receipt in bounded `Table` storage.
public fun anchor_audit_receipt(
    registry: &mut GuardRegistry,
    vault: &GuardVault,
    owner_cap: &VaultOwnerCap,
    receipt_sha256: vector<u8>,
    walrus_blob_id: vector<u8>,
    clock: &Clock,
    ctx: &TxContext,
) {
    assert!(registry.version == CURRENT_VERSION, EWrongVersion);
    assert!(!registry.paused, ERegistryPaused);
    assert!(vault.version == CURRENT_VERSION, EWrongVersion);
    assert!(owner_cap.vault_id == object::id(vault), EWrongVaultBinding);
    assert!(receipt_sha256.length() == SHA256_LEN, EInvalidHashLength);
    assert!(
        walrus_blob_id.length() > 0 && walrus_blob_id.length() <= MAX_BLOB_ID_LEN,
        EInvalidBlobIdLength,
    );
    assert!(!registry.receipts.contains(receipt_sha256), EDuplicateReceipt);

    let now = clock.timestamp_ms();
    let actor = ctx.sender();
    let vault_id = object::id(vault);
    registry.receipts.add(
        receipt_sha256,
        ReceiptRecord {
            vault_id,
            receipt_sha256,
            walrus_blob_id,
            anchored_at_ms: now,
            anchored_by: actor,
        },
    );
    registry.receipt_count = registry.receipt_count + 1;

    event::emit(AuditReceiptAnchoredEvent {
        registry_id: object::id(registry),
        vault_id,
        receipt_sha256,
        walrus_blob_id,
        anchored_at_ms: now,
        anchored_by: actor,
    });
}

// Read-only accessors
public fun registry_version(r: &GuardRegistry): u64 { r.version }
public fun registry_paused(r: &GuardRegistry): bool { r.paused }
public fun receipt_count(r: &GuardRegistry): u64 { r.receipt_count }
public fun has_receipt(r: &GuardRegistry, sha: vector<u8>): bool { r.receipts.contains(sha) }

public fun vault_version(v: &GuardVault): u64 { v.version }
public fun spent_today_mist(v: &GuardVault): u64 { v.spent_today_mist }
public fun daily_spend_cap_mist(v: &GuardVault): u64 { v.daily_spend_cap_mist }
public fun execution_count(v: &GuardVault): u64 { v.execution_count }
public fun is_paused(v: &GuardVault): bool { v.paused }
public fun is_revoked(v: &GuardVault): bool { v.revoked }

#[test_only]
public fun init_for_testing(ctx: &mut TxContext) {
    init(ctx);
}
