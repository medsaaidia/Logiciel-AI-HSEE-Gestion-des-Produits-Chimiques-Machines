import { NextRequest } from 'next/server';
import { all, get, run } from '@/lib/db';
import { EDIT_ROLES } from '@/lib/auth';
import { logAudit } from '@/lib/audit';
import { bad, ok, readJson, secured } from '@/lib/api';
import type { Supplier } from '@/lib/types';

export const GET = secured([], async (req: NextRequest) => {
  const p = req.nextUrl.searchParams;
  const q = (p.get('q') ?? '').trim();
  const status = p.get('status');
  const where: string[] = []; const args: any[] = [];
  if (q) { where.push('(name LIKE ? OR code LIKE ? OR contact LIKE ? OR country LIKE ?)'); const like = `%${q}%`; args.push(like, like, like, like); }
  if (status) { where.push('status = ?'); args.push(status); }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const items = all<Supplier & { chem_count?: number }>(
    `SELECT s.*, (SELECT COUNT(*) FROM chemicals c WHERE c.supplier_id = s.id) as chem_count
     FROM suppliers s ${whereSql} ORDER BY s.name`, ...args
  );
  return ok({ items });
});

export const POST = secured(EDIT_ROLES, async (req: NextRequest) => {
  const b = await readJson(req);
  if (!b.name?.trim()) return bad('Supplier name is required');
  const code = (b.code ?? '').trim().toUpperCase() || 'SUP-' + String((get<{ n: number }>('SELECT COUNT(*) n FROM suppliers')?.n ?? 0) + 1).padStart(3, '0');
  if (get('SELECT id FROM suppliers WHERE code = ?', code)) return bad('Supplier code already exists');
  const res = run(
    `INSERT INTO suppliers (code,name,contact,email,phone,address,country,website,certification,rating,status,notes)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    code, b.name, b.contact ?? '', b.email ?? '', b.phone ?? '', b.address ?? '', b.country ?? '',
    b.website ?? '', b.certification ?? '', Number(b.rating ?? 3), b.status ?? 'active', b.notes ?? ''
  );
  const item = get('SELECT * FROM suppliers WHERE id = ?', res.lastInsertRowid);
  logAudit({ userId: b.created_by_id ?? null, userName: b.created_by ?? 'api', action: 'create', entityType: 'supplier', entityId: res.lastInsertRowid as number, entityLabel: `${code} — ${b.name}` });
  return ok({ item }, { status: 201 });
});
