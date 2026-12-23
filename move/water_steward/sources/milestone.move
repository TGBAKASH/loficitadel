/// Facility milestone registry for verified clean-water wells across 5 countries.
module water_steward::milestone {
    use std::string::String;
    use sui::event;
    use sui::table::{Self, Table};

    use citadel_core::config::AdminCap;

    const E_SITE_NOT_FOUND: u64 = 5002;
    const E_INVALID_SITE_DATA: u64 = 5003;

    public struct SiteRecord has store, copy, drop {
        country: String,
        daily_liters_capacity: u64,
        residents_served: u64,
        solar_powered: bool,
        verified_funding_usd: u64,
    }

    public struct FacilityDirectory has key {
        id: UID,
        sites: Table<String, SiteRecord>,
        site_count: u64,
    }

    public struct SiteUpserted has copy, drop {
        site_id: String,
        country: String,
        daily_liters_capacity: u64,
        residents_served: u64,
        solar_powered: bool,
        verified_funding_usd: u64,
        is_new: bool,
    }

    fun init(ctx: &mut TxContext) {
        transfer::share_object(FacilityDirectory {
            id: object::new(ctx),
            sites: table::new(ctx),
            site_count: 0,
        });
    }

    #[test_only]
    public fun init_for_testing(ctx: &mut TxContext) {
        init(ctx);
    }

    public fun upsert_site(
        _admin: &AdminCap,
        dir: &mut FacilityDirectory,
        site_id: String,
        country: String,
        daily_liters_capacity: u64,
        residents_served: u64,
        solar_powered: bool,
        verified_funding_usd: u64,
    ) {
        assert!(site_id.length() > 0 && site_id.length() <= 64, E_INVALID_SITE_DATA);
        assert!(country.length() > 0 && country.length() <= 64, E_INVALID_SITE_DATA);
        assert!(daily_liters_capacity > 0, E_INVALID_SITE_DATA);

        let rec = SiteRecord {
            country,
            daily_liters_capacity,
            residents_served,
            solar_powered,
            verified_funding_usd,
        };
        let is_new = !table::contains(&dir.sites, site_id);
        if (is_new) {
            table::add(&mut dir.sites, site_id, rec);
            dir.site_count = dir.site_count + 1;
        } else {
            let slot = table::borrow_mut(&mut dir.sites, site_id);
            *slot = rec;
        };
        event::emit(SiteUpserted {
            site_id,
            country,
            daily_liters_capacity,
            residents_served,
            solar_powered,
            verified_funding_usd,
            is_new,
        });
    }

    public fun get_daily_capacity(dir: &FacilityDirectory, site_id: String): u64 {
        assert!(table::contains(&dir.sites, site_id), E_SITE_NOT_FOUND);
        table::borrow(&dir.sites, site_id).daily_liters_capacity
    }

    public fun site_count(dir: &FacilityDirectory): u64 { dir.site_count }
}
