#[test_only]
#[allow(deprecated_usage)]
module yeti_tribunal::yeti_tribunal_tests;

use sui::clock;
use sui::test_scenario as ts;
use yeti_tribunal::agent_vault;
use yeti_tribunal::enclave_registry;

const ADMIN: address = @0xA1;
const GUARDIAN: address = @0xB2;
const RECIPIENT: address = @0xC3;
const ATTACKER: address = @0xD4;

fun pcr48(byte_val: u8): vector<u8> {
    let mut v = vector[];
    let mut i = 0u64;
    while (i < 48) {
        v.push_back(byte_val);
        i = i + 1;
    };
    v
}

fun hash32(byte_val: u8): vector<u8> {
    let mut v = vector[];
    let mut i = 0u64;
    while (i < 32) {
        v.push_back(byte_val);
        i = i + 1;
    };
    v
}

#[test]
fun test_enclave_pcr_pin_rotate_and_revoke() {
    let mut scenario = ts::begin(ADMIN);
    let (cap, mut cfg) = enclave_registry::create_config_for_testing(scenario.ctx());
    enclave_registry::update_pcrs(&mut cfg, &cap, pcr48(1), pcr48(2), pcr48(3), scenario.ctx());
    assert!(enclave_registry::config_version(&cfg) == 1);

    let mut enc = enclave_registry::create_enclave_for_testing(
        &cfg,
        x"d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a",
        scenario.ctx(),
    );
    assert!(enclave_registry::is_active(&enc));

    // Rotate PCRs to version 2 (old enclave must now fail version binding)
    enclave_registry::update_pcrs(&mut cfg, &cap, pcr48(4), pcr48(5), pcr48(6), scenario.ctx());
    assert!(enclave_registry::config_version(&cfg) == 2);

    // Revoke enclave explicitly
    enclave_registry::revoke_enclave(&mut enc, &cap, scenario.ctx());
    assert!(!enclave_registry::is_active(&enc));

    transfer::public_transfer(cap, ADMIN);
    transfer::public_transfer(enc, ADMIN);
    enclave_registry::share_config_for_testing(cfg);
    scenario.end();
}

#[test]
#[expected_failure(abort_code = 2, location = enclave_registry)]
fun test_rejects_short_pcr() {
    let mut scenario = ts::begin(ADMIN);
    let (cap, mut cfg) = enclave_registry::create_config_for_testing(scenario.ctx());
    enclave_registry::update_pcrs(&mut cfg, &cap, x"deadbeef", pcr48(2), pcr48(3), scenario.ctx());
    abort 999
}

#[test]
#[expected_failure(abort_code = 5, location = enclave_registry)]
fun test_revoked_enclave_blocks_signature_check() {
    let mut scenario = ts::begin(ADMIN);
    let (cap, mut cfg) = enclave_registry::create_config_for_testing(scenario.ctx());
    enclave_registry::update_pcrs(&mut cfg, &cap, pcr48(1), pcr48(2), pcr48(3), scenario.ctx());
    let mut enc = enclave_registry::create_enclave_for_testing(
        &cfg,
        x"d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a",
        scenario.ctx(),
    );
    enclave_registry::revoke_enclave(&mut enc, &cap, scenario.ctx());
    enclave_registry::verify_enclave_signature(&enc, &cfg, &x"00", &b"msg");
    abort 999
}

#[test]
fun test_ed25519_rfc8032_vector_verification() {
    // Official RFC 8032 Test Vector 1 (empty message)
    let pk = x"d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a";
    let sig = x"e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b";
    assert!(enclave_registry::verify_raw_ed25519(&sig, &pk, &b""));
    assert!(!enclave_registry::verify_raw_ed25519(&sig, &pk, &b"tampered"));
}

#[test]
fun test_agent_vault_authorize_and_cap() {
    let mut scenario = ts::begin(ADMIN);
    let mut clk = clock::create_for_testing(scenario.ctx());
    clk.set_for_testing(1_000_000);
    let mut v = agent_vault::create_agent_vault(GUARDIAN, RECIPIENT, 500_000_000, 150, &clk, scenario.ctx());
    agent_vault::authorize_execution(&mut v, RECIPIENT, 100_000_000, 50, 2_000_000, b"nonce-0001", hash32(1), hash32(2), &clk, scenario.ctx());
    assert!(agent_vault::execution_count(&v) == 1);
    assert!(agent_vault::spent_today_mist(&v) == 100_000_000);
    clk.destroy_for_testing();
    transfer::public_transfer(v, ADMIN);
    scenario.end();
}

