#[test_only]
module walrus_oracle::walrus_oracle_tests;

use citadel_core::config::{Self, AdminCap, ProtocolConfig};
use std::string;
use sui::clock;
use sui::object;
use sui::test_scenario;
use sui::transfer;
use walrus_oracle::attestation::{Self, AttestationRound, CuratorCap};
use walrus_oracle::blob_proof::{Self, OracleRegistry, WalrusBlobProof};

const ADMIN: address = @0xAD;
const CURATOR_1: address = @0xC1;
const CURATOR_2: address = @0xC2;
const USER: address = @0xB1;

fun sample_hash(seed: u8): vector<u8> {
    let mut out = vector[];
    let mut i = 0;
    while (i < 32) {
        out.push_back(seed);
        i = i + 1;
    };
    out
}

fun setup(scenario: &mut test_scenario::Scenario, quorum: u64) {
    config::init_for_testing(scenario.ctx());
    scenario.next_tx(ADMIN);
    let cfg = scenario.take_shared<ProtocolConfig>();
    let cap = scenario.take_from_sender<AdminCap>();
    let _reg_id = blob_proof::init_oracle_registry(&cfg, &cap, quorum, scenario.ctx());
    scenario.return_to_sender(cap);
    test_scenario::return_shared(cfg);
    scenario.next_tx(ADMIN);
}

#[test]
fun test_anchor_dag_chain_and_superseding_audit() {
    let mut scenario = test_scenario::begin(ADMIN);
    setup(&mut scenario, 2);

    let clock_obj = clock::create_for_testing(scenario.ctx());
    let cfg = scenario.take_shared<ProtocolConfig>();
    let mut reg = scenario.take_shared<OracleRegistry>();

    let mut audit_v1 = blob_proof::anchor_blob_proof(
        &mut reg,
        &cfg,
        string::utf8(b"walrus_audit_blob_v1"),
        blob_proof::kind_audit(),
        sample_hash(1),
        4096,
        16,
        10,
        50,
        string::utf8(b"walrus://walrus_audit_blob_v1"),
        &clock_obj,
        scenario.ctx(),
    );
    let v1_id = object::id(&audit_v1);
    assert!(blob_proof::has_blob(&reg, string::utf8(b"walrus_audit_blob_v1")));
    assert!(blob_proof::version_number(&audit_v1) == 1);
    assert!(!blob_proof::is_superseded(&audit_v1));

    let (audit_v2, supersede_link) = blob_proof::anchor_superseding_proof(
        &mut reg,
        &cfg,
        &mut audit_v1,
        string::utf8(b"walrus_audit_blob_v2"),
        sample_hash(2),
        8192,
        32,
        12,
        80,
        string::utf8(b"walrus://walrus_audit_blob_v2"),
        string::utf8(b"Patched fee rounding finding"),
        &clock_obj,
        scenario.ctx(),
    );
    let v2_id = object::id(&audit_v2);
    assert!(blob_proof::is_superseded(&audit_v1));
    assert!(blob_proof::version_number(&audit_v2) == 2);
    assert!(*blob_proof::previous_proof_id(&audit_v2).borrow() == v1_id);
    assert!(*blob_proof::superseded_by(&reg, v1_id).borrow() == v2_id);
    assert!(blob_proof::link_relation_kind(&supersede_link) == blob_proof::rel_supersedes());

    let capsule = blob_proof::anchor_blob_proof(
        &mut reg,
        &cfg,
        string::utf8(b"walrus_capsule_01"),
        blob_proof::kind_capsule(),
        sample_hash(3),
        2048,
        8,
        12,
        40,
        string::utf8(b"walrus://walrus_capsule_01"),
        &clock_obj,
        scenario.ctx(),
    );
    let evidence_link = blob_proof::link_proofs(
        &mut reg,
        &cfg,
        &audit_v2,
        &capsule,
        blob_proof::rel_evidence_for(),
        string::utf8(b"Supporting bytecode snapshot"),
        &clock_obj,
        scenario.ctx(),
    );
    assert!(blob_proof::link_parent_id(&evidence_link) == v2_id);
    assert!(blob_proof::total_proofs(&reg) == 3);
    assert!(blob_proof::total_dag_links(&reg) == 2);
    assert!(blob_proof::dag_children_of(&reg, v2_id).length() == 1);

    blob_proof::record_proof_query(&mut reg, &cfg, &audit_v2, &clock_obj, scenario.ctx());
    assert!(blob_proof::total_queries(&reg) == 1);

    transfer::public_transfer(audit_v1, ADMIN);
    transfer::public_transfer(audit_v2, ADMIN);
    transfer::public_transfer(capsule, ADMIN);
    transfer::public_transfer(supersede_link, ADMIN);
    transfer::public_transfer(evidence_link, ADMIN);
    clock_obj.destroy_for_testing();
    test_scenario::return_shared(reg);
    test_scenario::return_shared(cfg);
    scenario.end();
}

