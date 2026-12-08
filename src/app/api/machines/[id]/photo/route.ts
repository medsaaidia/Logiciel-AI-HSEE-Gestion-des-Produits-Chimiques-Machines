import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import { get, uploadFile } from "@/lib/db";
import { own } from "@/lib/scope";
import { bad, ok, secured } from "@/lib/api";
import { EDIT_ROLES } from "@/lib/roles";
import { setMachinePhoto } from "@/lib/machines-db";

/** Private gallery image; no audit entry per thumbnail view. */
export const GET = secured([], async (_req: NextRequest, { params, user }) => {
  const { id } = await params; const m = own.machine(user, Number(id));
  const d = get<{ file_path:string; file_name:string }>(`SELECT d.file_path,d.file_name FROM machines m
    JOIN machine_documents d ON d.id = COALESCE(
      (SELECT x.id FROM machine_documents x WHERE x.id = m.photo_doc_id AND x.machine_id = m.id),
      (SELECT x.id FROM machine_documents x WHERE x.machine_id = m.id AND x.kind='photo' ORDER BY x.id DESC LIMIT 1))
    WHERE m.id = ?`, m.id);
  const file = uploadFile(d?.file_path);
  if (!file) return bad("Photo non disponible.",404);
  const data=fs.readFileSync(file);
  const png=data.length>=8 && data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const jpeg=data.length>=3 && data[0]===0xff && data[1]===0xd8 && data[2]===0xff;
  if(!png && !jpeg) return bad("Photo illisible ou non prise en charge.",415);
  return new NextResponse(new Uint8Array(data),{headers:{"Content-Type":png?"image/png":"image/jpeg","Content-Length":String(data.length),"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
});

/**
 * POST /api/machines/[id]/photo — dire quelle pièce jointe la page au poste montre comme « Photo : ».
 *
 * `{ document_id: n }` fige le choix (une figure extraite du manuel, une photo du poste prise à la
 * smartphone…) ; `{ document_id: null }` rend la main au dossier, qui garde la dernière image jointe.
 * Le document doit appartenir à la machine et être une image PNG ou JPEG : la page A4 n'imprime que
 * ces deux formats, alors le refuser ici vaut mieux qu'une case vide à l'impression.
 */
export const POST = secured(EDIT_ROLES, async (req: NextRequest, { params, user }) => {
  const { id } = await params;
  const body = await req.json().catch(() => ({} as any));
  if (!body || typeof body !== "object" || !("document_id" in body)) {
    return bad("Corps attendu : { document_id: <identifiant> | null }.");
  }
  const raw = (body as any).document_id;
  const docId = raw === null || raw === "" ? null : Number(raw);
  if (docId !== null && !Number.isInteger(docId)) return bad("Identifiant de document attendu (entier) ou null.");
  try {
    return ok({ item: setMachinePhoto(user, Number(id), docId) });
  } catch (e: any) {
    return bad(String(e?.message ?? e).slice(0, 300), e instanceof Error && /404|introuvable/i.test(String(e.message)) ? 404 : 400);
  }
});
