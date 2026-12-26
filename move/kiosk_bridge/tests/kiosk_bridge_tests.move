#[test_only]
module kiosk_bridge::kiosk_bridge_tests {
    use sui::kiosk;
    use sui::test_scenario;

    use kiosk_bridge::mystic_verifier;

    public struct MockYeti has key, store {
        id: UID,
    }

    #[test]
    fun test_kiosk_verify_and_perk_bitmask() {
        let user = @0x99;
        let mut sc = test_scenario::begin(user);
        let (mut k, cap) = kiosk::new(sc.ctx());
        let yeti = MockYeti { id: object::new(sc.ctx()) };
        let item_id = object::id(&yeti);
        kiosk::place(&mut k, &cap, yeti);

        let att = mystic_verifier::verify_kiosk_item_and_attest<MockYeti>(
            &k, &cap, item_id, 0, sc.ctx()
        );
        assert!(mystic_verifier::perk_bitmask(&att) == 1, 0);

        mystic_verifier::transfer_to_owner(att);
        transfer::public_share_object(k);
        transfer::public_transfer(cap, user);
        sc.end();
    }

    #[test]
    #[expected_failure(abort_code = 7003, location = mystic_verifier)]
    fun test_self_attested_high_tier_aborts() {
        let user = @0x99;
        let mut sc = test_scenario::begin(user);
        let (mut k, cap) = kiosk::new(sc.ctx());
        let yeti = MockYeti { id: object::new(sc.ctx()) };
        let item_id = object::id(&yeti);
        kiosk::place(&mut k, &cap, yeti);

        let att = mystic_verifier::verify_kiosk_item_and_attest<MockYeti>(
            &k, &cap, item_id, 3, sc.ctx()
        );
        mystic_verifier::transfer_to_owner(att);
        transfer::public_share_object(k);
        transfer::public_transfer(cap, user);
        sc.end();
    }
}
