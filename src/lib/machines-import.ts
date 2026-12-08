/*
 * Import de l'inventaire existant des équipements, depuis le tableur du parc.
 *
 * Le fichier de l'établissement n'a pas une colonne près de ressembler à ce que la plateforme attend :
 * il est toléré par conception. Trois règles tiennent l'import, et elles viennent des défauts déjà
 * rencontrés sur l'import chimique (SEC-07) :
 *
 *  · **les colonnes sont devinées, jamais imposées** — chaque colonne est rapprochée d'un vocabulaire
 *    d'en-têtes (FR/EN, sans accents ni ponctuation) ; ce qui n'est pas reconnu reste « non mappé » et
 *    se choisit à l'écran. Un gabarit est téléchargeable pour ceux qui préfèrent partir de la feuille
 *    de la plateforme ;
 *  · **une valeur inconnue n'est jamais inventée ni corrigée en douce** — une famille hors référentiel
 *    ou un sous-site qui n'existe pas remontent en problème et la ligne n'est pas écrite (ou est
 *    écrite sans ce champ, selon `sur_un_probleme`) ;
 *  · **un import ne supprime rien** — une référence déjà au dossier est *complétée*, jamais vidée ; une
 *    machine absente du tableur reste au parc.
 *
 * Le traitement passe par `tx()` : soit toutes les lignes valides sont écrites, soit aucune. Et chaque
 * import laisse une trace : `machines.import_note` nomme le fichier et la ligne d'origine, pour qu'une
 * valeur douteuse se rattache à sa source.
 */

import * as XLSX from "xlsx";
import { all, get, run, tx } from "./db";
import { AuthError } from "./auth";
import { logAudit } from "./audit";
import { checkAreaRef } from "./machine-areas";
import {
  FAMILY_FR, MACHINE_CRITICALITY, MACHINE_FAMILIES, MACHINE_STATUSES, PLATE_FIELDS, SAFETY_FUNCTIONS, STATUS_FR,
  criticalityLabel, normalizeCriticality, normalizeFamily, normalizeStatus, oneLine,
} from "./machines";
import { ENERGY_LABELS } from "./nameplate";
import { SITE_CODES } from "./sites";

/** Les colonnes que l’import sait écrire. `aliases` = en-têtes reconnus, déjà normalisés. */
export interface ImportField {
  key: string;
  fr: string;
  required?: boolean;
  kind: "text" | "family" | "status" | "criticality" | "year" | "date" | "list" | "area_subsite" | "area_zone" | "location" | "site";
  max?: number;
  aliases: string[];
  hint?: string;
}

const n = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export const IMPORT_FIELDS: ImportField[] = [
  {
    key: "ref", fr: "Référence interne", kind: "text", max: 40,
    aliases: ["ref", "reference", "reference interne", "code machine", "code", "n de machine", "n machine", "numero de machine", "id", "equipement code", "machine code", "asset code", "matricule"],
    hint: "Vide = la plateforme attribue la référence suivante de la plante.",
  },
  {
    key: "name", fr: "Nom de la machine", required: true, kind: "text", max: 160,
    aliases: ["nom", "name", "machine", "designation", "designacion", "equipement", "equipment", "intitule", "libelle", "poste", "machine name", "description machine"],
  },
  {
    key: "family", fr: "Famille de machine", kind: "family",
    aliases: ["famille", "family", "type de machine", "type machine", "gamme", "categorie", "category", "process", "section"],
    hint: "Le nom de famille en français ou sa clé ; une famille inconnue est signalée, jamais corrigée en silence.",
  },
  { key: "site_code", fr: "Plante", kind: "site", aliases: ["plante", "site", "usine", "plant", "fabrique", "factory", "etablissement"] },
  {
    key: "subsite", fr: "Sous-site", kind: "area_subsite",
    aliases: ["sous site", "sous-site", "subsite", "sub site", "hall", "batiment", "building", "zone hall"],
  },
  { key: "zone", fr: "Zone de process", kind: "area_zone", aliases: ["zone de process", "zone process", "process", "zone", "ilot", "line", "ligne"] },
  {
    key: "location", fr: "Zone / magasin du plan", kind: "location",
    aliases: ["zone de stockage", "emplacement", "location", "magasin", "store", "atelier", "local", "zone magasin"],
  },
  {
    key: "position", fr: "Emplacement exact", kind: "text", max: 200,
    aliases: ["position", "emplacement exact", "precision emplacement", "localisation", "n nef", "nef", "alle", "emplacement detaille"],
  },
  { key: "manufacturer", fr: "Constructeur / fabricant", kind: "text", max: 120, aliases: ["constructeur", "fabricant", "manufacturer", "make", "marque", "fournisseur machine", "vendor"] },
  { key: "model", fr: "Modèle / type", kind: "text", max: 120, aliases: ["modele", "model", "type", "reference commerciale", "model type", "gerat"] },
  { key: "serial_number", fr: "N° de série", kind: "text", max: 120, aliases: ["n de serie", "n serie", "numero de serie", "serial", "serial number", "s/n", "sn", "no serie", "seriennummer"] },
  { key: "year_installed", fr: "Année de 1re installation", kind: "year", aliases: ["annee", "annee d installation", "annee de fabrication", "year", "year installed", "year of manufacture", "mise en service", "installation date", "date d installation", "baujahr"] },
  { key: "status", fr: "État de la machine", kind: "status", aliases: ["etat", "status", "state", "situation", "etat machine"] },
  { key: "criticality", fr: "Criticité pour la sécurité", kind: "criticality", aliases: ["criticite", "criticality", "importance", "criticite securite", "rank"] },
  {
    key: "safety_functions", fr: "Fonctions de sécurité présentes", kind: "list",
    aliases: ["fonctions de securite", "fonction de securite", "dispositifs de securite", "safety functions", "safety device", "equipements de securite", "securite"],
    hint: "Valeurs séparées par des points-virgules ; « RAS » pour dire explicitement qu’il n’y en a pas au poste.",
  },
  {
    key: "hazard_sources", fr: "Énergies et sources dangereuses", kind: "list",
    aliases: ["energies", "sources dangereuses", "energies a condamner", "hazard sources", "energy sources", "energie", "risques majeurs"],
  },
  { key: "last_check_at", fr: "Dernière vérification périodique", kind: "date", aliases: ["derniere verification", "controle periodique", "last check", "dernier controle", "pv de verification", "date derniere verification"] },
  { key: "next_check_at", fr: "Prochaine vérification", kind: "date", aliases: ["prochaine verification", "next check", "echeance", "prochain controle", "date prochaine"] },
  { key: "poste_description", fr: "Description de poste", kind: "text", max: 400, aliases: ["description de poste", "description poste", "workstation description", "fonction du poste", "description"] },
  { key: "products_handled", fr: "Produits chimiques manipulés", kind: "text", max: 300, aliases: ["produits chimiques", "produits", "consommables", "chemicals handled", "produits au poste", "matieres"] },
  { key: "required_quals", fr: "Habilitations requises", kind: "text", max: 240, aliases: ["habilitations", "qualification", "habilitation", "autorisations", "formations requises", "required qualification"] },
  { key: "purge_note", fr: "Particularités de consignation", kind: "text", max: 300, aliases: ["consignation", "purge", "loto", "lockout", "particularites de consignation", "condamnation"] },
  { key: "rated_voltage", fr: "Tension d'alimentation", kind: "text", max: 120, aliases: ["tension", "alimentation", "voltage", "supply voltage", "tension d alimentation", "spannung"] },
  { key: "rated_pressure", fr: "Pression de service", kind: "text", max: 120, aliases: ["pression", "pression de service", "pressure", "betriebsdruck"] },
  { key: "rated_power", fr: "Puissance installée", kind: "text", max: 120, aliases: ["puissance", "power", "puissance installee", "leistung"] },
  { key: "noise_level", fr: "Niveau sonore", kind: "text", max: 120, aliases: ["bruit", "niveau sonore", "niveau de pression acoustique", "noise", "sound level", "db"] },
  { key: "machine_mass", fr: "Masse", kind: "text", max: 120, aliases: ["masse", "poids", "weight", "mass", "gewicht"] },
  { key: "stop_button_at", fr: "Emplacement arrêt d'urgence", kind: "text", max: 160, aliases: ["arret d urgence", "emplacement arret d urgence", "bouton arret", "e stop location", "notaus"] },
  { key: "start_button_at", fr: "Emplacement mise en marche", kind: "text", max: 160, aliases: ["mise en marche", "emplacement mise en marche", "bouton marche", "start button", "pupitre"] },
  { key: "notes", fr: "Remarques", kind: "text", max: 1200, aliases: ["remarques", "observations", "notes", "commentaires", "remarque", "comment"] },
];

