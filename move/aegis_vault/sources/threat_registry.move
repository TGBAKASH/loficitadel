/// Crowd-Immune Threat Registry — records anonymized, deterministic-proof-backed
/// Threat Crystals linked to Walrus Blob IDs, with quorum dispute protection to
/// prevent malicious poisoning of legitimate packages like $LOFI.
module aegis_vault::threat_registry;

use std::string::String;
use sui::event;
use sui::table::{Self, Table};

const EAlreadyExists: u64 = 10;
const ENotFound: u64 = 11;
const EInvalidDigest: u64 = 12;
const ENotEvaluator: u64 = 13;
const EAlreadyDisputed: u64 = 14;
const EInvalidMetadata: u64 = 15;

const MAX_BLOB_ID_LEN: u64 = 128;
const MAX_FAMILY_CODE: u8 = 5;
const MAX_SEVERITY: u8 = 4;
const MAX_DISPUTE_VOTERS: u64 = 1_000;

public struct RegistryAdminCap has key, store {
    id: UID,
    registry_id: ID,
}

public struct ThreatCrystalEntry has store, drop {
    walrus_blob_id: String,
    package_id: address,
    family_code: u8,
    severity: u8,
    evidence_sha256: vector<u8>,
    reporter: address,
    dispute_votes: u64,
    dispute_voters: vector<address>,
    quarantined: bool,
    verified_proof: bool,
}

public struct ThreatRegistry has key {
    id: UID,
    next_id: u64,
    entries: Table<u64, ThreatCrystalEntry>,
    total_verified: u64,
    total_disputed: u64,
    admin_cap_id: ID,
}

public struct ThreatSubmittedEvent has copy, drop {
    entry_id: u64,
    package_id: address,
    family_code: u8,
    severity: u8,
    verified_proof: bool,
}

public struct ThreatDisputedEvent has copy, drop {
    entry_id: u64,
    dispute_votes: u64,
    quarantined: bool,
}

fun init(ctx: &mut TxContext) {
    let reg_uid = object::new(ctx);
    let registry_id = object::uid_to_inner(&reg_uid);
    let cap_uid = object::new(ctx);
    let admin_cap_id = object::uid_to_inner(&cap_uid);
    transfer::share_object(ThreatRegistry {
        id: reg_uid,
        next_id: 1,
        entries: table::new(ctx),
        total_verified: 0,
        total_disputed: 0,
        admin_cap_id,
    });
    transfer::public_transfer(RegistryAdminCap { id: cap_uid, registry_id }, ctx.sender());
}

/// Permissionless submission tagged `verified_proof = false` until evaluator confirms.
public fun submit_threat_crystal(
    registry: &mut ThreatRegistry,
    walrus_blob_id: String,
    package_id: address,
    family_code: u8,
    severity: u8,
    evidence_sha256: vector<u8>,
    ctx: &TxContext,
): u64 {
    assert!(evidence_sha256.length() == 32, EInvalidDigest);
    assert!(package_id != @0x0, EInvalidMetadata);
    assert!(family_code <= MAX_FAMILY_CODE, EInvalidMetadata);
    assert!(severity <= MAX_SEVERITY, EInvalidMetadata);
    let blob_len = walrus_blob_id.length();
    assert!(blob_len > 0 && blob_len <= MAX_BLOB_ID_LEN, EInvalidMetadata);
    let id = registry.next_id;
    assert!(!registry.entries.contains(id), EAlreadyExists);
    registry.next_id = id + 1;
    registry.entries.add(id, ThreatCrystalEntry {
        walrus_blob_id,
        package_id,
        family_code,
        severity,
        evidence_sha256,
        reporter: ctx.sender(),
        dispute_votes: 0,
        dispute_voters: vector[],
        quarantined: false,
        verified_proof: false,
    });
    event::emit(ThreatSubmittedEvent {
        entry_id: id,
        package_id,
        family_code,
        severity,
        verified_proof: false,
    });
    id
}

/// Evaluator marks deterministic bytecode proof verified after reproduction.
public fun mark_verified(
    registry: &mut ThreatRegistry,
    cap: &RegistryAdminCap,
    entry_id: u64,
) {
    assert!(cap.registry_id == object::id(registry), ENotEvaluator);
    assert!(object::id(cap) == registry.admin_cap_id, ENotEvaluator);
    assert!(registry.entries.contains(entry_id), ENotFound);
    let entry = registry.entries.borrow_mut(entry_id);
    if (!entry.verified_proof) {
        entry.verified_proof = true;
        registry.total_verified = registry.total_verified + 1;
    };
}

/// Community anti-poisoning dispute counter (1 vote per unique address);
/// quarantines entry at >= 3 distinct disputes to resist single-actor Sybil silencing.
public fun dispute_entry(registry: &mut ThreatRegistry, entry_id: u64, ctx: &TxContext) {
    assert!(registry.entries.contains(entry_id), ENotFound);
    let sender = ctx.sender();
    let entry = registry.entries.borrow_mut(entry_id);
    // Do NOT allow unbonded community disputes to silence/quarantine evaluator-verified entries.
    assert!(!entry.verified_proof, ENotEvaluator);
    assert!(!entry.dispute_voters.contains(&sender), EAlreadyDisputed);
    assert!(entry.dispute_voters.length() < MAX_DISPUTE_VOTERS, EAlreadyDisputed);
    entry.dispute_voters.push_back(sender);
    entry.dispute_votes = entry.dispute_votes + 1;
    if (entry.dispute_votes >= 3 && !entry.quarantined) {
        entry.quarantined = true;
        registry.total_disputed = registry.total_disputed + 1;
    };
    event::emit(ThreatDisputedEvent {
        entry_id,
        dispute_votes: entry.dispute_votes,
        quarantined: entry.quarantined,
    });
}

public fun entry_verified(registry: &ThreatRegistry, entry_id: u64): bool {
    assert!(registry.entries.contains(entry_id), ENotFound);
    registry.entries.borrow(entry_id).verified_proof
}

public fun entry_quarantined(registry: &ThreatRegistry, entry_id: u64): bool {
    assert!(registry.entries.contains(entry_id), ENotFound);
    registry.entries.borrow(entry_id).quarantined
}

public fun total_verified(registry: &ThreatRegistry): u64 { registry.total_verified }
public fun total_disputed(registry: &ThreatRegistry): u64 { registry.total_disputed }

#[test_only]
public fun init_for_testing(ctx: &mut TxContext) {
    init(ctx);
}
