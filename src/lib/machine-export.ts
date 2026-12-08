/*
 * Module 1 — export PDF et Excel des documents de machine.
 *
 * Un seul fichier pour les deux formats, volontairement : la fiche et la checklist doivent dire
 * la même chose à l'écran, en PDF et dans le classeur. Les deux lecteurs partent donc du même
 * payload, et la palette est celle du rapport produits (`report-xlsx.ts`) pour que les deux
 * documents se reconnaissent comme une seule famille.
 *
 * Le PDF est tracé avec `pdf-lib` + polices standard (WinAnsi) : aucun binaire externe, aucun
 * réseau, reproductible sur le poste Windows de la plante. Le classeur sort de `exceljs`, seul
 * capable de poser fusions, fills et liste de validation — la colonne « Résultat » de la
 * checklist est une liste déroulante, c'est ce qui la rend utilisable au poste.
 */
import ExcelJS from "exceljs";
import { addPosteSummary } from "./poste-workbook";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { DOC_KIND_FR, criticalityLabel, familyLabel, statusLabel } from "./machines";
import { posteEmplacement } from "./machine-gen";
import { DEFAULT_LANG, UI, isLang, t as uiT, type UiLang } from "./ui-lang";
import { PPE_SIGNS } from "./iso-7010";
import { WARN_SIGN_PAINT, WARN_SIGNS, type WarnSignArtwork } from "./iso-7010-warn";
import { drawLeoniMark, LEONI_WORDMARK } from "./leoni-mark";

/* ------------------------------------------------------------------ palette */

const INK = "FF1F2A37";
const MUTED = "FF6B7280";
const BAND = "FF2F4358";
const HEAD = "FF44546A";
const ZEBRA = "FFF5F7FA";
const OK = "FFE2EFDA", OK_INK = "FF375623";
const WARN = "FFFFF2CC", WARN_INK = "FF7F6000";
const BAD = "FFFCE4D6", BAD_INK = "FF843C0C";
const RULE = "FFD1D5DB";
const MONO = "Consolas";
const thin = { style: "thin" as const, color: { argb: RULE } };
const BORDER = { top: thin, left: thin, bottom: thin, right: thin };

const LEVEL: Record<string, string> = { fort: "Élevé", moyen: "Moyen", a_confirmer: "À confirmer" };
const SEVERITY: Record<string, string> = { bloquant: "Arrêt immédiat", a_traiter: "À traiter", suivi: "À suivre" };
const FICHE_STATUS: Record<string, string> = { draft: "brouillon — à valider", validated: "validée", rejected: "refusée" };

export interface ExportMeta {
  machine: any;
  /** Le manuel lu, en une ligne — ce que le document couvre. */
  source: string;
  generatedAt: string;
  by: string;
  /** Mot de garde du document (`#[Internal]` sur l'annexe d'origine) — porté par les exports. */
  classification?: string;
  /** Référence du gabarit dont reprend la mise en page (IT TN 3501 · Annexe 5). */
  sheet?: string;
  /** La plante, telle que le registre la nomme — imprimée sous le sigle. */
  site?: string;
}

/** Les mêmes champs d'identification en PDF, en Excel et à l'écran. */
export function identification(m: any): [string, string][] {
  return [
    ["Référence interne", String(m.ref ?? "—")],
    ["Désignation", String(m.name ?? "—")],
    ["Famille", familyLabel(m.family)],
    ["Plante", String(m.site_code ?? "—")],
    ["Emplacement exact", String(m.location_label || m.position || m.location_name || "non précisé")],
    ["Sous-site", String(m.subsite_label || m.subsite_name || "non classée")],
    ["Zone de process", String(m.zone_label || m.zone_name || "non classée")],
    ["Constructeur", String(m.manufacturer || "non renseigné")],
    ["Modèle / type", String(m.model || "non renseigné")],
    ["N° de série", String(m.serial_number || "non renseigné")],
    ["Année de 1re installation", m.year_installed ? String(m.year_installed) : "non renseignée"],
    ["État", statusLabel(m.status)],
    ["Criticité", criticalityLabel(m.criticality)],
    ["Fonctions de sécurité déclarées", (m.safety_functions_list ?? []).length ? (m.safety_functions_list as string[]).join(", ") : "aucune"],
    ["Énergies et sources dangereuses", (m.hazard_sources_list ?? []).length ? (m.hazard_sources_list as string[]).join(", ") : "aucune déclarée"],
    ["Dernière vérification", `${String(m.last_check_at || "—")}${m.next_check_at ? ` · prochaine : ${m.next_check_at}` : " · prochaine : non planifiée"}`],
  ];
}

/* ------------------------------------------------------------------ kit XLSX */

type ColSpec = { head: string; width: number; wrap?: boolean; mono?: boolean; align?: "left" | "center" | "right" };

/** Bandeau de titre (lignes 1-3), l'en-tête de colonnes étant posé par `headerRow`. */
function titleBlock(ws: ExcelJS.Worksheet, opts: { title: string; subtitle: string; note?: string; ncols: number }) {
  ws.mergeCells(1, 1, 1, opts.ncols);
  const t = ws.getCell(1, 1);
  t.value = opts.title;
  t.font = { name: "Calibri", size: 15, bold: true, color: { argb: "FFFFFFFF" } };
  t.alignment = { vertical: "middle", indent: 1 };
  ws.getRow(1).height = 27;
  for (let c = 1; c <= opts.ncols; c++) ws.getCell(1, c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: BAND } };

  ws.mergeCells(2, 1, 2, opts.ncols);
  const s = ws.getCell(2, 1);
  s.value = opts.subtitle;
  s.font = { name: "Calibri", size: 9.5, color: { argb: "FFE5E7EB" } };
  s.alignment = { vertical: "middle", indent: 1 };
  ws.getRow(2).height = 16;
  for (let c = 1; c <= opts.ncols; c++) ws.getCell(2, c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEAD } };

  const noteRow = 3;
  ws.mergeCells(noteRow, 1, noteRow, opts.ncols);
  const n = ws.getCell(noteRow, 1);
  n.value = opts.note ?? "";
  n.font = { name: "Calibri", size: 8.5, italic: true, color: { argb: MUTED } };
  n.alignment = { vertical: "middle", wrapText: true, indent: 1 };
  ws.getRow(noteRow).height = opts.note ? 28 : 6;
}

function headerRow(ws: ExcelJS.Worksheet, row: number, headers: string[]) {
  const r = ws.getRow(row);
  headers.forEach((h, i) => {
    const cell = r.getCell(i + 1);
    cell.value = h;
    cell.font = { name: "Calibri", size: 9.5, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEAD } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = BORDER;
  });
  r.height = 26;
}

function applyCols(ws: ExcelJS.Worksheet, spec: ColSpec[]) {
  spec.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    col.width = c.width;
    col.alignment = { vertical: "top", horizontal: c.align ?? "left", wrapText: c.wrap ?? false };
    col.font = { name: c.mono ? MONO : "Calibri", size: 9.5, color: { argb: INK } };
  });
}

/** Grille légère ; la hauteur reste automatique pour que le texte qui tourne ne soit pas coupé. */
function stripe(ws: ExcelJS.Worksheet, firstRow: number, lastRow: number, ncols: number) {
  for (let r = firstRow; r <= lastRow; r++) {
    const row = ws.getRow(r);
    if ((r - firstRow) % 2 === 1) {
      for (let c = 1; c <= ncols; c++) row.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: ZEBRA } };
    }
    for (let c = 1; c <= ncols; c++) row.getCell(c).border = { bottom: { style: "hair", color: { argb: RULE } } };
  }
}

function paint(cell: ExcelJS.Cell, tone: "ok" | "warn" | "bad" | null) {
  if (!tone) return;
  const [bg, ink] = tone === "ok" ? [OK, OK_INK] : tone === "warn" ? [WARN, WARN_INK] : [BAD, BAD_INK];
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bg } };
  cell.font = { name: "Calibri", size: 9.5, bold: true, color: { argb: ink } };
}

function finishSheet(ws: ExcelJS.Worksheet, opts: { ncols: number; lastRow: number; headerRow: number; landscape?: boolean }) {
  const { ncols, lastRow } = opts;
  const h = opts.headerRow;
  if (lastRow > h) ws.autoFilter = { from: { row: h, column: 1 }, to: { row: lastRow, column: ncols } };
  ws.views = [{ state: "frozen", xSplit: 0, ySplit: h, topLeftCell: `A${h + 1}`, showGridLines: true }];
  ws.pageSetup = {
    orientation: opts.landscape === false ? "portrait" : "landscape",
    fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9,
    printTitlesRow: `1:${h}`, margins: { left: 0.35, right: 0.35, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
  };
  ws.headerFooter = { oddFooter: "&L&F · &A · &P/&N&RPlateforme HSEE — LEONI", oddHeader: "" };
}

function newWorkbook(title: string, by: string) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Plateforme HSEE — LEONI";
  wb.lastModifiedBy = by;
  wb.created = new Date();
  wb.title = title;
  return wb;
}

/* ------------------------------------------------------------------ les libellés imprimés
 * Une page A4 au poste se relit dans la langue du compte qui l'imprime : bandeau, titres de rubrique,
 * en-têtes de colonnes et mots d'origine suivent ce choix. Le contenu, lui, ne bouge pas — il vient du
 * dossier machine et de la relecture humaine, et une consigne de sécurité traduite sans relecteur serait
 * pire que bilingue.
 *
 * La table se lit à l'envers : un libellé est cherché par son texte français, tel qu'il est écrit dans ce
 * fichier. Le français est donc rendu mot pour mot, sans risque de reformuler un gabarit approuvé ; un
 * libellé que le dictionnaire ne connaît pas reste en français au lieu de s'afficher en clé.
 */
const POSTE_BY_FR: Record<string, string> = {};
for (const [key, entry] of Object.entries(UI)) {
  if (key.startsWith('p.')) POSTE_BY_FR[entry.fr] = key;
}

/** `(fr) => libellé dans la langue demandée`, le français servant de repli. */
export function posteLabels(lang?: unknown): (fr: string) => string {
  const l: UiLang = isLang(lang) ? lang : DEFAULT_LANG;
  return (fr: string) => {
    const key = POSTE_BY_FR[fr];
    return key ? uiT(l, key) : fr;
  };
}

/* ------------------------------------------------------------------ fiche → XLSX
 * Les quatre générateurs « analyse » (fiche de sécurité PDF + classeur, checklist PDF + classeur) sont
 * retirés du dépôt (2026-11-25) : le catalogue des documents générés tient en trois pièces — fiche
 * sécurité au poste (A4 + grille), FDS simplifiée (page + classeur), rapports d'inventaire. Les tables
 * `machine_fiches` / `machine_checklists` restent en base, ce qui a été produit avant se relit.
 * L'espace récupéré : ~14 Ko de code de tracé, deux formats de moins à maintenir et à faire coïncider. */

export interface FicheExportInput { fiche: any; meta: ExportMeta }

/** Fiche de sécurité au poste : la fiche, la machine, les preuves, les points critiques, la trace. */
/** Geste de poste déduit du type de consigne citée — rien d'autre que ce que la phrase dit. */
export function actionFor(s: string): string {
  if (/verrouill|condamn|consign|cadenas/i.test(s)) return "vérifier la condamnation nominative posée avant tout accès";
  if (/gants|bijoux|v\w*tements|cheveux|tenue/i.test(s)) return "contrôle de la tenue et retrait des bijoux avant le poste";
  if (/deux mains|biman/i.test(s)) return "essai du cycle bimanuel au démarrage de poste";
  if (/distance|zone|accè/i.test(s)) return "marquer la zone, vérifier l'absence de personne avant le cycle";
  if (/tension|électri|armoire|terre/i.test(s)) return "vérification d'absence de tension par du personnel habilité";
  if (/pression|hydraul|purg/i.test(s)) return "purge et chute de pression constatées avant démontage";
  if (/bruit|db\(a\)|dB/i.test(s)) return "protection auditive portée dans la zone signalée";
  if (/levage|charge|suspendue|soulevée|calage/i.test(s)) return "personne hors de la zone de levage, calage posé";
  if (/formation|autoris|habilit|qualifi/i.test(s)) return "vérifier l'habilitation avant de laisser l'opérateur au poste";
  return "reporter la consigne au poste, l'afficher et la contrôler à la prise de poste";
}

