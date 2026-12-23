import { NextRequest, NextResponse } from 'next/server';

/**
 * Session resolution with a URL-token fallback.
 *
 * Order:
 *  1. A real browser cookie exists      → pass through (normal, first-party flow).
 *  2. `?sid=<64-hex session token>`     → inject the session into the request
 *     cookies so downstream server components / route handlers see it, and try
 *     to persist a real (Partitioned) cookie as a bonus.
 *  3. No sid in the query but the        → 307 redirect appending the sid so the
 *     Referer carries one                address bar (and every future Referer)
 *                                         keeps carrying it.
 *  4. Nothing at all                     → public routes pass, protected pages
 *                                         redirect to /login, APIs return 401.
 *
 * This makes the app fully usable inside sandboxed/cross-site preview iframes
 * where the browser refuses to store cookies at all.
 */

const COOKIE = 'hsee_session';
const HEX64 = /^[a-f0-9]{64}$/;

const isToken = (t: string | null | undefined): t is string => !!t && HEX64.test(t);
const allowUrlSid = () => process.env.HSEE_ALLOW_URL_SID === '1';

function mergeCookieHeader(existing: string | null, token: string): string {
  const pairs = (existing ?? '')
    .split(';')
    .map(p => p.trim())
    .filter(p => p && !p.startsWith(`${COOKIE}=`));
  pairs.push(`${COOKIE}=${token}`);
  return pairs.join('; ');
}

function sessionSetCookie(token: string): string {
  const maxAge = 7 * 86400;
  const expires = new Date(Date.now() + maxAge * 1000).toUTCString();
  return `${COOKIE}=${token}; Expires=${expires}; Max-Age=${maxAge}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned`;
}

export function middleware(req: NextRequest) {
  const url = req.nextUrl;
  const path = url.pathname;

  // 1) Browser has a working cookie → nothing to do.
  const cookieToken = req.cookies.get(COOKIE)?.value;
  if (isToken(cookieToken)) return NextResponse.next();

  // 2–3) Opt-in URL-borne session fallback for sandboxed preview iframes only.
  if (allowUrlSid()) {
    const sid = url.searchParams.get('sid');
    if (isToken(sid)) {
      const headers = new Headers(req.headers);
      headers.set('cookie', mergeCookieHeader(req.headers.get('cookie'), sid));
      const res = NextResponse.next({ request: { headers } });
      res.headers.append('set-cookie', sessionSetCookie(sid));
      return res;
    }

    const ref = req.headers.get('referer');
    if (ref) {
      try {
        const refSid = new URL(ref).searchParams.get('sid');
        if (isToken(refSid)) {
          const next = url.clone();
          next.searchParams.set('sid', refSid);
          return NextResponse.redirect(next, 307);
        }
      } catch {
        /* ignore malformed referers */
      }
    }
  }

  // 4) No session anywhere.
  const isPublic =
    path === '/' ||
    path === '/login' ||
    path.startsWith('/api/auth/login') ||
    path.startsWith('/api/auth/logout') ||
    path.startsWith('/api/auth/me') ||
    // The scheduler endpoint carries its own shared secret (`x-hsee-token` compared against
    // HSEE_ALERT_TOKEN inside the route) and answers 401/403 by itself: Windows Task
    // Scheduler runs as the machine account and has no session cookie to offer.
    path === '/api/alerts/run';
  if (isPublic) return NextResponse.next();

  if (path.startsWith('/api/')) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }
  const login = url.clone();
  login.pathname = '/login';
  login.search = '';
  return NextResponse.redirect(login);
}

export const config = {
  // Run on pages and APIs, but never on build assets or static files.
  matcher: ['/((?!_next/|.*\\.(?:png|jpg|jpeg|gif|svg|ico|css|js|map|woff2?|txt|pdf)$).*)'],
};
