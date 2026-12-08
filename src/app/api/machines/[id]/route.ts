import { NextRequest } from "next/server";
import { bad, ok, readJson, secured } from "@/lib/api";
import { EDIT_ROLES, MANAGE_ROLES } from "@/lib/roles";
import { deleteMachine, getMachine, listChecklists, listDocuments, listFiches, updateMachine } from "@/lib/machines-db";

/** GET /api/machines/[id] — la machine, ses documents, ses fiches et ses checklists. */
export const GET = secured([], async (_req: NextRequest, { params, user }) => {
  const { id } = await params;
  const machine = getMachine(user, Number(id));
  return ok({
    machine,
    documents: listDocuments(user, machine.id),
    fiches: listFiches(user, machine.id),
    checklists: listChecklists(user, machine.id).map(c => ({
      id: c.id, title: c.title, version: c.version, status: c.status, created_at: c.created_at,
      created_by: c.created_by, source_fiche_id: c.source_fiche_id, items: c.parsed?.items?.length ?? 0,
      groups: c.parsed?.groups ?? [], coverage: c.parsed?.coverage ?? {},
    })),
  });
});

/** PATCH /api/machines/[id] — mise à jour du registre (les champs non fournis restent tels quels). */
export const PATCH = secured(EDIT_ROLES, async (req: NextRequest, { params, user }) => {
  const { id } = await params;
  const body = await readJson(req);
  if (!body || typeof body !== "object") return bad("Corps de requête illisible.");
  return ok(updateMachine(user, Number(id), body));
});

/**
 * DELETE /api/machines/[id] — retrait du parc. Documents, fiches et checklists partent avec la
 * machine (cascade), les fichiers sont supprimés du disque ; la main courante, elle, garde la trace.
 */
export const DELETE = secured(MANAGE_ROLES, async (_req: NextRequest, { params, user }) => {
  const { id } = await params;
  return ok(deleteMachine(user, Number(id)));
});
