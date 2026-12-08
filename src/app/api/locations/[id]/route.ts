import { NextRequest } from 'next/server';
import { get, run } from '@/lib/db';
import { MANAGE_ROLES, EDIT_ROLES } from '@/lib/auth';
import { logAudit } from '@/lib/audit';
import { bad, ok, readJson, secured } from '@/lib/api';
import { onWrite } from '@/lib/alerts';
import { own, assertSite } from '@/lib/scope';
import type { LocationRow } from '@/lib/types';

export const GET = secured([], async (_req: NextRequest, { params, user }) => {
  const { id } = await params;
  own.location(user, Number(id));
  const item = get('SELECT * FROM locations WHERE id = ?', Number(id));
  if (!item) return bad('Location not found', 404);
  return ok({ item });
});

const FIELDS: Record<string, 's' | 'n' | 'b' | 'i'> = {
  name: 's', building: 's', zone: 's', category: 's', ventilation: 's', fire_extinguisher: 's',
  responsible: 's', status: 's', notes: 's',
  capacity_units: 'n', temp_min: 'n', temp_max: 'n', spill_kit: 'b', secondary_containment: 'b',
  manager_user_id: 'i',   // the named responsible account for this zone
};

export const PUT = secured(EDIT_ROLES, async (req: NextRequest, { params, user }) => {
  const { id } = await params;
  const existing = get<LocationRow>('SELECT * FROM locations WHERE id = ?', Number(id));
  if (!existing) return bad('Location not found', 404);
  assertSite(user, existing.site_code);   // another plant's store
  const b = await readJson(req);
  {
    const { managedZoneIds } = await import('@/lib/scope');
    const zones = managedZoneIds(user);
    if (zones) {
      if (!zones.includes(existing.id)) return bad('Hors de votre périmètre : vous n’êtes pas responsable de ce local.', 403);
      if (b.manager_user_id !== undefined || b.site_code !== undefined)
        return bad('Seul un correspondant HSEE peut changer le responsable de zone ou la plante.', 403);
    }
  }
  const sets: string[] = []; const args: any[] = []; const changes: any = {};
  for (const [f, kind] of Object.entries(FIELDS)) {
    if (b[f] === undefined) continue;
    const v = kind === 'n' ? Number(b[f]) : kind === 'b' ? (b[f] ? 1 : 0)
      : kind === 'i' ? (b[f] === null || b[f] === '' || Number.isNaN(Number(b[f])) ? null : Number(b[f]))
      : String(b[f]);
    sets.push(`${f} = ?`); args.push(v);
    if ((existing as any)[f] !== v) changes[f] = { from: (existing as any)[f], to: v };
  }
  if (FIELDS.manager_user_id && b.manager_user_id) {
    const who = get<{ id: number; name: string; email: string }>('SELECT id, name, email FROM users WHERE id = ? AND active = 1', Number(b.manager_user_id));
    if (!who) return bad('Compte introuvable ou inactif : le responsable de zone doit être un compte actif.');
  }
  await onWrite({ site: existing.site_code, userId: user.id ?? null });   // an unassigned zone must not stay silent
  if (!sets.length) return ok({ item: existing });
  sets.push(`updated_at = datetime('now')`);
  run(`UPDATE locations SET ${sets.join(', ')} WHERE id = ?`, ...args, Number(id));
  const item = get('SELECT * FROM locations WHERE id = ?', Number(id));
  logAudit({ userId: user.id, userName: user.name, action: 'update', entityType: 'location', entityId: Number(id), entityLabel: `${existing.code} — ${existing.name}`, details: { changes } });
  return ok({ item });
});

export const DELETE = secured(MANAGE_ROLES, async (_req: NextRequest, { params, user }) => {
  const { id } = await params;
  const existing = get<LocationRow>('SELECT * FROM locations WHERE id = ?', Number(id));
  if (!existing) return bad('Location not found', 404);
  assertSite(user, existing.site_code);   // another plant's store
  const used = get<{ n: number }>('SELECT COUNT(*) n FROM chemicals WHERE location_id = ?', Number(id));
  if (used && used.n > 0) return bad(`Cannot delete: ${used.n} chemical(s) still assigned to this location`, 409);
  run('DELETE FROM locations WHERE id = ?', Number(id));
  logAudit({ userId: user.id, userName: user.name, action: 'delete', entityType: 'location', entityId: Number(id), entityLabel: `${existing.code} — ${existing.name}` });
  return ok({ success: true });
});