export const IMPORT_KEYS = IMPORT_FIELDS.map(f => f.key);

/* ------------------------------------------------------------------ tableur */

export interface WbSheet { name: string; rows: string[][] }

/** Toutes les feuilles, en lignes de cellules-texte (les dates Excel sont rendues en ISO). */
export function readWorkbook(buf: Buffer): WbSheet[] {
  const wb = XLSX.read(buf, { cellDates: true, codepage: 65001 });
  return wb.SheetNames.map(name => {
    const ws = wb.Sheets[name];
    const aoa = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, raw: false, defval: "" });
    const rows = (aoa || []).map(r => (Array.isArray(r) ? r : []).map(c => cellText(c)));
    return { name, rows };
  });
}

function cellText(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}`;
  return String(v).replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

export interface SheetFinding {
  sheet: string;
  /** ligne retenue comme en-têtes, dans cette feuille (1 = première ligne) */
  header_row: number;
  rows: number;
  /** en-têtes de section répétés dans le corps : ignorés comme lignes, gardés comme noms de section */
  repeated_headers: number;
  /** lignes dont la case de position était du bruit (« Equipem. ») et reprend le nom du bloc */
  inherited_positions: number;
  /** cases de position qui n'étaient qu'un bruit de tableur, laissées vides faute de nom de bloc */
  noise_positions: number;
}

/** Une colonne attribuée à l'ordre, parce que son en-tête ne dit rien de ce qu'elle contient. */
export interface ColumnOverride { sheet?: string; column: number; letter: string; header: string; key: string }

/** Un ordre qui n'a pas été pris : la feuille savait déjà ce que sa colonne porte, et elle le dit. */
export interface OverrideRefused {
  sheet?: string; column: number; letter: string; header: string; key: string; held_by: string;
}

export interface WorkbookAnalysis {
  sheet: string;
  sheets: string[];
  /** ligne du tableur qui a été retenue comme en-têtes (1 = première ligne) */
  headerRow: number;
  mapping: (string | null)[];
  /** `letter` : la lettre suchée dans le tableur — c'est par elle qu'on attribue une colonne à l'ordre */
  unmapped: { column: number; letter?: string; header: string }[];
  rows: { line: number; cells: string[]; sheet?: string; name_from_override?: boolean }[];
  total_rows: number;
  header_labels: string[];
  /** le classeur peut couvrir plusieurs feuilles : une entrée par feuille lue */
  per_sheet?: SheetFinding[];
  /** ce que l'opérateur a ordonné colonne par colonne — pas ce qui a été deviné */
  overridden?: ColumnOverride[];
  /** feuilles qu'aucun en-tête n'a rendues lisibles : elles se disent, elles ne se taisent pas */
  skipped_sheets?: { sheet: string; reason: string }[];
  /** attributions qu'une feuille a refusées : son en-tête dit déjà ce que la colonne porte */
  ignored_overrides?: OverrideRefused[];
}

/** Une case de position qui ne dit rien d'un emplacement. */
const POSITION_NOISE = new Set(["", "equipem", "equipement", "materiel", "machine", "poste", "position",
  "n a", "na", "non renseignee", "-", "--", "—", "x"]);

/** Les mots que le tableur utilise pour ses colonnes : ils ne nomment jamais une section. */
const FIELD_WORDS = new Set<string>(IMPORT_FIELDS.flatMap(f => [n(f.fr), ...f.aliases]));

/** Une case qui ne dit rien d'un nom de section : vide, un mot de mise en page, un libellé de colonne. */
function saysNothing(v: string, labelAt?: string): boolean {
  const f = n(v);
  return !f || (labelAt !== undefined && f === labelAt) || POSITION_NOISE.has(f) || FIELD_WORDS.has(f);
}

/**
 * Une ligne est un en-tête répété quand elle redit les libellés de la feuille. Trois critères, parce
 * qu'un tableau d'établissement change le titre de sa colonne de droite à chaque bloc : soit deux cases
 * redisent leur propre en-tête ; soit une case redit l'en-tête d'une colonne STRUCTURELLE — un libellé
 * qui revient plusieurs fois dans le corps (« Position » en tête de chaque bloc) ; soit la PREMIERE
 * colonne de la feuille redit un mot d'en-tête, ce qui arrive quand le tableau ne compte qu'un seul
 * bloc de plus et que la récurrence ne suffit donc pas à le dire.
 */
function headerMatcher(labels: string[], structural: Set<number>, firstMapped: number) {
  return (cells: string[]): boolean => {
    let hits = 0;
    for (let i = 0; i < labels.length; i++) {
      const l = labels[i];
      if (l && cells[i] && n(cells[i]) === l) {
        hits++;
        if (structural.has(i)) return true;
        if (i === firstMapped && (FIELD_WORDS.has(l) || POSITION_NOISE.has(l))) return true;
      }
    }
    return hits >= 2;
  };
}

/** La première case libre de la ligne : le nom que le bloc s'est donné (« MEB Autarks VK 1 »). */
function freeLabel(cells: string[], labels: string[]): string {
  for (let i = 0; i < cells.length; i++) {
    const v = cellText(cells[i]);
    if (!v || saysNothing(v, labels[i])) continue;
    return v;
  }
  return "";
}

interface SheetRead {
  name: string; headerRow: number; score: number; mapping: (string | null)[];
  labels: string[]; rawHeader: string[];
  rows: { line: number; cells: string[] }[]; repeated: number; inherited: number; noise: number;
  honoured: Set<number>;
  ignored: OverrideRefused[];
}

/**
 * Une feuille, lue. L'en-tête est deviné (la première ligne qui reconnaît deux colonnes au moins) sauf
 * ordre contraire ; une attribution de colonnes abaisse la barre à une seule reconnaissance, puisque
 * c'est l'opérateur qui a dit ce que la colonne contient — ce n'est plus au devin de trancher.
 */
function readSheet(sh: WbSheet, forcedRow?: number, overrides?: Map<number, string>): SheetRead | null {
  // la barre de reconnaissance reste la sienne : ce que dit l'en-tête du tableur, pas ce que l'opérateur
  // a ajouté. Une attribution globale rendrait n'importe quelle ligne « reconnaissable » — et la ligne de
  // titre du rapport « à retourner signé » gagnerait, le vrai en-tête passant à la trappe comme donnée.
  let headerRow = -1, auto: (string | null)[] = [], score = 0;
  if (forcedRow && forcedRow >= 1 && forcedRow <= sh.rows.length) {
    headerRow = forcedRow - 1;
    auto = mapHeader(sh.rows[headerRow]);
    score = auto.filter(Boolean).length;
  } else {
    for (let i = 0; i < Math.min(sh.rows.length, 25); i++) {
      const m = mapHeader(sh.rows[i]);
      const sc = m.filter(Boolean).length;
      if (sc >= 2 && sc > score) { headerRow = i; auto = m; score = sc; }
    }
  }
  if (headerRow < 0) return null;
  // l'attribution ne comble que le silence : une colonne dont l'en-tête dit déjà ce qu'elle porte n'est
  // pas reprise, sinon « B=name » sur une feuille « Vocabulaires » écrirait deux machines nommées
  // « active » et « retired » ; et le champ réclamé libère les autres colonnes qui l'avaient reçu
  const mapping = [...auto];
  const honoured = new Set<number>();
  const ignored: OverrideRefused[] = [];
  for (const [col, key] of [...(overrides ?? new Map<number, string>())].sort((a, b) => a[0] - b[0])) {
    if (col < 0) continue;
    while (mapping.length <= col) mapping.push(null);
    const label = cellText(sh.rows[headerRow]?.[col] ?? "");
    if (auto[col]) { if (label) ignored.push({ column: col, letter: XLSX.utils.encode_col(col), header: label, key, held_by: auto[col]! }); continue; }
    mapping[col] = key;
    honoured.add(col);
    for (let i = 0; i < mapping.length; i++) if (i !== col && mapping[i] === key) mapping[i] = null;
  }
  score = mapping.filter(Boolean).length;
  if (!score) return null;
  const rawHeader = (sh.rows[headerRow] ?? []).map(c => cellText(c));
  const labels = rawHeader.map(h => n(h));
  const width = Math.max(mapping.length, ...sh.rows.map(r => r.length), 1);
  const posIdx = mapping.indexOf("position");
  const bodyOf = (r: number) => Array.from({ length: width }, (_, i) => cellText(sh.rows[r]?.[i] ?? ""));
  const corps: string[][] = [];
  for (let r = headerRow + 1; r < sh.rows.length; r++) if (sh.rows[r]?.some(c => cellText(c))) corps.push(bodyOf(r));
  // une colonne structurelle : son libellé de header se retrouve dans au moins deux lignes du corps.
  // C'est ce qui distingue « Position » écrit 7 fois en tête de 7 blocs d'un mot qui serait une valeur
  const structural = new Set<number>();
  for (let i = 0; i < labels.length; i++) {
    if (!labels[i]) continue;
    if (corps.filter(c => n(c[i] ?? "") === labels[i]).length >= 2) structural.add(i);
  }
  const isHeader = headerMatcher(labels, structural, mapping.findIndex(Boolean));
  const rows: { line: number; cells: string[] }[] = [];
  // le titre du premier bloc se lit dans la ligne d'en-têtes elle-même : c'est souvent lui qui nomme
  // la ligne, pas une rubrique (« MEB Autarks TCT segment Ford »)
  let repeated = 0, inherited = 0, noise = 0;
  let section = freeLabel(rawHeader, []);
  for (let r = headerRow + 1; r < sh.rows.length; r++) {
    const cells = bodyOf(r);
    if (!cells.some(c => c)) continue;                                  // une ligne vide ne compte pas
    if (isHeader(cells)) {
      repeated++;
      const nom = freeLabel(cells, labels);
      if (nom) section = nom;                                           // la section nomme les lignes qui suivent
      continue;
    }
    if (/^(total|totaux|sous[- ]total)/i.test(cells[0] ?? "")) continue;
    // un tableau d'établissement met « Equipem. » à chaque ligne et le nom du bloc dans sa ligne d'en-têtes :
    // la place de la machine se reprend du bloc, jamais de la ligne elle-même. Et ça se compte — une place
    // prêtée par le tableur doit rester visible à l'écran, une case vidée en silence est une perte.
    if (posIdx >= 0) {
      const cur = cells[posIdx] ?? "";
      if (saysNothing(cur, labels[posIdx])) {
        if (section) { cells[posIdx] = section.slice(0, 200); inherited++; }
        else if (cur) { cells[posIdx] = ""; noise++; }
      }
    }
    rows.push({ line: r + 1, cells });
  }
  return { name: sh.name, headerRow, score, mapping, labels, rawHeader, rows, repeated, inherited, noise, honoured, ignored };
}

/** Lettre de colonne → index. Les chiffres sont refusés : « 2 » ne dit pas si la colonne est B ou C. */
function columnIndex(token: string): number {
  const t = String(token).trim().toUpperCase().replace(/\s/g, "");
  if (!/^[A-Z]{1,2}$/.test(t)) {
    throw new AuthError(400, `Colonne « ${token} » incomprise : indiquez sa lettre dans le tableur (A, B, C…).`);
  }
  let v = 0;
  for (const ch of t) v = v * 26 + (ch.charCodeAt(0) - 64);
  return v - 1;
}

export interface AnalyzeOptions {
  /** feuille imposée ; `*` avec `allSheets` implicite = tout le classeur */
  sheet?: string;
  /** ligne d'en-têtes imposée (1 = première ligne) */
  headerRow?: number;
  /** importer le classeur entier : un inventaire d'établissement est rarement d'une seule feuille */
  allSheets?: boolean;
  /** `{"B":"name","C":"model"}` — ce que le tableur n'écrit pas dans sa ligne d'en-têtes */
  columns?: Record<string, string>;
}

/**
 * Les colonnes demandées, vérifiées une fois pour toutes : une clé de champ inventée se refuse.
 * La clé est une lettre (« B ») pour tout le classeur, ou « MEB!B » pour une seule feuille — un tableau
 * de production et une feuille de vocabulaires n'ont pas la même forme, et un ordre global ne doit pas
 * faire de la seconde une liste de machines.
 */
interface ColumnOrders { global: Map<number, string>; perSheet: Map<string, Map<number, string>>; sheets: string[] }

function parseColumns(columns?: Record<string, string>): ColumnOrders {
  const out: ColumnOrders = { global: new Map(), perSheet: new Map(), sheets: [] };
  for (const [rawToken, key] of Object.entries(columns ?? {})) {
    const k = String(key ?? "").trim();
    if (!k) continue;
    const token = String(rawToken);
    const at = token.indexOf("!");
    const sheet = at < 0 ? "" : token.slice(0, at).trim();
    const letterPart = at < 0 ? token : token.slice(at + 1);
    if (!IMPORT_KEYS.includes(k)) {
      throw new AuthError(400, `Champ « ${k} » inconnu (colonne ${token.toUpperCase()}) : les champs de l'import sont ${IMPORT_KEYS.join(", ")}.`);
    }
    const col = columnIndex(letterPart);
    if (!sheet) out.global.set(col, k);
    else {
      if (!out.perSheet.has(sheet)) { out.perSheet.set(sheet, new Map()); out.sheets.push(sheet); }
      out.perSheet.get(sheet)!.set(col, k);
    }
  }
  return out;
}