#[test]
#[expected_failure(abort_code = 6, location = agent_vault)]
fun test_agent_vault_blocks_nonce_replay() {
    let mut scenario = ts::begin(ADMIN);
    let mut clk = clock::create_for_testing(scenario.ctx());
    clk.set_for_testing(1_000_000);
    let mut v = agent_vault::create_agent_vault(GUARDIAN, RECIPIENT, 500_000_000, 150, &clk, scenario.ctx());
    agent_vault::authorize_execution(&mut v, RECIPIENT, 100_000_000, 50, 2_000_000, b"dup-nonce", hash32(1), hash32(2), &clk, scenario.ctx());
    agent_vault::authorize_execution(&mut v, RECIPIENT, 100_000_000, 50, 2_000_000, b"dup-nonce", hash32(1), hash32(2), &clk, scenario.ctx());
    abort 999
}

#[test]
#[expected_failure(abort_code = 7, location = agent_vault)]
fun test_agent_vault_blocks_recipient_substitution() {
    let mut scenario = ts::begin(ADMIN);
    let mut clk = clock::create_for_testing(scenario.ctx());
    clk.set_for_testing(1_000_000);
    let mut v = agent_vault::create_agent_vault(GUARDIAN, RECIPIENT, 500_000_000, 150, &clk, scenario.ctx());
    agent_vault::authorize_execution(&mut v, ATTACKER, 100_000_000, 50, 2_000_000, b"nonce-bad", hash32(1), hash32(2), &clk, scenario.ctx());
    abort 999
}

#[test]
#[expected_failure(abort_code = 5, location = agent_vault)]
fun test_agent_vault_blocks_expired_policy() {
    let mut scenario = ts::begin(ADMIN);
    let mut clk = clock::create_for_testing(scenario.ctx());
    clk.set_for_testing(5_000_000);
    let mut v = agent_vault::create_agent_vault(GUARDIAN, RECIPIENT, 500_000_000, 150, &clk, scenario.ctx());
    agent_vault::authorize_execution(&mut v, RECIPIENT, 100_000_000, 50, 4_000_000, b"nonce-exp", hash32(1), hash32(2), &clk, scenario.ctx());
    abort 999
}

#[test]
#[expected_failure(abort_code = 10, location = agent_vault)]
fun test_revoked_agent_vault_blocks_execution() {
    let mut scenario = ts::begin(ADMIN);
    let mut clk = clock::create_for_testing(scenario.ctx());
    clk.set_for_testing(1_000_000);
    let mut v = agent_vault::create_agent_vault(GUARDIAN, RECIPIENT, 500_000_000, 150, &clk, scenario.ctx());
    agent_vault::revoke_vault(&mut v, scenario.ctx());
    agent_vault::authorize_execution(&mut v, RECIPIENT, 100_000_000, 50, 2_000_000, b"nonce-rev", hash32(1), hash32(2), &clk, scenario.ctx());
    abort 999
}

#[test]
#[expected_failure(abort_code = 6, location = enclave_registry)]
fun test_authorize_with_enclave_signature_rejects_bad_sig() {
    let mut scenario = ts::begin(ADMIN);
    let mut clk = clock::create_for_testing(scenario.ctx());
    clk.set_for_testing(1_000_000);
    let (cap, mut cfg) = enclave_registry::create_config_for_testing(scenario.ctx());
    enclave_registry::update_pcrs(&mut cfg, &cap, pcr48(1), pcr48(2), pcr48(3), scenario.ctx());
    let enc = enclave_registry::create_enclave_for_testing(
        &cfg,
        x"d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a",
        scenario.ctx(),
    );
    let mut v = agent_vault::create_agent_vault(GUARDIAN, RECIPIENT, 500_000_000, 150, &clk, scenario.ctx());
    let bad_sig = x"00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000";
    agent_vault::authorize_with_enclave_signature(
        &mut v, &enc, &cfg, RECIPIENT, 100_000_000, 50, 2_000_000, b"nonce-sig", hash32(1), hash32(2), bad_sig, &clk, scenario.ctx()
    );
    abort 999
}
