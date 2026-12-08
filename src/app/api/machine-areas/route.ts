import { NextRequest } from 'next/server';
import { bad, ok, readJson, secured } from '@/lib/api';
import { EDIT_ROLES } from '@/lib/roles';
import { AREA_KIND_FR } from '@/lib/machine-areas-labels';
import { areaNames, createArea, listAreas } from '@/lib/machine-areas';

/**
 * GET /api/machine-areas — le référentiel d'emplacements du parc.
 * `?kind=subsite|zone`, `?site=`, `?tous=1` pour voir aussi les entrées désactivées.
 * Un compte planté reçoit ses sous-sites et les zones communes ; jamais ceux d'à côté.
 */
export const GET = secured([], async (req: NextRequest, { user }) => {
  const p = req.nextUrl.searchParams;
  const kind = p.get('kind');
  if (kind && kind !== 'subsite' && kind !== 'zone') return bad('kind doit valoir « subsite » ou « zone »');
  const res = listAreas(user, {
    kind: (kind ?? '') as any,
    site: p.get('site'),
    includeInactive: p.get('tous') === '1' || p.get('tous') === 'true',
  });
  // les deux listes de choix en clair : une page d'import ou un écran sans hook peut les afficher
  // sans recompter les lignes, et un refus d'écriture peut citer les noms acceptables
  return ok({
    ...res,
    vocabularies: {
      kinds: AREA_KIND_FR,
      subsites: areaNames('subsite', res.site, 500),
      zones: areaNames('zone', res.site, 500),
    },
  });
});

/**
 * POST /api/machine-areas — ajout d'un emplacement (rôles d'encadrement).
 * Un sous-site porte la plante ; une zone de process est commune et se refuse aux comptes plantés
 * (elle imposerait son vocabulaire à toutes les autres plantes).
 */
export const POST = secured(EDIT_ROLES, async (req: NextRequest, { user }) => {
  const body = await readJson(req);
  if (!body || typeof body !== 'object') return bad('Corps de requête illisible.');
  try {
    return ok(createArea(user, body), { status: 201 });
  } catch (e: any) {
    if (e?.status) return bad(e.message, e.status);
    throw e;
  }
});