/** Les ordres qui valent pour cette feuille : le global d'abord, la feuille écrase ce qu'elle nomme. */
function ordersFor(orders: ColumnOrders, sheet: string): Map<number, string> {
  const out = new Map(orders.global);
  for (const [name, m] of orders.perSheet) if (n(name) === n(sheet)) for (const [c, k] of m) out.set(c, k);
  return out;
}

/**
 * Le classeur, analysé. La feuille et la ligne d'en-têtes sont devinées : la première ligne qui
 * ressemble à un en-tête (au moins deux colonnes reconnues) gagne. Un tableur qui commence par un titre
 * de rapport ou un tampon « à retourner signé » est ainsi importable sans être redressé à la main.
 *
 * `allSheets` (ou `sheet: "*"`) importe le classeur entier : les feuilles sont lues une par une puis
 * leurs lignes sont réindexées sur la jonction des colonnes reconnues. Sans ça, un inventaire en quatre
 * feuilles n'en importait qu'une — et les trois autres disparaissaient sans un mot. Le choix reste
 * explicite : « toutes les feuilles » ne peut pas être deviné, sinon la feuille « Vocabulaires » du
 * gabarit importerait ses familles comme des machines.
 */
export function analyzeWorkbook(buf: Buffer, forced?: AnalyzeOptions): WorkbookAnalysis {
  const sheets = readWorkbook(buf);
  if (!sheets.length) throw new AuthError(400, "Aucune feuille dans ce classeur.");
  const orders = parseColumns(forced?.columns);
  // une feuille citée dans « colonnes » doit exister : sinon l'ordre ne s'applique à rien, en silence
  for (const name of orders.sheets) {
    if (sheets.some(sh => sh.name === name || n(sh.name) === n(name))) continue;
    throw new AuthError(400, `Feuille « ${name} » inconnue du classeur (colonnes qui lui étaient attribuées) : ${sheets.map(x => x.name).join(", ")}.`);
  }
  const multi = Boolean(forced?.allSheets) || forced?.sheet === "*";
  let candidates = sheets;
  if (!multi && forced?.sheet) {
    candidates = sheets.filter(sh => sh.name === forced.sheet || n(sh.name) === n(String(forced.sheet)));
    if (!candidates.length) {
      throw new AuthError(400, `Feuille « ${forced.sheet} » absente du classeur : ${sheets.map(x => x.name).join(", ")}.`);
    }
  }
  const reads: SheetRead[] = [];
  const skipped: { sheet: string; reason: string }[] = [];
  const refusedAll: OverrideRefused[] = [];
  for (const sh of candidates) {
    const one = readSheet(sh, forced?.headerRow, ordersFor(orders, sh.name));
    // les refus se notent avant toute mise a l'ecart de la feuille : un ordre refuse doit se lire meme si
    // la feuille qui l'a refuse ne contribue au parc aucune ligne
    for (const x of one?.ignored ?? []) refusedAll.push({ ...x, sheet: sh.name });
    if (!one) { skipped.push({ sheet: sh.name, reason: "aucune ligne d'en-têtes reconnue" }); continue; }
    if (multi) { reads.push(one); continue; }
    const better = !reads.length || one.score > reads[0].score;
    if (better) { if (reads.length) skipped.push({ sheet: reads[0].name, reason: `en-têtes moins reconnaissables (${reads[0].score} colonne(s) contre ${one.score})` }); reads.length = 0; reads.push(one); }
    else skipped.push({ sheet: sh.name, reason: `en-têtes moins reconnaissables (${one.score} colonne(s) contre ${reads[0].score})` });
  }
  // en mode multi-feuilles, une feuille sans colonne de nom ne peut rien apporter : ses lignes finiraient
  // toutes « sans nom de machine ». Le renvoi se dit feuille par feuille, il ne se joue pas ligne à ligne
  if (multi) {
    for (let i = reads.length - 1; i >= 0; i--) {
      const rd = reads[i];
      const nameIdx = rd.mapping.indexOf("name");
      if (nameIdx >= 0 && rd.rows.some(r => (r.cells[nameIdx] ?? "").trim())) continue;
      skipped.push({ sheet: rd.name, reason: nameIdx < 0 ? "aucune colonne « Nom de la machine » dans cette feuille" : "feuille sans nom de machine sur aucune ligne" });
      reads.splice(i, 1);
    }
  }
  if (!reads.length) {
    throw new AuthError(400,
      "Aucune ligne d'en-têtes reconnue : il faut au moins une colonne « Nom de la machine ». "
      + "Téléchargez le gabarit de la plateforme, choisissez la ligne d'en-têtes, ou attribuez les colonnes.");
  }
  if (!reads.some(rd => rd.rows.length)) {
    throw new AuthError(400, `Aucune ligne de données sous l'en-tête de ${reads.map(r => `« ${r.name} »`).join(", ")}.`);
  }

  // la jonction des colonnes reconnues, dans l'ordre où elles apparaissent ; chaque feuille projette
  // ensuite ses lignes dessus — des feuilles comparables sans être forcées à se ressembler
  const canonical: string[] = [];
  for (const rd of reads) for (const k of rd.mapping) if (k && !canonical.includes(k)) canonical.push(k);
  const rows: { line: number; cells: string[]; sheet?: string; name_from_override?: boolean }[] = [];
  const unmappedSeen = new Map<string, { column: number; letter: string; header: string; sheet: string }>();
  for (const rd of reads) {
    const slot = new Map<string, number>();
    rd.mapping.forEach((k, i) => { if (k && !slot.has(k)) slot.set(k, canonical.indexOf(k)); });
    for (const r of rd.rows) {
      const cells = canonical.map(k => {
        const from = slot.get(k);
        return from === undefined ? "" : (r.cells[from] ?? "");
      });
      // `name_from_override` : le nom n'est pas lu dans un en-tête, il est venu d'un ordre. Une ligne
      // ainsi nommée peut être une ligne de vocabulaire — l'aperçu doit le dire, pas l'écrire en paix
      const named = { line: r.line, cells, ...(multi ? { sheet: rd.name } : {}) };
      rows.push({ ...named, name_from_override: rd.honoured.has(rd.mapping.indexOf("name")) && rd.mapping.indexOf("name") >= 0 });
    }
    rd.mapping.forEach((k, i) => {
      if (k) return;
      const h = rd.rawHeader[i] || `colonne ${XLSX.utils.encode_col(i)}`;
      const seen = unmappedSeen.get(h);
      if (seen) { if (seen.sheet !== rd.name) { seen.sheet = `${seen.sheet}, ${rd.name}`; seen.header = `${h} · ${seen.sheet}`; } }
      else unmappedSeen.set(h, { column: i, letter: XLSX.utils.encode_col(i), header: h, sheet: rd.name });
    });
  }
  const overridden: ColumnOverride[] = reads.flatMap(rd => [...rd.honoured].sort((a, b) => a - b).map(col => ({
    sheet: rd.name, column: col, letter: XLSX.utils.encode_col(col),
    header: rd.rawHeader[col] || rd.labels[col] || "",
    key: String(rd.mapping[col] ?? ""),
  })));
  const first = reads[0];
  return {
    sheet: multi ? reads.map(r => r.name).join(" · ") : first.name,
    sheets: sheets.map(x => x.name),
    headerRow: first.headerRow + 1,
    mapping: canonical.map(k => k),
    unmapped: [...unmappedSeen.values()].map(x => ({ column: x.column, letter: x.letter, header: x.header })),
    rows,
    total_rows: rows.length,
    header_labels: first.rawHeader,
    per_sheet: reads.map(rd => ({
      sheet: rd.name, header_row: rd.headerRow + 1, rows: rd.rows.length,
      repeated_headers: rd.repeated, inherited_positions: rd.inherited, noise_positions: rd.noise,
    })),
    overridden,
    skipped_sheets: skipped,
    ignored_overrides: [...new Map(refusedAll.map(x => [`${x.sheet} ${x.letter}→${x.key}`, x])).values()],
  };
}

