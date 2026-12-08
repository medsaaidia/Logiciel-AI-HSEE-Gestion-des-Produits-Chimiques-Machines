/*
 * Module 1 — génération des documents de sécurité d'une machine.
 *
 * Conçu comme le moteur FDS : le manuel du fournisseur est la source, le moteur ne fait que le
 * lire, le classer et le citer. Trois règles rendent le résultat exploitable en HSEE plutôt
 * qu'impressionnant :
 *
 *  1. UNE LIGNE = UNE PREUVE. Un risque n'est retenu que si le manuel en parle ; la ligne citée
 *     et son numéro de page voyagent avec lui, dans la base comme sur le PDF. Un risque attendu
 *     pour la famille mais absent du manuel n'est pas inventé : il ressort « à confirmer ».
 *  2. L'IA N'AJOUTE RIEN QUI S'AUTO-VALIDE. Complétée par un fournisseur d'IA, la fiche garde
 *     ses propositions marquées « proposition IA » et reste `draft` tant qu'un responsable HSEE
 *     ne l'a pas validée (SEC-05 : une production non déterministe ne commande pas une décision).
 *  3. LA NORME EST CITÉE, PAS INVOQUÉE. Chaque ligne de contrôle renvoie à une référence
 *     précise (clause, périodicité) ou à la page du manuel ; aucune ligne ne dit « conforme ».
 *
 * Les référentiels (textes, sources normatives) vivent dans `machines.ts` : la fiche, la
 * checklist et l'écran lisent les mêmes phrases, ils ne peuvent pas se contredire.
 */
import { extractSdsLayout, looksScanned } from "./sds-layout";
import { emergencyPairs } from "./emergency";
import {
  FAMILY_FR, GENERAL_CONSIGNES, LOTO_STEPS, MACHINE_PPE, OPERATIONAL_CHECKS,
  REGULATORY_CHECKS, RISK_BY_KEY, RISK_FAMILIES, SAFETY_FUNCTIONS, SECOURS_ACTIONS,
  type RiskFamily, normalizeFamily,
} from "./machines";
import { warnSignFor } from "./warn-signs";
import type { WarnSignKey } from "./iso-7010-warn";

/* ------------------------------------------------------------------ le manuel */

export interface ManualEvidence { page: number; line: string }

export interface ManualReading {
  /** Texte complet, lignes jointes — ce qui est envoyé à l'IA et la trace de l'analyse. */
  text: string;
  pages: number;
  chars: number;
  /** Le PDF ne contient que des images : rien à lire sans OCR. */
  scanned: boolean;
  lines: { page: number; text: string }[];
}

/** Lecture d'un manuel : PDF (mise en page et numérotation des pages conservées) ou texte brut. */
export async function readManual(buf: Buffer, mime: string): Promise<ManualReading> {
  if (/pdf/i.test(mime) || buf.subarray(0, 1024).toString("latin1").includes("%PDF-")) {
    const lay = await extractSdsLayout(buf);
    return {
      text: lay.text,
      pages: lay.pages,
      chars: lay.chars,
      lines: lay.lines.map(l => ({ page: l.page, text: l.text })),
      scanned: looksScanned(lay),
    };
  }
  const raw = buf.toString("utf8").replace(/\u00ad/g, "").replace(/\r/g, "");
  const lines = raw.split(/\r?\n/).map(t => t.replace(/\s+/g, " ").trim()).filter(Boolean)
    .map(text => ({ page: 1, text }));
  return { text: lines.map(l => l.text).join("\n"), pages: 1, chars: raw.length, lines, scanned: false };
}

/* ---------------------------------------------------------------- les risques */

export type RiskLevel = "fort" | "moyen" | "a_confirmer";
export const LEVEL_FR: Record<RiskLevel, string> = { fort: "Élevé", moyen: "Moyen", a_confirmer: "À confirmer" };
const RANK: Record<RiskLevel, number> = { fort: 0, moyen: 1, a_confirmer: 2 };

export interface DetectedRisk {
  key: string;
  fr: string;
  level: RiskLevel;
  /** Lignes du manuel qui décrivent le danger (page + citation exacte). */
  evidences: ManualEvidence[];
  prevention: string[];
  ppe: { key: string; label: string; standard: string }[];
  source: string;
  check: string;
  /** `manuel` = prouvé par le texte ; `famille` = attendu pour cette famille, donc à vérifier sur site. */
  origin: "manuel" | "famille";
}

/** Une citation exploitable : ni en-tête répété, ni ligne de tableau isolée, ni titre nu. */
function citable(t: string): boolean {
  const n = t.replace(/\s+/g, " ").trim();
  return n.length >= 24 && n.length <= 240 && /[a-zà-öø-ÿ]/i.test(n) && !/^\d+$/.test(n);
}

function ppeFor(keys: string[]): DetectedRisk["ppe"] {
  const out: DetectedRisk["ppe"] = [];
  for (const k of keys) {
    const it = MACHINE_PPE[k];
    out.push({ key: k, label: it?.label ?? k, standard: it?.standard ?? "à préciser" });
  }
  return out;
}

