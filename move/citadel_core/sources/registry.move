/// Authorized module witness / address registry and dynamic package upgrade
/// metadata tracker for the Lofi Citadel suite.
module citadel_core::registry;

use citadel_core::config::{Self, AdminCap, ProtocolConfig};
use citadel_core::errors;
use std::string::String;
use sui::clock::Clock;
use sui::event;
use sui::object::{Self, ID, UID};
use sui::table::{Self, Table};
use sui::transfer;
use sui::tx_context::TxContext;
use sui::vec_set::{Self, VecSet};

/// Upper bound on authorized operator addresses to keep VecSet scans bounded.
const MAX_AUTHORIZED_ADDRESSES: u64 = 128;

/// Dynamic upgrade metadata recorded for each sibling Citadel package.
public struct PackageMetadata has store, drop {
    module_key: vector<u8>,
    package_id: ID,
    version: u64,
    active: bool,
    audit_walrus_blob_id: String,
    updated_at_ms: u64,
    updated_by: address,
}

/// Shared registry of authorized addresses, witness keys, and package upgrades.
public struct ModuleRegistry has key {
    id: UID,
    config_id: ID,
    registry_version: u64,
    authorized_addresses: VecSet<address>,
    authorized_witnesses: Table<vector<u8>, bool>,
    packages: Table<vector<u8>, PackageMetadata>,
    registered_count: u64,
    last_updated_ms: u64,
}

// --- Events ---

public struct RegistryCreatedEvent has copy, drop {
    registry_id: ID,
    config_id: ID,
    registry_version: u64,
}

public struct AddressAuthorizedEvent has copy, drop {
    registry_id: ID,
    account: address,
    authorized: bool,
    actor: address,
    timestamp_ms: u64,
}

public struct WitnessKeyUpdatedEvent has copy, drop {
    registry_id: ID,
    witness_key: vector<u8>,
    authorized: bool,
    actor: address,
    timestamp_ms: u64,
}

public struct PackageMetadataRegisteredEvent has copy, drop {
    registry_id: ID,
    module_key: vector<u8>,
    package_id: ID,
    version: u64,
    audit_walrus_blob_id: String,
    timestamp_ms: u64,
}

public struct PackageStatusToggledEvent has copy, drop {
    registry_id: ID,
    module_key: vector<u8>,
    active: bool,
    timestamp_ms: u64,
}

// --- Creation ---

/// Creates and shares a `ModuleRegistry` bound to `config`.
public fun create_registry(
    config: &ProtocolConfig,
    cap: &AdminCap,
    clock: &Clock,
    ctx: &mut TxContext,
): ID {
    config::assert_admin(config, cap);

    let uid = object::new(ctx);
    let registry_id = object::uid_to_inner(&uid);
    let config_id = object::id(config);
    let version = config::version(config);

    let registry = ModuleRegistry {
        id: uid,
        config_id,
        registry_version: version,
        authorized_addresses: vec_set::empty(),
        authorized_witnesses: table::new(ctx),
        packages: table::new(ctx),
        registered_count: 0,
        last_updated_ms: clock.timestamp_ms(),
    };

    event::emit(RegistryCreatedEvent {
        registry_id,
        config_id,
        registry_version: version,
    });

    transfer::share_object(registry);
    registry_id
}

// --- Authorized Address Management ---

public fun authorize_address(
    registry: &mut ModuleRegistry,
    config: &ProtocolConfig,
    cap: &AdminCap,
    account: address,
    clock: &Clock,
    ctx: &TxContext,
) {
    assert_admin_and_binding(registry, config, cap);
    assert!(account != @0x0, errors::e_zero_address());
    assert!(!registry.authorized_addresses.contains(&account), errors::e_already_authorized());
    assert!(
        registry.authorized_addresses.length() < MAX_AUTHORIZED_ADDRESSES,
        errors::e_max_authorized_reached(),
    );

    let now = clock.timestamp_ms();
    registry.authorized_addresses.insert(account);
    registry.last_updated_ms = now;

    event::emit(AddressAuthorizedEvent {
        registry_id: object::id(registry),
        account,
        authorized: true,
        actor: ctx.sender(),
        timestamp_ms: now,
    });
}