#[test]
#[expected_failure(abort_code = 2000)]
fun test_invalid_content_kind_aborts() {
    let mut scenario = test_scenario::begin(ADMIN);
    setup(&mut scenario, 1);

    let clock_obj = clock::create_for_testing(scenario.ctx());
    let cfg = scenario.take_shared<ProtocolConfig>();
    let mut reg = scenario.take_shared<OracleRegistry>();

    let proof = blob_proof::anchor_blob_proof(
        &mut reg,
        &cfg,
        string::utf8(b"bad_kind_blob"),
        99,
        sample_hash(7),
        1024,
        4,
        1,
        10,
        string::utf8(b""),
        &clock_obj,
        scenario.ctx(),
    );

    transfer::public_transfer(proof, ADMIN);
    clock_obj.destroy_for_testing();
    test_scenario::return_shared(reg);
    test_scenario::return_shared(cfg);
    scenario.end();
}

#[test]
#[expected_failure(abort_code = 2001)]
fun test_duplicate_blob_id_aborts() {
    let mut scenario = test_scenario::begin(ADMIN);
    setup(&mut scenario, 1);

    let clock_obj = clock::create_for_testing(scenario.ctx());
    let cfg = scenario.take_shared<ProtocolConfig>();
    let mut reg = scenario.take_shared<OracleRegistry>();

    let p1 = blob_proof::anchor_blob_proof(
        &mut reg,
        &cfg,
        string::utf8(b"dup_blob"),
        blob_proof::kind_replay(),
        sample_hash(5),
        1000,
        8,
        5,
        25,
        string::utf8(b""),
        &clock_obj,
        scenario.ctx(),
    );
    let p2 = blob_proof::anchor_blob_proof(
        &mut reg,
        &cfg,
        string::utf8(b"dup_blob"),
        blob_proof::kind_replay(),
        sample_hash(6),
        1000,
        8,
        5,
        25,
        string::utf8(b""),
        &clock_obj,
        scenario.ctx(),
    );

    transfer::public_transfer(p1, ADMIN);
    transfer::public_transfer(p2, ADMIN);
    clock_obj.destroy_for_testing();
    test_scenario::return_shared(reg);
    test_scenario::return_shared(cfg);
    scenario.end();
}

#[test]
#[expected_failure(abort_code = 1001)]
fun test_pause_blocks_anchoring() {
    let mut scenario = test_scenario::begin(ADMIN);
    setup(&mut scenario, 1);

    let clock_obj = clock::create_for_testing(scenario.ctx());
    let mut cfg = scenario.take_shared<ProtocolConfig>();
    let cap = scenario.take_from_sender<AdminCap>();
    let mut reg = scenario.take_shared<OracleRegistry>();

    config::pause_protocol(&mut cfg, &cap, string::utf8(b"Pause oracle"), &clock_obj, scenario.ctx());

    let p = blob_proof::anchor_blob_proof(
        &mut reg,
        &cfg,
        string::utf8(b"blocked_blob"),
        blob_proof::kind_certificate(),
        sample_hash(4),
        128,
        4,
        1,
        10,
        string::utf8(b""),
        &clock_obj,
        scenario.ctx(),
    );

    transfer::public_transfer(p, ADMIN);
    clock_obj.destroy_for_testing();
    test_scenario::return_shared(reg);
    scenario.return_to_sender(cap);
    test_scenario::return_shared(cfg);
    scenario.end();
}

