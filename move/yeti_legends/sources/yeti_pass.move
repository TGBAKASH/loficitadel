/// Dynamic YetiPass NFT, capped XP accrual, seasonal epochs, rank tiers, and anti-cycle referrals.
module yeti_legends::yeti_pass {
    use std::string::{Self, String};
    use sui::clock::{Self, Clock};
    use sui::display_registry::{Self, DisplayRegistry};
    use sui::event;
    use sui::package::{Self, Publisher};
    use sui::table::{Self, Table};

    use citadel_core::config::{Self, ProtocolConfig};

    const E_XP_CAP_EXCEEDED: u64 = 3001;
    const E_SELF_REFERRAL: u64 = 3003;
    const E_UNAUTHORIZED_SOURCE: u64 = 3004;
    const E_ZERO_XP: u64 = 3005;
    const E_PASS_ALREADY_REFERRED: u64 = 3006;
    const E_INVALID_METADATA: u64 = 3007;
    const E_INVALID_REFERRER: u64 = 3008;

    const MAX_BLOB_ID_LEN: u64 = 128;

    const MAX_DAILY_XP: u64 = 5_000;
    const MS_PER_DAY: u64 = 86_400_000;
    const REFERRAL_BONUS_XP: u64 = 250;

    const TIER_INITIATED: u8 = 0;
    const TIER_SCOUT: u8 = 1;
    const TIER_GUARDIAN: u8 = 2;
    const TIER_LEGEND: u8 = 3;
    const TIER_MYTHIC: u8 = 4;

    public struct YETI_PASS has drop {}

    public struct XpAdminCap has key, store {
        id: UID,
    }

    public struct LegendsRegistry has key {
        id: UID,
        current_season: u64,
        total_passes: u64,
        authorized_sources: Table<address, bool>,
        pass_owners: Table<address, ID>,
    }

    public struct YetiPass has key, store {
        id: UID,
        owner: address,
        season: u64,
        rank_tier: u8,
        total_xp: u64,
        season_xp: u64,
        last_xp_day: u64,
        daily_xp_used: u64,
        streak_days: u64,
        audits_pinned: u64,
        trials_won: u64,
        water_liters_funded: u64,
        referrer: Option<address>,
        referral_count: u64,
        metadata_blob_id: String,
    }

    public struct PassMinted has copy, drop {
        pass_id: ID,
        owner: address,
        season: u64,
        referrer: Option<address>,
    }

    public struct XpAwarded has copy, drop {
        pass_id: ID,
        amount: u64,
        total_xp: u64,
        new_tier: u8,
        category: u8,
    }

    public struct SeasonRolledOver has copy, drop {
        previous_season: u64,
        new_season: u64,
    }

    fun init(otw: YETI_PASS, ctx: &mut TxContext) {
        let sender = tx_context::sender(ctx);
        let publisher = package::claim(otw, ctx);
        transfer::public_transfer(publisher, sender);

        transfer::transfer(XpAdminCap { id: object::new(ctx) }, sender);
        transfer::share_object(LegendsRegistry {
            id: object::new(ctx),
            current_season: 1,
            total_passes: 0,
            authorized_sources: table::new(ctx),
            pass_owners: table::new(ctx),
        });
    }

    /// Registers Display V2 metadata via `sui::display_registry` (`0xd`) using the claimed `Publisher`.
    /// Returns `DisplayCap<YetiPass>` for composable PTB handling.
    public fun init_display_v2(
        registry: &mut DisplayRegistry,
        publisher: &mut Publisher,
        ctx: &mut TxContext,
    ): display_registry::DisplayCap<YetiPass> {
        let (mut disp, cap) = display_registry::new_with_publisher<YetiPass>(registry, publisher, ctx);
        display_registry::set(&mut disp, &cap, string::utf8(b"name"), string::utf8(b"LOFI CITADEL YetiPass (Tier {rank_tier})"));
        display_registry::set(&mut disp, &cap, string::utf8(b"description"), string::utf8(b"Dynamic Lofi Legends XP pass tracking audits, clean-water impact, and arena trials."));
        display_registry::set(&mut disp, &cap, string::utf8(b"image_url"), string::utf8(b"https://aggregator.walrus.space/v1/blobs/{metadata_blob_id}"));
        display_registry::set(&mut disp, &cap, string::utf8(b"project_url"), string::utf8(b"https://www.lofitheyeti.com"));
        display_registry::share(disp);
        cap
    }

