/// On-chain Walrus Blob Proof anchoring, DAG lineage linking, Red Stuff
/// sliver/epoch attestation, and superseding audit version chains.
module walrus_oracle::blob_proof;

use citadel_core::config::{Self, AdminCap, ProtocolConfig};
use citadel_core::errors;
use std::option::{Self, Option};
use std::string::{Self, String};
use sui::clock::Clock;
use sui::event;
use sui::object::{Self, ID, UID};
use sui::table::{Self, Table};
use sui::transfer;
use sui::tx_context::TxContext;
use sui::vec_set::{Self, VecSet};

// --- Error codes (2000..2099) ---
const EInvalidContentKind: u64 = 2000;
const EDuplicateBlobId: u64 = 2001;
const EEmptyBlobId: u64 = 2002;
const EInvalidHashLength: u64 = 2003;
const EInvalidEpochRange: u64 = 2004;
const EProofAlreadySuperseded: u64 = 2005;
const EContentKindMismatch: u64 = 2006;
const EInvalidRelationKind: u64 = 2007;
const ESelfDagLink: u64 = 2008;
const EInvalidSliverCount: u64 = 2009;
const EBlobSizeExceedsLimit: u64 = 2010;
const EEpochNotExtended: u64 = 2011;
const ENotProofOwnerOrAdmin: u64 = 2012;
const EInvalidOracleConfig: u64 = 2013;
const EZeroQuorum: u64 = 2014;
const EQuorumExceedsCurators: u64 = 2015;
const EZeroBlobSize: u64 = 2016;
const EInvalidEpochExtension: u64 = 2017;
const EInvalidBlobIdFormat: u64 = 2018;

const MAX_BLOB_ID_LEN: u64 = 128;

/// Module schema version aligned with `citadel_core::config`.
const MODULE_VERSION: u64 = 1;

/// Supported Walrus proof content kinds.
const KIND_AUDIT: u8 = 1;
const KIND_CAPSULE: u8 = 2;
const KIND_FLURRY_CARD: u8 = 3;
const KIND_REPLAY: u8 = 4;
const KIND_CERTIFICATE: u8 = 5;

/// Supported DAG edge relationship kinds.
const REL_SUPERSEDES: u8 = 1;
const REL_DERIVED_FROM: u8 = 2;
const REL_BUNDLED_IN: u8 = 3;
const REL_EVIDENCE_FOR: u8 = 4;
const REL_REPLAY_OF: u8 = 5;

/// Default maximum anchored blob size (10 GiB).
const DEFAULT_MAX_BLOB_SIZE: u64 = 10_737_418_240;

/// Expected SHA-256 digest length in bytes.
const SHA256_LEN: u64 = 32;

/// Shared Walrus Oracle registry storing anti-duplicate blob index, DAG
/// adjacency lists, superseding pointers, and active curator capability IDs.
public struct OracleRegistry has key {
    id: UID,
    config_id: ID,
    version: u64,
    total_proofs: u64,
    total_dag_links: u64,
    total_queries: u64,
    min_quorum: u64,
    max_blob_size_bytes: u64,
    blob_index: Table<vector<u8>, ID>,
    dag_children: Table<ID, vector<ID>>,
    superseded_by: Table<ID, ID>,
    active_curators: VecSet<ID>,
}

/// On-chain cryptographic anchor for a Walrus blob.
public struct WalrusBlobProof has key, store {
    id: UID,
    blob_id: String,
    blob_id_bytes: vector<u8>,
    content_kind: u8,
    content_sha256: vector<u8>,
    size_bytes: u64,
    sliver_count: u64,
    start_epoch: u64,
    end_epoch: u64,
    uploader: address,
    previous_proof_id: Option<ID>,
    version_number: u64,
    is_superseded: bool,
    attestation_count: u64,
    last_attested_ms: u64,
    metadata_uri: String,
    created_at_ms: u64,
}

