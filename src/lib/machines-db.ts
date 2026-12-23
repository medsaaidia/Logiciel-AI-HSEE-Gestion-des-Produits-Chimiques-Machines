import { checkState, localDate } from './machine-insights';
/*
 * Module 1 — accès aux données du parc machines.
 *
 * Toutes les lectures passent par `siteScope`/`own.*` : un compte planté sur une plante ne voit
 * ni les machines, ni les fiches, ni les documents d'une autre plante (SEC-04, le même garde-fou
 * que pour les produits chimiques). Les écritures passent par `tx()` pour qu'une machine et son
 * premier document, ou une fiche et sa checklist, n'existent jamais à moitié (SEC-06).
 *
 * Les fichiers suivent la convention de la plateforme : nom simple stocké en base, joint à
 * `UPLOAD_DIR` à la lecture — l'index unique sur `machine_documents.file_path` interdit à deux
 * documents de partager le même fichier, ce qui avait été un défaut réel côté FDS.
 */
import crypto from "crypto";
import { machineChemicalSnapshot, machineChemicalFingerprint, ficheChemicalStale } from "./machine-chemicals";
import fs from "fs";
import path from "path";
import { all, get, run, tx, UPLOAD_DIR } from "./db";
import { assertSite, effSite, own, siteScope } from "./scope";
import { AuthError } from "./auth";
import { logAudit } from "./audit";
import { emergencyFor, hasEmergency } from "./site-settings";
import {
  DOC_KIND_FR, familyLabel, machineTitle, normalizeDocKind, normalizeFamily, normalizeStatus,
  PLATE_KEYS, sanitizeSources, validateMachine,
} from "./machines";
import { areaPairLabel, checkAreaRef, resolveArea } from "./machine-areas";
import { aiQuestion, buildFiche, readManual, analyseManual, padRAS, type FichePayload } from "./machine-gen";
import { aiStatus, ask, type Dossier } from "./ai";
import { WARN_SIGN_LABELS } from "./iso-7010-warn";

export interface MachineRow {
  id: number; ref: string; name: string; family: string; site_code: string;
  location_id: number | null; position: string | null; manufacturer: string | null;
  model: string | null; serial_number: string | null; year_installed: number | null;
  status: string; criticality: string; safety_functions: string; hazard_sources: string;
  last_check_at: string | null; next_check_at: string | null; notes: string | null;
  created_by: string | null; created_at: string; updated_at: string;
  [k: string]: unknown;
}

const MACHINE_COLS = `m.*, l.code AS location_code, l.name AS location_name,
  ss.name AS subsite_name, ss.code AS subsite_code, zn.name AS zone_name, zn.code AS zone_code,
  COALESCE((SELECT d.id FROM machine_documents d WHERE d.id = m.photo_doc_id AND d.machine_id = m.id),
    (SELECT d.id FROM machine_documents d WHERE d.machine_id = m.id AND d.kind = 'photo' ORDER BY d.id DESC LIMIT 1)) AS display_photo_id,
  (SELECT COUNT(*) FROM machine_documents d WHERE d.machine_id = m.id) AS doc_count,
  (SELECT COUNT(*) FROM machine_documents d WHERE d.machine_id = m.id AND d.kind = 'manual') AS manual_count,
  (SELECT COUNT(*) FROM machine_fiches f WHERE f.machine_id = m.id) AS fiche_count,
  (SELECT f.status FROM machine_fiches f WHERE f.machine_id = m.id ORDER BY f.id DESC LIMIT 1) AS fiche_status`;
// plus de sous-requête `machine_checklists` par ligne du registre : la checklist n'est plus un document
// généré (2026-11-25) — cinq compteurs corrélés au lieu de six, sur chaque page du parc.

/** Registre complet, filtrable — la liste du parc, avec le compte de documents et l'état de la fiche. */
export function listMachines(user: any, f: { q?: string; family?: string; status?: string; site?: string | null; locationId?: number | null; subsiteId?: number | null; zoneId?: number | null; unclassified?: boolean } = {}) {
  const where: string[] = [];
  const params: any[] = [];
  // comme pour les produits : un compte planté récupère SA plante même s'il en demande une autre,
  // un compte pays récupère la plante demandée. Un code inconnu retombe sur le périmètre du compte.
  const eff = effSite(user, f.site ?? null);
  if (eff) { where.push("m.site_code = ?"); params.push(eff); }
  const q = String(f.q ?? "").trim();
  if (q) {
    where.push(`(m.name LIKE ? OR m.ref LIKE ? OR m.manufacturer LIKE ? OR m.model LIKE ? OR m.serial_number LIKE ? OR m.position LIKE ?)`);
    const like = `%${q}%`;
    params.push(like, like, like, like, like, like);
  }
  if (f.family) { where.push("m.family = ?"); params.push(normalizeFamily(f.family)); }
  if (f.status) { where.push("m.status = ?"); params.push(normalizeStatus(f.status)); }
  if (f.locationId) { where.push("m.location_id = ?"); params.push(Number(f.locationId)); }
  if (f.subsiteId) { where.push("m.subsite_id = ?"); params.push(Number(f.subsiteId)); }
  if (f.zoneId) { where.push("m.zone_id = ?"); params.push(Number(f.zoneId)); }
  // « non classées » n'est pas un filtre de confort : c'est la liste de ce qui reste à ranger
  if (f.unclassified) where.push("(m.subsite_id IS NULL OR m.zone_id IS NULL)");
  const sql = `FROM machines m LEFT JOIN locations l ON l.id = m.location_id
    LEFT JOIN machine_areas ss ON ss.id = m.subsite_id LEFT JOIN machine_areas zn ON zn.id = m.zone_id
    ${where.length ? `WHERE ${where.join(" AND ")}` : ""}`;
  const rows = all<MachineRow & { doc_count: number }>(`SELECT ${MACHINE_COLS} ${sql} ORDER BY m.ref`, ...params);
  const total = get<{ n: number }>(`SELECT COUNT(*) AS n ${sql}`, ...params)?.n ?? 0;
  return { items: rows.map(shapeMachine), total };
}

/**
 * Le bloc « Machines » du tableau de bord.
 *
 * Il ne recalcule pas le parc à sa façon : il relit les lignes du registre (`listMachines`) et en tire
 * les compteurs, pour que le chiffre affiché en haut de l'écran soit exactement celui que le registre
 * sait déjà filtrer. Une `next_check_at` absente compte comme « à faire » : une vérification non
 * planifiée n'est pas une vérification faite.
 */
export function dashboardParc(user: any, site?: string | null) {
  const { items } = listMachines(user, { site: site ?? null });
  const today = localDate();
  const by = new Map<string, number>();
  const gaps: { id: number; ref: string; name: string; why: string[] }[] = [];
  let checkDue = 0;
  for (const m of items) {
    const key = String(m.subsite_label || "").trim() || "non classé";
    by.set(key, (by.get(key) ?? 0) + 1);
    const why: string[] = [];
    if (!m.manual_count) why.push("manual");
    if (!m.fiche_count) why.push("no_fiche");
    else if (m.fiche_status === "draft") why.push("draft");
    else if (m.fiche_status === "rejected") why.push("rejected");
    if (!m.subsite_id || !m.zone_id) why.push("unclassified");
    if (!m.location_id && !m.position) why.push("no_position");
    const state = checkState(m.next_check_at, today);
    if (state !== "planned") { why.push(state === "overdue" ? "check_late" : state === "unplanned" ? "check_unplanned" : "check_soon"); checkDue++; }
    if (why.length) gaps.push({ id: m.id, ref: String(m.ref), name: String(m.name), why });
  }
  return {
    total: items.length,
    no_manual: items.filter(m => !m.manual_count).length,
    fiche_draft: items.filter(m => m.fiche_status === "draft").length,
    fiche_validated: items.filter(m => m.fiche_status === "validated").length,
    unclassified: items.filter(m => !m.subsite_id || !m.zone_id).length,
    check_due: checkDue,
    sites: [...new Set(items.map(m => String(m.site_code ?? "")))].filter(Boolean).sort(),
    by_subsite: [...by.entries()].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, "fr")),
    gaps: gaps.slice(0, 6),
  };
}

