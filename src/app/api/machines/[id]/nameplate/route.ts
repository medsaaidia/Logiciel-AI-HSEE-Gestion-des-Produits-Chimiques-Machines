import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { bad, ok, readJson, secured } from "@/lib/api";
import { EDIT_ROLES } from "@/lib/roles";
import { all, get, run, uploadFile } from "@/lib/db";
import { own } from "@/lib/scope";
import { readNameplate } from "@/lib/nameplate";
import { oneLine, PLATE_FIELDS, PLATE_KEYS, sanitizeSources } from "@/lib/machines";
import { logAudit } from "@/lib/audit";

/**
 * GET /api/machines/[id]/nameplate[?document_id=n] — ce que le manuel dit de cette machine.
 *
 * Lecture seule : les valeurs retrouvées dans la notice, chacune avec sa page et sa ligne. Une case
 * que le manuel ne contient pas reste absente de la réponse — jamais comblée par une supposition.
 * Sans `document_id`, c'est le dernier manuel du dossier qui est lu.
 */
/**
 * Le dossier enrichi, relu colonne par colonne. `own.machine` ne sélectionne que cinq colonnes (id,
 * plante, référence, nom, famille) : s'en contenter laissait `deja_renseignes` désespérément vide, et
 * faisait repartir `field_sources` de zéro à chaque écriture — la provenance des cases voisines
 * disparaissait avec.
 */
function dossier(machineId: number): Record<string, any> {
  return get<any>(
    `SELECT ${[...PLATE_KEYS, "field_sources"].join(", ")} FROM machines WHERE id = ?`, machineId,
  ) ?? {};
}

export const GET = secured([], async (req: NextRequest, { params, user }) => {
  const { id } = await params;
  const m = own.machine(user, Number(id));
  if (!m) return bad("Machine introuvable dans votre périmètre.", 404);
  const asked = req.nextUrl.searchParams.get("document_id");
  const docs = all<any>(
    `SELECT id, title, file_name, file_path, mime_type, pages, text_chars FROM machine_documents
      WHERE machine_id = ? AND kind IN ('manual','notice','job_sheet','maintenance') ORDER BY id DESC`, m.id,
  );
  if (!docs.length) return ok({ item: { document: null, proposals: {}, hits: [], warnings: ["aucun document au dossier : joignez la notice du fabricant pour que la plateforme puisse y lire les données de plaque"] } });
  const doc = asked ? docs.find(d => Number(d.id) === Number(asked)) : docs[0];
  if (!doc) return bad("Ce document n'appartient pas à cette machine (ou n'est pas un document lisible).", 404);
  const p = uploadFile(doc.file_path);
  if (!p) return bad(`Fichier du manuel introuvable sur le serveur (${doc.file_name}) : retéléversez-le.`, 410);
  const reading = await readNameplateFromPath(p, String(doc.mime_type || "application/pdf"));
  return ok({
    item: {
      document: { id: doc.id, title: doc.title, file_name: doc.file_name, pages: doc.pages, text_chars: doc.text_chars },
      ...reading,
      deja_renseignes: PLATE_FIELDS.filter(f => String(dossier(m.id)[f.key] ?? "").trim()).map(f => f.key),
    },
  });
});

/**
 * POST /api/machines/[id]/nameplate — `{ document_id?, valeurs?: [...] }`.
 *
 * Sans `valeurs`, la requête n'écrit rien : elle renvoie les propositions, telles quelles, pour
 * l'écran de relecture. Avec `valeurs` (la liste que l'agent a validée case par case), seules ces
 * clés-là sont écrites, et chacune emporte sa provenance dans `machines.field_sources`. Un champ que
 * le manuel ne donnait pas n'est pas effacé pour autant : `oneLine` borne, il ne vide pas.
 */
export const POST = secured(EDIT_ROLES, async (req: NextRequest, { params, user }) => {
  const { id } = await params;
  const m = own.machine(user, Number(id));
  if (!m) return bad("Machine introuvable dans votre périmètre.", 404);
  const body = await readJson(req);
  const docId = body?.document_id ? Number(body.document_id) : null;
  const docs = all<any>(
    `SELECT id, title, file_name, file_path, mime_type FROM machine_documents
      WHERE machine_id = ? AND kind IN ('manual','notice','job_sheet','maintenance') ORDER BY id DESC`, m.id,
  );
  const doc = docId ? docs.find(d => Number(d.id) === docId) : docs[0];
  if (!doc) return bad("Aucun manuel lisible au dossier : joignez la notice du fabricant avant de demander l'extraction.");
  const p = uploadFile(doc.file_path);
  if (!p) return bad(`Fichier du manuel introuvable sur le serveur (${doc.file_name}).`, 410);
  const reading = await readNameplateFromPath(p, String(doc.mime_type || "application/pdf"));
  const apply = Array.isArray(body?.valeurs) ? body.valeurs.map((x: unknown) => String(x)) : null;
  if (!apply) return ok({ item: { proposals: reading.proposals, hits: reading.hits, warnings: reading.warnings, applique: false } });

  const allowed = new Set(PLATE_FIELDS.map(f => f.key));
  const keys: string[] = (apply as string[]).filter((k: string) => allowed.has(k));
  if (!keys.length) return bad("Aucune case du dossier à écrire : « valeurs » doit citer des clés du dossier (poste_description, rated_pressure…).");
  const sources = sanitizeSources(Object.fromEntries(reading.hits
    .filter(h => keys.includes(h.field))
    .map(h => [h.field, { from: "manuel", page: h.page, line: h.quote, by: (user as any)?.name, at: new Date().toISOString().slice(0, 10) }])), (user as any)?.name);
  const sets: string[] = []; const params2: any[] = [];
  const written: string[] = [];
  for (const k of keys) {
    const v = oneLine((reading.proposals as any)[k] ?? "", PLATE_FIELDS.find(f => f.key === k)?.max ?? 160).value;
    if (!v) continue;
    sets.push(`${k} = ?`); params2.push(v); written.push(k);
  }
  if (!sets.length) return ok({ item: { applique: false, ecrits: [], warnings: ["le manuel ne donne aucune de ces valeurs : rien n'a été écrit"] } });
  // les sources déjà au dossier restent : on n'y dépose que celles des cases écrites par cette passe
  sets.push("field_sources = ?"); params2.push(JSON.stringify({ ...safeJson(dossier(m.id).field_sources), ...sources }));
  sets.push("updated_at = datetime('now')"); params2.push(m.id);
  run(`UPDATE machines SET ${sets.join(", ")} WHERE id = ?`, ...params2);
  logAudit({
    userId: (user as any)?.id ?? null, userName: (user as any)?.name, action: "update", entityType: "machine",
    entityId: m.id, entityLabel: `${m.ref} — dossier complété depuis le manuel`,
    details: { document: doc.file_name, champs: written, pages: reading.pages },
  });
  return ok({ item: { applique: true, ecrits: written, sources, restant: reading.warnings } });
});

/** Le PDF est relu à la demande : un manuel scanné renvoie des propositions vides et le dit. */
async function readNameplateFromPath(file: string, mime: string) {
  const buf = fs.readFileSync(path.resolve(file));
  return readNameplate(await (await import("@/lib/machine-gen")).readManual(buf, mime));
}

function safeJson(raw: unknown): Record<string, unknown> {
  try { const o = JSON.parse(String(raw ?? "{}")); return o && typeof o === "object" && !Array.isArray(o) ? o as Record<string, unknown> : {}; }
  catch { return {}; }
}
