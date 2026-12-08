import { NextRequest } from "next/server";
import { bad, ok, secured } from "@/lib/api";
import { EDIT_ROLES } from "@/lib/roles";
import { listDocuments, storeDocument } from "@/lib/machines-db";
import { DOC_KIND_FR, MACHINE_DOC_KINDS } from "@/lib/machines";

const MAX_BYTES = 40 * 1024 * 1024;   // un scan de manuel de 300 pages dépasse largement 20 Mo

/** GET /api/machines/[id]/documents — la liasse documentaire de la machine. */
export const GET = secured([], async (_req: NextRequest, { params, user }) => {
  const { id } = await params;
  return ok({ items: listDocuments(user, Number(id)), kinds: MACHINE_DOC_KINDS });
});

/**
 * POST /api/machines/[id]/documents — téléversement (multipart : `file` + `kind`, `title`,
 * `version`, `language`, `issuer`). Le texte est extrait à la volée pour les types analysables :
 * c'est lui qui nourrira la fiche de sécurité et la checklist, et son nombre de caractères est
 * enregistré pour que l'on sache qu'un manuel scanné n'a rien donné à lire.
 */
export const POST = secured(EDIT_ROLES, async (req: NextRequest, { params, user }) => {
  const { id } = await params;
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return bad("Aucun fichier reçu : le champ « file » est obligatoire en multipart.");
  if (!file.size) return bad("Fichier vide.");
  if (file.size > MAX_BYTES) return bad(`Fichier trop volumineux (${(file.size / 1048576).toFixed(1)} Mo) — limite ${MAX_BYTES / 1048576} Mo.`);
  const kind = String(form?.get("kind") ?? "manual");
  if (!DOC_KIND_FR[kind]) return bad(`Type de document inconnu : « ${kind} ». Types attendus : ${MACHINE_DOC_KINDS.join(", ")}.`);
  const buf = Buffer.from(await file.arrayBuffer());
  const res = await storeDocument({
    user, machineId: Number(id), kind,
    title: String(form?.get("title") ?? "") || file.name.replace(/\.[a-z0-9]+$/i, ""),
    version: String(form?.get("version") ?? "1.0"),
    language: String(form?.get("language") ?? "fr"),
    issuer: String(form?.get("issuer") ?? ""),
    fileName: file.name, mime: file.type, buffer: buf,
  });
  return ok(res, { status: 201 });
});
