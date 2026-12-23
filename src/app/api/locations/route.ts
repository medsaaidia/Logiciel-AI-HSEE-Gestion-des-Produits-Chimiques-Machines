import { NextRequest } from 'next/server';
import { DEFAULT_SITE, isSite } from '@/lib/sites';
import { all, get, run } from '@/lib/db';
import { EDIT_ROLES } from '@/lib/auth';
import { logAudit } from '@/lib/audit';
import { bad, ok, readJson, secured } from '@/lib/api';
import { onWrite } from '@/lib/alerts';
import { siteScope, assertSite, managedZoneIds } from '@/lib/scope';
import { reviewPeriod } from '@/lib/alerts';
import type { LocationRow } from '@/lib/types';

export const GET = secured([], async (req: NextRequest, { user }) => {
  const p = req.nextUrl.searchParams;
  const q = (p.get('q') ?? '').trim();
  const category = p.get('category');
  const status = p.get('status');
  const where: string[] = [];
  const args: any[] = [];
  { const own_ = siteScope(user); if (own_) { where.push('l.site_code = ?'); args.push(own_); } }
  // a zone responsible lists exactly the zones named to it
  { const zones = managedZoneIds(user); if (zones) { where.push(zones.length ? `l.id IN (${zones.map(() => '?').join(',')})` : '1 = 0'); args.push(...zones); } }
  if (q) { where.push('(name LIKE ? OR code LIKE ? OR building LIKE ? OR zone LIKE ?)'); const like = `%${q}%`; args.push(like, like, like, like); }
  if (category) { where.push('category = ?'); args.push(category); }
  if (status) { where.push('status = ?'); args.push(status); }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  // the current month's count + the named responsible, so the card needs no second call
  const items = all<LocationRow & { chem_count?: number; inv_count?: number; manager_name?: string; manager_email?: string; review_status?: string | null }>(
    `SELECT l.*,
       (SELECT COUNT(*) FROM chemicals c WHERE c.location_id = l.id) as chem_count,
       (SELECT COUNT(*) FROM inventories i WHERE i.location_id = l.id) as inv_count,
       (SELECT u.name FROM users u WHERE u.id = l.manager_user_id) as manager_name,
       (SELECT u.email FROM users u WHERE u.id = l.manager_user_id) as manager_email,
       (SELECT r.status FROM stock_reviews r WHERE r.location_id = l.id AND r.period = ? ORDER BY r.id DESC LIMIT 1) as review_status
     FROM locations l ${whereSql} ORDER BY l.code`, reviewPeriod(), ...args
  );
  return ok({ items });
});

export const POST = secured(EDIT_ROLES, async (req: NextRequest, { user }) => {
  const b = await readJson(req);
  if (!b.name?.trim()) return bad('Location name is required');
  const site = isSite(b.site_code) ? b.site_code : (siteScope(user) ?? DEFAULT_SITE);
  assertSite(user, site);   // a plant-bound account creates stores in its own plant only
  if (b.manager_user_id) {
    const who = get<{ id: number; site_code: string | null; role: string }>(
      'SELECT id, site_code, role FROM users WHERE id = ? AND active = 1', Number(b.manager_user_id)
    );
    if (!who) return bad('Compte introuvable ou inactif : le responsable de zone doit être un compte actif.');
    if (who.site_code && who.site_code !== site) {
      return bad('Le responsable de zone doit appartenir au même site que la zone.', 403);
    }
  }
  const code = (b.code ?? '').trim().toUpperCase() || 'LOC-' + String((get<{ m: number }>("SELECT COALESCE(MAX(CAST(SUBSTR(code, 5) AS INTEGER)), 0) m FROM locations WHERE code LIKE 'LOC-%'")?.m ?? 0) + 1).padStart(3, '0');
  if (get('SELECT id FROM locations WHERE code = ?', code)) return bad('Location code already exists');
  const res = run(
    `INSERT INTO locations (code,site_code,name,building,zone,category,capacity_units,ventilation,fire_extinguisher,spill_kit,secondary_containment,temp_min,temp_max,responsible,status,notes,manager_user_id)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    code, site, b.name, b.building ?? '', b.zone ?? '', b.category ?? 'storage',
    Number(b.capacity_units ?? 10), b.ventilation ?? 'Mechanical', b.fire_extinguisher ?? 'CO2 + Foam',
    b.spill_kit ? 1 : 0, b.secondary_containment ? 1 : 0,
    Number(b.temp_min ?? 10), Number(b.temp_max ?? 30), b.responsible ?? '', b.status ?? 'active', b.notes ?? '',
    b.manager_user_id ? Number(b.manager_user_id) : null
  );
  const item = get('SELECT * FROM locations WHERE id = ?', res.lastInsertRowid);
  logAudit({ userId: b.created_by_id ?? null, userName: b.created_by ?? 'api', action: 'create', entityType: 'location', entityId: res.lastInsertRowid as number, entityLabel: `${code} — ${b.name}` });
  await onWrite({ site, userId: b.created_by_id ?? null });   // zones without a responsible are announced
  return ok({ item }, { status: 201 });
});