/// Directed DAG edge linking two anchored Walrus blob proofs.
public struct DagLink has key, store {
    id: UID,
    parent_proof_id: ID,
    child_proof_id: ID,
    relation_kind: u8,
    note: String,
    creator: address,
    created_at_ms: u64,
}

// --- Events ---

public struct OracleInitializedEvent has copy, drop {
    registry_id: ID,
    config_id: ID,
    min_quorum: u64,
    max_blob_size_bytes: u64,
}

public struct BlobProofAnchoredEvent has copy, drop {
    registry_id: ID,
    proof_id: ID,
    blob_id: String,
    content_kind: u8,
    size_bytes: u64,
    sliver_count: u64,
    start_epoch: u64,
    end_epoch: u64,
    version_number: u64,
    previous_proof_id: Option<ID>,
    uploader: address,
    timestamp_ms: u64,
}

public struct ProofSupersededEvent has copy, drop {
    registry_id: ID,
    old_proof_id: ID,
    new_proof_id: ID,
    new_version_number: u64,
    timestamp_ms: u64,
}

public struct DagLinkCreatedEvent has copy, drop {
    registry_id: ID,
    link_id: ID,
    parent_proof_id: ID,
    child_proof_id: ID,
    relation_kind: u8,
    creator: address,
    timestamp_ms: u64,
}

public struct ProofEpochExtendedEvent has copy, drop {
    registry_id: ID,
    proof_id: ID,
    old_end_epoch: u64,
    new_end_epoch: u64,
    timestamp_ms: u64,
}

public struct BlobProofQueriedEvent has copy, drop {
    registry_id: ID,
    proof_id: ID,
    blob_id: String,
    viewer: address,
    timestamp_ms: u64,
}

// --- Initialization ---

/// Initializes and shares the `OracleRegistry` linked to `ProtocolConfig`.
public fun init_oracle_registry(
    config: &ProtocolConfig,
    cap: &AdminCap,
    min_quorum: u64,
    ctx: &mut TxContext,
): ID {
    config::assert_admin(config, cap);
    assert!(min_quorum > 0, EZeroQuorum);

    let uid = object::new(ctx);
    let registry_id = object::uid_to_inner(&uid);
    let config_id = object::id(config);

    let registry = OracleRegistry {
        id: uid,
        config_id,
        version: MODULE_VERSION,
        total_proofs: 0,
        total_dag_links: 0,
        total_queries: 0,
        min_quorum,
        max_blob_size_bytes: DEFAULT_MAX_BLOB_SIZE,
        blob_index: table::new(ctx),
        dag_children: table::new(ctx),
        superseded_by: table::new(ctx),
        active_curators: vec_set::empty(),
    };

    event::emit(OracleInitializedEvent {
        registry_id,
        config_id,
        min_quorum,
        max_blob_size_bytes: DEFAULT_MAX_BLOB_SIZE,
    });

    transfer::share_object(registry);
    registry_id
}

/// Updates the maximum anchored blob size ceiling (admin-gated).
public fun set_max_blob_size(
    registry: &mut OracleRegistry,
    config: &ProtocolConfig,
    cap: &AdminCap,
    max_bytes: u64,
) {
    assert_admin_binding(registry, config, cap);
    assert!(max_bytes > 0, EZeroBlobSize);
    registry.max_blob_size_bytes = max_bytes;
}

/// Updates the attestation quorum requirement (admin-gated).
public fun set_min_quorum(
    registry: &mut OracleRegistry,
    config: &ProtocolConfig,
    cap: &AdminCap,
    new_quorum: u64,
) {
    assert_admin_binding(registry, config, cap);
    assert!(new_quorum > 0, EZeroQuorum);
    assert!(
        registry.active_curators.length() == 0 || new_quorum <= registry.active_curators.length(),
        EQuorumExceedsCurators,
    );
    registry.min_quorum = new_quorum;
}

// --- Proof Anchoring ---