function traceSheet(wb: ExcelJS.Workbook, fiche: any, meta: ExportMeta, name: string) {
  const ws = wb.addWorksheet(name);
  titleBlock(ws, { title: "Ce qui a produit ce document", subtitle: "Aucune ligne de cette fiche ne vient d'ailleurs", note: "Un document sans source n'est pas opposable : ces trois colonnes sont là pour l'audit.", ncols: 3 });
  headerRow(ws, 4, ["Élément", "Valeur", "Ce que ça garantit"]);
  applyCols(ws, [{ head: "Élément", width: 26 }, { head: "Valeur", width: 78, wrap: true }, { head: "Ce que ça garantit", width: 54, wrap: true }]);
  const rows: [string, string, string][] = [
    ["Moteur", String(fiche.engine ?? "—"), "ce qui a pu être écrit sans intervention humaine"],
    ["Document source", `${fiche.source_title ?? "—"} (${fiche.source_file ?? "fichier absent"})`, "le manuel lu, rattaché à la machine"],
    ["Lu", `${fiche.manual_pages ?? 0} page(s) · ${fiche.manual_chars ?? 0} caractères`, "une lecture partielle se voit ici"],
    ["Couverture", `${fiche.coverage ?? 0} % des dangers attendus pour la famille`, "ce qui manque est listé en feuille 3, pas caché"],
    ["Statut", FICHE_STATUS[String(fiche.status)] ?? String(fiche.status ?? "—"), "une fiche non validée ne s'affiche pas au poste"],
    ["Générée par", `${String(fiche.created_by ?? "—")} le ${String(fiche.created_at ?? "—")}`, "qui a lancé la production du document"],
    ["Validée par", fiche.reviewed_by ? `${fiche.reviewed_by} le ${String(fiche.reviewed_at ?? "").slice(0, 10)}` : "personne à ce jour", "la responsabilité de la fiche reste humaine"],
    ["Manquements ouverts", `${(fiche.warnings ?? []).length}`, "la fiche dit elle-même ce qu'il reste à faire"],
    ["Sources normatives", "EN ISO 12100:2010 · EN ISO 13849-1 · 14118 · 14119 · 14120 · 13850 · 13851 · 13857 · 14122 ; IEC 60204-1 §5.6-5.8 et §18 ; ISO 4413 · 4414 ; ISO 9927-1 ; ISO 11228-1 ; ISO 9612 ; IEC 60825-1 ; directives 2006/42/CE (→ Règlement (UE) 2023/1230 au 20.01.2027), 2003/10/CE, 2002/44/CE, 1999/92/CE, 2014/68/UE, (UE) 2016/425",
      "références documentaires citées ligne à ligne ; la plateforme ne revendique aucune certification ni conformité"],
  ];
  let r = 5;
  for (const [a, b, c] of rows) {
    const row = ws.getRow(r++);
    row.values = [a, b, c];
    row.getCell(1).font = { name: "Calibri", size: 9.5, bold: true };
  }
  stripe(ws, 5, r - 1, 3);
  finishSheet(ws, { ncols: 3, lastRow: r - 1, headerRow: 4 });
  return { name: ws.name!, rows: r - 5 };
}

/* ------------------------------------------------------------------ checklist → XLSX */

export interface ChecklistExportInput { checklist: any; meta: ExportMeta }

const GROUP_WHY: Record<string, string> = {
  "Prise de poste": "l'environnement immédiat : éclairage, sol, dégagements, extincteurs, manuel disponible au poste",
  "Avant démarrage": "ce qui doit être vrai avant que la machine ne bouge",
  "Dispositifs de sécurité": "la fonction de sécurité elle-même : arrêt d'urgence, verrouillage de capot, rideau, bimanuel",
  "Pendant l'opération": "les dangers que le fabricant décrit pendant le cycle",
  "Fin de poste et consignation": "l'absence d'énergie stockée et une remise en service maîtrisée",
  "Vérifications réglementaires": "les contrôles périodiques exigés, avec leur date et leur document classé",
  "Points signalés par le manuel": "les interdictions et précautions que le fabricant a lui-même jugées critiques",
};

/* ------------------------------------------------------------------ registre → XLSX */

