#[test_only]
module water_steward::water_steward_tests {
    use std::string;
    use sui::coin;
    use sui::sui::SUI;
    use sui::test_scenario;

    use citadel_core::config::{Self, AdminCap, ProtocolConfig};
    use water_steward::milestone::{Self, FacilityDirectory};
    use water_steward::steward_badge::{Self, WaterRegistry, WaterStewardBadge};

    #[test]
    fun test_donate_and_tier_upgrade() {
        let donor = @0xF1;
        let mut sc = test_scenario::begin(donor);
        config::init_for_testing(sc.ctx());
        steward_badge::init_for_testing(sc.ctx());
        sc.next_tx(donor);

        let cfg = sc.take_shared<ProtocolConfig>();
        let mut reg = sc.take_shared<WaterRegistry>();
        let payment = coin::mint_for_testing<SUI>(30_000_000_000, sc.ctx());
        let mut badge = steward_badge::donate_and_mint_badge(
            &cfg, &mut reg, payment, string::utf8(b"pk-thar"), sc.ctx()
        );
        assert!(steward_badge::badge_tier(&badge) == 1, 0);
        assert!(steward_badge::badge_liters(&badge) == 25_500, 1);

        let topup = coin::mint_for_testing<SUI>(80_000_000_000, sc.ctx());
        steward_badge::donate_upgrade_badge(&cfg, &mut reg, &mut badge, topup, string::utf8(b"pk-thar"), sc.ctx());
        assert!(steward_badge::badge_tier(&badge) == 2, 2);

        steward_badge::bind_certificate_blob(&mut badge, string::utf8(b"walrus_cert_00001"), sc.ctx());
        transfer::public_transfer(badge, donor);
        test_scenario::return_shared(reg);
        test_scenario::return_shared(cfg);
        sc.end();
    }

    #[test]
    #[expected_failure(abort_code = 5001)]
    fun test_zero_donation_aborts() {
        let donor = @0xF2;
        let mut sc = test_scenario::begin(donor);
        config::init_for_testing(sc.ctx());
        steward_badge::init_for_testing(sc.ctx());
        sc.next_tx(donor);
        let cfg = sc.take_shared<ProtocolConfig>();
        let mut reg = sc.take_shared<WaterRegistry>();
        let zero = coin::mint_for_testing<SUI>(0, sc.ctx());
        let badge: WaterStewardBadge = steward_badge::donate_and_mint_badge(
            &cfg, &mut reg, zero, string::utf8(b"pk-thar"), sc.ctx()
        );
        transfer::public_transfer(badge, donor);
        test_scenario::return_shared(reg);
        test_scenario::return_shared(cfg);
        sc.end();
    }

    #[test]
    fun test_milestone_upsert_and_event_validation() {
        let admin = @0xAD;
        let mut sc = test_scenario::begin(admin);
        config::init_for_testing(sc.ctx());
        milestone::init_for_testing(sc.ctx());
        sc.next_tx(admin);

        let cap = sc.take_from_sender<AdminCap>();
        let mut dir = sc.take_shared<FacilityDirectory>();
        milestone::upsert_site(
            &cap,
            &mut dir,
            string::utf8(b"pk-thar"),
            string::utf8(b"Pakistan"),
            38_000,
            11_400,
            true,
            115_000,
        );
        assert!(milestone::site_count(&dir) == 1, 0);
        assert!(milestone::get_daily_capacity(&dir, string::utf8(b"pk-thar")) == 38_000, 1);

        // Updating existing site preserves site_count
        milestone::upsert_site(
            &cap,
            &mut dir,
            string::utf8(b"pk-thar"),
            string::utf8(b"Pakistan"),
            40_000,
            12_000,
            true,
            120_000,
        );
        assert!(milestone::site_count(&dir) == 1, 2);
        assert!(milestone::get_daily_capacity(&dir, string::utf8(b"pk-thar")) == 40_000, 3);

        sc.return_to_sender(cap);
        test_scenario::return_shared(dir);
        sc.end();
    }

    #[test]
    fun test_donate_coin_direct() {
        let donor = @0xF3;
        let mut sc = test_scenario::begin(donor);
        config::init_for_testing(sc.ctx());
        steward_badge::init_for_testing(sc.ctx());
        sc.next_tx(donor);

        let cfg = sc.take_shared<ProtocolConfig>();
        let mut reg = sc.take_shared<WaterRegistry>();
        let payment = coin::mint_for_testing<SUI>(5_000_000_000, sc.ctx());
        steward_badge::donate_coin_direct<SUI>(&cfg, &mut reg, payment, 99999999, string::utf8(b"ke-turkana"), sc.ctx());
        // Caller-supplied estimated_liters must NOT inflate verified global total_liters!
        assert!(steward_badge::total_liters(&reg) == 0, 0);
        test_scenario::return_shared(reg);
        test_scenario::return_shared(cfg);
        sc.end();
    }
}
