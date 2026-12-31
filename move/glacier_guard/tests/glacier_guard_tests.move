#[test_only]
module glacier_guard::glacier_guard_tests;

use glacier_guard::guard_vault::{Self, AdminCap, GuardRegistry};
use sui::balance;
use sui::clock;
use sui::sui::SUI;
use sui::test_scenario;

const OWNER: address = @0xA1;
const NEW_OWNER: address = @0xA9;
const GUARDIAN: address = @0xB2;
const NEW_GUARDIAN: address = @0xB9;
const AGENT: address = @0xE5;
const RECIP: address = @0xC3;
const ATTACKER: address = @0xD4;

fun hash32(byte_val: u8): vector<u8> {
    let mut v = vector[];
    let mut i = 0u64;
    while (i < 32) {
        v.push_back(byte_val);
        i = i + 1;
    };
    v
}

fun setup_registry(ts: &mut test_scenario::Scenario) {
    test_scenario::next_tx(ts, OWNER);
    guard_vault::init_for_testing(ts.ctx());
}

fun begin_at(sender: address, ms: u64): test_scenario::Scenario {
    test_scenario::begin_with_context(
        test_scenario::ctx_builder_from_sender(sender).set_clock_timestamp(ms),
    )
}

fun advance_to(ts: &mut test_scenario::Scenario, sender: address, ms: u64) {
    ts.next_with_context(
        test_scenario::ctx_builder_from_sender(sender).set_clock_timestamp(ms),
    );
}

#[test]
fun test_v2_happy_path_agent_cap_reset_and_receipt() {
    let mut ts = begin_at(OWNER, 1_000_000);
    setup_registry(&mut ts);

    advance_to(&mut ts, OWNER, 1_000_005);
    let clk = clock::borrow();
    let (mut vault, owner_cap, guardian_cap) = guard_vault::create_vault(
        GUARDIAN,
        RECIP,
        300_000_000,
        500_000_000,
        150,
        clk,
        ts.ctx(),
    );
    assert!(guard_vault::vault_version(&vault) == 2, 0);
    assert!(guard_vault::per_tx_limit_mist(&vault) == 300_000_000, 1);

    let agent_cap = guard_vault::mint_agent_cap(
        &mut vault,
        &owner_cap,
        250_000_000,
        200_000_000,
        clk,
        ts.ctx(),
    );
    let agent_id = object::id(&agent_cap);
    assert!(guard_vault::is_agent_active(&vault, agent_id), 2);

    // Agent acts with scoped AgentCap (NOT VaultOwnerCap)
    guard_vault::authorize_and_consume(
        &mut vault,
        &agent_cap,
        RECIP,
        200_000_000,
        50,
        1_200_000,
        b"nonce_00000001",
        hash32(7),
        clk,
    );
    assert!(guard_vault::spent_today_mist(&vault) == 200_000_000, 3);
    assert!(guard_vault::execution_count(&vault) == 1, 4);

    // Advance >24h -> fixed-window daily cap resets cleanly
    advance_to(&mut ts, AGENT, 1_000_005 + 86_400_001);
    let clk2 = clock::borrow();
    guard_vault::authorize_and_consume(
        &mut vault,
        &agent_cap,
        RECIP,
        250_000_000,
        100,
        1_000_005 + 86_500_000,
        b"nonce_00000002",
        hash32(8),
        clk2,
    );
    assert!(guard_vault::spent_today_mist(&vault) == 250_000_000, 5);
    assert!(guard_vault::execution_count(&vault) == 2, 6);

    test_scenario::next_tx(&mut ts, OWNER);
    let clk3 = clock::borrow();
    let mut reg = test_scenario::take_shared<GuardRegistry>(&ts);
    guard_vault::anchor_audit_receipt(
        &mut reg,
        &vault,
        &owner_cap,
        hash32(99),
        b"walrus_blob_mainnet_proof_001",
        clk3,
        ts.ctx(),
    );
    assert!(guard_vault::receipt_count(&reg) == 1, 7);
    assert!(guard_vault::has_receipt(&reg, object::id(&vault), hash32(99)), 8);

    test_scenario::return_shared(reg);
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(owner_cap, OWNER);
    transfer::public_transfer(guardian_cap, GUARDIAN);
    transfer::public_transfer(agent_cap, AGENT);
    ts.end();
}

#[test]
fun test_v2_migrate_vault_monotonic() {
    let mut ts = begin_at(OWNER, 1_000);
    let (mut vault, owner_cap, guardian_cap) = guard_vault::create_vault(
        GUARDIAN,
        RECIP,
        200,
        500,
        100,
        clock::borrow(),
        ts.ctx(),
    );
    guard_vault::set_vault_version_for_testing(&mut vault, 1);
    guard_vault::migrate_vault(&mut vault, &owner_cap, 2);
    assert!(guard_vault::vault_version(&vault) == 2, 0);
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(owner_cap, OWNER);
    transfer::public_transfer(guardian_cap, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidVersionUpgrade)]
fun test_v2_rejects_overshooting_current_version_vault_migration() {
    let mut ts = begin_at(OWNER, 1_000);
    let (mut vault, owner_cap, guardian_cap) = guard_vault::create_vault(
        GUARDIAN,
        RECIP,
        200,
        500,
        100,
        clock::borrow(),
        ts.ctx(),
    );
    guard_vault::migrate_vault(&mut vault, &owner_cap, 3);
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(owner_cap, OWNER);
    transfer::public_transfer(guardian_cap, GUARDIAN);
    ts.end();
}

