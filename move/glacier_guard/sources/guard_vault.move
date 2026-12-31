/// GLACIER Guard v2 — Lean, Auditable Sui Mainnet Pre-Sign Policy Vault,
/// Scoped Agent Authorization, Generic Custody Escape Hatch & Audit Receipt Registry.
///
/// Mainnet Production Standards Applied (`docs.sui.io` + SlowMist Primer):
///   1. Strict Capability Pattern ONLY (`AdminCap`, `VaultOwnerCap`, `GuardianCap`, `AgentCap`).
///      ZERO raw `sender == @addr` checks — transferring `VaultOwnerCap` or rotating `GuardianCap`
///      immediately strips old addresses/caps of ALL pause/revoke/admin power.
///   2. Shared Object Versioning & Explicit Migrations (`migrate_registry` AND `migrate_vault`)
///      so package upgrades never brick existing vaults.
///   3. Scoped Agent Delegation (`AgentCap` tracked in `active_agents: Table<ID, bool>`):
///      agents operate independently without `VaultOwnerCap`, and a compromised `AgentCap`
///      is revoked strictly by `ID` without possessing the stolen cap.
///   4. Bounded Object Sizes (`Table` storage for nonces, receipts, and active agents).
///   5. Separation of Duties (`guardian != @0x0 && guardian != owner`) + `per_tx_limit <= daily_limit`
///      + `recipient != @0x0`.
///   6. Generic `CustodyVault<T>` with `owner_emergency_withdraw<T>` usable even when paused/revoked.
///      NOTE: `CustodyVault<T>` is strictly an owner-controlled escape hatch — `authorize_and_consume`
///      and `owner_authorize_and_consume` record policy budget usage & emit `BudgetConsumedEvent`
///      binding `policy_hash` for off-chain/enclave verification; they do NOT debit `CustodyVault<T>`.
///   7. `revoke_vault_by_guardian` permanently revokes the vault (identical finality to `revoke_vault`);
///      to prevent unauthorized permanent lockout, owners can strip/rotate a compromised `GuardianCap`
///      immediately via `rotate_guardian` or `remove_guardian` (epoch bump).
///   8. `GuardRegistry.receipts` is keyed by `ReceiptKey { vault_id, receipt_sha256 }` so one vault
///      can never front-run or DoS another vault's audit receipt hash.
///   9. Window Math Note: On-chain `GuardVault` uses O(1) fixed 24h windows anchored at `last_reset_ms`
///      to keep gas bounded; exact rolling 24h sliding windows are enforced off-chain in `@lofi-citadel/policy`.
///   10. Do NOT reuse `move/experimental/aegis_vault` patterns (owned-only entry constructors and
///       revocation requiring `&mut OperatorSessionCap` are intentionally excluded).
module glacier_guard::guard_vault;

use sui::balance::{Self, Balance};
use sui::clock::Clock;
use sui::event;
use sui::table::{Self, Table};

const CURRENT_VERSION: u64 = 2;
const DAY_MS: u128 = 86_400_000;
const MAX_SLIPPAGE_BPS: u64 = 500;
const SHA256_LEN: u64 = 32;
const MIN_NONCE_LEN: u64 = 8;
const MAX_NONCE_LEN: u64 = 64;
const MAX_BLOB_ID_LEN: u64 = 128;

// Error codes
const EWrongVersion: u64 = 1;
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
const EPerTxLimitExceeded: u64 = 19;
const EInvalidLimits: u64 = 20;
const EAgentRevokedOrUnknown: u64 = 21;
const EAgentExpired: u64 = 22;
const EGuardianStaleOrRemoved: u64 = 23;
const EInsufficientBalance: u64 = 24;
const ECustodyNotEmpty: u64 = 25;

/// Governance capability — transfer immediately to a 2-of-3 hardware multisig on Mainnet.
public struct AdminCap has key, store {
    id: UID,
}

/// Per-vault owner capability bound strictly to one `GuardVault` ID.
public struct VaultOwnerCap has key, store {
    id: UID,
    vault_id: ID,
}

/// Dedicated guardian capability for emergency pause/revoke.
/// Epoch binding lets the owner rotate or strip guardian authority immediately.
public struct GuardianCap has key, store {
    id: UID,
    vault_id: ID,
    epoch: u64,
}

