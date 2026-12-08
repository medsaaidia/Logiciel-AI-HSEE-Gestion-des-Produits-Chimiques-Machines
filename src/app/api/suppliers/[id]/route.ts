import { NextRequest } from 'next/server';
import { get, run } from '@/lib/db';
import { MANAGE_ROLES, EDIT_ROLES } from '@/lib/auth';
import { logAudit } from '@/lib/audit';
import { bad, ok, readJson, secured } from '@/lib/api';
import type { Supplier } from '@/lib/types';

export const GET = secured([], async (_req: NextRequest, { params }) => {
  const { id } = await params;
  const item = get('SELECT * FROM suppliers WHERE id = ?', Number(id));
  if (!item) return bad('Supplier not found', 404);
  return ok({ item });
});

const S = ['name','contact','email','phone','address','country','website','certification','status','notes'];

export const PUT = secured(EDIT_ROLES, async (req: NextRequest, { params, user }) => {
  const { id } = await params;
  const existing = get<Supplier>('SELECT * FROM suppliers WHERE id = ?', Number(id));
  if (!existing) return bad('Supplier not found', 404);
  const b = await readJson(req);
  const sets: string[] = []; const args: any[] = []; const changes: any = {};
  for (const f of S) {
    if (b[f] === undefined) continue;
    const v = String(b[f]);
    sets.push(`${f} = ?`); args.push(v);
    if ((existing as any)[f] !== v) changes[f] = { from: (existing as any)[f], to: v };
  }
  if (b.rating !== undefined) { const v = Number(b.rating); sets.push('rating = ?'); args.push(v); if (existing.rating !== v) changes.rating = { from: existing.rating, to: v }; }
  if (!sets.length) return ok({ item: existing });
  sets.push(`updated_at = datetime('now')`);
  run(`UPDATE suppliers SET ${sets.join(', ')} WHERE id = ?`, ...args, Number(id));
  const item = get('SELECT * FROM suppliers WHERE id = ?', Number(id));
  logAudit({ userId: user.id, userName: user.name, action: 'update', entityType: 'supplier', entityId: Number(id), entityLabel: `${existing.code} — ${existing.name}`, details: { changes } });
  return ok({ item });
});

export const DELETE = secured(MANAGE_ROLES, async (_req: NextRequest, { params, user }) => {
  const { id } = await params;
  const existing = get<Supplier>('SELECT * FROM suppliers WHERE id = ?', Number(id));
  if (!existing) return bad('Supplier not found', 404);
  const used = get<{ n: number }>('SELECT COUNT(*) n FROM chemicals WHERE supplier_id = ?', Number(id));
  if (used && used.n > 0) return bad(`Cannot delete: ${used.n} chemical(s) still linked to this supplier`, 409);
  run('DELETE FROM suppliers WHERE id = ?', Number(id));
  logAudit({ userId: user.id, userName: user.name, action: 'delete', entityType: 'supplier', entityId: Number(id), entityLabel: `${existing.code} — ${existing.name}` });
  return ok({ success: true });
});