/// Anchors a new root `WalrusBlobProof` into the registry with duplicate
/// prevention, SHA-256 verification length checks, and Red Stuff sliver bounds.
public fun anchor_blob_proof(
    registry: &mut OracleRegistry,
    config: &ProtocolConfig,
    blob_id: String,
    content_kind: u8,
    content_sha256: vector<u8>,
    size_bytes: u64,
    sliver_count: u64,
    start_epoch: u64,
    end_epoch: u64,
    metadata_uri: String,
    clock: &Clock,
    ctx: &mut TxContext,
): WalrusBlobProof {
    assert_operational_binding(registry, config);
    validate_proof_inputs(
        registry,
        &blob_id,
        content_kind,
        &content_sha256,
        size_bytes,
        sliver_count,
        start_epoch,
        end_epoch,
    );

    let blob_id_bytes = *blob_id.as_bytes();
    assert!(!registry.blob_index.contains(blob_id_bytes), EDuplicateBlobId);

    let now = clock.timestamp_ms();
    let proof_uid = object::new(ctx);
    let proof_id = object::uid_to_inner(&proof_uid);
    let uploader = ctx.sender();

    let proof = WalrusBlobProof {
        id: proof_uid,
        blob_id,
        blob_id_bytes,
        content_kind,
        content_sha256,
        size_bytes,
        sliver_count,
        start_epoch,
        end_epoch,
        uploader,
        previous_proof_id: option::none(),
        version_number: 1,
        is_superseded: false,
        attestation_count: 0,
        last_attested_ms: 0,
        metadata_uri,
        created_at_ms: now,
    };

    registry.blob_index.add(blob_id_bytes, proof_id);
    registry.total_proofs = errors::safe_add_u64(registry.total_proofs, 1);

    event::emit(BlobProofAnchoredEvent {
        registry_id: object::id(registry),
        proof_id,
        blob_id,
        content_kind,
        size_bytes,
        sliver_count,
        start_epoch,
        end_epoch,
        version_number: 1,
        previous_proof_id: option::none(),
        uploader,
        timestamp_ms: now,
    });

    proof
}

/// Anchors a new version superseding an existing proof (e.g. audit dossier v2),
/// enforcing linear chain integrity (no forks on already-superseded proofs) and
/// automatically creating a `REL_SUPERSEDES` `DagLink`.
public fun anchor_superseding_proof(
    registry: &mut OracleRegistry,
    config: &ProtocolConfig,
    previous_proof: &mut WalrusBlobProof,
    blob_id: String,
    content_sha256: vector<u8>,
    size_bytes: u64,
    sliver_count: u64,
    start_epoch: u64,
    end_epoch: u64,
    metadata_uri: String,
    note: String,
    clock: &Clock,
    ctx: &mut TxContext,
): (WalrusBlobProof, DagLink) {
    assert_operational_binding(registry, config);
    assert!(!previous_proof.is_superseded, EProofAlreadySuperseded);

    let content_kind = previous_proof.content_kind;
    validate_proof_inputs(
        registry,
        &blob_id,
        content_kind,
        &content_sha256,
        size_bytes,
        sliver_count,
        start_epoch,
        end_epoch,
    );

    let blob_id_bytes = *blob_id.as_bytes();
    assert!(!registry.blob_index.contains(blob_id_bytes), EDuplicateBlobId);

    let prev_id = object::id(previous_proof);
    let next_version = errors::safe_add_u64(previous_proof.version_number, 1);
    let now = clock.timestamp_ms();
    let proof_uid = object::new(ctx);
    let new_proof_id = object::uid_to_inner(&proof_uid);
    let uploader = ctx.sender();

    previous_proof.is_superseded = true;

    let new_proof = WalrusBlobProof {
        id: proof_uid,
        blob_id,
        blob_id_bytes,
        content_kind,
        content_sha256,
        size_bytes,
        sliver_count,
        start_epoch,
        end_epoch,
        uploader,
        previous_proof_id: option::some(prev_id),
        version_number: next_version,
        is_superseded: false,
        attestation_count: 0,
        last_attested_ms: 0,
        metadata_uri,
        created_at_ms: now,
    };

    registry.blob_index.add(blob_id_bytes, new_proof_id);
    registry.superseded_by.add(prev_id, new_proof_id);
    registry.total_proofs = errors::safe_add_u64(registry.total_proofs, 1);

    let link = create_dag_link_internal(
        registry,
        prev_id,
        new_proof_id,
        REL_SUPERSEDES,
        note,
        now,
        ctx,
    );

    event::emit(BlobProofAnchoredEvent {
        registry_id: object::id(registry),
        proof_id: new_proof_id,
        blob_id,
        content_kind,
        size_bytes,
        sliver_count,
        start_epoch,
        end_epoch,
        version_number: next_version,
        previous_proof_id: option::some(prev_id),
        uploader,
        timestamp_ms: now,
    });

    event::emit(ProofSupersededEvent {
        registry_id: object::id(registry),
        old_proof_id: prev_id,
        new_proof_id,
        new_version_number: next_version,
        timestamp_ms: now,
    });

    (new_proof, link)
}

