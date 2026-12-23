import { NextRequest } from 'next/server';
import { all, get, run, syncChemicalQuantity, tx } from '@/lib/db';
import { STOCK_EDIT_ROLES } from '@/lib/auth';
import { onWrite } from '@/lib/alerts';
import { logAudit } from '@/lib/audit';
import { bad, ok, readJson, secured } from '@/lib/api';
import { assertZone, own, siteScope, zoneClause } from '@/lib/scope';
import type { InventoryRow } from '@/lib/types';

export const GET = secured([], async (req: NextRequest, { user }) => {
  const p = req.nextUrl.searchParams;
  const q = (p.get('q') ?? '').trim();
  const location = p.get('location');
  const status = p.get('status'); // live-computed filter: ok | low | expired | waste | quarantine
  const chemical = p.get('chemical');
  const where: string[] = []; const args: any[] = [];
  { const own_ = siteScope(user); if (own_) { where.push('c.site_code = ?'); args.push(own_); } }
  { const z = zoneClause(user, 'i.location_id'); if (z.where) { where.push(z.where); args.push(...z.params); } }
  if (q) { where.push('(c.name_en LIKE ? OR c.ref LIKE ? OR c.cas_number LIKE ? OR i.batch_no LIKE ?)'); const like = `%${q}%`; args.push(like, like, like, like); }
  if (location) { where.push('i.location_id = ?'); args.push(Number(location)); }
  if (chemical) { where.push('i.chemical_id = ?'); args.push(Number(chemical)); }
  if (status === 'waste' || status === 'quarantine') { where.push('i.status = ?'); args.push(status); }
  if (status === 'expired') { where.push(`i.expiry_date IS NOT NULL AND i.expiry_date < date('now')`); }
  if (status === 'low') { where.push(`i.min_level > 0 AND i.quantity <= i.min_level AND i.status != 'waste'`); }
  if (status === 'ok') { where.push(`(i.status = 'waste' OR (i.min_level > 0 AND i.quantity <= i.min_level) OR (i.expiry_date IS NOT NULL AND i.expiry_date < date('now'))) = 0`); }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const items = all<InventoryRow & { chemical_name: string; chemical_ref: string; hazard_level: string; location_code: string; location_name: string }>(
    `SELECT i.*, c.name_en as chemical_name, c.ref as chemical_ref, c.hazard_level, l.code as location_code, l.name as location_name, l.site_code
     FROM inventories i
     JOIN chemicals c ON c.id = i.chemical_id
     JOIN locations l ON l.id = i.location_id
     ${whereSql}
     ORDER BY l.code, c.name_en`, ...args
  );
  return ok({ items });
});

export const POST = secured(STOCK_EDIT_ROLES, async (req: NextRequest, { user }) => {
  const b = await readJson(req);
  const chemicalId = Number(b.chemical_id);
  const locationId = Number(b.location_id);
  if (!chemicalId || !locationId) return bad('Chemical and location are required');
  const chem = get<any>('SELECT * FROM chemicals WHERE id = ?', chemicalId);
  if (!chem) return bad('Chemical not found', 404);
  own.chemical(user, chemicalId);      // stock can only be received on a visible chemical
  const loc = own.location(user, locationId);      // …into a location of the same plant
  if (loc.site_code !== chem.site_code) return bad('La zone de stockage doit appartenir au même site que le produit.', 403);
  assertZone(user, locationId);          // a zone responsible may only stock their own zones
  const qty = Number(b.quantity ?? 0);
  if (qty < 0) return bad('Quantity must be ≥ 0');

  // One unit of work: the lot row, the `receive` movement that explains it and the product total
  // are never observable apart. Before, three separate statements sat after the last `await`, so
  // a lot could be created with no ledger entry (an unexplained quantity on a safety sheet) or a
  // total nudged by a delta whose row had disappeared under it.
  const created = tx<{ id: number }>(() => {
    const res = run(
      `INSERT INTO inventories (chemical_id,location_id,batch_no,quantity,unit,min_level,expiry_date,received_at,status,notes,updated_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      chemicalId, locationId, b.batch_no ?? '', qty, b.unit ?? chem.unit, Number(b.min_level ?? 0),
      b.expiry_date || null, new Date().toISOString(), b.status ?? 'ok', b.notes ?? '', user.name
    );
    run(
      `INSERT INTO movements (inventory_id,chemical_id,location_id,type,quantity,unit,note,user_id,user_name) VALUES (?,?,?,?,?,?,?,?,?)`,
      res.lastInsertRowid as number, chemicalId, locationId, 'receive', qty, b.unit ?? chem.unit, `Received batch ${b.batch_no ?? ''}`.trim(), user.id, user.name
    );
    // the product total is derived from the lots, never incremented by hand
    syncChemicalQuantity(chemicalId);
    return { id: res.lastInsertRowid as number };
  });
  const item = get('SELECT * FROM inventories WHERE id = ?', created.id);
  logAudit({ userId: user.id, userName: user.name, action: 'create', entityType: 'inventory', entityId: created.id, entityLabel: `${chem.ref} batch ${b.batch_no ?? '—'} @ ${locationId}`, details: { quantity: qty, unit: b.unit ?? chem.unit } });
  await onWrite({ site: chem.site_code, userId: user.id ?? null });   // stock bas / lot périmé / capacité
  return ok({ item }, { status: 201 });
});