    public fun authorize_source(
        _admin: &XpAdminCap,
        registry: &mut LegendsRegistry,
        source: address,
        allowed: bool,
    ) {
        if (table::contains(&registry.authorized_sources, source)) {
            let entry = table::borrow_mut(&mut registry.authorized_sources, source);
            *entry = allowed;
        } else {
            table::add(&mut registry.authorized_sources, source, allowed);
        };
    }

    public fun rollover_season(_admin: &XpAdminCap, registry: &mut LegendsRegistry) {
        let prev = registry.current_season;
        registry.current_season = prev + 1;
        event::emit(SeasonRolledOver { previous_season: prev, new_season: registry.current_season });
    }

    fun assert_safe_blob_id(blob_id: &String) {
        let bytes = blob_id.as_bytes();
        let len = vector::length(bytes);
        assert!(len > 0 && len <= MAX_BLOB_ID_LEN, E_INVALID_METADATA);
        let mut i = 0;
        while (i < len) {
            let b = *vector::borrow(bytes, i);
            assert!(b > 32 && b != 47 && b != 92 && b != 63 && b != 35, E_INVALID_METADATA);
            i = i + 1;
        };
    }

    public fun mint_pass(
        cfg: &ProtocolConfig,
        registry: &mut LegendsRegistry,
        metadata_blob_id: String,
        mut referrer: Option<address>,
        clock: &Clock,
        ctx: &mut TxContext,
    ): YetiPass {
        config::assert_operational(cfg, 1);
        assert_safe_blob_id(&metadata_blob_id);
        let sender = tx_context::sender(ctx);
        if (option::is_some(&referrer)) {
            let ref_addr = *option::borrow(&referrer);
            assert!(ref_addr != sender, E_SELF_REFERRAL);
            if (!table::contains(&registry.pass_owners, ref_addr)) {
                referrer = option::none();
            };
        };

        let today = clock::timestamp_ms(clock) / MS_PER_DAY;
        let pass = YetiPass {
            id: object::new(ctx),
            owner: sender,
            season: registry.current_season,
            rank_tier: TIER_INITIATED,
            total_xp: 0,
            season_xp: 0,
            last_xp_day: today,
            daily_xp_used: 0,
            streak_days: 1,
            audits_pinned: 0,
            trials_won: 0,
            water_liters_funded: 0,
            referrer,
            referral_count: 0,
            metadata_blob_id,
        };
        let pid = object::id(&pass);
        registry.total_passes = registry.total_passes + 1;
        if (!table::contains(&registry.pass_owners, sender)) {
            table::add(&mut registry.pass_owners, sender, pid);
        };
        event::emit(PassMinted {
            pass_id: pid,
            owner: sender,
            season: registry.current_season,
            referrer: pass.referrer,
        });
        pass
    }

    public fun set_referrer(pass: &mut YetiPass, referrer: address, ctx: &TxContext) {
        let sender = tx_context::sender(ctx);
        assert!(sender == pass.owner, E_UNAUTHORIZED_SOURCE);
        assert!(option::is_none(&pass.referrer), E_PASS_ALREADY_REFERRED);
        assert!(referrer != @0x0, E_INVALID_REFERRER);
        assert!(referrer != sender && referrer != pass.owner, E_SELF_REFERRAL);
        pass.referrer = option::some(referrer);
    }

    /// Awards XP strictly bounded by daily epoch cap from an authorized source or admin.
    public fun award_xp(
        cfg: &ProtocolConfig,
        registry: &LegendsRegistry,
        pass: &mut YetiPass,
        amount: u64,
        category: u8,
        clock: &Clock,
        ctx: &TxContext,
    ) {
        config::assert_operational(cfg, 1);
        assert!(amount > 0, E_ZERO_XP);
        let caller = tx_context::sender(ctx);
        assert!(
            table::contains(&registry.authorized_sources, caller)
                && *table::borrow(&registry.authorized_sources, caller),
            E_UNAUTHORIZED_SOURCE,
        );
        apply_xp_internal(pass, registry.current_season, amount, category, clock);
    }

