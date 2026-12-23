/// Core protocol configuration, 24-hour timelock queue, circuit breaker pause
/// guard, version migration gate, and bounded fee-split BPS registry for
/// Lofi Citadel.
module citadel_core::config;

use citadel_core::errors;
use std::option::{Self, Option};
use std::string::{Self, String};
use sui::clock::Clock;
use sui::event;
use sui::object::{Self, ID, UID};
use sui::table::{Self, Table};
use sui::transfer;
use sui::tx_context::TxContext;
use sui::vec_map::{Self, VecMap};

/// Initial schema version for all Lofi Citadel modules.
const INITIAL_VERSION: u64 = 1;

/// Timelock update action kinds.
const UPDATE_TREASURY: u8 = 1;
const UPDATE_DEFAULT_FEE_BPS: u8 = 2;
const UPDATE_MODULE_FEE_BPS: u8 = 3;
const UPDATE_TIMELOCK_DELAY: u8 = 4;
const UPDATE_VERSION_MIGRATE: u8 = 5;
const UPDATE_MAX_FEE_BPS: u8 = 6;
const UPDATE_MIN_FEE_BPS: u8 = 7;

/// Root administrative capability bound to a single `ProtocolConfig`.
public struct AdminCap has key, store {
    id: UID,
    config_id: ID,
}

/// Emergency pause guard state embedded inside `ProtocolConfig`.
public struct CircuitBreaker has store, drop, copy {
    paused: bool,
    paused_at_ms: u64,
    last_changed_by: address,
}

/// Queued configuration change enforced by the 24-hour (configurable within
/// safe bounds) timelock delay.
public struct PendingConfigUpdate has store, drop {
    update_id: u64,
    update_kind: u8,
    new_address: Option<address>,
    new_u64: Option<u64>,
    target_key: vector<u8>,
    reason: String,
    proposer: address,
    queued_at_ms: u64,
    execute_after_ms: u64,
    executed: bool,
    cancelled: bool,
}

/// Shared singleton configuration object governing the entire Citadel suite.
public struct ProtocolConfig has key {
    id: UID,
    version: u64,
    breaker: CircuitBreaker,
    pause_reason: String,
    treasury_address: address,
    default_impact_fee_bps: u64,
    min_impact_fee_bps: u64,
    max_impact_fee_bps: u64,
    timelock_delay_ms: u64,
    next_update_id: u64,
    pending_updates: Table<u64, PendingConfigUpdate>,
    module_fees_bps: VecMap<vector<u8>, u64>,
    admin_cap_id: ID,
    total_updates_executed: u64,
    total_updates_cancelled: u64,
    last_updated_ms: u64,
}

// --- Events ---

public struct ProtocolInitializedEvent has copy, drop {
    config_id: ID,
    admin_cap_id: ID,
    version: u64,
    treasury_address: address,
    default_impact_fee_bps: u64,
    max_impact_fee_bps: u64,
    timelock_delay_ms: u64,
}

public struct CircuitBreakerToggledEvent has copy, drop {
    config_id: ID,
    paused: bool,
    actor: address,
    reason: String,
    timestamp_ms: u64,
}

public struct ConfigUpdateQueuedEvent has copy, drop {
    config_id: ID,
    update_id: u64,
    update_kind: u8,
    proposer: address,
    queued_at_ms: u64,
    execute_after_ms: u64,
    target_key: vector<u8>,
    reason: String,
}

public struct ConfigUpdateExecutedEvent has copy, drop {
    config_id: ID,
    update_id: u64,
    update_kind: u8,
    executor: address,
    executed_at_ms: u64,
}

public struct ConfigUpdateCancelledEvent has copy, drop {
    config_id: ID,
    update_id: u64,
    actor: address,
    cancelled_at_ms: u64,
}

public struct VersionMigratedEvent has copy, drop {
    config_id: ID,
    old_version: u64,
    new_version: u64,
    migrated_at_ms: u64,
}

public struct AdminCapTransferredNotice has copy, drop {
    config_id: ID,
    admin_cap_id: ID,
    to: address,
}

// --- Initialization ---

