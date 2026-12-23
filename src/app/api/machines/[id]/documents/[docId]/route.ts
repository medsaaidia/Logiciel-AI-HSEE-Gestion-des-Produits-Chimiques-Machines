import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import { bad, ok, secured } from "@/lib/api";
import { EDIT_ROLES, MANAGE_ROLES } from "@/lib/roles";
import { get, uploadFile } from "@/lib/db";
import { own } from "@/lib/scope";
import { deleteDocument } from "@/lib/machines-db";
import { logAudit } from "@/lib/audit";
import { DOC_KIND_FR } from "@/lib/machines";

/**
 * GET /api/machines/[id]/documents/[docId] — le fichier lui-même (manuel, plan, photo, vidéo).
 * `?download=1` force le téléchargement, sinon la réponse est `inline` pour que l'écran puisse
 * afficher un aperçu du plan ou de la photo. Le chemin lu sur le disque vient de `uploadFile`,
 * jamais du contenu de la base : un nom stocké avec un `../` ne peut donc pas sortir du dossier.
 */
const INLINE_SAFE_MIMES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'video/mp4', 'video/webm']);

export const GET = secured([], async (req: NextRequest, { params, user }) => {
  const { id, docId } = await params;
  const d = own.machineDoc(user, Number(docId));
  if (d.machine_id !== Number(id)) return bad("Ce document n'appartient pas à cette machine.", 404);
  const doc = get<any>("SELECT * FROM machine_documents WHERE id = ?", d.id);
  if (req.nextUrl.searchParams.get("meta") === "1") return ok({ item: doc });
  const onDisk = uploadFile(doc.file_path);
  if (!onDisk) return bad(`Fichier introuvable sur le serveur (${doc.file_name}) — retéléversez-le.`, 410);
  const buf = fs.readFileSync(onDisk);
  const rawMime = String(doc.mime_type || (DOC_KIND_FR[doc.kind]?.mime[0] ?? "application/octet-stream")).toLowerCase();
  const safeMime = INLINE_SAFE_MIMES.has(rawMime) ? rawMime : "application/octet-stream";
  const inline = req.nextUrl.searchParams.get("download") !== "1" && safeMime !== "application/octet-stream";
  logAudit({
    userId: user.id, userName: user.name, action: inline ? "view" : "download", entityType: "machine_document",
    entityId: doc.id, entityLabel: `${doc.file_name}`, details: { machine_id: doc.machine_id, bytes: buf.length },
  });
  return new NextResponse(buf as any, {
    headers: {
      "Content-Type": safeMime,
      "Content-Length": String(buf.length),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${String(doc.file_name).replace(/[^\w.\- ()]/g, "_")}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    },
  });
});

/** DELETE /api/machines/[id]/documents/[docId] — retrait d'un document (et du fichier). */
export const DELETE = secured(MANAGE_ROLES, async (_req: NextRequest, { params, user }) => {
  const { id, docId } = await params;
  const d = own.machineDoc(user, Number(docId));
  if (d.machine_id !== Number(id)) return bad("Ce document n'appartient pas à cette machine.", 404);
  return ok(deleteDocument(user, d.id));
});
