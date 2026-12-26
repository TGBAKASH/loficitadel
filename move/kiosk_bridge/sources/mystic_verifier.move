/// Read-side Kiosk verification helpers confirming MysticYeti ownership without moving custody.
module kiosk_bridge::mystic_verifier {
    use sui::event;
    use sui::kiosk::{Self, Kiosk, KioskOwnerCap};

    const E_NOT_KIOSK_OWNER: u64 = 7001;
    const E_ITEM_NOT_IN_KIOSK: u64 = 7002;
    const E_INVALID_TIER: u64 = 7003;

    const PERK_VAULT_ACCESS: u64 = 1;
    const PERK_FLURRY_PRO: u64 = 2;
    const PERK_XP_BOOST: u64 = 4;
    const PERK_MYSTIC_COUNCIL: u64 = 8;

    /// Soulbound perk attestation (no `store` — cannot be detached or resold separately from the verified NFT).
    public struct PerkAttestation has key {
        id: UID,
        owner: address,
        kiosk_id: ID,
        item_id: ID,
        tier_code: u8,
        perk_bitmask: u64,
    }

    public struct KioskPerkVerified has copy, drop {
        owner: address,
        kiosk_id: ID,
        item_id: ID,
        tier_code: u8,
        perk_bitmask: u64,
    }

    public fun decode_tier_perks(tier_code: u8): u64 {
        if (tier_code == 3) {
            PERK_VAULT_ACCESS | PERK_FLURRY_PRO | PERK_XP_BOOST | PERK_MYSTIC_COUNCIL
        } else if (tier_code == 2) {
            PERK_VAULT_ACCESS | PERK_FLURRY_PRO | PERK_XP_BOOST
        } else if (tier_code == 1) {
            PERK_VAULT_ACCESS | PERK_FLURRY_PRO
        } else {
            PERK_VAULT_ACCESS
        }
    }

    /// Proves caller Kiosk custody of item type `T`.
    /// Security: drops `store` (soulbound), restricts `kiosk` to read-only `&Kiosk`,
    /// and restricts self-attested `tier_code` to baseline `0` until an authorized MysticYeti oracle/allowlist verifies higher tiers.
    public fun verify_kiosk_item_and_attest<T: key + store>(
        kiosk: &Kiosk,
        cap: &KioskOwnerCap,
        item_id: ID,
        tier_code: u8,
        ctx: &mut TxContext,
    ): PerkAttestation {
        assert!(tier_code == 0, E_INVALID_TIER);
        assert!(
            kiosk::owner(kiosk) == tx_context::sender(ctx)
                && object::id(kiosk) == kiosk::kiosk_owner_cap_for(cap),
            E_NOT_KIOSK_OWNER,
        );
        assert!(kiosk::has_item_with_type<T>(kiosk, item_id), E_ITEM_NOT_IN_KIOSK);

        let owner = tx_context::sender(ctx);
        let kiosk_id = object::id(kiosk);
        let mask = decode_tier_perks(tier_code);

        event::emit(KioskPerkVerified {
            owner,
            kiosk_id,
            item_id,
            tier_code,
            perk_bitmask: mask,
        });

        PerkAttestation {
            id: object::new(ctx),
            owner,
            kiosk_id,
            item_id,
            tier_code,
            perk_bitmask: mask,
        }
    }

    public fun perk_bitmask(att: &PerkAttestation): u64 { att.perk_bitmask }

    /// Parks a soulbound PerkAttestation strictly in its verified owner wallet.
    public fun transfer_to_owner(att: PerkAttestation) {
        let owner = att.owner;
        transfer::transfer(att, owner);
    }
}
