#[test_only]
module citadel_core::citadel_core_tests;

use citadel_core::config::{Self, AdminCap, ProtocolConfig};
use citadel_core::errors;
use citadel_core::registry::{Self, ModuleRegistry};
use std::string;
use sui::clock;
use sui::object;
use sui::test_scenario;

const ADMIN: address = @0xAD;
const ALICE: address = @0xA1;
const NEW_TREASURY: address = @0xBEEF;

fun setup_core(scenario: &mut test_scenario::Scenario) {
    config::init_for_testing(scenario.ctx());
    scenario.next_tx(ADMIN);
}

#[test]
fun test_init_defaults_and_foundation_treasury() {
    let mut scenario = test_scenario::begin(ADMIN);
    setup_core(&mut scenario);

    let cfg = scenario.take_shared<ProtocolConfig>();
    let cap = scenario.take_from_sender<AdminCap>();

    assert!(config::version(&cfg) == 1);
    assert!(!config::is_paused(&cfg));
    assert!(config::treasury_address(&cfg) == errors::foundation_treasury());
    assert!(config::default_impact_fee_bps(&cfg) == 200);
    assert!(config::min_impact_fee_bps(&cfg) == 100);
    assert!(config::max_impact_fee_bps(&cfg) == 500);
    assert!(config::timelock_delay_ms(&cfg) == 86_400_000);
    assert!(config::cap_config_id(&cap) == object::id(&cfg));
    assert!(config::compute_bps_amount(1_000_000, 200) == 20_000);
    assert!(errors::safe_mul_bps(100_000_000_000_000, 500) == 5_000_000_000_000);

    scenario.return_to_sender(cap);
    test_scenario::return_shared(cfg);
    scenario.end();
}

#[test]
fun test_timelock_queue_and_execute_treasury_and_fee() {
    let mut scenario = test_scenario::begin(ADMIN);
    setup_core(&mut scenario);

    let mut clock_obj = clock::create_for_testing(scenario.ctx());
    clock_obj.set_for_testing(1_000);

    let mut cfg = scenario.take_shared<ProtocolConfig>();
    let cap = scenario.take_from_sender<AdminCap>();

    let id1 = config::queue_treasury_update(
        &mut cfg,
        &cap,
        NEW_TREASURY,
        string::utf8(b"Rotate to multisig"),
        &clock_obj,
        scenario.ctx(),
    );
    let id2 = config::queue_default_fee_bps_update(
        &mut cfg,
        &cap,
        350,
        string::utf8(b"Increase water split to 3.5%"),
        &clock_obj,
        scenario.ctx(),
    );
    let id3 = config::queue_module_fee_bps_update(
        &mut cfg,
        &cap,
        b"deepbook_forge",
        500,
        string::utf8(b"Max impact on dust forge"),
        &clock_obj,
        scenario.ctx(),
    );

    assert!(config::pending_update_execute_after_ms(&cfg, id1) == 86_401_000);
    assert!(config::treasury_address(&cfg) == errors::foundation_treasury());

    // Advance exactly 24h.
    clock_obj.increment_for_testing(86_400_000);
    config::execute_queued_update(&mut cfg, &cap, id1, &clock_obj, scenario.ctx());
    config::execute_queued_update(&mut cfg, &cap, id2, &clock_obj, scenario.ctx());
    config::execute_queued_update(&mut cfg, &cap, id3, &clock_obj, scenario.ctx());

    assert!(config::treasury_address(&cfg) == NEW_TREASURY);
    assert!(config::default_impact_fee_bps(&cfg) == 350);
    assert!(config::module_fee_bps(&cfg, b"deepbook_forge") == 500);
    assert!(config::module_fee_bps(&cfg, b"unregistered_module") == 350);
    assert!(config::total_updates_executed(&cfg) == 3);
    assert!(config::pending_update_is_executed(&cfg, id1));

    clock_obj.destroy_for_testing();
    scenario.return_to_sender(cap);
    test_scenario::return_shared(cfg);
    scenario.end();
}

#[test]
#[expected_failure(abort_code = 1010)]
fun test_timelock_execute_too_early_aborts() {
    let mut scenario = test_scenario::begin(ADMIN);
    setup_core(&mut scenario);

    let mut clock_obj = clock::create_for_testing(scenario.ctx());
    clock_obj.set_for_testing(10_000);

    let mut cfg = scenario.take_shared<ProtocolConfig>();
    let cap = scenario.take_from_sender<AdminCap>();

    let id = config::queue_default_fee_bps_update(
        &mut cfg,
        &cap,
        400,
        string::utf8(b"Early exec test"),
        &clock_obj,
        scenario.ctx(),
    );

    // 1 ms before delay expires must abort with EUpdateNotReady (1010).
    clock_obj.increment_for_testing(86_399_999);
    config::execute_queued_update(&mut cfg, &cap, id, &clock_obj, scenario.ctx());

    clock_obj.destroy_for_testing();
    scenario.return_to_sender(cap);
    test_scenario::return_shared(cfg);
    scenario.end();
}