/// Links two existing proofs into the on-chain Walrus DAG constellation.
public fun link_proofs(
    registry: &mut OracleRegistry,
    config: &ProtocolConfig,
    parent_proof: &WalrusBlobProof,
    child_proof: &WalrusBlobProof,
    relation_kind: u8,
    note: String,
    clock: &Clock,
    ctx: &mut TxContext,
): DagLink {
    assert_operational_binding(registry, config);
    assert!(
        relation_kind >= REL_SUPERSEDES && relation_kind <= REL_REPLAY_OF,
        EInvalidRelationKind,
    );

    let parent_id = object::id(parent_proof);
    let child_id = object::id(child_proof);
    assert!(parent_id != child_id, ESelfDagLink);

    if (relation_kind == REL_SUPERSEDES) {
        assert!(parent_proof.content_kind == child_proof.content_kind, EContentKindMismatch);
    };

    create_dag_link_internal(
        registry,
        parent_id,
        child_id,
        relation_kind,
        note,
        clock.timestamp_ms(),
        ctx,
    )
}

/// Extends a proof's storage end epoch directly by its original uploader or admin.
public fun extend_proof_epoch(
    registry: &OracleRegistry,
    config: &ProtocolConfig,
    proof: &mut WalrusBlobProof,
    new_end_epoch: u64,
    clock: &Clock,
    ctx: &TxContext,
) {
    assert_operational_binding(registry, config);
    assert!(ctx.sender() == proof.uploader, ENotProofOwnerOrAdmin);
    apply_epoch_extension(registry, proof, new_end_epoch, clock.timestamp_ms());
}

/// Records an indexed query event for telemetry and proof-access auditing.
public fun record_proof_query(
    registry: &mut OracleRegistry,
    config: &ProtocolConfig,
    proof: &WalrusBlobProof,
    clock: &Clock,
    ctx: &TxContext,
) {
    assert_operational_binding(registry, config);
    registry.total_queries = errors::safe_add_u64(registry.total_queries, 1);
    event::emit(BlobProofQueriedEvent {
        registry_id: object::id(registry),
        proof_id: object::id(proof),
        blob_id: proof.blob_id,
        viewer: ctx.sender(),
        timestamp_ms: clock.timestamp_ms(),
    });
}

// --- Package-Internal Hooks for `walrus_oracle::attestation` ---

public(package) fun register_curator_cap_id(registry: &mut OracleRegistry, cap_id: ID) {
    if (!registry.active_curators.contains(&cap_id)) {
        registry.active_curators.insert(cap_id);
    };
}

public(package) fun revoke_curator_cap_id(registry: &mut OracleRegistry, cap_id: ID) {
    if (registry.active_curators.contains(&cap_id)) {
        registry.active_curators.remove(&cap_id);
    };
}

public(package) fun is_curator_cap_active(registry: &OracleRegistry, cap_id: ID): bool {
    registry.active_curators.contains(&cap_id)
}

public(package) fun active_curator_count(registry: &OracleRegistry): u64 {
    registry.active_curators.length()
}

