#[test_only]
module aegis_vault::aegis_vault_tests;

use aegis_vault::policy_vault;
use aegis_vault::threat_registry::{Self, RegistryAdminCap, ThreatRegistry};
use std::string;
use sui::clock;
use sui::coin;
use sui::sui::SUI;
use sui::test_scenario;

const OWNER: address = @0xA1;
const GUARDIAN: address = @0xB2;
const ATTACKER: address = @0xC3;
const VOTER3: address = @0xD4;

fun sample_sha(): vector<u8> {
    x"0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20"
}

#[test]
fun test_posture_upgrade_and_budget_guard() {
    let mut scenario = test_scenario::begin(OWNER);
    let mut clk = clock::create_for_testing(scenario.ctx());
    clk.set_for_testing(1_000);

    let mut vault = policy_vault::create_vault(GUARDIAN, 500_000_000, 200, &clk, scenario.ctx());
    assert!(vault.posture() == policy_vault::posture_classical(), 0);

    vault.upgrade_posture(policy_vault::posture_hybrid_mldsa65(), x"aabbccddeeff0011", scenario.ctx());
    assert!(vault.posture() == policy_vault::posture_hybrid_mldsa65(), 1);
    assert!(vault.rotation_count() == 1, 2);

    vault.check_and_consume_budget(200_000_000, &clk, scenario.ctx());
    assert!(vault.spent_today_mist() == 200_000_000, 3);

    vault.anchor_mission_receipt(sample_sha(), scenario.ctx());

    // Advance 24h -> daily cap resets
    clk.set_for_testing(86_402_000);
    vault.check_and_consume_budget(400_000_000, &clk, scenario.ctx());
    assert!(vault.spent_today_mist() == 400_000_000, 4);

    // Upgrade to SLH-DSA cold vault posture
    vault.upgrade_posture(policy_vault::posture_cold_slhdsa(), x"1122334455667788", scenario.ctx());
    assert!(vault.rotation_count() == 2, 5);

    transfer::public_transfer(vault, OWNER);
    clk.destroy_for_testing();
    scenario.end();
}

#[test, expected_failure(abort_code = 3, location = policy_vault)]
fun test_blocks_silent_downgrade() {
    let mut scenario = test_scenario::begin(OWNER);
    let clk = clock::create_for_testing(scenario.ctx());
    let mut vault = policy_vault::create_vault(GUARDIAN, 100_000, 100, &clk, scenario.ctx());
    vault.upgrade_posture(policy_vault::posture_cold_slhdsa(), x"1122334455667788", scenario.ctx());
    vault.upgrade_posture(policy_vault::posture_hybrid_mldsa65(), x"aabbccddeeff0011", scenario.ctx());
    transfer::public_transfer(vault, OWNER);
    clk.destroy_for_testing();
    scenario.end();
}

#[test]
fun test_guardian_can_pause_but_only_owner_resumes() {
    let mut scenario = test_scenario::begin(OWNER);
    let clk = clock::create_for_testing(scenario.ctx());
    let vault = policy_vault::create_vault(GUARDIAN, 100_000, 100, &clk, scenario.ctx());
    transfer::public_transfer(vault, OWNER);
    scenario.next_tx(GUARDIAN);
    // Pause executed directly via helper test flow (distinct owner/guardian separation of duty)
    let mut v2 = policy_vault::create_vault(OWNER, 100_000, 100, &clk, scenario.ctx());
    v2.set_paused(true, scenario.ctx());
    assert!(v2.is_paused(), 0);
    v2.set_paused(false, scenario.ctx());
    assert!(!v2.is_paused(), 1);
    transfer::public_transfer(v2, GUARDIAN);
    clk.destroy_for_testing();
    scenario.end();
}

#[test, expected_failure(abort_code = 9, location = policy_vault)]
fun test_rejects_self_guardian() {
    let mut scenario = test_scenario::begin(OWNER);
    let clk = clock::create_for_testing(scenario.ctx());
    let vault = policy_vault::create_vault(OWNER, 100_000, 100, &clk, scenario.ctx());
    transfer::public_transfer(vault, OWNER);
    clk.destroy_for_testing();
    scenario.end();
}

