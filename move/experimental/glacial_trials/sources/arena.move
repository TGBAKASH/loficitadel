/// Trustless Blake2b-256 Commit-Reveal 1v1 Elemental Yeti Duel Escrow with 180s timeout safety.
module glacial_trials::arena {
    use std::string::String;
    use sui::balance::{Self, Balance};
    use sui::clock::{Self, Clock};
    use sui::coin::{Self, Coin};
    use sui::event;
    use sui::hash::blake2b256;
    use sui::sui::SUI;

    use citadel_core::config::{Self, ProtocolConfig};

    const E_SELF_MATCH: u64 = 6001;
    const E_BAD_PREIMAGE: u64 = 6002;
    const E_TIMEOUT_NOT_REACHED: u64 = 6003;
    const E_INVALID_STANCE: u64 = 6004;
    const E_WRONG_STATE: u64 = 6005;
    const E_STAKE_MISMATCH: u64 = 6006;
    const E_NOT_PARTICIPANT: u64 = 6007;
    const E_ZERO_STAKE: u64 = 6008;
    const E_ALREADY_REVEALED: u64 = 6009;
    const E_INVALID_BLOB_ID: u64 = 6010;

    const MAX_BLOB_ID_LEN: u64 = 128;

    const STANCE_CRYO: u8 = 0;
    const STANCE_GALE: u8 = 1;
    const STANCE_TECTONIC: u8 = 2;
    const STANCE_AURORA: u8 = 3;

    const STATE_OPEN: u8 = 0;
    const STATE_REVEALING: u8 = 1;
    const STATE_SETTLED: u8 = 2;

    const REVEAL_WINDOW_MS: u64 = 180_000;

    public struct TrialMatch has key {
        id: UID,
        creator: address,
        challenger: Option<address>,
        stake_amount: u64,
        pot: Balance<SUI>,
        creator_commit: vector<u8>,
        challenger_commit: Option<vector<u8>>,
        creator_stance: Option<u8>,
        challenger_stance: Option<u8>,
        state: u8,
        reveal_deadline_ms: u64,
        winner: Option<address>,
        walrus_replay_blob_id: Option<String>,
    }

    public struct TrialEvent has copy, drop {
        trial_id: ID,
        event_kind: u8,
        actor: address,
        winner: Option<address>,
    }

    public fun make_commitment(stance: u8, salt: vector<u8>): vector<u8> {
        assert!(stance <= STANCE_AURORA, E_INVALID_STANCE);
        let mut preimage = vector[stance];
        vector::append(&mut preimage, salt);
        blake2b256(&preimage)
    }

    /// Elemental advantage matrix:
    /// Cryo beats Gale & Tectonic; Gale beats Tectonic; Tectonic beats Aurora; Aurora beats Cryo & Gale.
    /// Returns 0 = draw, 1 = stance_a wins, 2 = stance_b wins.
    public fun resolve_stances(a: u8, b: u8): u8 {
        if (a == b) return 0;
        if (a == STANCE_CRYO && (b == STANCE_GALE || b == STANCE_TECTONIC)) return 1;
        if (a == STANCE_GALE && b == STANCE_TECTONIC) return 1;
        if (a == STANCE_TECTONIC && b == STANCE_AURORA) return 1;
        if (a == STANCE_AURORA && (b == STANCE_CRYO || b == STANCE_GALE)) return 1;
        2
    }

    public fun create_trial(
        cfg: &ProtocolConfig,
        stake: Coin<SUI>,
        commitment: vector<u8>,
        ctx: &mut TxContext,
    ) {
        config::assert_operational(cfg, 1);
        assert!(vector::length(&commitment) == 32, E_BAD_PREIMAGE);
        let amount = coin::value(&stake);
        assert!(amount > 0, E_ZERO_STAKE);
        let creator = tx_context::sender(ctx);
        let trial = TrialMatch {
            id: object::new(ctx),
            creator,
            challenger: option::none(),
            stake_amount: amount,
            pot: coin::into_balance(stake),
            creator_commit: commitment,
            challenger_commit: option::none(),
            creator_stance: option::none(),
            challenger_stance: option::none(),
            state: STATE_OPEN,
            reveal_deadline_ms: 0,
            winner: option::none(),
            walrus_replay_blob_id: option::none(),
        };
        event::emit(TrialEvent { trial_id: object::id(&trial), event_kind: 0, actor: creator, winner: option::none() });
        transfer::share_object(trial);
    }

    public fun join_trial(
        cfg: &ProtocolConfig,
        trial: &mut TrialMatch,
        stake: Coin<SUI>,
        commitment: vector<u8>,
        clock: &Clock,
        ctx: &TxContext,
    ) {
        config::assert_operational(cfg, 1);
        assert!(trial.state == STATE_OPEN, E_WRONG_STATE);
        let challenger = tx_context::sender(ctx);
        assert!(challenger != trial.creator, E_SELF_MATCH);
        assert!(coin::value(&stake) == trial.stake_amount, E_STAKE_MISMATCH);
        assert!(vector::length(&commitment) == 32, E_BAD_PREIMAGE);

        balance::join(&mut trial.pot, coin::into_balance(stake));
        trial.challenger = option::some(challenger);
        trial.challenger_commit = option::some(commitment);
        trial.state = STATE_REVEALING;
        trial.reveal_deadline_ms = clock::timestamp_ms(clock) + REVEAL_WINDOW_MS;

        event::emit(TrialEvent { trial_id: object::id(trial), event_kind: 1, actor: challenger, winner: option::none() });
    }

