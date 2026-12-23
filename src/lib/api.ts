import { NextRequest, NextResponse } from 'next/server';
import { AuthError, requireUser } from './auth';
import type { Role, SessionUser } from './types';

export type Ctx = { params: Promise<Record<string, string>>; user: SessionUser };
export type RouteFn = (req: NextRequest, ctx: Ctx) => Promise<Response> | Response;

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Une écriture n'est acceptée que si elle vient de la page elle-même.
 *
 * Le cookie de session est posé en `SameSite=None; Secure` — c'est ce qui fait fonctionner
 * l'application dans un iframe tiers (aperçu du serveur, portail de l'établissement) — et ce même
 * attribut laisse un onglet ouvert sur une autre adresse envoyer un POST avec la session du poste.
 * Comparer `Origin` à l'hôte appelé ferme ce chemin sans rien demander de plus.
 *
 * Deux renoncements assumés, sinon la plateforme se ferme à ce qu'elle dessert déjà :
 *  · une requête **sans** en-tête `Origin` passe : c'est le cas de `curl`, de la tâche planifiée
 *    Windows et des intégrations qui portent le jeton — un navigateur, lui, envoie toujours `Origin`
 *    sur une méthode non sûre en CORS ;
 *  · une origine **absente du Host** est refusée, ce qui laisse passer le même nom d'hôte avec un
 *    port différent : les installations derrière un reverse proxy qui réécrit `Host` sont donc à
 *    vérifier au premier déploiement (le test §C de `npm run test:pages` le prouve sur le serveur réel).
 */
/**
 * Normalise a candidate origin (scheme + hostname + effective port).
 * Uses `URL` so IPv6 literals like `[::1]:3000` and default ports (`80`/`443`) parse cleanly.
 */
function parseOrigin(raw: string, fallbackProto = 'http'): string | null {
  try {
    const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw);
    const u = new URL(hasScheme ? raw : `${fallbackProto}://${raw}`);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.origin.toLowerCase();
  } catch {
    return null;
  }
}

function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true;                       // curl, tâche planifiée, intégration au jeton
  const want = parseOrigin(origin);
  if (!want) return false;                        // Origine mal formée ou schéma non HTTP(S)

  const proto = (req.headers.get('x-forwarded-proto')?.split(',')[0].trim() || req.nextUrl.protocol.replace(':', '') || 'http').toLowerCase();
  const safeProto = proto === 'https' ? 'https' : 'http';
  const allowed = new Set<string>();
  for (const h of [req.headers.get('x-forwarded-host'), req.headers.get('host')]) {
    const first = h?.split(',')[0].trim();
    if (!first) continue;
    const o = parseOrigin(first, safeProto);
    if (o) allowed.add(o);
  }
  if (allowed.has(want)) return true;

  const extra = [
    ...(process.env.HSEE_ALLOWED_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean),
    ...(process.env.HSEE_APP_URL ? [process.env.HSEE_APP_URL.trim()] : []),
  ];
  for (const entry of extra) {
    const o = parseOrigin(entry, safeProto);
    if (o) allowed.add(o);
  }
  return allowed.has(want);
}

/** Wrap a route handler with authentication (+ optional role allow-list) and error handling. */
export function secured(roles: Role[] | undefined, fn: RouteFn) {
  return async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
    try {
      if (UNSAFE.has(req.method) && !sameOrigin(req)) {
        return NextResponse.json(
          { error: 'Cross-origin write refused: this endpoint only accepts requests from the application itself.' },
          { status: 403 },
        );
      }
      const user = await requireUser(...(roles ?? []));
      return await fn(req, { params: ctx.params, user });
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export function publicRoute(fn: RouteFn) {
  return async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
    try {
      const user = { id: 0 } as SessionUser;
      return await fn(req, { params: ctx.params, user });
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export function errorResponse(e: unknown) {
  if (e instanceof AuthError) {
    return NextResponse.json({ error: e.message }, { status: e.status });
  }
  const status = typeof (e as any)?.status === 'number' ? (e as any).status : 0;
  if (status >= 400 && status < 500) {
    const msg = e instanceof Error && e.message ? e.message : 'Request rejected';
    return NextResponse.json({ error: msg }, { status });
  }
  console.error('[api]', e);
  return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
}

export function bad(msg: string, status = 400) {
  return NextResponse.json({ error: msg }, { status });
}

export function ok(data: any, init?: ResponseInit) {
  return NextResponse.json(data, init);
}

export async function readJson(req: NextRequest): Promise<any> {
  try {
    return await req.json();
  } catch {
    return {};
  }
}