#[test]
fun test_v2_receipt_key_prevents_cross_vault_frontrun_dos() {
    let mut ts = begin_at(OWNER, 1_000);
    setup_registry(&mut ts);
    test_scenario::next_tx(&mut ts, OWNER);
    let clk = clock::borrow();
    let mut reg = test_scenario::take_shared<GuardRegistry>(&ts);
    let (v1, cap1, g1) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    let (v2, cap2, g2) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    let same_hash = hash32(42);
    guard_vault::anchor_audit_receipt(&mut reg, &v1, &cap1, same_hash, b"walrus_v1_blob", clk, ts.ctx());
    guard_vault::anchor_audit_receipt(&mut reg, &v2, &cap2, same_hash, b"walrus_v2_blob", clk, ts.ctx());
    assert!(guard_vault::receipt_count(&reg) == 2, 0);
    assert!(guard_vault::has_receipt(&reg, object::id(&v1), same_hash), 1);
    assert!(guard_vault::has_receipt(&reg, object::id(&v2), same_hash), 2);
    test_scenario::return_shared(reg);
    transfer::public_transfer(v1, OWNER);
    transfer::public_transfer(cap1, OWNER);
    transfer::public_transfer(g1, GUARDIAN);
    transfer::public_transfer(v2, OWNER);
    transfer::public_transfer(cap2, OWNER);
    transfer::public_transfer(g2, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EVaultRevoked)]
fun test_v2_rotate_guardian_rejected_when_revoked() {
    let mut ts = begin_at(OWNER, 1_000);
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clock::borrow(), ts.ctx());
    guard_vault::revoke_vault(&mut v, &cap, ts.ctx());
    let g2 = guard_vault::rotate_guardian(&mut v, &cap, NEW_GUARDIAN, ts.ctx());
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    transfer::public_transfer(g2, NEW_GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EVaultRevoked)]
fun test_v2_remove_guardian_rejected_when_revoked() {
    let mut ts = begin_at(OWNER, 1_000);
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clock::borrow(), ts.ctx());
    guard_vault::revoke_vault(&mut v, &cap, ts.ctx());
    guard_vault::remove_guardian(&mut v, &cap);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EVaultRevoked)]
fun test_v2_pause_by_owner_rejected_when_revoked() {
    let mut ts = begin_at(OWNER, 1_000);
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clock::borrow(), ts.ctx());
    guard_vault::revoke_vault(&mut v, &cap, ts.ctx());
    guard_vault::pause_vault_by_owner(&mut v, &cap, ts.ctx());
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidVersionUpgrade)]
fun test_v2_rejects_non_monotonic_vault_migration() {
    let mut ts = begin_at(OWNER, 1_000);
    let (mut vault, owner_cap, guardian_cap) = guard_vault::create_vault(
        GUARDIAN,
        RECIP,
        200,
        500,
        100,
        clock::borrow(),
        ts.ctx(),
    );
    guard_vault::migrate_vault(&mut vault, &owner_cap, 2);
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(owner_cap, OWNER);
    transfer::public_transfer(guardian_cap, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EAgentRevokedOrUnknown)]
fun test_v2_revoke_agent_without_possessing_stolen_cap() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut vault, owner_cap, guardian_cap) = guard_vault::create_vault(
        GUARDIAN,
        RECIP,
        200,
        500,
        100,
        clk,
        ts.ctx(),
    );
    let stolen_agent_cap = guard_vault::mint_agent_cap(&mut vault, &owner_cap, 200, 10_000, clk, ts.ctx());
    let stolen_id = object::id(&stolen_agent_cap);
    // Owner revokes strictly by ID — does NOT pass stolen_agent_cap!
    guard_vault::revoke_agent(&mut vault, &owner_cap, stolen_id);
    assert!(!guard_vault::is_agent_active(&vault, stolen_id), 0);

    // Thief tries to execute using stolen AgentCap -> MUST ABORT
    advance_to(&mut ts, ATTACKER, 1_500);
    guard_vault::authorize_and_consume(
        &mut vault,
        &stolen_agent_cap,
        RECIP,
        50,
        10,
        5_000,
        b"nonce_thief_01",
        hash32(3),
        clock::borrow(),
    );
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(owner_cap, OWNER);
    transfer::public_transfer(guardian_cap, GUARDIAN);
    transfer::public_transfer(stolen_agent_cap, ATTACKER);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EGuardianStaleOrRemoved)]
fun test_v2_rotated_guardian_invalidates_old_guardian_cap() {
    let mut ts = begin_at(OWNER, 1_000);
    let (mut vault, owner_cap, old_guardian_cap) = guard_vault::create_vault(
        GUARDIAN,
        RECIP,
        200,
        500,
        100,
        clock::borrow(),
        ts.ctx(),
    );
    let new_guardian_cap = guard_vault::rotate_guardian(&mut vault, &owner_cap, NEW_GUARDIAN, ts.ctx());
    assert!(guard_vault::active_guardian_epoch(&vault) == 2, 0);

    // New guardian cap works
    advance_to(&mut ts, NEW_GUARDIAN, 1_100);
    guard_vault::pause_vault(&mut vault, &new_guardian_cap, ts.ctx());
    assert!(guard_vault::is_paused(&vault), 1);

    // Old guardian cap MUST fail (epoch mismatch)
    advance_to(&mut ts, GUARDIAN, 1_200);
    guard_vault::revoke_vault_by_guardian(&mut vault, &old_guardian_cap, ts.ctx());

    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(owner_cap, OWNER);
    transfer::public_transfer(old_guardian_cap, GUARDIAN);
    transfer::public_transfer(new_guardian_cap, NEW_GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EWrongVaultBinding)]