function parseArr(v: unknown): string[] {
  try {
    const p = JSON.parse(String(v ?? "[]"));
    return Array.isArray(p) ? p.map(String) : [];
  } catch { return []; }
}

/** Une ligne de machine prête pour l'écran : libellés français + JSON décodés. */
export function shapeMachine(r: any) {
  return {
    ...r,
    family_fr: familyLabel(r.family),
    location_label: r.location_name ? `${r.location_code ?? ""} · ${r.location_name}${r.position ? ` (${r.position})` : ""}` : (r.position || ""),
    subsite_label: r.subsite_name ? String(r.subsite_name) : "",
    zone_label: r.zone_name ? String(r.zone_name) : "",
    area_label: [r.subsite_name, r.zone_name].filter(Boolean).join(" · ") || "non classée",
    unclassified: !r.subsite_name || !r.zone_name,
    safety_functions_list: parseArr(r.safety_functions),
    hazard_sources_list: parseArr(r.hazard_sources),
    // le dossier enrichi, prêt à être affiché : une valeur et la mention d'où elle vient
    plate: Object.fromEntries(PLATE_KEYS.map(k => [k, String(r[k] ?? "")])),
    field_sources: (() => {
      try { const o = JSON.parse(String(r.field_sources ?? "{}")); return o && typeof o === "object" ? o : {}; }
      catch { return {}; }
    })(),
  };
}

export function getMachine(user: any, id: number) {
  const base = own.machine(user, id);
  const row = get<any>(`SELECT ${MACHINE_COLS} FROM machines m LEFT JOIN locations l ON l.id = m.location_id
    LEFT JOIN machine_areas ss ON ss.id = m.subsite_id LEFT JOIN machine_areas zn ON zn.id = m.zone_id WHERE m.id = ?`, base.id);
  return shapeMachine(row);
}

function nextMachineRef(site: string): string {
  const pref = `MCH-${site}-${String(new Date().getFullYear()).slice(2)}`;
  const rows = all<{ ref: string }>(`SELECT ref FROM machines WHERE ref LIKE ?`, `${pref}-%`);
  let max = 0;
  for (const r of rows) {
    const n = Number(String(r.ref).slice(pref.length + 1));
    if (Number.isFinite(n) && n > max) max = n;
  }
  return `${pref}-${String(max + 1).padStart(3, "0")}`;
}

