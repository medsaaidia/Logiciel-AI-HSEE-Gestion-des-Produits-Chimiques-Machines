import { NextRequest } from 'next/server';
import { all, get, run, syncChemicalQuantity, tx } from '@/lib/db';
import { EDIT_ROLES, STOCK_EDIT_ROLES } from '@/lib/auth';
import { logAudit } from '@/lib/audit';
import { bad, ok, readJson, secured } from '@/lib/api';
import { own, assertZone } from '@/lib/scope';
import { onWrite } from '@/lib/alerts';

/**
 * Record a stock movement (receive / issue / adjust / dispose) against an inventory line.
 *
 * Two rules, both about not writing a wrong quantity:
 *
 *  · **The row is read inside the transaction.** Reading it before an `await` and writing it
 *    afterwards lets two operators pulling from the same shelf apply their delta to the same
 *    stale value — the classic lost update, and here the quantity is what a low-stock alert,
 *    a zone capacity check and an FDS storage remark are computed from.
 *  · **The product total is derived, not nudged.** `chemicals.quantity` is recomputed from the
 *    lots in the same unit of work, so ledger and total cannot drift apart and a correction
 *    that does not fit can be refused instead of silently clamped at zero.
 *
 * An `adjust` must also say what it means (`mode: "set"` = the quantity you want on the shelf,
 * `mode: "delta"` = a signed correction). Guessing which one the caller intended is what the
 * previous comment on this line apologised about.
 */
export const POST = secured(STOCK_EDIT_ROLES, async (req: NextRequest, { params, user }) => {
  const { id } = await params;
  own.inventory(user, Number(id));
  const b = await readJson(req);

  const type = String(b.type ?? '');
  if (!['receive', 'issue', 'adjust', 'dispose'].includes(type)) return bad('Invalid movement type');
  const qty = Number(b.quantity);
  if (!Number.isFinite(qty)) return bad('Quantity must be a number');
  const mode = String(b.mode ?? '');
  if (type !== 'adjust' && mode !== '')
    return bad('Le champ « mode » est réservé aux ajustements (type=adjust).', 400);
  if (type === 'adjust' && mode !== 'set' && mode !== 'delta')
    return bad('Un ajustement doit préciser son mode : « set » (quantité finale voulue) ou « delta » (écart signé).', 400);
  if (mode === 'set' && qty < 0) return bad('Quantity must be ≥ 0', 400);
  if (mode === 'delta' && qty === 0) return bad('Un écart signé doit être non nul', 400);
  if (mode === '' && type !== 'adjust' && qty <= 0) return bad('Quantity must be a positive number');

  // Synchronous statements only — see `tx()`.
  type Outcome = { error?: string; status?: number; item?: any; newQty?: number; batch?: string };
  const done = tx<Outcome>(() => {
    const inv = get<any>('SELECT * FROM inventories WHERE id = ?', Number(id));
    if (!inv) throw Object.assign(new Error('Inventory record not found'), { status: 404 });
    assertZone(user, inv.location_id);   // authorized against the row actually being written

    const delta = mode === 'set' ? qty - inv.quantity
      : type === 'adjust' ? qty                       // signed relative correction
      : type === 'receive' ? qty : -qty;              // issue / dispose take from the shelf
    const newQty = inv.quantity + delta;
    if (newQty < 0) return { error: `Insufficient stock: ${inv.quantity} ${inv.unit} available`, status: 409 };

    run(`INSERT INTO movements (inventory_id,chemical_id,location_id,type,quantity,unit,note,user_id,user_name) VALUES (?,?,?,?,?,?,?,?,?)`,
      inv.id, inv.chemical_id, inv.location_id, type, delta, inv.unit, b.note ?? '', user.id, user.name);
    run(`UPDATE inventories SET quantity = ?, updated_at = datetime('now'), updated_by = ? WHERE id = ?`,
      newQty, user.name, inv.id);
    syncChemicalQuantity(inv.chemical_id);
    return { item: get('SELECT * FROM inventories WHERE id = ?', inv.id), newQty, batch: inv.batch_no ?? '' };
  });
  if (done.error) return bad(done.error, done.status ?? 400);

  logAudit({ userId: user.id, userName: user.name, action: `movement.${type}`, entityType: 'inventory', entityId: Number(id),
    entityLabel: `Inventory #${id}${done.batch ? ` · ${done.batch}` : ''}`,
    details: { type, qty, mode: mode || 'relative', newQty: done.newQty, note: b.note ?? '' } });
  await onWrite({ userId: user.id ?? null });   // low-stock / expiry alerts after the movement
  return ok({ item: done.item });
});

export const GET = secured([], async (req: NextRequest, { params, user }) => {
  const { id } = await params;
  own.inventory(user, Number(id));
  const items = all(
    `SELECT m.* FROM movements m WHERE m.inventory_id = ? ORDER BY m.created_at DESC LIMIT 100`, Number(id)
  );
  return ok({ items });
});