    public(package) fun apply_xp_internal(
        pass: &mut YetiPass,
        current_season: u64,
        amount: u64,
        category: u8,
        clock: &Clock,
    ) {
        let today = clock::timestamp_ms(clock) / MS_PER_DAY;
        if (today > pass.last_xp_day) {
            if (today == pass.last_xp_day + 1) {
                pass.streak_days = pass.streak_days + 1;
            } else {
                pass.streak_days = 1;
            };
            pass.last_xp_day = today;
            pass.daily_xp_used = 0;
        };
        let next_daily = (pass.daily_xp_used as u128) + (amount as u128);
        assert!(next_daily <= (MAX_DAILY_XP as u128), E_XP_CAP_EXCEEDED);
        pass.daily_xp_used = next_daily as u64;

        if (pass.season < current_season) {
            pass.season = current_season;
            pass.season_xp = 0;
        };
        pass.total_xp = pass.total_xp + amount;
        pass.season_xp = pass.season_xp + amount;
        if (category == 1) pass.audits_pinned = pass.audits_pinned + 1;
        if (category == 2) pass.trials_won = pass.trials_won + 1;
        pass.rank_tier = compute_tier(pass.total_xp);

        event::emit(XpAwarded {
            pass_id: object::id(pass),
            amount,
            total_xp: pass.total_xp,
            new_tier: pass.rank_tier,
            category,
        });
    }

    public fun record_referral_bonus(
        pass: &mut YetiPass,
        registry: &LegendsRegistry,
        clock: &Clock,
        ctx: &TxContext,
    ) {
        let caller = tx_context::sender(ctx);
        assert!(
            table::contains(&registry.authorized_sources, caller)
                && *table::borrow(&registry.authorized_sources, caller),
            E_UNAUTHORIZED_SOURCE,
        );
        pass.referral_count = pass.referral_count + 1;
        apply_xp_internal(pass, registry.current_season, REFERRAL_BONUS_XP, 4, clock);
    }

    public fun update_metadata_blob(pass: &mut YetiPass, new_blob_id: String, ctx: &TxContext) {
        assert!(tx_context::sender(ctx) == pass.owner, E_UNAUTHORIZED_SOURCE);
        assert_safe_blob_id(&new_blob_id);
        pass.metadata_blob_id = new_blob_id;
    }

    public fun compute_tier(total_xp: u64): u8 {
        if (total_xp >= 25_000) {
            TIER_MYTHIC
        } else if (total_xp >= 10_000) {
            TIER_LEGEND
        } else if (total_xp >= 3_500) {
            TIER_GUARDIAN
        } else if (total_xp >= 1_000) {
            TIER_SCOUT
        } else {
            TIER_INITIATED
        }
    }

    public fun total_xp(pass: &YetiPass): u64 { pass.total_xp }
    public fun season_xp(pass: &YetiPass): u64 { pass.season_xp }
    public fun rank_tier(pass: &YetiPass): u8 { pass.rank_tier }
    public fun streak_days(pass: &YetiPass): u64 { pass.streak_days }
    public fun referral_count(pass: &YetiPass): u64 { pass.referral_count }
    public fun current_season(reg: &LegendsRegistry): u64 { reg.current_season }
    public fun total_passes(reg: &LegendsRegistry): u64 { reg.total_passes }

    #[test_only]
    public fun init_for_testing(ctx: &mut TxContext) {
        let sender = tx_context::sender(ctx);
        transfer::transfer(XpAdminCap { id: object::new(ctx) }, sender);
        transfer::share_object(LegendsRegistry {
            id: object::new(ctx),
            current_season: 1,
            total_passes: 0,
            authorized_sources: table::new(ctx),
            pass_owners: table::new(ctx),
        });
    }
}
