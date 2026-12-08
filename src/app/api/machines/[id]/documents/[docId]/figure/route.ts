import { NextRequest } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { bad, ok, secured } from "@/lib/api";
import { EDIT_ROLES } from "@/lib/roles";
import { get, UPLOAD_DIR } from "@/lib/db";
import { own } from "@/lib/scope";
import { extractFigureAsPhoto } from "@/lib/machines-db";
import { extractPageFigure } from "@/lib/pdf-figure";

/**
 * /api/machines/[id]/documents/[docId]/figure — la photo du poste, prise dans le manuel.
 *
 * GET  ?page=N — ce que la page N du manuel contient comme images : dimensions, octets, encodage, et
 *      ce qui a été écarté avec pourquoi. L'écran s'en sert pour laisser l'agent choisir LA figure,
 *      au lieu de prendre la première venue.
 * POST { page, candidate?, asPhoto? } — sort cette image du PDF, l'enregistre comme pièce jointe
 *      « photo » de la machine et (par défaut) la désigne comme la photo de la fiche au poste.
 *
 * Le fichier n'est pas ré-encodé quand le manuel le contient déjà en JPEG. Ce n'est pas une
 * économie : une photo de sécurité recodée perd les détails (le champ d'un garde-corps, la marque
 * d'un arête) que l'opérateur est censé reconnaître sur la page affichée devant lui.
 */
async function pdfFor(user: any, machineId: number, docId: number) {
  const m = own.machine(user, machineId);
  const d = own.machineDoc(user, docId);
  if (d.machine_id !== m.id) throw Object.assign(new Error("Ce document ne appartient pas à cette machine."), { status: 404 });
  const row = get<{ file_name: string; file_path: string; title: string; pages: number }>(
    `SELECT file_name, file_path, title, pages FROM machine_documents WHERE id = ?`, d.id);
  const onDisk = path.join(UPLOAD_DIR, path.basename(String(row?.file_path ?? "")));
  if (!row?.file_path || !fs.existsSync(onDisk)) {
    throw Object.assign(new Error(`Fichier introuvable sur le serveur (${row?.file_name ?? "document"}) — retéléversez le manuel.`), { status: 410 });
  }
  if (path.extname(onDisk).toLowerCase() !== ".pdf") {
    throw Object.assign(new Error("Explorer les figures n'est possible que depuis un manuel PDF."), { status: 400 });
  }
  return { m, d, row, bytes: fs.readFileSync(onDisk) };
}

export const GET = secured([], async (req: NextRequest, { params, user }) => {
  const { id, docId } = await params;
  const asked = Number(req.nextUrl.searchParams.get("page") ?? "1");
  try {
    const { row, bytes } = await pdfFor(user, Number(id), Number(docId));
    const report = await extractPageFigure(bytes, Number.isFinite(asked) && asked >= 1 ? Math.trunc(asked) : 1);
    return ok({
      item: {
        ...report,
        document_title: row.title || row.file_name,
        images: report.candidates.map((c, i) => ({
          rang: i, kind: c.kind, largeur: c.width, hauteur: c.height, octets: c.bytes.length, encodage: c.filter,
        })),
      },
    });
  } catch (e: any) {
    return bad(String(e?.message ?? e).slice(0, 300), Number(e?.status) || 400);
  }
});

export const POST = secured(EDIT_ROLES, async (req: NextRequest, { params, user }) => {
  const { id, docId } = await params;
  const body = await req.json().catch(() => ({} as any));
  const page = Number((body as any)?.page);
  if (!Number.isFinite(page) || page < 1) return bad("Numéro de page attendu (1, 2, 3…).");
  try {
    return ok({
      item: await extractFigureAsPhoto(user, Number(id), Number(docId), {
        page, candidate: (body as any)?.candidate, asPhoto: (body as any)?.asPhoto !== false,
      }),
    });
  } catch (e: any) {
    const msg = String(e?.message ?? e);
    return bad(msg.slice(0, 400), /Aucune image/i.test(msg) ? 409 : 400);
  }
});