export async function buildRegisterWorkbook(rows: any[], opts: { site: string | null; by: string }): Promise<{ buffer: Buffer; sheets: { name: string; rows: number }[]; dataRows: number }> {
  const wb = wb0x("Registre du parc machines", opts.by);
  const out: { name: string; rows: number }[] = [];
  const nDocs = rows.reduce((a, r) => a + (r.doc_count || 0), 0);
  const noManual = rows.filter((r: any) => !r.manual_count).length;
  const drafted = rows.filter((r: any) => r.fiche_status).length;

  {
    const ws = wb.addWorksheet("1. Registre");
    titleBlock(ws, {
      title: "REGISTRE DU PARC MACHINES",
      subtitle: `${opts.site ? `plante ${opts.site}` : "toutes les plantes"} · ${rows.length} machine(s) · ${nDocs} document(s) rattaché(s) · exporté le ${new Date().toISOString().slice(0, 16).replace("T", " ")} par ${opts.by}`,
      note: noManual ? `${noManual} machine(s) sans manuel joint : la fiche de sécurité et la checklist ne peuvent pas être générées pour elles.` : "Chaque machine doit porter son emplacement exact, son constructeur, son année de 1re installation et son état.",
      ncols: 17,
    });
    headerRow(ws, 4, ["Référence", "Désignation", "Famille", "Plante", "Sous-site", "Zone de process", "Emplacement exact", "Constructeur", "Modèle", "N° de série", "1re install.", "État", "Criticité", "Fonctions de sécurité", "Docs", "Fiche", "Prochaine vérif."]);
    applyCols(ws, [
      { head: "Référence", width: 17, mono: true }, { head: "Désignation", width: 36, wrap: true }, { head: "Famille", width: 24, wrap: true },
      { head: "Plante", width: 8, align: "center" }, { head: "Sous-site", width: 16, wrap: true }, { head: "Zone de process", width: 20, wrap: true },
      { head: "Emplacement exact", width: 40, wrap: true }, { head: "Constructeur", width: 20, wrap: true },
      { head: "Modèle", width: 17, wrap: true }, { head: "N° de série", width: 17, mono: true }, { head: "1re install.", width: 10, align: "center" },
      { head: "État", width: 19, wrap: true }, { head: "Criticité", width: 20, wrap: true }, { head: "Fonctions de sécurité", width: 26, wrap: true },
      { head: "Docs", width: 6, align: "center" }, { head: "Fiche", width: 14, align: "center" }, { head: "Prochaine vérif.", width: 14, align: "center" },
    ]);
    let r = 5;
    for (const m of rows) {
      const row = ws.getRow(r++);
      row.values = [m.ref, m.name, familyLabel(m.family), m.site_code, m.subsite_name || "non classée", m.zone_name || "non classée",
        m.location_label || m.position || "non précisé",
        m.manufacturer || "—", m.model || "—", m.serial_number || "—", m.year_installed || "—", statusLabel(m.status),
        criticalityLabel(m.criticality), (m.safety_functions_list ?? []).join(", ") || "aucune", m.doc_count || 0,
        FICHE_STATUS[String(m.fiche_status ?? "")] ?? "aucune", m.next_check_at || "—"];
      // le classement se voit : une machine sans sous-site ne se retrouve pas quand on compte un hall
      if (!m.subsite_name) paint(row.getCell(5), "warn");
      if (!m.zone_name) paint(row.getCell(6), "warn");
      if (!m.manual_count) paint(row.getCell(15), "bad");
      if (!m.year_installed) paint(row.getCell(11), "warn");
      if (!m.location_label && !m.position) paint(row.getCell(7), "warn");
      if (m.fiche_status === "draft") paint(row.getCell(16), "warn");
      else if (m.fiche_status === "validated") paint(row.getCell(16), "ok");
      else paint(row.getCell(16), "bad");
    }
    stripe(ws, 5, r - 1, 17);
    finishSheet(ws, { ncols: 17, lastRow: r - 1, headerRow: 4 });
    out.push({ name: ws.name!, rows: r - 5 });
  }

  {
    const ws = wb.addWorksheet("2. Documents");
    titleBlock(ws, {
      title: "Documents rattachés aux machines",
      subtitle: "manuel d’utilisation, fiche de poste, notice, plan, photo, vidéo, certificat, gamme de maintenance",
      note: "Un PDF sans texte lisible (pages scannées) ne peut pas nourrir la génération : la colonne « Texte lu » le dit.",
      ncols: 8,
    });
    headerRow(ws, 4, ["Machine", "Type", "Titre", "Fichier", "Pages", "Texte lu", "Version", "Déposé par"]);
    applyCols(ws, [{ head: "Machine", width: 32, wrap: true }, { head: "Type", width: 22 }, { head: "Titre", width: 40, wrap: true },
      { head: "Fichier", width: 40, mono: true }, { head: "Pages", width: 8, align: "center" }, { head: "Texte lu", width: 11, align: "center" },
      { head: "Version", width: 10, align: "center" }, { head: "Déposé par", width: 20 }]);
    let r = 5;
    for (const m of rows) {
      const docs: any[] = m.documents ?? [];
      if (!docs.length) {
        const row = ws.getRow(r++);
        row.values = [`${m.ref} — ${m.name}`, "aucun document", "—", "—", "—", "—", "—", "—"];
        paint(row.getCell(2), "bad");
        continue;
      }
      for (const d of docs) {
        const row = ws.getRow(r++);
        row.values = [`${m.ref} — ${m.name}`, DOC_KIND_FR[d.kind]?.label ?? d.kind, d.title, d.file_name,
          d.pages || 0, d.text_chars || 0, d.version || "—", d.uploaded_by || "—"];
        if ((d.text_chars || 0) === 0 && DOC_KIND_FR[d.kind]?.analysable) paint(row.getCell(6), "warn");
      }
    }
    stripe(ws, 5, r - 1, 8);
    finishSheet(ws, { ncols: 8, lastRow: r - 1, headerRow: 4 });
    out.push({ name: ws.name!, rows: r - 5 });
  }

  {
    const ws = wb.addWorksheet("3. Couverture HSEE");
    titleBlock(ws, {
      title: "Ce qui reste à faire sur le parc",
      subtitle: `${rows.length} machine(s) · ${nDocs} document(s) rattaché(s) · ${drafted} avec une fiche générée · ${noManual} sans manuel`,
      note: "Le calcul est fait ici, pas laissé au lecteur : les chiffres de cette feuille se recoupent avec la feuille 1.",
      ncols: 3,
    });
    headerRow(ws, 4, ["Constat", "Machines", "Ce que la plateforme attend"]);
    applyCols(ws, [{ head: "Constat", width: 46, wrap: true }, { head: "Machines", width: 10, align: "center" }, { head: "Ce que la plateforme attend", width: 76, wrap: true }]);
    const without = (f: (m: any) => boolean) => rows.filter(f).length;
    const rowsDef: [string, number, string, ("ok" | "warn" | "bad" | null)][] = [
      ["Sans manuel ni notice exploitable", noManual, "téléverser le manuel d'utilisation (PDF avec texte) pour pouvoir générer la fiche et la checklist", noManual ? "bad" : "ok"],
      ["Sans emplacement exact", without((m: any) => !m.location_id && !m.position), "rattacher la machine à une zone de la plante et préciser le poste", without((m: any) => !m.location_id && !m.position) ? "warn" : "ok"],
      ["Sans année de 1re installation", without((m: any) => !m.year_installed), "compléter la fiche machine : la périodicité des vérifications en dépend", without((m: any) => !m.year_installed) ? "warn" : "ok"],
      ["Sans fonction de sécurité déclarée", without((m: any) => !(m.safety_functions_list ?? []).filter((x: string) => x !== "none").length), "relever sur la machine les arrêts d'urgence, verrouillages et dispositifs, puis les déclarer", without((m: any) => !(m.safety_functions_list ?? []).length) ? "bad" : "ok"],
      ["Sans prochaine vérification planifiée", without((m: any) => !m.next_check_at), "inscrire la date issue de la famille de machine et du dernier procès-verbal", without((m: any) => !m.next_check_at) ? "warn" : "ok"],
      ["Fiche de sécurité générée mais non validée", without((m: any) => m.fiche_status === "draft"), "relire et valider (ou refuser) la fiche : un document brouillon ne s'affiche pas au poste", without((m: any) => m.fiche_status === "draft") ? "warn" : "ok"],
      ["Fiche validée", without((m: any) => m.fiche_status === "validated"), "à réviser à chaque modification de la machine ou du manuel", "ok"],
    ];
    let r = 5;
    for (const [a, n, e, tone] of rowsDef) {
      const row = ws.getRow(r++);
      row.values = [a, n, e];
      paint(row.getCell(2), n === 0 && tone !== "bad" ? "ok" : tone);
    }
    stripe(ws, 5, r - 1, 3);
    // mention de prudence : un registre qui énumère des normes peut être lu comme un certificat
    const disc = ws.getRow(r + 1);
    disc.values = [
      "Les références normatives citées dans ce registre sont des sources documentaires : la plateforme ne revendique aucune certification ni conformité.",
      null,
      "Un document d'enregistrement du parc, pas un procès-verbal de vérification réglementaire.",
    ];
    disc.font = { name: "Calibri", size: 8.5, italic: true, color: { argb: "FF6B7280" } };
    disc.alignment = { vertical: "top", wrapText: true };
    ws.getRow(r).height = 6;
    finishSheet(ws, { ncols: 3, lastRow: r - 1, headerRow: 4 });
    out.push({ name: ws.name!, rows: r - 5 });
  }

  {
    // le classement demandé : plante par plante, sous-site par sous-site. Une machine non classée y
    // figure sous son propre pied de ligne, parce que c'est justement ce qu'il reste à ranger.
    const ws = wb.addWorksheet("4. Par sous-site");
    const groups = new Map<string, any[]>();
    for (const m of rows) {
      const key = `${m.site_code ?? "?"}	${m.subsite_name || "non classé"}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(m);
    }
    const byZone = new Map<string, number>();
    for (const m of rows) byZone.set(m.zone_name || "non classée", (byZone.get(m.zone_name || "non classée") ?? 0) + 1);
    titleBlock(ws, {
      title: "Parc classé par sous-site et par zone de process",
      subtitle: `${groups.size} sous-site(s) · ${byZone.size} zone(s) de process · ${rows.length} machine(s)`,
      note: "Le sous-site appartient à la plante, la zone de process est commune aux plantes : les deux listes se tiennent dans l'écran « Emplacements du parc ».",
      ncols: 7,
    });
    headerRow(ws, 4, ["Plante", "Sous-site", "Machines", "Critiques pour la sécurité", "Sans manuel", "Fiche à valider", "Zones de process occupées"]);
    applyCols(ws, [
      { head: "Plante", width: 9, align: "center" }, { head: "Sous-site", width: 22, wrap: true },
      { head: "Machines", width: 9, align: "center" }, { head: "Critiques pour la sécurité", width: 14, align: "center" },
      { head: "Sans manuel", width: 12, align: "center" }, { head: "Fiche à valider", width: 14, align: "center" },
      { head: "Zones de process occupées", width: 52, wrap: true },
    ]);
    let r = 5;
    for (const [key, list] of [...groups.entries()].sort()) {
      const [site, sub] = key.split("\t");
      const zones = [...new Set(list.map((m: any) => m.zone_name).filter(Boolean))].sort().join(", ") || "aucune zone renseignée";
      const row = ws.getRow(r++);
      row.values = [site, sub, list.length,
        list.filter((m: any) => m.criticality === "safety_critical").length,
        list.filter((m: any) => !m.manual_count).length,
        list.filter((m: any) => m.fiche_status === "draft").length,
        zones];
      if (sub === "non classé") paint(row.getCell(2), "bad");
      if (list.some((m: any) => !m.zone_name)) paint(row.getCell(7), "warn");
    }
    // la plante qui n'a aucun sous-site déclaré n'apparaîtrait nulle part : elle est dite ici
    const orphan = rows.filter((m: any) => !m.subsite_name).length;
    if (orphan) {
      const note = ws.getRow(r + 1);
      note.values = [null, `${orphan} machine(s) sans sous-site : à rattacher depuis « Emplacements du parc », sinon elles sortent de tout comptage par hall.`];
      note.font = { name: "Calibri", size: 9, italic: true, color: { argb: "FFB45309" } };
    }
    stripe(ws, 5, r - 1, 7);
    finishSheet(ws, { ncols: 7, lastRow: r - 1, headerRow: 4 });
    out.push({ name: ws.name!, rows: r - 5 });
  }

  // le nombre de lignes réellement écrites, lu sur le classeur et pas recalculé ailleurs :
  // c'est lui que l'en-tête de réponse annonce, pour que l'écran et le fichier disent la même chose
  const dataRows = wb.worksheets.reduce((n, w) => n + Math.max(0, w.rowCount - 4), 0);
  return { buffer: Buffer.from(await wb.xlsx.writeBuffer()), sheets: out, dataRows };
}

function wb0x(title: string, by: string): ExcelJS.Workbook { return newWorkbook(title, by); }

/* ------------------------------------------------------------------ PDF */

const P_INK = rgb(0.12, 0.14, 0.18);
const P_MUTED = rgb(0.42, 0.45, 0.5);
const P_BAND = rgb(0.18, 0.26, 0.35);
const P_HEAD = rgb(0.27, 0.33, 0.42);
const P_WARN = rgb(0.5, 0.38, 0.04);
const P_BAD = rgb(0.52, 0.24, 0.05);
const P_RULE = rgb(0.79, 0.82, 0.86);
const W = 595, M = 46;

/** WinAnsi only : les polices standard de pdf-lib ne savent pas tout écrire. */
function san(s: unknown): string {
  let out = "";
  for (const ch of String(s ?? "")) {
    const cp = ch.codePointAt(0)!;
    const ok = (cp >= 32 && cp <= 126) || (cp >= 0xa0 && cp <= 0xff)
      || [0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2026, 0x20ac, 0x2122, 0xa7, 0xb0, 0xd7].includes(cp);
    out += ok ? ch : (cp >= 0x2010 && cp <= 0x2015) ? "-" : " ";
  }
  return out.replace(/\s+/g, " ").trim();
}

/** Mise en page A4 à la volée (une page ajoutée quand ça déborde), dans l'idiome de `pdf.ts`. */
function layout(doc: PDFDocument, reg: PDFFont, bold: PDFFont, foot: string) {
  let page = doc.addPage([W, 842]);
  const pages: PDFPage[] = [page];
  let y = 806;
  let minY = 806;                       // la ligne la plus basse réellement dessinée
  const draw = (py: number) => { if (py < minY) minY = py; };
  /* les pieds de page sont posés à la fin : c'est là seulement qu'on connaît le nombre de pages */
  const stampAll = () => {
    pages.forEach((pg, i) => {
      pg.drawLine({ start: { x: M, y: 36 }, end: { x: W - M, y: 36 }, thickness: 0.5, color: P_RULE });
      pg.drawText(san(foot), { x: M, y: 28, size: 6.6, font: reg, color: P_MUTED });
      const n = `p. ${i + 1}/${pages.length}`;
      pg.drawText(n, { x: W - M - reg.widthOfTextAtSize(n, 6.6), y: 28, size: 6.6, font: reg, color: P_MUTED });
    });
  };
  const wrap = (s: string, font: PDFFont, size: number, width: number): string[] => {
    const lines: string[] = [];
    let line = "";
    for (const w2 of String(s).split(/\s+/).filter(Boolean)) {
      const test = line ? `${line} ${w2}` : w2;
      if (font.widthOfTextAtSize(test, size) > width && line) { lines.push(line); line = w2; }
      else line = test;
    }
    if (line) lines.push(line);
    return lines.length ? lines : [""];
  };
  const space = (need: number) => { if (y - need < 52) { page = doc.addPage([W, 842]); pages.push(page); y = 806; } };
  const para = (s: string, o: { size?: number; b?: boolean; x?: number; color?: ReturnType<typeof rgb>; gap?: number; width?: number } = {}) => {
    const size = o.size ?? 8.6, font = o.b ? bold : reg, color = o.color ?? P_INK, x = o.x ?? M;
    for (const l of wrap(san(s), font, size, o.width ?? (W - x - M))) {
      space(size + 3.4);
      page.drawText(l, { x, y, size, font, color });
      draw(y);
      y -= size + 2.9;
    }
    if (o.gap) y -= o.gap;
  };
  const band = (title: string) => {
    space(34);
    y -= 5;
    page.drawRectangle({ x: M, y: y - 5, width: W - 2 * M, height: 16.5, color: P_BAND });
    page.drawText(san(title), { x: M + 7, y, size: 9.4, font: bold, color: rgb(1, 1, 1) });
    y -= 24;
  };
  const kv = (k: string, v: string, tone?: "warn" | "bad") => {
    const size = 8.4, kw = 132;
    const lines = wrap(san(v), reg, size, W - M - kw - M);
    space(lines.length * (size + 2.6) + 3);
    page.drawText(san(k), { x: M, y, size, font: bold, color: P_INK });
    const color = tone === "bad" ? P_BAD : tone === "warn" ? P_WARN : P_INK;
    lines.forEach((l, i) => {
      if (i) { space(size + 2.6); }
      page.drawText(l, { x: M + kw, y, size, font: reg, color });
      draw(y);
      y -= size + 2.6;
    });
    draw(y);
    page.drawLine({ start: { x: M, y: y + 1.6 }, end: { x: W - M, y: y + 1.6 }, thickness: 0.3, color: P_RULE });
  };
  const bullet = (n: string, txt: string, o: { size?: number; color?: ReturnType<typeof rgb>; bold?: boolean } = {}) => {
    const size = o.size ?? 8.4, x = M + 22;
    const lines = wrap(san(txt), reg, size, W - x - M);
    space(lines.length * (size + 2.7) + 1);
    page.drawText(n, { x: M, y, size, font: bold, color: P_MUTED });
    lines.forEach((l, i) => {
      if (i) space(size + 2.7);
      page.drawText(l, { x, y, size, font: o.bold ? bold : reg, color: o.color ?? P_INK });
      draw(y);
      y -= size + 2.7;
    });
    draw(y - 2);
  };
  return {
    para, band, kv, bullet, wrap, san, space,
    titleBar: (t: string, sub: string) => {
      page.drawRectangle({ x: 0, y: 800, width: W, height: 42, color: P_HEAD });
      page.drawText(san(t), { x: M, y: 821, size: 12.5, font: bold, color: rgb(1, 1, 1) });
      page.drawText(san(sub), { x: M, y: 808, size: 8, font: reg, color: rgb(0.85, 0.89, 0.94) });
      y = 790;
    },
    rule: () => { space(10); y -= 3; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: P_RULE }); y -= 6; },
    /** Ligne de checklist : deux cases à cocher, texte qui tourne, hauteur calculée. */
    checkRow: (n: number, item: string, see: string, ref: string, strong: boolean) => {
      const size = 7.5;
      const itemLines = wrap(san(item), strong ? bold : reg, size, 208);
      const seeLines = wrap(san(see), reg, size - 0.4, 142);
      const refLines = wrap(san(ref), reg, size - 0.6, 66);
      const rows = Math.max(itemLines.length, seeLines.length, refLines.length);
      const h = rows * (size + 2.4) + 4;
      space(h + size + 2);
      const top = y - size;
      page.drawRectangle({ x: M + 2, y: top - h + size + 2, width: 8.5, height: 8.5, color: rgb(1, 1, 1), borderColor: P_RULE, borderWidth: 0.6 });
      page.drawRectangle({ x: W - M - 19, y: top - h + size + 2, width: 8.5, height: 8.5, color: rgb(1, 1, 1), borderColor: P_RULE, borderWidth: 0.6 });
      page.drawRectangle({ x: W - M - 9.5, y: top - h + size + 2, width: 8.5, height: 8.5, color: rgb(1, 1, 1), borderColor: P_BAD, borderWidth: 0.6 });
      page.drawText(String(n), { x: M + 15, y: top, size, font: reg, color: P_MUTED });
      const drawCol = (lines: string[], x: number, font: PDFFont) =>
        lines.forEach((l, i) => { page.drawText(l, { x, y: top - i * (size + 2.4), size, font, color: i === 0 ? P_INK : P_MUTED }); draw(top - i * (size + 2.4)); });
      drawCol(itemLines, M + 28, strong ? bold : reg);
      drawCol(seeLines, M + 244, reg);
      drawCol(refLines, W - M - 92, reg);
      y = top - h - 1;
      page.drawLine({ start: { x: M, y: y + 2 }, end: { x: W - M, y: y + 2 }, thickness: 0.3, color: P_RULE });
    },
    groupHead: (g: string) => {
      space(38);
      y -= 4;
      page.drawRectangle({ x: M, y: y - 13, width: W - 2 * M, height: 14, color: rgb(0.9, 0.92, 0.95) });
      page.drawText(san(g), { x: M + 5, y: y - 9.5, size: 8, font: bold, color: P_BAND });
      page.drawText("POINT DE CONTRÔLE", { x: M + 28, y: y - 24, size: 6.2, font: bold, color: P_MUTED });
      page.drawText("CE QU'IL FAUT VOIR", { x: M + 244, y: y - 24, size: 6.2, font: bold, color: P_MUTED });
      page.drawText("RÉFÉRENCE", { x: W - M - 92, y: y - 24, size: 6.2, font: bold, color: P_MUTED });
      page.drawText("OK / NON", { x: W - M - 19, y: y - 24, size: 6.2, font: bold, color: P_MUTED });
      y -= 30;
    },
    close: () => { stampAll(); },
    stats: () => ({ pages: pages.length, lowest: Math.round(minY) }),

  };
}

/** Fiche de sécurité au poste, PDF imprimable. */
/**
 * Un pictogramme de danger ISO 7010 dans une case de la grille : le cadre ambre reçoit un contour
 * noir dessiné ici (le source le porte en `stroke`, et pdf-lib ne remplit pas un contour), le symbole
 * reste noir. Le tracé vient du corpus généré — la page ne redessine pas un pictogramme à la main.
 */
function drawWarnSign(page: PDFPage, key: unknown, x: number, yTop: number, size: number) {
  const art = key ? (WARN_SIGNS as Record<string, WarnSignArtwork | undefined>)[String(key)] : undefined;
  if (!art) return false;
  const base = size / (art.vb || 265);
  const paint: Record<string, ReturnType<typeof rgb>> = {
    frame: rgb(0.976, 0.659, 0.0), black: rgb(0, 0, 0), white: rgb(1, 1, 1),
  };
  for (const pc of art.pieces) {
    const color = paint[pc.fill] ?? paint.black;
    page.drawSvgPath(pc.d, {
      x, y: yTop, scale: base, color,
      ...(pc.fill === "frame" ? { borderColor: rgb(0, 0, 0), borderWidth: Math.max(0.7, size * 0.05) } : {}),
    });
  }
  return true;
}

/** La couleur annoncée par le corpus — lue ici pour que le PDF et l'écran ne divergent jamais. */
export const WARN_FRAME_HEX = WARN_SIGN_PAINT.frame;

/** `photo` : les octets de la pièce jointe « photo » du dossier, si elle est encore sur disque. */
export interface PosteExportInput extends FicheExportInput {
  /** Langue des seuls libellés imprimés ('fr' par défaut, 'en' sur demande). */
  lang?: unknown;
  photo?: { bytes: Uint8Array; type: "jpg" | "png"; caption?: string };
  /** Le logotype LEONI officiel (`assets/leoni-logo.png|jpg`) — embarqué tel quel, jamais redessiné. */
  logo?: { bytes: Uint8Array; type: "jpg" | "png" };
  /** Pourquoi la photo ne s'est pas intégrée (format non supporté, fichier absent) — affiché dans le cadre. */
  photoNote?: string;
}

/**
 * L'état du gabarit que cette page reproduit : « Etat 08.2023 » est la référence de l'annexe 5 de
 * l'IT TN 3501 telle qu'elle a été fournie par l'établissement. Le numéro n'est pas décoratif — il dit
 * à quelle révision du modèle la page correspond, donc il se change à la main, quand l'annexe change.
 */
export const POSTE_GABARIT_ETAT = "08.2023";
export const POSTE_GABARIT_REF = "IT TN 3501 · Annexe 5";

const SIGN_PAINT: Record<string, ReturnType<typeof rgb>> = {
  blue: rgb(0, 0.325, 0.529), white: rgb(1, 1, 1),
};
const P_GONE = rgb(0.55, 0.58, 0.63);

/** Pictogramme ISO 7010 dessiné en vectoriel — mêmes tracés que les FDS, aucune image externe. `y` = bas du cadre. */
function drawMandatorySign(page: PDFPage, key: string, x: number, y: number, size: number): boolean {
  const art = (PPE_SIGNS as Record<string, { vb: number; pieces: { d: string; fill: "blue" | "white" }[] } | undefined>)[key];
  if (!art) return false;
  const base = size / art.vb;
  for (const p of art.pieces) page.drawSvgPath(p.d, { x, y, scale: base, color: SIGN_PAINT[p.fill] });
  return true;
}

/**
 * Fiche au poste imprimable, au gabarit de l'annexe sécurité (IT TN 3501 · Annexe 5) : une page A4,
 * deux colonnes, une grille de dangers à UNE case par danger, une rangée d'EPI avec les pictogrammes
 * obligatoires, le bloc secours/incendie avec les numéros DE LA PLANTE lus en base, et la traçabilité
 * du document en pied de page.
 *
 * Le contenu vient du dossier machine (`fiche.poste`, enregistré avec la fiche). Rien n'est inventé
 * pour remplir la page : une case sans donnée porte « RAS » en gris, la légende distingue le danger cité
 * par le manuel du risque « attendu pour la famille, à confirmer sur site », et une absence de numéro
 * d'urgence s'affiche comme un manquement, pas comme un blanc.
 *
 * Une hauteur est MESURÉE avant d'être tracée, une seule fois : les mêmes variables servent au calcul de
 * place et au tracé, donc un bloc mesuré court ne peut pas déborder. L'emplacement photo prend le reliquat
 * (jusqu'à 96 pt), et si les listes d'un poste débordent vraiment, le bloc part entier sur la page suivante
 * — un poste lu à moitié est un poste non couvert.
 */
export async function buildPostePdf(input: PosteExportInput): Promise<Uint8Array> {
  const { fiche, meta } = input;
  const poste = fiche.poste ?? {};
  const m = meta.machine ?? {};
  const L = posteLabels(input.lang);
  const doc = await PDFDocument.create();
  doc.setTitle(`Fiche sécurité au poste — ${m.ref ?? ""} ${m.name ?? ""}`.trim());
  doc.setAuthor("Plateforme HSEE — LEONI");
  doc.setSubject(`${m.line_label || m.position || "poste de travail"} — générée à partir du dossier machine, à valider avant affichage`);
  const reg = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const SW = 595, SM = 22, TOP = 842, FOOT = 34;
  const CW = SW - 2 * SM;                 // largeur utile
  const MID = SM + Math.round(CW * 0.47); // la coupe des deux colonnes
  const LEFT_X1 = MID - 6, RIGHT_X0 = MID + 8, RIGHT_X1 = SW - SM;
  const LIMIT = FOOT + 18;                // sous ce y, on change de page
  const pages: PDFPage[] = [];
  let page: PDFPage = doc.addPage([SW, TOP]);
  pages.push(page);
  let lowest = TOP - 42;
  let y = 0;

  const wrapT = (s: string, font: PDFFont, size: number, width: number): string[] => {
    const lines: string[] = [];
    let line = "";
    for (const w2 of String(s).split(/\s+/).filter(Boolean)) {
      const test = line ? `${line} ${w2}` : w2;
      if (font.widthOfTextAtSize(test, size) > width && line) { lines.push(line); line = w2; }
      else line = test;
    }
    if (line) lines.push(line);
    return lines.length ? lines : [""];
  };

  /*
   * La bande de tête porte la signature de l'émetteur — marque LEONI, service HSEE, plante — et l'état
   * de validation du document. Elle ne grandit pas : la page au poste est mesurée au quart de point et
   * une bande plus haute se payerait d'une page de trop en bas. Tout se gagne donc sur la largeur, et
   * le titre se réduit jusqu'à tenir entre la signature et le bloc de droite — c'est la mesure qui
   * décide, jamais une taille imposée qui pourrait chevaucher.
   */
  let logoImg: { embed: Awaited<ReturnType<typeof doc.embedPng>>; w: number; h: number } | null = null;
  if (input.logo) {
    try {
      const im = input.logo.type === "png" ? await doc.embedPng(input.logo.bytes) : await doc.embedJpg(input.logo.bytes);
      logoImg = { embed: im as any, w: im.width, h: im.height };
    } catch {
      logoImg = null;   // un logotype illisible n'arrête pas une impression : le tracé de la marque prend le relais
    }
  }
  const st = String(fiche.status ?? "draft");
  const statusFlag = st === "validated"
    ? `${L("Validée")}${fiche.reviewed_at ? ` ${String(fiche.reviewed_at).slice(0, 10)}` : ""}`
    : st === "rejected" ? L("Refusée — à corriger") : L("Brouillon — à valider");
  const statusTone = st === "validated" ? rgb(0.60, 0.86, 0.70) : st === "rejected" ? rgb(0.96, 0.60, 0.55) : rgb(1, 0.81, 0.36);

  const header = (cont: boolean) => {
    page.drawRectangle({ x: 0, y: TOP - 32, width: SW, height: 32, color: P_HEAD });
    // 1 · la marque : 20 pt de haut, centrée dans la bande ; le fichier officiel remplace le tracé
    const markH = 20, markX = SM, markTop = TOP - 6;
    let markW = markH;
    if (logoImg) {
      markW = Math.max(16, Math.min(76, markH * (logoImg.w / Math.max(1, logoImg.h))));
      const s = Math.min(markW / logoImg.w, markH / logoImg.h);
      const iw = logoImg.w * s, ih = logoImg.h * s;
      page.drawImage(logoImg.embed, { x: markX, y: markTop - ih, width: iw, height: ih });
    } else {
      drawLeoniMark(page, markX, markTop, markH, true);
    }
    // 2 · l'émetteur : LEONI, puis le service et la plante qui tiennent le document
    const wordY = TOP - 14, svcY = TOP - 24;
    page.drawText(LEONI_WORDMARK, { x: markX + markH + 6, y: wordY, size: 10.2, font: bold, color: rgb(1, 1, 1) });
    const svc = san(`${L("Service HSEE")}${meta.site ? ` · ${meta.site}` : ""}`);
    page.drawText(svc, { x: markX + markH + 6, y: svcY, size: 6.1, font: reg, color: rgb(0.80, 0.86, 0.94) });
    const lockRight = markX + markH + 6
      + Math.max(bold.widthOfTextAtSize(LEONI_WORDMARK, 10.2), reg.widthOfTextAtSize(svc, 6.1)) + 14;
    // 3 · à droite : le repère d'annexe, précédé du pavé d'état — une page affichée au poste doit dire
    // si elle est validée, sans qu'on ait à retourner la page lire la pied
    const right = san(meta.sheet ?? "IT TN 3501 · Annexe 5");
    const rightW = reg.widthOfTextAtSize(right, 6.8);
    const flagW = bold.widthOfTextAtSize(san(statusFlag), 6.2);
    page.drawRectangle({ x: SW - SM - rightW - 8 - flagW - 8, y: TOP - 18, width: flagW + 8, height: 10.5,
      borderColor: statusTone, borderWidth: 0.7, color: rgb(0.17, 0.21, 0.28) });
    page.drawText(san(statusFlag), { x: SW - SM - rightW - 8 - flagW - 4, y: TOP - 15.2, size: 6.2, font: bold, color: statusTone });
    page.drawText(right, { x: SW - SM - rightW, y: TOP - 13, size: 6.8, font: reg, color: rgb(0.85, 0.89, 0.94) });
    const cl = san(`${meta.classification ?? ""}${cont ? ` · ${L("suite")}` : ""}`);
    if (cl) page.drawText(cl, { x: SW - SM - bold.widthOfTextAtSize(cl, 6.8), y: TOP - 24, size: 6.8, font: bold, color: rgb(0.74, 0.82, 0.92) });
    const rightBlock = Math.max(rightW + 16 + flagW + 8, bold.widthOfTextAtSize(cl, 6.8));
    // 4 · le titre de l'annexe, à la plus grande taille qui tienne entre la signature et le bloc de droite
    const title = san(L("FICHE SECURITE AU POSTE DE TRAVAIL"));
    const room = Math.max(96, (SW - SM) - rightBlock - 12 - lockRight);
    let ts = 12.4;
    while (ts > 7.6 && bold.widthOfTextAtSize(title, ts) > room) ts -= 0.3;
    page.drawText(title, { x: lockRight, y: TOP - 21, size: ts, font: bold, color: rgb(1, 1, 1) });
    y = TOP - 42;
  };
  header(false);

  const room = (need: number) => {
    if (y - need >= LIMIT) return;
    page = doc.addPage([SW, TOP]);
    pages.push(page);
    header(true);
  };

  /** bandeau de rubrique, posé de `top` vers le bas ; hauteur conventionnée à 19 (14.5 + 4.5 d'air) */
  const BAND_H = 18;
  const band = (title: string, x0: number, x1: number, top: number) => {
    page.drawRectangle({ x: x0, y: top - 14.5, width: x1 - x0, height: 14.5, color: P_BAND });
    page.drawText(san(title.toUpperCase()), { x: x0 + 6, y: top - 10.2, size: 8.2, font: bold, color: rgb(1, 1, 1) });
  };

  /** liste (à puces ou numérotée) ; `draw:false` la rend purement métrique — même code, mêmes hauteurs */
  type ListOpt = { x0: number; x1: number; top?: number; numbered?: boolean; size?: number; lead?: number; draw?: boolean };
  const list = (items: any[], o: ListOpt) => {
    // 7,0 pt et 1,6 de interligne : une page A4 au poste tient ses dix rubriques à cette taille, et
    // reste lisible à bout de bras. Le gain est pris sur la respiration entre items, pas sur le texte.
    const size = o.size ?? 7.0, lead = o.lead ?? 1.6, draw = o.draw !== false;
    const x = o.x0 + (o.numbered ? 20 : 13), wdt = Math.max(40, (o.x1 ?? o.x1) - x - 6);
    const top0 = o.top ?? 0;
    let h = 0, n = 0;
    for (const it of items ?? []) {
      const text = String(it?.text ?? it ?? "").trim();
      if (!text) continue;
      n++;
      // La source normative n'est pas rejouée ici : elle est dans le texte (« (EN ISO 14120) »), dans la
      // fiche de sécurité et dans la feuille Excel. Une ligne de renvoi par consigne ferait déborder la page.
      const lines = wrapT(san(text), reg, size, wdt);
      const rowH = lines.length * (size + lead) + 1.6;
      if (draw) {
        const top = top0 - h;
        if (o.numbered) page.drawText(san(String(n)), { x: o.x0 + 6, y: top - size, size, font: bold, color: P_MUTED });
        else page.drawCircle({ x: o.x0 + 7, y: top - size + 1.6, size: 1.5, color: P_BAND });
        lines.forEach((l, i) => page.drawText(l, { x, y: top - size - i * (size + lead), size, font: reg, color: P_INK }));
      }
      h += rowH;
    }
    if (!n) {
      if (draw) page.drawText(san(L("RAS — rien de spécifique n'a été saisi pour ce poste.")), { x, y: top0 - size, size, font: reg, color: P_GONE });
      h += size + 4;
    }
    return h;
  };

  /* ——— le contenu, une seule fois, pour mesurer comme pour tracer ——— */
  // les trois lignes que l'annexe demande en tête : la machine, sa marque/type, la description du poste.
  // elles se lisent dans le payload enregistré avec la fiche (rien n'est réinventé à l'impression) ;
  // le repli sur le dossier ne sert qu'aux fiches générées avant l'existence de ce gabarit.
  const marque = String(poste.marque ?? [m.manufacturer, m.model].map((v: any) => String(v ?? "").trim()).filter(Boolean).join(" · "));
  // la même recette qu'à la génération (machine-gen), pour que les deux lignes concordent tant que
  // personne n'a bougé : un repli sur la zone rattachée et la position au sol, pas une ligne appauvrie
  const emplRegistre = posteEmplacement(m);
  const emplFiche = String(poste.emplacement ?? "").trim();
  const descPoste = String(poste.description ?? m.poste_description ?? String(m.notes ?? "").trim());
  const idRows: { k: string; v: string; em?: boolean }[] = [
    // la première ligne se grave plus haut : c'est elle qu'on cherche du regard sur le mur, les trois
    // autres se lisent après. La graisse et la taille participent à la mesure, pas seulement au tracé.
    { k: L("Machine"), v: `${m.ref ?? ""} ${m.name ?? ""}`.trim() || "—", em: true },
    { k: L("Marque / type"), v: marque || L("non renseignée au dossier") },
    { k: L("Description de poste"), v: descPoste || L("à compléter avec l'opérateur et le responsable de ligne") },
    { k: L("Emplacement"), v: emplRegistre || emplFiche || "—" },
  ];
  /*
   * La bande technique : les grandeurs que la fiche au poste ne disait pas faute de case, et qui se
   * relèvent maintenant sur la plaque ou dans le manuel (tension, pression, puissance, bruit, masse),
   * plus les trois lignes de consigne du dossier (produits, habilitations, purge). Une valeur absente
   * s'imprime en gris « non relevée sur la plaque » : la page dit ce qui manque au lieu de le taire.
   */
  const plateChips = [
    { lab: L("Tension d'alimentation"), key: "rated_voltage" },
    { lab: L("Pression de service"), key: "rated_pressure" },
    { lab: L("Puissance installée"), key: "rated_power" },
    { lab: L("Niveau sonore (type à vérifier)"), key: "noise_level" },
    { lab: L("Masse de la machine"), key: "machine_mass" },
  ].map(c => ({ lab: c.lab, val: String(poste[c.key] ?? m[c.key] ?? "").trim() }));
  const plateAny = plateChips.some(c => c.val);
  const plateLines = [
    { lab: L("Produits manipulés au poste"), key: "products_handled" },
    { lab: L("Habilitations requises"), key: "required_quals" },
    { lab: L("Consignation et purge"), key: "purge_note" },
  ].map(l => ({ lab: l.lab, val: String(poste[l.key] ?? m[l.key] ?? "").trim() })).filter(l => l.val);
  // Full values must remain available even when the narrow technical chips need an ellipsis.
  const chipWidth = (CW - 14) / plateChips.length;
  for (const c of plateChips) {
    if (c.val && reg.widthOfTextAtSize(san(c.val), 7.4) > chipWidth - 13) plateLines.push(c);
  }
  const plateLinesW = plateLines.map(l => wrapT(san(`${l.lab} : ${l.val}`), reg, 6.6, CW - 20));
  // le classement se relit dans le registre au moment d'imprimer, pas dans le texte figé de la fiche :
  // une machine qui change de hall doit voir sa page au poste suivie, sinon l'affiche du mur renvoie à
  // un emplacement qui n'existe plus. La ligne enregistrée ne sert que de repli (fiches antérieures au
  // classement du parc) et l'écart entre les deux est annoncé en pied de ligne, jamais tu.
  // l'écart ne se déclare que si le classement a bougé depuis la fiche : une machine non classée
  // s'imprime exactement comme avant, sans annotation mensongère
  const emplacementEcart = !!((m.subsite_name ?? m.subsite_label) || (m.zone_name ?? m.zone_label))
    && !!emplFiche && emplFiche !== emplRegistre;
  const gen: any[] = poste.generales ?? [], par: any[] = poste.particulieres ?? [];
  // Le gabarit papier a douze cases de trois colonnes. Un poste qui en declare davantage ne se laisse
  // pas couper : la grille se resserre (quatre colonnes, cases plus basses) et s'allonge, quitte a
  // continuer sur une seconde page. Un danger masque est un danger non protege ; une page de plus ne tue personne.
  const hazards: string[] = ((poste.hazards ?? []) as string[]).filter(h => String(h).trim() && h !== L("RAS"));
  const HCOLS = hazards.length > 15 ? 4 : 3, HCELL = hazards.length > 12 ? 16 : 18;
  const hCells = Math.max(12, Math.ceil(hazards.length / HCOLS) * HCOLS);
  const hRows = hCells / HCOLS;
  const ppe: any[] = (poste.ppeCells && poste.ppeCells.length ? poste.ppeCells : [{ label: L("RAS"), sign: null, standard: "" }]) as any[];
  const epiCols = ppe.length <= 6 ? Math.max(2, ppe.length) : 5;
  const epiRows = Math.ceil(ppe.length / epiCols), EPI_H = 37;
  const prods: any[] = poste.produits ?? [];
  const actions: any[] = poste.secours?.actions ?? [];
  const contacts: any[] = poste.secours?.contacts ?? [];
  const reperes: string[] = poste.reperes ?? [];
  const FIRE_LINES = [
    "Couper l'alimentation électrique avant toute intervention sur un feu.",
    "Utiliser l'extincteur du poste (CO2 sur armoire et moteurs).",
    "Ne pas affronter un feu déclaré : évacuer par l'issue la plus proche.",
  ];
  const chemChunks: string[] = [];
  {
    let lineTxt = "";
    for (const p of prods) {
      const nm = `${p.name || p.ref}${p.hazard ? ` · dangerosité ${p.hazard}` : ""}`;
      const test = lineTxt ? `${lineTxt}   ·   ${nm}` : nm;
      if (reg.widthOfTextAtSize(san(test), 7.2) > CW - 20 && lineTxt) { chemChunks.push(lineTxt); lineTxt = nm; }
      else lineTxt = test;
    }
    if (lineTxt) chemChunks.push(lineTxt);
  }
  const footLines: string[] = [];
  if (reperes.length) footLines.push(`Repères au poste : ${reperes.slice(0, 5).join(" · ")}${reperes.length > 5 ? ` · +${reperes.length - 5} autre(s) — voir la fiche` : ""}`);
  {
    // Les cinq repères que l'annexe impose en pied : mise à jour (au format mm/yyyy, comme elle), date de
    // création, dernière modification, version, « par ». Rien n'est réinventé : la mise à jour et la
    // dernière modification se lisent dans la validation quand elle a eu lieu, dans la génération sinon.
    const created = String(fiche.created_at ?? "").slice(0, 10);
    const reviewed = String(fiche.reviewed_at ?? "").slice(0, 10);
    // une correction avant impression est un événement du document : l'annexe porte « Dernière
    // modification » et « par », elle les porte donc pour la correction, pas pour la génération
    const editedAt = String((poste as any)?.edited?.at ?? "").slice(0, 10);
    const last = editedAt || reviewed || created;
    const month = (d0: string) => (d0.length >= 7 ? `${d0.slice(5, 7)}/${d0.slice(0, 4)}` : "—");
    const who = String(editedAt ? ((poste as any)?.edited?.by || "—") : reviewed ? (fiche.reviewed_by || "—") : (fiche.created_by || "—"));
    footLines.push(`${L("Mise à jour le")} ${month(last)} · ${L("Date de création")} ${created || "—"} · ${L("Dernière modification")} ${last || "—"} · ${L("version")} ${fiche.version ?? "1.0"} · ${L("par")} ${who || L("à valider par le responsable HSEE de la plante")} · ${FICHE_STATUS[String(fiche.status)] ?? fiche.status ?? "—"} · ${L("validation : Technique / process owner / HSEE")}`);
    footLines.push(`numéros pris sur ${poste.secours?.source ?? "aucune plante"} · sources normatives : fiche de sécurité, feuille « Sources & trace » · familles attendues avec mots-clés détectés : ${fiche.coverage ?? 0} % (à vérifier)`);
  }
  if (input.lang === "en") footLines.push("Manual excerpts and editable instructions may remain in their original language. Verify their meaning and suitability before display.");
  footLines.push("Générée à partir du dossier machine : ce document complète l'analyse de risques du poste, il ne la remplace pas. À valider par le responsable HSEE avant affichage.");

  /* ── passe de mesure : tout ce qui suit le bloc d'identification, en hauteurs fixes ── */
  // la provenance de la description du poste (une graisse plus petite, sous la ligne) — comptée ici
  // et tracée plus bas avec la même formule : mesurer d'un côté et dessiner de l'autre fait une page de trop
  const idSrc = (k: string) => k === L("Description de poste") ? String(poste.descriptionSource ?? "")
    : k === L("Emplacement") && emplacementEcart ? "registre du parc, lu à l'impression" : "";
  const idSize = (em?: boolean) => (em ? 8.1 : 7.3);
  // Measure labels with the actual bold font. A fixed 36pt offset made long labels
  // (in particular Description de poste) overlap the value in both languages.
  const labelSize = 7.0;
  const idValueX = SM + 8 + Math.max(...idRows.map(row => bold.widthOfTextAtSize(san(`${row.k} :`), labelSize))) + 7;
  const idWidth = LEFT_X1 - idValueX - 4;
  const idLayout = (row: { k: string; v: string; em?: boolean }) => {
    const size = idSize(row.em), lead = row.em ? 10 : 9.3;
    const values = wrapT(san(row.v), row.em ? bold : reg, size, idWidth);
    const src = idSrc(row.k);
    const sources = src ? wrapT(san(`(source : ${src})`), reg, 5.8, idWidth) : [];
    return { size, lead, values, sources, height: values.length * lead + sources.length * 7 + 2.5 };
  };
  const idLeftH = 13 + idRows.reduce((n, row) => n + idLayout(row).height, 0);
  // la bande a trois etats, du plus bavard au plus sobre : pastilles + lignes de dossier, pastilles
  // seules, rien. Chacune est mesuree comme elle sera tracee (15 pt de bandeau, 21 pt de rangee).
  const plateChipH = 15 + (plateAny ? 21 : 0);
  const plateLineH = plateLinesW.reduce((a, w) => a + w.length * 8.2, 0) + (plateLinesW.length ? 3 : 0);
  let plateBandMode: 0 | 1 | 2 = plateLines.length ? 2 : plateAny ? 1 : 0;
  const plateBandH = (mode: number) => (mode === 2 ? plateChipH + plateLineH : mode === 1 ? plateChipH : 0);
  const plateBandCost = (mode: number) => (mode ? plateBandH(mode) + 6 : 0);
  const legendH = 10 + 3 * 9.2 + 4;
  const hGen = list(gen, { x0: SM, x1: LEFT_X1, draw: false });
  const hPar = list(par, { x0: MID + 6, x1: RIGHT_X1, draw: false });
  // chaque h… est exactement la place que le tracé consommera (bandeau + corps + respiration finale),
  // formule par formule, pour que la somme tienne sur la page sans marge de devinette
  const hConsignes = BAND_H + Math.max(hGen, hPar) + 7;
  const hHazards = BAND_H + hRows * HCELL + 8;
  const hChem = BAND_H + 8 + (prods.length
    ? Math.min(chemChunks.length, 3) * 9.6 + (chemChunks.length > 3 ? 9.6 : 0) + 10 + 4
    : 12 + 4);
  const hEpi = BAND_H + epiRows * EPI_H + 6;
  const hAct = list(actions, { x0: SM, x1: LEFT_X1, numbered: true, size: 6.8, draw: false });
  const hFire = 8 + FIRE_LINES.reduce((a, t) => a + Math.max(1, wrapT(san(t), reg, 6.8, RIGHT_X1 - MID - 24).length) * 8.6 + 2, 0)
    + 4 + (contacts.length ? contacts.length * 13 + 2 : 4 + 3 * 8 + 2);
  const hSecours = BAND_H + Math.max(hAct, hFire) + 6;
  const hFoot = footLines.reduce((a, l) => a + wrapT(san(l), reg, 6.05, CW - 16).length * 7.2, 0) + 10;   // hauteur du cadre
  // le budget de la page, une fois pour toutes : ce qui reste sous la tete pour le corps du document
  const pageBody = (TOP - 42) - LIMIT - 6;
  const restSansBande = hConsignes + hHazards + hChem + hEpi + hSecours + hFoot + 4;   // + la respiration finale
  /** la hauteur que le bloc d'identification obtiendrait avec ce budget-là (le plancher n'est pas négociable) */
  // A real image is not expendable to save a sheet. The label and two control
  // landmarks also need space when no image is available. Extra content may flow to another page.
  const photoFloor = input.photo ? 74 : 30;
  const idHAvec = (rest2: number) => Math.max(idLeftH + 2, legendH + 32 + photoFloor, Math.min(248, pageBody - rest2 - 6));
  /**
   * Le nombre de feuillets que la page réclamerait, en rejouant le geste du tracé : `room()` déplace un
   * bloc ENTIER quand il ne tient pas dans le reste du feuillet, il ne répartit pas une somme. Diviser la
   * somme par la hauteur utile (la règle d'avant) comptait la bande comme un feuillet de plus alors
   * qu'elle ne faisait que se loger dans un second feuillet déjà ouvert et à demi vide — une page qui
   * renonce à ses grandeurs de plaque pour une place qui était là.
   */
  const feuillets = (mode: number) => {
    const besoins = [idHAvec(restSansBande + plateBandCost(mode)) + 6];
    if (mode) besoins.push(plateBandH(mode) + 6);
    besoins.push(hConsignes, hHazards, hChem, hEpi, hSecours, hFoot + 4);
    let n = 1, libre = pageBody;
    for (const b of besoins) {
      if (b > libre) { n++; libre = pageBody; }
      libre -= b;
    }
    return n;
  };
  // la bande se loge ou renonce, mais ne coute jamais le feuillet de plus : on garde le plus bavard des
  // trois états qui laisse le compte inchangé. Une affiche au mur qui s'étale sur deux feuillets n'est
  // plus l'annexe 5 ; une grandeur de plaque retirée sans un mot n'est plus une plaque.
  // Never suppress recorded technical data merely to avoid a continuation page.
  const plateBandVirtue: 0 | 1 | 2 = plateLines.length ? 2 : plateAny ? 1 : 0;
  const plateBandH2 = plateBandH(plateBandVirtue);
  const rest = restSansBande + plateBandCost(plateBandVirtue);
  const avail = pageBody - rest - 6;
  const idH = idHAvec(rest);
  // Le cadre photo prend ce qui reste du bloc, rien de plus : un cadre imposé à 22 pt minimum se traçait
  // hors d'un bloc de 60 pt, par-dessus la bande. Faute de place, la photo reste au dossier et la page le
  // dit — l'affichage du mur commande, le classeur garde l'image.
  const photoH = Math.max(0, Math.min(96, idH - legendH - 20 - 12));

  /* ——— 1 · identification du poste, en vis-à-vis de la légende et de la photo ——— */
  room(idH + 6);
  const idTop = y;
  page.drawRectangle({ x: SM, y: idTop - idH, width: CW, height: idH, borderColor: P_RULE, borderWidth: 0.7, color: rgb(1, 1, 1) });
  page.drawLine({ start: { x: MID, y: idTop - idH + 1 }, end: { x: MID, y: idTop - 1 }, thickness: 0.6, color: P_RULE });
  {
    let ly = idTop - 13;
    for (const row of idRows) {
      const { size, lead, values, sources, height } = idLayout(row);
      page.drawText(san(`${row.k} :`), { x: SM + 8, y: ly, size: labelSize, font: bold, color: P_INK });
      values.forEach((line, i) => page.drawText(line, { x: idValueX, y: ly - i * lead, size, font: row.em ? bold : reg, color: P_INK }));
      sources.forEach((line, i) => page.drawText(line, { x: idValueX, y: ly - values.length * lead - i * 7, size: 5.8, font: reg, color: P_GONE }));
      ly -= height;
    }
  }
  {
    let ly = idTop - 13;
    page.drawText(san(L("LEGENDE")), { x: RIGHT_X0 + 6, y: ly, size: 7.4, font: bold, color: P_BAND });
    ly -= 10;
    const leg: ["plain" | "open" | "ras", string, ReturnType<typeof rgb>][] = [
      ["plain", L("dangers indicatifs — vérifier avec le manuel"), P_INK],
      ["open", L("risques et mesures à confirmer sur site"), P_WARN],
      ["ras", L("case non renseignée — à vérifier"), P_GONE],
    ];
    for (const [kind, t, c] of leg) {
      const lines = wrapT(san(t), reg, 6.2, RIGHT_X1 - RIGHT_X0 - 42);
      if (kind === "plain") page.drawRectangle({ x: RIGHT_X0 + 8, y: ly - 0.6, width: 6, height: 6, color: c });
      else if (kind === "open") page.drawRectangle({ x: RIGHT_X0 + 8, y: ly - 0.6, width: 6, height: 6, borderColor: c, borderWidth: 1, color: rgb(1, 1, 1) });
      else page.drawText(san(L("RAS")), { x: RIGHT_X0 + 8, y: ly + 0.4, size: 5.4, font: bold, color: c });
      lines.forEach((l, i) => page.drawText(l, { x: RIGHT_X0 + (kind === "ras" ? 29 : 19), y: ly - i * 7.2, size: 6.2, font: reg, color: c }));
      ly -= Math.max(1, lines.length) * 7.2 + 2;
    }
    /* L'emplacement photo : le reliquat mesure ci-dessus, et un seul etat trace parmi quatre.
     *  - l'image tient dans le cadre : elle est reimprimee telle quelle (aucun reencodage) ;
     *  - l'image existe mais la place a manque : c'est le renoncement qui s'ecrit, pas une absence — la
     *    page ne doit jamais ecrire « pas de photo » au-dessus de la photo qu'elle vient d'ecarter ;
     *  - le serveur a motive l'absence (fichier parti du disque, format non imprime) : on imprime sa
     *    raison, et rien d'autre ;
     *  - aucune photo au dossier : le cadre reste, tramee, un carre vide se lit comme un oubli. */
    const px = RIGHT_X0 + 6, pw = RIGHT_X1 - RIGHT_X0 - 12;
    const boxH = photoH;
    const boxTop = idTop - legendH - 12;
    const cadre = boxH >= 12;
    const noteY = cadre ? boxTop - boxH / 2 - 3 : boxTop - 9;
    const note = (t: string, c: ReturnType<typeof rgb>) =>
      page.drawText(san(String(t).slice(0, 74)), { x: px + 7, y: noteY, size: 6.2, font: reg, color: c });
    page.drawText(san(L("PHOTO DU POSTE")), { x: px, y: boxTop + 3.5, size: 6.2, font: bold, color: P_MUTED });
    if (cadre) {
      page.drawRectangle({ x: px, y: boxTop - boxH, width: pw, height: boxH, borderColor: P_RULE, borderWidth: 0.6, color: rgb(0.965, 0.97, 0.98) });
    }
    if (input.photo && cadre && boxH >= 20) {
      try {
        const img = input.photo.type === "png" ? await doc.embedPng(input.photo.bytes) : await doc.embedJpg(input.photo.bytes);
        const cap = String(input.photo.caption ?? "").trim();
        // une légende se loge dans le cadre, pas dessous : elle ferait déborder un bloc mesuré au quart de point
        const capH = boxH >= 34 && cap ? 7.6 : 0;
        const s = Math.min((pw - 4) / img.width, (boxH - 4 - capH) / img.height);
        const iw = img.width * s, ih = img.height * s;
        const ix = px + (pw - iw) / 2, iy = boxTop - capH - ih;
        page.drawImage(img, { x: ix, y: iy, width: iw, height: ih });
        // filet : une photo claire sur fond gris perdrait son bord, et un bord perdu fait un cadre vide
        page.drawRectangle({ x: ix, y: iy, width: iw, height: ih, borderColor: P_RULE, borderWidth: 0.6 });
        if (capH) {
          page.drawText(san(cap.length > 78 ? `${cap.slice(0, 77)}…` : cap),
            { x: px + 4, y: boxTop - boxH + 2.4, size: 5.4, font: reg, color: P_MUTED });
        }
      } catch {
        page.drawText(san(L("photo illisible — la réjoindre au dossier")), { x: px + 7, y: boxTop - boxH / 2, size: 6.4, font: reg, color: P_BAD });
      }
    } else if (input.photo) {
      // la photo est au dossier : c'est la place qui a manque, et la page le dit a l'operateur
      note(L("photo non imprimée : la page tient à un feuillet, l’image reste au classeur"), P_WARN);
    } else if (input.photoNote) {
      note(input.photoNote, P_WARN);
    } else {
      if (cadre) {
        for (let i = 1; i < 16; i++) {
          const t = i / 15;
          page.drawLine({ start: { x: px + t * pw, y: boxTop - boxH }, end: { x: px, y: boxTop - boxH + t * boxH * 1.6 }, thickness: 0.25, color: rgb(0.89, 0.91, 0.94) });
        }
      }
      note(L("pas de photo dans le dossier machine"), P_GONE);
    }
    /* Les deux repères que l'annexe annotie sur la photo. Un emplacement non saisi est annoncé comme à
     * relever : la page ne place pas un arrêt d'urgence que personne n'a observé au poste. */
    for (const [i, [lab, val]] of ([
      [L("Bouton d'arrêt d'urgence"), poste.stop_button_at],
      [L("Bouton de mise en marche"), poste.start_button_at],
    ] as [string, string][]).entries()) {
      const ly2 = boxTop - boxH - 6 - i * 6.4;
      // une seule ligne, un seul objet de texte : coupée en deux (libellé gras, valeur romaine), la page
      // imprimée se relirait avec une double espace et le contrôle du document ne la reconnaîtrait plus.
      // La graisse ne vaut pas une ligne qui ne se vérifie plus — la hiérarchie se joue sur la couleur.
      page.drawText(san(`${lab} : ${String(val ?? "").trim() || L("à relever sur le poste")}`.slice(0, 62)),
        { x: px, y: ly2, size: 5.6, font: reg, color: String(val ?? "").trim() ? P_WARN : P_BAD });
    }
  }
  y = idTop - idH - 6;

  /* ——— 1 bis · la bande technique : la plaque et les trois consignes du dossier ——— */
  if (plateBandVirtue > 0) {
    const plateBandH = plateBandH2;
    const showLines = plateBandVirtue === 2;
    room(plateBandH + 6);
    const top = y;
    page.drawRectangle({ x: SM, y: top - plateBandH + 3, width: CW, height: plateBandH - 3, color: rgb(0.965, 0.972, 0.98) });
    page.drawRectangle({ x: SM, y: top - 0.6, width: CW, height: 0.6, color: P_BAND });
    page.drawText(san(L("DONNÉES DE LA PLAQUE ET DU DOSSIER")), { x: SM + 7, y: top - 10.4, size: 6.6, font: bold, color: P_BAND });
    let ly = top - 15;
    if (plateAny) {
      // une pastille par grandeur : le regard du technicien les parcourt dans l'ordre de la plaque,
      // et une valeur manquante se voit à la même place qu'une valeur présente
      const chipW = (CW - 14) / plateChips.length;
      plateChips.forEach((c, i) => {
        const x0 = SM + 7 + i * chipW;
        page.drawRectangle({ x: x0, y: ly - 19, width: chipW - 5, height: 19, borderColor: P_RULE, borderWidth: 0.5, color: rgb(1, 1, 1) });
        const lab = wrapT(san(c.lab), reg, 5.4, chipW - 12)[0] ?? "";
        page.drawText(san(lab), { x: x0 + 4, y: ly - 6.4, size: 5.4, font: reg, color: P_MUTED });
        const val = c.val || L("non relevée sur la plaque");
        const vs = c.val ? 7.4 : 5.6;
        let t = val;
        while (reg.widthOfTextAtSize(san(t), vs) > chipW - 13 && t.length > 4) t = t.slice(0, -2);
        page.drawText(san(t === val ? t : `${t.slice(0, Math.max(3, t.length - 1))}…`), { x: x0 + 4, y: ly - 15, size: vs, font: c.val ? bold : reg, color: c.val ? P_INK : P_GONE });
      });
      ly -= 21;
    }
    (showLines ? plateLines : []).forEach((l, i) => {
      // la première ligne porte le libellé, les suivantes ce que le pliage y a laissé : mêmes lignes mesurées,
      // mêmes lignes tracées — dessiner la valeur entière ici ferait déborder ce que la mesure a compté
      const drawn = plateLinesW[i] ?? [];
      drawn.forEach((t, j) => {
        const txt = j === 0 && !t.startsWith(`${l.lab} :`) ? san(`${l.lab} : ${l.val}`) : t;
        page.drawText(san(txt), { x: SM + 8, y: ly - j * 8.2, size: 6.6, font: reg, color: P_INK });
      });
      ly -= Math.max(1, drawn.length) * 8.2;
    });
    if (!showLines && plateLines.length) {
      // le renoncement se lit sur la page : ce que le feuillet n'a pas de place pour le dire y est, quand
      page.drawText(san(L("ces lignes restent au classeur du poste")), { x: SM + 8, y: ly - 4.6, size: 5.6, font: reg, color: P_WARN });
    }
    if (!plateChips.every(c => c.val) && plateAny) {
      page.drawText(san(L("valeur relevée au dossier, à contrôler sur la plaque")), { x: SM + 8, y: ly - 5.4, size: 5.6, font: reg, color: P_WARN });
    }
    y = top - plateBandH - 3;
  } else if (plateAny || plateLines.length) {
    // pas même la place des pastilles : une ligne le dit, à l'endroit où la bande aurait été — et le flux
    // avance de cette ligne, sinon le bloc suivant se pose par-dessus
    const offH = 10;
    room(offH);
    page.drawText(san(L("DONNÉES DE LA PLAQUE ET DU DOSSIER") + " — " + L("ces lignes restent au classeur du poste")),
      { x: SM + 8, y: y - 6.5, size: 5.8, font: reg, color: P_WARN });
    y -= offH;
  }

  /* ——— 2 · consignes générales | consignes particulières ——— */
  {
    room(hConsignes);
    const top = y;
    band(L("Consignes générales"), SM, LEFT_X1, top);
    band(L("Consignes particulières"), MID + 6, RIGHT_X1, top);
    const b1 = top - BAND_H - list(gen, { x0: SM, x1: LEFT_X1, top: top - BAND_H });
    const b2 = top - BAND_H - list(par, { x0: MID + 6, x1: RIGHT_X1, top: top - BAND_H });
    page.drawRectangle({ x: MID, y: top - hConsignes + 8, width: 0.6, height: hConsignes - BAND_H - 12, color: P_RULE });
    y = Math.min(b1, b2) - 7;
  }

  /* ——— 3 · la grille des dangers : une case, un danger ——— */
  {
    room(hHazards);
    const top = y;
    band(`${L("Risque / danger")} — ${L("propositions à vérifier")} · ${hazards.length} ${hazards.length > 1 ? L("dangers") : L("danger")} · ${L("grille")} ${hRows} × ${HCOLS}${hCells > hazards.length ? ` · ${hCells - hazards.length} ${L("case(s) comblée(s) par le gabarit")}` : ""}`, SM, RIGHT_X1, top);
    const gTop = top - BAND_H, cellW = CW / HCOLS;
    for (let i = 0; i < hCells; i++) {
      const r = Math.floor(i / HCOLS), c = i % HCOLS;
      const x0 = SM + c * cellW, ct = gTop - r * HCELL;
      const label = String(hazards[i] ?? "");
      page.drawRectangle({ x: x0, y: ct - HCELL, width: cellW, height: HCELL, borderColor: P_RULE, borderWidth: 0.6, color: label ? rgb(1, 1, 1) : rgb(0.965, 0.97, 0.98) });
      const hz = hazards.length > 12 ? 6.9 : 7.2;
      // le pictogramme de la case, s'il en existe un : il est choisi par le manuel, puis par la table
      const sign = (poste.hazard_signs as (string | null)[] | undefined)?.[i] ?? null;
      const signBox = drawWarnSign(page, sign, x0 + 3.4, ct - 3.2, Math.min(15, HCELL - 7));
      const textX = signBox ? x0 + 3.4 + Math.min(15, HCELL - 7) + 3 : x0;
      const textW = cellW - (textX - x0) - 5;
      const lines = (label ? wrapT(san(label), reg, hz, textW) : [L("à vérifier")]).slice(0, 2);
      if (!label) lines.length = 1;
      lines.forEach((l, i2) => {
        const wdt = reg.widthOfTextAtSize(l, hz);
        page.drawText(l, { x: textX + (textW - Math.min(wdt, textW - 1)) / 2, y: ct - HCELL / 2 + (lines.length > 1 ? 3.4 : 2.2) - i2 * (hz + 1.4), size: hz, font: reg, color: label ? P_INK : P_GONE });
      });
    }
    y = gTop - hRows * HCELL - 8;
  }

  /* ——— 4 · risque chimique ——— */
  {
    room(hChem);
    const top = y;
    band(L("Risque chimique"), SM, RIGHT_X1, top);
    let ly = top - BAND_H - 8;
    if (!prods.length) {
      page.drawText(san(L("Aucun produit déclaré à cet emplacement — à vérifier au poste")), { x: SM + 8, y: ly, size: 7.3, font: reg, color: P_GONE });
      ly -= 12;
    } else {
      for (const c of chemChunks.slice(0, 3)) {
        page.drawText(san(c), { x: SM + 8, y: ly, size: 7.2, font: reg, color: P_INK });
        ly -= 9.6;
      }
      if (chemChunks.length > 3) {
        page.drawText(san(`… ${chemChunks.length - 3} autre(s) ligne(s) d'inventaire à cet emplacement — voir le module matières`), { x: SM + 8, y: ly, size: 6.4, font: reg, color: P_GONE });
        ly -= 9.6;
      }
      page.drawText(san("référence : la FDS de chaque produit (module matières premières)"), { x: SM + 8, y: ly, size: 6, font: reg, color: P_GONE });
      ly -= 10;
    }
    y = ly - 4;
  }

  /* ——— 5 · EPI obligatoire : une vignette par protection, pictogramme dessiné ——— */
  {
    room(hEpi);
    const top = y;
    band(L("EPI proposés — à confirmer au poste"), SM, RIGHT_X1, top);
    const eTop = top - BAND_H, epiW = CW / epiCols;
    ppe.forEach((p: any, i: number) => {
      const r = Math.floor(i / epiCols), c = i % epiCols;
      const x0 = SM + c * epiW, ct = eTop - r * EPI_H;
      page.drawRectangle({ x: x0, y: ct - EPI_H, width: epiW, height: EPI_H, borderColor: P_RULE, borderWidth: 0.6, color: rgb(1, 1, 1) });
      const sign = String(p.sign ?? "");
      if (!sign) {
        page.drawText(san(String(p.label ?? L("RAS"))), { x: x0 + (epiW - reg.widthOfTextAtSize(String(p.label ?? L("RAS")), 7)) / 2, y: ct - EPI_H / 2 - 2, size: 7, font: reg, color: P_GONE });
        return;
      }
      const SS = 21;
      if (!drawMandatorySign(page, sign, x0 + 6, ct - EPI_H / 2 - SS / 2 + 3, SS)) {
        page.drawCircle({ x: x0 + 6 + SS / 2, y: ct - EPI_H / 2 + 3, size: SS / 2, borderColor: SIGN_PAINT.blue, borderWidth: 2 });
      }
      const tx = x0 + 6 + SS + 5, tw = epiW - SS - 18;
      const lab = wrapT(san(String(p.label ?? "")), bold, 6.5, tw).slice(0, 2);
      lab.forEach((l, i2) => page.drawText(l, { x: tx, y: ct - 11 - i2 * 7.4, size: 6.5, font: bold, color: P_INK }));
      const std = wrapT(san(String(p.standard ?? "")), reg, 5.4, tw).slice(0, 2);
      std.forEach((l, i2) => page.drawText(l, { x: tx, y: ct - 11 - lab.length * 7.4 - 1 - i2 * 6.2, size: 5.4, font: reg, color: P_GONE }));
    });
    y = eTop - epiRows * EPI_H - 6;
  }

  /* ——— 6 · secours | incendie ——— */
  {
    room(hSecours);
    const top = y;
    band(L("Secours"), SM, LEFT_X1, top);
    band(L("Incendie"), MID + 6, RIGHT_X1, top);
    const b1 = top - BAND_H - list(actions, { x0: SM, x1: LEFT_X1, top: top - BAND_H, numbered: true, size: 6.8 });
    let ly = top - BAND_H - 8;
    for (const t of FIRE_LINES) {
      const lines = wrapT(san(t), reg, 6.8, RIGHT_X1 - MID - 24);
      page.drawCircle({ x: MID + 14, y: ly + 1.4, size: 1.5, color: P_BAD });
      lines.forEach((l, i) => page.drawText(l, { x: MID + 20, y: ly - i * 8.6, size: 6.8, font: reg, color: P_INK }));
      ly -= Math.max(1, lines.length) * 8.6 + 2;
    }
    ly -= 4;
    for (const c of contacts) {
      ly -= 13;
      page.drawText(san(String(c.label ?? "")).slice(0, 40), { x: MID + 14, y: ly, size: 6.4, font: reg, color: P_MUTED });
      const val = san(String(c.value ?? "—"));
      page.drawText(val, { x: RIGHT_X1 - 8 - bold.widthOfTextAtSize(val, 10.4), y: ly - 1.4, size: 10.4, font: bold, color: P_BAD });
    }
    if (!contacts.length) {
      ly -= 4;
      const warn = wrapT(L("AUCUN NUMERO D'URGENCE RENSEIGNE POUR CETTE PLANTE — a saisir dans les parametres du site avant affichage."), bold, 6.6, RIGHT_X1 - MID - 22);
      warn.forEach((l, i) => page.drawText(san(l), { x: MID + 14, y: ly - i * 8, size: 6.6, font: bold, color: P_BAD }));
      ly -= warn.length * 8 + 2;
    }
    page.drawRectangle({ x: MID, y: top - hSecours + 6, width: 0.6, height: hSecours - BAND_H - 10, color: P_RULE });
    y = Math.min(b1, ly) - 6;
  }

  /* ——— pied de page : la traçabilité du document, pas un ornement ——— */
  {
    room(hFoot + 4);
    const top = y;
    page.drawRectangle({ x: SM, y: top - hFoot, width: CW, height: hFoot, borderColor: P_RULE, borderWidth: 0.6, color: rgb(0.965, 0.97, 0.98) });
    let ly = top - 10;
    footLines.forEach((t, idx) => {
      const b = idx === 1;
      for (const l of wrapT(san(t), b ? bold : reg, 6.05, CW - 16)) {
        page.drawText(l, { x: SM + 8, y: ly, size: 6.05, font: b ? bold : reg, color: idx === footLines.length - 1 ? P_BAD : P_MUTED });
        ly -= 7.2;
      }
    });
    y = top - hFoot - 4;
    if (y < lowest) lowest = y;
  }

  const foot = `${m.ref ?? ""} · ${L("fiche au poste")} v${fiche.version ?? "1.0"} · ${L("générée le")} ${meta.generatedAt}${meta.classification ? ` · ${meta.classification}` : ""}`;
  pages.forEach((pg, i) => {
    pg.drawLine({ start: { x: SM, y: FOOT + 6 }, end: { x: SW - SM, y: FOOT + 6 }, thickness: 0.5, color: P_RULE });
    pg.drawText(san(foot), { x: SM, y: FOOT - 3, size: 6.3, font: reg, color: P_MUTED });
    // l'annexe compte ses pages en haut à droite et déclare son état ; la plateforme les reprend en pied,
    // sous la même forme — un A4 arraché de son classeur reste daté et numéroté
    const n = `${L("Page")} ${i + 1} ${L("sur")} ${pages.length} · ${L("Etat")} ${POSTE_GABARIT_ETAT}`;
    pg.drawText(san(n), { x: SW - SM - reg.widthOfTextAtSize(n, 6.3), y: FOOT - 3, size: 6.3, font: reg, color: P_MUTED });
  });

  const bytes = await doc.save();
  return Object.assign(bytes, { pages: pages.length, lowest: Math.round(lowest) });
}

