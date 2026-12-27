/// Non-custodial DCA & Limit-Order Intent Escrow with cancel, expiry refund, and pause safety.
module deepbook_forge::intent_vault {
    use sui::clock::{Self, Clock};
    use sui::coin::{Self, Coin};
    use sui::event;

    use citadel_core::config::{Self, ProtocolConfig};

    const E_INTENT_EXPIRED: u64 = 4003;
    const E_NOT_OWNER: u64 = 4005;
    const E_NOT_EXPIRED: u64 = 4006;
    const E_INVALID_PARAMS: u64 = 4007;

    public struct SwapIntent<phantom T> has key, store {
        id: UID,
        owner: address,
        escrowed: Coin<T>,
        target_price_scaled: u64,
        max_slippage_bps: u64,
        water_split_bps: u64,
        expiry_ms: u64,
    }

    public struct IntentCreated has copy, drop {
        intent_id: ID,
        owner: address,
        amount: u64,
        expiry_ms: u64,
    }

    public struct IntentCancelled has copy, drop {
        intent_id: ID,
        owner: address,
    }

    public fun create_intent<T>(
        cfg: &ProtocolConfig,
        escrowed: Coin<T>,
        target_price_scaled: u64,
        max_slippage_bps: u64,
        water_split_bps: u64,
        expiry_ms: u64,
        clock: &Clock,
        ctx: &mut TxContext,
    ): SwapIntent<T> {
        config::assert_operational(cfg, 1);
        assert!(expiry_ms > clock::timestamp_ms(clock), E_INTENT_EXPIRED);
        let owner = tx_context::sender(ctx);
        let amount = coin::value(&escrowed);
        assert!(
            amount > 0
                && target_price_scaled > 0
                && max_slippage_bps > 0
                && max_slippage_bps <= 500
                && water_split_bps >= 100
                && water_split_bps <= 500,
            E_INVALID_PARAMS,
        );
        let intent = SwapIntent {
            id: object::new(ctx),
            owner,
            escrowed,
            target_price_scaled,
            max_slippage_bps,
            water_split_bps,
            expiry_ms,
        };
        event::emit(IntentCreated {
            intent_id: object::id(&intent),
            owner,
            amount,
            expiry_ms,
        });
        intent
    }

    public fun cancel_intent<T>(intent: SwapIntent<T>, ctx: &TxContext): Coin<T> {
        assert!(tx_context::sender(ctx) == intent.owner, E_NOT_OWNER);
        let SwapIntent { id, owner, escrowed, target_price_scaled: _, max_slippage_bps: _, water_split_bps: _, expiry_ms: _ } = intent;
        event::emit(IntentCancelled { intent_id: object::uid_to_inner(&id), owner });
        object::delete(id);
        escrowed
    }

    public(package) fun reclaim_expired<T>(intent: SwapIntent<T>, clock: &Clock): (address, Coin<T>) {
        assert!(clock::timestamp_ms(clock) >= intent.expiry_ms, E_NOT_EXPIRED);
        let SwapIntent { id, owner, escrowed, target_price_scaled: _, max_slippage_bps: _, water_split_bps: _, expiry_ms: _ } = intent;
        object::delete(id);
        (owner, escrowed)
    }

    /// Safe entry wrapper returning expired escrowed funds directly to the original owner.
    public fun reclaim_expired_to_owner<T>(intent: SwapIntent<T>, clock: &Clock) {
        let (owner, escrowed) = reclaim_expired(intent, clock);
        transfer::public_transfer(escrowed, owner);
    }
}
