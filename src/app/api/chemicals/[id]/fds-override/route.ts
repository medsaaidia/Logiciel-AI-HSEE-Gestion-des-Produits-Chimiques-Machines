import { NextRequest } from "next/server";
import { bad, ok, readJson, secured } from "@/lib/api";
import { get } from "@/lib/db";
import { EDIT_ROLES } from "@/lib/roles";
import { assertSite } from "@/lib/scope";
import { logAudit } from "@/lib/audit";
import { FDS_SECTIONS } from "@/lib/fds-override";
import { clearFdsOverride, readFdsOverride, writeFdsOverride } from "@/lib/fds-override-db";

/**
 * /api/chemicals/[id]/fds-override — la couche de correction de la FDS simplifiée, par produit.
 *
 * GET   le correctif enregistré (rubrique par rubrique) ;
 * PATCH `{ sections: { incendie: "…", secours: "…" } }` — remplace le texte des rubriques envoyées ;
 *       une rubrique envoyée vide est retirée du correctif, et un correctif sans rubrique annule la
 *       ligne : la fiche imprimée redevient exactement celle que la FDS du fournisseur autorise.
 * DELETE l'annule entièrement.
 *
 * Ce que le correctif ne touche pas, et ne peut pas toucher : les numéros d'urgence (réglages de la
 * plante, les mêmes que sur la page au poste machine), les pictogrammes GHS et la classification CLP,
 * qui se corrigent dans la fiche du produit — pour qu'une seule personne n'écrive pas une autre
 * dangerosité sur un papier affiché devant l'opérateur.
 */
async function chemical(user: any, id: number) {
  const chem = get<any>(`SELECT * FROM chemicals WHERE id = ?`, id);
  if (!chem) throw Object.assign(new Error("Produit introuvable."), { status: 404 });
  assertSite(user, chem.site_code);
  return chem;
}

export const GET = secured([], async (_req: NextRequest, { params, user }) => {
  const { id } = await params;
  try {
    const chem = await chemical(user, Number(id));
    const ovr = readFdsOverride(chem.id);
    return ok({
      item: {
        chemical_id: chem.id,
        ref: chem.ref,
        rubriques: FDS_SECTIONS.map(s => ({
          key: s.key, fr: s.fr, en: s.en, hint: s.hint,
          texte: ovr?.sections?.[s.key] ?? "",
          corrigee: !!(ovr?.sections?.[s.key] ?? "").trim(),
        })),
        edited_by: ovr?.by ?? "", edited_at: ovr?.at ?? "",
      },
    });
  } catch (e: any) {
    return bad(String(e?.message ?? e).slice(0, 300), Number(e?.status) || 400);
  }
});

export const PATCH = secured(EDIT_ROLES, async (req: NextRequest, { params, user }) => {
  const { id } = await params;
  const body = await readJson(req);
  try {
    const chem = await chemical(user, Number(id));
    const res = writeFdsOverride(chem.id, user, body);
    logAudit({
      userId: user.id, userName: user.name, action: "update", entityType: "chemical", entityId: chem.id,
      entityLabel: `FDS simplifiée corrigée — ${chem.ref}`,
      details: { rubriques: res.rubriques, edited_at: res.edited_at },
    });
    return ok({ item: { chemical_id: chem.id, ...res } });
  } catch (e: any) {
    return bad(String(e?.message ?? e).slice(0, 300), Number(e?.status) || 400);
  }
});

export const DELETE = secured(EDIT_ROLES, async (_req: NextRequest, { params, user }) => {
  const { id } = await params;
  try {
    const chem = await chemical(user, Number(id));
    const res = clearFdsOverride(chem.id);
    logAudit({
      userId: user.id, userName: user.name, action: "delete", entityType: "chemical", entityId: chem.id,
      entityLabel: `correctif de FDS simplifiée retiré — ${chem.ref}`, details: {},
    });
    return ok({ item: { chemical_id: chem.id, ...res } });
  } catch (e: any) {
    return bad(String(e?.message ?? e).slice(0, 300), Number(e?.status) || 400);
  }
});