/// Module initializer executed once when `citadel_core` is published.
fun init(ctx: &mut TxContext) {
    let config_uid = object::new(ctx);
    let config_id = object::uid_to_inner(&config_uid);
    let cap_uid = object::new(ctx);
    let admin_cap_id = object::uid_to_inner(&cap_uid);
    let sender = ctx.sender();

    let admin_cap = AdminCap {
        id: cap_uid,
        config_id,
    };

    let default_fee = 200; // 2.00% default clean-water impact split
    let min_fee = errors::default_min_impact_bps(); // 1.00%
    let max_fee = errors::hard_max_fee_bps(); // 5.00% hard ceiling
    let timelock_ms = errors::default_timelock_ms(); // 24 hours
    let treasury = errors::foundation_treasury();

    let config = ProtocolConfig {
        id: config_uid,
        version: INITIAL_VERSION,
        breaker: CircuitBreaker {
            paused: false,
            paused_at_ms: 0,
            last_changed_by: sender,
        },
        pause_reason: string::utf8(b""),
        treasury_address: treasury,
        default_impact_fee_bps: default_fee,
        min_impact_fee_bps: min_fee,
        max_impact_fee_bps: max_fee,
        timelock_delay_ms: timelock_ms,
        next_update_id: 1,
        pending_updates: table::new(ctx),
        module_fees_bps: vec_map::empty(),
        admin_cap_id,
        total_updates_executed: 0,
        total_updates_cancelled: 0,
        last_updated_ms: 0,
    };

    event::emit(ProtocolInitializedEvent {
        config_id,
        admin_cap_id,
        version: INITIAL_VERSION,
        treasury_address: treasury,
        default_impact_fee_bps: default_fee,
        max_impact_fee_bps: max_fee,
        timelock_delay_ms: timelock_ms,
    });

    transfer::share_object(config);
    transfer::public_transfer(admin_cap, sender);
}

// --- Circuit Breaker Controls (Immediate for Emergency Response) ---

/// Immediately trips the emergency circuit breaker to halt guarded calls.
public fun pause_protocol(
    config: &mut ProtocolConfig,
    cap: &AdminCap,
    reason: String,
    clock: &Clock,
    ctx: &TxContext,
) {
    assert_admin(config, cap);
    assert!(!config.breaker.paused, errors::e_protocol_already_paused());
    assert!(reason.length() > 0, errors::e_empty_reason());

    let now = clock.timestamp_ms();
    let actor = ctx.sender();
    config.breaker.paused = true;
    config.breaker.paused_at_ms = now;
    config.breaker.last_changed_by = actor;
    config.pause_reason = reason;
    config.last_updated_ms = now;

    event::emit(CircuitBreakerToggledEvent {
        config_id: object::id(config),
        paused: true,
        actor,
        reason,
        timestamp_ms: now,
    });
}

/// Resumes protocol operations once an incident is resolved.
public fun unpause_protocol(
    config: &mut ProtocolConfig,
    cap: &AdminCap,
    reason: String,
    clock: &Clock,
    ctx: &TxContext,
) {
    assert_admin(config, cap);
    assert!(config.breaker.paused, errors::e_protocol_not_paused());
    assert!(reason.length() > 0, errors::e_empty_reason());

    let now = clock.timestamp_ms();
    let actor = ctx.sender();
    config.breaker.paused = false;
    config.breaker.last_changed_by = actor;
    config.pause_reason = string::utf8(b"");
    config.last_updated_ms = now;

    event::emit(CircuitBreakerToggledEvent {
        config_id: object::id(config),
        paused: false,
        actor,
        reason,
        timestamp_ms: now,
    });
}

// --- 24h Timelock Queue ---

/// Queues a treasury address change behind the timelock.
public fun queue_treasury_update(
    config: &mut ProtocolConfig,
    cap: &AdminCap,
    new_treasury: address,
    reason: String,
    clock: &Clock,
    ctx: &TxContext,
): u64 {
    assert_admin(config, cap);
    assert!(new_treasury != @0x0, errors::e_zero_address());
    enqueue_update_internal(
        config,
        UPDATE_TREASURY,
        option::some(new_treasury),
        option::none(),
        vector[],
        reason,
        clock,
        ctx,
    )
}

