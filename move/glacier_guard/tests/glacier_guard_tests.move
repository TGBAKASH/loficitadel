#[test_only]
module glacier_guard::glacier_guard_tests;

use glacier_guard::guard_vault::{Self, AdminCap, GuardRegistry};
use sui::clock;
use sui::test_scenario;

const OWNER: address = @0xA1;
const GUARDIAN: address = @0xB2;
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
fun test_happy_path_consume_reset_and_anchor_receipt() {
    let mut ts = begin_at(OWNER, 1_000_000);
    setup_registry(&mut ts);

    advance_to(&mut ts, OWNER, 1_000_005);
    let clk = clock::borrow();
    let (mut vault, cap) = guard_vault::create_vault(
        GUARDIAN,
        RECIP,
        500_000_000,
        150,
        clk,
        ts.ctx(),
    );

    guard_vault::authorize_and_consume(
        &mut vault,
        &cap,
        RECIP,
        300_000_000,
        50,
        1_200_000,
        b"nonce_00000001",
        hash32(7),
        clk,
    );
    assert!(guard_vault::spent_today_mist(&vault) == 300_000_000, 0);
    assert!(guard_vault::execution_count(&vault) == 1, 1);

    // Advance >24h -> daily cap resets cleanly
    advance_to(&mut ts, OWNER, 1_000_005 + 86_400_001);
    let clk2 = clock::borrow();
    guard_vault::authorize_and_consume(
        &mut vault,
        &cap,
        RECIP,
        500_000_000,
        100,
        1_000_005 + 86_500_000,
        b"nonce_00000002",
        hash32(8),
        clk2,
    );
    assert!(guard_vault::spent_today_mist(&vault) == 500_000_000, 2);
    assert!(guard_vault::execution_count(&vault) == 2, 3);

    test_scenario::next_tx(&mut ts, OWNER);
    let clk3 = clock::borrow();
    let mut reg = test_scenario::take_shared<GuardRegistry>(&ts);
    guard_vault::anchor_audit_receipt(
        &mut reg,
        &vault,
        &cap,
        hash32(99),
        b"walrus_blob_mainnet_proof_001",
        clk3,
        ts.ctx(),
    );
    assert!(guard_vault::receipt_count(&reg) == 1, 4);
    assert!(guard_vault::has_receipt(&reg, hash32(99)), 5);

    test_scenario::return_shared(reg);
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(cap, OWNER);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidGuardian)]
fun test_rejects_self_guardian() {
    let mut ts = begin_at(OWNER, 1_000);
    let (vault, cap) = guard_vault::create_vault(OWNER, RECIP, 100, 50, clock::borrow(), ts.ctx());
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(cap, OWNER);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidGuardian)]
fun test_rejects_zero_guardian() {
    let mut ts = begin_at(OWNER, 1_000);
    let (vault, cap) = guard_vault::create_vault(@0x0, RECIP, 100, 50, clock::borrow(), ts.ctx());
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(cap, OWNER);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::ESpendCapExceeded)]
fun test_rejects_spend_above_daily_cap() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut vault, cap) = guard_vault::create_vault(GUARDIAN, RECIP, 100, 50, clk, ts.ctx());
    guard_vault::authorize_and_consume(&mut vault, &cap, RECIP, 101, 10, 2_000, b"nonce_cap_01", hash32(1), clk);
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(cap, OWNER);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::ENonceReplayed)]
fun test_rejects_replayed_nonce() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut vault, cap) = guard_vault::create_vault(GUARDIAN, RECIP, 500, 50, clk, ts.ctx());
    guard_vault::authorize_and_consume(&mut vault, &cap, RECIP, 100, 10, 2_000, b"nonce_dup_01", hash32(1), clk);
    guard_vault::authorize_and_consume(&mut vault, &cap, RECIP, 100, 10, 2_000, b"nonce_dup_01", hash32(2), clk);
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(cap, OWNER);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidSlippage)]
fun test_rejects_slippage_above_ceiling() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut vault, cap) = guard_vault::create_vault(GUARDIAN, RECIP, 500, 100, clk, ts.ctx());
    guard_vault::authorize_and_consume(&mut vault, &cap, RECIP, 100, 101, 2_000, b"nonce_slip_1", hash32(1), clk);
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(cap, OWNER);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EPolicyExpired)]
fun test_rejects_expired_ttl() {
    let mut ts = begin_at(OWNER, 5_000);
    let clk = clock::borrow();
    let (mut vault, cap) = guard_vault::create_vault(GUARDIAN, RECIP, 500, 100, clk, ts.ctx());
    guard_vault::authorize_and_consume(&mut vault, &cap, RECIP, 100, 50, 4_999, b"nonce_exp_01", hash32(1), clk);
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(cap, OWNER);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidRecipient)]
fun test_rejects_wrong_recipient() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut vault, cap) = guard_vault::create_vault(GUARDIAN, RECIP, 500, 100, clk, ts.ctx());
    guard_vault::authorize_and_consume(&mut vault, &cap, ATTACKER, 100, 50, 2_000, b"nonce_rec_01", hash32(1), clk);
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(cap, OWNER);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidAmount)]
fun test_rejects_zero_amount_consume() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut vault, cap) = guard_vault::create_vault(GUARDIAN, RECIP, 500, 100, clk, ts.ctx());
    guard_vault::authorize_and_consume(&mut vault, &cap, RECIP, 0, 50, 2_000, b"nonce_zero_1", hash32(1), clk);
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(cap, OWNER);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EVaultPaused)]
fun test_guardian_can_pause_and_blocks_consume() {
    let mut ts = begin_at(OWNER, 1_000);
    let (mut vault, cap) = guard_vault::create_vault(GUARDIAN, RECIP, 500, 100, clock::borrow(), ts.ctx());
    test_scenario::next_tx(&mut ts, GUARDIAN);
    guard_vault::pause_vault(&mut vault, ts.ctx());
    assert!(guard_vault::is_paused(&vault), 0);
    guard_vault::authorize_and_consume(&mut vault, &cap, RECIP, 10, 10, 2_000, b"nonce_pau_01", hash32(1), clock::borrow());
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(cap, OWNER);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EVaultRevoked)]
fun test_revoke_is_permanent_and_blocks_unpause() {
    let mut ts = begin_at(OWNER, 1_000);
    let (mut vault, cap) = guard_vault::create_vault(GUARDIAN, RECIP, 500, 100, clock::borrow(), ts.ctx());
    test_scenario::next_tx(&mut ts, GUARDIAN);
    guard_vault::revoke_vault(&mut vault, ts.ctx());
    test_scenario::next_tx(&mut ts, OWNER);
    guard_vault::unpause_vault(&mut vault, &cap, ts.ctx());
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(cap, OWNER);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::ENotAuthorized)]
fun test_attacker_cannot_pause_or_revoke() {
    let mut ts = begin_at(OWNER, 1_000);
    let (mut vault, cap) = guard_vault::create_vault(GUARDIAN, RECIP, 500, 100, clock::borrow(), ts.ctx());
    test_scenario::next_tx(&mut ts, ATTACKER);
    guard_vault::pause_vault(&mut vault, ts.ctx());
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(cap, OWNER);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EDuplicateReceipt)]
fun test_rejects_duplicate_receipt_anchor() {
    let mut ts = begin_at(OWNER, 1_000);
    setup_registry(&mut ts);
    test_scenario::next_tx(&mut ts, OWNER);
    let clk = clock::borrow();
    let (vault, cap) = guard_vault::create_vault(GUARDIAN, RECIP, 500, 100, clk, ts.ctx());
    let mut reg = test_scenario::take_shared<GuardRegistry>(&ts);
    guard_vault::anchor_audit_receipt(&mut reg, &vault, &cap, hash32(42), b"blob_1", clk, ts.ctx());
    guard_vault::anchor_audit_receipt(&mut reg, &vault, &cap, hash32(42), b"blob_2", clk, ts.ctx());
    test_scenario::return_shared(reg);
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(cap, OWNER);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EWrongVaultBinding)]
fun test_rejects_mismatched_vault_owner_cap() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut v1, cap1) = guard_vault::create_vault(GUARDIAN, RECIP, 500, 100, clk, ts.ctx());
    let (v2, cap2) = guard_vault::create_vault(GUARDIAN, RECIP, 500, 100, clk, ts.ctx());
    guard_vault::authorize_and_consume(&mut v1, &cap2, RECIP, 10, 10, 2_000, b"nonce_cap_x", hash32(1), clk);
    transfer::public_transfer(v1, OWNER);
    transfer::public_transfer(cap1, OWNER);
    transfer::public_transfer(v2, OWNER);
    transfer::public_transfer(cap2, OWNER);
    ts.end();
}

