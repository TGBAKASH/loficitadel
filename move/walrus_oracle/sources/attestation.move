/// Multisig/curator quorum attestation tracker for Walrus audit dossiers and
/// Red Stuff epoch renewals.
module walrus_oracle::attestation;

use citadel_core::config::{AdminCap, ProtocolConfig};
use std::string::String;
use sui::clock::Clock;
use sui::event;
use sui::object::{Self, ID, UID};
use sui::transfer;
use sui::tx_context::TxContext;
use sui::vec_set::{Self, VecSet};
use walrus_oracle::blob_proof::{Self, OracleRegistry, WalrusBlobProof};

// --- Error codes (2050..2099) ---
const ECuratorInactive: u64 = 2050;
const EInvalidCuratorRegistry: u64 = 2051;
const EAlreadyVoted: u64 = 2052;
const ERoundAlreadyFinalized: u64 = 2053;
const ERoundRejected: u64 = 2054;
const ERoundExpired: u64 = 2055;
const EQuorumNotReached: u64 = 2056;
const EInvalidRoundKind: u64 = 2057;
const EProofMismatch: u64 = 2058;
const EInvalidExpiryWindow: u64 = 2059;
const EInvalidDigestLength: u64 = 2060;
const EInvalidProposedEpoch: u64 = 2061;

/// Attestation round types.
const ROUND_AUDIT_DOSSIER: u8 = 1;
const ROUND_EPOCH_RENEWAL: u8 = 2;

/// Minimum round duration (5 minutes) and maximum (30 days).
const MIN_ROUND_DURATION_MS: u64 = 300_000;
const MAX_ROUND_DURATION_MS: u64 = 2_592_000_000;

/// Capability granting a curator permission to attest audit dossiers and epoch renewals.
public struct CuratorCap has key, store {
    id: UID,
    registry_id: ID,
    label: String,
    issued_at_ms: u64,
}

/// Shared quorum tracker bound to a single `WalrusBlobProof`.
public struct AttestationRound has key {
    id: UID,
    registry_id: ID,
    proof_id: ID,
    round_kind: u8,
    dossier_hash: vector<u8>,
    proposed_end_epoch: u64,
    required_quorum: u64,
    approvers: VecSet<address>,
    approver_caps: VecSet<ID>,
    rejectors: VecSet<address>,
    rejector_caps: VecSet<ID>,
    finalized: bool,
    rejected: bool,
    created_at_ms: u64,
    expires_at_ms: u64,
}

// --- Events ---

public struct CuratorGrantedEvent has copy, drop {
    registry_id: ID,
    curator_cap_id: ID,
    recipient: address,
    label: String,
    timestamp_ms: u64,
}

public struct CuratorRevokedEvent has copy, drop {
    registry_id: ID,
    curator_cap_id: ID,
    timestamp_ms: u64,
}

public struct AttestationRoundOpenedEvent has copy, drop {
    registry_id: ID,
    round_id: ID,
    proof_id: ID,
    round_kind: u8,
    required_quorum: u64,
    proposed_end_epoch: u64,
    expires_at_ms: u64,
}

public struct CuratorVotedEvent has copy, drop {
    round_id: ID,
    proof_id: ID,
    curator: address,
    curator_cap_id: ID,
    approved: bool,
    approval_count: u64,
    rejection_count: u64,
    timestamp_ms: u64,
}

public struct QuorumFinalizedEvent has copy, drop {
    registry_id: ID,
    round_id: ID,
    proof_id: ID,
    round_kind: u8,
    approvals: u64,
    timestamp_ms: u64,
}

// --- Curator Lifecycle ---