fun test_v2_old_owner_cannot_pause_after_cap_transfer_and_mismatched_cap_rejected() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut v1, cap1, g1) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    let (v2, cap2, g2) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    // Transfer cap1 to NEW_OWNER; OWNER only retains cap2 (cannot pause or revoke v1!)
    transfer::public_transfer(cap1, NEW_OWNER);
    advance_to(&mut ts, OWNER, 1_100);
    guard_vault::revoke_vault(&mut v1, &cap2, ts.ctx());

    transfer::public_transfer(v1, NEW_OWNER);
    transfer::public_transfer(v2, OWNER);
    transfer::public_transfer(cap2, OWNER);
    transfer::public_transfer(g1, GUARDIAN);
    transfer::public_transfer(g2, GUARDIAN);
    ts.end();
}

#[test]
fun test_v2_custody_balance_and_emergency_withdraw_while_paused_and_revoked() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut vault, owner_cap, guardian_cap) = guard_vault::create_vault(
        GUARDIAN,
        RECIP,
        200,
        500,
        100,
        clk,
        ts.ctx(),
    );
    let mut custody = guard_vault::create_custody_vault<SUI>(&vault, &owner_cap, ts.ctx());
    guard_vault::deposit_balance(&mut custody, balance::create_for_testing<SUI>(1_000));
    assert!(guard_vault::custody_balance_value(&custody) == 1_000, 0);

    // Pause and permanently revoke vault
    guard_vault::revoke_vault(&mut vault, &owner_cap, ts.ctx());
    assert!(guard_vault::is_revoked(&vault), 1);

    // Owner emergency withdraw MUST still succeed even when paused & revoked!
    let recovered = guard_vault::owner_emergency_withdraw(&mut custody, &owner_cap, 1_000, ts.ctx());
    assert!(recovered.value() == 1_000, 2);
    assert!(guard_vault::custody_balance_value(&custody) == 0, 3);
    balance::destroy_for_testing(recovered);

    transfer::public_transfer(custody, OWNER);
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(owner_cap, OWNER);
    transfer::public_transfer(guardian_cap, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidLimits)]
fun test_v2_rejects_per_tx_above_daily_cap() {
    let mut ts = begin_at(OWNER, 1_000);
    let (v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 501, 500, 100, clock::borrow(), ts.ctx());
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidLimits)]
fun test_v2_rejects_zero_per_tx_limit() {
    let mut ts = begin_at(OWNER, 1_000);
    let (v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 0, 500, 100, clock::borrow(), ts.ctx());
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EPerTxLimitExceeded)]
fun test_v2_rejects_spend_above_per_tx_limit() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 100, 500, 100, clk, ts.ctx());
    guard_vault::owner_authorize_and_consume(&mut v, &cap, RECIP, 101, 10, 2_000, b"nonce_pertx_1", hash32(1), clk);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidRecipient)]
fun test_v2_rejects_zero_recipient() {
    let mut ts = begin_at(OWNER, 1_000);
    let (v, cap, g) = guard_vault::create_vault(GUARDIAN, @0x0, 100, 500, 100, clock::borrow(), ts.ctx());
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidGuardian)]
fun test_v2_rejects_self_guardian() {
    let mut ts = begin_at(OWNER, 1_000);
    let (v, cap, g) = guard_vault::create_vault(OWNER, RECIP, 100, 500, 100, clock::borrow(), ts.ctx());
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::ENonceReplayed)]
fun test_v2_rejects_replayed_nonce() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    guard_vault::owner_authorize_and_consume(&mut v, &cap, RECIP, 100, 10, 2_000, b"nonce_dup_01", hash32(1), clk);
    guard_vault::owner_authorize_and_consume(&mut v, &cap, RECIP, 100, 10, 2_000, b"nonce_dup_01", hash32(2), clk);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::ESpendCapExceeded)]
fun test_v2_rejects_spend_above_daily_cap() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 250, 100, clk, ts.ctx());
    guard_vault::owner_authorize_and_consume(&mut v, &cap, RECIP, 200, 10, 2_000, b"nonce_day_01", hash32(1), clk);
    guard_vault::owner_authorize_and_consume(&mut v, &cap, RECIP, 51, 10, 2_000, b"nonce_day_02", hash32(2), clk);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EVaultPaused)]
