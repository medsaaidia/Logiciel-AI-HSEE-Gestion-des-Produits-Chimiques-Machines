import { cookies } from 'next/headers';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { get, run, all } from './db';
import type { Role, SessionUser, User } from './types';

export {
  ROLE_LABELS, ROLE_RANK, ALL_ROLES, EDIT_ROLES, STOCK_EDIT_ROLES, MANAGE_ROLES, ADMIN_ROLES, COUNTRY_ROLES,
  canEdit, canEditStock, canManage, isAdmin, canViewCountry, isZoneBound,
} from './roles';

const COOKIE = 'hsee_session';
const SESSION_DAYS = 7;

export async function hashPassword(pw: string): Promise<string> {
  return bcrypt.hash(pw, 10);
}

export async function verifyPassword(pw: string, hash: string): Promise<boolean> {
  return bcrypt.compare(pw, hash);
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(COOKIE)?.value;
  if (!token) return null;
  const row = get<{ user: string; expires_at: string }>(
    `SELECT u.*, s.expires_at as expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`,
    token
  );
  if (!row) return null;
  const expiry = Date.parse(row.expires_at.endsWith('Z') ? row.expires_at : row.expires_at + 'Z');
  if (!Number.isFinite(expiry) || expiry < Date.now()) {
    run('DELETE FROM sessions WHERE token = ?', token);
    return null;
  }
  const { expires_at, password_hash, ...user } = row as any; // never expose the hash
  if (!user.active) return null;
  return user as SessionUser;
}

export async function createSession(userId: number, userAgent = ''): Promise<string> {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000).toISOString();
  run('INSERT INTO sessions (token, user_id, expires_at, user_agent) VALUES (?,?,?,?)', token, userId, expires, userAgent);
  return token;
}

export async function setSessionCookie(token: string) {
  const store = await cookies();
  store.set(COOKIE, token, {
    httpOnly: true,
    // 'none' + secure is required for the session cookie to work when the app
    // is embedded in a cross-site iframe (Arena live preview). Browsers accept
    // Secure cookies on http://localhost too, so local dev keeps working.
    sameSite: 'none',
    secure: true,
    path: '/',
    maxAge: SESSION_DAYS * 86400,
  });
}

/** Raw Set-Cookie for the session token.
 *  `Partitioned` (CHIPS) makes the cookie survive inside the cross-site
 *  preview iframe even when the browser blocks unpartitioned third-party
 *  cookies; `SameSite=None; Secure` are required companions for CHIPS.
 *  Also works normally on top-level tabs and http://localhost. */
export function sessionSetCookie(token: string): string {
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000).toUTCString();
  return `${COOKIE}=${token}; Expires=${expires}; Max-Age=${SESSION_DAYS * 86400}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned`;
}

export function sessionClearCookie(): string {
  return `${COOKIE}=; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=None; Partitioned`;
}

export async function destroySession() {
  const store = await cookies();
  const token = store.get(COOKIE)?.value;
  if (token) run('DELETE FROM sessions WHERE token = ?', token);
  // Response cookie clearing is done by the logout route (sessionClearCookie)
  // so the Partitioned attribute is preserved.
}



/** Returns the user if authenticated and holding one of the roles (or any role if omitted) */
export async function requireUser(...roles: Role[]): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new AuthError(401, 'Authentication required');
  if (roles.length && !roles.includes(user.role)) throw new AuthError(403, 'Insufficient permissions');
  return user;
}

export class AuthError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function findUserByEmail(email: string): User | undefined {
  return get<User>('SELECT * FROM users WHERE email = ?', email.toLowerCase().trim());
}

export function listUsers(): SessionUser[] {
  return all<Omit<User, 'password_hash'>>('SELECT id,name,email,role,site_code,department,phone,active,created_at,updated_at FROM users ORDER BY id') as any;
}
