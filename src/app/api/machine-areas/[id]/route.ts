import { NextRequest } from 'next/server';
import { bad, ok, readJson, secured } from '@/lib/api';
import { EDIT_ROLES } from '@/lib/roles';
import { deleteArea, updateArea } from '@/lib/machine-areas';
import type { Ctx } from '@/lib/api';

/**
 * PATCH /api/machine-areas/[id] — renommer, documenter, activer ou désactiver un emplacement.
 * Désactiver reste possible même si des machines y sont rattachées : elles gardent leur classement,
 * l'entrée disparaît simplement des choix de saisie. Une zone de process, elle, se modifie au niveau
 * pays ou administrateur — elle est commune aux plantes.
 */
export const PATCH = secured(EDIT_ROLES, async (req: NextRequest, { user, params }: Ctx) => {
  const { id } = await params;
  const body = await readJson(req);
  if (!body || typeof body !== 'object') return bad('Corps de requête illisible : aucun champ reçu.');
  try {
    return ok(updateArea(user, Number(id), body));
  } catch (e: any) {
    if (typeof e?.status === 'number') return bad(e.message, e.status);
    throw e;
  }
});

/**
 * DELETE /api/machine-areas/[id] — suppression refusée tant que l'emplacement porte des machines (409) :
 * effacer un « Hall 1 » réécrirait l'historique de tout ce qui y est installé. On reclasse, ou on désactive.
 */
export const DELETE = secured(EDIT_ROLES, async (_req: NextRequest, { user, params }: Ctx) => {
  const { id } = await params;
  try {
    return ok(deleteArea(user, Number(id)));
  } catch (e: any) {
    if (typeof e?.status === 'number') return bad(e.message, e.status);
    throw e;
  }
});
