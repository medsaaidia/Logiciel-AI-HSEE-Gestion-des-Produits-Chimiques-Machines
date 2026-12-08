import { NextRequest } from "next/server";
import { bad, ok, secured } from "@/lib/api";
import { getChecklist } from "@/lib/machines-db";

/** GET /api/machines/[id]/checklists/[checklistId] — la checklist générée (points de contrôle décodés). */
export const GET = secured([], async (_req: NextRequest, { params, user }) => {
  const { id, checklistId } = await params;
  const cl = getChecklist(user, Number(checklistId));
  if (cl.machine_id !== Number(id)) return bad("Cette checklist n’appartient pas à cette machine.", 404);
  return ok({ item: cl });
});
