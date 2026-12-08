import { NextRequest } from "next/server";
import { bad, ok, secured } from "@/lib/api";
import { EDIT_ROLES } from "@/lib/roles";
import { own } from "@/lib/scope";
import { adoptStaged } from "@/lib/machine-attachments";

/**
 * POST /api/machines/[id]/attachments — `{ tokens: ["…"] }` : verser au dossier de la machine les
 * fichiers téléversés avant elle (`POST /api/machines/attachments`).
 *
 * Deux usages : le formulaire de création, qui a besoin d'un `id` avant de pouvoir joindre (il
 * enregistre la machine puis appelle ici), et une machine déjà au dossier dont on vient d'avoir la
 * photo ou la notice. Un jeton expiré ne fait pas échouer l'opération : la réponse le dit dans
 * `warnings`, et ce qui a pu être joint l'est.
 */
export const POST = secured(EDIT_ROLES, async (req: NextRequest, { params, user }) => {
  const { id } = await params;
  const body = await req.json().catch(() => ({}) as any);
  const tokens = Array.isArray(body?.tokens) ? body.tokens : [];
  if (!tokens.length) return bad("Corps attendu : { tokens: [« jeton »] }.");
  const m = own.machine(user, Number(id));
  if (!m) return bad("Machine introuvable dans votre périmètre.", 404);
  const res = await adoptStaged(user, m.id, tokens);
  return ok({
    attached: res.attached, warnings: res.warnings,
    attached_count: res.attached.length,
  }, { status: res.attached.length ? 201 : 200 });
});