/// Queues a default impact fee BPS change (capped at `max_impact_fee_bps` and hard 500 bps cap).
public fun queue_default_fee_bps_update(
    config: &mut ProtocolConfig,
    cap: &AdminCap,
    new_fee_bps: u64,
    reason: String,
    clock: &Clock,
    ctx: &TxContext,
): u64 {
    assert_admin(config, cap);
    assert!(new_fee_bps <= errors::hard_max_fee_bps(), errors::e_fee_bps_exceeds_max_cap());
    assert!(
        new_fee_bps >= config.min_impact_fee_bps && new_fee_bps <= config.max_impact_fee_bps,
        errors::e_fee_bps_out_of_range(),
    );
    enqueue_update_internal(
        config,
        UPDATE_DEFAULT_FEE_BPS,
        option::none(),
        option::some(new_fee_bps),
        vector[],
        reason,
        clock,
        ctx,
    )
}

/// Queues a per-module fee BPS override (must be `<= max_impact_fee_bps` and `<= 500 bps`).
/// Allowing `0` for a specific module explicitly disables that module's fee split.
public fun queue_module_fee_bps_update(
    config: &mut ProtocolConfig,
    cap: &AdminCap,
    module_key: vector<u8>,
    new_fee_bps: u64,
    reason: String,
    clock: &Clock,
    ctx: &TxContext,
): u64 {
    assert_admin(config, cap);
    assert!(!module_key.is_empty(), errors::e_empty_module_key());
    assert!(new_fee_bps <= errors::hard_max_fee_bps(), errors::e_fee_bps_exceeds_max_cap());
    assert!(new_fee_bps <= config.max_impact_fee_bps, errors::e_fee_bps_out_of_range());
    enqueue_update_internal(
        config,
        UPDATE_MODULE_FEE_BPS,
        option::none(),
        option::some(new_fee_bps),
        module_key,
        reason,
        clock,
        ctx,
    )
}

/// Queues a change to the timelock duration within `[1h, 30d]`.
public fun queue_timelock_delay_update(
    config: &mut ProtocolConfig,
    cap: &AdminCap,
    new_delay_ms: u64,
    reason: String,
    clock: &Clock,
    ctx: &TxContext,
): u64 {
    assert_admin(config, cap);
    assert!(
        new_delay_ms >= errors::min_timelock_ms() && new_delay_ms <= errors::max_timelock_ms(),
        errors::e_invalid_timelock_delay(),
    );
    enqueue_update_internal(
        config,
        UPDATE_TIMELOCK_DELAY,
        option::none(),
        option::some(new_delay_ms),
        vector[],
        reason,
        clock,
        ctx,
    )
}

/// Queues a monotonic protocol version upgrade gate bump.
public fun queue_version_migration(
    config: &mut ProtocolConfig,
    cap: &AdminCap,
    new_version: u64,
    reason: String,
    clock: &Clock,
    ctx: &TxContext,
): u64 {
    assert_admin(config, cap);
    assert!(new_version > config.version, errors::e_invalid_version_upgrade());
    enqueue_update_internal(
        config,
        UPDATE_VERSION_MIGRATE,
        option::none(),
        option::some(new_version),
        vector[],
        reason,
        clock,
        ctx,
    )
}

/// Queues a change to `max_impact_fee_bps`, hard-capped at `500 bps` (5%).
public fun queue_max_fee_bps_update(
    config: &mut ProtocolConfig,
    cap: &AdminCap,
    new_max_bps: u64,
    reason: String,
    clock: &Clock,
    ctx: &TxContext,
): u64 {
    assert_admin(config, cap);
    assert!(new_max_bps <= errors::hard_max_fee_bps(), errors::e_fee_bps_exceeds_max_cap());
    assert!(new_max_bps >= config.min_impact_fee_bps, errors::e_invalid_bps_bounds());
    enqueue_update_internal(
        config,
        UPDATE_MAX_FEE_BPS,
        option::none(),
        option::some(new_max_bps),
        vector[],
        reason,
        clock,
        ctx,
    )
}

/// Queues a change to `min_impact_fee_bps`, bounded by `<= max_impact_fee_bps`.
public fun queue_min_fee_bps_update(
    config: &mut ProtocolConfig,
    cap: &AdminCap,
    new_min_bps: u64,
    reason: String,
    clock: &Clock,
    ctx: &TxContext,
): u64 {
    assert_admin(config, cap);
    assert!(new_min_bps <= config.max_impact_fee_bps, errors::e_invalid_bps_bounds());
    assert!(new_min_bps <= errors::hard_max_fee_bps(), errors::e_fee_bps_exceeds_max_cap());
    enqueue_update_internal(
        config,
        UPDATE_MIN_FEE_BPS,
        option::none(),
        option::some(new_min_bps),
        vector[],
        reason,
        clock,
        ctx,
    )
}

