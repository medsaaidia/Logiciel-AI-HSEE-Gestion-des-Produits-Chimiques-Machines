import { NextRequest } from 'next/server';
import { get, run } from '@/lib/db';
import { ADMIN_ROLES, ALL_ROLES, hashPassword } from '@/lib/auth';
import { logAudit } from '@/lib/audit';
import { bad, ok, readJson, secured } from '@/lib/api';
import { plantOf } from '@/lib/user-plants';

export const GET = secured(ADMIN_ROLES, async (_req: NextRequest, { params }) => {
  const { id } = await params;
  const item = get('SELECT id,name,email,role,site_code,department,phone,active,created_at FROM users WHERE id = ?', Number(id));
  if (!item) return bad('User not found', 404);
  return ok({ item });
});

export const PUT = secured(ADMIN_ROLES, async (req: NextRequest, { params, user }) => {
  const { id } = await params;
  const existing = get<any>('SELECT * FROM users WHERE id = ?', Number(id));
  if (!existing) return bad('User not found', 404);
  const b = await readJson(req);
  const sets: string[] = []; const args: any[] = []; const changes: any = {};

  if (b.name !== undefined) { sets.push('name = ?'); args.push(String(b.name)); changes.name = { from: existing.name, to: b.name }; }
  if (b.department !== undefined) { sets.push('department = ?'); args.push(String(b.department)); }
  if (b.phone !== undefined) { sets.push('phone = ?'); args.push(String(b.phone ?? '')); }
  let revokeSessions = false;
  if (b.site_code !== undefined) {
    const site = plantOf(b.role ?? existing.role, b.site_code);
    sets.push('site_code = ?'); args.push(site); changes.site_code = { from: existing.site_code, to: site };
    if (site !== (existing.site_code ?? null)) revokeSessions = true;
  }
  if (b.role !== undefined) {
    if (!(ALL_ROLES as string[]).includes(b.role)) return bad('Invalid role');
    if (existing.id === user.id && b.role !== 'admin') return bad('You cannot demote your own account');
    sets.push('role = ?'); args.push(b.role); changes.role = { from: existing.role, to: b.role };
    if (b.role !== existing.role) revokeSessions = true;
    if (b.site_code === undefined) {   // keep the plant binding consistent with the role
      const site = plantOf(b.role, existing.site_code);
      if (site !== (existing.site_code ?? null)) { sets.push('site_code = ?'); args.push(site); changes.site_code = { from: existing.site_code, to: site }; revokeSessions = true; }
    }
  }
  if (b.active !== undefined) {
    if (existing.id === user.id && !b.active) return bad('You cannot deactivate your own account');
    sets.push('active = ?'); args.push(b.active ? 1 : 0); changes.active = { from: existing.active, to: b.active ? 1 : 0 };
    if (!b.active) revokeSessions = true;
  }
  if (b.password) {
    if (String(b.password).length < 8) return bad('Password must be at least 8 characters');
    sets.push('password_hash = ?'); args.push(await hashPassword(String(b.password))); changes.password = { from: '***', to: 'updated' };
    revokeSessions = true;
  }
  if (!sets.length) return ok({ item: existing });
  sets.push(`updated_at = datetime('now')`);
  run(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, ...args, Number(id));
  if (revokeSessions) run('DELETE FROM sessions WHERE user_id = ?', Number(id)); // force re-login after privilege/status change
  const item = get('SELECT id,name,email,role,site_code,department,phone,active,created_at FROM users WHERE id = ?', Number(id));
  logAudit({ userId: user.id, userName: user.name, action: 'update', entityType: 'user', entityId: Number(id), entityLabel: `${existing.email}`, details: { changes } });
  return ok({ item });
});

export const DELETE = secured(ADMIN_ROLES, async (_req: NextRequest, { params, user }) => {
  const { id } = await params;
  const existing = get<any>('SELECT * FROM users WHERE id = ?', Number(id));
  if (!existing) return bad('User not found', 404);
  if (existing.id === user.id) return bad('You cannot delete your own account');
  run('DELETE FROM users WHERE id = ?', Number(id));
  logAudit({ userId: user.id, userName: user.name, action: 'delete', entityType: 'user', entityId: Number(id), entityLabel: existing.email });
  return ok({ success: true });
});
