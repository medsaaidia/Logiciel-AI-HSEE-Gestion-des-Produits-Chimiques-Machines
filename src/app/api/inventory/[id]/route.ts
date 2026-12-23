import { NextRequest } from 'next/server';
import { get, run, syncChemicalQuantity, tx } from '@/lib/db';
import { MANAGE_ROLES, EDIT_ROLES, STOCK_EDIT_ROLES } from '@/lib/auth';
import { logAudit } from '@/lib/audit';
import { bad, ok, readJson, secured } from '@/lib/api';
import { own, assertZone } from '@/lib/scope';
import { onWrite } from '@/lib/alerts';

export const GET = secured([], async (_req: NextRequest, { params, user }) => {
  const { id } = await params;
  own.inventory(user, Number(id));
  const item = get<any>(
    `SELECT i.*, c.name_en chemical_name, c.ref chemical_ref, l.code location_code
     FROM inventories i JOIN chemicals c ON c.id=i.chemical_id JOIN locations l ON l.id=i.location_id WHERE i.id = ?`,
    Number(id)
  );
  if (!item) return bad('Inventory record not found', 404);
  return ok({ item });
});

/**
 * Update one inventory line (the zone responsible's own screen: batch, threshold, expiry,
 * quantity, zone).
 *
 * The line is re-read *inside* the transaction and the permission is checked against that fresh
 * row, because the body is awaited before any of this runs: a quantity read before the `await`
 * and written after it is a lost update waiting to happen, and the `chemicals` total used to be
 * nudged by a delta computed from the same stale value. The total is now derived from the lots in
 * the same unit of work, and the adjustment movement, the line and the total either all exist or
 * none does.
 */
export const PUT = secured(STOCK_EDIT_ROLES, async (req: NextRequest, { params, user }) => {
  const { id } = await params;
  own.inventory(user, Number(id));
  const b = await readJson(req);

  const wantsQty = b.quantity !== undefined;
  if (wantsQty && (!Number.isFinite(Number(b.quantity)) || Number(b.quantity) < 0)) {
    return bad('Quantity must be a finite number ≥ 0');
  }
  const newLoc = b.location_id === undefined ? null : Number(b.location_id);
  const targetLoc = newLoc !== null ? own.location(user, newLoc) : null;
  if (newLoc !== null) {
    assertZone(user, newLoc);     // …nor into a zone you do not manage
  }

  type Outcome = { error?: string; status?: number; item?: any; changes?: any; qtyChanged?: boolean; site?: string | null; noop?: boolean };
  const done = tx<Outcome>(() => {
    const existing = get<any>(
      'SELECT i.*, c.site_code AS site_code FROM inventories i JOIN chemicals c ON c.id = i.chemical_id WHERE i.id = ?',
      Number(id)
    );
    if (!existing) throw Object.assign(new Error('Inventory record not found'), { status: 404 });
    if (targetLoc && targetLoc.site_code !== existing.site_code) {
      return { error: 'La zone de stockage doit appartenir au même site que le produit.', status: 403 };
    }
    assertZone(user, existing.location_id);   // checked against the row that is actually written

    const sets: string[] = []; const args: any[] = []; const changes: any = {};
    const push = (f: string, v: any) => { sets.push(`${f} = ?`); args.push(v); if (existing[f] !== v) changes[f] = { from: existing[f], to: v }; };

    if (b.batch_no !== undefined) push('batch_no', String(b.batch_no));
    if (b.min_level !== undefined) push('min_level', Number(b.min_level));
    if (b.expiry_date !== undefined) push('expiry_date', b.expiry_date || null);
    if (b.notes !== undefined) push('notes', String(b.notes ?? ''));
    if (b.status !== undefined) push('status', String(b.status));
    if (newLoc !== null) {
      push('location_id', newLoc);
      if (newLoc !== existing.location_id) {
        run(`INSERT INTO movements (inventory_id,chemical_id,location_id,type,quantity,unit,note,user_id,user_name) VALUES (?,?,?,?,?,?,?,?,?)`,
          existing.id, existing.chemical_id, newLoc, 'transfer', existing.quantity, existing.unit, `Transferred to location #${newLoc}`, user.id, user.name);
      }
    }

    let qtyChanged = false;
    if (wantsQty && Number(b.quantity) !== existing.quantity) {
      push('quantity', Number(b.quantity));
      qtyChanged = true;
      run(`INSERT INTO movements (inventory_id,chemical_id,location_id,type,quantity,unit,note,user_id,user_name) VALUES (?,?,?,?,?,?,?,?,?)`,
        existing.id, existing.chemical_id, existing.location_id, 'adjust', Number(b.quantity) - existing.quantity, existing.unit,
        b.adjust_note || 'Manual stock adjustment', user.id, user.name);
    }

    if (!sets.length) return { item: existing, noop: true };
    push('updated_at', new Date().toISOString());
    push('updated_by', user.name);
    run(`UPDATE inventories SET ${sets.join(', ')} WHERE id = ?`, ...args, Number(id));
    syncChemicalQuantity(existing.chemical_id);
    return { item: get('SELECT * FROM inventories WHERE id = ?', Number(id)), changes, qtyChanged, site: existing.site_code ?? null };
  });
  if (done.error) return bad(done.error, done.status ?? 400);

  if (!done.noop) {
    logAudit({ userId: user.id, userName: user.name, action: done.qtyChanged ? 'adjust' : 'update', entityType: 'inventory', entityId: Number(id),
      entityLabel: `Inventory #${id}${done.item?.batch_no ? ' · ' + done.item.batch_no : ''}`, details: { changes: done.changes } });
    await onWrite({ site: done.site ?? undefined, userId: user.id ?? null });   // alerts after the change
  }
  return ok({ item: done.item });
});

/**
 * Delete an inventory line. The row and the product total move together: the total is re-derived
 * from the remaining lots instead of subtracting a value read before the first `await`, which is
 * how a product could end up permanently showing stock that no longer exists in any zone.
 */
export const DELETE = secured(MANAGE_ROLES, async (_req: NextRequest, { params, user }) => {
  const { id } = await params;
  own.inventory(user, Number(id));
  const done = tx<{ batch?: string; quantity?: number } | void>(() => {
    const existing = get<any>('SELECT * FROM inventories WHERE id = ?', Number(id));
    if (!existing) throw Object.assign(new Error('Inventory record not found'), { status: 404 });
    run('DELETE FROM inventories WHERE id = ?', Number(id));
    syncChemicalQuantity(existing.chemical_id);
    return { batch: existing.batch_no ?? '', quantity: existing.quantity };
  });
  logAudit({ userId: user.id, userName: user.name, action: 'delete', entityType: 'inventory', entityId: Number(id),
    entityLabel: `Inventory #${id}${done?.batch ? ' · ' + done.batch : ''}`, details: { quantity: done?.quantity } });
  return ok({ success: true });
});