    public fun reveal_stance(
        trial: &mut TrialMatch,
        stance: u8,
        salt: vector<u8>,
        ctx: &mut TxContext,
    ) {
        assert!(trial.state == STATE_REVEALING, E_WRONG_STATE);
        assert!(stance <= STANCE_AURORA, E_INVALID_STANCE);
        let sender = tx_context::sender(ctx);
        let digest = make_commitment(stance, salt);

        if (sender == trial.creator) {
            assert!(option::is_none(&trial.creator_stance), E_ALREADY_REVEALED);
            assert!(digest == trial.creator_commit, E_BAD_PREIMAGE);
            trial.creator_stance = option::some(stance);
        } else if (option::is_some(&trial.challenger) && sender == *option::borrow(&trial.challenger)) {
            assert!(option::is_none(&trial.challenger_stance), E_ALREADY_REVEALED);
            assert!(digest == *option::borrow(&trial.challenger_commit), E_BAD_PREIMAGE);
            trial.challenger_stance = option::some(stance);
        } else {
            abort E_NOT_PARTICIPANT
        };

        if (option::is_some(&trial.creator_stance) && option::is_some(&trial.challenger_stance)) {
            let a = *option::borrow(&trial.creator_stance);
            let b = *option::borrow(&trial.challenger_stance);
            let res = resolve_stances(a, b);
            let challenger_addr = *option::borrow(&trial.challenger);
            trial.state = STATE_SETTLED;

            if (res == 0) {
                let half = balance::value(&trial.pot) / 2;
                let refund_a = coin::from_balance(balance::split(&mut trial.pot, half), ctx);
                let refund_b = coin::from_balance(balance::withdraw_all(&mut trial.pot), ctx);
                transfer::public_transfer(refund_a, trial.creator);
                transfer::public_transfer(refund_b, challenger_addr);
                event::emit(TrialEvent { trial_id: object::id(trial), event_kind: 2, actor: sender, winner: option::none() });
            } else {
                let winner_addr = if (res == 1) { trial.creator } else { challenger_addr };
                trial.winner = option::some(winner_addr);
                let payout = coin::from_balance(balance::withdraw_all(&mut trial.pot), ctx);
                transfer::public_transfer(payout, winner_addr);
                event::emit(TrialEvent { trial_id: object::id(trial), event_kind: 2, actor: sender, winner: option::some(winner_addr) });
            };
        };
    }

    public fun claim_reveal_timeout(
        trial: &mut TrialMatch,
        clock: &Clock,
        ctx: &mut TxContext,
    ) {
        assert!(trial.state == STATE_REVEALING, E_WRONG_STATE);
        assert!(clock::timestamp_ms(clock) >= trial.reveal_deadline_ms, E_TIMEOUT_NOT_REACHED);
        let c_rev = option::is_some(&trial.creator_stance);
        let ch_rev = option::is_some(&trial.challenger_stance);
        let challenger_addr = *option::borrow(&trial.challenger);
        trial.state = STATE_SETTLED;

        if (c_rev && !ch_rev) {
            trial.winner = option::some(trial.creator);
            transfer::public_transfer(coin::from_balance(balance::withdraw_all(&mut trial.pot), ctx), trial.creator);
        } else if (!c_rev && ch_rev) {
            trial.winner = option::some(challenger_addr);
            transfer::public_transfer(coin::from_balance(balance::withdraw_all(&mut trial.pot), ctx), challenger_addr);
        } else {
            let half = balance::value(&trial.pot) / 2;
            transfer::public_transfer(coin::from_balance(balance::split(&mut trial.pot, half), ctx), trial.creator);
            transfer::public_transfer(coin::from_balance(balance::withdraw_all(&mut trial.pot), ctx), challenger_addr);
        };
    }

    public fun bind_replay_blob(trial: &mut TrialMatch, blob_id: String, ctx: &TxContext) {
        assert!(trial.state == STATE_SETTLED, E_WRONG_STATE);
        let sender = tx_context::sender(ctx);
        let is_ch = option::is_some(&trial.challenger) && sender == *option::borrow(&trial.challenger);
        assert!(sender == trial.creator || is_ch, E_NOT_PARTICIPANT);
        let bytes = blob_id.as_bytes();
        let len = vector::length(bytes);
        assert!(len > 0 && len <= MAX_BLOB_ID_LEN, E_INVALID_BLOB_ID);
        let mut i = 0;
        while (i < len) {
            let b = *vector::borrow(bytes, i);
            assert!(b > 32 && b != 47 && b != 92 && b != 63 && b != 35, E_INVALID_BLOB_ID);
            i = i + 1;
        };
        trial.walrus_replay_blob_id = option::some(blob_id);
    }

    public fun winner(trial: &TrialMatch): Option<address> { trial.winner }
    public fun state(trial: &TrialMatch): u8 { trial.state }
}
