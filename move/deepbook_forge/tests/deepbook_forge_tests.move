#[test_only]
module deepbook_forge::deepbook_forge_tests {
    use sui::coin;
    use sui::sui::SUI;
    use sui::test_scenario;

    use citadel_core::config::{Self, ProtocolConfig};
    use deepbook_forge::forge_router::{Self, ForgeRegistry};

    #[test]
    fun test_split_amounts_exact() {
        let (impact, routed) = forge_router::compute_split_amounts(100_000, 200);
        assert!(impact == 2_000, 0);
        assert!(routed == 98_000, 1);

        let (i5, r5) = forge_router::compute_split_amounts(10_000_000, 500);
        assert!(i5 == 500_000, 2);
        assert!(r5 == 9_500_000, 3);

        let (i0, r0) = forge_router::compute_split_amounts(10_000_000, 0);
        assert!(i0 == 0, 4);
        assert!(r0 == 10_000_000, 5);
    }

    #[test]
    fun test_dust_split_rounds_up_to_treasury() {
        let (impact, routed) = forge_router::compute_split_amounts(10, 200);
        assert!(impact == 1, 0);
        assert!(routed == 9, 1);
    }

    #[test]
    #[expected_failure(abort_code = 4001)]
    fun test_split_above_5pct_aborts() {
        let (_i, _r) = forge_router::compute_split_amounts(100_000, 600);
    }

    #[test]
    fun test_split_and_route_transfers_to_treasury() {
        let user = @0xD4;
        let mut sc = test_scenario::begin(user);
        config::init_for_testing(sc.ctx());
        forge_router::init_for_testing(sc.ctx());
        sc.next_tx(user);

        let cfg = sc.take_shared<ProtocolConfig>();
        let mut reg = sc.take_shared<ForgeRegistry>();
        let input = coin::mint_for_testing<SUI>(1_000_000, sc.ctx());
        let (remainder, receipt) = forge_router::split_and_route_impact(
            &cfg, &mut reg, input, 200, 980_000, 3, 1_700_000_000_000, sc.ctx()
        );
        assert!(coin::value(&remainder) == 980_000, 0);
        assert!(forge_router::total_forges(&reg) == 1, 1);
        assert!(forge_router::total_impact_raw(&reg) == 20_000, 2);
        transfer::public_transfer(remainder, user);
        transfer::public_transfer(receipt, user);
        test_scenario::return_shared(reg);
        test_scenario::return_shared(cfg);
        sc.end();
    }
}
