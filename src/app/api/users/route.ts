import { NextRequest } from 'next/server';
import { all, get, run } from '@/lib/db';
import { ADMIN_ROLES, ALL_ROLES, hashPassword } from '@/lib/auth';
import { logAudit } from '@/lib/audit';
import { bad, ok, readJson, secured } from '@/lib/api';
import { DEFAULT_SITE, isSite } from '@/lib/sites';
import { plantOf } from '@/lib/user-plants';

export const GET = secured(ADMIN_ROLES, async () => {
  const items = all(
    `SELECT u.id, u.name, u.email, u.role, u.site_code, u.department, u.phone, u.active, u.created_at, u.updated_at,
            (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND date(s.expires_at) >= date('now')) as active_sessions
     FROM users u ORDER BY u.id`
  );
  return ok({ items });
});

export const POST = secured(ADMIN_ROLES, async (req: NextRequest, { user }) => {
  const b = await readJson(req);
  const name = String(b.name ?? '').trim();
  const email = String(b.email ?? '').trim().toLowerCase();
  const password = String(b.password ?? '');
  if (!name || !email || !password) return bad('Name, email and password are required');
  if (password.length < 8) return bad('Password must be at least 8 characters');
  if (get('SELECT id FROM users WHERE email = ?', email)) return bad('Email already registered');
  const requestedRole = b.role === undefined ? 'operator' : String(b.role);
  if (!(ALL_ROLES as string[]).includes(requestedRole)) return bad('Invalid role');
  const role = requestedRole;
  const site = plantOf(role, b.site_code);
  const hash = await hashPassword(password);
  const res = run(
    'INSERT INTO users (name,email,password_hash,role,site_code,department,phone,active) VALUES (?,?,?,?,?,?,?,1)',
    name, email, hash, role, site, b.department ?? '', b.phone ?? ''
  );
  logAudit({ userId: user.id, userName: user.name, action: 'create', entityType: 'user', entityId: res.lastInsertRowid as number, entityLabel: `${name} <${email}>`, details: { role, site } });
  const item = get('SELECT id,name,email,role,site_code,department,phone,active,created_at FROM users WHERE id = ?', res.lastInsertRowid);
  return ok({ item }, { status: 201 });
});
