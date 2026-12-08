import { NextRequest } from "next/server";
import { bad, ok, readJson, secured } from "@/lib/api";
import { MANAGE_ROLES } from "@/lib/roles";
import { getFiche, reviewFiche } from "@/lib/machines-db";

/**
 * POST /api/machines/[id]/fiches/[ficheId]/review — le responsable HSEE valide ou refuse la fiche
 * générée (`{ action: 'validate' | 'reject', note? }`). Un refus doit être motivé.
 *
 * Une fiche refusée ou validée reste au dossier : ce qui a été produit ne s'efface pas, la
 * décision et son auteur sont tracés. C'est ce qui permet d'afficher « v2 validée par … » au poste
 * sans perdre la trace de la v1 brouillon.
 */
export const POST = secured(MANAGE_ROLES, async (req: NextRequest, { params, user }) => {
  const { id, ficheId } = await params;
  const body = await readJson(req);
  const action = String(body?.action ?? "");
  if (action !== "validate" && action !== "reject") return bad("Action attendue : « validate » ou « reject ».");
  if (action === "reject" && !String(body?.note ?? "").trim()) {
    return bad("Un refus se motive : la note dit au rédacteur ce qui manque pour que la fiche soit republiée.");
  }
  const fiche = getFiche(user, Number(ficheId));
  if (fiche.machine_id !== Number(id)) return bad("Cette fiche n'appartient pas à cette machine.", 404);
  if (fiche.status !== "draft") return bad(`La fiche est déjà « ${fiche.status} » : un document tranché ne se re-valide pas, générez une nouvelle version.`);
  return ok(reviewFiche(user, fiche.id, action as "validate" | "reject", String(body?.note ?? "")));
});