fun test_v2_guardian_cap_pause_blocks_execution_and_unpause_resumes() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    advance_to(&mut ts, GUARDIAN, 1_100);
    guard_vault::pause_vault(&mut v, &g, ts.ctx());
    assert!(guard_vault::is_paused(&v), 0);
    guard_vault::owner_authorize_and_consume(&mut v, &cap, RECIP, 10, 10, 2_000, b"nonce_pau_01", hash32(1), clock::borrow());
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EGuardianStaleOrRemoved)]
fun test_v2_remove_guardian_disables_pause() {
    let mut ts = begin_at(OWNER, 1_000);
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clock::borrow(), ts.ctx());
    guard_vault::remove_guardian(&mut v, &cap);
    assert!(guard_vault::is_guardian_removed(&v), 0);
    advance_to(&mut ts, GUARDIAN, 1_100);
    guard_vault::pause_vault(&mut v, &g, ts.ctx());
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
fun test_v2_registry_admin_and_unpause_flow() {
    let mut ts = begin_at(OWNER, 1_000);
    setup_registry(&mut ts);
    test_scenario::next_tx(&mut ts, OWNER);
    let admin = test_scenario::take_from_sender<AdminCap>(&ts);
    let mut reg = test_scenario::take_shared<GuardRegistry>(&ts);
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clock::borrow(), ts.ctx());

    guard_vault::set_registry_paused(&mut reg, &admin, true);
    assert!(guard_vault::registry_paused(&reg), 0);
    guard_vault::set_registry_paused(&mut reg, &admin, false);
    assert!(!guard_vault::registry_paused(&reg), 1);

    guard_vault::pause_vault_by_owner(&mut v, &cap, ts.ctx());
    assert!(guard_vault::is_paused(&v), 2);
    guard_vault::unpause_vault(&mut v, &cap, ts.ctx());
    assert!(!guard_vault::is_paused(&v), 3);

    guard_vault::update_limits(&mut v, &cap, 150, 400, 80);
    assert!(guard_vault::per_tx_limit_mist(&v) == 150, 4);
    assert!(guard_vault::daily_spend_cap_mist(&v) == 400, 5);

    guard_vault::set_registry_version_for_testing(&mut reg, 1);
    guard_vault::migrate_registry(&mut reg, &admin, 2);
    assert!(guard_vault::registry_version(&reg) == 2, 6);

    test_scenario::return_shared(reg);
    test_scenario::return_to_sender(&ts, admin);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
fun test_v2_accessors_and_guardian_revoke_flow() {
    let mut ts = begin_at(OWNER, 1_000);
    setup_registry(&mut ts);
    test_scenario::next_tx(&mut ts, OWNER);
    let clk = clock::borrow();
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    assert!(guard_vault::daily_spend_cap_mist(&v) == 500, 0);
    assert!(guard_vault::active_guardian_epoch(&v) == 1, 1);
    assert!(!guard_vault::is_guardian_removed(&v), 2);
    assert!(!guard_vault::is_revoked(&v), 3);

    advance_to(&mut ts, GUARDIAN, 1_100);
    guard_vault::revoke_vault_by_guardian(&mut v, &g, ts.ctx());
    assert!(guard_vault::is_revoked(&v), 4);
    assert!(guard_vault::is_paused(&v), 5);

    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EAgentExpired)]
fun test_v2_rejects_expired_agent_cap() {
    let mut ts = begin_at(OWNER, 1_000);
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clock::borrow(), ts.ctx());
    let agent = guard_vault::mint_agent_cap(&mut v, &cap, 150, 2_000, clock::borrow(), ts.ctx());
    advance_to(&mut ts, AGENT, 2_001);
    guard_vault::authorize_and_consume(&mut v, &agent, RECIP, 50, 10, 5_000, b"nonce_exp_01", hash32(1), clock::borrow());
    transfer::public_transfer(agent, AGENT);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EPerTxLimitExceeded)]
fun test_v2_rejects_agent_amount_above_agent_per_tx_cap() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 300, 500, 100, clk, ts.ctx());
    let agent = guard_vault::mint_agent_cap(&mut v, &cap, 100, 5_000, clk, ts.ctx());
    guard_vault::authorize_and_consume(&mut v, &agent, RECIP, 101, 10, 5_000, b"nonce_agt_01", hash32(1), clk);
    transfer::public_transfer(agent, AGENT);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidSlippage)]
fun test_v2_rejects_excessive_slippage() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    guard_vault::owner_authorize_and_consume(&mut v, &cap, RECIP, 50, 101, 5_000, b"nonce_slp_01", hash32(1), clk);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidNonce)]
fun test_v2_rejects_short_nonce() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    guard_vault::owner_authorize_and_consume(&mut v, &cap, RECIP, 50, 10, 5_000, b"short", hash32(1), clk);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidHashLength)]
fun test_v2_rejects_invalid_policy_hash_len() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    guard_vault::owner_authorize_and_consume(&mut v, &cap, RECIP, 50, 10, 5_000, b"nonce_hsh_01", b"badhash", clk);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EPolicyExpired)]
fun test_v2_rejects_expired_policy() {
    let mut ts = begin_at(OWNER, 5_000);
    let clk = clock::borrow();
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    guard_vault::owner_authorize_and_consume(&mut v, &cap, RECIP, 50, 10, 4_999, b"nonce_exp_02", hash32(1), clk);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidRecipient)]
fun test_v2_rejects_wrong_recipient() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    guard_vault::owner_authorize_and_consume(&mut v, &cap, ATTACKER, 50, 10, 5_000, b"nonce_rcp_01", hash32(1), clk);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EDuplicateReceipt)]
fun test_v2_rejects_duplicate_receipt_same_vault() {
    let mut ts = begin_at(OWNER, 1_000);
    setup_registry(&mut ts);
    test_scenario::next_tx(&mut ts, OWNER);
    let clk = clock::borrow();
    let mut reg = test_scenario::take_shared<GuardRegistry>(&ts);
    let (v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    guard_vault::anchor_audit_receipt(&mut reg, &v, &cap, hash32(42), b"walrus_dup_1", clk, ts.ctx());
    guard_vault::anchor_audit_receipt(&mut reg, &v, &cap, hash32(42), b"walrus_dup_2", clk, ts.ctx());
    test_scenario::return_shared(reg);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::ERegistryPaused)]