/// Scoped agent execution capability — cannot unpause, rotate guardian, migrate, or withdraw custody.
/// Revocable solely by `ID` via `&VaultOwnerCap` without holding the stolen cap.
public struct AgentCap has key, store {
    id: UID,
    vault_id: ID,
    max_per_tx_mist: u64,
    expires_at_ms: u64,
}

/// Optional generic `Balance<T>` custody container bound strictly to one `GuardVault` ID.
/// Supports owner emergency withdrawal even when the policy vault is paused or revoked.
public struct CustodyVault<phantom T> has key, store {
    id: UID,
    vault_id: ID,
    funds: Balance<T>,
}

/// Composite receipt key scoping deduplication strictly per vault (prevents cross-vault front-running DoS).
public struct ReceiptKey has copy, drop, store {
    vault_id: ID,
    receipt_sha256: vector<u8>,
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
    receipts: Table<ReceiptKey, ReceiptRecord>,
}

/// Restricted autonomous-agent / user pre-sign spend policy vault (shared-object ready).
public struct GuardVault has key, store {
    id: UID,
    version: u64,
    active_guardian_epoch: u64,
    guardian_removed: bool,
    approved_recipient: address,
    per_tx_limit_mist: u64,
    daily_spend_cap_mist: u64,
    spent_today_mist: u64,
    last_reset_ms: u64,
    max_slippage_bps: u64,
    paused: bool,
    revoked: bool,
    execution_count: u64,
    used_nonces: Table<vector<u8>, bool>,
    active_agents: Table<ID, bool>,
}

// Structured Events
public struct RegistryMigratedEvent has copy, drop {
    registry_id: ID,
    old_version: u64,
    new_version: u64,
}

public struct VaultMigratedEvent has copy, drop {
    vault_id: ID,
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
    per_tx_limit_mist: u64,
    daily_spend_cap_mist: u64,
    max_slippage_bps: u64,
}

public struct GuardianRotatedEvent has copy, drop {
    vault_id: ID,
    new_epoch: u64,
    removed: bool,
    new_guardian: Option<address>,
}

public struct ApprovedRecipientUpdatedEvent has copy, drop {
    vault_id: ID,
    new_recipient: address,
}

public struct AgentCapMintedEvent has copy, drop {
    vault_id: ID,
    agent_cap_id: ID,
    max_per_tx_mist: u64,
    expires_at_ms: u64,
}

public struct AgentCapRevokedEvent has copy, drop {
    vault_id: ID,
    agent_cap_id: ID,
}

public struct LimitsUpdatedEvent has copy, drop {
    vault_id: ID,
    per_tx_limit_mist: u64,
    daily_spend_cap_mist: u64,
    max_slippage_bps: u64,
}

public struct BudgetConsumedEvent has copy, drop {
    vault_id: ID,
    agent_cap_id: ID,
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
    via_guardian_cap: bool,
}

