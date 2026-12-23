import { NextRequest } from 'next/server';
import { bad, ok, readJson, secured, type Ctx } from '@/lib/api';
import { MANAGE_ROLES } from '@/lib/auth';
import { logAudit, diff } from '@/lib/audit';
import { SITE_META } from '@/lib/sites';
import { getEmergency, isValidSite, sanitizeEmergency, setEmergency } from '@/lib/site-settings';
import { siteScope } from '@/lib/scope';

/** PUT /api/sites/[code] — save the emergency numbers of one plant. */
export const PUT = secured(MANAGE_ROLES, async (req: NextRequest, { params, user }: Ctx) => {
  const { code } = await params;
  if (!isValidSite(code)) return bad('Unknown site', 404);
  if (siteScope(user) && code !== siteScope(user)) return bad(`Out of scope: this account only covers ${siteScope(user)}`, 403);
  const body = await readJson(req);
  const prev = getEmergency(code);
  let next: ReturnType<typeof getEmergency>;
  try {
    next = sanitizeEmergency({
      fire_number: body.fire_number ?? prev.fire_number,
      civil_number: body.civil_number ?? prev.civil_number,
      injury_number: body.injury_number ?? prev.injury_number,
      hsee_number: body.hsee_number ?? prev.hsee_number,
    });
  } catch (e) {
    return bad(e instanceof Error ? e.message : 'Invalid emergency numbers');
  }
  setEmergency(code, next, user.id);
  logAudit({
    userId: user.id,
    userName: user.name,
    action: 'update',
    entityType: 'site_settings',
    entityId: null,
    entityLabel: `${code} — emergency numbers`,
    details: diff({ emergency: prev }, { emergency: next }, ['emergency']),
  });
  return ok({ site: code, emergency: next, updated_at: new Date().toISOString(), label: SITE_META[code]?.label ?? code });
});