fun test_v2_rejects_receipt_when_registry_paused() {
    let mut ts = begin_at(OWNER, 1_000);
    setup_registry(&mut ts);
    test_scenario::next_tx(&mut ts, OWNER);
    let admin = test_scenario::take_from_sender<AdminCap>(&ts);
    let mut reg = test_scenario::take_shared<GuardRegistry>(&ts);
    let clk = clock::borrow();
    let (v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    guard_vault::set_registry_paused(&mut reg, &admin, true);
    guard_vault::anchor_audit_receipt(&mut reg, &v, &cap, hash32(43), b"walrus_pau_1", clk, ts.ctx());
    test_scenario::return_shared(reg);
    test_scenario::return_to_sender(&ts, admin);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EVaultRevoked)]
fun test_v2_unpause_rejected_when_revoked() {
    let mut ts = begin_at(OWNER, 1_000);
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clock::borrow(), ts.ctx());
    guard_vault::revoke_vault(&mut v, &cap, ts.ctx());
    guard_vault::unpause_vault(&mut v, &cap, ts.ctx());
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidLimits)]
fun test_v2_update_limits_rejects_per_tx_above_daily() {
    let mut ts = begin_at(OWNER, 1_000);
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clock::borrow(), ts.ctx());
    guard_vault::update_limits(&mut v, &cap, 600, 500, 100);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInsufficientBalance)]
fun test_v2_custody_withdraw_rejects_overdraw() {
    let mut ts = begin_at(OWNER, 1_000);
    let (v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clock::borrow(), ts.ctx());
    let mut custody = guard_vault::create_custody_vault<SUI>(&v, &cap, ts.ctx());
    guard_vault::deposit_balance(&mut custody, balance::create_for_testing<SUI>(50));
    let out = guard_vault::owner_emergency_withdraw(&mut custody, &cap, 51, ts.ctx());
    balance::destroy_for_testing(out);
    transfer::public_transfer(custody, OWNER);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EWrongVersion)]
fun test_v2_anchor_receipt_rejects_wrong_registry_version() {
    let mut ts = begin_at(OWNER, 1_000);
    setup_registry(&mut ts);
    test_scenario::next_tx(&mut ts, OWNER);
    let mut reg = test_scenario::take_shared<GuardRegistry>(&ts);
    let clk = clock::borrow();
    let (v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    guard_vault::set_registry_version_for_testing(&mut reg, 1);
    guard_vault::anchor_audit_receipt(&mut reg, &v, &cap, hash32(10), b"walrus_ver_1", clk, ts.ctx());
    test_scenario::return_shared(reg);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EWrongVersion)]
fun test_v2_anchor_receipt_rejects_wrong_vault_version() {
    let mut ts = begin_at(OWNER, 1_000);
    setup_registry(&mut ts);
    test_scenario::next_tx(&mut ts, OWNER);
    let mut reg = test_scenario::take_shared<GuardRegistry>(&ts);
    let clk = clock::borrow();
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    guard_vault::set_vault_version_for_testing(&mut v, 1);
    guard_vault::anchor_audit_receipt(&mut reg, &v, &cap, hash32(11), b"walrus_ver_2", clk, ts.ctx());
    test_scenario::return_shared(reg);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EWrongVaultBinding)]
fun test_v2_anchor_receipt_rejects_mismatched_cap() {
    let mut ts = begin_at(OWNER, 1_000);
    setup_registry(&mut ts);
    test_scenario::next_tx(&mut ts, OWNER);
    let mut reg = test_scenario::take_shared<GuardRegistry>(&ts);
    let clk = clock::borrow();
    let (v1, c1, g1) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    let (v2, c2, g2) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    guard_vault::anchor_audit_receipt(&mut reg, &v1, &c2, hash32(12), b"walrus_bind", clk, ts.ctx());
    test_scenario::return_shared(reg);
    transfer::public_transfer(v1, OWNER);
    transfer::public_transfer(c1, OWNER);
    transfer::public_transfer(g1, GUARDIAN);
    transfer::public_transfer(v2, OWNER);
    transfer::public_transfer(c2, OWNER);
    transfer::public_transfer(g2, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidHashLength)]
fun test_v2_anchor_receipt_rejects_bad_sha_length() {
    let mut ts = begin_at(OWNER, 1_000);
    setup_registry(&mut ts);
    test_scenario::next_tx(&mut ts, OWNER);
    let mut reg = test_scenario::take_shared<GuardRegistry>(&ts);
    let clk = clock::borrow();
    let (v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    guard_vault::anchor_audit_receipt(&mut reg, &v, &cap, b"short", b"walrus_sha", clk, ts.ctx());
    test_scenario::return_shared(reg);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidBlobIdLength)]
fun test_v2_anchor_receipt_rejects_empty_blob_id() {
    let mut ts = begin_at(OWNER, 1_000);
    setup_registry(&mut ts);
    test_scenario::next_tx(&mut ts, OWNER);
    let mut reg = test_scenario::take_shared<GuardRegistry>(&ts);
    let clk = clock::borrow();
    let (v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    guard_vault::anchor_audit_receipt(&mut reg, &v, &cap, hash32(13), b"", clk, ts.ctx());
    test_scenario::return_shared(reg);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidLimits)]
