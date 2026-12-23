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
            &mut k, &cap, item_id, 3, sc.ctx()
        );
        assert!(mystic_verifier::perk_bitmask(&att) == 15, 0);

        transfer::public_transfer(att, user);
        transfer::public_share_object(k);
        transfer::public_transfer(cap, user);
        sc.end();
    }
}