public struct CustodyEmergencyWithdrawEvent has copy, drop {
    vault_id: ID,
    custody_id: ID,
    amount: u64,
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

/// Pause or unpause global receipt anchoring during incident response.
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

/// Explicit monotonic shared-object migration hook bounded strictly by `CURRENT_VERSION`
/// so an admin cannot overshoot version and brick the registry during a live upgrade.
public fun migrate_registry(
    registry: &mut GuardRegistry,
    _admin: &AdminCap,
    new_version: u64,
) {
    assert!(new_version > registry.version && new_version <= CURRENT_VERSION, EInvalidVersionUpgrade);
    let old_version = registry.version;
    registry.version = new_version;
    event::emit(RegistryMigratedEvent {
        registry_id: object::id(registry),
        old_version,
        new_version,
    });
}

/// Explicit monotonic vault migration hook bound strictly to `&VaultOwnerCap` and `CURRENT_VERSION`.
public fun migrate_vault(
    vault: &mut GuardVault,
    owner_cap: &VaultOwnerCap,
    new_version: u64,
) {
    assert!(owner_cap.vault_id == object::id(vault), EWrongVaultBinding);
    assert!(new_version > vault.version && new_version <= CURRENT_VERSION, EInvalidVersionUpgrade);
    let old_version = vault.version;
    vault.version = new_version;
    event::emit(VaultMigratedEvent {
        vault_id: object::id(vault),
        old_version,
        new_version,
    });
}

/// Create a restricted policy vault + bound `VaultOwnerCap` + dedicated `GuardianCap`.
/// Returns all three objects so callers can transfer `GuardianCap` to a separate hardware/hot guardian
/// and optionally share `GuardVault` via `transfer::public_share_object`.
public fun create_vault(
    guardian: address,
    approved_recipient: address,
    per_tx_limit_mist: u64,
    daily_spend_cap_mist: u64,
    max_slippage_bps: u64,
    clock: &Clock,
    ctx: &mut TxContext,
): (GuardVault, VaultOwnerCap, GuardianCap) {
    let owner = ctx.sender();
    assert!(guardian != @0x0 && guardian != owner, EInvalidGuardian);
    assert!(approved_recipient != @0x0, EInvalidRecipient);
    assert!(daily_spend_cap_mist > 0, EInvalidAmount);
    assert!(per_tx_limit_mist > 0 && per_tx_limit_mist <= daily_spend_cap_mist, EInvalidLimits);
    assert!(max_slippage_bps > 0 && max_slippage_bps <= MAX_SLIPPAGE_BPS, EInvalidSlippage);

    let uid = object::new(ctx);
    let vault_id = object::uid_to_inner(&uid);
    let vault = GuardVault {
        id: uid,
        version: CURRENT_VERSION,
        active_guardian_epoch: 1,
        guardian_removed: false,
        approved_recipient,
        per_tx_limit_mist,
        daily_spend_cap_mist,
        spent_today_mist: 0,
        last_reset_ms: clock.timestamp_ms(),
        max_slippage_bps,
        paused: false,
        revoked: false,
        execution_count: 0,
        used_nonces: table::new(ctx),
        active_agents: table::new(ctx),
    };
    let owner_cap = VaultOwnerCap {
        id: object::new(ctx),
        vault_id,
    };
    let guardian_cap = GuardianCap {
        id: object::new(ctx),
        vault_id,
        epoch: 1,
    };

    event::emit(VaultCreatedEvent {
        vault_id,
        owner,
        guardian,
        per_tx_limit_mist,
        daily_spend_cap_mist,
        max_slippage_bps,
    });
    (vault, owner_cap, guardian_cap)
}

/// Entry wrapper that shares the `GuardVault` and sends `GuardianCap` directly to `guardian`
/// and `VaultOwnerCap` to the transaction sender (prevents accidental self-custody of `GuardianCap`).
#[allow(lint(share_owned))]
entry fun create_and_share_vault_entry(
    guardian: address,
    approved_recipient: address,
    per_tx_limit_mist: u64,
    daily_spend_cap_mist: u64,
    max_slippage_bps: u64,
    clock: &Clock,
    ctx: &mut TxContext,
) {
    let (vault, owner_cap, guardian_cap) = create_vault(
        guardian,
        approved_recipient,
        per_tx_limit_mist,
        daily_spend_cap_mist,
        max_slippage_bps,
        clock,
        ctx,
    );
    transfer::public_share_object(vault);
    transfer::public_transfer(owner_cap, ctx.sender());
    transfer::public_transfer(guardian_cap, guardian);
}

/// Update the approved recipient on an active (non-revoked) vault.
public fun update_approved_recipient(
    vault: &mut GuardVault,
    owner_cap: &VaultOwnerCap,
    new_recipient: address,
) {
    assert!(vault.version == CURRENT_VERSION, EWrongVersion);
    assert!(owner_cap.vault_id == object::id(vault), EWrongVaultBinding);
    assert!(!vault.revoked, EVaultRevoked);
    assert!(new_recipient != @0x0, EInvalidRecipient);
    vault.approved_recipient = new_recipient;
    event::emit(ApprovedRecipientUpdatedEvent {
        vault_id: object::id(vault),
        new_recipient,
    });
}

/// Update spend/slippage limits (rejects zero limits unless owner intentionally calls `pause_vault_by_owner`).
public fun update_limits(
    vault: &mut GuardVault,
    owner_cap: &VaultOwnerCap,
    per_tx_limit_mist: u64,
    daily_spend_cap_mist: u64,
    max_slippage_bps: u64,
) {
    assert!(vault.version == CURRENT_VERSION, EWrongVersion);
    assert!(owner_cap.vault_id == object::id(vault), EWrongVaultBinding);
    assert!(!vault.revoked, EVaultRevoked);
    assert!(daily_spend_cap_mist > 0, EInvalidAmount);
    assert!(per_tx_limit_mist > 0 && per_tx_limit_mist <= daily_spend_cap_mist, EInvalidLimits);
    assert!(max_slippage_bps > 0 && max_slippage_bps <= MAX_SLIPPAGE_BPS, EInvalidSlippage);

    vault.per_tx_limit_mist = per_tx_limit_mist;
    vault.daily_spend_cap_mist = daily_spend_cap_mist;
    vault.max_slippage_bps = max_slippage_bps;
    event::emit(LimitsUpdatedEvent {
        vault_id: object::id(vault),
        per_tx_limit_mist,
        daily_spend_cap_mist,
        max_slippage_bps,
    });
}

/// Rotate the guardian by bumping `active_guardian_epoch` — immediately invalidates all prior `GuardianCap`s.
/// Returns a fresh `GuardianCap` object for the caller to transfer to the intended separate guardian wallet;
/// `new_guardian` is sanity-checked (`!= @0x0 && != sender`) and not stored on-chain (capability pattern).
public fun rotate_guardian(
    vault: &mut GuardVault,
    owner_cap: &VaultOwnerCap,
    new_guardian: address,
    ctx: &mut TxContext,
): GuardianCap {
    assert!(vault.version == CURRENT_VERSION, EWrongVersion);
    assert!(owner_cap.vault_id == object::id(vault), EWrongVaultBinding);
    assert!(!vault.revoked, EVaultRevoked);
    assert!(new_guardian != @0x0 && new_guardian != ctx.sender(), EInvalidGuardian);

    vault.active_guardian_epoch = vault.active_guardian_epoch + 1;
    vault.guardian_removed = false;
    let next_epoch = vault.active_guardian_epoch;
    event::emit(GuardianRotatedEvent {
        vault_id: object::id(vault),
        new_epoch: next_epoch,
        removed: false,
        new_guardian: option::some(new_guardian),
    });
    GuardianCap {
        id: object::new(ctx),
        vault_id: object::id(vault),
        epoch: next_epoch,
    }
}

/// Entry wrapper that rotates guardian epoch and transfers the fresh `GuardianCap` directly to `new_guardian`.
entry fun rotate_guardian_entry(
    vault: &mut GuardVault,
    owner_cap: &VaultOwnerCap,
    new_guardian: address,
    ctx: &mut TxContext,
) {
    let guardian_cap = rotate_guardian(vault, owner_cap, new_guardian, ctx);
    transfer::public_transfer(guardian_cap, new_guardian);
}

/// Remove guardian authority immediately without needing possession of the old `GuardianCap`.
public fun remove_guardian(
    vault: &mut GuardVault,
    owner_cap: &VaultOwnerCap,
) {
    assert!(vault.version == CURRENT_VERSION, EWrongVersion);
    assert!(owner_cap.vault_id == object::id(vault), EWrongVaultBinding);
    assert!(!vault.revoked, EVaultRevoked);

    vault.active_guardian_epoch = vault.active_guardian_epoch + 1;
    vault.guardian_removed = true;
    event::emit(GuardianRotatedEvent {
        vault_id: object::id(vault),
        new_epoch: vault.active_guardian_epoch,
        removed: true,
        new_guardian: option::none(),
    });
}

/// Issue a scoped `AgentCap` bound strictly to this vault, with per-tx cap and expiry.
public fun mint_agent_cap(
    vault: &mut GuardVault,
    owner_cap: &VaultOwnerCap,
    max_per_tx_mist: u64,
    expires_at_ms: u64,
    clock: &Clock,
    ctx: &mut TxContext,
): AgentCap {
    assert!(vault.version == CURRENT_VERSION, EWrongVersion);
    assert!(owner_cap.vault_id == object::id(vault), EWrongVaultBinding);
    assert!(!vault.revoked, EVaultRevoked);
    assert!(max_per_tx_mist > 0 && max_per_tx_mist <= vault.per_tx_limit_mist, EInvalidLimits);
    assert!(expires_at_ms > clock.timestamp_ms(), EPolicyExpired);

    let uid = object::new(ctx);
    let agent_cap_id = object::uid_to_inner(&uid);
    vault.active_agents.add(agent_cap_id, true);
    event::emit(AgentCapMintedEvent {
        vault_id: object::id(vault),
        agent_cap_id,
        max_per_tx_mist,
        expires_at_ms,
    });
    AgentCap {
        id: uid,
        vault_id: object::id(vault),
        max_per_tx_mist,
        expires_at_ms,
    }
}

/// Revoke a compromised or retired `AgentCap` solely by `ID` — does NOT require possessing the stolen cap!
public fun revoke_agent(
    vault: &mut GuardVault,
    owner_cap: &VaultOwnerCap,
    agent_cap_id: ID,
) {
    assert!(vault.version == CURRENT_VERSION, EWrongVersion);
    assert!(owner_cap.vault_id == object::id(vault), EWrongVaultBinding);
    assert!(vault.active_agents.contains(agent_cap_id), EAgentRevokedOrUnknown);
    vault.active_agents.remove(agent_cap_id);
    event::emit(AgentCapRevokedEvent {
        vault_id: object::id(vault),
        agent_cap_id,
    });
}

fun consume_budget_internal(
    vault: &mut GuardVault,
    agent_cap_id: ID,
    recipient: address,
    amount_mist: u64,
    slippage_bps: u64,
    expires_at_ms: u64,
    nonce: vector<u8>,
    policy_hash: vector<u8>,
    clock: &Clock,
) {
    assert!(vault.version == CURRENT_VERSION, EWrongVersion);
    assert!(!vault.revoked, EVaultRevoked);
    assert!(!vault.paused, EVaultPaused);

    let now = clock.timestamp_ms();
    assert!(now <= expires_at_ms, EPolicyExpired);
    assert!(amount_mist > 0, EInvalidAmount);
    assert!(amount_mist <= vault.per_tx_limit_mist, EPerTxLimitExceeded);
    assert!(slippage_bps <= vault.max_slippage_bps, EInvalidSlippage);
    assert!(recipient != @0x0 && recipient == vault.approved_recipient, EInvalidRecipient);
    assert!(nonce.length() >= MIN_NONCE_LEN && nonce.length() <= MAX_NONCE_LEN, EInvalidNonce);
    assert!(!vault.used_nonces.contains(nonce), ENonceReplayed);
    assert!(policy_hash.length() == SHA256_LEN, EInvalidHashLength);

    // Fixed 24h epoch reset from `last_reset_ms` (O(1) gas). Exact rolling window enforced off-chain in `@lofi-citadel/policy`.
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
        agent_cap_id,
        recipient,
        amount_mist,
        slippage_bps,
        spent_today_mist: vault.spent_today_mist,
        execution_count: vault.execution_count,
        nonce,
        policy_hash,
    });
}

