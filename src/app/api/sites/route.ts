import { NextRequest } from 'next/server';
import { ok, secured } from '@/lib/api';
import { SITE_META } from '@/lib/sites';
import { listSitesWithSettings } from '@/lib/site-settings';
import { siteScope } from '@/lib/scope';

/** GET /api/sites — all plants with their saved emergency numbers (defaults merged in). */
/** GET /api/sites — plants with their saved emergency numbers. A plant-bound account only
 *  sees its own plant; country-wide roles get the full list. */
export const GET = secured([], async (_req: NextRequest, { user }) => {
  const items = listSitesWithSettings(SITE_META);
  const ownSite = siteScope(user);
  return ok({ items: ownSite ? items.filter((i: any) => i.code === ownSite) : items, site: ownSite ?? 'ALL' });
});
