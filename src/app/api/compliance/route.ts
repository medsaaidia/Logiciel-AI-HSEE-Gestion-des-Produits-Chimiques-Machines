import { NextRequest } from 'next/server';
import { all } from '@/lib/db';
import { ok, secured } from '@/lib/api';
import { chemicalCompliance, collectAlerts, locationCompliance } from '@/lib/compliance';
import { assertSite, effSite } from '@/lib/scope';
import { isSite } from '@/lib/sites';

export const GET = secured([], async (req: NextRequest, { user }) => {
  const sp = req.nextUrl.searchParams.get('site');
  if (sp && !isSite(sp)) return ok({ error: 'Unknown plant' }, { status: 400 });
  assertSite(user, sp ?? null);
  const site = effSite(user, sp) ?? undefined;
  const locations = locationCompliance(site);
  const chemicals = chemicalCompliance(site ? all<any>('SELECT * FROM chemicals WHERE site_code = ? ORDER BY ref', site) : undefined, site);
  const summary = {
    avgLocation: locations.length ? Math.round(locations.reduce((s, l) => s + l.score, 0) / locations.length) : 100,
    avgChemical: chemicals.length ? Math.round(chemicals.reduce((s, c) => s + c.score, 0) / chemicals.length) : 100,
    failingLocations: locations.filter(l => l.status !== 'compliant').length,
    failingChemicals: chemicals.filter(c => c.status !== 'compliant').length,
    failedChecks:
      locations.reduce((s, l) => s + l.checks.filter(c => !c.passed).length, 0) +
      chemicals.reduce((s, c) => s + c.checks.filter(x => !x.passed).length, 0),
  };
  return ok({ locations, chemicals, summary, alerts: collectAlerts(site), site: site ?? 'ALL' });
});