/// Autonomous agent execution path: uses scoped `&AgentCap` (never `VaultOwnerCap`).
public fun authorize_and_consume(
    vault: &mut GuardVault,
    agent_cap: &AgentCap,
    recipient: address,
    amount_mist: u64,
    slippage_bps: u64,
    expires_at_ms: u64,
    nonce: vector<u8>,
    policy_hash: vector<u8>,
    clock: &Clock,
) {
    assert!(agent_cap.vault_id == object::id(vault), EWrongVaultBinding);
    let agent_id = object::id(agent_cap);
    assert!(vault.active_agents.contains(agent_id), EAgentRevokedOrUnknown);
    assert!(clock.timestamp_ms() <= agent_cap.expires_at_ms, EAgentExpired);
    assert!(amount_mist <= agent_cap.max_per_tx_mist, EPerTxLimitExceeded);
    consume_budget_internal(
        vault,
        agent_id,
        recipient,
        amount_mist,
        slippage_bps,
        expires_at_ms,
        nonce,
        policy_hash,
        clock,
    );
}

/// Owner direct execution path bound strictly to `&VaultOwnerCap`.
public fun owner_authorize_and_consume(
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
    assert!(owner_cap.vault_id == object::id(vault), EWrongVaultBinding);
    consume_budget_internal(
        vault,
        object::id(owner_cap),
        recipient,
        amount_mist,
        slippage_bps,
        expires_at_ms,
        nonce,
        policy_hash,
        clock,
    );
}