#[test]
#[expected_failure(abort_code = 1012)]
fun test_timelock_cancel_blocks_execution() {
    let mut scenario = test_scenario::begin(ADMIN);
    setup_core(&mut scenario);

    let mut clock_obj = clock::create_for_testing(scenario.ctx());
    clock_obj.set_for_testing(5_000);

    let mut cfg = scenario.take_shared<ProtocolConfig>();
    let cap = scenario.take_from_sender<AdminCap>();

    let id = config::queue_treasury_update(
        &mut cfg,
        &cap,
        NEW_TREASURY,
        string::utf8(b"Mistaken address"),
        &clock_obj,
        scenario.ctx(),
    );
    config::cancel_queued_update(&mut cfg, &cap, id, &clock_obj, scenario.ctx());
    assert!(config::pending_update_is_cancelled(&cfg, id));
    assert!(config::total_updates_cancelled(&cfg) == 1);

    clock_obj.increment_for_testing(86_400_000);
    config::execute_queued_update(&mut cfg, &cap, id, &clock_obj, scenario.ctx());

    clock_obj.destroy_for_testing();
    scenario.return_to_sender(cap);
    test_scenario::return_shared(cfg);
    scenario.end();
}

#[test]
#[expected_failure(abort_code = 1007)]
fun test_max_bps_hard_cap_enforced() {
    let mut scenario = test_scenario::begin(ADMIN);
    setup_core(&mut scenario);

    let clock_obj = clock::create_for_testing(scenario.ctx());
    let mut cfg = scenario.take_shared<ProtocolConfig>();
    let cap = scenario.take_from_sender<AdminCap>();

    // 501 bps > 500 bps hard cap must abort with EFeeBpsExceedsMaxCap (1007).
    let _id = config::queue_default_fee_bps_update(
        &mut cfg,
        &cap,
        501,
        string::utf8(b"Over cap"),
        &clock_obj,
        scenario.ctx(),
    );

    clock_obj.destroy_for_testing();
    scenario.return_to_sender(cap);
    test_scenario::return_shared(cfg);
    scenario.end();
}

#[test]
#[expected_failure(abort_code = 1001)]
fun test_circuit_breaker_blocks_operational_calls() {
    let mut scenario = test_scenario::begin(ADMIN);
    setup_core(&mut scenario);

    let clock_obj = clock::create_for_testing(scenario.ctx());
    let mut cfg = scenario.take_shared<ProtocolConfig>();
    let cap = scenario.take_from_sender<AdminCap>();

    config::pause_protocol(&mut cfg, &cap, string::utf8(b"Security drill"), &clock_obj, scenario.ctx());
    assert!(config::is_paused(&cfg));
    config::assert_operational(&cfg, 1);

    clock_obj.destroy_for_testing();
    scenario.return_to_sender(cap);
    test_scenario::return_shared(cfg);
    scenario.end();
}

#[test]
fun test_pause_unpause_and_version_migration() {
    let mut scenario = test_scenario::begin(ADMIN);
    setup_core(&mut scenario);

    let mut clock_obj = clock::create_for_testing(scenario.ctx());
    let mut cfg = scenario.take_shared<ProtocolConfig>();
    let cap = scenario.take_from_sender<AdminCap>();

    config::pause_protocol(&mut cfg, &cap, string::utf8(b"Maintenance"), &clock_obj, scenario.ctx());
    assert!(config::is_paused(&cfg));
    config::unpause_protocol(&mut cfg, &cap, string::utf8(b"All clear"), &clock_obj, scenario.ctx());
    assert!(!config::is_paused(&cfg));
    config::assert_operational(&cfg, 1);

    let vid = config::queue_version_migration(
        &mut cfg,
        &cap,
        2,
        string::utf8(b"Upgrade v2"),
        &clock_obj,
        scenario.ctx(),
    );
    clock_obj.increment_for_testing(86_400_000);
    config::execute_queued_update(&mut cfg, &cap, vid, &clock_obj, scenario.ctx());
    assert!(config::version(&cfg) == 2);

    clock_obj.destroy_for_testing();
    scenario.return_to_sender(cap);
    test_scenario::return_shared(cfg);
    scenario.end();
}