/// Executes a queued timelock update once `clock.timestamp_ms() >= execute_after_ms`.
/// Re-validates all invariants at execution time in case earlier queued updates
/// narrowed allowed bounds.
public fun execute_queued_update(
    config: &mut ProtocolConfig,
    cap: &AdminCap,
    update_id: u64,
    clock: &Clock,
    ctx: &TxContext,
) {
    assert_admin(config, cap);
    assert!(config.pending_updates.contains(update_id), errors::e_update_not_found());

    let now = clock.timestamp_ms();
    let config_id = object::id(config);
    let update = config.pending_updates.borrow_mut(update_id);

    assert!(!update.executed, errors::e_update_already_executed());
    assert!(!update.cancelled, errors::e_update_cancelled());
    assert!(now >= update.execute_after_ms, errors::e_update_not_ready());

    let kind = update.update_kind;
    let new_addr_opt = update.new_address;
    let new_u64_opt = update.new_u64;
    let target_key = update.target_key;
    update.executed = true;

    if (kind == UPDATE_TREASURY) {
        assert!(new_addr_opt.is_some(), errors::e_missing_update_payload());
        let addr = *new_addr_opt.borrow();
        assert!(addr != @0x0, errors::e_zero_address());
        config.treasury_address = addr;
    } else if (kind == UPDATE_DEFAULT_FEE_BPS) {
        assert!(new_u64_opt.is_some(), errors::e_missing_update_payload());
        let bps = *new_u64_opt.borrow();
        assert!(bps <= errors::hard_max_fee_bps(), errors::e_fee_bps_exceeds_max_cap());
        assert!(
            bps >= config.min_impact_fee_bps && bps <= config.max_impact_fee_bps,
            errors::e_fee_bps_out_of_range(),
        );
        config.default_impact_fee_bps = bps;
    } else if (kind == UPDATE_MODULE_FEE_BPS) {
        assert!(new_u64_opt.is_some(), errors::e_missing_update_payload());
        let bps = *new_u64_opt.borrow();
        assert!(!target_key.is_empty(), errors::e_empty_module_key());
        assert!(bps <= errors::hard_max_fee_bps(), errors::e_fee_bps_exceeds_max_cap());
        assert!(bps <= config.max_impact_fee_bps, errors::e_fee_bps_out_of_range());
        if (config.module_fees_bps.contains(&target_key)) {
            let entry_mut = config.module_fees_bps.get_mut(&target_key);
            *entry_mut = bps;
        } else {
            config.module_fees_bps.insert(target_key, bps);
        };
    } else if (kind == UPDATE_TIMELOCK_DELAY) {
        assert!(new_u64_opt.is_some(), errors::e_missing_update_payload());
        let delay = *new_u64_opt.borrow();
        assert!(
            delay >= errors::min_timelock_ms() && delay <= errors::max_timelock_ms(),
            errors::e_invalid_timelock_delay(),
        );
        config.timelock_delay_ms = delay;
    } else if (kind == UPDATE_VERSION_MIGRATE) {
        assert!(new_u64_opt.is_some(), errors::e_missing_update_payload());
        let new_version = *new_u64_opt.borrow();
        assert!(new_version > config.version, errors::e_invalid_version_upgrade());
        let old_version = config.version;
        config.version = new_version;
        event::emit(VersionMigratedEvent {
            config_id,
            old_version,
            new_version,
            migrated_at_ms: now,
        });
    } else if (kind == UPDATE_MAX_FEE_BPS) {
        assert!(new_u64_opt.is_some(), errors::e_missing_update_payload());
        let new_max = *new_u64_opt.borrow();
        assert!(new_max <= errors::hard_max_fee_bps(), errors::e_fee_bps_exceeds_max_cap());
        assert!(new_max >= config.min_impact_fee_bps, errors::e_invalid_bps_bounds());
        config.max_impact_fee_bps = new_max;
        if (config.default_impact_fee_bps > new_max) {
            config.default_impact_fee_bps = new_max;
        };
    } else if (kind == UPDATE_MIN_FEE_BPS) {
        assert!(new_u64_opt.is_some(), errors::e_missing_update_payload());
        let new_min = *new_u64_opt.borrow();
        assert!(new_min <= errors::hard_max_fee_bps(), errors::e_fee_bps_exceeds_max_cap());
        assert!(new_min <= config.max_impact_fee_bps, errors::e_invalid_bps_bounds());
        config.min_impact_fee_bps = new_min;
        if (config.default_impact_fee_bps < new_min) {
            config.default_impact_fee_bps = new_min;
        };
    } else {
        abort errors::e_invalid_update_kind()
    };

    config.total_updates_executed = errors::safe_add_u64(config.total_updates_executed, 1);
    config.last_updated_ms = now;

    event::emit(ConfigUpdateExecutedEvent {
        config_id,
        update_id,
        update_kind: kind,
        executor: ctx.sender(),
        executed_at_ms: now,
    });
}