/// Mints a `CuratorCap` and activates it inside `OracleRegistry`.
public fun grant_curator_cap(
    registry: &mut OracleRegistry,
    config: &ProtocolConfig,
    admin_cap: &AdminCap,
    recipient: address,
    label: String,
    clock: &Clock,
    ctx: &mut TxContext,
): ID {
    blob_proof::assert_admin_binding(registry, config, admin_cap);

    let uid = object::new(ctx);
    let curator_cap_id = object::uid_to_inner(&uid);
    let now = clock.timestamp_ms();
    let registry_id = object::id(registry);

    let cap = CuratorCap {
        id: uid,
        registry_id,
        label,
        issued_at_ms: now,
    };

    blob_proof::register_curator_cap_id(registry, curator_cap_id);

    event::emit(CuratorGrantedEvent {
        registry_id,
        curator_cap_id,
        recipient,
        label,
        timestamp_ms: now,
    });

    transfer::public_transfer(cap, recipient);
    curator_cap_id
}

/// Revokes an active curator cap ID immediately so it can no longer sign rounds.
public fun revoke_curator_cap(
    registry: &mut OracleRegistry,
    config: &ProtocolConfig,
    admin_cap: &AdminCap,
    curator_cap_id: ID,
    clock: &Clock,
) {
    blob_proof::assert_admin_binding(registry, config, admin_cap);
    blob_proof::revoke_curator_cap_id(registry, curator_cap_id);

    event::emit(CuratorRevokedEvent {
        registry_id: object::id(registry),
        curator_cap_id,
        timestamp_ms: clock.timestamp_ms(),
    });
}

// --- Quorum Rounds ---

/// Opens a new attestation round for an audit dossier or Red Stuff epoch renewal.
public fun open_attestation_round(
    registry: &OracleRegistry,
    config: &ProtocolConfig,
    curator_cap: &CuratorCap,
    proof: &WalrusBlobProof,
    round_kind: u8,
    dossier_hash: vector<u8>,
    proposed_end_epoch: u64,
    duration_ms: u64,
    clock: &Clock,
    ctx: &mut TxContext,
): ID {
    blob_proof::assert_operational_binding(registry, config);
    assert_active_curator(registry, curator_cap);
    assert!(
        round_kind == ROUND_AUDIT_DOSSIER || round_kind == ROUND_EPOCH_RENEWAL,
        EInvalidRoundKind,
    );
    assert!(dossier_hash.length() == 32, EInvalidDigestLength);
    assert!(
        duration_ms >= MIN_ROUND_DURATION_MS && duration_ms <= MAX_ROUND_DURATION_MS,
        EInvalidExpiryWindow,
    );

    if (round_kind == ROUND_EPOCH_RENEWAL) {
        assert!(proposed_end_epoch > blob_proof::end_epoch(proof), EInvalidProposedEpoch);
    };

    let now = clock.timestamp_ms();
    let expires_at_ms = citadel_core::errors::safe_add_u64(now, duration_ms);
    let uid = object::new(ctx);
    let round_id = object::uid_to_inner(&uid);
    let registry_id = object::id(registry);
    let proof_id = object::id(proof);
    let required_quorum = blob_proof::min_quorum(registry);

    let round = AttestationRound {
        id: uid,
        registry_id,
        proof_id,
        round_kind,
        dossier_hash,
        proposed_end_epoch,
        required_quorum,
        approvers: vec_set::empty(),
        approver_caps: vec_set::empty(),
        rejectors: vec_set::empty(),
        rejector_caps: vec_set::empty(),
        finalized: false,
        rejected: false,
        created_at_ms: now,
        expires_at_ms,
    };

    event::emit(AttestationRoundOpenedEvent {
        registry_id,
        round_id,
        proof_id,
        round_kind,
        required_quorum,
        proposed_end_epoch,
        expires_at_ms,
    });

    transfer::share_object(round);
    round_id
}

