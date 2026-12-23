#[test_only]
module glacial_trials::glacial_trials_tests {
    use std::string;
    use sui::clock;
    use sui::coin;
    use sui::sui::SUI;
    use sui::test_scenario;

    use citadel_core::config::{Self, ProtocolConfig};
    use glacial_trials::arena::{Self, TrialMatch};

    #[test]
    fun test_full_commit_reveal_win_and_replay_bind() {
        let alice = @0xA;
        let bob = @0xB;
        let mut sc = test_scenario::begin(alice);
        config::init_for_testing(sc.ctx());
        sc.next_tx(alice);

        let clk = clock::create_for_testing(sc.ctx());
        let cfg = sc.take_shared<ProtocolConfig>();
        let c_a = arena::make_commitment(0, b"alice_salt_123"); // Cryo
        let stake_a = coin::mint_for_testing<SUI>(5_000_000, sc.ctx());
        arena::create_trial(&cfg, stake_a, c_a, sc.ctx());
        test_scenario::return_shared(cfg);

        sc.next_tx(bob);
        let cfg = sc.take_shared<ProtocolConfig>();
        let mut trial = sc.take_shared<TrialMatch>();
        let c_b = arena::make_commitment(1, b"bob_salt_987"); // Gale (loses to Cryo)
        let stake_b = coin::mint_for_testing<SUI>(5_000_000, sc.ctx());
        arena::join_trial(&cfg, &mut trial, stake_b, c_b, &clk, sc.ctx());
        test_scenario::return_shared(trial);
        test_scenario::return_shared(cfg);

        sc.next_tx(alice);
        let mut trial = sc.take_shared<TrialMatch>();
        arena::reveal_stance(&mut trial, 0, b"alice_salt_123", sc.ctx());
        test_scenario::return_shared(trial);

        sc.next_tx(bob);
        let mut trial = sc.take_shared<TrialMatch>();
        arena::reveal_stance(&mut trial, 1, b"bob_salt_987", sc.ctx());
        assert!(arena::state(&trial) == 2, 0);
        assert!(option::contains(&arena::winner(&trial), &alice), 1);
        arena::bind_replay_blob(&mut trial, string::utf8(b"walrus_replay_0001"), sc.ctx());
        test_scenario::return_shared(trial);

        clock::destroy_for_testing(clk);
        sc.end();
    }

    #[test]
    fun test_timeout_claim_after_180s() {
        let alice = @0xA;
        let bob = @0xB;
        let mut sc = test_scenario::begin(alice);
        config::init_for_testing(sc.ctx());
        sc.next_tx(alice);

        let mut clk = clock::create_for_testing(sc.ctx());
        let cfg = sc.take_shared<ProtocolConfig>();
        let c_a = arena::make_commitment(2, b"tectonic_salt");
        arena::create_trial(&cfg, coin::mint_for_testing<SUI>(1_000, sc.ctx()), c_a, sc.ctx());
        test_scenario::return_shared(cfg);

        sc.next_tx(bob);
        let cfg = sc.take_shared<ProtocolConfig>();
        let mut trial = sc.take_shared<TrialMatch>();
        let c_b = arena::make_commitment(3, b"aurora_salt");
        arena::join_trial(&cfg, &mut trial, coin::mint_for_testing<SUI>(1_000, sc.ctx()), c_b, &clk, sc.ctx());
        test_scenario::return_shared(trial);
        test_scenario::return_shared(cfg);

        sc.next_tx(alice);
        let mut trial = sc.take_shared<TrialMatch>();
        arena::reveal_stance(&mut trial, 2, b"tectonic_salt", sc.ctx());
        clock::increment_for_testing(&mut clk, 181_000);
        arena::claim_reveal_timeout(&mut trial, &clk, sc.ctx());
        assert!(option::contains(&arena::winner(&trial), &alice), 0);
        test_scenario::return_shared(trial);

        clock::destroy_for_testing(clk);
        sc.end();
    }
}