/// Cancels a pending update before execution.
public fun cancel_queued_update(
    config: &mut ProtocolConfig,
    cap: &AdminCap,
    update_id: u64,
    clock: &Clock,
    ctx: &TxContext,
) {
    assert_admin(config, cap);
    assert!(config.pending_updates.contains(update_id), errors::e_update_not_found());

    let now = clock.timestamp_ms();
    let config_id = object::id(config);
    let update = config.pending_updates.borrow_mut(update_id);

    assert!(!update.executed, errors::e_update_already_executed());
    assert!(!update.cancelled, errors::e_update_cancelled());
    update.cancelled = true;

    config.total_updates_cancelled = errors::safe_add_u64(config.total_updates_cancelled, 1);
    config.last_updated_ms = now;

    event::emit(ConfigUpdateCancelledEvent {
        config_id,
        update_id,
        actor: ctx.sender(),
        cancelled_at_ms: now,
    });
}

/// Transfers `AdminCap` with an explicit audit event for governance handoff
/// (e.g. from deployer EOA to a multisig).
public fun handoff_admin_cap(
    config: &ProtocolConfig,
    cap: AdminCap,
    new_admin: address,
) {
    assert_admin(config, &cap);
    assert!(new_admin != @0x0, errors::e_zero_address());
    event::emit(AdminCapTransferredNotice {
        config_id: object::id(config),
        admin_cap_id: object::id(&cap),
        to: new_admin,
    });
    transfer::public_transfer(cap, new_admin);
}

// --- Cross-Package Invariant Guards ---

/// Verifies `cap` is the authentic `AdminCap` bound to `config`.
public fun assert_admin(config: &ProtocolConfig, cap: &AdminCap) {
    assert!(cap.config_id == object::id(config), errors::e_invalid_config_cap());
    assert!(object::id(cap) == config.admin_cap_id, errors::e_not_admin());
}

/// Aborts when the emergency circuit breaker is active.
public fun assert_not_paused(config: &ProtocolConfig) {
    assert!(!config.breaker.paused, errors::e_protocol_paused());
}

/// Aborts when the caller module's expected schema version does not match.
public fun assert_version(config: &ProtocolConfig, expected_version: u64) {
    assert!(config.version == expected_version, errors::e_version_mismatch());
}

/// Combined operational guard called by all state-mutating sibling packages.
public fun assert_operational(config: &ProtocolConfig, expected_version: u64) {
    assert_not_paused(config);
    assert_version(config, expected_version);
}

/// Validates an impact fee BPS value against both configured bounds and hard cap.
public fun assert_valid_impact_fee_bps(config: &ProtocolConfig, fee_bps: u64) {
    assert!(fee_bps <= errors::hard_max_fee_bps(), errors::e_fee_bps_exceeds_max_cap());
    assert!(
        fee_bps >= config.min_impact_fee_bps && fee_bps <= config.max_impact_fee_bps,
        errors::e_fee_bps_out_of_range(),
    );
}

/// Overflow-safe BPS computation delegating to `errors::safe_mul_bps`.
public fun compute_bps_amount(amount: u64, fee_bps: u64): u64 {
    assert!(fee_bps <= errors::hard_max_fee_bps(), errors::e_fee_bps_exceeds_max_cap());
    errors::safe_mul_bps(amount, fee_bps)
}

// --- Read-Only View Accessors ---

