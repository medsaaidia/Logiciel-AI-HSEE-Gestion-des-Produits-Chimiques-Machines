import { NextRequest } from "next/server";
import { bad, ok, readJson, secured } from "@/lib/api";
import { EDIT_ROLES } from "@/lib/roles";
import { adoptStaged } from "@/lib/machine-attachments";
import { createMachine, listMachines, peekRef } from "@/lib/machines-db";
import { MACHINE_FAMILIES, MACHINE_STATUSES } from "@/lib/machines";

/**
 * GET /api/machines — le registre du parc, dans le périmètre du compte (plante ou pays).
 * Filtres : `q` (nom, référence, constructeur, modèle, n° de série, emplacement), `family`,
 * `status`, `location`, `sous_site`, `zone`, `non_classees`, `site`. Un compte planté ne peut pas
 * voir une autre plante : le filtre est borné par `siteScope`, pas par la bonne volonté de
 * l'appelant.
 * La réponse porte `peek_ref` (référence que le formulaire pré-remplit) et les vocabulaires,
 * pour que l'écran ne puisse pas proposer une famille que la base refuserait.
 */
export const GET = secured([], async (req: NextRequest, { user }) => {
  const p = req.nextUrl.searchParams;
  const res = listMachines(user, {
    q: p.get("q") ?? "", family: p.get("family") ?? "", status: p.get("status") ?? "",
    site: p.get("site"), locationId: p.get("location") ? Number(p.get("location")) : null,
    // le classement du parc : sous-site (propre à la plante) puis zone de process (commune)
    subsiteId: p.get("sous_site") ? Number(p.get("sous_site")) : null,
    zoneId: p.get("zone") ? Number(p.get("zone")) : null,
    unclassified: p.get("non_classees") === "1",
  });
  const rawLimit = Number(p.get("limit"));
  const limit = Math.min(500, Math.max(1, Number.isFinite(rawLimit) && rawLimit > 0 ? Math.trunc(rawLimit) : 200));
  const rawPage = Number(p.get("page"));
  const page = Math.max(1, Number.isFinite(rawPage) && rawPage > 0 ? Math.trunc(rawPage) : 1);
  return ok({
    ...res,
    items: res.items.slice((page - 1) * limit, page * limit),
    limit, page,
    peek_ref: peekRef(user, p.get("site")),
    vocabularies: { families: MACHINE_FAMILIES, statuses: MACHINE_STATUSES },
  });
});

/**
 * POST /api/machines — enregistrement d'une machine (rôles d'encadrement).
 *
 * `attachments` : les jetons des fichiers téléversés avant l'enregistrement
 * (`POST /api/machines/attachments`) — la photo du poste et le manuel d'utilisation, pour qu'une
 * machine nouvelle n'arrive pas au dossier vide et que sa fiche au soit imprimable immédiatement.
 * L'ordre compte : la ligne du registre est écrite d'abord (elle est la clé à laquelle la pièce
 * jointe se rattache), les fichiers sont adoptés ensuite. Un fichier qui n'a pas pu être joint ne
 * défait pas l'enregistrement de la machine — il remonte en avertissement, et le dossier de la
 * machine reste l'endroit où le reprendre.
 */
export const POST = secured(EDIT_ROLES, async (req: NextRequest, { user }) => {
  const body = await readJson(req);
  if (!body || typeof body !== "object" || Object.keys(body).length === 0) {
    return bad("Corps de requête illisible : aucun champ reçu.");
  }
  const created = createMachine(user, body);
  const tokens = Array.isArray(body.attachments) ? body.attachments : [];
  if (!tokens.length) return ok(created, { status: 201 });
  const attached = await adoptStaged(user, created.id, tokens);
  return ok({
    ...created,
    warnings: [...created.warnings, ...attached.warnings],
    attached: attached.attached.map(a => ({ kind: a.kind, document_id: a.document_id, name: a.name })),
  }, { status: 201 });
});