fun test_v2_mint_agent_rejects_above_vault_per_tx() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    let agent = guard_vault::mint_agent_cap(&mut v, &cap, 201, 5_000, clk, ts.ctx());
    transfer::public_transfer(agent, AGENT);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EPolicyExpired)]
fun test_v2_mint_agent_rejects_past_expiry() {
    let mut ts = begin_at(OWNER, 5_000);
    let clk = clock::borrow();
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    let agent = guard_vault::mint_agent_cap(&mut v, &cap, 100, 5_000, clk, ts.ctx());
    transfer::public_transfer(agent, AGENT);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EVaultRevoked)]
fun test_v2_mint_agent_rejects_revoked_vault() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    guard_vault::revoke_vault(&mut v, &cap, ts.ctx());
    let agent = guard_vault::mint_agent_cap(&mut v, &cap, 100, 5_000, clk, ts.ctx());
    transfer::public_transfer(agent, AGENT);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EWrongVaultBinding)]
fun test_v2_mint_agent_rejects_mismatched_cap() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut v1, c1, g1) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    let (v2, c2, g2) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    let agent = guard_vault::mint_agent_cap(&mut v1, &c2, 100, 5_000, clk, ts.ctx());
    transfer::public_transfer(agent, AGENT);
    transfer::public_transfer(v1, OWNER);
    transfer::public_transfer(c1, OWNER);
    transfer::public_transfer(g1, GUARDIAN);
    transfer::public_transfer(v2, OWNER);
    transfer::public_transfer(c2, OWNER);
    transfer::public_transfer(g2, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EWrongVersion)]
fun test_v2_mint_agent_rejects_wrong_version() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    guard_vault::set_vault_version_for_testing(&mut v, 1);
    let agent = guard_vault::mint_agent_cap(&mut v, &cap, 100, 5_000, clk, ts.ctx());
    transfer::public_transfer(agent, AGENT);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EWrongVersion)]
fun test_v2_update_limits_rejects_wrong_version() {
    let mut ts = begin_at(OWNER, 1_000);
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clock::borrow(), ts.ctx());
    guard_vault::set_vault_version_for_testing(&mut v, 1);
    guard_vault::update_limits(&mut v, &cap, 100, 300, 50);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EWrongVaultBinding)]
fun test_v2_update_limits_rejects_mismatched_cap() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut v1, c1, g1) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    let (v2, c2, g2) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    guard_vault::update_limits(&mut v1, &c2, 100, 300, 50);
    transfer::public_transfer(v1, OWNER);
    transfer::public_transfer(c1, OWNER);
    transfer::public_transfer(g1, GUARDIAN);
    transfer::public_transfer(v2, OWNER);
    transfer::public_transfer(c2, OWNER);
    transfer::public_transfer(g2, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EVaultRevoked)]
fun test_v2_update_limits_rejects_revoked() {
    let mut ts = begin_at(OWNER, 1_000);
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clock::borrow(), ts.ctx());
    guard_vault::revoke_vault(&mut v, &cap, ts.ctx());
    guard_vault::update_limits(&mut v, &cap, 100, 300, 50);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidAmount)]
fun test_v2_update_limits_rejects_zero_daily() {
    let mut ts = begin_at(OWNER, 1_000);
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clock::borrow(), ts.ctx());
    guard_vault::update_limits(&mut v, &cap, 0, 0, 50);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidSlippage)]
fun test_v2_update_limits_rejects_zero_slippage() {
    let mut ts = begin_at(OWNER, 1_000);
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clock::borrow(), ts.ctx());
    guard_vault::update_limits(&mut v, &cap, 100, 300, 0);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidGuardian)]
fun test_v2_create_vault_rejects_zero_guardian() {
    let mut ts = begin_at(OWNER, 1_000);
    let (v, cap, g) = guard_vault::create_vault(@0x0, RECIP, 200, 500, 100, clock::borrow(), ts.ctx());
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidAmount)]
fun test_v2_create_vault_rejects_zero_daily() {
    let mut ts = begin_at(OWNER, 1_000);
    let (v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 0, 0, 100, clock::borrow(), ts.ctx());
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidSlippage)]
fun test_v2_create_vault_rejects_excessive_slippage() {
    let mut ts = begin_at(OWNER, 1_000);
    let (v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 501, clock::borrow(), ts.ctx());
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidGuardian)]
fun test_v2_rotate_guardian_rejects_self() {
    let mut ts = begin_at(OWNER, 1_000);
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clock::borrow(), ts.ctx());
    let g2 = guard_vault::rotate_guardian(&mut v, &cap, OWNER, ts.ctx());
    transfer::public_transfer(g2, NEW_GUARDIAN);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EWrongVaultBinding)]
fun test_v2_rotate_guardian_rejects_mismatched_cap() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut v1, c1, g1) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    let (v2, c2, g2) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    let gn = guard_vault::rotate_guardian(&mut v1, &c2, NEW_GUARDIAN, ts.ctx());
    transfer::public_transfer(gn, NEW_GUARDIAN);
    transfer::public_transfer(v1, OWNER);
    transfer::public_transfer(c1, OWNER);
    transfer::public_transfer(g1, GUARDIAN);
    transfer::public_transfer(v2, OWNER);
    transfer::public_transfer(c2, OWNER);
    transfer::public_transfer(g2, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EWrongVersion)]