/**
 * En-tête → clé de champ. Égalité d'abord, puis inclusion, jamais de devinette à une lettre près.
 * Le libellé du champ compte comme un alias : le gabarit de la plateforme écrit ses en-têtes tels quels
 * et doit se relire lui-même — sinon « télécharger le modèle » serait un piège.
 */
export function mapHeader(headerCells: string[]): (string | null)[] {
  const taken = new Set<string>();
  const words = (f: ImportField) => [n(f.fr), ...f.aliases];
  return (headerCells ?? []).map(raw => {
    const h = n(cellText(raw));
    if (!h) return null;
    let hit: ImportField | undefined;
    for (const f of IMPORT_FIELDS) {
      if (taken.has(f.key)) continue;
      if (words(f).some(a => a === h)) { hit = f; break; }
    }
    if (!hit) {
      for (const f of IMPORT_FIELDS) {
        if (taken.has(f.key)) continue;
        if (words(f).some(a => a.length >= 5 && (h.startsWith(a) || a.startsWith(h)))) { hit = f; break; }
      }
    }
    if (!hit) return null;
    taken.add(hit.key);
    return hit.key;
  });
}

/* ---------------------------------------------------------------- validation */

export interface RowProblem {
  line: number;
  /** la feuille où lire la ligne : deux feuilles d'un même classeur ont toutes une ligne 5 */
  sheet?: string;
  field?: string; message: string; level: "blocant" | "avertissement";
}

