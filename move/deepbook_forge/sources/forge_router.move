/// Atomic Dust-to-$LOFI Forge impact splitter pushing 1%-5% cleanly to Lofi Foundation.
module deepbook_forge::forge_router {
    use sui::coin::{Self, Coin};
    use sui::event;

    use citadel_core::config::{Self, ProtocolConfig};

    const E_SPLIT_OUT_OF_RANGE: u64 = 4001;
    const E_SLIPPAGE_EXCEEDED: u64 = 4002;
    const E_ZERO_INPUT: u64 = 4004;

    const MIN_SPLIT_BPS: u64 = 100;
    const MAX_SPLIT_BPS: u64 = 500;
    const BPS_DENOM: u128 = 10_000;

    public struct ForgeRegistry has key {
        id: UID,
        total_forges: u64,
        total_impact_raw: u128,
        total_routed_raw: u128,
    }

    public struct ForgeReceipt has key, store {
        id: UID,
        user: address,
        gross_input: u64,
        impact_split_bps: u64,
        impact_amount: u64,
        routed_amount: u64,
        coins_merged: u64,
        timestamp_ms: u64,
    }

    public struct ImpactSplitExecuted has copy, drop {
        user: address,
        treasury: address,
        gross_input: u64,
        impact_amount: u64,
        routed_amount: u64,
        split_bps: u64,
    }

    fun init(ctx: &mut TxContext) {
        transfer::share_object(ForgeRegistry {
            id: object::new(ctx),
            total_forges: 0,
            total_impact_raw: 0,
            total_routed_raw: 0,
        });
    }

    /// Computes exact overflow-safe (impact_amount, routed_amount) using u128 intermediates.
    /// Uses ceiling rounding on the charity split so dust trades cannot evade the impact fee.
    public fun compute_split_amounts(gross: u64, split_bps: u64): (u64, u64) {
        assert!(gross > 0, E_ZERO_INPUT);
        assert!(split_bps >= MIN_SPLIT_BPS && split_bps <= MAX_SPLIT_BPS, E_SPLIT_OUT_OF_RANGE);
        let gross_u128 = gross as u128;
        let impact_u128 = ((gross_u128 * (split_bps as u128)) + BPS_DENOM - 1) / BPS_DENOM;
        let impact = if (impact_u128 > gross_u128) { gross } else { impact_u128 as u64 };
        let routed = gross - impact;
        (impact, routed)
    }

    /// Splits 1%-5% directly to the verified Lofi Foundation treasury and returns remainder for swap.
    public fun split_and_route_impact<T>(
        cfg: &ProtocolConfig,
        registry: &mut ForgeRegistry,
        mut input_coin: Coin<T>,
        split_bps: u64,
        min_routed_floor: u64,
        coins_merged: u64,
        timestamp_ms: u64,
        ctx: &mut TxContext,
    ): (Coin<T>, ForgeReceipt) {
        config::assert_operational(cfg, 1);
        let gross = coin::value(&input_coin);
        let (impact_amt, routed_amt) = compute_split_amounts(gross, split_bps);
        assert!(routed_amt >= min_routed_floor, E_SLIPPAGE_EXCEEDED);

        let treasury = config::treasury_address(cfg);
        if (impact_amt > 0) {
            let donation_coin = coin::split(&mut input_coin, impact_amt, ctx);
            transfer::public_transfer(donation_coin, treasury);
        };

        registry.total_forges = registry.total_forges + 1;
        registry.total_impact_raw = registry.total_impact_raw + (impact_amt as u128);
        registry.total_routed_raw = registry.total_routed_raw + (routed_amt as u128);

        let user = tx_context::sender(ctx);
        event::emit(ImpactSplitExecuted {
            user,
            treasury,
            gross_input: gross,
            impact_amount: impact_amt,
            routed_amount: routed_amt,
            split_bps,
        });

        let receipt = ForgeReceipt {
            id: object::new(ctx),
            user,
            gross_input: gross,
            impact_split_bps: split_bps,
            impact_amount: impact_amt,
            routed_amount: routed_amt,
            coins_merged,
            timestamp_ms,
        };
        (input_coin, receipt)
    }

    public fun total_forges(reg: &ForgeRegistry): u64 { reg.total_forges }
    public fun total_impact_raw(reg: &ForgeRegistry): u128 { reg.total_impact_raw }

    #[test_only]
    public fun init_for_testing(ctx: &mut TxContext) {
        init(ctx);
    }
}
