#[test_only]
module yeti_legends::yeti_legends_tests {
    use std::string;
    use sui::clock;
    use sui::test_scenario;

    use citadel_core::config::{Self, ProtocolConfig};
    use yeti_legends::quests::{Self, QuestBook};
    use yeti_legends::yeti_pass::{Self, LegendsRegistry, XpAdminCap, YetiPass};

    #[test]
    fun test_mint_award_tier_and_quest_once() {
        let admin = @0xA1;
        let user = @0xB2;
        let oracle = @0xC3;
        let mut sc = test_scenario::begin(admin);

        config::init_for_testing(sc.ctx());
        yeti_pass::init_for_testing(sc.ctx());
        quests::init_for_testing(sc.ctx());
        sc.next_tx(admin);

        let mut clk = clock::create_for_testing(sc.ctx());
        clock::set_for_testing(&mut clk, 86_400_000 * 5);

        let mut reg = sc.take_shared<LegendsRegistry>();
        let cap = sc.take_from_sender<XpAdminCap>();
        let mut book = sc.take_shared<QuestBook>();
        yeti_pass::authorize_source(&cap, &mut reg, oracle, true);
        quests::register_quest(&cap, &mut book, b"pin_first_crystal", 1_200, 1);
        test_scenario::return_shared(book);
        test_scenario::return_shared(reg);
        sc.return_to_sender(cap);

        sc.next_tx(user);
        let cfg = sc.take_shared<ProtocolConfig>();
        let mut reg = sc.take_shared<LegendsRegistry>();
        let pass = yeti_pass::mint_pass(
            &cfg,
            &mut reg,
            string::utf8(b"walrus_blob_seed_00001"),
            option::none(),
            &clk,
            sc.ctx(),
        );
        transfer::public_transfer(pass, user);
        test_scenario::return_shared(reg);
        test_scenario::return_shared(cfg);

        sc.next_tx(user);
        let cfg = sc.take_shared<ProtocolConfig>();
        let reg = sc.take_shared<LegendsRegistry>();
        let mut book = sc.take_shared<QuestBook>();
        let mut pass = sc.take_from_sender<YetiPass>();
        quests::claim_quest(&cfg, &reg, &mut book, &mut pass, b"pin_first_crystal", &clk);
        assert!(yeti_pass::total_xp(&pass) == 1_200, 0);
        assert!(yeti_pass::rank_tier(&pass) == 1, 1);
        sc.return_to_sender(pass);
        test_scenario::return_shared(book);
        test_scenario::return_shared(reg);
        test_scenario::return_shared(cfg);

        clock::destroy_for_testing(clk);
        sc.end();
    }

    #[test]
    #[expected_failure(abort_code = 3003)]
    fun test_self_referral_aborts() {
        let admin = @0xA1;
        let mut sc = test_scenario::begin(admin);
        config::init_for_testing(sc.ctx());
        yeti_pass::init_for_testing(sc.ctx());
        sc.next_tx(admin);
        let clk = clock::create_for_testing(sc.ctx());
        let cfg = sc.take_shared<ProtocolConfig>();
        let mut reg = sc.take_shared<LegendsRegistry>();
        let pass = yeti_pass::mint_pass(
            &cfg,
            &mut reg,
            string::utf8(b"walrus_blob_seed_00002"),
            option::some(admin),
            &clk,
            sc.ctx(),
        );
        transfer::public_transfer(pass, admin);
        test_scenario::return_shared(reg);
        test_scenario::return_shared(cfg);
        clock::destroy_for_testing(clk);
        sc.end();
    }
}
