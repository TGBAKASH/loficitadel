import { describe, expect, it } from 'vitest';
import {
  buildRouteUrl,
  parseRouteFromLocation,
} from '../../apps/web/src/lib/router';

describe('Glacier SPA history router', () => {
  it('builds and parses real URLs for Home, Check, Rent, Markets, and secondary views', () => {
    expect(buildRouteUrl({ district: 'sanctuary' })).toBe('/');
    expect(buildRouteUrl({ district: 'shield', shieldTab: 'deep', query: 'BLUB', network: 'mainnet' })).toBe(
      '/check?q=BLUB&net=mainnet',
    );
    expect(buildRouteUrl({ district: 'shield', shieldTab: 'cleaner', address: '0xabc' })).toBe(
      '/rent?addr=0xabc',
    );
    expect(buildRouteUrl({ district: 'deepbook', pool: 'SUI_USDC' })).toBe('/markets?pair=SUI_USDC');
    expect(buildRouteUrl({ district: 'squad' })).toBe('/squad');
    expect(buildRouteUrl({ district: 'squad', squadSubTab: 'tribunal' })).toBe('/tribunal');
    expect(parseRouteFromLocation('/tribunal', '')).toMatchObject({
      district: 'squad',
      squadSubTab: 'tribunal',
    });

    expect(parseRouteFromLocation('/check', '?q=DEEP&net=mainnet')).toMatchObject({
      district: 'shield',
      shieldTab: 'deep',
      query: 'DEEP',
      network: 'mainnet',
    });
    expect(parseRouteFromLocation('/', '?scan=LOFI')).toMatchObject({
      district: 'shield',
      shieldTab: 'deep',
      query: 'LOFI',
    });
    expect(parseRouteFromLocation('/rent', '?addr=0xb1a9')).toMatchObject({
      district: 'shield',
      shieldTab: 'cleaner',
      address: '0xb1a9',
    });
    expect(parseRouteFromLocation('/markets', '?pair=WAL_USDC')).toMatchObject({
      district: 'deepbook',
      pool: 'WAL_USDC',
    });
  });
});