public fun version(config: &ProtocolConfig): u64 { config.version }
public fun is_paused(config: &ProtocolConfig): bool { config.breaker.paused }
public fun paused_at_ms(config: &ProtocolConfig): u64 { config.breaker.paused_at_ms }
public fun pause_reason(config: &ProtocolConfig): String { config.pause_reason }
public fun treasury_address(config: &ProtocolConfig): address { config.treasury_address }
public fun default_impact_fee_bps(config: &ProtocolConfig): u64 { config.default_impact_fee_bps }
public fun min_impact_fee_bps(config: &ProtocolConfig): u64 { config.min_impact_fee_bps }
public fun max_impact_fee_bps(config: &ProtocolConfig): u64 { config.max_impact_fee_bps }
public fun timelock_delay_ms(config: &ProtocolConfig): u64 { config.timelock_delay_ms }
public fun next_update_id(config: &ProtocolConfig): u64 { config.next_update_id }
public fun total_updates_executed(config: &ProtocolConfig): u64 { config.total_updates_executed }
public fun total_updates_cancelled(config: &ProtocolConfig): u64 { config.total_updates_cancelled }
public fun last_updated_ms(config: &ProtocolConfig): u64 { config.last_updated_ms }
public fun admin_cap_id(config: &ProtocolConfig): ID { config.admin_cap_id }
public fun cap_config_id(cap: &AdminCap): ID { cap.config_id }

/// Returns the effective fee BPS for a module key, falling back to the global
/// default when no module override is registered.
public fun module_fee_bps(config: &ProtocolConfig, module_key: vector<u8>): u64 {
    if (config.module_fees_bps.contains(&module_key)) {
        *config.module_fees_bps.get(&module_key)
    } else {
        config.default_impact_fee_bps
    }
}

public fun has_pending_update(config: &ProtocolConfig, update_id: u64): bool {
    config.pending_updates.contains(update_id)
}

public fun pending_update_execute_after_ms(config: &ProtocolConfig, update_id: u64): u64 {
    assert!(config.pending_updates.contains(update_id), errors::e_update_not_found());
    config.pending_updates.borrow(update_id).execute_after_ms
}

public fun pending_update_is_executed(config: &ProtocolConfig, update_id: u64): bool {
    assert!(config.pending_updates.contains(update_id), errors::e_update_not_found());
    config.pending_updates.borrow(update_id).executed
}

public fun pending_update_is_cancelled(config: &ProtocolConfig, update_id: u64): bool {
    assert!(config.pending_updates.contains(update_id), errors::e_update_not_found());
    config.pending_updates.borrow(update_id).cancelled
}

public fun pending_update_kind(config: &ProtocolConfig, update_id: u64): u8 {
    assert!(config.pending_updates.contains(update_id), errors::e_update_not_found());
    config.pending_updates.borrow(update_id).update_kind
}

// --- Internal Helpers ---

fun enqueue_update_internal(
    config: &mut ProtocolConfig,
    update_kind: u8,
    new_address: Option<address>,
    new_u64: Option<u64>,
    target_key: vector<u8>,
    reason: String,
    clock: &Clock,
    ctx: &TxContext,
): u64 {
    assert!(reason.length() > 0, errors::e_empty_reason());
    let now = clock.timestamp_ms();
    let execute_after_ms = errors::safe_add_u64(now, config.timelock_delay_ms);
    let update_id = config.next_update_id;
    config.next_update_id = errors::safe_add_u64(update_id, 1);
    let proposer = ctx.sender();

    let update = PendingConfigUpdate {
        update_id,
        update_kind,
        new_address,
        new_u64,
        target_key,
        reason,
        proposer,
        queued_at_ms: now,
        execute_after_ms,
        executed: false,
        cancelled: false,
    };

    config.pending_updates.add(update_id, update);
    config.last_updated_ms = now;

    event::emit(ConfigUpdateQueuedEvent {
        config_id: object::id(config),
        update_id,
        update_kind,
        proposer,
        queued_at_ms: now,
        execute_after_ms,
        target_key,
        reason,
    });

    update_id
}

// --- Test Helpers ---

#[test_only]
public fun init_for_testing(ctx: &mut TxContext) {
    init(ctx);
}

#[test_only]
public fun update_kind_treasury(): u8 { UPDATE_TREASURY }

#[test_only]
public fun update_kind_default_fee(): u8 { UPDATE_DEFAULT_FEE_BPS }

#[test_only]
public fun update_kind_module_fee(): u8 { UPDATE_MODULE_FEE_BPS }

#[test_only]
public fun update_kind_timelock(): u8 { UPDATE_TIMELOCK_DELAY }

#[test_only]
public fun update_kind_version(): u8 { UPDATE_VERSION_MIGRATE }

#[test_only]
public fun update_kind_max_fee(): u8 { UPDATE_MAX_FEE_BPS }