public fun revoke_address(
    registry: &mut ModuleRegistry,
    config: &ProtocolConfig,
    cap: &AdminCap,
    account: address,
    clock: &Clock,
    ctx: &TxContext,
) {
    assert_admin_and_binding(registry, config, cap);
    assert!(registry.authorized_addresses.contains(&account), errors::e_not_authorized());

    let now = clock.timestamp_ms();
    registry.authorized_addresses.remove(&account);
    registry.last_updated_ms = now;

    event::emit(AddressAuthorizedEvent {
        registry_id: object::id(registry),
        account,
        authorized: false,
        actor: ctx.sender(),
        timestamp_ms: now,
    });
}

// --- Authorized Module Witness Keys ---

public fun set_witness_key_authorized(
    registry: &mut ModuleRegistry,
    config: &ProtocolConfig,
    cap: &AdminCap,
    witness_key: vector<u8>,
    authorized: bool,
    clock: &Clock,
    ctx: &TxContext,
) {
    assert_admin_and_binding(registry, config, cap);
    assert!(!witness_key.is_empty(), errors::e_empty_module_key());

    if (registry.authorized_witnesses.contains(witness_key)) {
        let flag = registry.authorized_witnesses.borrow_mut(witness_key);
        *flag = authorized;
    } else {
        registry.authorized_witnesses.add(witness_key, authorized);
    };

    let now = clock.timestamp_ms();
    registry.last_updated_ms = now;

    event::emit(WitnessKeyUpdatedEvent {
        registry_id: object::id(registry),
        witness_key,
        authorized,
        actor: ctx.sender(),
        timestamp_ms: now,
    });
}

// --- Dynamic Package Upgrade Metadata ---

/// Registers a new Citadel package entry (e.g. `b"walrus_oracle"`).
public fun register_package(
    registry: &mut ModuleRegistry,
    config: &ProtocolConfig,
    cap: &AdminCap,
    module_key: vector<u8>,
    package_id: ID,
    version: u64,
    audit_walrus_blob_id: String,
    clock: &Clock,
    ctx: &TxContext,
) {
    assert_admin_and_binding(registry, config, cap);
    assert!(!module_key.is_empty(), errors::e_empty_module_key());
    assert!(version > 0, errors::e_invalid_version_upgrade());
    assert!(!registry.packages.contains(module_key), errors::e_module_key_already_registered());

    let now = clock.timestamp_ms();
    let metadata = PackageMetadata {
        module_key,
        package_id,
        version,
        active: true,
        audit_walrus_blob_id,
        updated_at_ms: now,
        updated_by: ctx.sender(),
    };

    registry.packages.add(module_key, metadata);
    registry.registered_count = errors::safe_add_u64(registry.registered_count, 1);
    registry.last_updated_ms = now;

    event::emit(PackageMetadataRegisteredEvent {
        registry_id: object::id(registry),
        module_key,
        package_id,
        version,
        audit_walrus_blob_id,
        timestamp_ms: now,
    });
}

/// Records an upgraded package ID & monotonically increasing version.
public fun upgrade_package_metadata(
    registry: &mut ModuleRegistry,
    config: &ProtocolConfig,
    cap: &AdminCap,
    module_key: vector<u8>,
    new_package_id: ID,
    new_version: u64,
    audit_walrus_blob_id: String,
    clock: &Clock,
    ctx: &TxContext,
) {
    assert_admin_and_binding(registry, config, cap);
    assert!(registry.packages.contains(module_key), errors::e_module_key_not_found());

    let now = clock.timestamp_ms();
    let entry_mut = registry.packages.borrow_mut(module_key);
    assert!(new_version > entry_mut.version, errors::e_invalid_version_upgrade());

    entry_mut.package_id = new_package_id;
    entry_mut.version = new_version;
    entry_mut.audit_walrus_blob_id = audit_walrus_blob_id;
    entry_mut.updated_at_ms = now;
    entry_mut.updated_by = ctx.sender();
    registry.last_updated_ms = now;

    event::emit(PackageMetadataRegisteredEvent {
        registry_id: object::id(registry),
        module_key,
        package_id: new_package_id,
        version: new_version,
        audit_walrus_blob_id,
        timestamp_ms: now,
    });
}