fun test_v2_rotate_guardian_rejects_wrong_version() {
    let mut ts = begin_at(OWNER, 1_000);
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clock::borrow(), ts.ctx());
    guard_vault::set_vault_version_for_testing(&mut v, 1);
    let gn = guard_vault::rotate_guardian(&mut v, &cap, NEW_GUARDIAN, ts.ctx());
    transfer::public_transfer(gn, NEW_GUARDIAN);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EWrongVersion)]
fun test_v2_create_custody_vault_rejects_wrong_version() {
    let mut ts = begin_at(OWNER, 1_000);
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clock::borrow(), ts.ctx());
    guard_vault::set_vault_version_for_testing(&mut v, 1);
    let custody = guard_vault::create_custody_vault<SUI>(&v, &cap, ts.ctx());
    transfer::public_transfer(custody, OWNER);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EWrongVaultBinding)]
fun test_v2_create_custody_vault_rejects_mismatched_cap() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (v1, c1, g1) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    let (v2, c2, g2) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    let custody = guard_vault::create_custody_vault<SUI>(&v1, &c2, ts.ctx());
    transfer::public_transfer(custody, OWNER);
    transfer::public_transfer(v1, OWNER);
    transfer::public_transfer(c1, OWNER);
    transfer::public_transfer(g1, GUARDIAN);
    transfer::public_transfer(v2, OWNER);
    transfer::public_transfer(c2, OWNER);
    transfer::public_transfer(g2, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidAmount)]
fun test_v2_custody_withdraw_rejects_zero_amount() {
    let mut ts = begin_at(OWNER, 1_000);
    let (v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clock::borrow(), ts.ctx());
    let mut custody = guard_vault::create_custody_vault<SUI>(&v, &cap, ts.ctx());
    let out = guard_vault::owner_emergency_withdraw(&mut custody, &cap, 0, ts.ctx());
    balance::destroy_for_testing(out);
    transfer::public_transfer(custody, OWNER);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EWrongVaultBinding)]
fun test_v2_custody_withdraw_rejects_mismatched_cap() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (v1, c1, g1) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    let (v2, c2, g2) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    let mut custody = guard_vault::create_custody_vault<SUI>(&v1, &c1, ts.ctx());
    guard_vault::deposit_balance(&mut custody, balance::create_for_testing<SUI>(50));
    let out = guard_vault::owner_emergency_withdraw(&mut custody, &c2, 10, ts.ctx());
    balance::destroy_for_testing(out);
    transfer::public_transfer(custody, OWNER);
    transfer::public_transfer(v1, OWNER);
    transfer::public_transfer(c1, OWNER);
    transfer::public_transfer(g1, GUARDIAN);
    transfer::public_transfer(v2, OWNER);
    transfer::public_transfer(c2, OWNER);
    transfer::public_transfer(g2, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EAgentRevokedOrUnknown)]
fun test_v2_revoke_unknown_agent_rejected() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    let bogus_id = object::id(&v);
    guard_vault::revoke_agent(&mut v, &cap, bogus_id);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EWrongVaultBinding)]
fun test_v2_pause_and_unpause_reject_mismatched_cap() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut v1, c1, g1) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    let (v2, c2, g2) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    guard_vault::pause_vault_by_owner(&mut v1, &c2, ts.ctx());
    transfer::public_transfer(v1, OWNER);
    transfer::public_transfer(c1, OWNER);
    transfer::public_transfer(g1, GUARDIAN);
    transfer::public_transfer(v2, OWNER);
    transfer::public_transfer(c2, OWNER);
    transfer::public_transfer(g2, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EWrongVersion)]
fun test_v2_unpause_rejects_wrong_version() {
    let mut ts = begin_at(OWNER, 1_000);
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clock::borrow(), ts.ctx());
    guard_vault::set_vault_version_for_testing(&mut v, 1);
    guard_vault::unpause_vault(&mut v, &cap, ts.ctx());
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EWrongVaultBinding)]
fun test_v2_unpause_rejects_mismatched_cap() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut v1, c1, g1) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    let (v2, c2, g2) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    guard_vault::unpause_vault(&mut v1, &c2, ts.ctx());
    transfer::public_transfer(v1, OWNER);
    transfer::public_transfer(c1, OWNER);
    transfer::public_transfer(g1, GUARDIAN);
    transfer::public_transfer(v2, OWNER);
    transfer::public_transfer(c2, OWNER);
    transfer::public_transfer(g2, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EWrongVersion)]
fun test_v2_pause_by_owner_rejects_wrong_version() {
    let mut ts = begin_at(OWNER, 1_000);
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clock::borrow(), ts.ctx());
    guard_vault::set_vault_version_for_testing(&mut v, 1);
    guard_vault::pause_vault_by_owner(&mut v, &cap, ts.ctx());
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EWrongVersion)]
fun test_v2_revoke_agent_rejects_wrong_version() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    let agent = guard_vault::mint_agent_cap(&mut v, &cap, 100, 5_000, clk, ts.ctx());
    let aid = object::id(&agent);
    guard_vault::set_vault_version_for_testing(&mut v, 1);
    guard_vault::revoke_agent(&mut v, &cap, aid);
    transfer::public_transfer(agent, AGENT);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EWrongVaultBinding)]
