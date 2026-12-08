import { all } from '@/lib/db';
import { ok, secured } from '@/lib/api';
import { siteClause } from '@/lib/scope';

/**
 * GET /api/locations/managers — the accounts that can be named responsible of a storage
 * zone. Any signed-in user may list names (the picker on /locations); e-mail addresses are
 * only shown to HSEE and supervisors, and plant-bound accounts are limited to the caller's
 * own plant, exactly like the rest of the platform.
 */
export const GET = secured([], async (_req, { user }) => {
  const scope = siteClause(user, 'site_code');
  const rows = all<any>(
    `SELECT id, name, email, role, site_code, department FROM users WHERE active = 1 ${scope.sql} ORDER BY role, name`,
    ...scope.params
  );
  const reveal = ['admin', 'country_manager', 'hsee_manager', 'supervisor'].includes(String(user.role));
  return ok({
    items: rows.map(r => ({
      id: r.id, name: r.name, role: r.role, site_code: r.site_code, department: r.department,
      email: reveal ? r.email : (r.email ? `•••@${String(r.email).split('@')[1] ?? '—'}` : ''),
      reachable: !!r.email,
    })),
  });
});