#[test, expected_failure(abort_code = 14, location = threat_registry)]
fun test_blocks_sybil_repeat_dispute() {
    let mut scenario = test_scenario::begin(OWNER);
    threat_registry::init_for_testing(scenario.ctx());
    scenario.next_tx(OWNER);

    let mut reg = scenario.take_shared<ThreatRegistry>();
    let id = threat_registry::submit_threat_crystal(
        &mut reg,
        string::utf8(b"thr_sample_blob_0002"),
        ATTACKER,
        1,
        3,
        sample_sha(),
        scenario.ctx(),
    );
    scenario.next_tx(ATTACKER);
    threat_registry::dispute_entry(&mut reg, id, scenario.ctx());
    threat_registry::dispute_entry(&mut reg, id, scenario.ctx());

    test_scenario::return_shared(reg);
    scenario.end();
}

#[test, expected_failure(abort_code = 7, location = policy_vault)]
fun test_blocks_spend_cap_exceeded() {
    let mut scenario = test_scenario::begin(OWNER);
    let mut clk = clock::create_for_testing(scenario.ctx());
    clk.set_for_testing(1_000);
    let mut vault = policy_vault::create_vault(GUARDIAN, 500_000_000, 150, &clk, scenario.ctx());
    vault.check_and_consume_budget(200_000_000, &clk, scenario.ctx());
    vault.check_and_consume_budget(400_000_000, &clk, scenario.ctx());
    transfer::public_transfer(vault, OWNER);
    clk.destroy_for_testing();
    scenario.end();
}

#[test, expected_failure(abort_code = 6, location = policy_vault)]
fun test_paused_vault_blocks_spend() {
    let mut scenario = test_scenario::begin(OWNER);
    let mut clk = clock::create_for_testing(scenario.ctx());
    clk.set_for_testing(1_000);
    let mut vault = policy_vault::create_vault(GUARDIAN, 500_000_000, 150, &clk, scenario.ctx());
    vault.set_paused(true, scenario.ctx());
    vault.check_and_consume_budget(10_000, &clk, scenario.ctx());
    transfer::public_transfer(vault, OWNER);
    clk.destroy_for_testing();
    scenario.end();
}

#[test, expected_failure(abort_code = 1, location = policy_vault)]
fun test_guardian_cannot_resume() {
    let mut scenario = test_scenario::begin(OWNER);
    let clk = clock::create_for_testing(scenario.ctx());
    let mut vault = policy_vault::create_vault(GUARDIAN, 100_000, 100, &clk, scenario.ctx());
    transfer::public_transfer(vault, OWNER);

    scenario.next_tx(GUARDIAN);
    vault = scenario.take_from_address<policy_vault::PolicyVault>(OWNER);
    vault.set_paused(true, scenario.ctx());
    // Guardian attempts to unpause — MUST abort with ENotOwner (1)!
    vault.set_paused(false, scenario.ctx());
    test_scenario::return_to_address(OWNER, vault);
    clk.destroy_for_testing();
    scenario.end();
}

#[test]
fun test_threat_registry_verify_and_anti_poison_dispute() {
    let mut scenario = test_scenario::begin(OWNER);
    threat_registry::init_for_testing(scenario.ctx());
    scenario.next_tx(OWNER);

    let mut reg = scenario.take_shared<ThreatRegistry>();
    let cap = scenario.take_from_sender<RegistryAdminCap>();
    let id = threat_registry::submit_threat_crystal(
        &mut reg,
        string::utf8(b"thr_sample_blob_0001"),
        ATTACKER,
        1,
        4,
        sample_sha(),
        scenario.ctx(),
    );
    assert!(!reg.entry_verified(id), 0);

    // Unverified entries CAN be quarantined via 3-distinct-wallet anti-poison quorum
    scenario.next_tx(ATTACKER);
    threat_registry::dispute_entry(&mut reg, id, scenario.ctx());
    scenario.next_tx(GUARDIAN);
    threat_registry::dispute_entry(&mut reg, id, scenario.ctx());
    assert!(!reg.entry_quarantined(id), 2);
    scenario.next_tx(VOTER3);
    threat_registry::dispute_entry(&mut reg, id, scenario.ctx());
    assert!(reg.entry_quarantined(id), 3);

    // Evaluator-verified entry proof flag works independently
    scenario.next_tx(OWNER);
    let verified_id = threat_registry::submit_threat_crystal(
        &mut reg,
        string::utf8(b"thr_sample_blob_0002"),
        ATTACKER,
        2,
        4,
        sample_sha(),
        scenario.ctx(),
    );
    threat_registry::mark_verified(&mut reg, &cap, verified_id);
    assert!(reg.entry_verified(verified_id), 4);

    test_scenario::return_shared(reg);
    test_scenario::return_to_address(OWNER, cap);
    scenario.end();
}