public fun set_package_active(
    registry: &mut ModuleRegistry,
    config: &ProtocolConfig,
    cap: &AdminCap,
    module_key: vector<u8>,
    active: bool,
    clock: &Clock,
) {
    assert_admin_and_binding(registry, config, cap);
    assert!(registry.packages.contains(module_key), errors::e_module_key_not_found());

    let now = clock.timestamp_ms();
    let entry_mut = registry.packages.borrow_mut(module_key);
    entry_mut.active = active;
    registry.last_updated_ms = now;

    event::emit(PackageStatusToggledEvent {
        registry_id: object::id(registry),
        module_key,
        active,
        timestamp_ms: now,
    });
}

/// Syncs `registry_version` forward after `ProtocolConfig` migrates version.
public fun sync_registry_version(
    registry: &mut ModuleRegistry,
    config: &ProtocolConfig,
    cap: &AdminCap,
    clock: &Clock,
) {
    assert_admin_and_binding(registry, config, cap);
    let target_version = config::version(config);
    assert!(target_version > registry.registry_version, errors::e_invalid_version_upgrade());
    registry.registry_version = target_version;
    registry.last_updated_ms = clock.timestamp_ms();
}

// --- Read-Only & Guard Helpers ---

public fun assert_admin_and_binding(
    registry: &ModuleRegistry,
    config: &ProtocolConfig,
    cap: &AdminCap,
) {
    config::assert_admin(config, cap);
    assert!(registry.config_id == object::id(config), errors::e_invalid_registry_cap());
}

public fun assert_authorized_address(registry: &ModuleRegistry, account: address) {
    assert!(registry.authorized_addresses.contains(&account), errors::e_not_authorized());
}

public fun assert_authorized_witness(registry: &ModuleRegistry, witness_key: vector<u8>) {
    assert!(is_witness_authorized(registry, witness_key), errors::e_not_authorized());
}

public fun is_address_authorized(registry: &ModuleRegistry, account: address): bool {
    registry.authorized_addresses.contains(&account)
}

public fun is_witness_authorized(registry: &ModuleRegistry, witness_key: vector<u8>): bool {
    if (!registry.authorized_witnesses.contains(witness_key)) {
        return false
    };
    *registry.authorized_witnesses.borrow(witness_key)
}

public fun has_package(registry: &ModuleRegistry, module_key: vector<u8>): bool {
    registry.packages.contains(module_key)
}

public fun package_version(registry: &ModuleRegistry, module_key: vector<u8>): u64 {
    assert!(registry.packages.contains(module_key), errors::e_module_key_not_found());
    registry.packages.borrow(module_key).version
}

public fun package_id(registry: &ModuleRegistry, module_key: vector<u8>): ID {
    assert!(registry.packages.contains(module_key), errors::e_module_key_not_found());
    registry.packages.borrow(module_key).package_id
}

public fun is_package_active(registry: &ModuleRegistry, module_key: vector<u8>): bool {
    assert!(registry.packages.contains(module_key), errors::e_module_key_not_found());
    registry.packages.borrow(module_key).active
}

public fun package_audit_blob_id(registry: &ModuleRegistry, module_key: vector<u8>): String {
    assert!(registry.packages.contains(module_key), errors::e_module_key_not_found());
    registry.packages.borrow(module_key).audit_walrus_blob_id
}

public fun registered_count(registry: &ModuleRegistry): u64 { registry.registered_count }
public fun authorized_address_count(registry: &ModuleRegistry): u64 {
    registry.authorized_addresses.length()
}
public fun registry_version(registry: &ModuleRegistry): u64 { registry.registry_version }
public fun config_id(registry: &ModuleRegistry): ID { registry.config_id }