export interface PreparedRow {
  line: number;
  /** feuille d'origine, quand l'import couvre tout le classeur : « MEB », et la ligne avec */
  sheet?: string;
  action: "create" | "update" | "skip";
  machine_id?: number;
  ref?: string;
  label: string;
  values: Record<string, unknown>;
  warnings: string[];
  problems: RowProblem[];
  /** d'où vient la valeur, pour la fiche : « importé du tableur, ligne 42 » */
  import_note: string;
}

function dateish(v: string): string {
  const s = cellText(v);
  if (!s) return "";
  const iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  const fr = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (fr) return `${fr[3]}-${fr[2].padStart(2, "0")}-${fr[1].padStart(2, "0")}`;
  const y = s.match(/^(19|20)\d{2}$/);
  if (y) return `${s}-01-01`;
  return "";
}

function yearish(v: string): number | null {
  const m = cellText(v).match(/(19|20)\d{2}/);
  if (!m) return null;
  const y = Number(m[0]);
  return y >= 1900 && y <= new Date().getFullYear() + 1 ? y : null;
}

/** Le tableur dit « Arret d'urgence; Rideau » ou « oui/non » : on ramène aux clés du référentiel. */
function matchList(v: string, vocab: readonly { key: string; fr: string }[]): { keys: string[]; unknown: string[] } {
  const s = cellText(v);
  if (!s) return { keys: [], unknown: [] };
  if (/^(ras|rien|aucun|none|n\/?a|—|-)$/i.test(s.trim())) return { keys: [], unknown: [] };
  const parts = s.split(/[;,\n|]+/).map(x => n(x)).filter(Boolean);
  const keys: string[] = []; const unknown: string[] = [];
  for (const p of parts) {
    const hit = vocab.find(x => n(x.fr) === p) ?? vocab.find(x => x.key === p) ??
      vocab.find(x => n(x.fr).includes(p) || p.includes(n(x.fr)));
    if (hit) keys.push(hit.key); else unknown.push(p);
  }
  return { keys: [...new Set(keys)], unknown: [...new Set(unknown)] };
}

/** Un nom de sous-site ou de zone, écrit avec ou sans accents : le référentiel fait foi. */
function areaId(kind: "subsite" | "zone", label: string, site: string): { id: number | null; unknown: boolean } {
  const want = n(label);
  if (!want) return { id: null, unknown: false };
  const rows = all<any>(
    `SELECT id, name, code FROM machine_areas WHERE kind = ? AND (site_code = ? OR site_code = '*') AND active = 1`,
    kind, site,
  );
  const hit = rows.find(r => n(r.name) === want || (r.code && n(r.code) === want))
    ?? rows.find(r => n(r.name).includes(want) || want.includes(n(r.name)));
  return hit ? { id: Number(hit.id), unknown: false } : { id: null, unknown: true };
}

function locationId(label: string, site: string): { id: number | null; unknown: boolean } {
  const want = n(label);
  if (!want) return { id: null, unknown: false };
  const rows = all<any>(`SELECT id, code, name FROM locations ${site ? "WHERE site_code = ?" : ""}`, ...(site ? [site] : []));
  const hit = rows.find(r => n(r.code) === want || n(r.name) === want)
    ?? rows.find(r => n(`${r.code} ${r.name}`).includes(want));
  return hit ? { id: Number(hit.id), unknown: false } : { id: null, unknown: true };
}

/** La référence du parc, si le tableur n'en donne pas : la suite de la plante, comme au formulaire. */
function nextRefs(site: string, count: number): string[] {
  const y = String(new Date().getFullYear()).slice(2);
  const pref = `MCH-${site}-${y}`;
  // `MCH-WTNSB-26-001` : la partie variable commence au 14ᵉ caractère (substr est 1-based ; lire depuis
  // le tiret donnait -1 pour toute la plante, donc une référence déjà prise dès la deuxième machine)
  const row = get<any>(`SELECT MAX(CAST(substr(ref, ?) AS INTEGER)) AS maxn FROM machines WHERE ref LIKE ?`, pref.length + 2, `${pref}-%`);
  let max = Number(row?.maxn ?? 0);
  return Array.from({ length: count }, () => `${pref}-${String(++max).padStart(3, "0")}`);
}

export interface ImportOptions {
  /** périmètre forcé du compte (un compte planté n'importe pas dans une autre usine) */
  site: string | null;
  by: string;
  fileName: string;
  /** `update` (défaut) : une référence connue est complétée ; `create` : elle est refusée */
  onExisting?: "update" | "skip" | "error";
  /** `block` (défaut) : une ligne avec un blocant n'est pas écrite ; `loose` : le champ fautif est abandonné */
  onProblem?: "block" | "loose";
}

export interface ImportPlan {
  rows: PreparedRow[];
  problems: RowProblem[];
  create: number; update: number; skip: number; blocked: number;
  vocabularies: { families: string[]; statuses: string[]; criticalities: string[] };
  /** feuilles dont les noms viennent d'une colonne attribuée, avec le compte de lignes */
  named_by_order?: { sheet: string; rows: number; first_line: number }[];
}

/**
 * Le tableur, préparé. Aucune écriture ici : c'est la liste de ce qui *serait* fait, avec chaque
 * problème nommé et sa ligne. L'écran la montre, l'agent confirme, `applyImportPlan` écrit.
 */
