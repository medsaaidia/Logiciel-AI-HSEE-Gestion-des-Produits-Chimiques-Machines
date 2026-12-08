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
/** Un hôte, sans le port par défaut du protocole, pour que https://site et https://site:443 comptent pareil. */
function normHost(host: string, proto: string): string {
  const [name, port] = host.toLowerCase().split(':');
  if (!port) return name;
  const defaut = (proto === 'https' && port === '443') || (proto !== 'https' && port === '80');
  return defaut ? name : `${name}:${port}`;
}

function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true;                       // curl, tâche planifiée, intégration au jeton
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    return false;                                  // Origine mal formée : on refuse
  }
  const want = normHost(u.host, u.protocol.replace(':', ''));
  // `nextUrl` n'est pas fiable ici : il est reconstruit après les réécritures du middleware (le
  // `?sid=` de reprise de session) et ne rend pas le nom tapé par le navigateur. Ce sont les
  // en-têtes qui disent d'où la requête croit venir — le proxy d'entrée est admis, lui aussi.
  const proto = req.headers.get('x-forwarded-proto') ?? (req.nextUrl.protocol.replace(':', '') || 'http');
  const hosts = [req.headers.get('x-forwarded-host'), req.headers.get('host')]
    .filter((h): h is string => !!h)
    .map(h => normHost(h, proto));
  if (hosts.includes(want)) return true;
  const wantName = want.split(':')[0];
  // un proxy qui change le port (TLS en amont, serveur d'atelier derrière un passeur) ne doit pas
  // fermer l'écriture : le nom d'hôte seul fait foi. Une origine *différente* reste refusée.
  if (hosts.some(h => h.split(':')[0] === wantName)) return true;
  // et l'installation peut nommer elle-même les origines qu'elle admet (portail de l'établissement,
  // réécriture d'hôte) : une liste séparée par virgules dans .env.local, plus l'URL publique déjà
  // déclarée pour les liens des courriels — un montage derrière un passeur (aperçu, portail) change
  // l'hôte vu par le serveur sans changer l'adresse que le navigateur croit appeler
  const extra = [
    ...(process.env.HSEE_ALLOWED_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean),
    ...(process.env.HSEE_APP_URL ? [process.env.HSEE_APP_URL] : []),
  ];
  if (extra.length) {
    const names = extra.map(s => { try { return normHost(new URL(s).host, new URL(s).protocol.replace(':', '')); } catch { return normHost(s, 'http'); } });
    if (names.includes(want) || names.some(n => n.split(':')[0] === wantName)) return true;
  }
  return false;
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
  console.error('[api]', e);
  const msg = e instanceof Error ? e.message : 'Internal server error';
  return NextResponse.json({ error: msg }, { status: 500 });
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