function matchRisk(risk: RiskFamily, lines: { page: number; text: string }[]): ManualEvidence[] {
  const normalize = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  // Generic words and very short abbreviations are not risk evidence: for example
  // "ip" inside "equipment", "ear" inside "clear", or an operator mentioned in prose.
  const ambiguous = new Set(["ip", "arc", "ear", "cat", "pl", "mat", "charge", "handling", "operateur", "mode", "auto", "access", "acces", "marche", "sol", "lever", "lift", "securite", "safety", "armoire", "cabinet"]);
  const keys = risk.keys.map(normalize).filter(k => !ambiguous.has(k)).map(k => {
    const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const suffix = ["ergonom", "residuel"].includes(k) ? "[\\p{L}]*" : "(?:s|es)?";
    return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}${suffix}(?![\\p{L}\\p{N}])`, "u");
  });
  const candidates: (ManualEvidence & { score: number })[] = [];
  const toc = new Set(lines.filter(l => /table des mati[eè]res|table of contents/i.test(l.text)).map(l => l.page));
  const seen = new Set<string>();
  for (const l of lines) {
    const text = l.text.replace(/\s+/g, " ").trim(), low = normalize(text);
    if (toc.has(l.page) || !citable(text) || /copyright|all rights reserved/i.test(text) || !keys.some(re => re.test(low))) continue;
    if (/^(?:[•♦]\s*)?(?:caracteristiques|systeme|schemas?|section)\b[^.!?:]*$/i.test(low)) continue;
    if (seen.has(low)) continue; seen.add(low);
    const safety = /danger|risque|avertissement|attention|bless|accident|protect|precaution|warning|hazard|injur|caution/.test(low);
    const instruction = /toujours|jamais|ne pas|doit|imperatif|verifi|portez|mettre|debranch|avant|never|must|before|ensure/.test(low);
    // Prefer explicit pinch/crush warnings to unrelated matches such as a routine ejection.
    const directMechanical = risk.key === "mechanical" && /pincement|ecrasement|pinch|crush/.test(low) ? 6 : 0;
    candidates.push({ page: l.page, line: text, score: directMechanical + (safety ? 3 : 0) + (instruction ? 3 : 0) + (/[.!?]$/.test(text) ? 1 : 0) });
  }
  return candidates.sort((a, b) => b.score - a.score || a.page - b.page).slice(0, 4).map(({ page, line }) => ({ page, line }));
}

/** Dangers attendus pour une famille, que le manuel les mentionne ou non (ils seront signalés). */
export function expectedRiskKeys(family: string): string[] {
  const base = ["mechanical", "control_system", "access_fall"];
  const add = (...k: string[]) => base.push(...k);
  if (["compresseur", "utilites", "traitement_surface", "moulage", "presses"].includes(family)) add("stored_energy");
  if (["compresseur", "utilites", "moulage", "poste_soudage", "traitement_surface"].includes(family)) add("thermal");
  if (["production", "convoyeur", "compresseur", "transformateur", "poste_soudage", "presses",
    "moulage", "decoupe", "assemblage", "traitement_surface", "utilites", "laboratoire"].includes(family)) add("electrical");
  if (["transformateur", "utilites"].includes(family)) add("substance");
  if (["levage", "convoyeur"].includes(family)) add("lifting");
  if (["production", "presses", "decoupe", "moulage", "assemblage", "poste_soudage", "decoupe"].includes(family)) add("noise_vibration", "ergonomics");
  if (["poste_soudage", "decoupe"].includes(family)) add("radiation");
  if (["traitement_surface", "moulage", "poste_soudage", "laboratoire"].includes(family)) add("substance");
  return Array.from(new Set(base));
}

/**
 * Analyse du manuel : dangers repérés, niveau, et points critiques de manipulation cités.
 * Déterministe — le même manuel donne toujours la même fiche, ce que vérifie `test:machines`.
 */
export function analyseManual(family: string, manual: ManualReading): {
  risks: DetectedRisk[];
  critical: ManualEvidence[];
  coverage: { found: number; expected: number; percent: number };
} {
  const expected = expectedRiskKeys(family);
  const risks: DetectedRisk[] = [];
  for (const risk of RISK_FAMILIES) {
    const ev = matchRisk(risk, manual.lines);
    const wanted = expected.includes(risk.key);
    if (!ev.length && !wanted) continue;               // ni décrit, ni attendu : hors de la fiche
    // Frequency of keywords is not a risk assessment. Severity must be evaluated on site.
    const level: RiskLevel = "a_confirmer";
    risks.push({
      key: risk.key, fr: risk.fr, level, evidences: ev,
      prevention: risk.prevention, ppe: ppeFor(risk.ppe), source: risk.source, check: risk.check,
      origin: ev.length ? "manuel" : "famille",
    });
  }
  risks.sort((a, b) => (a.origin === b.origin ? RANK[a.level] - RANK[b.level] : a.origin === "manuel" ? -1 : 1));

  const CRIT = /(ne pas|interdit|attention|danger|avertissement|mise en garde|uniquement|obligatoirement|jamais|avant toute|intervention|verrouill\w*|condamn\w*|consign\w*|deux mains|distance|bijoux|v\w*tements amples|cheveux|personnel autoris\w*|habilit\w*|former|toujours|utilisez|porter|portez|tester|testez|opérations? de maintenance|operations? de maintenance|déconnect|deconnect|vérifi(?:er|ez)|verifi(?:er|ez)|eloign|éloign|warning|caution|never|do not|must|before|only|qualified|authori[sz]ed|isolate|lockout|disconnect)/i;
  const ranked: (ManualEvidence & { score: number })[] = [];
  const toc = new Set(manual.lines.filter(l => /table des mati[eè]res|table of contents/i.test(l.text)).map(l => l.page));
  const seen = new Set<string>();
  for (let i = 0; i < manual.lines.length; i++) {
    const l = manual.lines[i];
    let t = l.text.replace(/\s+/g, " ").trim();
    if (toc.has(l.page) || !citable(t) || t.length > 200 || !CRIT.test(t) || /copyright|all rights reserved|software|license|warrant/i.test(t)) continue;
    if (!/^(?:[•♦●]|\d+[.)]|[a-z]\)|attention|avertissement|warning|caution|important|a moins|à moins|toujours|retirer|interdiction|uniquement|le carter|verification|vérification|ne\s|n['’](?:utilisez|ouvrez|effectuez|appliquez)|l.opérateur|l.operateur|utilisez|portez|tester|testez|vérifiez|verifiez|eloignez|éloignez|mettre|avant|never|do not|ensure|wear|disconnect)/i.test(t)) continue;
    // Restore a wrapped instruction only within the same page, stopping before a new list item.
    for (let j = i + 1; j <= i + 2 && !/[.!?;:]$/.test(t); j++) {
      const next = manual.lines[j];
      if (!next || next.page !== l.page || /^[•♦●]|^\s*\d+[.)]|copyright/i.test(next.text.trim())) break;
      const joined = `${t} ${next.text.trim()}`.replace(/\s+/g, " ");
      if (joined.length > 210) break;
      t = joined;
    }
    // Keep a complete first sentence when a PDF wraps one instruction into the next.
    if (/^(?:a moins|à moins)/i.test(t)) t = t.split(/(?<=[.!?])\s+/)[0];
    // Never print a severed sentence or PDF table fragment as a safety instruction.
    t = t.replace(/\s*®\s*$/, '').trim();
    if (t.length > 165 || !/[.!?]$/.test(t) || /[•♦●].*[•♦●]/.test(t)) continue;
    const instruction = /toujours|jamais|ne pas|n'utilisez|doit|imperatif|impératif|verifi|vérifi|port(?:er|ez)|utilisez|test(?:er|ez)|eloign|éloign|mettre|debranch|débranch|déconnect|deconnect|avant|never|must|before/i.test(t);
    if (!instruction) continue;
    const k = t.slice(0, 60).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (seen.has(k)) continue; seen.add(k);
    const safety = /danger|risque|avertissement|attention|protect|securit|sécurit|accident|bless|warning|hazard|injur/i.test(t);
    const direct = /lunettes|yeux|auditi|oreilles|hors tension|déconnect|deconnect|parties mobiles|pièces en mouvement|systeme de securite|système de sécurité|laser/i.test(t);
    ranked.push({ page: l.page, line: t, score: (safety ? 3 : 0) + (direct ? 4 : 0) });
  }
  // Prefer different topics before repeated eye-protection or test instructions.
  const category = (line: string) => {
    const text = line.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (/lunettes|protection des yeux|protection pour les yeux/.test(text)) return 'eyes';
    if (/auditiv|oreilles|casque anti.bruit/.test(text)) return 'hearing';
    if (/laser|faisceau/.test(text)) return 'laser';
    if (/air.{0,40}electri|electri.{0,40}air/.test(text)) return 'energy';
    if (/hors tension|deconnexion|deconnect/.test(text)) return 'electric';
    if (/systeme de securite|distance d.arret de securite/.test(text)) return 'test';
    if (/bijoux|habits amples|vetements amples/.test(text)) return 'clothing';
    if (/parties mobiles|pieces en mouvement|elements en mouvement/.test(text)) return 'moving';
    if (/personnel qualifie|technicien qualifie/.test(text)) return 'qualified';
    return `other:${text.slice(0, 40)}`;
  };
  const sorted = ranked.sort((a,b) => b.score - a.score || a.page - b.page);
  const first: typeof sorted = [], repeats: typeof sorted = [], categories = new Set<string>();
  for (const candidate of sorted) {
    const key = category(candidate.line);
    (categories.has(key) ? repeats : first).push(candidate); categories.add(key);
  }
  const critical: ManualEvidence[] = [...first, ...repeats].slice(0, 14).map(({page,line}) => ({page,line}));
  const found = risks.filter(r => r.origin === "manuel").length;
  const expectedFound = expected.filter(k => risks.some(r => r.key === k && r.origin === "manuel")).length;
  const percent = expected.length ? Math.round((expectedFound / expected.length) * 100) : 0;
  return { risks, critical, coverage: { found, expected: expected.length, percent } };
}

/* --------------------------------------------------------- fonctions & consignation */

export function declaredFunctions(keys: string[]): { key: string; fr: string }[] {
  return SAFETY_FUNCTIONS.filter(f => keys.includes(f.key));
}

/**
 * Séquence de condamnation applicable : les pas du référentiel dont la machine relève.
 * Un pas conditionné par une fonction de sécurité (`needs`) n'est écrit que si cette fonction
 * est déclarée sur la fiche machine ou confirmée par le manuel.
 */
export function buildLoto(
  declared: string[], manual: ManualReading, sources: string[] = [],
): { step: number; action: string; source: string }[] {
  const mentions = (s: string) => manual.text.toLowerCase().includes(s.toLowerCase());
  const out: { step: number; action: string; source: string }[] = [];
  // La fiche machine déclare ses énergies : la purge doit les nommer, sinon l'intervenant
  // condamne le sectionneur en laissant la pression ou la masse suspendue agir.
  const named = sources.map(x => String(x).trim()).filter(x => x.length > 1)
    .map(x => x[0].toLowerCase() + x.slice(1));
  for (const s of LOTO_STEPS) {
    if (s.needs && !declared.includes(s.needs) && !mentions(s.needs.replace(/_/g, " "))) continue;
    let action = s.label;
    if (named.length && /énergies résiduelles/.test(action)) {
      action = "Purger ou dissiper les énergies résiduelles déclarées (" + named.join(", ") + ")";
    }
    out.push({ step: out.length + 1, action, source: s.source });
  }
  return out;
}

/* ------------------------------------------------- la fiche au poste, format annexe 5 */

/**
 * Complète une grille de trois colonnes avec « RAS », comme le fait le modèle papier : le gabarit a
 * douze cases, et une case vide se lirait « rien à signaler » sans qu'on sache si quelqu'un a regardé.
 * Aucune case n'est supprimée quand les dangers dépassent douze lignes — le gabarit s'allonge, la page
 * aussi (et le PDF continue sur une seconde page plutôt que de couper un danger).
 */
export function padRAS(cells: string[], cols = 3): string[] {
  const out = cells.filter(c => String(c).trim()).slice();
  while (out.length % cols) out.push("RAS");
  return out.length ? out : ["RAS", "RAS", "RAS"];
}

/**
 * Les six blocs que l'opérateur lit au poste : risques, consignes générales / particulières, EPI,
 * secours, produits. Le moteur ne fait que ranger ce qui a été prouvé ailleurs dans cette grammaire ;
 * les cases vides restent « RAS » (le modèle ne laisse jamais une case vide, un vide se lit « rien à
 * signaler ») et les données absentes de la base sont dites dans `warnings`.
 */
function buildPoste(
  risks: { key: string; fr: string; level: RiskLevel; origin: string; evidences?: { page: number; line: string }[] }[],
  ppe: { item: string; standard: string }[],
  prevention: { text: string; origin: string; for_risk: string }[],
  declared: string[],
  machine: Record<string, any>,
  extras: FicheExtras | undefined,
  warnings: string[],
  critical: ManualEvidence[] = [],
): FichePoste {
  const byKey = new Map<string, { hazards: string[] }>();
  for (const r of RISK_FAMILIES) byKey.set(r.key, { hazards: r.hazards ?? [] });
  const hazards: string[] = [];
  /** Un pictogramme par case de danger — même index que `hazards`, `null` quand aucun signe n'existe. */
  const hazardSigns: (WarnSignKey | null)[] = [];
  for (const r of risks) {
    for (const h of byKey.get(r.key)?.hazards ?? []) {
      if (!hazards.includes(h)) {
        hazards.push(h);
        // le manuel a peut-être cité lui-même le code ISO : ses lignes passent avant notre table
        hazardSigns.push(warnSignFor(r.key, h, (r.evidences ?? []).map(e => e.line).join(" ")));
      }
    }
  }

  const ppeCells: FichePoste["ppeCells"] = [];
  // On the workstation page, only suggest PPE explicitly supported by an actionable
  // manual excerpt. The risk-family library alone does not establish an obligation or a standard.
  const manualPpe: { key: string; re: RegExp }[] = [
    { key: "goggles", re: /lunettes de protection|protection (?:pour|des) les yeux|protection des yeux|protection pour les yeux|eye protection|safety glasses/i },
    { key: "ear_protection", re: /protection(?:s)? auditiv|casque anti.bruit|hearing protection|ear protection/i },
  ];
  for (const candidate of manualPpe) {
    const supported = critical.some(c => candidate.re.test(c.line) && !/(?:ne pas|ne jamais|do not|never)\s+(?:porter|portez|wear)/i.test(c.line));
    if (!supported) continue;
    const entry = MACHINE_PPE[candidate.key];
    ppeCells.push({ label: entry.short, sign: entry.sign, standard: "" });
  }
  warnings.push("Les EPI imprimés sont des propositions repérées dans le manuel ; compléter et confirmer les EPI et leurs normes selon l'évaluation du poste.");
  while (ppeCells.length % 3) ppeCells.push({ label: "RAS", sign: null, standard: "" });
  if (!ppeCells.length) ppeCells.push({ label: "RAS", sign: null, standard: "" }, { label: "RAS", sign: null, standard: "" }, { label: "RAS", sign: null, standard: "" });

  // Manufacturer excerpts carry page provenance, before suggested library measures.
  const citations = critical.map(c => ({ text: `${c.line} (manuel p. ${c.page})`, origin: "manuel", for_risk: `manuel p. ${c.page}` }));
  const rangees = citations.concat(prevention.filter(p => p.origin !== "ia"), prevention.filter(p => p.origin === "ia"));
  const particulieres = rangees.slice(0, 12).map(p => ({ text: clip(p.text, 190), origin: p.origin, for_risk: p.for_risk }));
  // La page au poste tient sur une feuille ; la coupe se dit, elle ne se cache pas — un opérateur qui
  // devine qu'il manque des mesures ne peut pas savoir lesquelles.
  if (rangees.length > 12) {
    warnings.push(`la fiche au poste ne retient que douze consignes particulières sur ${rangees.length} : les autres restent sur la fiche de sécurité complète`);
  }

  const emergency = extras?.emergency ?? null;
  if (!emergency) {
    warnings.push("aucun numéro d’urgence enregistré pour cette plante (site_settings) : ce sont les valeurs du modèle LEONI qui s’impriment, à vérifier avant d’afficher la fiche au poste");
  }
  // les quatre mêmes numéros, dans le même ordre que la fiche de poste chimique : la plante ne peut
  // plus afficher deux contacts différents selon qu'on lit l'un ou l'autre document
  const contacts = emergencyPairs(emergency ?? {}).map(p => ({ key: p.key, label: p.label, value: p.value }));

  // « Marque type » et « Description de poste » du gabarit : le dossier machine porte maintenant la
  // description du poste pour elle-même (`poste_description`), à côté du constructeur, du modèle et des
  // notes. Trois sources dans l'ordre : la case du dossier, la note, la fiche de poste jointe. Aucune des
  // trois ? la ligne reste vide et le manquement est écrit, pas masqué par un remplissage.
  const marque = [machine.manufacturer, machine.model].map(v => String(v ?? "").trim()).filter(Boolean).join(" · ");
  const notes = String(machine.notes ?? "").trim();
  // deux sources possibles, dans l'ordre : la note du dossier, sinon le document de poste joint.
  // La longueur est bornée par la place que le gabarat laisse devant la machine — une page A4 unique,
  // sinon. Le texte intégral reste dans la fiche ; la coupure est annoncée, jamais muette.
  const descBrute = String(machine.poste_description ?? "").trim();
  const descLongue = descBrute || notes || String(extras?.jobSheet?.title ?? "").trim();
  const description = clip(descLongue, 112);
  const descriptionSource = descBrute ? "case « Description de poste » du dossier machine"
    : notes ? "notes du dossier machine" : extras?.jobSheet ? `document « ${extras.jobSheet.file_name} » joint au dossier` : "";
  if (!description) {
    warnings.push("aucune description de poste au dossier (ni case du dossier, ni note, ni fiche de poste jointe) : la ligne « Description de poste » de la page au poste est à compléter avant affichage");
  } else if (description !== descLongue) {
    warnings.push("description du poste raccourcie à 112 caractères pour tenir sur la page au poste : la phrase intégrale reste dans la fiche de sécurité et au dossier");
  }
  if (!notes && extras?.jobSheet) {
    warnings.push("description du poste reprise du titre du document joint, sans relecture sur place : à reformuler avec l'opérateur et le responsable de ligne avant affichage");
  }
  const emplacement = posteEmplacement(machine, extras);

  // Le dossier enrichi voyage avec la fiche : la page imprimée reprint ce qui a été validé, pas ce que
  // le registre est devenu depuis. Une case vide reste vide — la page la marque « non relevée ».
  const plaque: Record<string, string> = {};
  for (const k of ["poste_description", "products_handled", "required_quals", "purge_note",
    "rated_voltage", "rated_pressure", "rated_power", "noise_level", "machine_mass"] as const) {
    plaque[k] = String(machine[k] ?? "").trim();
  }

  const produits = (extras?.products ?? []).slice(0, 6);
  const chimique = risks.some(r => r.key === "substance");
  // ce que le dossier déclare comme produit du poste, mais sans ligne d'inventaire à cet emplacement, se
  // dit : la case risque chimique reste branchée sur les FDS, et un nom saisi ici n'en crée aucune
  const decl = plaque.products_handled;
  const produitsNote = produits.length
    ? "produits explicitement déclarés sur la machine : vérifier leurs FDS et valider au poste"
    : decl
      ? `le dossier déclare ${decl} au poste, mais aucun produit n’est rattaché à l’emplacement de la machine : rattachez-le à l’inventaire pour que sa FDS porte la case${chimique ? "" : " (le manuel, lui, ne cite pas de risque chimique)"}`
      : chimique
        ? "le manuel mentionne un risque lié aux substances mais aucun produit n’est rattaché à l’emplacement de la machine : à déclarer au poste (FDS à joindre)"
        : "RAS — aucun produit rattaché à l’emplacement de la machine";

  const reperes: string[] = [];
  for (const k of declared) {
    const fn = SAFETY_FUNCTIONS.find(f => f.key === k);
    if (fn && !reperes.includes(fn.fr)) reperes.push(fn.fr);
  }
  if (machine.position) reperes.push(`Emplacement : ${clip(String(machine.position), 70)}`);
  if (!extras?.photo) reperes.push("photo non jointe au dossier : annoter les repères sur la photo du poste");
  // Les deux repères d'annexe ne vont pas dans le pied de page : la page au poste les imprime sous la
  // photo, là où l'annexe les dessine. Le générateur ne fait que les recopier depuis le dossier.
  const stopAt = String(extras?.stopButtonAt ?? "").trim();
  const startAt = String(extras?.startButtonAt ?? "").trim();

  // le gabarit papier compte douze cases : on bourre jusqu'à douze, jamais en dessous, jamais au-dessus
  const hazardCells = padRAS(hazards);
  const signCells: (WarnSignKey | null)[] = hazardSigns.slice(0, hazardCells.length);
  while (signCells.length < hazardCells.length) signCells.push(null);
  while (hazardCells.length < 12) { hazardCells.push("RAS"); signCells.push(null); }

  return {
    hazards: hazardCells,
    /** Les pictogrammes de la grille, dans le même ordre que `hazards` (null = case sans signe). */
    hazard_signs: signCells,
    ppeCells,
    generales: GENERAL_CONSIGNES.map(g2 => ({ text: g2.text, source: g2.source })),
    particulieres,
    secours: {
      actions: SECOURS_ACTIONS.map(a => ({ text: a.text, source: a.source })),
      contacts,
      source: extras?.emergencySource ?? "modèle LEONI (aucune ligne site_settings pour cette plante)",
    },
    produits,
    chemical_fingerprint: extras?.chemicalFingerprint,
    produitsNote,
    ...plaque,
    marque,
    description,
    descriptionSource,
    emplacement,
    photo: extras?.photo ?? null,
    stop_button_at: stopAt, start_button_at: startAt,
    reperes,
    classification: "#[Internal]",
  };
}

/* ---------------------------------------------------------------- la fiche */

export interface FicheInput {
  machine: Record<string, any>;
  manual: ManualReading;
  /** Le document lu (manuel), pour la mention de traçabilité. */
  manualDoc: { id: number; title: string; file_name: string };
  /** Réponse d'un fournisseur d'IA, optionnelle ; jamais une source de risque. */
  ai?: { answer: string; provider: string; model: string } | null;
  engine: string;
  /**
   * Données lues côté base, transmises au moteur (qui reste pur) : numéros d'urgence de la plante,
   * produits déclarés au même emplacement, photo jointe au dossier. Absentes, elles sont dites
   * comme non renseignées — jamais remplacées par une valeur inventée.
   */
  extras?: FicheExtras;
}

export interface FicheExtras {
  emergency?: Record<string, string> | null;
  /** « site_settings WTNMH » ou null quand la plante n'a pas de ligne enregistrée. */
  emergencySource?: string | null;
  products?: { name: string; ref: string; hazard: string; id?: number; pictograms?: string[]; source?: string; source_verified?: boolean }[];
  chemicalFingerprint?: string;
  /** `file_path` : le nom sur disque (résolu par `uploadFile`), `file_name` : le nom affiché. */
  photo?: { doc_id: number; file_name: string; file_path?: string; title: string } | null;
  /** La fiche de poste jointe au dossier, quand il y en a une — c'est elle qui décrit le poste. */
  jobSheet?: { title: string; file_name: string } | null;
  /** Libellé de la zone de stockage / îlot, résolu depuis `locations`. */
  locationLabel?: string | null;
  /** Les deux repères que l'annexe 5 annotie sur la photo : où sont l'arrêt d'urgence et la mise en marche. */
  stopButtonAt?: string | null;
  startButtonAt?: string | null;
}

export interface FicheRiskRow {
  key: string; fr: string; level: RiskLevel; origin: string; source: string;
  check: string; evidences: ManualEvidence[];
}

export interface FichePayload {
  status: "draft";
  engine: string;
  source_document_id: number;
  manual_pages: number;
  manual_chars: number;
  coverage: number;
  risks: FicheRiskRow[];
  prevention: { text: string; origin: "manuel" | "famille" | "ia"; for_risk: string }[];
  ppe: { item: string; standard: string; for_risk: string }[];
  loto: { step: number; action: string; source: string }[];
  critical: { point: string; page: number; quote: string }[];
  warnings: string[];
  /** Blocs de la fiche au poste, dans l'ordre du modèle « Annexe 5 — Fiche sécurité au poste de travail ». */
  poste: FichePoste;
}

export interface FichePoste {
  /** Cases de la grille « Risque / danger », complétées de « RAS » comme dans le modèle. */
  hazards: string[];
  hazard_signs?: (WarnSignKey | null)[];
  /** Cases de la grille EPI : libellé court, signe ISO 7010, norme ; « RAS » pour les cases vides. */
  ppeCells: { label: string; sign: string | null; standard: string }[];
  generales: { text: string; source: string }[];
  particulieres: { text: string; origin: string; for_risk: string }[];
  secours: { actions: { text: string; source: string }[]; contacts: { label: string; value: string }[]; source: string };
  produits: { name: string; ref: string; hazard: string; id?: number; pictograms?: string[]; source?: string; source_verified?: boolean }[];
  chemical_fingerprint?: string;
  produitsNote: string;
  /** Le dossier enrichi, recopié tel quel depuis le registre (une ligne par valeur, '' si non relevée). */
  poste_description?: string; products_handled?: string; required_quals?: string; purge_note?: string;
  rated_voltage?: string; rated_pressure?: string; rated_power?: string; noise_level?: string; machine_mass?: string;
  photo: { doc_id: number; file_name: string; file_path?: string; title: string } | null;
  /** Repères d'annexe 5 : emplacement des deux boutons, tels que saisis au registre ('' = à relever). */
  stop_button_at?: string; start_button_at?: string;
  /** « Marque type » du gabarit : constructeur et modèle du dossier, jointis. */
  marque?: string;
  /** « Description de poste » : note du dossier, ou à défaut le document de poste joint. */
  description?: string;
  /** D'où sort cette description — la page l'affiche sous la ligne, une origine vaut une preuve. */
  descriptionSource?: string;
  /** Plante · zone · position au sol, en une ligne. */
  emplacement?: string;
  reperes: string[];
  classification: string;
}

export function jsonArr(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String);
  try {
    const p = JSON.parse(String(v ?? "[]"));
    return Array.isArray(p) ? p.map(String) : [];
  } catch { return []; }
}

/** Construit la fiche de sécurité au poste à partir du manuel lu et du référentiel. */
export function buildFiche(input: FicheInput): FichePayload {
  const m = input.machine;
  const family = String(m.family ?? "autre");
  const hazardSources = jsonArr(m.hazard_sources);
  const declared = jsonArr(m.safety_functions).filter(k => k !== "none");
  const { risks, critical, coverage } = analyseManual(family, input.manual);
  const familyLabel = FAMILY_FR[family]?.label ?? "machine";

  const prevention: FichePayload["prevention"] = [];
  const ppe: FichePayload["ppe"] = [];
  const seenPpe = new Set<string>();
  const seenPrev = new Set<string>();
  for (const r of risks) {
    for (const p of r.prevention) {
      const k = p.toLowerCase();
      if (seenPrev.has(k)) continue;
      seenPrev.add(k);
      // These sentences come from the reference library, not from the quoted manual.
      prevention.push({ text: p, origin: "famille", for_risk: r.fr });
    }
    for (const it of r.ppe) {
      if (seenPpe.has(it.key)) continue;
      seenPpe.add(it.key);
      ppe.push({ item: it.label, standard: it.standard, for_risk: r.fr });
    }
  }
  if (hazardSources.length) {
    prevention.push({
      text: `Énergies et sources dangereuses déclarées sur la fiche machine : ${hazardSources.join(", ")} — les condamner toutes, pas seulement l'alimentation principale`,
      origin: "famille", for_risk: "Consignation",
    });
  }

  const warnings: string[] = ["Les mots-clés repèrent des passages candidats, pas des dangers ou des niveaux confirmés. Vérifiez chaque citation dans le manuel et évaluez le poste avant validation ; les consignes proposées proviennent du référentiel, non du manuel."];
  if (input.manual.scanned) {
    warnings.push("manuel sans couche texte exploitable (pages images) : analyse partielle, à refaire après OCR ou après saisie du texte");
  }
  if (input.manual.chars < 4000) {
    warnings.push(`manuel court (${input.manual.chars} caractères lus) : la couverture est forcément incomplète, comparez avec le document papier au poste`);
  }
  if (!risks.some(r => r.origin === "manuel")) {
    warnings.push("aucun danger retrouvé dans le texte du manuel : la fiche ne peut pas être validée en l'état, vérifiez que le bon document est joint");
  }
  const missing = risks.filter(r => r.origin === "famille").map(r => r.fr.split(" — ")[0]);
  if (missing.length) {
    warnings.push(`familles attendues pour une ${familyLabel.toLowerCase()} sans mot-clé détecté : ${missing.join(", ")} — absence de détection ne signifie pas absence du danger, à vérifier dans le manuel et sur place`);
  }
  if (!critical.length) warnings.push("aucun point critique de manipulation cité dans le manuel : à compléter par l'observation du poste");
  if (!declared.length) warnings.push("aucune fonction de sécurité déclarée sur la fiche machine (arrêts d'urgence, verrouillages, rideaux…) : à relever sur la machine avant de valider la fiche");
  if (coverage.percent < 60 && input.manual.chars >= 4000) {
    warnings.push(`mots-clés retrouvés pour ${coverage.percent} % des familles attendues : indicateur de repérage, pas mesure de couverture du manuel — comparer le document et le poste`);
  }

  const payload: FichePayload = {
    status: "draft",
    engine: input.engine,
    source_document_id: input.manualDoc.id,
    manual_pages: input.manual.pages,
    manual_chars: input.manual.chars,
    coverage: coverage.percent,
    risks: risks.map(r => ({
      key: r.key, fr: r.fr, level: r.level, origin: r.origin, source: r.source,
      check: r.check, evidences: r.evidences,
    })),
    prevention,
    ppe,
    loto: buildLoto(declared, input.manual, hazardSources),
    critical: critical.map(c => ({ point: clip(c.line, 200), page: c.page, quote: c.line })),
    warnings,
    poste: buildPoste(risks, ppe, prevention, declared, m, input.extras, warnings, critical),
  };

  if (input.ai?.answer) {
    const lines = aiLines(input.ai.answer);
    for (const line of lines) prevention.push({ text: `${line} (proposition IA — à valider)`, origin: "ia", for_risk: "Complément" });
    if (lines.length) {
      payload.warnings.push(`${lines.length} mesure(s) proposée(s) par ${input.ai.provider}${input.ai.model ? ` (${input.ai.model})` : ""} : résultat non reproductible, à vérifier ligne à ligne avant validation`);
      payload.engine = `${input.engine} + IA ${input.ai.provider}`;
    }
  }
  return payload;
}