#[test]
fun test_admin_cap_pause_and_version_migration() {
    let mut ts = begin_at(OWNER, 1_000);
    setup_registry(&mut ts);
    test_scenario::next_tx(&mut ts, OWNER);
    let admin = test_scenario::take_from_sender<AdminCap>(&ts);
    let mut reg = test_scenario::take_shared<GuardRegistry>(&ts);

    guard_vault::set_registry_paused(&mut reg, &admin, true);
    assert!(guard_vault::registry_paused(&reg), 0);
    guard_vault::set_registry_paused(&mut reg, &admin, false);
    assert!(!guard_vault::registry_paused(&reg), 1);

    guard_vault::migrate_registry(&mut reg, &admin, 2);
    assert!(guard_vault::registry_version(&reg) == 2, 2);

    test_scenario::return_shared(reg);
    test_scenario::return_to_sender(&ts, admin);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EWrongVersion)]
fun test_wrong_version_blocks_receipt_anchor() {
    let mut ts = begin_at(OWNER, 1_000);
    setup_registry(&mut ts);
    test_scenario::next_tx(&mut ts, OWNER);
    let admin = test_scenario::take_from_sender<AdminCap>(&ts);
    let mut reg = test_scenario::take_shared<GuardRegistry>(&ts);
    let clk = clock::borrow();
    let (vault, cap) = guard_vault::create_vault(GUARDIAN, RECIP, 500, 100, clk, ts.ctx());
    guard_vault::migrate_registry(&mut reg, &admin, 2);
    guard_vault::anchor_audit_receipt(&mut reg, &vault, &cap, hash32(77), b"blob_v2", clk, ts.ctx());
    test_scenario::return_shared(reg);
    test_scenario::return_to_sender(&ts, admin);
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(cap, OWNER);
    ts.end();
}

