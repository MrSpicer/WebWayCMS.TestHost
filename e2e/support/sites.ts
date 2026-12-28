import { request as playwrightRequest, type APIRequestContext } from '@playwright/test';

/** The stack's hosts (docker-compose.yml), each at its own port. */
export const WEB = process.env.BASE_URL ?? 'http://localhost:45847';
export const RENDERING = process.env.RENDERING_URL ?? 'http://localhost:45854';
export const MINIMAL = process.env.MINIMAL_URL ?? 'http://localhost:45856';
export const ISOLATED = process.env.ISOLATED_URL ?? 'http://localhost:45857';
export const KERNEL = process.env.KERNEL_URL ?? 'http://localhost:45855';

export const DEFAULT_TENANT = '10000000-0000-4000-8000-000000000001';
export const BUSINESS_TENANT = '7e4a0000-0000-4000-8000-000000000002';

export type SiteKey = 'magazine' | 'shop' | 'corporate' | 'campaign';

export interface SiteInfo {
  key: SiteKey;
  id: string;
  name: string;
  tenant: string;
  publicHost: string;
  /** The host name the admin answers on; the public one where the site doesn't split them. */
  adminHost: string;
  /** Its public languages, the default first. */
  cultures: string[];
  /** Languages that only the admin has. */
  adminCultures: string[];
  publicTheme: string | null;
  adminTheme: string | null;
  /** Text that only this site's Home has. */
  homeText: string;
  /** Pages to look at in every language, besides Home. */
  pages: string[];
  /** The hosts that serve the site. */
  servedBy: string[];
}

/** What contentseed/{key}-*.json declares. A new site is one more record here. */
export const sites: Record<SiteKey, SiteInfo> = {
  magazine: {
    key: 'magazine', id: '517e0000-0000-4000-8000-000000000001', name: 'Field Notes', tenant: DEFAULT_TENANT,
    publicHost: 'localhost', adminHost: 'localhost', cultures: ['en-us', 'fr', 'fr-ca'], adminCultures: [],
    publicTheme: 'Magazine', adminTheme: null, homeText: 'Slow stories from fast weather.',
    pages: ['/stories', '/news', '/about', '/about/team', '/winter-crossing'], servedBy: [WEB, RENDERING, MINIMAL],
  },
  shop: {
    key: 'shop', id: '517e0000-0000-4000-8000-000000000002', name: 'Harbor Goods', tenant: DEFAULT_TENANT,
    publicHost: 'shop.localhost', adminHost: 'admin.shop.localhost', cultures: ['en-us', 'es'], adminCultures: ['zh-hans'],
    publicTheme: 'Shop', adminTheme: null, homeText: 'Kit for people who work outside.',
    pages: ['/help', '/account-guide', '/workshop', '/privacy', '/offers'], servedBy: [WEB, RENDERING, MINIMAL],
  },
  corporate: {
    key: 'corporate', id: '517e0000-0000-4000-8000-000000000003', name: 'Meridian Group', tenant: BUSINESS_TENANT,
    publicHost: 'corporate.localhost', adminHost: 'corporate.localhost', cultures: ['en-us', 'zh-hans', 'fr'], adminCultures: [],
    publicTheme: 'Corporate', adminTheme: 'Corporate', homeText: 'We build and run ports and railways.',
    pages: ['/company', '/company/history', '/company/history/early-years', '/press'], servedBy: [WEB, RENDERING, ISOLATED],
  },
  campaign: {
    key: 'campaign', id: '517e0000-0000-4000-8000-000000000004', name: 'Launch Week', tenant: BUSINESS_TENANT,
    publicHost: 'campaign.localhost', adminHost: 'admin.campaign.localhost', cultures: ['en-us'], adminCultures: [],
    publicTheme: null, adminTheme: null, homeText: 'Something new every day.',
    pages: ['/launch-week', '/sign-up', '/lab', '/lab/fields', '/wide'], servedBy: [WEB, RENDERING, ISOLATED],
  },
};

export const allSites = Object.values(sites);

/** The origin of a host name on one of the stack's hosts. Chromium resolves *.localhost itself. */
export function origin(hostname: string, host = WEB): string {
  const url = new URL(host);
  url.hostname = hostname;
  return url.origin;
}

export const publicOrigin = (site: SiteInfo, host = WEB) => origin(site.publicHost, host);
export const adminOrigin = (site: SiteInfo) => origin(site.adminHost);

/** The path of a page in one of the site's languages: the default one has no prefix. */
export function inCulture(site: SiteInfo, culture: string, path: string): string {
  if (culture === site.cultures[0]) return path;
  return path === '/' ? `/${culture}` : `/${culture}${path}`;
}

/** An anonymous API context that calls a host by one of its host names. */
export const on = (hostname: string, host = WEB): Promise<APIRequestContext> =>
  playwrightRequest.newContext({ baseURL: host, extraHTTPHeaders: { Host: hostname }, storageState: { cookies: [], origins: [] } });
