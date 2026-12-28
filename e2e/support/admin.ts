import path from 'node:path';

import { sites, type SiteInfo } from './sites';

// Credentials match WebWayCMS.TestHost/docker-compose.yml (a throwaway test stack).
export const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? 'admin@example.com';
export const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'XKX%aeOtKcte7jBcHn';

/** The seeded admin's saved session on a site, written by tests/auth.setup.ts. A session belongs to one host name. */
export const adminState = (site: SiteInfo) => path.join(__dirname, '..', '.auth', `${site.key}.json`);

/** The session on the default site, Magazine. */
export const ADMIN_STATE = adminState(sites.magazine);
