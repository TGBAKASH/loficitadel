/// Evolving WaterStewardBadge NFTs, clean-water donations routed to Lofi Foundation treasury,
/// and Walrus certificate blob binding.
module water_steward::steward_badge {
    use std::string::String;
    use sui::coin::{Self, Coin};
    use sui::event;
    use sui::sui::SUI;

    use citadel_core::config::{Self, ProtocolConfig};

    const E_ZERO_DONATION: u64 = 5001;
    const E_NOT_BADGE_OWNER: u64 = 5003;
    const E_INVALID_METADATA: u64 = 5004;
    const E_OVERFLOW: u64 = 5005;

    const MAX_SITE_ID_LEN: u64 = 64;
    const MAX_BLOB_ID_LEN: u64 = 128;
    const MAX_U64_U128: u128 = 18_446_744_073_709_551_615;

    const TIER_BRONZE: u8 = 0;
    const TIER_SILVER: u8 = 1;
    const TIER_GOLD: u8 = 2;
    const TIER_GLACIER: u8 = 3;

    /// Verified benchmark metadata: 65,000 L/day across 6 solar facilities.
    /// Conversion used for on-chain stewardship receipts: 1 SUI (~$2 est.) ≈ 850 L clean water.
    const LITERS_PER_SUI: u64 = 850;
    const MIST_PER_SUI: u128 = 1_000_000_000;

    public struct WaterRegistry has key {
        id: UID,
        total_donations_mist: u128,
        total_liters_funded: u128,
        total_donors: u64,
        daily_solar_benchmark_liters: u64,
    }

    public struct WaterStewardBadge has key, store {
        id: UID,
        donor: address,
        total_donated_mist: u64,
        total_liters_funded: u64,
        tier: u8,
        primary_site_id: String,
        certificate_blob_id: Option<String>,
        donation_count: u64,
    }

    public struct WaterDonated has copy, drop {
        donor: address,
        treasury: address,
        amount_mist: u64,
        liters_funded: u64,
        new_tier: u8,
        site_id: String,
    }

    public struct MultiCoinWaterDonated<phantom T> has copy, drop {
        donor: address,
        treasury: address,
        amount_raw: u64,
        estimated_liters: u64,
        site_id: String,
    }

    fun init(ctx: &mut TxContext) {
        transfer::share_object(WaterRegistry {
            id: object::new(ctx),
            total_donations_mist: 0,
            total_liters_funded: 0,
            total_donors: 0,
            daily_solar_benchmark_liters: 65_000,
        });
    }

    public fun compute_liters(amount_mist: u64): u64 {
        (((amount_mist as u128) * (LITERS_PER_SUI as u128)) / MIST_PER_SUI) as u64
    }

    public fun compute_tier(total_mist: u64): u8 {
        let sui_units = total_mist / 1_000_000_000;
        if (sui_units >= 500) {
            TIER_GLACIER
        } else if (sui_units >= 100) {
            TIER_GOLD
        } else if (sui_units >= 25) {
            TIER_SILVER
        } else {
            TIER_BRONZE
        }
    }

    fun assert_safe_id(value: &String, max_len: u64) {
        let bytes = value.as_bytes();
        let len = vector::length(bytes);
        assert!(len > 0 && len <= max_len, E_INVALID_METADATA);
        let mut i = 0;
        while (i < len) {
            let b = *vector::borrow(bytes, i);
            assert!(b > 32 && b != 47 && b != 92 && b != 63 && b != 35, E_INVALID_METADATA);
            i = i + 1;
        };
    }

