import type { CitadelDistrictId } from '@lofi-citadel/shared-types';

/**
 * Lightweight SPA History Router for Glacier (`router.ts`).
 *
 * Keeps real browser URLs synced with `window.history.pushState` + `popstate`
 * so Chrome Back (`←`), Forward (`→`), bookmarks, and direct shared links all
 * work seamlessly on Cloudflare Workers (`single-page-application` fallback).
 */

export interface RouteTarget {
  readonly district: CitadelDistrictId;
  readonly shieldTab?: 'deep' | 'cleaner' | 'firewall';
  readonly squadSubTab?: 'chamber' | 'tribunal';
  readonly query?: string;
  readonly network?: 'mainnet' | 'testnet';
  readonly address?: string;
  readonly pool?: string;
  readonly swapCoinType?: string;
  readonly cardTarget?: string;
}

export interface ParsedRoute extends RouteTarget {
  readonly pathname: string;
}

const PATH_BY_DISTRICT: Partial<Record<CitadelDistrictId, string>> = {
  sanctuary: '/',
  squad: '/squad',
  vault: '/squad',
  shield: '/check',
  deepbook: '/markets',
  walrus: '/archive',
  wellspring: '/water',
  sdk: '/sdk',
  ops: '/ops',
  info: '/info',
};

let routeDepth = 0;

export function parseRouteFromLocation(
  pathname = typeof window !== 'undefined' ? window.location.pathname : '/',
  search = typeof window !== 'undefined' ? window.location.search : '',
): ParsedRoute {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search);
  const netRaw = params.get('net');
  const network: 'mainnet' | 'testnet' | undefined =
    netRaw === 'mainnet' || netRaw === 'testnet' ? netRaw : undefined;

  // Preserve legacy `?scan=...` deep links from older shared URLs
  const legacyScan = params.get('scan')?.trim();
  if (legacyScan) {
    return {
      pathname: '/check',
      district: 'shield',
      shieldTab: 'deep',
      query: legacyScan,
      network,
    };
  }

  // Viral shareable `/card/:target` opens Verdict Card modal directly with live on-chain stats
  if (cleanPath.startsWith('/card/')) {
    let rawTarget = '';
    try {
      rawTarget = decodeURIComponent(cleanPath.slice('/card/'.length)).trim();
    } catch {
      rawTarget = '';
    }
    return {
      pathname: cleanPath,
      district: 'shield',
      shieldTab: 'deep',
      query: rawTarget || undefined,
      cardTarget: rawTarget || undefined,
      network,
    };
  }

  switch (cleanPath) {
    case '/squad':
      return { pathname: cleanPath, district: 'squad', squadSubTab: 'chamber' };
    case '/tribunal':
      return { pathname: '/tribunal', district: 'squad', squadSubTab: 'tribunal' };
    case '/runway':
    case '/vault':
      return { pathname: '/squad', district: 'squad', squadSubTab: 'chamber' };
    case '/check':
    case '/shield':
      return {
        pathname: '/check',
        district: 'shield',
        shieldTab: 'deep',
        query:
          (
            params.get('q') ??
            params.get('scan') ??
            params.get('target') ??
            params.get('addr') ??
            params.get('coin')
          )?.trim() || undefined,
        network,
      };
    case '/firewall':
      return { pathname: '/firewall', district: 'shield', shieldTab: 'firewall', network };
    case '/rent':
      return {
        pathname: '/rent',
        district: 'shield',
        shieldTab: 'cleaner',
        address: params.get('addr')?.trim() || undefined,
        network,
      };
    case '/markets':
    case '/swap':
    case '/deepbook':
      return {
        pathname: '/markets',
        district: 'deepbook',
        pool: params.get('pair')?.trim() || undefined,
        swapCoinType: params.get('to')?.trim() || undefined,
      };
    case '/archive':
    case '/walrus':
      return { pathname: '/archive', district: 'walrus' };
    case '/water':
    case '/wellspring':
      return { pathname: '/water', district: 'wellspring' };
    case '/sdk':
      return { pathname: '/sdk', district: 'sdk' };
    case '/ops':
      return { pathname: '/ops', district: 'ops' };
    case '/info':
    case '/glossary':
      return { pathname: '/info', district: 'info' };
    default:
      return { pathname: '/', district: 'sanctuary' };
  }
}

export function buildRouteUrl(target: RouteTarget): string {
  const params = new URLSearchParams();
  let path = PATH_BY_DISTRICT[target.district] ?? '/';

  if (target.district === 'squad' && target.squadSubTab === 'tribunal') {
    path = '/tribunal';
  } else if (target.district === 'shield' && target.shieldTab === 'firewall') {
    path = '/firewall';
    if (target.network) params.set('net', target.network);
  } else if (target.district === 'shield' && target.shieldTab === 'cleaner') {
    path = '/rent';
    if (target.address) params.set('addr', target.address);
    if (target.network) params.set('net', target.network);
  } else if (target.district === 'shield') {
    path = '/check';
    if (target.query) params.set('q', target.query);
    if (target.network) params.set('net', target.network);
  } else if (target.district === 'deepbook') {
    path = '/markets';
    if (target.pool) params.set('pair', target.pool);
    else if (target.swapCoinType) params.set('to', target.swapCoinType);
  }

  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

export function pushAppRoute(target: RouteTarget): void {
  if (typeof window === 'undefined') return;
  const nextUrl = buildRouteUrl(target);
  const currentUrl = `${window.location.pathname}${window.location.search}`;
  if (nextUrl === currentUrl) return;
  routeDepth += 1;
  window.history.pushState({ glacierDepth: routeDepth, ...target }, '', nextUrl);
}

export function replaceAppRoute(target: RouteTarget): void {
  if (typeof window === 'undefined') return;
  const nextUrl = buildRouteUrl(target);
  const currentUrl = `${window.location.pathname}${window.location.search}`;
  if (nextUrl === currentUrl) return;
  window.history.replaceState({ glacierDepth: routeDepth, ...target }, '', nextUrl);
}

export function canNavigateBackInApp(): boolean {
  if (typeof window === 'undefined') return false;
  const st = window.history.state as { glacierDepth?: number } | null;
  return Boolean((st?.glacierDepth ?? 0) > 0 || routeDepth > 0);
}

export function syncDepthFromPopState(state: unknown): void {
  const d = (state as { glacierDepth?: number } | null)?.glacierDepth;
  if (typeof d === 'number' && Number.isFinite(d)) routeDepth = Math.max(0, d);
}