fun assert_active_guardian(vault: &GuardVault, guardian_cap: &GuardianCap) {
    assert!(guardian_cap.vault_id == object::id(vault), EWrongVaultBinding);
    assert!(!vault.guardian_removed, EGuardianStaleOrRemoved);
    assert!(guardian_cap.epoch == vault.active_guardian_epoch, EGuardianStaleOrRemoved);
}

/// Capability-bound guardian pause (zero raw `sender == vault.guardian` check!).
public fun pause_vault(vault: &mut GuardVault, guardian_cap: &GuardianCap, ctx: &TxContext) {
    assert!(vault.version == CURRENT_VERSION, EWrongVersion);
    assert_active_guardian(vault, guardian_cap);
    vault.paused = true;
    event::emit(VaultPauseEvent {
        vault_id: object::id(vault),
        paused: true,
        revoked: vault.revoked,
        actor: ctx.sender(),
        via_guardian_cap: true,
    });
}

/// Capability-bound owner pause (follows `VaultOwnerCap` if transferred — old EOA loses power!).
public fun pause_vault_by_owner(vault: &mut GuardVault, owner_cap: &VaultOwnerCap, ctx: &TxContext) {
    assert!(vault.version == CURRENT_VERSION, EWrongVersion);
    assert!(owner_cap.vault_id == object::id(vault), EWrongVaultBinding);
    assert!(!vault.revoked, EVaultRevoked);
    vault.paused = true;
    event::emit(VaultPauseEvent {
        vault_id: object::id(vault),
        paused: true,
        revoked: vault.revoked,
        actor: ctx.sender(),
        via_guardian_cap: false,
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
        via_guardian_cap: false,
    });
}