/**
 * Les grandeurs de la plaque, dans l'ordre de la page A4 — la page et la grille les lisent au même
 * endroit (`poste.*` d'abord, parce que c'est ce qui a été validé, puis la ligne du registre), et la
 * grille ne doit jamais rien afficher que la page ne montre pas.
 */
function postePlateChips(poste: any, m: any, L: (fr: string) => string): { lab: string; val: string }[] {
  return [
    { lab: L("Tension d'alimentation"), key: "rated_voltage" },
    { lab: L("Pression de service"), key: "rated_pressure" },
    { lab: L("Puissance installée"), key: "rated_power" },
    { lab: L("Niveau sonore (type à vérifier)"), key: "noise_level" },
    { lab: L("Masse de la machine"), key: "machine_mass" },
  ].map(c => ({ lab: c.lab, val: String(poste[c.key] ?? m[c.key] ?? "").trim() }));
}

/** Les trois lignes de consigne du dossier (produits, habilitations, purge) — mêmes sources que la page. */
function postePlateLines(poste: any, m: any, L: (fr: string) => string): { lab: string; val: string }[] {
  return [
    { lab: L("Produits manipulés au poste"), key: "products_handled" },
    { lab: L("Habilitations requises"), key: "required_quals" },
    { lab: L("Consignation et purge"), key: "purge_note" },
  ].map(l => ({ lab: l.lab, val: String(poste[l.key] ?? m[l.key] ?? "").trim() })).filter(l => l.val);
}