export function planImport(analysis: WorkbookAnalysis, opts: ImportOptions): ImportPlan {
  const problems: RowProblem[] = [];
  const prepared: PreparedRow[] = [];
  const orderedNames = new Map<string, { total: number; first: number }>();
  const onExisting = opts.onExisting ?? "update";
  const onProblem = opts.onProblem ?? "block";
  const blankRefs = nextRefs(opts.site ?? "WTNSB", Math.max(analysis.rows.length, 1));
  let refCursor = 0;

  for (const r of analysis.rows) {
    const cells: Record<string, string> = {};
    analysis.mapping.forEach((key, i) => {
      if (!key) return;
      const v = cellText(r.cells[i]);
      if (v && !cells[key]) cells[key] = v;
    });
    const rowProblems: RowProblem[] = [];
    const name = oneLine(cells.name ?? "", 160).value;
    if (!name) {
      problems.push({ line: r.line, sheet: r.sheet, field: "name", level: "blocant", message: "ligne sans nom de machine : non importée" });
      continue;
    }
    // une ligne nommée par un ordre de l'opérateur, ce n'est pas une ligne lue dans le tableur : ça se
    // dit. Mais une fois par feuille — 731 fois le meme avertissement noierait tout le reste du rapport,
    // et le nombre de lignes concernees se donne avec le premier
    if (r.name_from_override) {
      const cle = r.sheet ?? "(feuille unique)";
      if (!orderedNames.has(cle)) {
        orderedNames.set(cle, { total: 0, first: r.line });
      }
      orderedNames.get(cle)!.total++;
      if (orderedNames.get(cle)!.first === r.line) {
        rowProblems.push({
          line: r.line, field: "name", level: "avertissement",
          message: `le nom vient d'une colonne attribuée à l'ordre, non d'un en-tête du tableur : vérifiez que ces lignes sont bien des machines (premier exemple : « ${name.slice(0, 40)} »)`,
        });
      }
    }
    // la plante : celle du compte si elle est imposée, sinon celle de la ligne, sinon celle du fichier
    let site = opts.site ?? "";
    if (!opts.site && cells.site_code) {
      const s = cellText(cells.site_code).toUpperCase().replace(/[^A-Z0-9]/g, "");
      // le referentiel des plantes est un code du module, pas une table : une base sans ligne `sites`
      // (le cas de toutes les bases de developpement) refusait chaque import, plante par plante
      if ((SITE_CODES as readonly string[]).includes(s as any)) site = s;
      else rowProblems.push({ line: r.line, field: "site_code", message: `plante « ${cells.site_code} » inconnue : import dans la plante par défaut`, level: "avertissement" });
    }
    if (!site) site = "WTNSB";

    const values: Record<string, unknown> = {
      name,
      site_code: site,
      family: normalizeFamily(cells.family),
      status: normalizeStatus(cells.status),
      criticality: normalizeCriticality(cells.criticality),
      ref: oneLine(cells.ref ?? "", 40).value.toUpperCase(),
      position: oneLine(cells.position ?? "", 200).value,
      manufacturer: oneLine(cells.manufacturer ?? "", 120).value,
      model: oneLine(cells.model ?? "", 120).value,
      serial_number: oneLine(cells.serial_number ?? "", 120).value,
      notes: oneLine(cells.notes ?? "", 1200).value,
      last_check_at: dateish(cells.last_check_at ?? ""),
      next_check_at: dateish(cells.next_check_at ?? ""),
      year_installed: yearish(cells.year_installed ?? ""),
    };
    for (const f of PLATE_FIELDS) values[f.key] = oneLine(cells[f.key] ?? "", f.max).value;
    for (const k of ["stop_button_at", "start_button_at"]) values[k] = oneLine(cells[k] ?? "", 160).value;

    // une famille écrite en français (ou en clé) doit se reconnaître ; une famille inventée se dit —
    // le repli sur « production » est un classement par défaut, pas une validation du mot lu
    if (cells.family) {
      const dit = n(cells.family);
      const byLabel = Object.entries(FAMILY_FR).find(([, v]) => n(v.label) === dit);
      const byKey = (MACHINE_FAMILIES as readonly string[]).find(k => k === dit || k === String(cells.family).trim());
      if (byLabel) values.family = normalizeFamily(byLabel[0]);
      else if (byKey) values.family = normalizeFamily(byKey);
      else {
        rowProblems.push({
          line: r.line, field: "family",
          message: `famille « ${cells.family} » hors référentiel : la machine part en « production » et le registre le dira`,
          level: "avertissement",
        });
      }
    }
    if (cells.status) {
      const byLabel = Object.entries(STATUS_FR).find(([, v]) => n(String(v)) === n(cells.status));
      if (byLabel) values.status = normalizeStatus(byLabel[0]);
      else if (!MACHINE_STATUSES.includes(values.status as any)) {
        rowProblems.push({ line: r.line, field: "status", message: `état « ${cells.status} » inconnu : conservé en clair, la machine part en « active »`, level: "avertissement" });
      }
    }
    if (cells.criticality) {
      const byLabel = MACHINE_CRITICALITY.find(c => n(criticalityLabel(c)) === n(cells.criticality));
      if (byLabel) values.criticality = byLabel;
    }

    if (cells.safety_functions) {
      const m = matchList(cells.safety_functions, SAFETY_FUNCTIONS);
      values.safety_functions = JSON.stringify(m.keys);
      if (m.unknown.length) rowProblems.push({ line: r.line, field: "safety_functions", message: `fonction(s) de sécurité non reconnue(s) : ${m.unknown.join(", ")}`, level: "avertissement" });
    } else values.safety_functions = JSON.stringify([]);
    if (cells.hazard_sources) {
      const m = matchList(cells.hazard_sources, ENERGY_LABELS.map(l => ({ key: l, fr: l })));
      values.hazard_sources = JSON.stringify(m.keys);
      if (m.unknown.length) rowProblems.push({ line: r.line, field: "hazard_sources", message: `source d'énergie non reconnue : ${m.unknown.join(", ")}`, level: "avertissement" });
    } else values.hazard_sources = JSON.stringify([]);

    if (cells.subsite) {
      const a = areaId("subsite", cells.subsite, site);
      if (a.unknown) rowProblems.push({ line: r.line, field: "subsite", message: `sous-site « ${cells.subsite} » absent du référentiel de ${site} : la machine reste non classée (créez-le à l'écran « Sous-sites & zones »)`, level: "avertissement" });
      values.subsite_id = a.id;
    }
    if (cells.zone) {
      const a = areaId("zone", cells.zone, site);
      if (a.unknown) rowProblems.push({ line: r.line, field: "zone", message: `zone de process « ${cells.zone} » absente du référentiel : la machine reste non classée`, level: "avertissement" });
      values.zone_id = a.id;
    }
    if (cells.location) {
      const l = locationId(cells.location, site);
      if (l.unknown) rowProblems.push({ line: r.line, field: "location", message: `zone du plan « ${cells.location} » introuvable : rattachement laissé vide`, level: "avertissement" });
      values.location_id = l.id;
    }
    if (cells.year_installed && values.year_installed === null) {
      rowProblems.push({ line: r.line, field: "year_installed", message: `année « ${cells.year_installed} » illisible : laissée vide, la périodicité ne se calculera pas`, level: "avertissement" });
    }

    // déjà au dossier ? (référence, sinon nom + constructeur, sinon n° de série)
    let existing: any = null;
    if (values.ref) existing = get<any>("SELECT id, ref FROM machines WHERE ref = ?", values.ref);
    if (!existing && values.serial_number) existing = get<any>("SELECT id, ref FROM machines WHERE serial_number = ? AND site_code = ?", values.serial_number, site);
    if (!existing) existing = get<any>("SELECT id, ref FROM machines WHERE lower(name) = lower(?) AND site_code = ?", name, site);

    // la feuille se dit sur chaque problème : une ligne 5 sans feuille n'est pas une adresse
    for (const pr of rowProblems) if (r.sheet) pr.sheet = r.sheet;
    const where = r.sheet ? `${r.sheet} ! ` : "";
    const blocking = rowProblems.filter(p => p.level === "blocant");
    const warnings = rowProblems.filter(p => p.level !== "blocant").map(p => p.message);
    if (blocking.length && onProblem === "block") {
      prepared.push({ line: r.line, sheet: r.sheet, action: "skip", label: name, values: {}, warnings, problems: rowProblems, import_note: "" });
      problems.push(...rowProblems);
      continue;
    }
    if (!values.ref) values.ref = blankRefs[refCursor++] ?? "";
    if (existing && onExisting === "skip") {
      prepared.push({ line: r.line, sheet: r.sheet, action: "skip", machine_id: existing.id, ref: existing.ref, label: name, values: {}, warnings, problems: rowProblems, import_note: "" });
      continue;
    }
    if (existing && onExisting === "error") {
      problems.push({ line: r.line, field: "ref", message: `« ${existing.ref} » existe déjà au dossier : import refusé (choisissez « compléter les fiches existantes »)`, level: "blocant" });
      prepared.push({ line: r.line, sheet: r.sheet, action: "skip", machine_id: existing.id, ref: existing.ref, label: name, values: {}, warnings, problems: rowProblems, import_note: "" });
      continue;
    }
    prepared.push({
      line: r.line,
      sheet: r.sheet,
      action: existing ? "update" : "create",
      machine_id: existing?.id,
      ref: String(values.ref),
      label: name,
      values,
      warnings,
      problems: rowProblems,
      import_note: `import « ${opts.fileName} » · ${where}ligne ${r.line} · ${new Date().toISOString().slice(0, 10)}`,
    });
    problems.push(...rowProblems);
  }

  return {
    rows: prepared,
    problems,
    create: prepared.filter(p => p.action === "create").length,
    update: prepared.filter(p => p.action === "update").length,
    skip: prepared.filter(p => p.action === "skip").length,
    blocked: problems.filter(p => p.level === "blocant").length,
    vocabularies: { families: [...MACHINE_FAMILIES], statuses: [...MACHINE_STATUSES], criticalities: [...MACHINE_CRITICALITY] },
    named_by_order: [...orderedNames.entries()].map(([sheet, x]) => ({ sheet, rows: x.total, first_line: x.first })),
  };
}