/// Permanently revoke autonomous authority — strictly capability-bound to `&VaultOwnerCap`.
public fun revoke_vault(vault: &mut GuardVault, owner_cap: &VaultOwnerCap, ctx: &TxContext) {
    assert!(vault.version == CURRENT_VERSION, EWrongVersion);
    assert!(owner_cap.vault_id == object::id(vault), EWrongVaultBinding);
    vault.revoked = true;
    vault.paused = true;
    event::emit(VaultPauseEvent {
        vault_id: object::id(vault),
        paused: true,
        revoked: true,
        actor: ctx.sender(),
        via_guardian_cap: false,
    });
}

/// Permanently revoke via active `&GuardianCap` (stripped immediately if owner calls `rotate_guardian`/`remove_guardian`).
public fun revoke_vault_by_guardian(
    vault: &mut GuardVault,
    guardian_cap: &GuardianCap,
    ctx: &TxContext,
) {
    assert!(vault.version == CURRENT_VERSION, EWrongVersion);
    assert_active_guardian(vault, guardian_cap);
    vault.revoked = true;
    vault.paused = true;
    event::emit(VaultPauseEvent {
        vault_id: object::id(vault),
        paused: true,
        revoked: true,
        actor: ctx.sender(),
        via_guardian_cap: true,
    });
}

/// Create a generic `Balance<T>` custody vault bound to an existing `GuardVault`.
public fun create_custody_vault<T>(
    vault: &GuardVault,
    owner_cap: &VaultOwnerCap,
    ctx: &mut TxContext,
): CustodyVault<T> {
    assert!(vault.version == CURRENT_VERSION, EWrongVersion);
    assert!(owner_cap.vault_id == object::id(vault), EWrongVaultBinding);
    CustodyVault<T> {
        id: object::new(ctx),
        vault_id: object::id(vault),
        funds: balance::zero<T>(),
    }
}

/// Deposit generic `Balance<T>` into custody vault.
public fun deposit_balance<T>(
    custody: &mut CustodyVault<T>,
    deposit: Balance<T>,
) {
    custody.funds.join(deposit);
}