/** La même fiche en feuille Excel : la grille à plat, pour l'audit, l'impression ponctuelle et la reprise manuelle. */
export async function buildPosteWorkbook(input: PosteExportInput): Promise<{ buffer: Buffer; sheets: { name: string; rows: number }[] }> {
  const { fiche, meta } = input;
  const poste = fiche.poste ?? {}, m = meta.machine ?? {};
  const L = posteLabels(input.lang);
  const wb = wb0x(`Fiche sécurité au poste — ${m.ref ?? ""} ${m.name ?? ""}`.trim(), meta.by);
  const summary = await addPosteSummary(wb, input);
  const ws = wb.addWorksheet(input.lang === "en" ? "2. Details and sources" : "2. Détail et sources");
  titleBlock(ws, {
    title: `LEONI · ${L("FICHE SÉCURITÉ AU POSTE DE TRAVAIL")} — ${String(m.name ?? "").toUpperCase()}`,
    subtitle: `${L("Service HSEE")}${meta.site ? ` · ${meta.site}` : ""} · ${m.ref ?? ""} · ${familyLabel(m.family)} · ${m.site_code ?? ""} — générée le ${meta.generatedAt} par ${meta.by}`,
    note: `Données détaillées du dossier : cases non renseignées à vérifier. Consulter et valider tous les éléments avant affichage.${meta.classification ? ` ${meta.classification}` : ""}`,
    ncols: 6,
  });
  headerRow(ws, 4, [L("Bloc"), L("Repère"), L("Cellule"), L("Contenu"), L("Origine"), L("Référence / source")]);
  applyCols(ws, [
    { head: L("Bloc"), width: 24, wrap: true }, { head: L("Repère"), width: 14, align: "center" }, { head: L("Cellule"), width: 8, align: "center" },
    { head: L("Contenu"), width: 76, wrap: true }, { head: L("Origine"), width: 18, align: "center" }, { head: L("Référence / source"), width: 48, wrap: true },
  ]);
  let r = 5;
  const line = (bloc: string, rep: string, cell: number | string, contenu: string, origin: string, ref: string, tone: "ok" | "warn" | "bad" | null = null) => {
    const row = ws.getRow(r++);
    row.values = [bloc, rep, cell, contenu, origin, ref];
    paint(row.getCell(5), tone);
  };
  line(L("Identification"), L("Machine"), 1, `${m.ref ?? ""} ${m.name ?? ""}`.trim() || "—", "dossier machine", "");
  line(L("Identification"), L("Marque / type"), 2, String(poste.marque ?? [m.manufacturer, m.model].map((v: any) => String(v ?? "").trim()).filter(Boolean).join(" · ")) || L("non renseignée au dossier"), L("payload de la fiche"), L("constructeur + modèle du dossier machine"));
  line(L("Identification"), L("Description de poste"), 3, String(poste.description ?? m.notes ?? "") || L("à compléter avec l'opérateur et le responsable de ligne"), L("payload de la fiche"), String(poste.descriptionSource ?? ""));
  line(L("Identification"), L("Emplacement"), 4, posteEmplacement(m) || String(poste.emplacement ?? "") || "—", L("registre du parc"), L("plante · sous-site · zone · position au sol"));
  line(L("Identification"), "Arrêt d'urgence", "—", String(poste.stop_button_at || "à relever"), "dossier machine", "repère à vérifier");
  line(L("Identification"), "Mise en marche", "—", String(poste.start_button_at || "à relever"), "dossier machine", "repère à vérifier");
  // la bande technique de la page A4, à plat : mêmes valeurs, mêmes absences annoncées
  let repX = 5;
  for (const c of postePlateChips(poste, m, L)) line(L("Identification"), c.lab, repX++, c.val || L("non relevée sur la plaque"), "plaque / dossier machine", L("valeur relevée au dossier, à contrôler sur la plaque"), c.val ? null : "warn");
  for (const l of postePlateLines(poste, m, L)) line(L("Dossier du poste"), l.lab, repX++, l.val, "dossier machine", "");
  (poste.generales ?? []).forEach((g: any, i: number) => line(L("Consignes générales"), "gauche", i + 1, g.text, L("référentiel"), g.source ?? ""));
  (poste.particulieres ?? []).forEach((g: any, i: number) => line(L("Consignes particulières"), "droite", i + 1, g.text,
    g.origin === "manuel" ? L("manuel") : g.origin === "ia" ? L("IA — à valider") : L("référentiel"), g.source ?? "", g.origin === "ia" ? "warn" : null));
  const haz: string[] = poste.hazards ?? [];
  const cellsX = Math.max(12, Math.ceil(haz.length / 3) * 3);
  for (let i = 0; i < cellsX; i++) {
    const value = haz[i] && haz[i] !== "RAS" ? haz[i] : "";
    line(L("Risque / danger"), `ligne ${Math.floor(i / 3) + 1}`, i + 1, value || L("à vérifier"),
      value ? L("fiche") : L("gabarit"), value ? `pictogramme enregistré : ${poste.hazard_signs?.[i] ?? "non renseigné"}` : L("case non renseignée — à vérifier"), null);
  }
  const prods: any[] = poste.produits ?? [];
  if (!prods.length) line(L("Risque chimique"), "—", 1, "Aucun produit associé — vérifier au poste", "dossier machine", "L’absence de lien ne signifie pas absence de risque.", "warn");
  prods.forEach((p: any, i: number) => line(L("Risque chimique"), "produit lié", i + 1, `${p.name || p.ref} · réf. ${p.ref} · pictogrammes : ${(p.pictograms || []).join(', ') || 'à vérifier'}`, "dossier machine / FDS", p.source || "Source non vérifiée — consulter la FDS fournisseur", p.source_verified ? null : "warn"));
  (poste.ppeCells ?? []).forEach((p: any, i: number) => line(L("EPI proposés — à confirmer au poste"), p.sign ? `pictogramme ${p.sign}` : "—", i + 1, p.label === "RAS" ? L("à vérifier") : p.label,
    p.sign ? L("fiche") : L("gabarit"), p.standard ?? ""));
  (poste.secours?.actions ?? []).forEach((a: any, i: number) => line(L("Secours"), L("à faire"), i + 1, a.text, L("consignes"), a.source ?? ""));
  const contacts: any[] = poste.secours?.contacts ?? [];
  if (!contacts.length) line(L("Numéros d'urgence"), L("manquant"), 0, L("AUCUN NUMÉRO D'URGENCE RENSEIGNÉ POUR CETTE PLANTE"), L("à traiter"), L("paramètres du site (site_settings)"), "bad");
  contacts.forEach((c: any, i: number) => line(L("Numéros d'urgence"), L("plante"), i + 1, `${c.label} : ${c.value}`, "site_settings", poste.secours?.source ?? ""));
  if ((poste.reperes ?? []).length) line(L("Repères au poste"), "—", 0, (poste.reperes ?? []).join(" · "), L("dossier machine"), L("fonctions de sécurité déclarées + emplacement"));
  // The compact front page is deliberately selective. Keep the complete recorded analysis here.
  for (const risk of fiche.risks ?? []) {
    line("Analyse — danger", String(risk.key ?? ""), "—", String(risk.fr ?? ""), String(risk.origin ?? ""), `niveau : ${risk.level ?? "à confirmer"} · ${risk.source ?? ""}`);
    for (const ev of risk.evidences ?? []) line("Analyse — passage", String(risk.key ?? ""), ev.page ?? "—", String(ev.line ?? ""), "manuel · à vérifier", "page PDF");
  }
  for (const point of fiche.critical ?? []) line("Analyse — point critique", "manuel", point.page ?? "—", String(point.quote ?? point.point ?? ""), "manuel · à vérifier", "page PDF");
  for (const item of fiche.prevention ?? []) line("Analyse — prévention", String(item.for_risk ?? ""), "—", String(item.text ?? ""), String(item.origin ?? ""), "à vérifier au poste");
  for (const item of fiche.loto ?? []) line("Analyse — consignation", "—", item.step ?? "—", String(item.action ?? ""), "référentiel · à vérifier", String(item.source ?? ""));
  for (const warning of fiche.warnings ?? []) line("Analyse — avertissement", "—", "—", String(warning), "génération", "à vérifier");
  stripe(ws, 5, r - 1, 6);
  finishSheet(ws, { ncols: 6, lastRow: r - 1, headerRow: 4, landscape: true });
  const buffer = Buffer.from(await wb.xlsx.writeBuffer());
  return { buffer, sheets: [{ name: summary.name, rows: 34 }, { name: ws.name, rows: r - 5 }] };
}

/** Checklist imprimable : cases à cocher, visas, référence de chaque point. */