    public fun donate_and_mint_badge(
        cfg: &ProtocolConfig,
        registry: &mut WaterRegistry,
        payment: Coin<SUI>,
        site_id: String,
        ctx: &mut TxContext,
    ): WaterStewardBadge {
        config::assert_operational(cfg, 1);
        assert_safe_id(&site_id, MAX_SITE_ID_LEN);
        let amount = coin::value(&payment);
        assert!(amount > 0, E_ZERO_DONATION);

        let treasury = config::treasury_address(cfg);
        let donor = tx_context::sender(ctx);
        transfer::public_transfer(payment, treasury);

        let liters = compute_liters(amount);
        let tier = compute_tier(amount);
        registry.total_donations_mist = registry.total_donations_mist + (amount as u128);
        registry.total_liters_funded = registry.total_liters_funded + (liters as u128);
        registry.total_donors = registry.total_donors + 1;

        event::emit(WaterDonated {
            donor,
            treasury,
            amount_mist: amount,
            liters_funded: liters,
            new_tier: tier,
            site_id,
        });

        WaterStewardBadge {
            id: object::new(ctx),
            donor,
            total_donated_mist: amount,
            total_liters_funded: liters,
            tier,
            primary_site_id: site_id,
            certificate_blob_id: option::none(),
            donation_count: 1,
        }
    }

    public fun donate_upgrade_badge(
        cfg: &ProtocolConfig,
        registry: &mut WaterRegistry,
        badge: &mut WaterStewardBadge,
        payment: Coin<SUI>,
        site_id: String,
        ctx: &TxContext,
    ) {
        config::assert_operational(cfg, 1);
        assert_safe_id(&site_id, MAX_SITE_ID_LEN);
        let amount = coin::value(&payment);
        assert!(amount > 0, E_ZERO_DONATION);
        let treasury = config::treasury_address(cfg);
        transfer::public_transfer(payment, treasury);

        let liters = compute_liters(amount);
        let next_donated = (badge.total_donated_mist as u128) + (amount as u128);
        let next_liters = (badge.total_liters_funded as u128) + (liters as u128);
        assert!(next_donated <= MAX_U64_U128 && next_liters <= MAX_U64_U128, E_OVERFLOW);
        badge.total_donated_mist = next_donated as u64;
        badge.total_liters_funded = next_liters as u64;
        badge.donation_count = badge.donation_count + 1;
        badge.tier = compute_tier(badge.total_donated_mist);
        registry.total_donations_mist = registry.total_donations_mist + (amount as u128);
        registry.total_liters_funded = registry.total_liters_funded + (liters as u128);

        event::emit(WaterDonated {
            donor: tx_context::sender(ctx),
            treasury,
            amount_mist: amount,
            liters_funded: liters,
            new_tier: badge.tier,
            site_id,
        });
    }

    public fun bind_certificate_blob(
        badge: &mut WaterStewardBadge,
        blob_id: String,
        ctx: &TxContext,
    ) {
        assert!(tx_context::sender(ctx) == badge.donor, E_NOT_BADGE_OWNER);
        assert_safe_id(&blob_id, MAX_BLOB_ID_LEN);
        badge.certificate_blob_id = option::some(blob_id);
    }

    /// Permissionless direct donation in any Sui coin (`SUI`, `LOFI`, `USDC`, etc.)
    /// transferred atomically to the Lofi Foundation treasury with verifiable event emission.
    public fun donate_coin_direct<T>(
        cfg: &ProtocolConfig,
        registry: &mut WaterRegistry,
        payment: Coin<T>,
        estimated_liters: u64,
        site_id: String,
        ctx: &TxContext,
    ) {
        config::assert_operational(cfg, 1);
        assert_safe_id(&site_id, MAX_SITE_ID_LEN);
        let amount_raw = coin::value(&payment);
        assert!(amount_raw > 0, E_ZERO_DONATION);
        let treasury = config::treasury_address(cfg);
        let donor = tx_context::sender(ctx);
        transfer::public_transfer(payment, treasury);
        // Do NOT trust caller-supplied `estimated_liters` for global verified impact counters!
        // Emit the claimed estimate inside the event for off-chain oracle verification instead.
        registry.total_donors = registry.total_donors + 1;
        event::emit(MultiCoinWaterDonated<T> {
            donor,
            treasury,
            amount_raw,
            estimated_liters,
            site_id,
        });
    }

    public fun badge_tier(badge: &WaterStewardBadge): u8 { badge.tier }
    public fun badge_liters(badge: &WaterStewardBadge): u64 { badge.total_liters_funded }
    public fun total_liters(reg: &WaterRegistry): u128 { reg.total_liters_funded }

    #[test_only]
    public fun init_for_testing(ctx: &mut TxContext) {
        init(ctx);
    }
}