#[test]
#[expected_failure(abort_code = 1027)]
fun test_foreign_admin_cap_rejected() {
    let mut scenario = test_scenario::begin(ADMIN);
    config::init_for_testing(scenario.ctx());
    scenario.next_tx(ADMIN);
    let first_cfg = scenario.take_shared<ProtocolConfig>();
    let first_cap = scenario.take_from_sender<AdminCap>();

    // Initialize a second config in a separate tx to obtain a mismatched AdminCap.
    scenario.next_tx(ALICE);
    config::init_for_testing(scenario.ctx());
    scenario.next_tx(ALICE);
    let mut second_cfg = scenario.take_shared<ProtocolConfig>();
    let second_cap = scenario.take_from_sender<AdminCap>();

    let clock_obj = clock::create_for_testing(scenario.ctx());
    config::pause_protocol(
        &mut second_cfg,
        &first_cap,
        string::utf8(b"Spoofed cap"),
        &clock_obj,
        scenario.ctx(),
    );

    clock_obj.destroy_for_testing();
    test_scenario::return_shared(first_cfg);
    test_scenario::return_shared(second_cfg);
    scenario.return_to_sender(second_cap);
    transfer::public_transfer(first_cap, ADMIN);
    scenario.end();
}

#[test]
fun test_module_registry_authorization_and_upgrades() {
    let mut scenario = test_scenario::begin(ADMIN);
    setup_core(&mut scenario);

    let clock_obj = clock::create_for_testing(scenario.ctx());
    let cfg = scenario.take_shared<ProtocolConfig>();
    let cap = scenario.take_from_sender<AdminCap>();

    let _reg_id = registry::create_registry(&cfg, &cap, &clock_obj, scenario.ctx());
    scenario.next_tx(ADMIN);

    let mut reg = scenario.take_shared<ModuleRegistry>();
    registry::authorize_address(&mut reg, &cfg, &cap, ALICE, &clock_obj, scenario.ctx());
    assert!(registry::is_address_authorized(&reg, ALICE));
    assert!(registry::authorized_address_count(&reg) == 1);

    registry::set_witness_key_authorized(
        &mut reg,
        &cfg,
        &cap,
        b"yeti_legends::quest_witness",
        true,
        &clock_obj,
        scenario.ctx(),
    );
    assert!(registry::is_witness_authorized(&reg, b"yeti_legends::quest_witness"));

    let pkg_v1 = object::id_from_address(@0x1111);
    let pkg_v2 = object::id_from_address(@0x2222);
    registry::register_package(
        &mut reg,
        &cfg,
        &cap,
        b"walrus_oracle",
        pkg_v1,
        1,
        string::utf8(b"blob_audit_v1"),
        &clock_obj,
        scenario.ctx(),
    );
    assert!(registry::package_version(&reg, b"walrus_oracle") == 1);
    assert!(registry::is_package_active(&reg, b"walrus_oracle"));

    registry::upgrade_package_metadata(
        &mut reg,
        &cfg,
        &cap,
        b"walrus_oracle",
        pkg_v2,
        2,
        string::utf8(b"blob_audit_v2"),
        &clock_obj,
        scenario.ctx(),
    );
    assert!(registry::package_version(&reg, b"walrus_oracle") == 2);
    assert!(registry::package_id(&reg, b"walrus_oracle") == pkg_v2);

    registry::set_package_active(&mut reg, &cfg, &cap, b"walrus_oracle", false, &clock_obj);
    assert!(!registry::is_package_active(&reg, b"walrus_oracle"));

    registry::revoke_address(&mut reg, &cfg, &cap, ALICE, &clock_obj, scenario.ctx());
    assert!(!registry::is_address_authorized(&reg, ALICE));

    clock_obj.destroy_for_testing();
    test_scenario::return_shared(reg);
    scenario.return_to_sender(cap);
    test_scenario::return_shared(cfg);
    scenario.end();
}

#[test]
#[expected_failure(abort_code = 1018)]
fun test_unauthorized_address_check_aborts() {
    let mut scenario = test_scenario::begin(ADMIN);
    setup_core(&mut scenario);

    let clock_obj = clock::create_for_testing(scenario.ctx());
    let cfg = scenario.take_shared<ProtocolConfig>();
    let cap = scenario.take_from_sender<AdminCap>();

    let _reg_id = registry::create_registry(&cfg, &cap, &clock_obj, scenario.ctx());
    scenario.next_tx(ADMIN);

    let reg = scenario.take_shared<ModuleRegistry>();
    registry::assert_authorized_address(&reg, ALICE);

    clock_obj.destroy_for_testing();
    test_scenario::return_shared(reg);
    scenario.return_to_sender(cap);
    test_scenario::return_shared(cfg);
    scenario.end();
}