/// Casts an approval or rejection vote. Tracks both sender address and curator
/// cap ID to prevent sybil double-voting by transferring a cap mid-round.
public fun vote_attestation(
    registry: &OracleRegistry,
    config: &ProtocolConfig,
    curator_cap: &CuratorCap,
    round: &mut AttestationRound,
    approve: bool,
    clock: &Clock,
    ctx: &TxContext,
) {
    blob_proof::assert_operational_binding(registry, config);
    assert_active_curator(registry, curator_cap);
    assert!(round.registry_id == object::id(registry), EInvalidCuratorRegistry);
    assert!(!round.finalized, ERoundAlreadyFinalized);
    assert!(!round.rejected, ERoundRejected);

    let now = clock.timestamp_ms();
    assert!(now <= round.expires_at_ms, ERoundExpired);

    let voter = ctx.sender();
    let cap_id = object::id(curator_cap);
    assert!(!round.approvers.contains(&voter), EAlreadyVoted);
    assert!(!round.approver_caps.contains(&cap_id), EAlreadyVoted);
    assert!(!round.rejectors.contains(&voter), EAlreadyVoted);
    assert!(!round.rejector_caps.contains(&cap_id), EAlreadyVoted);

    if (approve) {
        round.approvers.insert(voter);
        round.approver_caps.insert(cap_id);
    } else {
        // Track rejector cap IDs separately so approver_caps stays strictly approvals
        // while still preventing 1 CuratorCap from casting multiple votes!
        round.rejector_caps.insert(cap_id);
        round.rejectors.insert(voter);
        let active_total = blob_proof::active_curator_count(registry);
        // Mark rejected once remaining possible approvals can never reach quorum.
        if (active_total > 0 && round.rejectors.length() + round.required_quorum > active_total) {
            round.rejected = true;
        };
    };

    event::emit(CuratorVotedEvent {
        round_id: object::id(round),
        proof_id: round.proof_id,
        curator: voter,
        curator_cap_id: cap_id,
        approved: approve,
        approval_count: round.approvers.length(),
        rejection_count: round.rejectors.length(),
        timestamp_ms: now,
    });
}

/// Finalizes a quorum-approved round and writes the attestation count (and
/// optional Red Stuff epoch renewal) directly onto the target `WalrusBlobProof`.
public fun finalize_round(
    registry: &OracleRegistry,
    config: &ProtocolConfig,
    round: &mut AttestationRound,
    proof: &mut WalrusBlobProof,
    clock: &Clock,
) {
    blob_proof::assert_operational_binding(registry, config);
    assert!(round.registry_id == object::id(registry), EInvalidCuratorRegistry);
    assert!(round.proof_id == object::id(proof), EProofMismatch);
    assert!(!round.finalized, ERoundAlreadyFinalized);
    assert!(!round.rejected, ERoundRejected);

    let now = clock.timestamp_ms();
    assert!(now <= round.expires_at_ms, ERoundExpired);
    let approvals = round.approvers.length();
    assert!(approvals >= round.required_quorum, EQuorumNotReached);

    round.finalized = true;
    blob_proof::record_attestation(proof, approvals, now);

    if (round.round_kind == ROUND_EPOCH_RENEWAL) {
        blob_proof::apply_epoch_extension(registry, proof, round.proposed_end_epoch, now);
    };

    event::emit(QuorumFinalizedEvent {
        registry_id: object::id(registry),
        round_id: object::id(round),
        proof_id: round.proof_id,
        round_kind: round.round_kind,
        approvals,
        timestamp_ms: now,
    });
}

// --- Internal Guard ---

fun assert_active_curator(registry: &OracleRegistry, cap: &CuratorCap) {
    assert!(cap.registry_id == object::id(registry), EInvalidCuratorRegistry);
    assert!(blob_proof::is_curator_cap_active(registry, object::id(cap)), ECuratorInactive);
}

// --- View & Constant Accessors ---

public fun round_kind_audit(): u8 { ROUND_AUDIT_DOSSIER }
public fun round_kind_epoch_renewal(): u8 { ROUND_EPOCH_RENEWAL }

public fun approval_count(round: &AttestationRound): u64 { round.approvers.length() }
public fun rejection_count(round: &AttestationRound): u64 { round.rejectors.length() }
public fun required_quorum(round: &AttestationRound): u64 { round.required_quorum }
public fun is_finalized(round: &AttestationRound): bool { round.finalized }
public fun is_rejected(round: &AttestationRound): bool { round.rejected }
public fun round_proof_id(round: &AttestationRound): ID { round.proof_id }
public fun proposed_end_epoch(round: &AttestationRound): u64 { round.proposed_end_epoch }