#[test]
fun test_getters_and_unpause_happy_path() {
    let mut ts = begin_at(OWNER, 1_000);
    setup_registry(&mut ts);
    test_scenario::next_tx(&mut ts, OWNER);
    let (mut vault, cap) = guard_vault::create_vault(GUARDIAN, RECIP, 750, 120, clock::borrow(), ts.ctx());
    assert!(guard_vault::vault_version(&vault) == 1, 0);
    assert!(guard_vault::daily_spend_cap_mist(&vault) == 750, 1);
    assert!(!guard_vault::is_revoked(&vault), 2);
    test_scenario::next_tx(&mut ts, GUARDIAN);
    guard_vault::pause_vault(&mut vault, ts.ctx());
    assert!(guard_vault::is_paused(&vault), 3);
    test_scenario::next_tx(&mut ts, OWNER);
    guard_vault::unpause_vault(&mut vault, &cap, ts.ctx());
    assert!(!guard_vault::is_paused(&vault), 4);
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(cap, OWNER);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::ERegistryPaused)]
fun test_paused_registry_blocks_anchor() {
    let mut ts = begin_at(OWNER, 1_000);
    setup_registry(&mut ts);
    test_scenario::next_tx(&mut ts, OWNER);
    let admin = test_scenario::take_from_sender<AdminCap>(&ts);
    let mut reg = test_scenario::take_shared<GuardRegistry>(&ts);
    let clk = clock::borrow();
    let (vault, cap) = guard_vault::create_vault(GUARDIAN, RECIP, 500, 100, clk, ts.ctx());
    guard_vault::set_registry_paused(&mut reg, &admin, true);
    guard_vault::anchor_audit_receipt(&mut reg, &vault, &cap, hash32(11), b"blob_paused", clk, ts.ctx());
    test_scenario::return_shared(reg);
    test_scenario::return_to_sender(&ts, admin);
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(cap, OWNER);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidVersionUpgrade)]
fun test_rejects_non_monotonic_migration() {
    let mut ts = begin_at(OWNER, 1_000);
    setup_registry(&mut ts);
    test_scenario::next_tx(&mut ts, OWNER);
    let admin = test_scenario::take_from_sender<AdminCap>(&ts);
    let mut reg = test_scenario::take_shared<GuardRegistry>(&ts);
    guard_vault::migrate_registry(&mut reg, &admin, 1);
    test_scenario::return_shared(reg);
    test_scenario::return_to_sender(&ts, admin);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidHashLength)]
