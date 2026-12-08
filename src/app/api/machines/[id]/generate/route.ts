import { NextRequest } from "next/server";
import { bad, ok, readJson, secured } from "@/lib/api";
import { EDIT_ROLES } from "@/lib/roles";
import { generatePair } from "@/lib/machines-db";

/**
 * POST /api/machines/[id]/generate — produit la fiche de sécurité au poste ET la checklist qui en
 * découle, à partir du manuel joint au dossier de la machine. Corps : `{ document_id?, ai? }`.
 *
 * Deux choses sont voulues dans le résultat :
 *  - le document naît `draft` : c'est le responsable HSEE qui le valide, jamais le générateur
 *    (SEC-05 — une production non déterministe ne peut pas s'auto-valider) ;
 *  - `ai: true` n'ajoute que des mesures de prévention, marquées « proposition IA, à valider ».
 *    L'IA ne crée aucun danger : un risque sans preuve dans le manuel n'a rien à faire sur une
 *    fiche affichée au poste. Sans fournisseur configuré, la génération se fait sur les seules
 *    règles de la plateforme, et le champ `ai` de la réponse dit pourquoi.
 */
export const POST = secured(EDIT_ROLES, async (req: NextRequest, { params, user }) => {
  const { id } = await params;
  const body = await readJson(req);
  if (!body || typeof body !== "object") return bad("Corps de requête illisible.");
  const wantAi = body.ai === true || body.ai === "1" || body.ai === 1;
  const res = await generatePair(user, Number(id), {
    documentId: body.document_id ? Number(body.document_id) : null,
    useAi: wantAi,
  });
  return ok(res, { status: 201 });
});