/* ------------------------------------------------------------------ écriture */

export interface ImportSummary {
  dry_run: boolean;
  sheet: string;
  header_row: number;
  columns_mapped: number;
  columns_unmapped: { column: number; letter?: string; header: string }[];
  create: number; update: number; skip: number;
  blocked: number;
  refs_created: string[];
  /** ce que chaque feuille a donné : lignes lues, en-têtes répétés, places prêtées au bloc */
  per_sheet?: SheetFinding[];
  /** colonnes attribuées à l'ordre plutôt que reconnues */
  overridden?: ColumnOverride[];
  /** feuilles lues mais laissées de côté, avec le motif */
  skipped_sheets?: { sheet: string; reason: string }[];
  /** ordres refusés par une feuille, nommés avec elle */
  ignored_overrides?: OverrideRefused[];
  problems: RowProblem[];
  /** « MEB ! 5 » ou « 5 » selon que le classeur couvre une ou plusieurs feuilles */
  warnings_by_line: Record<string, string[]>;
  file: string;
  by: string;
}

/**
 * L'écriture, sous transaction. Les lignes en erreur ne bloquent pas les autres ; chaque ligne écrite
 * garde la référence du fichier et de sa ligne d'origine (`import_note`) et une ligne d'audit unique
 * résume l'opération pour la main courante.
 */
export function applyImportPlan(analysis: WorkbookAnalysis, plan: ImportPlan, opts: ImportOptions): ImportSummary {
  const summary: ImportSummary = {
    dry_run: false, sheet: analysis.sheet, header_row: analysis.headerRow,
    columns_mapped: analysis.mapping.filter(Boolean).length, columns_unmapped: analysis.unmapped,
    create: plan.create, update: plan.update, skip: plan.skip, blocked: plan.blocked,
    refs_created: [], problems: plan.problems,
    warnings_by_line: plan.rows.reduce((acc, r) => {
      // `r.warnings` et `r.problems` portent les memes messages (le second n'est pas filtre sur les
      // bloquants) : sans dedoublonnage, chaque avertissement sort deux fois du resume
      if (r.warnings.length || r.problems.length) acc[r.sheet ? `${r.sheet} ! ${r.line}` : String(r.line)] = [...new Set([...r.warnings, ...r.problems.map(p => p.message)])];
      return acc;
    }, {} as Record<string, string[]>),
    per_sheet: analysis.per_sheet, overridden: analysis.overridden, skipped_sheets: analysis.skipped_sheets,
    ignored_overrides: analysis.ignored_overrides,
    file: opts.fileName, by: opts.by,
  };
  if (opts.onProblem === "block" && plan.blocked && !plan.create && !plan.update) {
    throw new AuthError(400, `Aucune ligne importable : ${plan.blocked} blocage(s). Corrigez le tableur (colonnes non mappées, plante, référentiels).`);
  }

  const written: { id: number; ref: string; action: string }[] = [];
  const go = () => {
    for (const r of plan.rows) {
      if (r.action === "skip" || !Object.keys(r.values).length) continue;
      const v = r.values as Record<string, any>;
      const subsite = checkAreaRef("subsite", v.subsite_id ?? null, v.site_code);
      if (!subsite.ok) throw new AuthError(400, `ligne ${r.line} : ${subsite.error}`);
      const zone = checkAreaRef("zone", v.zone_id ?? null, v.site_code);
      if (!zone.ok) throw new AuthError(400, `ligne ${r.line} : ${zone.error}`);
      if (r.action === "create") {
        if (get<any>("SELECT id FROM machines WHERE ref = ?", v.ref)) {
          v.ref = `${v.ref}-I${r.line}`;
        }
        // une seule liste fait les colonnes, les points d'interrogation et les valeurs : un import qui
        // ajouterait un champ ne peut plus décaler le `VALUES` de trois cases (défaut rencontré à la
        // première exécution de la recette)
        const COLS: [string, unknown][] = [
          ["ref", v.ref], ["name", v.name], ["family", v.family], ["site_code", v.site_code],
          ["location_id", v.location_id ?? null], ["position", v.position], ["manufacturer", v.manufacturer],
          ["model", v.model], ["serial_number", v.serial_number], ["year_installed", v.year_installed || null],
          ["status", v.status], ["criticality", v.criticality], ["safety_functions", v.safety_functions],
          ["hazard_sources", v.hazard_sources], ["last_check_at", v.last_check_at], ["next_check_at", v.next_check_at],
          ["notes", v.notes], ["subsite_id", subsite.value], ["zone_id", zone.value],
          ["stop_button_at", v.stop_button_at], ["start_button_at", v.start_button_at],
          // la note préparée par `planImport` — fichier, feuille, ligne, date — et pas le nom du fichier seul
          ["created_by", opts.by], ["import_note", r.import_note || summary.file],
          ...PLATE_FIELDS.map(f => [f.key, v[f.key]] as [string, unknown]),
        ];
        const res = run(
          `INSERT INTO machines (${COLS.map(c => c[0]).join(", ")}) VALUES (${COLS.map(() => "?").join(",")})`,
          ...COLS.map(c => c[1]),
        );
        written.push({ id: Number(res.lastInsertRowid), ref: String(v.ref), action: "create" });
      } else {
        // compléter, jamais effacer : une colonne vide du tableur ne veut pas dire « plus rien au dossier »
        const sets: string[] = []; const params: any[] = [];
        const keep = (k: string, val: unknown) => {
          const empty = val === null || val === undefined || val === "" || (typeof val === "string" && val === "[]");
          if (empty) return;
          sets.push(`${k} = ?`); params.push(val);
        };
        for (const k of ["family", "status", "criticality", "position", "manufacturer", "model", "serial_number",
          "last_check_at", "next_check_at", "notes", "stop_button_at", "start_button_at",
          ...PLATE_FIELDS.map(f => f.key)]) keep(k, v[k]);
        if (v.year_installed) keep("year_installed", v.year_installed);
        if (v.safety_functions && v.safety_functions !== "[]") keep("safety_functions", v.safety_functions);
        if (v.hazard_sources && v.hazard_sources !== "[]") keep("hazard_sources", v.hazard_sources);
        if (v.location_id) keep("location_id", v.location_id);
        if (subsite.value) keep("subsite_id", subsite.value);
        if (zone.value) keep("zone_id", zone.value);
        if (!sets.length) continue;
        sets.push("import_note = ?", "updated_at = datetime('now')");
        params.push(r.import_note || `${summary.file} · ligne ${r.line}`, r.machine_id);
        run(`UPDATE machines SET ${sets.join(", ")} WHERE id = ?`, ...params);
        written.push({ id: Number(r.machine_id), ref: String(v.ref), action: "update" });
      }
    }
  };
  tx(go);

  logAudit({
    userId: null, userName: opts.by, action: "import", entityType: "machine", entityId: null,
    entityLabel: `${written.length} machine(s) depuis ${summary.file}`,
    details: {
      sheet: summary.sheet, feuilles: analysis.per_sheet?.length ?? 1,
      lignes_lues: analysis.rows.length, cree: summary.create, complete: summary.update,
      places_heritees: (analysis.per_sheet ?? []).reduce((a, x) => a + x.inherited_positions, 0),
      ignore: summary.skip, bloque: summary.blocked, colonnes: summary.columns_mapped,
      refs: written.slice(0, 40).map(w => w.ref),
    },
  });
  summary.refs_created = written.map(w => w.ref);
  return summary;
}