fun test_rejects_short_receipt_hash() {
    let mut ts = begin_at(OWNER, 1_000);
    setup_registry(&mut ts);
    test_scenario::next_tx(&mut ts, OWNER);
    let clk = clock::borrow();
    let (vault, cap) = guard_vault::create_vault(GUARDIAN, RECIP, 500, 100, clk, ts.ctx());
    let mut reg = test_scenario::take_shared<GuardRegistry>(&ts);
    guard_vault::anchor_audit_receipt(&mut reg, &vault, &cap, b"too_short", b"blob_1", clk, ts.ctx());
    test_scenario::return_shared(reg);
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(cap, OWNER);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidBlobIdLength)]
fun test_rejects_empty_walrus_blob_id() {
    let mut ts = begin_at(OWNER, 1_000);
    setup_registry(&mut ts);
    test_scenario::next_tx(&mut ts, OWNER);
    let clk = clock::borrow();
    let (vault, cap) = guard_vault::create_vault(GUARDIAN, RECIP, 500, 100, clk, ts.ctx());
    let mut reg = test_scenario::take_shared<GuardRegistry>(&ts);
    guard_vault::anchor_audit_receipt(&mut reg, &vault, &cap, hash32(5), b"", clk, ts.ctx());
    test_scenario::return_shared(reg);
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(cap, OWNER);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidNonce)]
fun test_rejects_short_nonce() {
    let mut ts = begin_at(OWNER, 1_000);
    let clk = clock::borrow();
    let (mut vault, cap) = guard_vault::create_vault(GUARDIAN, RECIP, 500, 100, clk, ts.ctx());
    guard_vault::authorize_and_consume(&mut vault, &cap, RECIP, 10, 10, 2_000, b"short", hash32(1), clk);
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(cap, OWNER);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidRecipient)]
fun test_rejects_zero_recipient_vault_create() {
    let mut ts = begin_at(OWNER, 1_000);
    let (vault, cap) = guard_vault::create_vault(GUARDIAN, @0x0, 500, 100, clock::borrow(), ts.ctx());
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(cap, OWNER);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidAmount)]
fun test_rejects_zero_daily_cap_create() {
    let mut ts = begin_at(OWNER, 1_000);
    let (vault, cap) = guard_vault::create_vault(GUARDIAN, RECIP, 0, 100, clock::borrow(), ts.ctx());
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(cap, OWNER);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EInvalidSlippage)]
fun test_rejects_excessive_slippage_create() {
    let mut ts = begin_at(OWNER, 1_000);
    let (vault, cap) = guard_vault::create_vault(GUARDIAN, RECIP, 500, 501, clock::borrow(), ts.ctx());
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(cap, OWNER);
    ts.end();
}

#[test]
#[expected_failure(abort_code = glacier_guard::guard_vault::EWrongVersion)]
fun test_wrong_version_blocks_pause_registry() {
    let mut ts = begin_at(OWNER, 1_000);
    setup_registry(&mut ts);
    test_scenario::next_tx(&mut ts, OWNER);
    let admin = test_scenario::take_from_sender<AdminCap>(&ts);
    let mut reg = test_scenario::take_shared<GuardRegistry>(&ts);
    guard_vault::migrate_registry(&mut reg, &admin, 2);
    guard_vault::set_registry_paused(&mut reg, &admin, true);
    test_scenario::return_shared(reg);
    test_scenario::return_to_sender(&ts, admin);
    ts.end();
}

#[test]
fun test_registry_and_vault_full_coverage_helpers() {
    let mut ts = begin_at(OWNER, 10_000);
    setup_registry(&mut ts);
    test_scenario::next_tx(&mut ts, OWNER);
    let clk = clock::borrow();
    let (mut vault, cap) = guard_vault::create_vault(GUARDIAN, RECIP, 500, 100, clk, ts.ctx());
    let admin = test_scenario::take_from_sender<AdminCap>(&ts);
    let reg = test_scenario::take_shared<GuardRegistry>(&ts);

    assert!(guard_vault::registry_version(&reg) == 1, 0);
    assert!(!guard_vault::registry_paused(&reg), 1);
    assert!(guard_vault::receipt_count(&reg) == 0, 2);
    assert!(!guard_vault::has_receipt(&reg, hash32(1)), 3);

    guard_vault::authorize_and_consume(&mut vault, &cap, RECIP, 50, 10, 20_000, b"nonce_cov_01", hash32(1), clk);
    assert!(guard_vault::spent_today_mist(&vault) == 50, 4);

    // Trigger revoke path directly by owner
    guard_vault::revoke_vault(&mut vault, ts.ctx());
    assert!(guard_vault::is_revoked(&vault), 5);

    test_scenario::return_shared(reg);
    test_scenario::return_to_sender(&ts, admin);
    transfer::public_transfer(vault, OWNER);
    transfer::public_transfer(cap, OWNER);
    ts.end();
}
