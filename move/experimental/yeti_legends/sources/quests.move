/// One-time quest completion receipts and XP reward claims for YetiPass holders.
module yeti_legends::quests {
    use sui::clock::Clock;
    use sui::event;
    use sui::table::{Self, Table};

    use citadel_core::config::{Self, ProtocolConfig};
    use yeti_legends::yeti_pass::{Self, LegendsRegistry, XpAdminCap, YetiPass};

    const E_QUEST_ALREADY_CLAIMED: u64 = 3002;
    const E_QUEST_NOT_FOUND: u64 = 3007;

    public struct QuestBook has key {
        id: UID,
        rewards: Table<vector<u8>, u64>,
        categories: Table<vector<u8>, u8>,
        claimed_receipts: Table<vector<u8>, bool>,
    }

    public struct QuestClaimed has copy, drop {
        pass_id: ID,
        quest_key: vector<u8>,
        xp_reward: u64,
    }

    fun init(ctx: &mut TxContext) {
        transfer::share_object(QuestBook {
            id: object::new(ctx),
            rewards: table::new(ctx),
            categories: table::new(ctx),
            claimed_receipts: table::new(ctx),
        });
    }

    public fun register_quest(
        _admin: &XpAdminCap,
        book: &mut QuestBook,
        quest_key: vector<u8>,
        xp_reward: u64,
        category: u8,
    ) {
        if (table::contains(&book.rewards, quest_key)) {
            let entry = table::borrow_mut(&mut book.rewards, quest_key);
            *entry = xp_reward;
        } else {
            table::add(&mut book.rewards, quest_key, xp_reward);
            table::add(&mut book.categories, quest_key, category);
        };
    }

    public fun claim_quest(
        cfg: &ProtocolConfig,
        registry: &LegendsRegistry,
        book: &mut QuestBook,
        pass: &mut YetiPass,
        quest_key: vector<u8>,
        clock: &Clock,
    ) {
        config::assert_not_paused(cfg);
        assert!(table::contains(&book.rewards, quest_key), E_QUEST_NOT_FOUND);

        let mut receipt = object::id_to_bytes(&object::id(pass));
        vector::append(&mut receipt, b":");
        vector::append(&mut receipt, quest_key);
        assert!(!table::contains(&book.claimed_receipts, receipt), E_QUEST_ALREADY_CLAIMED);

        table::add(&mut book.claimed_receipts, receipt, true);
        let reward = *table::borrow(&book.rewards, quest_key);
        let category = *table::borrow(&book.categories, quest_key);
        yeti_pass::apply_xp_internal(pass, yeti_pass::current_season(registry), reward, category, clock);

        event::emit(QuestClaimed {
            pass_id: object::id(pass),
            quest_key,
            xp_reward: reward,
        });
    }

    #[test_only]
    public fun init_for_testing(ctx: &mut TxContext) {
        init(ctx);
    }
}