#[test]
fun test_curator_quorum_epoch_renewal_and_direct_extend() {
    let mut scenario = test_scenario::begin(ADMIN);
    setup(&mut scenario, 2);

    let mut clock_obj = clock::create_for_testing(scenario.ctx());
    clock_obj.set_for_testing(1_000);

    let cfg = scenario.take_shared<ProtocolConfig>();
    let admin_cap = scenario.take_from_sender<AdminCap>();
    let mut reg = scenario.take_shared<OracleRegistry>();

    let _c1 = attestation::grant_curator_cap(
        &mut reg,
        &cfg,
        &admin_cap,
        CURATOR_1,
        string::utf8(b"Curator Alpha"),
        &clock_obj,
        scenario.ctx(),
    );
    let _c2 = attestation::grant_curator_cap(
        &mut reg,
        &cfg,
        &admin_cap,
        CURATOR_2,
        string::utf8(b"Curator Beta"),
        &clock_obj,
        scenario.ctx(),
    );

    scenario.return_to_sender(admin_cap);
    test_scenario::return_shared(reg);
    test_scenario::return_shared(cfg);

    // Uploader anchors proof and extends once directly.
    scenario.next_tx(USER);
    let cfg = scenario.take_shared<ProtocolConfig>();
    let mut reg = scenario.take_shared<OracleRegistry>();
    let mut proof = blob_proof::anchor_blob_proof(
        &mut reg,
        &cfg,
        string::utf8(b"walrus_audit_quorum"),
        blob_proof::kind_audit(),
        sample_hash(9),
        16384,
        64,
        10,
        30,
        string::utf8(b"walrus://walrus_audit_quorum"),
        &clock_obj,
        scenario.ctx(),
    );
    blob_proof::extend_proof_epoch(&reg, &cfg, &mut proof, 40, &clock_obj, scenario.ctx());
    assert!(blob_proof::end_epoch(&proof) == 40);
    transfer::public_share_object(proof);
    test_scenario::return_shared(reg);
    test_scenario::return_shared(cfg);

    // Curator 1 opens an epoch renewal round to epoch 100 and approves.
    scenario.next_tx(CURATOR_1);
    let cfg = scenario.take_shared<ProtocolConfig>();
    let reg = scenario.take_shared<OracleRegistry>();
    let proof = scenario.take_shared<WalrusBlobProof>();
    let cap1 = scenario.take_from_sender<CuratorCap>();
    let _round_id = attestation::open_attestation_round(
        &reg,
        &cfg,
        &cap1,
        &proof,
        attestation::round_kind_epoch_renewal(),
        sample_hash(10),
        100,
        600_000,
        &clock_obj,
        scenario.ctx(),
    );
    scenario.return_to_sender(cap1);
    test_scenario::return_shared(proof);
    test_scenario::return_shared(reg);
    test_scenario::return_shared(cfg);

    scenario.next_tx(CURATOR_1);
    let cfg = scenario.take_shared<ProtocolConfig>();
    let reg = scenario.take_shared<OracleRegistry>();
    let cap1 = scenario.take_from_sender<CuratorCap>();
    let mut round = scenario.take_shared<AttestationRound>();
    attestation::vote_attestation(&reg, &cfg, &cap1, &mut round, true, &clock_obj, scenario.ctx());
    scenario.return_to_sender(cap1);
    test_scenario::return_shared(round);
    test_scenario::return_shared(reg);
    test_scenario::return_shared(cfg);

    // Curator 2 approves and finalizes quorum.
    scenario.next_tx(CURATOR_2);
    clock_obj.increment_for_testing(50_000);
    let cfg = scenario.take_shared<ProtocolConfig>();
    let reg = scenario.take_shared<OracleRegistry>();
    let cap2 = scenario.take_from_sender<CuratorCap>();
    let mut round = scenario.take_shared<AttestationRound>();
    let mut proof = scenario.take_shared<WalrusBlobProof>();
    attestation::vote_attestation(&reg, &cfg, &cap2, &mut round, true, &clock_obj, scenario.ctx());
    attestation::finalize_round(&reg, &cfg, &mut round, &mut proof, &clock_obj);

    assert!(attestation::is_finalized(&round));
    assert!(attestation::approval_count(&round) == 2);
    assert!(blob_proof::end_epoch(&proof) == 100);
    assert!(blob_proof::attestation_count(&proof) == 2);

    scenario.return_to_sender(cap2);
    test_scenario::return_shared(proof);
    test_scenario::return_shared(round);
    test_scenario::return_shared(reg);
    test_scenario::return_shared(cfg);
    clock_obj.destroy_for_testing();
    scenario.end();
}
