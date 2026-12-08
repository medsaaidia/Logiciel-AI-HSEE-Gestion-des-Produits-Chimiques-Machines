import { NextRequest } from 'next/server';
import { all } from '@/lib/db';
import { ok, secured } from '@/lib/api';
import { siteScope } from '@/lib/scope';

export const GET = secured([], async (req: NextRequest, { user }) => {
  const p = req.nextUrl.searchParams;
  const type = p.get('type');
  const chemical = p.get('chemical');
  const where: string[] = []; const args: any[] = [];
  { const own_ = siteScope(user); if (own_) { where.push('c.site_code = ?'); args.push(own_); } }
  if (type) { where.push('m.type = ?'); args.push(type); }
  if (chemical) { where.push('m.chemical_id = ?'); args.push(Number(chemical)); }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const items = all<any>(
    `SELECT m.*, c.name_en as chemical_name, c.ref as chemical_ref, l.code as location_code
     FROM movements m
     JOIN chemicals c ON c.id = m.chemical_id
     LEFT JOIN locations l ON l.id = m.location_id
     ${whereSql} ORDER BY m.id DESC LIMIT 150`, ...args
  );
  return ok({ items });
});