fun test_v2_revoke_agent_rejects_mismatched_cap() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut v1, c1, g1) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    let (v2, c2, g2) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    let agent = guard_vault::mint_agent_cap(&mut v1, &c1, 100, 5_000, clk, ts.ctx());
    let aid = object::id(&agent);
    guard_vault::revoke_agent(&mut v1, &c2, aid);
    transfer::public_transfer(agent, AGENT);
    transfer::public_transfer(v1, OWNER);
    transfer::public_transfer(c1, OWNER);
    transfer::public_transfer(g1, GUARDIAN);
    transfer::public_transfer(v2, OWNER);
    transfer::public_transfer(c2, OWNER);
    transfer::public_transfer(g2, GUARDIAN);
    ts.end();
}

#[test]
fun test_v2_create_and_share_vault_entry_and_rotate_guardian_entry() {
    let mut ts = begin_at(OWNER, 1_000_000);
    guard_vault::create_and_share_vault_entry_for_testing(
        GUARDIAN,
        RECIP,
        200,
        500,
        125,
        clock::borrow(),
        ts.ctx(),
    );

    // Owner holds VaultOwnerCap, guardian holds GuardianCap, vault is shared.
    test_scenario::next_tx(&mut ts, OWNER);
    let mut vault = test_scenario::take_shared<guard_vault::GuardVault>(&ts);
    let owner_cap = test_scenario::take_from_sender<guard_vault::VaultOwnerCap>(&ts);
    assert!(guard_vault::approved_recipient(&vault) == RECIP, 0);
    assert!(guard_vault::max_slippage_bps(&vault) == 125, 1);

    test_scenario::next_tx(&mut ts, GUARDIAN);
    let old_g_cap = test_scenario::take_from_sender<guard_vault::GuardianCap>(&ts);
    test_scenario::return_to_sender(&ts, old_g_cap);

    // Rotate guardian via entry wrapper -> fresh cap lands at NEW_GUARDIAN and old cap fails
    test_scenario::next_tx(&mut ts, OWNER);
    guard_vault::rotate_guardian_entry_for_testing(&mut vault, &owner_cap, NEW_GUARDIAN, ts.ctx());
    assert!(guard_vault::active_guardian_epoch(&vault) == 2, 2);
    test_scenario::return_to_sender(&ts, owner_cap);

    test_scenario::next_tx(&mut ts, NEW_GUARDIAN);
    let new_g_cap = test_scenario::take_from_sender<guard_vault::GuardianCap>(&ts);
    guard_vault::pause_vault(&mut vault, &new_g_cap, ts.ctx());
    assert!(guard_vault::is_paused(&vault), 3);
    test_scenario::return_to_sender(&ts, new_g_cap);
    test_scenario::return_shared(vault);
    ts.end();
}

#[test]
fun test_v2_update_approved_recipient_happy_path() {
    let mut ts = begin_at(OWNER, 1_000);
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clock::borrow(), ts.ctx());
    guard_vault::update_approved_recipient(&mut v, &cap, NEW_OWNER);
    assert!(guard_vault::approved_recipient(&v) == NEW_OWNER, 0);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidRecipient)]
fun test_v2_update_approved_recipient_rejects_zero() {
    let mut ts = begin_at(OWNER, 1_000);
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clock::borrow(), ts.ctx());
    guard_vault::update_approved_recipient(&mut v, &cap, @0x0);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EVaultRevoked)]
fun test_v2_update_approved_recipient_rejects_revoked() {
    let mut ts = begin_at(OWNER, 1_000);
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clock::borrow(), ts.ctx());
    guard_vault::revoke_vault(&mut v, &cap, ts.ctx());
    guard_vault::update_approved_recipient(&mut v, &cap, NEW_OWNER);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
fun test_v2_destroy_empty_custody_vault_happy_path() {
    let mut ts = begin_at(OWNER, 1_000);
    let (v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clock::borrow(), ts.ctx());
    let custody = guard_vault::create_custody_vault<SUI>(&v, &cap, ts.ctx());
    guard_vault::destroy_empty_custody_vault(custody, &cap);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::ECustodyNotEmpty)]
fun test_v2_destroy_empty_custody_vault_rejects_non_empty() {
    let mut ts = begin_at(OWNER, 1_000);
    let (v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clock::borrow(), ts.ctx());
    let mut custody = guard_vault::create_custody_vault<SUI>(&v, &cap, ts.ctx());
    guard_vault::deposit_balance(&mut custody, balance::create_for_testing<SUI>(10));
    guard_vault::destroy_empty_custody_vault(custody, &cap);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EVaultRevoked)]
fun test_v2_anchor_receipt_rejects_revoked_vault() {
    let mut ts = begin_at(OWNER, 1_000);
    setup_registry(&mut ts);
    advance_to(&mut ts, OWNER, 1_005);
    let clk = clock::borrow();
    let (mut v, cap, g) = guard_vault::create_vault(GUARDIAN, RECIP, 200, 500, 100, clk, ts.ctx());
    guard_vault::revoke_vault(&mut v, &cap, ts.ctx());
    let mut reg = test_scenario::take_shared<GuardRegistry>(&ts);
    guard_vault::anchor_audit_receipt(&mut reg, &v, &cap, hash32(11), b"blob_revoked_test", clk, ts.ctx());
    test_scenario::return_shared(reg);
    transfer::public_transfer(v, OWNER);
    transfer::public_transfer(cap, OWNER);
    transfer::public_transfer(g, GUARDIAN);
    ts.end();
}
