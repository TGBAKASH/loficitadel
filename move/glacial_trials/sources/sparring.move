/// On-chain AI sparring proof trophies powered by sui::random.
module glacial_trials::sparring {
    use std::string::String;
    use sui::random::{Self, Random};

    use glacial_trials::arena;

    public struct SparringTrophy has key, store {
        id: UID,
        player: address,
        player_stance: u8,
        ai_stance: u8,
        outcome: u8,
        walrus_replay_blob_id: String,
    }

    entry fun spar_and_mint_trophy(
        r: &Random,
        player_stance: u8,
        walrus_replay_blob_id: String,
        ctx: &mut TxContext,
    ) {
        let mut gen = random::new_generator(r, ctx);
        let ai_stance = random::generate_u8_in_range(&mut gen, 0, 3);
        let outcome = arena::resolve_stances(player_stance, ai_stance);
        let player = tx_context::sender(ctx);
        transfer::public_transfer(
            SparringTrophy {
                id: object::new(ctx),
                player,
                player_stance,
                ai_stance,
                outcome,
                walrus_replay_blob_id,
            },
            player,
        );
    }
}