/* -------------------------------------------------------------------- gabarit */

/** Le gabarit que la plateforme sait relire : en-têtes + deux exemples + les vocabulaires. */
export async function buildImportTemplate(): Promise<Buffer> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Plateforme HSEE — LEONI";
  wb.title = "Gabarit d'import de l'inventaire des équipements";

  const guide = wb.addWorksheet("Mode d'emploi");
  const lines: [string, string][] = [
    ["Feuille « Import »", "une ligne par machine. La première ligne est celle des colonnes : ne la renommez pas, vous pouvez en supprimer."],
    ["Obligatoire", "« Nom de la machine ». Tout le reste est facultatif — une case vide reste vide sur la fiche au poste, elle n'est jamais remplie par 0."],
    ["Référence interne", "laissez vide pour que la plateforme attribue la suivante (MCH-<plante>-<année>-nnn). Une référence déjà au dossier complète la fiche existante au lieu d'en créer une seconde."],
    ["Famille, état, criticité", "les noms français du référentiel, ou ses clés. Une valeur inconnue est signalée ligne par ligne, jamais corrigée en silence."],
    ["Sous-site et zone de process", "tels qu'ils existent dans « Sous-sites & zones ». Une entrée absente du référentiel laisse la machine non classée et le dit : créez l'entrée, puis relancez l'import."],
    ["Dates", "AAAA-MM-JJ (ou JJ/MM/AAAA). Une date illisible est abandonnée et annoncée."],
    ["Listes", "« Fonctions de sécurité présentes » et « Énergies et sources dangereuses » : valeurs séparées par des points-virgules. « RAS » assumé se note RAS."],
    ["Plante", "un compte lié à une usine importe uniquement dans son usine, la colonne est ignorée pour lui."],
    ["Ce que l'import ne fait pas", "il ne supprime aucune machine, n'écrase pas une case que le tableur laisse vide, et ne génère aucune fiche de sécurité — la génération reste un geste contrôlé, après relecture."],
    ["Après l'import", "le registre filtre « non classées » et les avertissements par ligne : c'est la liste de ce qu'il reste à reprendre à la main."],
  ];
  guide.columns = [{ header: "Point", key: "a", width: 30 }, { header: "Règle", key: "b", width: 118 }];
  guide.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  guide.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF44546A" } };
  for (const [a, b] of lines) {
    const row = guide.addRow([a, b]);
    row.alignment = { wrapText: true, vertical: "top" };
    row.getCell(1).font = { bold: true, size: 10 };
    row.getCell(2).font = { size: 10 };
    row.height = 30;
  }
  guide.getRow(1).eachCell(c => { c.alignment = { vertical: "middle" }; });

  const ws = wb.addWorksheet("Import");
  ws.columns = IMPORT_FIELDS.map(f => ({ header: f.fr, key: f.key, width: Math.max(14, Math.min(46, f.fr.length + 8)) }));
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF44546A" } };
  ws.getRow(1).height = 28;
  ws.getRow(1).eachCell(c => { c.alignment = { wrapText: true, vertical: "bottom" }; });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: IMPORT_FIELDS.length } };
  ws.views = [{ state: "frozen", ySplit: 1, xSplit: 2 }];
  const exemple = (o: Record<string, string>) => {
    const row = ws.addRow(IMPORT_FIELDS.reduce((acc, f) => { acc[f.key] = o[f.key] ?? ""; return acc; }, {} as Record<string, string>));
    row.eachCell(c => { c.alignment = { wrapText: true, vertical: "top" }; c.font = { size: 10 }; });
    row.height = 26;
    return row;
  };
  exemple({
    name: "Presse hydraulique 40 t — ligne A", family: "Presses", status: "En service", criticality: "Critique pour la sécurité",
    position: "nef 1, ligne A, entre le convoyeur 3 et la table de reprise", manufacturer: "HYDROTEST", model: "F4-400",
    serial_number: "SN-2019-0431", year_installed: "2019", safety_functions: "Arrêt d'urgence; Commande bimanuelle; Protection fixe ou mobile",
    hazard_sources: "hydraulique sous pression; électrique BT; cinématique (organes en rotation)", rated_voltage: "400 V · 3 ph · 50 Hz",
    rated_pressure: "180 bar", rated_power: "11 kW", noise_level: "78 dB(A)", machine_mass: "2 400 kg",
    poste_description: "Emboutissage de toles inox 8/10e, cycle semi-automatique, chargement et déchargement manuels.",
    products_handled: "Huile de coupe soluble HSC-20 (réf. interne 2025-14)", required_quals: "B1V/BC à jour, formation à la conduite d’un équipement de levage si pont roulant",
    purge_note: "Accumulateur pneumatique à purger, attendre 2 min après l'arrêt ; contre-blocage mécanique du bélier pour l'intervention.",
    stop_button_at: "pupitre avant droit", start_button_at: "coffret latéral gauche", last_check_at: "2026-02-11", next_check_at: "2027-02-11",
  });
  exemple({
    name: "Poste de soudage MIG sur table tournante", family: "Poste de soudage", status: "En service",
    position: "hall 2, îlot 4", manufacturer: "EWM", model: "Tetrix 350 ME", year_installed: "2021",
    safety_functions: "Arrêt d'urgence; Verrouillage des protections", hazard_sources: "thermique (surface chaude); électrique BT; rayonnement (laser, UV)",
    rated_voltage: "400 V · 3 ph", noise_level: "", machine_mass: "640 kg",
    poste_description: "Soudage MIG de cadres acier, deux arcs simultanés, évacuation des fumées par torche aspirante.",
    products_handled: "Gas Argon/CO2 82/18 (réf. interne 2025-31)", required_quals: "Habilitation soudage à jour",
  });

  const vocab = wb.addWorksheet("Vocabulaires");
  const block = (title: string, values: string[], col: number) => {
    vocab.getCell(1, col).value = title;
    vocab.getCell(1, col).font = { bold: true, color: { argb: "FF44546A" } };
    values.forEach((v, i) => { vocab.getCell(i + 2, col).value = v; });
    vocab.getColumn(col).width = 34;
  };
  block("Familles (nom français)", MACHINE_FAMILIES.map(f => FAMILY_FR[f]?.label ?? f), 1);
  block("États", MACHINE_STATUSES.map(s => STATUS_FR[s] ?? s), 2);
  block("Criticités", MACHINE_CRITICALITY.map(c => criticalityLabel(c)), 3);
  block("Fonctions de sécurité", SAFETY_FUNCTIONS.map(f => f.fr), 4);
  block("Énergies à condamner", ENERGY_LABELS, 5);
  block("Plantes", [...SITE_CODES].map(String), 6);
  const areas = all<any>("SELECT kind, site_code, name FROM machine_areas WHERE active = 1 ORDER BY kind, site_code, name");
  block("Sous-sites (plante · nom)", areas.filter(a => a.kind === "subsite").map(a => `${a.site_code} · ${a.name}`), 7);
  block("Zones de process (communes)", areas.filter(a => a.kind === "zone").map(a => a.name), 8);

  const out = Buffer.from(await wb.xlsx.writeBuffer());
  return out;
}

/** Les en-têtes reconnus, pour l'aide à domicile de l'écran d'import. */
export function importFieldHelp(): { key: string; fr: string; required?: boolean; hint?: string; aliases: string[] }[] {
  return IMPORT_FIELDS.map(f => ({ key: f.key, fr: f.fr, required: f.required, hint: f.hint, aliases: f.aliases }));
}
