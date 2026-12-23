import { NextRequest } from 'next/server';
import { findUserByEmail, verifyPassword, createSession, sessionSetCookie, urlSidEnabled } from '@/lib/auth';
import { logAudit } from '@/lib/audit';
import { bad, ok, publicRoute, readJson } from '@/lib/api';
import { checkLimit, clearLimit, noteFailure, sweepLimits } from '@/lib/rate-limit';
import { run } from '@/lib/db';

export const POST = publicRoute(async (req: NextRequest) => {
  const body = await readJson(req);
  const email = String(body.email ?? '').trim();
  const password = String(body.password ?? '');
  if (!email || !password) return bad('Email and password are required');

  // throttle credential guessing per account (and per source address)
  sweepLimits();
  const key = `${email.toLowerCase()}|${req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? req.headers.get('x-real-ip') ?? 'local'}`;
  const wait = checkLimit(key);
  if (wait) return bad(`Too many failed attempts. Try again in ${wait}s.`, 429);

  const user = findUserByEmail(email);
  if (!user) { noteFailure(key); return bad('Invalid email or password', 401); }   // identical reply: no account enumeration
  if (!user.active) return bad('This account has been deactivated', 403);

  const valid = await verifyPassword(password, user.password_hash);
  if (!valid) { noteFailure(key); return bad('Invalid email or password', 401); }
  clearLimit(key);


  // ménage à l'occasion : une session expirée est déjà refusée à la lecture (src/lib/auth.ts), mais la
  // ligne reste en base tant que l'utilisateur ne revient pas — 1 065 lignes pour sept jours de vie,
  // c'est de la place perdue et des jetons fantômes dans l'archive livrée
  run("DELETE FROM sessions WHERE expires_at < datetime('now')");
  const token = await createSession(user.id, req.headers.get('user-agent') ?? '');

  logAudit({
    userId: user.id,
    userName: user.name,
    action: 'login',
    entityType: 'session',
    entityId: user.id,
    entityLabel: user.email,
    details: { ip: req.headers.get('x-forwarded-for') ?? 'local' },
  });

  const { password_hash, ...safe } = user;
  // `fallback_token` is only issued when HSEE_ALLOW_URL_SID=1 (sandboxed preview iframes).
  const payload = urlSidEnabled() ? { user: safe, fallback_token: token } : { user: safe };
  const res = ok(payload);
  res.headers.append('set-cookie', sessionSetCookie(token, req));
  return res;
});