/** Lignes exploitables d'une réponse d'IA : puces nettoyées, 12 maximum, 240 caractères. */
/**
 * Les réponses par lesquelles un modèle dit « je n'ai rien trouvé » ne sont pas des mesures :
 * la fiche d'un poste n'a rien à faire d'une consigne inventée par le formulaire.
 */
const AI_REFUSAL = [/^rien a\b/, /^aucun\b.*ajouter/, /^je ne\b/, /^il n.y a rien/, /^nothing to add/, /^no addition/, /^pas de compl/];

export function aiLines(answer: string): string[] {
  return String(answer ?? "")
    .split(/\r?\n/)
    .map(s => s.replace(/^[\s\-•*\d.)]+/, "").replace(/[*_`#>]/g, "").replace(/[.!?\s]+$/, "").trim())
    .filter(s => s.length >= 12 && s.length <= 240 && /[a-zà-öø-ÿ]/i.test(s))
    .filter(s => {
      const flat = s.toLowerCase().replace(/[^\p{L}\s]/gu, " ").replace(/\s+/g, " ").trim();
      return !AI_REFUSAL.some(re => re.test(flat));
    })
    .slice(0, 12);
}

/**
 * Ce que l'IA a le droit de lire : un extrait borné du manuel, plus ce que la plateforme sait déjà.
 * L'instruction est séparée du contexte parce que `ask()` envoie l'un comme question et l'autre
 * comme dossier — et parce que le dossier, lui, est journalisé.
 */
export function aiQuestion(
  machineTitle: string, family: string,
  risks: { fr: string; evidences: { page: number; line: string }[] }[],
  manual: ManualReading,
): { instruction: string; context: string[] } {
  const head = manual.lines.slice(0, 90).map(l => l.text).join("\n").slice(0, 5200);
  const known = risks.map(r => `- ${r.fr} : ${r.evidences[0]?.line ?? "non décrit dans le manuel"}`).join("\n");
  return {
    instruction: [
      "Au vu du seul extrait de manuel fourni, quelles mesures de prévention complémentaires ou",
      "prescriptions d'EPI faut-il ajouter à une fiche de sécurité au poste ? Une mesure par ligne,",
      "en français, sans reformuler celles déjà listées, sans inventer de danger absent de l'extrait.",
      "Si l'extrait ne permet rien de plus, réponds exactement : RIEN A AJOUTER.",
    ].join(" "),
    context: [
      `Contexte : ${machineTitle} (${FAMILY_FR[family]?.label ?? family}), ${manual.pages} page(s) de manuel analysées.`,
      "Dangers déjà relevés à partir du manuel :",
      known || "aucun",
      "Extrait du manuel du fournisseur :",
      head,
    ],
  };
}

/* ---------------------------------------------------------------- la checklist */

export type ChecklistSeverity = "bloquant" | "a_traiter" | "suivi";
export const SEVERITY_FR: Record<ChecklistSeverity, string> = {
  bloquant: "Arrêt immédiat si non conforme", a_traiter: "À traiter", suivi: "À suivre",
};

export interface ChecklistItem {
  id: string;
  group: string;
  item: string;
  /** Ce qu'il faut voir ou entendre pour cocher — la citation du manuel quand elle existe. */
  expected: string;
  /** Référence normative, ou page du manuel. */
  ref: string;
  cadence: string;
  severity: ChecklistSeverity;
  origin: "manuel" | "reglementaire" | "operationnel";
}

export const CHECKLIST_GROUPS = [
  "Prise de poste", "Avant démarrage", "Dispositifs de sécurité", "Pendant l'opération",
  "Fin de poste et consignation", "Vérifications réglementaires", "Points signalés par le manuel",
];

/**
 * Les points de contrôle découlent des dangers relevés dans le manuel (exigence du cahier des
 * charges), des contrôles opérationnels du référentiel (arrêts d'urgence, capteurs…) — retenus
 * seulement quand la fonction existe sur la machine — et des vérifications réglementaires de la
 * famille.
 */
/** Coupe proprement, sans casser un mot ni laisser une phrase sans fin. */
/**
 * La ligne « Emplacement » de la page au poste : plante · sous-site · zone de process · position au
 * sol. Un seul endroit la calcule — la génération de la fiche et son impression — sinon les deux
 * textes divergent pour de mauvaises raisons et la provenance s'affiche pour rien. La position reste
 * visible quand le classement existe : c'est elle qu'on lit sur le terrain, la zone ne la remplace pas.
 */
export function posteEmplacement(machine: any, extras?: { locationLabel?: string | null }): string {
  const position = clip(String(machine?.position ?? "").trim(), 42);
  const sousSite = String(machine?.subsite_name ?? machine?.subsite_label ?? "").trim()
    || String(extras?.locationLabel ?? machine?.location_label ?? machine?.location_name ?? "").trim();
  const zone = String(machine?.zone_name ?? machine?.zone_label ?? "").trim();
  const parts: string[] = [];
  for (const p of [String(machine?.site_code ?? "").trim(), sousSite, zone, position]) {
    if (p && !parts.includes(p)) parts.push(p);
  }
  return parts.join(" · ");
}

export function clip(s: string, max: number): string {
  const t = String(s ?? "").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > max - 40 ? cut.slice(0, sp) : cut).replace(/[,;:\s]+$/, "")}…`;
}