public(package) fun record_attestation(
    proof: &mut WalrusBlobProof,
    count_added: u64,
    timestamp_ms: u64,
) {
    proof.attestation_count = errors::safe_add_u64(proof.attestation_count, count_added);
    proof.last_attested_ms = timestamp_ms;
}

public(package) fun apply_epoch_extension(
    registry: &OracleRegistry,
    proof: &mut WalrusBlobProof,
    new_end_epoch: u64,
    timestamp_ms: u64,
) {
    assert!(new_end_epoch > proof.end_epoch, EEpochNotExtended);
    assert!(new_end_epoch > proof.start_epoch, EInvalidEpochExtension);
    let old_end_epoch = proof.end_epoch;
    proof.end_epoch = new_end_epoch;

    event::emit(ProofEpochExtendedEvent {
        registry_id: object::id(registry),
        proof_id: object::id(proof),
        old_end_epoch,
        new_end_epoch,
        timestamp_ms,
    });
}

public(package) fun assert_admin_binding(
    registry: &OracleRegistry,
    config: &ProtocolConfig,
    cap: &AdminCap,
) {
    config::assert_admin(config, cap);
    assert!(registry.config_id == object::id(config), EInvalidOracleConfig);
}

public(package) fun assert_operational_binding(
    registry: &OracleRegistry,
    config: &ProtocolConfig,
) {
    config::assert_operational(config, registry.version);
    assert!(registry.config_id == object::id(config), EInvalidOracleConfig);
}

// --- Internal Helpers ---

fun validate_proof_inputs(
    registry: &OracleRegistry,
    blob_id: &String,
    content_kind: u8,
    content_sha256: &vector<u8>,
    size_bytes: u64,
    sliver_count: u64,
    start_epoch: u64,
    end_epoch: u64,
) {
    assert!(blob_id.length() > 0, EEmptyBlobId);
    assert!(blob_id.length() <= MAX_BLOB_ID_LEN, EInvalidBlobIdFormat);
    let bytes = blob_id.as_bytes();
    let mut i = 0;
    while (i < bytes.length()) {
        let b = bytes[i];
        assert!(b > 32 && b != 47 && b != 92 && b != 63 && b != 35, EInvalidBlobIdFormat);
        i = i + 1;
    };
    assert!(is_valid_content_kind(content_kind), EInvalidContentKind);
    assert!(content_sha256.length() == SHA256_LEN, EInvalidHashLength);
    assert!(size_bytes > 0, EZeroBlobSize);
    assert!(size_bytes <= registry.max_blob_size_bytes, EBlobSizeExceedsLimit);
    assert!(sliver_count > 0, EInvalidSliverCount);
    assert!(end_epoch > start_epoch, EInvalidEpochRange);
}

fun create_dag_link_internal(
    registry: &mut OracleRegistry,
    parent_proof_id: ID,
    child_proof_id: ID,
    relation_kind: u8,
    note: String,
    timestamp_ms: u64,
    ctx: &mut TxContext,
): DagLink {
    let uid = object::new(ctx);
    let link_id = object::uid_to_inner(&uid);
    let creator = ctx.sender();

    if (registry.dag_children.contains(parent_proof_id)) {
        let children = registry.dag_children.borrow_mut(parent_proof_id);
        children.push_back(child_proof_id);
    } else {
        registry.dag_children.add(parent_proof_id, vector[child_proof_id]);
    };

    registry.total_dag_links = errors::safe_add_u64(registry.total_dag_links, 1);

    event::emit(DagLinkCreatedEvent {
        registry_id: object::id(registry),
        link_id,
        parent_proof_id,
        child_proof_id,
        relation_kind,
        creator,
        timestamp_ms,
    });

    DagLink {
        id: uid,
        parent_proof_id,
        child_proof_id,
        relation_kind,
        note,
        creator,
        created_at_ms: timestamp_ms,
    }
}

