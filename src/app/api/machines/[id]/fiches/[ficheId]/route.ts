import { NextRequest } from "next/server";
import { bad, ok, readJson, secured } from "@/lib/api";
import { EDIT_ROLES } from "@/lib/roles";
import { editFichePoste, getFiche } from "@/lib/machines-db";

/** GET /api/machines/[id]/fiches/[ficheId] — la fiche décodée (risques, prévention, EPI, LOTO…). */
export const GET = secured([], async (_req: NextRequest, { params, user }) => {
  const { id, ficheId } = await params;
  const fiche = getFiche(user, Number(ficheId));
  if (fiche.machine_id !== Number(id)) return bad("Cette fiche n'appartient pas à cette machine.", 404);
  return ok({ item: fiche });
});

/**
 * PATCH /api/machines/[id]/fiches/[ficheId] — corriger la page au poste avant de l'imprimer.
 *
 * L'annexe 5 est une feuille que l'on remplit à la main avant de l'afficher devant l'opérateur. Le
 * générateur pose ce que le dossier et le manuel contiennent ; cet endpoint laisse l'agent de
 * terrain corriger les rubriques imprimées — description, douze cases de dangers et leurs
 * pictogrammes, EPI, consignes, réflexes de secours, produits, repères des deux boutons, photo.
 * Ce qui engage la plante hors de la machine (numéros d'urgence, classification, emplacement) n'est
 * pas éditable ici : il se corrige à sa source, pour que deux pages ne disent jamais deux choses
 * différentes. Une fiche validée ou refusée est fermée à la correction.
 */
export const PATCH = secured(EDIT_ROLES, async (req: NextRequest, { params, user }) => {
  const { id, ficheId } = await params;
  const body = await readJson(req);
  const fiche = getFiche(user, Number(ficheId));
  if (fiche.machine_id !== Number(id)) return bad("Cette fiche n'appartient pas à cette machine.", 404);
  try {
    return ok({ item: editFichePoste(user, fiche.id, body ?? {}) });
  } catch (e: any) {
    const msg = String(e?.message ?? e).slice(0, 400);
    const status = /409|validée|tranch/.test(msg) ? 409 : /404/.test(msg) ? 404 : 400;
    return bad(msg, status);
  }
});