export function createMachine(user: any, body: any) {
  const { error, values, warnings } = validateMachine(body);
  if (error) throw new AuthError(400, error);
  const site = siteScope(user) || (typeof body.site_code === "string" && body.site_code ? body.site_code : "WTNSB");
  assertSite(user, site);
  if (body.location_id) own.location(user, Number(body.location_id));   // 404/403 si la zone est d'une autre plante
  // classement du parc : un identifiant inconnu ou d'une autre plante est refusé, pas ignoré —
  // une machine silencieusement non classée ne se retrouve plus dans le registre quand on la cherche
  const subsite = checkAreaRef("subsite", values.subsite_id, site);
  if (!subsite.ok) throw new AuthError(400, subsite.error);
  const zone = checkAreaRef("zone", values.zone_id, site);
  if (!zone.ok) throw new AuthError(400, zone.error);
  const ref = String(values.ref || "").trim() || nextMachineRef(site);
  if (get(`SELECT id FROM machines WHERE ref = ?`, ref)) {
    throw new AuthError(409, `La référence « ${ref} » existe déjà dans le parc — indiquez-en une autre ou modifiez la machine existante.`);
  }
  const id = tx(() => {
    const r = run(
      `INSERT INTO machines (ref, name, family, site_code, location_id, position, manufacturer, model, serial_number,
         year_installed, status, criticality, safety_functions, hazard_sources, last_check_at, next_check_at, notes,
         subsite_id, zone_id, stop_button_at, start_button_at, created_by,
         poste_description, products_handled, required_quals, purge_note,
         rated_voltage, rated_pressure, rated_power, noise_level, machine_mass, field_sources)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ref, values.name, values.family, site, values.location_id ?? null, values.position, values.manufacturer,
      values.model, values.serial_number, values.year_installed, values.status, values.criticality,
      values.safety_functions, values.hazard_sources, values.last_check_at, values.next_check_at, values.notes,
      subsite.value, zone.value, values.stop_button_at, values.start_button_at, user?.name ?? "système",
      values.poste_description ?? "", values.products_handled ?? "", values.required_quals ?? "", values.purge_note ?? "",
      values.rated_voltage ?? "", values.rated_pressure ?? "", values.rated_power ?? "", values.noise_level ?? "",
      values.machine_mass ?? "", values.field_sources ?? "{}"
    );
    return Number(r.lastInsertRowid);
  });
  logAudit({
    userId: user?.id ?? null, userName: user?.name, action: "create", entityType: "machine", entityId: id,
    entityLabel: `${ref} — ${values.name}`, details: { site, family: values.family, warnings },
  });
  return { id, ref, warnings };
}

const EDITABLE = ["name", "family", "location_id", "position", "manufacturer", "model", "serial_number",
  "year_installed", "status", "criticality", "last_check_at", "next_check_at", "notes", "subsite_id", "zone_id",
  "stop_button_at", "start_button_at",
  // le dossier enrichi (description de poste, plaque, habilitations, purge) obéit aux mêmes règles que le
  // reste. `field_sources` et `import_note` n'ENTRENT PAS ici : ils sont écrits par la plateforme seule
  // (extraction depuis la notice, import Excel) et ne se saisissent pas à la main.
  ...PLATE_KEYS] as const;

export function updateMachine(user: any, id: number, body: any) {
  const m = own.machine(user, id);
  // un PATCH partiel (classer une machine, la passer en maintenance) ne renvoie pas le dossier
  // entier : le nom de secours vient de la ligne en base, sinon la validation refuserait la
  // modification au motif qu'elle omet un champ qu'elle est justement en train de laisser intact.
  const { error, values, warnings } = validateMachine({ ...body, name: body.name ?? m.name });
  if (error) throw new AuthError(400, error);
  if (body.location_id) own.location(user, Number(body.location_id));
  const sets: string[] = [];
  const params: any[] = [];
  for (const k of EDITABLE) {
    if (body[k] === undefined) continue;
    sets.push(`${k} = ?`);
    if ((k === "subsite_id" || k === "zone_id") && body[k] !== null && body[k] !== "") {
      const chk = checkAreaRef(k === "subsite_id" ? "subsite" : "zone", body[k], m.site_code);
      if (!chk.ok) throw new AuthError(400, chk.error);
    }
    params.push(k === "location_id" || k === "subsite_id" || k === "zone_id" ? (body[k] === null || body[k] === "" ? null : Number(body[k]))
      : k === "year_installed" ? (values.year_installed)
      : k === "family" ? values.family : k === "status" ? values.status
      : k === "criticality" ? values.criticality : String(body[k] ?? "").trim());
  }
  if (body.safety_functions !== undefined) { sets.push("safety_functions = ?"); params.push(values.safety_functions); }
  if (body.hazard_sources !== undefined) { sets.push("hazard_sources = ?"); params.push(values.hazard_sources); }
  // la provenance n'est pas une case libre : on ne retient que les clés du dossier, nettoyées.
  // Un patch qui l'omet ne la touche pas — c'est elle qui dit si une valeur vient de la plaque ou
  // d'une saisie, et elle doit survivre à la correction d'une autre case.
  if (body.field_sources !== undefined) {
    sets.push("field_sources = ?");
    params.push(JSON.stringify(sanitizeSources(body.field_sources, user?.name ?? "système")));
  }
  if (!sets.length) return { ok: true, changed: 0, warnings };
  sets.push("updated_at = datetime('now')");
  run(`UPDATE machines SET ${sets.join(", ")} WHERE id = ?`, ...params, m.id);
  logAudit({
    userId: user?.id ?? null, userName: user?.name, action: "update", entityType: "machine", entityId: m.id,
    entityLabel: machineTitle(m), details: { fields: EDITABLE.filter(k => body[k] !== undefined), warnings },
  });
  return { ok: true, changed: sets.length - 1, warnings };
}

const SAFE_MIME_BY_EXT: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

function sniffDocumentMime(ext: string, buf: Buffer): string | null {
  if (ext === '.pdf') {
    return buf.subarray(0, 1024).includes(Buffer.from('%PDF-')) ? 'application/pdf' : null;
  }
  if (ext === '.png') {
    return buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'image/png' : null;
  }
  if (ext === '.jpg' || ext === '.jpeg') {
    return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff ? 'image/jpeg' : null;
  }
  if (ext === '.webp') {
    return buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP' ? 'image/webp' : null;
  }
  if (ext === '.mp4') {
    return buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp' ? 'video/mp4' : null;
  }
  if (ext === '.webm') {
    return buf.length >= 4 && buf.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) ? 'video/webm' : null;
  }
  return null;
}

export function deleteMachine(user: any, id: number) {
  const m = own.machine(user, id);
  const docs = all<{ id: number; file_path: string }>(`SELECT id, file_path FROM machine_documents WHERE machine_id = ?`, m.id);
  tx(() => {
    run(`DELETE FROM machines WHERE id = ?`, m.id);      // documents, fiches et checklists partent en cascade
  });
  for (const d of docs) {
    const p = path.join(UPLOAD_DIR, path.basename(String(d.file_path ?? "")));
    try { if (fs.existsSync(p)) fs.unlinkSync(p); } catch { /* un fichier qui résiste ne doit pas bloquer la suppression */ }
  }
  logAudit({
    userId: user?.id ?? null, userName: user?.name, action: "delete", entityType: "machine", entityId: m.id,
    entityLabel: machineTitle(m), details: { documents_supprimes: docs.length },
  });
  return { ok: true, files_removed: docs.length };
}

/* ------------------------------------------------------------------ documents */

export function listDocuments(user: any, machineId: number) {
  const m = own.machine(user, machineId);
  return all<any>(
    `SELECT d.*, (SELECT u.name FROM users u WHERE u.name = d.uploaded_by LIMIT 1) AS uploaded_by_name
     FROM machine_documents d
     WHERE d.machine_id = ? ORDER BY d.kind, d.created_at DESC`, m.id
  ).map(d => ({
    ...d,
    kind_fr: DOC_KIND_FR[d.kind]?.label ?? d.kind,
    analysable: !!DOC_KIND_FR[d.kind]?.analysable,
    exists: !!d.file_path && fs.existsSync(path.join(UPLOAD_DIR, path.basename(String(d.file_path)))),
  }));
}

export interface StoreDocInput {
  machineId: number; kind: string; title: string; version?: string; language?: string;
  issuer?: string; fileName: string; mime: string; buffer: Buffer; user: any;
}

/**
 * Stocke un document de machine : nom de fichier sécurité (préfixé par la référence), taille et
 * empreinte tracées, texte extrait quand le type s'y prête (manuel, fiche de poste, notice,
 * gamme) — c'est ce texte qui servira à générer la fiche et la checklist.
 */
export async function storeDocument(input: StoreDocInput) {
  const m = own.machine(input.user, input.machineId);
  const kind = normalizeDocKind(input.kind);
  const spec = DOC_KIND_FR[kind];
  if (!spec) throw new AuthError(400, `Type de document inconnu : ${input.kind}`);
  const ext = path.extname(String(input.fileName ?? "")).toLowerCase();
  if (!spec.ext.includes(ext)) {
    throw new AuthError(400, `Un document de type « ${spec.label} » doit être au format ${spec.ext.join(", ")} — reçu : ${ext || "aucune extension"}`);
  }
  const verifiedMime = sniffDocumentMime(ext, input.buffer) ?? null;
  if (!verifiedMime || !SAFE_MIME_BY_EXT[ext]) {
    throw new AuthError(400, `Le contenu du fichier ne correspond pas au format ${ext} attendu.`);
  }
  const base = String(input.fileName ?? "document").replace(/[^\w.\-() ]+/g, "_").slice(0, 80);
  const safeName = `${String(m.ref).replace(/[^\w-]/g, "")}_${kind}_${Date.now()}_${crypto.randomBytes(3).toString("hex")}${ext}`;
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const dest = path.join(UPLOAD_DIR, safeName);
  fs.writeFileSync(dest, input.buffer);

  let pages = 0;
  let chars = 0;
  let warning = "";
  if (spec.analysable) {
    try {
      const reading = await readManual(input.buffer, verifiedMime);
      pages = reading.pages;
      chars = reading.chars;
      if (reading.scanned) warning = "aucun texte lisible dans ce PDF (pages images) : la génération ne pourra pas s'appuyer dessus";
      else if (chars < 800) warning = "texte très court : la génération sera partielle";
    } catch (e: any) {
      warning = `extraction du texte impossible : ${String(e?.message ?? e).slice(0, 120)}`;
    }
  }
  const sha = crypto.createHash("sha256").update(input.buffer).digest("hex").slice(0, 16);
  const id = Number(run(
    `INSERT INTO machine_documents (machine_id, kind, title, file_name, file_path, mime_type, size, version, language,
       issuer, pages, text_chars, status, uploaded_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    m.id, kind, String(input.title ?? "").trim() || base, base, safeName, verifiedMime, input.buffer.length,
    String(input.version ?? "1.0").trim() || "1.0", String(input.language ?? "fr").trim() || "fr",
    String(input.issuer ?? "").trim(), pages, chars, "current", input.user?.name ?? "système"
  ).lastInsertRowid);
  logAudit({
    userId: input.user?.id ?? null, userName: input.user?.name, action: "upload", entityType: "machine_document",
    entityId: id, entityLabel: `${machineTitle(m)} — ${base}`.slice(0, 180),
    details: { kind, bytes: input.buffer.length, pages, text_chars: chars, sha256: sha, warning },
  });
  return { id, file_name: base, size: input.buffer.length, pages, text_chars: chars, sha256: sha, warning };
}

export function deleteDocument(user: any, docId: number) {
  const d = own.machineDoc(user, docId);
  const row = get<{ file_path: string; file_name: string }>(`SELECT file_path, file_name FROM machine_documents WHERE id = ?`, d.id);
  tx(() => {
    run(`DELETE FROM machine_documents WHERE id = ?`, d.id);
  });
  const p = path.join(UPLOAD_DIR, path.basename(String(row?.file_path ?? "")));
  try { if (fs.existsSync(p)) fs.unlinkSync(p); } catch { /* idem : la base reste la référence */ }
  logAudit({
    userId: user?.id ?? null, userName: user?.name, action: "delete", entityType: "machine_document",
    entityId: d.id, entityLabel: `${machineTitle(own.machine(user, d.machine_id))} — ${row?.file_name ?? ""}`, details: {},
  });
  return { ok: true };
}

/** Manuel à analyser : celui demandé, sinon le dernier manuel au texte le plus fourni. */
export function pickManual(user: any, machineId: number, documentId?: number | null) {
  const m = own.machine(user, machineId);
  if (documentId) {
    const d = own.machineDoc(user, Number(documentId));
    if (d.machine_id !== m.id) throw new AuthError(400, "Ce document n'appartient pas à cette machine.");
    const kind = get<{ kind: string }>(`SELECT kind FROM machine_documents WHERE id = ?`, d.id)?.kind ?? "";
    if (!DOC_KIND_FR[kind]?.analysable) {
      throw new AuthError(400, "Une fiche ou une checklist se génère depuis un manuel, une fiche de poste, une notice ou une gamme — pas depuis une photo, un plan ou une vidéo.");
    }
    return get<any>(`SELECT * FROM machine_documents WHERE id = ?`, d.id);
  }
  const cands = all<any>(
    `SELECT * FROM machine_documents WHERE machine_id = ? AND status = 'current' AND kind IN ('manual','job_sheet','notice','maintenance')
     ORDER BY (kind = 'manual') DESC, text_chars DESC, created_at DESC LIMIT 1`, m.id
  );
  if (!cands.length) {
    throw new AuthError(409, "Aucun manuel (ni fiche de poste, ni notice, ni gamme) joint à cette machine : la génération à partir du manuel est impossible. Téléversez d'abord le document.");
  }
  return cands[0];
}

/** Le texte du document, relu à chaque génération — rien n'est recopié ailleurs, une seule source. */
export async function manualOf(doc: any): Promise<{ reading: Awaited<ReturnType<typeof readManual>>; path: string }> {
  const p = path.join(UPLOAD_DIR, path.basename(String(doc.file_path ?? "")));
  if (!fs.existsSync(p)) throw new AuthError(410, `Le fichier du document est introuvable sur le serveur (${doc.file_name}). Retéléversez-le.`);
  const buf = fs.readFileSync(p);
  return { reading: await readManual(buf, String(doc.mime_type ?? "")), path: p };
}

/* ------------------------------------------------------------------ génération */

export interface GeneratedFiche {
  id: number; version: string; status: string; coverage: number; risks: number;
  payload: FichePayload;
}

/**
 * La fiche au poste, seule. La checklist n'est plus produite (2026-11-25) : le catalogue des documents
 * du poste tient en trois pièces — la fiche au poste, la FDS simplifiée, les rapports d'inventaire. Les
 * points de contrôle se consultent à l'écran sur la fiche de la machine ; ils ne s'impriment plus en
 * document propre. La table `machine_checklists` reste en base, ce qui a été généré avant se relit, rien
 * de nouveau ne s'y écrit — et une génération de moins en écriture, c'est aussi un texte de manuel de
 * moins à mettre en domaine.
 */
export async function generatePair(user: any, machineId: number, opts: { documentId?: number | null; useAi?: boolean } = {}): Promise<GeneratedFiche & { ai: string }> {
  const m = own.machine(user, machineId);
  // la projection du registre, pas la ligne brute : le générateur doit voir le sous-site et la zone de
  // process, sinon la fiche naît avec un « Emplacement » moins précis que celui que la page imprimera
  // plus tard, et la page doit alors annoncer une divergence qui n'existe pas
  const machine = get<any>(`SELECT ${MACHINE_COLS} FROM machines m
    LEFT JOIN locations l ON l.id = m.location_id
    LEFT JOIN machine_areas ss ON ss.id = m.subsite_id
    LEFT JOIN machine_areas zn ON zn.id = m.zone_id WHERE m.id = ?`, m.id);
  const doc = pickManual(user, m.id, opts.documentId ?? null);
  const { reading } = await manualOf(doc);
  const engine = "analyse déterministe du manuel (règles de la plateforme)";
  const manualDoc = { id: doc.id, title: String(doc.title), file_name: String(doc.file_name) };
  let ai: { answer: string; provider: string; model: string } | null = null;
  let aiNote = "aucune : génération sur les règles de la plateforme";
  if (opts.useAi) {
    const st = aiStatus();
    if (!st.enabled) {
      aiNote = "demandée mais assistance désactivée sur cette installation (HSEE_AI_PROVIDER=off)";
    } else if (st.active === "local") {
      aiNote = "demandée mais aucun fournisseur externe configuré : réponse locale, non retenue comme complément";
    } else {
      const q = aiQuestion(machineTitle(machine), String(machine.family), analyseManual(String(machine.family), reading).risks, reading);
      const dossier: Dossier = {
        kind: "general",
        title: `Manuel ${doc.title} — ${machineTitle(machine)}`,
        lines: q.context,
        sources: [{ label: `machine ${machine.ref ?? m.id}`, href: `/machines/${m.id}` }],
        facts: { machine_id: m.id, document_id: doc.id, manual_chars: reading.chars },
      };
      try {
        const r = await ask({ question: q.instruction, kind: "general", id: m.id, user, dossierOverride: dossier });
        if (r.degraded || r.provider === "local") aiNote = `fournisseur ${st.label ?? st.active} injoignable : ${r.warning ?? "réponse locale non retenue"}`;
        else if (!r.answer.trim()) aiNote = "aucune proposition reçue";
        else { ai = { answer: r.answer, provider: r.label ?? r.provider, model: r.model ?? "" }; aiNote = `${r.label ?? r.provider} — propositions à valider ligne à ligne`; }
      } catch (e: any) {
        aiNote = `fournisseur injoignable (${String(e?.message ?? e).slice(0, 120)}) : la fiche a été produite sur les seules règles`;
      }
    }
  }
  const fiche = buildFiche({ machine, manual: reading, manualDoc, ai, engine, extras: ficheExtras(user, machine) });

  const out = tx(() => {
    const prev = get<{ v: number }>(`SELECT COALESCE(MAX(CAST(version AS REAL)), 0) AS v FROM machine_fiches WHERE machine_id = ?`, m.id)?.v ?? 0;
    const version = (Math.floor(prev) + 1).toFixed(1);
    const fid = Number(run(
      `INSERT INTO machine_fiches (machine_id, version, status, engine, source_document_id, manual_pages, manual_chars,
         risks, prevention, ppe, loto, critical, warnings, coverage, poste, created_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      m.id, version, "draft", fiche.engine, fiche.source_document_id, fiche.manual_pages, fiche.manual_chars,
      JSON.stringify(fiche.risks), JSON.stringify(fiche.prevention), JSON.stringify(fiche.ppe),
      JSON.stringify(fiche.loto), JSON.stringify(fiche.critical), JSON.stringify(fiche.warnings), fiche.coverage,
      JSON.stringify(fiche.poste ?? {}), user?.name ?? "système"
    ).lastInsertRowid);

    run(`UPDATE machines SET updated_at = datetime('now') WHERE id = ?`, m.id);
    return { fid, version };
  });

  logAudit({
    userId: user?.id ?? null, userName: user?.name, action: "generate", entityType: "machine_fiche", entityId: out.fid,
    entityLabel: `${machineTitle(machine)} — fiche v${out.version}`,
    details: {
      document: doc.file_name, pages: fiche.manual_pages, chars: fiche.manual_chars, couverture: fiche.coverage,
      risques: fiche.risks.length, prevention: fiche.prevention.length, epi: fiche.ppe.length,
      points_critiques: fiche.critical.length,
      ia: aiNote, statut_initial: "draft",
    },
  });
  return {
    id: out.fid, version: out.version, status: "draft", coverage: fiche.coverage,
    risks: fiche.risks.length, payload: fiche, ai: aiNote,
  };
}


/**
 * Ce que le moteur a le droit de lire en base pour composer la fiche au poste : les numéros
 * d'urgence de LA plante (jamais une constante), les produits déclarés au même emplacement, la photo
 * jointe au dossier. Une absence est remontée telle quelle (le bloc `poste` écrit alors « RAS » ou
 * l'avertissement correspondant) — c'est ce qui distingue un document généré d'un formulaire rempli.
 */
function ficheExtras(user: any, machine: any) {
  const site = String(machine.site_code ?? "");
  // les numéros viennent du même accesseur que la FDS simplifiée — plus de requête maison sur
  // site_settings ici : deux chemins d'accès, c'est deux comportements qui peuvent diverger
  const row = emergencyFor(site);
  const saisies = hasEmergency(site);
  // Only an explicit association proves use; shared storage is never an automatic match.
  const products = machineChemicalSnapshot(machine.id);
  // `file_path` est le nom réellement écrit sur disque (préfixé, assaini) ; `file_name` est le nom
  // d'origine, affiché. Résoudre la photo avec l'un pour l'autre donne un fichier introuvable.
  const jobSheet = get<{ title: string; file_name: string }>(
    `SELECT title, file_name FROM machine_documents
     WHERE machine_id = ? AND kind = 'job_sheet' ORDER BY id DESC LIMIT 1`, machine.id);
  const zone = machine.location_id
    ? get<{ name: string }>(`SELECT name FROM locations WHERE id = ?`, machine.location_id) : undefined;
  /*
   * La photo de la page au poste : le choix explicite du dossier d'abord (`photo_doc_id` — une figure
   * extraite du manuel, ou l'image que l'exploitant a désignée), sinon la dernière image jointe. Un
   * document choisi mais disparu du disque n'est pas remplacé en silence : on le dit, la page imprimera
   * son bandeau, et l'écart reste visible plutôt que consigné dans un journal.
   */
  const photo = (machine.photo_doc_id
    ? get<{ id: number; file_name: string; file_path: string; title: string }>(
      `SELECT id, file_name, file_path, title FROM machine_documents WHERE id = ? AND machine_id = ?`,
      machine.photo_doc_id, machine.id)
    : undefined)
    ?? get<{ id: number; file_name: string; file_path: string; title: string }>(
      `SELECT id, file_name, file_path, title FROM machine_documents
       WHERE machine_id = ? AND kind = 'photo' ORDER BY id DESC LIMIT 1`, machine.id);
  return {
    // `null` veut dire « la plante n'a rien enregistré » : la page au poste affiche alors son bandeau
    // rouge, au lieu de composer le numéro du modèle comme s'il était celui du site
    emergency: saisies ? {
      fire_number: row.fire_number, civil_number: row.civil_number,
      injury_number: row.injury_number, hsee_number: row.hsee_number,
    } : null,
    emergencySource: saisies ? `site_settings ${site}` : null,
    products,
    chemicalFingerprint: machineChemicalFingerprint(products),
    photo: photo ? { doc_id: photo.id, file_name: photo.file_name, file_path: photo.file_path, title: photo.title } : null,
    jobSheet: jobSheet ? { title: String(jobSheet.title), file_name: String(jobSheet.file_name) } : null,
    locationLabel: zone ? String(zone.name) : null,
    // les deux repères d'annexe 5 sont saisis au registre : la fiche les relit à chaque génération,
    // donc une correction au dossier se retrouve sur la page affichée sans re-valider la machine
    stopButtonAt: String(machine.stop_button_at ?? "").trim() || null,
    startButtonAt: String(machine.start_button_at ?? "").trim() || null,
  };
}

export function listFiches(user: any, machineId: number) {
  const m = own.machine(user, machineId);
  return all<any>(
    `SELECT f.*, d.file_name AS source_file, d.title AS source_title,
       0 AS checklist_count   /* idem : plus de comptage corrélé par fiche */
     FROM machine_fiches f LEFT JOIN machine_documents d ON d.id = f.source_document_id
     WHERE f.machine_id = ? ORDER BY f.id DESC`, m.id
  ).map(decodeFiche);
}

/** Les JSON redeviennent des objets ; `coverage` reste un pourcentage. */
export function decodeFiche(row: any) {
  const parse = (v: unknown, fallback: any) => { try { return JSON.parse(String(v ?? "null")) ?? fallback; } catch { return fallback; } };
  return {
    ...row,
    risks: parse(row.risks, []), prevention: parse(row.prevention, []), ppe: parse(row.ppe, []),
    loto: parse(row.loto, []), critical: parse(row.critical, []), warnings: parse(row.warnings, []),
    poste: parse(row.poste, {}) ?? {},
  };
}

export function getFiche(user: any, ficheId: number) {
  const f = own.machineFiche(user, ficheId);
  const row = get<any>(
    `SELECT f.*, d.file_name AS source_file, d.title AS source_title, m.ref, m.name, m.family, m.site_code,
       m.manufacturer, m.model, m.serial_number, m.year_installed, m.status AS machine_status, m.criticality, m.position,
       m.location_id, m.hazard_sources, m.safety_functions, m.notes, m.subsite_id, m.zone_id,
       l.code AS location_code, l.name AS location_name,
       -- la fiche s'imprime avec le classement du parc : sans ces deux colonnes, la page au poste
       -- affichait « — » sous « Emplacement » pour une machine pourtant rattachée à un hall et à une zone
       ss.name AS subsite_name, ss.code AS subsite_code, zn.name AS zone_name, zn.code AS zone_code
     FROM machine_fiches f
     JOIN machines m ON m.id = f.machine_id
     LEFT JOIN locations l ON l.id = m.location_id
     LEFT JOIN machine_areas ss ON ss.id = m.subsite_id
     LEFT JOIN machine_areas zn ON zn.id = m.zone_id
     LEFT JOIN machine_documents d ON d.id = f.source_document_id
     WHERE f.id = ?`, f.id
  );
  const decoded = decodeFiche(row);
  // machines.status et machine_fiches.status portent le même nom de colonne : sans alias, « active »
  // écrasait « draft », la validation refusait de trancher une fiche qui ne l'était pas, et l'export
  // affichait l'état de la machine à la place du statut du document.
  return { ...decoded, chemical_stale: ficheChemicalStale(decoded.poste, f.machine_id), machine: shapeMachine({ ...row, status: row?.machine_status }) };
}

/** Un responsable HSEE valide (ou refuse) — la trace reste, la fiche ne s'efface jamais. */
export function reviewFiche(user: any, ficheId: number, action: "validate" | "reject", note = "") {
  const f = own.machineFiche(user, ficheId);
  if (action === "validate" && (user?.role === undefined)) throw new AuthError(403, "Session expirée.");
  const before = get<{ version: string; status: string }>(`SELECT version, status FROM machine_fiches WHERE id = ?`, f.id);
  if (action === "validate") {
    const row=get<any>('SELECT poste FROM machine_fiches WHERE id=?',f.id);
    if (ficheChemicalStale(decodeFiche({poste:row?.poste}).poste,f.machine_id)) throw new AuthError(409,'Produits ou FDS modifiés : régénérez la fiche avant validation.');
  }
  const status = action === "validate" ? "validated" : "rejected";
  run(`UPDATE machine_fiches SET status = ?, reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?`,
    status, user?.name ?? "système", f.id);
  const machine = getMachine(user, f.machine_id);
  logAudit({
    userId: user?.id ?? null, userName: user?.name, action: "review", entityType: "machine_fiche", entityId: f.id,
    entityLabel: `${machineTitle(machine)} — fiche v${before?.version ?? "?"}`,
    details: { decision: status, depuis: before?.status ?? "draft", note: note.slice(0, 300) },
  });
  return { ok: true, status };
}

export function listChecklists(user: any, machineId: number) {
  const m = own.machine(user, machineId);
  return all<any>(
    `SELECT c.*, f.version AS fiche_version FROM machine_checklists c
     LEFT JOIN machine_fiches f ON f.id = c.source_fiche_id
     WHERE c.machine_id = ? ORDER BY c.id DESC`, m.id
  ).map(c => ({ ...c, parsed: parseChecklist(c.items) }));
}

/** Le payload de `buildChecklist` est stocké en JSON : il en ressort tel quel. */
function parseChecklist(v: unknown): { items: any[]; groups: string[]; coverage: Record<string, number> } {
  try {
    const p = JSON.parse(String(v ?? "{}"));
    return {
      items: Array.isArray(p?.items) ? p.items : [],
      groups: Array.isArray(p?.groups) ? p.groups : [],
      coverage: p?.coverage && typeof p.coverage === "object" ? p.coverage : {},
    };
  } catch { return { items: [], groups: [], coverage: {} }; }
}

export function getChecklist(user: any, checklistId: number) {
  const c = own.machineChecklist(user, checklistId);
  const row = get<any>(
    `SELECT c.*, f.version AS fiche_version, f.coverage AS fiche_coverage, m.ref, m.name, m.family, m.site_code,
       m.manufacturer, m.model, m.year_installed, m.status AS machine_status, m.criticality, m.position, m.location_id,
       m.hazard_sources, m.safety_functions, l.code AS location_code, l.name AS location_name
     FROM machine_checklists c
     LEFT JOIN machine_fiches f ON f.id = c.source_fiche_id
     JOIN machines m ON m.id = c.machine_id
     LEFT JOIN locations l ON l.id = m.location_id
     WHERE c.id = ?`, c.id
  );
  // même piège que pour la fiche : la checklist a son propre statut, l'état de la machine ne
  // doit pas s'y substituer (sinon « draft » s'affiche « active » sur le document imprimé).
  return {
    machine: shapeMachine({ ...row, status: row?.machine_status }),
    ...row,
    parsed: parseChecklist(row.items),
  };
}

/** Lignes du registre exporté : chaque machine avec sa liasse, en une seule requête. */
export function registerRows(user: any, site?: string | null) {
  const { items } = listMachines(user, { site: site ?? null });
  const ids = items.map(m => m.id);
  const docs = ids.length
    ? all<any>(`SELECT machine_id, kind, title, file_name, pages, text_chars, version, uploaded_by, created_at
        FROM machine_documents WHERE machine_id IN (${ids.map(() => "?").join(",")}) ORDER BY kind, created_at DESC`, ...ids)
    : [];
  const byMachine = new Map<number, any[]>();
  for (const d of docs) {
    if (!byMachine.has(d.machine_id)) byMachine.set(d.machine_id, []);
    byMachine.get(d.machine_id)!.push(d);
  }
  return items.map(m => ({ ...m, documents: byMachine.get(m.id) ?? [] }));
}

/** Repère de la prochaine machine, pour pré-remplir le formulaire d'enregistrement. */
export function peekRef(user: any, site?: string | null) {
  const s = siteScope(user) || (site as string) || "WTNSB";
  return nextMachineRef(s);
}

/**
 * L'écran « fiches au poste » : une ligne par machine du périmètre, avec l'état de sa fiche la plus
 * récente. Ce n'est pas un second registre — mêmes machines, même clamp de plante — mais lu à l'envers :
 * ici on part de ce qui doit être affiché au mur, et la colonne qui reste vide saute aux yeux.
 */
export function parkFiches(user: any, site?: string | null) {
  const scope = effSite(user, site ?? null);
  const where = scope ? "WHERE m.site_code = ?" : "";
  const params: any[] = scope ? [scope] : [];
  const rows = all<any>(
    `SELECT m.id, m.ref, m.name, m.site_code, m.family, m.status AS machine_status, m.position,
       ss.name AS subsite_name, zn.name AS zone_name,
       (SELECT COUNT(*) FROM machine_documents d WHERE d.machine_id = m.id AND d.kind = 'manual') AS manual_count,
       f.id AS fiche_id, f.version, f.status AS fiche_status, f.coverage, f.engine,
       f.created_at, f.created_by, f.reviewed_at, f.reviewed_by
     FROM machines m
     LEFT JOIN machine_areas ss ON ss.id = m.subsite_id
     LEFT JOIN machine_areas zn ON zn.id = m.zone_id
     LEFT JOIN machine_fiches f ON f.id = (SELECT f2.id FROM machine_fiches f2 WHERE f2.machine_id = m.id ORDER BY f2.id DESC LIMIT 1)
     ${where}
     ORDER BY CASE WHEN f.status = 'validated' THEN 1 ELSE 0 END, m.site_code, m.ref`,
    ...params,
  );
  const summary = {
    total: rows.length,
    validated: rows.filter(r => r.fiche_status === "validated").length,
    draft: rows.filter(r => r.fiche_status === "draft").length,
    rejected: rows.filter(r => r.fiche_status === "rejected").length,
    none: rows.filter(r => !r.fiche_id).length,
    sites: [...new Set(rows.map(r => String(r.site_code ?? "")))].filter(Boolean).sort(),
  };
  return { items: rows, summary };
}

/**
 * L'écran « manuels & fiches techniques » : les pièces jointes du parc, plante par plante. La fiche au
 * poste se construit à partir de ces documents — ils méritent donc leur propre vue, où l'on voit d'un
 * coup d'œil une machine sans manuel (elle ne pourra jamais avoir de fiche) et un manuel déjà lu.
 */
export function parkDocuments(user: any, opts: { site?: string | null; kind?: string | null; onlyNoManual?: boolean } = {}) {
  const scope = effSite(user, opts.site ?? null);
  const where: string[] = [];
  const params: any[] = [];
  if (scope) { where.push("m.site_code = ?"); params.push(scope); }
  if (opts.kind) { where.push("d.kind = ?"); params.push(normalizeDocKind(opts.kind)); }
  if (opts.onlyNoManual) where.push("(SELECT COUNT(*) FROM machine_documents x WHERE x.machine_id = m.id AND x.kind = 'manual') = 0");
  const sql = `FROM machine_documents d JOIN machines m ON m.id = d.machine_id
    ${where.length ? `WHERE ${where.join(" AND ")}` : ""}`;
  const rows = all<any>(
    `SELECT d.id, d.machine_id, d.kind, d.title, d.version, d.issuer, d.language, d.file_name,
       d.mime_type, d.size, d.pages, d.text_chars, d.status, d.uploaded_by, d.created_at,
       m.ref, m.name, m.site_code
     ${sql} ORDER BY m.site_code, m.ref, d.kind, d.id DESC`,
    ...params,
  );
  const machines = get<any>(
    `SELECT COUNT(*) AS total,
       SUM(CASE WHEN (SELECT COUNT(*) FROM machine_documents x WHERE x.machine_id = m.id AND x.kind = 'manual') > 0 THEN 1 ELSE 0 END) AS with_manual
     FROM machines m ${scope ? "WHERE m.site_code = ?" : ""}`,
    ...(scope ? [scope] : []),
  );
  const read = rows.filter(r => Number(r.text_chars ?? 0) > 0).length;
  return {
    items: rows,
    summary: {
      total: rows.length,
      manual: rows.filter(r => r.kind === "manual").length,
      read,
      machines: Number(machines?.total ?? 0),
      noManual: Math.max(0, Number(machines?.total ?? 0) - Number(machines?.with_manual ?? 0)),
    },
  };
}

/**
 * La pièce jointe que la page au poste montre comme photo du poste. `null` rend la main au dossier
 * (la dernière image téléversée). Un document qui n'appartient pas à la machine, ou qui n'est pas une
 * image que pdf-lib sait embarquer, est refusé : mieux vaut un refus à l'écran qu'une page A4 muette
 * à l'impression.
 */
export function setMachinePhoto(user: any, machineId: number, docId: number | null) {
  const m = own.machine(user, machineId);
  let picked: { id: number; file_name: string; file_path: string } | undefined;
  if (docId !== null) {
    const id = Number(docId);
    if (!Number.isInteger(id) || id <= 0) throw new AuthError(400, "Identifiant de document attendu.");
    const d = own.machineDoc(user, id);
    picked = get<{ id: number; file_name: string; file_path: string }>(
      `SELECT id, file_name, file_path FROM machine_documents WHERE id = ? AND machine_id = ?`, d.id, m.id);
    if (!picked) throw new AuthError(404, "Ce document n'appartient pas à cette machine.");
    const ext = path.extname(String(picked.file_path)).toLowerCase();
    if (![".png", ".jpg", ".jpeg"].includes(ext)) {
      throw new AuthError(400, `La page au poste n'imprime que des images PNG ou JPEG — « ${picked.file_name} » est en ${ext.replace(".", "") || "format inconnu"}.`);
    }
    if (!fs.existsSync(path.join(UPLOAD_DIR, path.basename(String(picked.file_path))))) {
      throw new AuthError(410, `Fichier introuvable sur le serveur (${picked.file_name}) — retéléversez-le ou choisissez une autre image.`);
    }
  }
  run(`UPDATE machines SET photo_doc_id = ?, updated_at = datetime('now') WHERE id = ?`, picked?.id ?? null, m.id);
  logAudit({
    userId: user?.id ?? null, userName: user?.name, action: "update", entityType: "machine", entityId: m.id,
    entityLabel: `${m.ref} — photo de la fiche au poste`,
    details: { photo_doc_id: picked?.id ?? null, file: picked?.file_name ?? "(dossier)" },
  });
  return { photo_doc_id: picked?.id ?? null, file_name: picked?.file_name ?? null };
}

/**
 * Reprendre une figure du manuel : la page N du document `docId` est ouverte, l'image la plus grande
 * en sort (candidat `candidate` si l'écran en a choisi une autre), et le fichier obtenu devient la
 * photo du poste. Aucune image n'est ré-encodée quand le manuel la contient déjà en JPEG : une photo
 * de sécurité recodée perd les détails que l'opérateur est censé vérifier.
 */
export async function extractFigureAsPhoto(
  user: any, machineId: number, docId: number, opts: { page: number; candidate?: number; asPhoto?: boolean },
) {
  const m = own.machine(user, machineId);
  const d = own.machineDoc(user, docId);
  if (d.machine_id !== m.id) throw new AuthError(404, "Ce document ne appartient pas à cette machine.");
  const stored = get<{ file_name: string; file_path: string; title: string; issuer: string }>(
    `SELECT file_name, file_path, title, issuer FROM machine_documents WHERE id = ?`, d.id);
  const onDisk = path.join(UPLOAD_DIR, path.basename(String(stored?.file_path ?? "")));
  if (!stored?.file_path || !fs.existsSync(onDisk)) {
    throw new AuthError(410, `Fichier introuvable sur le serveur (${stored?.file_name ?? "manuel"}) — retéléversez-le.`);
  }
  if (path.extname(onDisk).toLowerCase() !== ".pdf") {
    throw new AuthError(400, "Extraire une figure n'est possible que depuis un manuel PDF.");
  }
  const { extractPageFigure } = await import("./pdf-figure");
  const report = await extractPageFigure(fs.readFileSync(onDisk), Number(opts?.page));
  const pool = report.candidates;
  if (!pool.length) {
    const why = report.skipped.map(s => s.why).join(" · ");
    throw new AuthError(409, `Aucune image reprenable page ${report.page} du manuel « ${stored?.title || stored?.file_name} »` +
      (why ? ` — ${why}` : " (cette page ne contient pas d'image)") + " — téléversez la photo au poste.");
  }
  const want = opts.candidate === undefined || opts.candidate === null ? 0 : Number(opts.candidate);
  const fig = pool[Math.max(0, Math.min(pool.length - 1, Math.trunc(want)))];
  const ext = fig.kind === "jpeg" ? ".jpg" : ".png";
  const safeName = `${String(m.ref).replace(/[^\w-]/g, "")}_photo_p${report.page}_${Date.now()}_${crypto.randomBytes(3).toString("hex")}${ext}`;
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  fs.writeFileSync(path.join(UPLOAD_DIR, safeName), Buffer.from(fig.bytes));
  const title = `Photo du poste — figure reprise du manuel « ${String(stored?.title || stored?.file_name).slice(0, 60)} », page ${report.page}`;
  const id = Number(run(
    `INSERT INTO machine_documents (machine_id, kind, title, file_name, file_path, mime_type, size, version, language,
       issuer, pages, text_chars, status, uploaded_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    m.id, "photo", title, safeName, safeName, fig.kind === "jpeg" ? "image/jpeg" : "image/png", fig.bytes.length,
    "1.0", "fr", String(stored?.issuer ?? "").slice(0, 120), report.page, 0, "current", user?.name ?? "système"
  ).lastInsertRowid);
  if (opts.asPhoto !== false) setMachinePhoto(user, m.id, id);
  logAudit({
    userId: user?.id ?? null, userName: user?.name, action: "create", entityType: "machine_document", entityId: id,
    entityLabel: title.slice(0, 180),
    details: { from_document: docId, page: report.page, largeur: fig.width, hauteur: fig.height, octets: fig.bytes.length,
      encodage: fig.filter, autres_images: pool.length - 1, ecartees: report.skipped.length },
  });
  return {
    document_id: id, file_name: safeName, title, width: fig.width, height: fig.height,
    bytes: fig.bytes.length, kind: fig.kind, page: report.page, pages: report.pages,
    candidates: pool.length, skipped: report.skipped,
  };
}

/**
 * Corriger la fiche au poste avant de l'imprimer.
 *
 * Le gabarit de l'annexe 5 est une page que l'on remplit à la main au bureau avant de l'afficher
 * devant l'opérateur : une description, douze cases de dangers, les EPI, les consignes, les réflexes
 * de secours. Le générateur pose ce que le dossier et le manuel contiennent ; l'agent de terrain
 * corrige ce que le manuel ne dit pas. Ce que cette fonction accepte est donc exactement la liste des
 * rubriques imprimées — pas une de plus :
 *
 *   · `description`, `hazards` (12 cases, le vide devient « RAS »), `hazard_signs` (un pictogramme
 *     ISO 7010 du corpus par case, `null` pour n'en pas mettre), `ppeCells`, `generales`,
 *     `particulieres`, `produits`, `produitsNote`, `secours_actions`, `stop_button_at`,
 *     `start_button_at`, `photo`.
 *   · Les numéros de secours, la classification et l'emplacement NE SONT PAS éditables ici : ils
 *     viennent des réglages de la plante et du registre, et une fiche au poste qui les laisserait
 *     retoucher par personne prendrait le risque d'imprimer un faux numéro.
 *
 * Une fiche validée ou refusée ne se corrige pas : ce qui a été tranché reste au dossier, on génère
 * une nouvelle version. La correction est tracée dans le document (`poste.edited`) comme l'annexe
 * trace « par: » en pied de page.
 */
const clip = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const listField = (v: unknown, max: number, size: number) => {
  const arr = Array.isArray(v) ? v : typeof v === "string" ? v.split(/\r?\n/) : [];
  return arr.map(e => (typeof e === "string" ? e : String((e as any)?.text ?? ""))).map(t => clip(t, size)).filter(Boolean).slice(0, max);
};

export function editFichePoste(user: any, ficheId: number, patch: Record<string, any>) {
  const f = own.machineFiche(user, ficheId);
  const row = get<any>(`SELECT * FROM machine_fiches WHERE id = ?`, f.id);
  if (row.status !== "draft" && row.status !== "rejected") {
    throw new AuthError(409, `La fiche est « ${row.status} » : un document tranché ne se corrige pas, générez une nouvelle version depuis le dossier.`);
  }
  let poste: Record<string, any>;
  try { poste = JSON.parse(String(row.poste ?? "{}")) ?? {}; } catch { poste = {}; }
  const touched: string[] = [];
  const has = (k: string) => Object.prototype.hasOwnProperty.call(patch ?? {}, k);

  if (has("description")) { poste.description = clip(patch.description, 300); poste.descriptionSource = "corrigée au poste par " + (user?.name ?? "—"); touched.push("description"); }
  if (has("hazards")) {
    const cells = (Array.isArray(patch.hazards) ? patch.hazards : []).map(h => clip(h, 90));
    if (cells.length > 96) throw new AuthError(400, "Quatre-vingt-seize cases au plus par fiche ; répartissez les autres sur une fiche annexe.");
    const signs = Array.isArray(patch.hazard_signs) ? patch.hazard_signs : [];
    const allowed = Object.keys(WARN_SIGN_LABELS) as string[];
    const out: (string | null)[] = [];
    const filled: string[] = [];
    cells.forEach((h, i) => {
      if (!h || h === "RAS") return;
      filled.push(h);
      const s = signs[i];
      if (s !== null && s !== undefined && s !== "" && !allowed.includes(String(s))) {
        throw new AuthError(400, `Pictogramme inconnu : « ${clip(s, 24)} ». La page n'affiche que les signes du corpus ISO 7010 de la plateforme.`);
      }
      out.push(s ? String(s) : null);
    });
    // la même règle que le générateur : rangées complètes de trois cases, douze au minimum — sinon la
    // page imprimée et la page corrigée n'auraient pas la même grille sous les yeux de l'opérateur
    const n = Math.max(12, Math.ceil(filled.length / 3) * 3);
    poste.hazards = padRAS(filled.length ? filled : ["RAS"]);
    while (poste.hazards.length < n) poste.hazards.push("RAS");
    poste.hazard_signs = out.slice(0, poste.hazards.length);
    while (poste.hazard_signs.length < poste.hazards.length) poste.hazard_signs.push(null);
    touched.push("hazards");
  }
  if (has("ppeCells")) {
    const cells = (Array.isArray(patch.ppeCells) ? patch.ppeCells : [])
      .map(p => ({ label: clip(typeof p === "string" ? p : p?.label, 28), sign: clip(typeof p === "string" ? "" : p?.sign, 24) || null, standard: clip(typeof p === "string" ? "" : p?.standard, 24) }))
      .filter(p => p.label);
    if (cells.length > 12) throw new AuthError(400, "Douze cases d'EPI au plus sur la page au poste.");
    poste.ppeCells = cells.length ? cells : [{ label: "RAS", sign: null, standard: "" }];
    while (poste.ppeCells.length % 3) poste.ppeCells.push({ label: "RAS", sign: null, standard: "" });
    touched.push("ppeCells");
  }
  if (has("generales")) {
    poste.generales = listField(patch.generales, 10, 160).map(text => ({ text, source: "saisie au poste par " + (user?.name ?? "—") }));
    touched.push("generales");
  }
  if (has("particulieres")) {
    poste.particulieres = listField(patch.particulieres, 12, 200).map(text => ({ text, origin: "poste", for_risk: "" }));
    touched.push("particulieres");
  }
  if (has("secours_actions")) {
    poste.secours = { ...(poste.secours ?? {}), actions: listField(patch.secours_actions, 8, 120).map(text => ({ text, source: "saisie au poste" })) };
    touched.push("secours_actions");
  }
  if (has("produits") && poste.chemical_fingerprint) throw new AuthError(409,"Modifiez les produits dans le dossier machine puis régénérez la fiche.");
  if (has("produits")) {
    const prods = (Array.isArray(patch.produits) ? patch.produits : [])
      .map(p => ({ name: clip(p?.name, 90), ref: clip(p?.ref, 24), hazard: clip(p?.hazard, 24) })).filter(p => p.name);
    poste.produits = prods.slice(0, 8);
    poste.produitsNote = clip(patch.produitsNote ?? (prods.length ? "produits déclarés au poste" : "RAS — aucun produit rattaché au poste"), 240);
    touched.push("produits");
  } else if (has("produitsNote")) {
    poste.produitsNote = clip(patch.produitsNote, 240); touched.push("produitsNote");
  }
  if (has("stop_button_at")) { poste.stop_button_at = clip(patch.stop_button_at, 160); touched.push("stop_button_at"); }
  if (has("start_button_at")) { poste.start_button_at = clip(patch.start_button_at, 160); touched.push("start_button_at"); }
  if (has("photo")) {
    const p = patch.photo;
    if (p === null) { poste.photo = null; }
    else {
      const id = Number(p?.doc_id ?? p);
      if (!Number.isInteger(id) || id <= 0) throw new AuthError(400, "Identifiant de document attendu pour la photo.");
      const d = get<{ id: number; file_name: string; file_path: string; title: string; machine_id: number }>(
        `SELECT id, file_name, file_path, title, machine_id FROM machine_documents WHERE id = ?`, id);
      if (!d || d.machine_id !== row.machine_id) throw new AuthError(404, "Cette image n'appartient pas à la machine de la fiche.");
      const ext = path.extname(String(d.file_path)).toLowerCase();
      if (![".png", ".jpg", ".jpeg"].includes(ext)) throw new AuthError(400, `La page n'imprime que du PNG ou du JPEG — « ${d.file_name} » est en ${ext.replace(".", "") || "format inconnu"}.`);
      poste.photo = { doc_id: d.id, file_name: d.file_name, file_path: d.file_path, title: d.title };
    }
    touched.push("photo");
  }
  if (!touched.length) throw new AuthError(400, "Rien à corriger : aucune rubrique reconnue dans la demande.");

  poste.edited = { at: new Date().toISOString().slice(0, 19).replace("T", " "), by: user?.name ?? "—", fields: touched };
  run(`UPDATE machine_fiches SET poste = ? WHERE id = ?`, JSON.stringify(poste), row.id);
  logAudit({
    userId: user?.id ?? null, userName: user?.name, action: "update", entityType: "machine_fiche", entityId: row.id,
    entityLabel: `fiche au poste v${row.version} — correction avant impression`,
    details: { rubriques: touched, statut: row.status },
  });
  return { id: row.id, edited: poste.edited, poste };
}