public fun is_valid_content_kind(kind: u8): bool {
    kind == KIND_AUDIT
        || kind == KIND_CAPSULE
        || kind == KIND_FLURRY_CARD
        || kind == KIND_REPLAY
        || kind == KIND_CERTIFICATE
}

// --- Constant Accessors ---

public fun kind_audit(): u8 { KIND_AUDIT }
public fun kind_capsule(): u8 { KIND_CAPSULE }
public fun kind_flurry_card(): u8 { KIND_FLURRY_CARD }
public fun kind_replay(): u8 { KIND_REPLAY }
public fun kind_certificate(): u8 { KIND_CERTIFICATE }

public fun rel_supersedes(): u8 { REL_SUPERSEDES }
public fun rel_derived_from(): u8 { REL_DERIVED_FROM }
public fun rel_bundled_in(): u8 { REL_BUNDLED_IN }
public fun rel_evidence_for(): u8 { REL_EVIDENCE_FOR }
public fun rel_replay_of(): u8 { REL_REPLAY_OF }

// --- Read-Only View Accessors ---

public fun total_proofs(registry: &OracleRegistry): u64 { registry.total_proofs }
public fun total_dag_links(registry: &OracleRegistry): u64 { registry.total_dag_links }
public fun total_queries(registry: &OracleRegistry): u64 { registry.total_queries }
public fun min_quorum(registry: &OracleRegistry): u64 { registry.min_quorum }
public fun max_blob_size_bytes(registry: &OracleRegistry): u64 { registry.max_blob_size_bytes }
public fun has_blob(registry: &OracleRegistry, blob_id: String): bool {
    registry.blob_index.contains(*blob_id.as_bytes())
}
public fun lookup_proof_id(registry: &OracleRegistry, blob_id: String): Option<ID> {
    let key = *blob_id.as_bytes();
    if (registry.blob_index.contains(key)) {
        option::some(*registry.blob_index.borrow(key))
    } else {
        option::none()
    }
}
public fun dag_children_of(registry: &OracleRegistry, parent_id: ID): vector<ID> {
    if (registry.dag_children.contains(parent_id)) {
        *registry.dag_children.borrow(parent_id)
    } else {
        vector[]
    }
}
public fun superseded_by(registry: &OracleRegistry, old_proof_id: ID): Option<ID> {
    if (registry.superseded_by.contains(old_proof_id)) {
        option::some(*registry.superseded_by.borrow(old_proof_id))
    } else {
        option::none()
    }
}

public fun blob_id(proof: &WalrusBlobProof): String { proof.blob_id }
public fun content_kind(proof: &WalrusBlobProof): u8 { proof.content_kind }
public fun content_sha256(proof: &WalrusBlobProof): vector<u8> { proof.content_sha256 }
public fun size_bytes(proof: &WalrusBlobProof): u64 { proof.size_bytes }
public fun sliver_count(proof: &WalrusBlobProof): u64 { proof.sliver_count }
public fun start_epoch(proof: &WalrusBlobProof): u64 { proof.start_epoch }
public fun end_epoch(proof: &WalrusBlobProof): u64 { proof.end_epoch }
public fun uploader(proof: &WalrusBlobProof): address { proof.uploader }
public fun previous_proof_id(proof: &WalrusBlobProof): Option<ID> { proof.previous_proof_id }
public fun version_number(proof: &WalrusBlobProof): u64 { proof.version_number }
public fun is_superseded(proof: &WalrusBlobProof): bool { proof.is_superseded }
public fun attestation_count(proof: &WalrusBlobProof): u64 { proof.attestation_count }
public fun metadata_uri(proof: &WalrusBlobProof): String { proof.metadata_uri }
public fun created_at_ms(proof: &WalrusBlobProof): u64 { proof.created_at_ms }

public fun link_parent_id(link: &DagLink): ID { link.parent_proof_id }
public fun link_child_id(link: &DagLink): ID { link.child_proof_id }
public fun link_relation_kind(link: &DagLink): u8 { link.relation_kind }

// --- Test Helper ---

#[test_only]
public fun dummy_note(): String {
    string::utf8(b"test")
}