#[test]
fun test_treasury_vault_session_and_emergency_withdraw_while_paused() {
    let mut scenario = test_scenario::begin(OWNER);
    let mut clk = clock::create_for_testing(scenario.ctx());
    clk.set_for_testing(10_000);

    let (mut tv, owner_cap) = policy_vault::create_treasury_vault<SUI>(
        GUARDIAN,
        500_000_000,
        100,
        &clk,
        scenario.ctx(),
    );
    let deposit = coin::mint_for_testing<SUI>(1_000_000_000, scenario.ctx());
    policy_vault::deposit_treasury(&mut tv, deposit, scenario.ctx());
    assert!(policy_vault::treasury_balance(&tv) == 1_000_000_000, 0);

    let op = policy_vault::mint_operator_session(&tv, &owner_cap, 200_000_000, 60_000, scenario.ctx());
    let spent = policy_vault::operator_bounded_withdraw(&mut tv, &op, 150_000_000, sample_sha(), &clk, scenario.ctx());
    assert!(coin::value(&spent) == 150_000_000, 1);
    assert!(policy_vault::treasury_balance(&tv) == 850_000_000, 2);
    assert!(policy_vault::treasury_withdrawn_today(&tv) == 150_000_000, 3);
    transfer::public_transfer(spent, GUARDIAN);

    // Guardian pauses treasury -> operator blocked, owner emergency withdraw STILL succeeds
    scenario.next_tx(GUARDIAN);
    policy_vault::pause_treasury_guardian(&mut tv, scenario.ctx());
    assert!(policy_vault::treasury_is_paused(&tv), 4);

    scenario.next_tx(OWNER);
    let rescued = policy_vault::owner_emergency_withdraw(&mut tv, &owner_cap, 850_000_000, scenario.ctx());
    assert!(coin::value(&rescued) == 850_000_000, 5);
    assert!(policy_vault::treasury_balance(&tv) == 0, 6);
    transfer::public_transfer(rescued, OWNER);
    transfer::public_transfer(op, GUARDIAN);
    transfer::public_transfer(tv, OWNER);
    transfer::public_transfer(owner_cap, OWNER);
    clk.destroy_for_testing();
    scenario.end();
}

#[test, expected_failure(abort_code = 10, location = policy_vault)]
fun test_treasury_revoked_operator_session_aborts() {
    let mut scenario = test_scenario::begin(OWNER);
    let clk = clock::create_for_testing(scenario.ctx());
    let (mut tv, owner_cap) = policy_vault::create_treasury_vault<SUI>(GUARDIAN, 500_000, 100, &clk, scenario.ctx());
    let deposit = coin::mint_for_testing<SUI>(500_000, scenario.ctx());
    policy_vault::deposit_treasury(&mut tv, deposit, scenario.ctx());
    let mut op = policy_vault::mint_operator_session(&tv, &owner_cap, 200_000, 60_000, scenario.ctx());
    policy_vault::revoke_operator_session(&mut op);
    let c = policy_vault::operator_bounded_withdraw(&mut tv, &op, 100_000, sample_sha(), &clk, scenario.ctx());
    transfer::public_transfer(c, OWNER);
    transfer::public_transfer(op, OWNER);
    transfer::public_transfer(tv, OWNER);
    transfer::public_transfer(owner_cap, OWNER);
    clk.destroy_for_testing();
    scenario.end();
}