/// Owner emergency withdrawal — works even when `GuardVault` is paused, revoked, or on an older version!
public fun owner_emergency_withdraw<T>(
    custody: &mut CustodyVault<T>,
    owner_cap: &VaultOwnerCap,
    amount: u64,
    ctx: &TxContext,
): Balance<T> {
    assert!(owner_cap.vault_id == custody.vault_id, EWrongVaultBinding);
    assert!(amount > 0, EInvalidAmount);
    assert!(custody.funds.value() >= amount, EInsufficientBalance);
    let withdrawn = custody.funds.split(amount);
    event::emit(CustodyEmergencyWithdrawEvent {
        vault_id: custody.vault_id,
        custody_id: object::id(custody),
        amount,
        actor: ctx.sender(),
    });
    withdrawn
}

/// Destroy an emptied `CustodyVault<T>` to reclaim its Sui storage deposit.
public fun destroy_empty_custody_vault<T>(
    custody: CustodyVault<T>,
    owner_cap: &VaultOwnerCap,
) {
    assert!(owner_cap.vault_id == custody.vault_id, EWrongVaultBinding);
    assert!(custody.funds.value() == 0, ECustodyNotEmpty);
    let CustodyVault { id, vault_id: _, funds } = custody;
    balance::destroy_zero(funds);
    object::delete(id);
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
    assert!(!vault.revoked, EVaultRevoked);
    assert!(owner_cap.vault_id == object::id(vault), EWrongVaultBinding);
    assert!(receipt_sha256.length() == SHA256_LEN, EInvalidHashLength);
    assert!(
        walrus_blob_id.length() > 0 && walrus_blob_id.length() <= MAX_BLOB_ID_LEN,
        EInvalidBlobIdLength,
    );
    let now = clock.timestamp_ms();
    let actor = ctx.sender();
    let vault_id = object::id(vault);
    let key = ReceiptKey { vault_id, receipt_sha256 };
    assert!(!registry.receipts.contains(key), EDuplicateReceipt);
    registry.receipts.add(
        key,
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
public fun has_receipt(r: &GuardRegistry, vault_id: ID, sha: vector<u8>): bool {
    r.receipts.contains(ReceiptKey { vault_id, receipt_sha256: sha })
}

public fun vault_version(v: &GuardVault): u64 { v.version }
public fun approved_recipient(v: &GuardVault): address { v.approved_recipient }
public fun max_slippage_bps(v: &GuardVault): u64 { v.max_slippage_bps }
public fun per_tx_limit_mist(v: &GuardVault): u64 { v.per_tx_limit_mist }
public fun spent_today_mist(v: &GuardVault): u64 { v.spent_today_mist }
public fun daily_spend_cap_mist(v: &GuardVault): u64 { v.daily_spend_cap_mist }
public fun execution_count(v: &GuardVault): u64 { v.execution_count }
public fun is_paused(v: &GuardVault): bool { v.paused }
public fun is_revoked(v: &GuardVault): bool { v.revoked }
public fun active_guardian_epoch(v: &GuardVault): u64 { v.active_guardian_epoch }
public fun is_guardian_removed(v: &GuardVault): bool { v.guardian_removed }
public fun is_agent_active(v: &GuardVault, agent_cap_id: ID): bool { v.active_agents.contains(agent_cap_id) }
public fun custody_balance_value<T>(c: &CustodyVault<T>): u64 { c.funds.value() }

#[test_only]
public fun init_for_testing(ctx: &mut TxContext) {
    init(ctx);
}

#[test_only]
public fun set_registry_version_for_testing(r: &mut GuardRegistry, v: u64) {
    r.version = v;
}

#[test_only]
public fun set_vault_version_for_testing(v: &mut GuardVault, ver: u64) {
    v.version = ver;
}

#[test_only]
public fun create_and_share_vault_entry_for_testing(
    guardian: address,
    approved_recipient: address,
    per_tx_limit_mist: u64,
    daily_spend_cap_mist: u64,
    max_slippage_bps: u64,
    clock: &Clock,
    ctx: &mut TxContext,
) {
    create_and_share_vault_entry(
        guardian,
        approved_recipient,
        per_tx_limit_mist,
        daily_spend_cap_mist,
        max_slippage_bps,
        clock,
        ctx,
    );
}

#[test_only]
public fun rotate_guardian_entry_for_testing(
    vault: &mut GuardVault,
    owner_cap: &VaultOwnerCap,
    new_guardian: address,
    ctx: &mut TxContext,
) {
    rotate_guardian_entry(vault, owner_cap, new_guardian, ctx);
}
