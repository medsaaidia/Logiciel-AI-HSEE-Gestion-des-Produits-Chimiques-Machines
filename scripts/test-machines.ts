/**
 * Module 1 — suite de contrôle du parc machines, des documents générés et de leurs exports.
 * `npm run test:machines`
 *
 * Le référentiel et le générateur sont testés sans serveur (sections A et B) : ce sont des
 * fonctions pures, et c'est là que se joue la traçabilité d'une ligne de fiche. Les sections C et
 * D exigent le serveur tournant (`npm run build && npm start`) : elles créent une machine de test
 * nommée `ZZ-TEST`, la téléversent, génèrent, exportent, valident, puis la suppriment — la suite
 * ne laisse aucune ligne fausse en base, seulement les lignes d'audit, qui doivent rester.
 *
 * A. référentiel : cohérence des dictionnaires et propreté typographique du texte français
 * B. générateur : déterminisme, preuve citée, refus d'inventer, origine IA marquée
 * C. exports : classeur et PDF relus après écriture, avec le compte de lignes de la base
 * D. API : périmètre plante, rôles, erreurs métier en français, et nettoyage complet
 *
 * `npm run test:machines:offline` ne garde que A et B (aucun serveur requis, aucune écriture en base).
 */
import fs from "fs";
import zlib from "node:zlib";
import os from "os";
import path from "path";
import Database from "better-sqlite3";
import ExcelJS from "exceljs";
import { findLeoniLogo } from "../src/lib/leoni-mark";
import { PDFDocument } from "pdf-lib";
import {
  CRITICALITY_FR, DOC_KIND_FR, FAMILY_FR, GENERAL_CONSIGNES, LOTO_STEPS, MACHINE_CRITICALITY, MACHINE_DOC_KINDS,
  MACHINE_FAMILIES, MACHINE_PPE, MACHINE_STATUSES, OPERATIONAL_CHECKS, REGULATORY_CHECKS,
  RISK_FAMILIES, SAFETY_FUNCTIONS, SECOURS_ACTIONS, STATUS_FR, normalizeCriticality, normalizeDocKind,
  normalizeFamily, normalizeStatus, validateMachine,
} from "../src/lib/machines";
import {
  CHECKLIST_GROUPS, LEVEL_FR, SEVERITY_FR, aiLines, analyseManual, buildFiche,
  clip, expectedRiskKeys, padRAS, readManual,
} from "../src/lib/machine-gen";
import { PPE_SIGN_LABELS } from "../src/lib/iso-7010";
import { AREA_KIND_FR } from "../src/lib/machine-areas-labels";
import { RISK_WARN_SIGNS, WARN_SIGN_LABELS, WARN_SIGNS, type WarnSignKey } from "../src/lib/iso-7010-warn";
import { citedWarnCode, warnSignFor } from "../src/lib/warn-signs";
import { DEFAULT_LANG, SCREEN_EN, UI, UI_LANGS, isLang, pair, pickLang, screenLabel, t } from "../src/lib/ui-lang";

const BASE = process.env.HSEE_BASE ?? "http://127.0.0.1:3000";
const ROOT = path.resolve(__dirname, "..");
const DB = path.join(ROOT, "data", "hsee.db");
const MARK = "ZZ-TEST";
/** les emplacements créés par la recette, à retirer à la fin pour que la base revienne à son état */
let zzAreas: number[] = [];

const xlsx = (wb: ExcelJS.Workbook, bytes: Uint8Array) => wb.xlsx.load(bytes as any);

let fails = 0;
let pass = 0;
function check(cond: boolean, label: string, extra = "") {
  if (cond) { pass++; console.log(`  PASS  ${label}${extra ? `   ${extra}` : ""}`); }
  else { fails++; console.log(`  FAIL  ${label}${extra ? `   ${extra}` : ""}`); }
}

/* ------------------------------------------------------------------ le manuel de test */

/** Toutes les valeurs textuelles d'une feuille, plates, pour chercher dedans. */
function flat2(ws: ExcelJS.Worksheet): string {
  const vals: string[] = [];
  ws.eachRow(r => r.eachCell(c => vals.push(String(c.value ?? ""))));
  return vals.join(" ");
}

/** Les PDF du commerce sortent souvent des capitales sans accents : la comparaison se fait normalisée. */
const deaccent = (t: string) =>
  t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

const MANUAL = [
  "MANUEL D'UTILISATION - PRESSE HYDRAULIQUE PH-40 - REVUE 2",
  "1. CONSIGNES GENERALES",
  "Ce manuel s'adresse au personnel autorise seulement, forme a la machine.",
  "NE PAS introduire la main dans la zone de travail pendant le cycle.",
  "Le carter de protection doit etre en place et verrouille avant tout demarrage.",
  "2. SECURITE ELECTRIQUE",
  "Tension d'alimentation 400 V. Mise a la terre obligatoire.",
  "Ne jamais ouvrir l'armoire electrique sous tension.",
  "Debrancher et condamner par cadenas avant toute intervention.",
  "Verification d'absence de tension obligatoire aux bornes de l'armoire.",
  "3. ENERGIES RESIDUELLES",
  "Pression hydraulique de service 210 bar. Purger le circuit et attendre la chute de pression.",
  "Le verrouillage mecanique du belier est obligatoire avant acces sous le pont.",
  "4. BRUIT ET VIBRATIONS",
  "Niveau de pression acoustique mesure 87 dB(A). Port du casque anti-bruit obligatoire.",
  "5. MANUTENTION",
  "Utiliser une aide a la manutention pour les moules de plus de 25 kg.",
  "Risque d'ecrasement sous la partie soulevee : caler le belier avant tout acces.",
  "Ne jamais se placer sous une charge suspendue.",
  "6. POINTS CRITIQUES",
  "Attention : ne pas porter de gants pres des organes en rotation.",
  "Retirer bijoux et vetements amples, attacher les cheveux.",
  "Interdiction de debrancher les dispositifs de securite.",
  "Uniquement une commande bimanuelle sur les boutons de cycle.",
  "AVERTISSEMENT : un redemarrage intempestif est possible apres une coupure de courant.",
  "7. ENTRETIEN",
  "Verifier l'etat des flexibles hydrauliques : une fuite impose l'arret immediat de la presse.",
].join("\n");
const MANUAL_NORM = MANUAL.split("\n").map(deaccent);

async function manualFixture() {
  return readManual(Buffer.from(MANUAL, "utf8"), "text/plain");
}

const TEST_MACHINE = {
  name: `${MARK} — presse hydraulique de test`, family: "presses", status: "active", criticality: "safety_critical",
  position: "nef 1, ligne A", manufacturer: "HYDROTEST", model: "PH-40", serial_number: "ZZ-0001",
  year_installed: 2019, safety_functions: ["e-stop", "two_hand", "guard"],
  hazard_sources: ["électrique BT", "hydraulique sous pression", "gravité (masse suspendue)"],
};

/* ------------------------------------------------------------------ A. référentiel */

function sectionA() {
  console.log("\n── A · le référentiel du module 1 est cohérent ──");
  const ascii = MACHINE_FAMILIES.filter(f => f !== normalizeFamily(f));
  check(ascii.length === 0, "chaque famille de machine survit à sa normalisation", ascii.join(",") || "14 familles");
  const noLabel = MACHINE_FAMILIES.filter(f => !FAMILY_FR[f]?.label);
  check(noLabel.length === 0, "chaque famille a un libellé français", noLabel.join(",") || "");
  const noReg = MACHINE_FAMILIES.filter(f => !(REGULATORY_CHECKS[f] ?? []).length);
  check(noReg.length === 0, "chaque famille a au moins un item de vérification réglementaire", noReg.join(",") || "");
  const badReg = Object.values(REGULATORY_CHECKS).flat().filter(r => !r.source || !r.cadence || r.label.length < 12);
  check(badReg.length === 0, "chaque item réglementaire porte sa source et sa périodicité", `${Object.values(REGULATORY_CHECKS).flat().length} items`);
  check(MACHINE_STATUSES.every(s => STATUS_FR[s]) && MACHINE_CRITICALITY.every(c => CRITICALITY_FR[c]),
    "états et criticités ont tous un libellé");
  check(MACHINE_DOC_KINDS.every(k => DOC_KIND_FR[k]?.ext?.length), "chaque type de document connaît ses extensions", `${MACHINE_DOC_KINDS.length} types`);
  check(MACHINE_DOC_KINDS.filter(k => DOC_KIND_FR[k].analysable).length === 4,
    "quatre types de documents seulement sont analysables (manuel, fiche de poste, notice, gamme)",
    MACHINE_DOC_KINDS.filter(k => DOC_KIND_FR[k].analysable).join(", "));

  const ppeMissing = [...new Set(RISK_FAMILIES.flatMap(r => r.ppe))].filter(k => !MACHINE_PPE[k]);
  check(ppeMissing.length === 0, "chaque EPI référencé par un danger a sa norme dans le dictionnaire", ppeMissing.join(",") || `${Object.keys(MACHINE_PPE).length} EPI`);
  const thin = RISK_FAMILIES.filter(r => r.keys.length < 4 || r.prevention.length < 3 || !r.check || !r.source);
  check(thin.length === 0, "chaque famille de risques a ses clés de détection, sa prévention, son contrôle et sa source", thin.map(r => r.key).join(",") || `${RISK_FAMILIES.length} familles`);
  const fns: Set<string> = new Set(SAFETY_FUNCTIONS.map(f => f.key));
  check(OPERATIONAL_CHECKS.every(c => !c.needs || fns.has(c.needs)), "chaque contrôle opérationnel conditionné cite une fonction de sécurité connue");
  const regNeeds = Object.values(REGULATORY_CHECKS).flat().filter(r => r.needs && !fns.has(r.needs));
  check(regNeeds.length === 0, "un item réglementaire conditionné cite une fonction de sécurité connue");
  check(LOTO_STEPS.length >= 8 && LOTO_STEPS.every(s => s.source), "la séquence de consignation est complète et sourcée", `${LOTO_STEPS.length} étapes`);
  // une source est une norme (EN 166, EN ISO 12100, IEC 60204-1, directive CE) ou une procédure interne nommée
  const norm = /^(EN(\s+\d|\s*ISO)|ISO|IEC|NF|Directive|Règlement|code du travail|exigence|consignes|procédure|gamme|manuel)/i;
  const unsourced = [
    ...RISK_FAMILIES.map(r => r.source),
    ...OPERATIONAL_CHECKS.map(c => c.source),
    ...Object.values(REGULATORY_CHECKS).flat().map(r => r.source),
    ...LOTO_STEPS.map(s => s.source),
    ...Object.values(MACHINE_PPE).map(p => p.standard),
  ].filter(s => !norm.test(String(s).trim()));
  check(unsourced.length === 0, "toute ligne générée s'appuie sur une source normative ou une procédure nommée", unsourced.slice(0, 2).join(" | ") || "");

  // propreté du texte français : les fautes de collage partent directement sur les fiches imprimées
  const prose: [string, string][] = [
    ...RISK_FAMILIES.flatMap(r => r.prevention.map(p => [r.key, p] as [string, string])),
    ...RISK_FAMILIES.map(r => [r.key, r.check] as [string, string]),
    ...RISK_FAMILIES.map(r => [r.key, r.fr] as [string, string]),
    ...OPERATIONAL_CHECKS.map(c => ["op", c.label] as [string, string]),
    ...LOTO_STEPS.map(s => ["loto", s.label] as [string, string]),
    ...Object.values(MACHINE_PPE).map(p => ["ppe", p.label] as [string, string]),
    ...MACHINE_FAMILIES.map(f => ["fam", FAMILY_FR[f].label] as [string, string]),
    ...Object.values(REGULATORY_CHECKS).flat().map(r => ["reg", r.label] as [string, string]),
    ...RISK_FAMILIES.flatMap(r => (r.hazards ?? []).map(h => [r.key, h] as [string, string])),
    ...Object.values(MACHINE_PPE).map(p => ["ppe-court", p.short] as [string, string]),
    ...GENERAL_CONSIGNES.map(g => ["consigne", g.text] as [string, string]),
    ...GENERAL_CONSIGNES.map(g => ["consigne-src", g.source] as [string, string]),
    ...SECOURS_ACTIONS.map(a => ["secours", a.text] as [string, string]),
  ];
  const cjk = prose.filter(([, t]) => /[\u3000-\u9fff\u00ad\u200b]/.test(t));
  check(cjk.length === 0, "aucun idéogramme, trait d'union soft ni espace zero-width dans le texte des fiches", cjk.map(c => c[0]).join(",") || `${prose.length} lignes contrôlées`);
  // un token de plus de 20 lettres = deux mots collés ; le trait d'union est un séparateur, pas une lettre
  const glued = prose.filter(([, t]) => t.split(/[\s\u00a0]+/).some(w => w.replace(/[-/()«».:,;]/g, "").length > 20));
  check(glued.length === 0, "aucun mot collé (chaîne de plus de 20 lettres sans espace)", glued.map(g => g[0]).join(",") || "");
  const defects = ["travailmachine", "ouque", "levure", "bidaké", "procès-veral", "à traiterait", "bidextile", " de acces", "Isolement sectionnable"];
  const hit = prose.filter(([, t]) => defects.some(d => t.includes(d)));
  check(hit.length === 0, "les défauts de rédaction corrigés ne reviennent pas", hit.map(h => `${h[0]}:${h[1].slice(0, 30)}`).join(" | ") || "");
  const spacing = prose.filter(([, t]) => / {2,}|^\s|\s$|\s,|,\S|;\S|\S;\s{2,}/.test(t));
  check(spacing.length === 0, "ponctuation et espaces propres dans tout le corpus", spacing.map(s => s[0]).join(",") || "");
  const claiming = prose.filter(([, t]) => /\bplateforme certifie|certifi[ée]e par la plateforme|\bconforme\b/.test(t));
  check(claiming.length === 0, "le référentiel ne déclare jamais un équipement conforme ou certifié");

  // les cases de la fiche au poste : une case = un danger, et un pictogramme ISO 7010 connu par EPI
  const cells = RISK_FAMILIES.flatMap(r => (r.hazards ?? []).map(h => ({ fam: r.key, h })));
  check(cells.length >= 20 && cells.every(c => !c.h.includes(" / ") && c.h.length <= 36),
    "une case de la grille au poste nomme un seul danger, en assez peu de caractères pour tenir dans la case",
    `${cells.length} cases · la plus longue ${Math.max(...cells.map(c => c.h.length))} caractères`);
  check(RISK_FAMILIES.every(r => Array.isArray(r.hazards) && r.hazards.length >= 1),
    "chaque famille de risques fournit ses cases de grille");
  const signs = Object.keys(PPE_SIGN_LABELS);
  check(Object.values(MACHINE_PPE).every(p => p.sign && signs.includes(p.sign) && p.short.length <= 24),
    "chaque EPI a son pictogramme ISO 7010 de la plateforme et un libellé court pour la vignette",
    Object.values(MACHINE_PPE).map(p => `${p.short}→${p.sign}`).join(", "));
  check(GENERAL_CONSIGNES.length >= 5 && GENERAL_CONSIGNES.every(g => norm.test(g.source.trim())),
    "les consignes générales de la fiche au poste sont chacune sourcées", `${GENERAL_CONSIGNES.length} consignes`);
  check(SECOURS_ACTIONS.length >= 4 && SECOURS_ACTIONS[0].text.includes("URGENCE"),
    "le bloc secours commence par l'arrêt d'urgence, comme sur le modèle papier", SECOURS_ACTIONS[0].text.slice(0, 46));
  // le bourrage de cases : trois par ligne, jamais de coupe, une grille vide reste une grille de trois RAS
  check(padRAS(["Coupure", "Pincement"]).length === 3 && padRAS(["Coupure", "Pincement"])[2] === "RAS",
    "les cases vides de la grille se comblent de RAS par rangée de trois");
  check(padRAS(Array.from({ length: 17 }, (_, i) => `danger ${i + 1}`)).length === 18,
    "une grille longue n'est jamais tronquée à douze cases : elle s'allonge");
  check(padRAS([]).join() === "RAS,RAS,RAS" && padRAS(["", "  ", "Rien"]).length === 3,
    "les blanc et vide ne deviennent pas des dangers fantômes", padRAS(["", "  ", "Rien"]).join("|"));
}

/* ------------------------------------------------------------------ B. générateur */

async function sectionB() {
  console.log("\n── B · le générateur cite le manuel et n'invente rien ──");
  const reading = await manualFixture();
  check(reading.lines.length === MANUAL.split("\n").length && reading.chars > 1000 && !reading.scanned,
    "un manuel texte se lit ligne par ligne, avec son nombre de caractères", `${reading.lines.length} lignes`);

  const first = analyseManual("presses", reading);
  const again = analyseManual("presses", reading);
  check(JSON.stringify(first) === JSON.stringify(again), "deux analyses du même manuel donnent le même résultat (déterminisme)");

  const byKey = new Map(first.risks.map(r => [r.key, r]));
  check(byKey.has("mechanical") && byKey.has("electrical") && byKey.has("stored_energy"),
    "les dangers décrits par le manuel sont retenus (mécanique, électrique, énergies résiduelles)");
  const quotes = first.risks.flatMap(r => r.evidences.map(e => e.line));
  check(quotes.length > 0 && quotes.every(q => MANUAL_NORM.includes(deaccent(q))),
    "chaque preuve est une ligne recopiée du manuel, pas une reformulation", `${quotes.length} citations`);
  check(first.risks.every(r => r.origin !== "famille" || r.evidences.length === 0),
    "un danger marqué « à confirmer » n'a aucune preuve, et inversement");
  check(first.risks.every(r => r.origin === "manuel" || r.level === "a_confirmer"),
    "un danger attendu mais non décrit ressort « à confirmer », jamais « élevé »");
  const expected = expectedRiskKeys("presses");
  check(first.coverage.percent === Math.round(expected.filter(k => byKey.get(k)?.origin === "manuel").length / expected.length * 100),
    "la couverture est le pourcentage des dangers attendus réellement décrits", `${first.coverage.percent} %`);
  check(!byKey.has("lifting") || first.risks.find(r => r.key === "lifting")!.evidences.length > 0,
    "un danger non attendu n'entre dans la fiche que s'il est écrit dans le manuel");
  check(first.critical.every(c => MANUAL_NORM.includes(deaccent(c.line)) && c.page >= 1),
    "les points critiques sont des citations du manuel, avec leur page", `${first.critical.length} points`);
  check(first.critical.length <= 14 && first.critical.length >= 5,
    "les points critiques sont retenus sans inonder la fiche", `${first.critical.length}`);

  const machine = { family: "presses", safety_functions: JSON.stringify(TEST_MACHINE.safety_functions), hazard_sources: JSON.stringify(TEST_MACHINE.hazard_sources) };
  const fiche = buildFiche({
    machine: machine as any, manual: reading,
    manualDoc: { id: 1, title: "Manuel PH-40 revue 2", file_name: "manuel.pdf" },
    engine: "analyse déterministe du manuel (règles de la plateforme)",
  });
  check(JSON.stringify(fiche) === JSON.stringify(buildFiche({
    machine: machine as any, manual: reading,
    manualDoc: { id: 1, title: "Manuel PH-40 revue 2", file_name: "manuel.pdf" },
    engine: "analyse déterministe du manuel (règles de la plateforme)",
  })), "la fiche générée est identique d'une exécution à l'autre");
  check(fiche.status === "draft", "une fiche générée est un brouillon : elle ne se valide pas elle-même");
  check(fiche.engine.includes("déterministe") && fiche.source_document_id === 1,
    "la fiche dit qui l'a produite et depuis quel document");
  check(fiche.prevention.length >= fiche.risks.length,
    " chaque danger retenu apporte au moins une mesure de prévention", `${fiche.prevention.length} mesures`);
  check(fiche.prevention.every(p => p.origin === "manuel" || p.origin === "famille" || p.origin === "ia"),
    "toute mesure porte une origine parmi manuel / référentiel / IA");
  check(fiche.ppe.every(p => p.standard.length > 4 && p.item.length > 4),
    "chaque EPI de la fiche porte un libellé et sa norme");
  check(fiche.loto.length >= 8 && fiche.loto.every(s => s.source),
    "la séquence de consignation est numérotée et sourcée", `${fiche.loto.length} étapes`);
  check(fiche.loto.some(s => s.action.includes("électrique BT")),
    "les énergies déclarées sur la machine sont rappelées dans la séquence de condamnation");
  check(clip("a ".repeat(60), 40).length <= 41, "une citation coupée reste dans la longueur annoncée");
  check(fiche.warnings.some(w => w.includes("manuel court")),
    "un manuel trop court est signalé sur la fiche, pas caché", fiche.warnings.length ? "" : "aucun avertissement");

  // un manuel muet : le moteur doit le dire, pas inventer
  const empty = await readManual(Buffer.from("MANUEL\nPage de garde uniquement.\n", "utf8"), "text/plain");
  const ficheVide = buildFiche({ machine: machine as any, manual: empty, manualDoc: { id: 2, title: "manuel", file_name: "x.pdf" }, engine: "règles" });
  check(ficheVide.risks.every(r => r.origin === "famille"),
    "sans description dans le manuel, aucun danger n'est présenté comme prouvé");
  check(ficheVide.warnings.some(w => w.includes("aucun danger retrouvé")),
    "la fiche produite sur un manuel muet porte l'avertissement qui interdit de la valider");

  // IA : complément marqué, jamais risque
  const withAi = buildFiche({
    machine: machine as any, manual: reading, manualDoc: { id: 1, title: "Manuel", file_name: "manuel.pdf" },
    engine: "règles", ai: { answer: "- prévoir un couvre-avant-bras au chargement des moules\nRIEN A AJOUTER\n", provider: "Azure OpenAI", model: "gpt-4o" },
  });
  check(aiLines("- prévoir un couvre-avant-bras\nRIEN A AJOUTER\nzz").length === 1,
    "les lignes vides ou de refus de l'IA ne deviennent pas des mesures");
  const ia = withAi.prevention.filter(p => p.origin === "ia");
  check(ia.length === 1 && ia[0].text.includes("(proposition IA — à valider)"),
    "une mesure proposée par l'IA est marquée comme telle dans la fiche");
  check(withAi.status === "draft" && withAi.engine.includes("IA") && withAi.engine.includes("Azure OpenAI")
    && withAi.warnings.some(w => w.includes("non reproductible")),
    "l'IA reste un brouillon, mais elle est annoncée dans le moteur et signalée comme non reproductible", withAi.engine);
  check(!withAi.prevention.some(p => /rien a/i.test(p.text)) && withAi.prevention.length === fiche.prevention.length + 1,
    "la phrase de refus du modèle ne devient pas une consigne de poste");
  check(aiLines(Array.from({ length: 30 }, (_, i) => `- mesure de prévention numéro ${i}`).join("\n")).length === 12,
    "la réponse d'IA est bornée à douze lignes, quelle que soit sa longueur");

  // la checklist n'est plus un document généré : ce que l'on contrôle, c'est le retrait lui-même
  const dbSrc = fs.readFileSync(path.join(ROOT, "src/lib/machines-db.ts"), "utf8");
  const genSrc = fs.readFileSync(path.join(ROOT, "src/lib/machine-gen.ts"), "utf8");
  const expSrc = fs.readFileSync(path.join(ROOT, "src/lib/machine-export.ts"), "utf8");
  check(!/INSERT INTO machine_checklists/.test(dbSrc) && !/buildChecklist\(/.test(dbSrc),
    "la génération n'écrit plus de checklist : la table reste l'historique, elle ne se remplit plus");
  check(!/export function buildChecklist/.test(genSrc),
    "le générateur de checklist a quitté le dépôt : un format de moins à faire coïncider avec le papier");
  check(!/export async function buildFichePdf|export async function buildFicheWorkbook/.test(expSrc),
    "les deux formats de la fiche d'analyse sont sortis du dépôt, la page au poste reste seule document machine");
  check(/machine_checklists/.test(fs.readFileSync(path.join(ROOT, "src/lib/db.ts"), "utf8")),
    "et la table est conservée : rien de ce qui a été validé avant n'est effacé");
  // le dictionnaire des points de contrôle reste déclaré : les lignes `machine_checklists` déjà en base
  // doivent continuer de se relire avec les mêmes groupes et les mêmes niveaux, même si rien de nouveau
  // ne s'y écrit — retirer le générateur ne retire pas le droit de lire l'historique
  check(CHECKLIST_GROUPS.includes("Points signalés par le manuel") && Object.keys(SEVERITY_FR).length === 3,
    "groupes et niveaux de la checklist restent définis : l'historique se relit, le référentiel ne part pas avec le générateur",
    `${CHECKLIST_GROUPS.length} groupes · ${Object.keys(SEVERITY_FR).length} niveaux`);
  check(LEVEL_FR.fort === "Élevé" && Object.keys(SEVERITY_FR).length === 3, "les libellés de niveau et d'action sont complets");

  // la fiche au poste, format annexe : ce que la page imprimée devra contenir
  const poste = fiche.poste;
  check(poste.hazards.length >= 12 && poste.hazards.length % 3 === 0,
    "la grille de dangers de la fiche au poste compte au moins douze cases, par rangées de trois", `${poste.hazards.length} cases`);
  check(poste.hazards.every(h => !h.includes(" / ")), "une case de la grille ne mélange jamais deux dangers");
  check(poste.ppeCells.length % 3 === 0 && poste.ppeCells.every(c => c.label && (c.label === "RAS" ? !c.sign : !!c.sign)),
    "la rangée d'EPI est bourrée de RAS et une vignette sans pictogramme est un RAS", `${poste.ppeCells.length} vignettes`);
  check(poste.generales.length >= 5 && poste.generales.every(g => g.source),
    "les consignes générales affichées au poste sont celles de l'établissement, sourcées", `${poste.generales.length} lignes`);
  check(poste.particulieres.length > 0 && poste.secours.actions.length >= 4,
    "la fiche au poste porte ses consignes particulières et sa marche à suivre de secours",
    `${poste.particulieres.length} consignes · ${poste.secours.actions.length} réflexes`);
  check(poste.particulieres.every((x: any) => x.origin !== "ia") || poste.particulieres.slice(-1)[0]?.origin === "ia",
    "les consignes proposées par l'IA passent après celles issues du manuel et du référentiel");
  check(poste.secours.contacts.length === 4 && poste.secours.contacts.every(c => /^[\d ]{3,12}$/.test(c.value)),
    "quatre numéros d'urgence, au format numéros simples, sont imprimés", poste.secours.contacts.map(c => c.value).join(" / "));
  check(poste.classification === "#[Internal]", "la fiche au poste porte le mot de garde du document d'origine");
  check(poste.photo === null && poste.reperes.some(r => /photo non jointe/.test(r)),
    "sans photo au dossier, la fiche le dit dans les repères au lieu de laisser un cadre vide");
  check(poste.produits.length === 0 && /RAS|aucun produit/.test(poste.produitsNote),
    "aucun produit déclaré au poste : la note du moteur le dit, la case n'est pas vide", poste.produitsNote.slice(0, 52));
  const avecExtras = buildFiche({
    machine: machine as any, manual: reading,
    manualDoc: { id: 1, title: "Manuel PH-40 revue 2", file_name: "manuel.pdf" },
    engine: "analyse déterministe du manuel (règles de la plateforme)",
    extras: {
      emergency: { fire_number: "00000001", injury_number: "00000002", hsee_number: "00000003", civil_number: "999" },
      emergencySource: "site_settings TEST",
      products: Array.from({ length: 9 }, (_, i) => ({ name: `Produit ${i + 1}`, ref: `R${i}`, hazard: "3" })),
      photo: { doc_id: 7, file_name: "poste.png", title: "Vue du poste" },
    },
  });
  const pe = avecExtras.poste;
  check(pe.secours.contacts.every(c => c.value !== "31394005") && pe.secours.source === "site_settings TEST",
    "les numéros de LA PLANTE remplacent le modèle dès qu'ils existent en base", pe.secours.contacts.map(c => c.value).join(" / "));
  check(pe.produits.length === 6 && pe.produits[0].name === "Produit 1",
    "les produits de l'emplacement sont repris, bornés à six lignes sur la page", `${pe.produits.length} lignes`);
  check(pe.photo?.doc_id === 7 && !pe.reperes.some(r => /photo non jointe/.test(r)),
    "une photo jointe est annoncée à la fiche et retire l'avertissement correspondant");
  const warns = avecExtras.warnings.join(" ");
  check(!/numéro d’urgence enregistré/.test(warns), "la plante qui a ses numéros ne reçoit pas l'avertissement d'absence");
  check(fiche.warnings.some(w => /numéro d’urgence/.test(w)),
    "une plante sans ligne site_settings est signalée sur la fiche, pas masquée par le modèle");

  /* ——— la tête de la page au poste : trois lignes qui viennent du dossier, jamais d'un remplissage ——— */
  check(poste.marque === undefined || poste.marque === "",
    "un dossier sans constructeur ni modèle ne s'invente pas de marque", JSON.stringify(poste.marque ?? ""));
  check(fiche.warnings.some(w => /Description de poste.*compléter|compléter avant affichage/.test(w)),
    "la description de poste absente du dossier est un manquement écrit sur la fiche, pas une ligne vide");
  const avecTete = buildFiche({
    machine: {
      ...machine, site_code: "WTNSB", manufacturer: "HYDROTEST", model: "PH-40/120 kN",
      position: "nef 1, ligne A, entre le convoyeur d'entrée et la table de reprise",
      location_name: "Emboutissage", notes: "Emboutissage de tôles inox 8/10e, cycle semi-automatique à deux opérateurs ; ébarbage à la meule en fin de flux, manipulation des pièces de 30 kg à la ventouse.".repeat(2),
    } as any, manual: reading,
    manualDoc: { id: 1, title: "Manuel PH-40 revue 2", file_name: "manuel.pdf" },
    engine: "analyse déterministe du manuel (règles de la plateforme)",
  });
  const ht = avecTete.poste;
  check(ht.marque === "HYDROTEST · PH-40/120 kN", "« Marque type » joint constructeur et modèle du dossier", ht.marque ?? "");
  check((ht.description ?? "").length <= 112 && (ht.description ?? "").endsWith("…"),
    "une description trop longue est bornée à la place de la page, avec le point de suspension qui le dit", `${(ht.description ?? "").length} caractères`);
  check(avecTete.warnings.some(w => /raccourcie à 112 caractères/.test(w)),
    "la coupure de la description est annoncée dans les avertissements de la fiche, jamais muette");
  check(/^WTNSB · Emboutissage · nef 1, ligne A, entre le convoyeur…$/.test(ht.emplacement ?? ""),
    "« Emplacement » enchaîne plante, zone rattachée et position au sol, bornée à 42 caractères", ht.emplacement ?? "");
  const avecJS = buildFiche({
    machine: { ...machine, site_code: "WTNSB" } as any, manual: reading,
    manualDoc: { id: 1, title: "Manuel PH-40 revue 2", file_name: "manuel.pdf" },
    engine: "analyse déterministe du manuel (règles de la plateforme)",
    extras: { jobSheet: { title: "Fiche de poste — meulage et reprise d'aspect", file_name: "poste-meulage.pdf" } },
  });
  check(avecJS.poste.description === "Fiche de poste — meulage et reprise d'aspect"
    && /poste-meulage\.pdf/.test(avecJS.poste.descriptionSource ?? "")
    && avecJS.warnings.some(w => /sans relecture sur place/.test(w)),
    "à défaut de note, la description vient du document de poste joint et le dit, reprise sur place exigée",
    `${avecJS.poste.description} · ${avecJS.poste.descriptionSource}`);
}

const LEVEL_KEYS = ["bloquant", "a_traiter", "suivi"];

/* ------------------------------------------------------------------ C+D. serveur */

async function login(email: string, password: string) {
  const r = await fetch(`${BASE}/api/auth/login`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }),
  });
  if (r.status !== 200) throw new Error(`login ${email} → ${r.status}`);
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

/** Un vrai PDF, avec du texte extractible, pour ne pas tester la génération sur du vent. */
async function manualPdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont("Helvetica");
  for (let i = 0; i < 3; i++) {
    const page = doc.addPage([595, 842]);
    let y = 790;
    for (const l of MANUAL.split("\n")) {
      page.drawText(l, { x: 46, y, size: 9, font });
      y -= 15;
    }
  }
  return Buffer.from(await doc.save());
}

async function sectionHttp() {
  const alive = await fetch(`${BASE}/login`).then(r => r.status > 0).catch(() => false);
  if (!alive) {
    console.log("\n── C/D · SKIP : serveur injoignable (`npm run build && npm start`) ──");
    return null;
  }
  // un run interrompu laisse des lignes de test : on purge avant de compter, sinon la recette
  // ne prouve plus rien (et le contrôle d'état final comparerait du bruit).
  {
    const w = new Database(DB);
    const leftovers = w.prepare("SELECT id FROM machines WHERE name LIKE ?").all(`${MARK}%`) as { id: number }[];
    if (leftovers.length) {
      const ids = leftovers.map(x => x.id);
      for (const t of ["machine_checklists", "machine_fiches", "machine_documents", "machines"]) {
        const col = t === "machines" ? "id" : "machine_id";
        w.exec(`DELETE FROM ${t} WHERE ${col} IN (${ids.join(",")})`);
      }
      // le manuel d'une machine déjà partie reste sur le disque après un run interrompu : il ne
      // référence plus rien, et un `verify:zip` le signalerait à juste titre comme orphelin
      const refs = new Set((w.prepare("SELECT file_path FROM machine_documents").all() as { file_path: string }[]).map(r => path.basename(String(r.file_path ?? ""))));
      const upDir = path.join(ROOT, "data", "uploads");
      const orphelins = fs.existsSync(upDir)
        ? fs.readdirSync(upDir).filter(f => /^MCH-.*_manual_/.test(f) && !refs.has(f))
        : [];
      for (const f of orphelins) { try { fs.unlinkSync(path.join(upDir, f)); } catch { /* un fichier qui résiste ne doit pas bloquer la recette */ } }
      console.log(`\n  (purge préalable de ${leftovers.length} machine(s) de test laissées par un run interrompu${orphelins.length ? ` · ${orphelins.length} fichier(s) orphelins retirés du disque` : ""})`);
    }
    // un run interrompu laissait aussi ses halls de test dans le référentiel : le comptage d'état
    // final ne prouverait plus rien s'ils survivaient
    w.prepare(`DELETE FROM machine_areas WHERE name LIKE ?`).run(`${MARK}%`);
    w.close();
  }
  const db = new Database(DB, { readonly: true });
  const one = (q: string, ...p: any[]) => Number((db.prepare(q).get(...p) as any)?.n ?? 0);
  const beforeTables = ["machines", "machine_documents", "machine_fiches", "machine_checklists", "machine_areas"].map(t => one(`SELECT COUNT(*) n FROM ${t}`));
  const auditBefore = one("SELECT COUNT(*) n FROM audit_log");

  console.log("\n── C · le parcours complet, par l'API ──");
  const hsee = await login("hsee@leoni.tn", "Hsee@2026!");
  const operator = await login("operator@leoni.tn", "Oper@2026!");

  const anon = await fetch(`${BASE}/api/machines`);
  check(anon.status === 401, "sans session, le registre du parc n'est pas lisible", `HTTP ${anon.status}`);
  const opList = await fetch(`${BASE}/api/machines`, { headers: { cookie: operator } });
  check(opList.status === 200, "un opérateur lit le registre (il ne l'écrit pas)", `HTTP ${opList.status}`);
  const opWrite = await fetch(`${BASE}/api/machines`, { method: "POST", headers: { cookie: operator, "content-type": "application/json" }, body: JSON.stringify(TEST_MACHINE) });
  check(opWrite.status === 403, "un opérateur n'enregistre pas de machine", `HTTP ${opWrite.status}`);

  const noName = await fetch(`${BASE}/api/machines`, { method: "POST", headers: { cookie: hsee, "content-type": "application/json" }, body: JSON.stringify({ family: "presses" }) });
  const noNameBody = await noName.json().catch(() => ({}));
  check(noName.status === 400 && /Nom de la machine/.test(String(noNameBody.error)),
    "une machine sans nom est refusée, en français", String(noNameBody.error ?? "").slice(0, 46));
  const badYear = await fetch(`${BASE}/api/machines`, { method: "POST", headers: { cookie: hsee, "content-type": "application/json" }, body: JSON.stringify({ ...TEST_MACHINE, name: `${MARK} année`, year_installed: 1899 }) });
  const badYearBody = await badYear.json().catch(() => ({}));
  check(badYear.status === 400 && /Année de 1re installation/.test(String(badYearBody.error)),
    "une année aberrante est refusée avec la plage attendue");
  const missingYear = await fetch(`${BASE}/api/machines`, {
    method: "POST", headers: { cookie: hsee, "content-type": "application/json" },
    body: JSON.stringify({ name: `${MARK} sans année`, family: "presses", status: "active" }),
  });
  const missingBody = await missingYear.json().catch(() => ({}));
  check(missingYear.status === 201 && (missingBody.warnings ?? []).some((w: string) => w.includes("année de 1re installation")),
    "une année manquante n'empêche pas l'enregistrement mais ressort en avertissement", (missingBody.warnings ?? []).length ? "" : "aucun avertissement");
  if (missingBody.id) await fetch(`${BASE}/api/machines/${missingBody.id}`, { method: "DELETE", headers: { cookie: hsee } });

  const created = await fetch(`${BASE}/api/machines`, {
    method: "POST", headers: { cookie: hsee, "content-type": "application/json" }, body: JSON.stringify({ ...TEST_MACHINE, hazard_sources: TEST_MACHINE.hazard_sources }),
  });
  const machine = await created.json().catch(() => ({}));
  check(created.status === 201 && machine.ref?.startsWith("MCH-WTNSB-"), "la machine de test est enregistrée avec une référence auto", String(machine.ref));
  const id = Number(machine.id);
  const dup = await fetch(`${BASE}/api/machines`, { method: "POST", headers: { cookie: hsee, "content-type": "application/json" }, body: JSON.stringify({ ...TEST_MACHINE, ref: machine.ref }) });
  check(dup.status === 409, "une référence déjà au registre est refusée", `HTTP ${dup.status}`);

  const gen0 = await fetch(`${BASE}/api/machines/${id}/generate`, { method: "POST", headers: { cookie: hsee, "content-type": "application/json" }, body: "{}" });
  const gen0Body = await gen0.json().catch(() => ({}));
  check(gen0.status === 409 && /manuel/i.test(String(gen0Body.error)),
    "sans manuel au dossier, la génération est refusée au lieu d'inventer", String(gen0Body.error ?? "").slice(0, 40));

  const fd = new FormData();
  fd.append("file", new Blob([await manualPdf()], { type: "application/pdf" }), "manuel ZZ-TEST.pdf");
  fd.append("kind", "manual"); fd.append("title", `${MARK} manuel d'utilisation`); fd.append("version", "2"); fd.append("issuer", "HYDROTEST");
  const up = await fetch(`${BASE}/api/machines/${id}/documents`, { method: "POST", headers: { cookie: hsee }, body: fd });
  const upBody = await up.json().catch(() => ({}));
  check(up.status === 201 && upBody.pages === 3 && upBody.text_chars > 500,
    "le manuel est stocké, ses pages et son texte sont comptés", `${upBody.pages} p. · ${upBody.text_chars} car.`);
  const badKind = new FormData();
  badKind.append("file", new Blob(["photo"], { type: "image/png" }), "a.png"); badKind.append("kind", "manual");
  const badUp = await fetch(`${BASE}/api/machines/${id}/documents`, { method: "POST", headers: { cookie: hsee }, body: badKind });
  check(badUp.status === 400, "un fichier qui ne correspond pas au type annoncé est refusé");

  const docList = await (await fetch(`${BASE}/api/machines/${id}/documents`, { headers: { cookie: hsee } })).json();
  check((docList.items ?? []).length === 1 && docList.items[0].analysable && docList.items[0].exists,
    "le document apparaît au dossier, marqué analysable et présent sur le disque");

  const gen = await fetch(`${BASE}/api/machines/${id}/generate`, { method: "POST", headers: { cookie: hsee, "content-type": "application/json" }, body: JSON.stringify({ ai: false }) });
  const genBody = await gen.json().catch(() => ({}));
  check(gen.status === 201 && genBody.version === "1.0" && genBody.risks >= 4,
    "une seule fiche se génère, au gabarit conservé", `v${genBody.version} · ${genBody.risks} dangers`);
  check(genBody.checklist_id === undefined && genBody.items === undefined,
    "la réponse ne renvoie plus ni checklist ni compteur de contrôles : le document a été retiré, pas seulement masqué",
    JSON.stringify({ cid: genBody.checklist_id, items: genBody.items }));
  check(String(genBody.ai ?? "").includes("règles"), "la réponse dit que l'IA n'a pas été utilisée", String(genBody.ai));

  const detail = await (await fetch(`${BASE}/api/machines/${id}`, { headers: { cookie: hsee } })).json();
  const ficheId = detail.fiches[0].id;
  const checkId = (detail.checklists ?? [])[0]?.id ?? null;   // historique seulement : rien de nouveau n'est écrit
  check(detail.machine.doc_count === 1 && detail.machine.fiche_status === "draft", "le registre affiche la fiche comme un brouillon à valider");
  check(detail.fiches[0].status === "draft" && detail.machine.status === "active",
    "l'état de la machine n'écrase pas le statut de la fiche (colonnes homonymes)", `${detail.fiches[0].status} / ${detail.machine.status}`);
  const ficheOne = await (await fetch(`${BASE}/api/machines/${id}/fiches/${ficheId}`, { headers: { cookie: hsee } })).json();
  const f = ficheOne.item;
  check(f.risks.every((r: any) => r.origin === "manuel" ? r.evidences.length > 0 : r.level === "a_confirmer"),
    "en base, chaque danger porte sa preuve ou son statut « à confirmer »");
  check(f.source_file === "manuel ZZ-TEST.pdf" && f.manual_pages === 3 && f.engine.includes("déterministe"),
    "la fiche en base cite le fichier source, ses pages et le moteur");
  check(f.coverage > 0 && f.coverage <= 100, "la couverture est enregistrée en pourcentage", `${f.coverage} %`);
  const afterGen = one(`SELECT COUNT(*) n FROM machine_checklists WHERE machine_id = ${id}`);
  check(afterGen === 0, "aucune checklist n'a été écrite par cette génération", `${afterGen} ligne(s)`);

  console.log("\n── C bis · le classement du parc : plante, sous-site, zone de process ──");
  {
    const areas = await (await fetch(`${BASE}/api/machine-areas`, { headers: { cookie: hsee } })).json();
    const seededSub = (areas.items ?? []).filter((a: any) => a.kind === "subsite" && a.site_code === "WTNSB");
    const sharedZones = (areas.items ?? []).filter((a: any) => a.kind === "zone");
    check(seededSub.some((a: any) => /hall 1/i.test(a.name)) && sharedZones.some((a: any) => a.site_code === "*" && /montage/i.test(a.name)),
      "le référentiel seeded porte les sous-sites de la plante et les zones communes", `${seededSub.length} sous-site(s) · ${sharedZones.length} zone(s)`);
    check((areas.vocabularies?.zones ?? []).length >= 10 && (areas.vocabularies?.subsites ?? []).length >= 1 && typeof areas.site === "string",
      "la réponse porte les choix de saisie, pas seulement la liste brute", (areas.vocabularies?.zones ?? []).slice(0, 3).join(", "));

    const sub0 = await fetch(`${BASE}/api/machine-areas`, {
      method: "POST", headers: { cookie: hsee, "content-type": "application/json" },
      body: JSON.stringify({ kind: "subsite", name: `${MARK} hall`, site_code: "WTNSB" }),
    });
    const subBody = await sub0.json().catch(() => ({}));
    check(sub0.status === 201 && String(subBody.code).includes("ZZ-TEST"), "un compte plante crée son propre sous-site", `${subBody.code} · ${subBody.site_code}`);
    const dupZone = await fetch(`${BASE}/api/machine-areas`, {
      method: "POST", headers: { cookie: hsee, "content-type": "application/json" }, body: JSON.stringify({ kind: "subsite", name: `${MARK} HALL`, site_code: "WTNSB" }),
    });
    const dupBody = await dupZone.json().catch(() => ({}));
    check(dupZone.status === 409 && /existe déjà/.test(String(dupBody.error)),
      "le même hall écrit deux fois est refusé, accents et casse ignorés", String(dupBody.error ?? "").slice(0, 48));
    const opZone = await fetch(`${BASE}/api/machine-areas`, {
      method: "POST", headers: { cookie: operator, "content-type": "application/json" }, body: JSON.stringify({ kind: "zone", name: `${MARK} zone` }),
    });
    check(opZone.status === 403, "un opérateur ne crée pas une zone commune à toutes les plantes", `HTTP ${opZone.status}`);

    const zoneId = Number(sharedZones.find((a: any) => /montage/i.test(a.name))?.id ?? 0);
    const foreign = (db.prepare("SELECT id FROM machine_areas WHERE kind = 'subsite' AND site_code = 'WTNSO' ORDER BY id LIMIT 1").get() as any)?.id;
    const bogus = await fetch(`${BASE}/api/machines/${id}`, { method: "PATCH", headers: { cookie: hsee, "content-type": "application/json" }, body: JSON.stringify({ subsite_id: 900001 }) });
    const bogusBody = await bogus.json().catch(() => ({}));
    check(bogus.status === 400 && /introuvable dans le référentiel/i.test(String(bogusBody.error)),
      "un sous-site inventé est refusé, pas silencieusement ignoré", String(bogusBody.error ?? "").slice(0, 52));
    const crossed = await fetch(`${BASE}/api/machines/${id}`, { method: "PATCH", headers: { cookie: hsee, "content-type": "application/json" }, body: JSON.stringify({ subsite_id: zoneId }) });
    const crossedBody = await crossed.json().catch(() => ({}));
    check(crossed.status === 400 && /ne convient pas/.test(String(crossedBody.error)),
      "une zone ne se glisse pas dans le champ sous-site : le niveau est contrôlé", String(crossedBody.error ?? "").slice(0, 60));
    if (foreign) {
      const other = await fetch(`${BASE}/api/machines/${id}`, { method: "PATCH", headers: { cookie: hsee, "content-type": "application/json" }, body: JSON.stringify({ subsite_id: foreign }) });
      const otherBody = await other.json().catch(() => ({}));
      check(other.status === 400 && /appartient à la plante WTNSO/.test(String(otherBody.error)),
        "une machine de WTNSB ne se classe pas dans un sous-site de WTNSO", String(otherBody.error ?? "").slice(0, 60));
    }

    // un parc réel tient sur plusieurs pages : la machine du test s'y retrouve par sa recherche, pas par
    // la première page d'une liste de 731 lignes
    const unclassifiedBefore = await (await fetch(`${BASE}/api/machines?non_classees=1&q=${encodeURIComponent(MARK)}`, { headers: { cookie: hsee } })).json();
    check((unclassifiedBefore.items ?? []).some((m: any) => m.id === id),
      "avant rattachement, la machine figure dans la liste « non classées »", `${unclassifiedBefore.total} non classées au registre`);
    const attach = await fetch(`${BASE}/api/machines/${id}`, {
      method: "PATCH", headers: { cookie: hsee, "content-type": "application/json" }, body: JSON.stringify({ subsite_id: subBody.id, zone_id: zoneId }),
    });
    const attachBody = await attach.json().catch(() => ({}));
    check(attach.status === 200 && !(attachBody.warnings ?? []).some((w: string) => /non class/.test(w)),
      "le rattachement passe et fait tomber les avertissements de classement", (attachBody.warnings ?? []).length ? String(attachBody.warnings[0]).slice(0, 40) : "aucun avertissement");
    const afterAttach = await (await fetch(`${BASE}/api/machines/${id}`, { headers: { cookie: hsee } })).json();
    const cls = afterAttach.machine ?? {};
    check(cls.subsite_label === `${MARK} hall` && /Montage/i.test(String(cls.zone_label)) && / · /.test(String(cls.area_label)),
      "la machine relue porte son sous-site, sa zone et le libellé combiné", String(cls.area_label));

    const bySub = await (await fetch(`${BASE}/api/machines?sous_site=${subBody.id}`, { headers: { cookie: hsee } })).json();
    const byZone = await (await fetch(`${BASE}/api/machines?zone=${zoneId}`, { headers: { cookie: hsee } })).json();
    check(bySub.total === 1 && bySub.items[0]?.id === id && byZone.items.some((m: any) => m.id === id),
      "le registre se filtre par sous-site et par zone", `sous-site ${bySub.total} · zone ${byZone.total}`);
    const unclassifiedAfter = await (await fetch(`${BASE}/api/machines?non_classees=1`, { headers: { cookie: hsee } })).json();
    check(!(unclassifiedAfter.items ?? []).some((m: any) => m.id === id),
      "une fois classée, la machine sort de la liste de ce qui reste à ranger");

    const off = await fetch(`${BASE}/api/machine-areas/${subBody.id}`, { method: "PATCH", headers: { cookie: hsee, "content-type": "application/json" }, body: JSON.stringify({ active: 0 }) });
    check(off.status === 200, "un hall qui ferme se désactive, il ne se supprime pas avec ses machines");
    const useInactive = await fetch(`${BASE}/api/machines/${id}`, { method: "PATCH", headers: { cookie: hsee, "content-type": "application/json" }, body: JSON.stringify({ subsite_id: subBody.id }) });
    const useInactiveBody = await useInactive.json().catch(() => ({}));
    check(useInactive.status === 400 && /désactiv/.test(String(useInactiveBody.error)),
      "une saisie ne peut plus choisir un emplacement désactivé", String(useInactiveBody.error ?? "").slice(0, 54));
    const still = await (await fetch(`${BASE}/api/machines/${id}`, { headers: { cookie: hsee } })).json();
    check(still.machine?.subsite_label === `${MARK} hall`, "la machine déjà classée garde son rattachement quand le hall est désactivé");
    await fetch(`${BASE}/api/machine-areas/${subBody.id}`, { method: "PATCH", headers: { cookie: hsee, "content-type": "application/json" }, body: JSON.stringify({ active: 1 }) });

    const delBusy = await fetch(`${BASE}/api/machine-areas/${subBody.id}`, { method: "DELETE", headers: { cookie: hsee } });
    const delBusyBody = await delBusy.json().catch(() => ({}));
    check(delBusy.status === 409 && /sont rattach/.test(String(delBusyBody.error)),
      "supprimer un hall encore occupé est refusé, avec le compte de ce qui bloque", String(delBusyBody.error ?? "").slice(0, 52));
    const renamed = await fetch(`${BASE}/api/machine-areas/${subBody.id}`, {
      method: "PATCH", headers: { cookie: hsee, "content-type": "application/json" }, body: JSON.stringify({ name: `${MARK} hall 2` }),
    });
    const renamedAfter = await (await fetch(`${BASE}/api/machines/${id}`, { headers: { cookie: hsee } })).json();
    check(renamed.status === 200 && renamedAfter.machine?.subsite_label === `${MARK} hall 2`,
      "renommer un sous-site suit les machines classées, sans réécriture machine par machine");
    zzAreas = [Number(subBody.id)];
  }

  console.log("\n── D · les documents conservés sont des fichiers, pas des promesses ──");
  // le catalogue tient en trois pièces : la page au poste (A4 + grille), la FDS simplifiée (page +
  // classeur) et les rapports d'inventaire. Chacun se relit vraiment, sinon « exporté » veut dire «
  // réponse HTTP » et rien de plus
  const pdfRes = await fetch(`${BASE}/api/machines/${id}/fiches/${ficheId}/export?fmt=pdf`, { headers: { cookie: hsee } });
  const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
  const reparsed = await PDFDocument.load(pdfBuf);
  check(pdfRes.status === 200 && pdfRes.headers.get("content-type") === "application/pdf" && pdfBuf.length > 4000,
    "le lien sans gabarit imprime la page au poste (défaut unique, aucun lien ancien cassé)",
    `${(pdfBuf.length / 1024).toFixed(0)} Ko · ${reparsed.getPageCount()} page(s)`);
  check(reparsed.getPageCount() === 1, "et cette page tient sur un seul feuillet A4, comme l'annexe l'exige",
    `${reparsed.getPageCount()} page(s)`);
  {
    const chemId = Number((db.prepare('SELECT id FROM chemicals ORDER BY id LIMIT 1').get() as any)?.id ?? 0);
    const fdsp = await fetch(`${BASE}/api/chemicals/${chemId}/fds`, { headers: { cookie: hsee } });
    const fdsx = await fetch(`${BASE}/api/chemicals/${chemId}/fds?fmt=xlsx`, { headers: { cookie: hsee } });
    const pb = Buffer.from(await fdsp.arrayBuffer()), xb = Buffer.from(await fdsx.arrayBuffer());
    const fDoc = pb.subarray(0, 5).toString() === "%PDF-" ? await PDFDocument.load(pb) : null;
    const fdsDiag = `id=${chemId} page=${fdsp.status}/${(pb[0] ?? 0)} classeur=${fdsx.status} corps=${pb.subarray(0, 70).toString()}`;
    const wb2 = new ExcelJS.Workbook();
    let wb2ok = true;
    try { await xlsx(wb2, new Uint8Array(xb)); } catch { wb2ok = false; }
    const name2 = wb2.worksheets[0]?.name ?? "";
    const cells2 = Number((wb2.worksheets[0] as any)?.rowCount ?? (wb2.worksheets[0] as any)?.actualRowCount ?? 0);
    check(fdsp.status === 200 && pb.subarray(0, 5).toString() === "%PDF-" && (fDoc?.getPageCount() ?? 0) === 1,
      "la FDS simplifiée s'imprime sur une page", `${(pb.length / 1024).toFixed(0)} Ko · ${fdsDiag}`);
    check(fdsx.status === 200 && wb2ok && xb.length > 4000,
      "la FDS simplifiée se classeure aussi, et le classeur se relit", `${(xb.length / 1024).toFixed(0)} Ko · feuille « ${name2} » · id=${chemId}`);
    // le classeur est relu SUR la page : même contenu, pas une seconde mise en mots du risque
    const { extractText, getDocumentProxy } = await import("unpdf");
    const d0 = await getDocumentProxy(new Uint8Array(pb) as any);
    const t0 = fDoc ? deaccent(String((await extractText(d0 as any, { mergePages: true })).text ?? "").replace(/\s+/g, " ")) : "";
    const flat2cells: string[] = [];
    for (let row = 5; row <= Math.min(cells2, 40); row++) flat2cells.push(deaccent(String((wb2.worksheets[0] as any).getCell(row, 2).value ?? "")));
    const shared = flat2cells.filter(v => v.length > 24 && t0.includes(v.slice(0, 48)));
    check(shared.length >= 2,
      "une rubrique du classeur se retrouve telle quelle sur la page imprimée : deux formats, une seule source",
      `${shared.length} rubrique(s) en commun · ${shared[0]?.slice(0, 46) ?? "aucune"}…`);
    const bad = await fetch(`${BASE}/api/chemicals/${chemId}/fds?fmt=docx`, { headers: { cookie: hsee } });
    check(bad.status === 400, "un format qui n'existe pas sur la FDS non plus : 400 motivé, pas un fichier vide", `HTTP ${bad.status}`);
  }

  console.log("\n── D bis · la page A4 affichée au poste, au gabarit de l'annexe ──");
  const pRes = await fetch(`${BASE}/api/machines/${id}/fiches/${ficheId}/export?fmt=pdf&gabarit=poste`, { headers: { cookie: operator } });
  const pBuf = Buffer.from(await pRes.arrayBuffer());
  const pDoc = await PDFDocument.load(pBuf);
  check(pRes.status === 200 && pBuf.subarray(0, 5).toString() === "%PDF-" && pDoc.getPageCount() === 1
    && pRes.headers.get("x-hsee-pages") === "1",
    "la fiche au poste tient sur une seule page A4 et l'opérateur peut l'imprimer",
    `${pDoc.getPageCount()} page · ${(pBuf.length / 1024).toFixed(0)} Ko · HTTP ${pRes.status}`);
  const pSize = pDoc.getPage(0).getSize();
  check(Math.abs(pSize.width - 595) < 2 && Math.abs(pSize.height - 842) < 2, "le gabarit est bien du A4 portrait", `${Math.round(pSize.width)}×${Math.round(pSize.height)}`);
  {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const d0 = await getDocumentProxy(new Uint8Array(pBuf) as any);
    const { text } = await extractText(d0, { mergePages: true });
    const flat = deaccent(String(text).replace(/\s+/g, " "));
    // les bandeaux sont tracés en capitales ; `flat` est normalisé en minuscules, d'où deaccent(needle)
    for (const [needle, label] of [
      ["FICHE SECURITE AU POSTE DE TRAVAIL", "le titre du gabarit d'origine"],
      ["LEGENDE", "la légende qui explique les cases"],
      ["PHOTO DU POSTE", "l'emplacement de la photo"],
      ["CONSIGNES GENERALES", "les consignes générales"],
      ["CONSIGNES PARTICULIERES", "les consignes particulières"],
      ["RISQUE / DANGER", "la grille des dangers"],
      ["RISQUE CHIMIQUE", "le bloc risque chimique"],
      ["EQUIPEMENT DE PROTECTION INDIVIDUELLE OBLIGATOIRE (EPI)", "la rangée des EPI, au titre de l'annexe 5"],
      ["SECOURS", "le bloc secours"],
      ["INCENDIE", "le bloc incendie"],
      ["Mise à jour le", "la ligne de traçabilité"],
    ] as [string, string][]) check(flat.includes(deaccent(needle)), `la page imprimée contient bien son bloc « ${label} »`);
    const cases = f.poste.hazards.filter((h: string) => h !== "RAS");
    const missing = cases.filter((h: string) => !flat.includes(deaccent(h)));
    check(missing.length === 0, "tous les dangers de la grille sont réellement imprimés, aucun ne tombe en route", missing.slice(0, 2).join(" | ") || `${cases.length} cases`);
    const manquantes = f.poste.generales.map((g: any) => deaccent(String(g.text))).filter((t: string) => !flat.includes(t));
    check(manquantes.length === 0, "les consignes générales sont imprimées en entier", manquantes.length ? `${manquantes.length} perdues` : `${f.poste.generales.length} lignes`);
    check((flat.match(/\(source :/g) ?? []).length <= 2,
      "les provenances restent rares : la description du poste et, si elles diffèrent, l'emplacement",
      `${(flat.match(/\(source :/g) ?? []).length} occurrence(s)`);
    check(!/\(source :[^)]*\) \(source :/.test(flat),
      "une seule provenance par ligne : la parenthèse ne s'empile pas");
    const site = db.prepare("SELECT fire_number, injury_number, civil_number, hsee_number FROM site_settings WHERE site_code = ?").get(f.machine.site_code ?? "WTNSB") as any;
    const num = [String(site?.fire_number ?? ""), String(site?.injury_number ?? ""), String(site?.civil_number ?? ""), String(site?.hsee_number ?? "")].filter(Boolean);
    check(num.length === 4 && num.every(n => flat.includes(n)),
      "les quatre numéros d'urgence imprimés au poste sont ceux de la plante, lus en base", num.join(" / ") || "aucun");
    // — la même plante, les deux familles de documents, les mêmes numéros : l'opérateur ne doit jamais
    // avoir deux numéros différents selon qu'il lit la fiche FDS simplifiée ou la fiche au poste
    const chim = db.prepare("SELECT id FROM chemicals WHERE site_code = ? AND status = 'active' ORDER BY id LIMIT 1").get(f.machine.site_code ?? "WTNSB") as any;
    if (chim) {
      // la FDS simplifiée réelle de la plante, par la route réelle — pas un brouillon reconstruit ici
      const fdsRes = await fetch(`${BASE}/api/chemicals/${chim.id}/fds`, { headers: { cookie: hsee } });
      const fdsBytes = fdsRes.ok ? new Uint8Array(await fdsRes.arrayBuffer()) : null;
      const fdsDoc = fdsBytes ? await getDocumentProxy(fdsBytes as any) : null;
      const fdsRaw = fdsDoc ? (await extractText(fdsDoc, { mergePages: true })).text : "";
      const fdsText = deaccent(String(fdsRaw ?? "")).replace(/\s+/g, " ");
      const fdsNums = num.filter(n => fdsText.includes(n));
      check(fdsRes.status === 200 && fdsNums.length === num.length,
        "la FDS simplifiée de la même plante imprime exactement les mêmes numéros que la fiche au poste",
        `HTTP ${fdsRes.status} · ${fdsNums.length}/${num.length} en commun`);
      // la langue ne change que les mots autour des chiffres : une FDS anglaise garde les numéros
      // de la plante — sinon « traduire » voudrait dire « recomposer un contact d'urgence »
      const fdsEn = await fetch(`${BASE}/api/chemicals/${chim.id}/fds?lang=en`, { headers: { cookie: hsee } });
      const enBytes = fdsEn.ok ? new Uint8Array(await fdsEn.arrayBuffer()) : null;
      const enDoc = enBytes ? await getDocumentProxy(enBytes as any) : null;
      const enText = deaccent(String(enDoc ? (await extractText(enDoc, { mergePages: true })).text : "")).replace(/\s+/g, " ");
      const enNums = num.filter((n: string) => enText.includes(n));
      // `deaccent` met aussi en minuscules : l'aiguille doit l'être également
      check(fdsEn.status === 200 && /in case of a work accident/.test(enText) && /emergency numbers/.test(enText) && enNums.length === num.length,
        "la FDS en anglais change les libellés, jamais les numéros", `HTTP ${fdsEn.status} · ${enNums.length}/${num.length}`);
      const paires = (f.poste.secours?.contacts ?? []).map((c: any) => `${deaccent(String(c.label))} ${c.value}`);
      check(num.every((n: string) => paires.some((x: string) => x.includes(n))),
        "les contacts de la page au poste portent bien les quatre valeurs de la plante", paires.join(" · ").slice(0, 70));
    }
    check(flat.includes(deaccent(`WTNSB · ${MARK} hall 2 · Montage`)),
      "la page au poste imprime le classement : plante · sous-site · zone de process", flat.slice(flat.indexOf("Emplacement"), flat.indexOf("Emplacement") + 76));
    check(/registre du parc, lu . l.impression/.test(flat),
      "la fiche datait d'avant le classement : la page au poste le dit au lieu de le cacher");
    check(/\bras\b/.test(flat) && flat.includes("#[internal]"),
      "les cases comblées et le mot de garde figurent sur la page", `${flat.split(" ras ").length - 1} mention(s) RAS`);
    check(!/undefined|NaN|\[object/.test(flat), "aucune valeur non résolue ne s'imprime au poste");
    check(!/\u{1F6E}|\uD83D/iu.test(String(text)), "aucun emoji dans la page : les pictogrammes sont dessinés, pas collés");
  }
  const pBad = await fetch(`${BASE}/api/machines/${id}/fiches/${ficheId}/export?fmt=pdf&gabarit=poster`, { headers: { cookie: hsee } });
  check(pBad.status === 400, "un gabarit inconnu est refusé au lieu d'être remplacé par un autre", `HTTP ${pBad.status}`);
  const pXls = await fetch(`${BASE}/api/machines/${id}/fiches/${ficheId}/export?fmt=xlsx&gabarit=poste`, { headers: { cookie: operator } });
  const pWb = new ExcelJS.Workbook();
  await xlsx(pWb, new Uint8Array(await pXls.arrayBuffer()));
  const pSummary = pWb.worksheets[0];
  const pSheet = pWb.worksheets[1];
  const blocs: string[] = [];
  pSheet.eachRow((row, n) => { if (n > 4) blocs.push(String(row.getCell(1).value ?? "")); });
  const attendu = ["Identification", "Consignes générales", "Consignes particulières", "Risque / danger", "Risque chimique", "EPI proposés — à confirmer au poste", "Secours", "Numéros d'urgence"];
  check(pXls.status === 200 && pWb.worksheets.length === 2 && pXls.headers.get("x-hsee-sheets") === "2" && pSummary.pageSetup.fitToWidth === 1 && pSummary.pageSetup.fitToHeight === 1
    && attendu.every(b => blocs.includes(b)),
    "le classeur contient une synthèse d'une page et une feuille de détail avec les huit blocs",
    attendu.filter(b => !blocs.includes(b)).join(", ") || `${blocs.length} lignes`);
  const cellsDanger = blocs.filter(b => b === "Risque / danger").length;
  check(cellsDanger === Math.max(12, Math.ceil(f.poste.hazards.length / 3) * 3),
    "la feuille compte exactement autant de cases de danger que le gabarit, RAS compris", `${cellsDanger} cases`);
  const tete = [1, 2, 3, 4, 5, 6].map(i => String(pSheet.getCell(4, i).value ?? ""));
  check(tete.join("|") === "Bloc|Repère|Cellule|Contenu|Origine|Référence / source",
    "la feuille garde les six colonnes du gabarit", tete.join(" | "));
  check(flat2(pSheet).includes("à vérifier"), "les cases non renseignées sont signalées à vérifier dans le détail");
  const auditPoste = one("SELECT COUNT(*) n FROM audit_log WHERE action = 'export' AND entity_type = 'machine_fiche' AND entity_label LIKE '%fiche au poste%'");
  check(auditPoste >= 2, "les deux exports de la page au poste sont tracés dans le journal", `${auditPoste} lignes d'audit`);
  const goneFiche = await fetch(`${BASE}/api/machines/${id}/fiches/${ficheId}/export?fmt=pdf&gabarit=fiche`, { headers: { cookie: hsee } });
  const goneBody = await goneFiche.json().catch(() => ({} as any));
  check(goneFiche.status === 410 && /n'est plus générée/.test(String(goneBody.error ?? "")),
    "le gabarit « analyse » se refuse en 410 et dit quoi appeler à la place", `HTTP ${goneFiche.status}`);
  const goneFmt = await fetch(`${BASE}/api/machines/${id}/fiches/${ficheId}/export?fmt=docx`, { headers: { cookie: hsee } });
  check(goneFmt.status === 400, "un format inconnu reste un 400 motivé, pas un 410", `HTTP ${goneFmt.status}`);

  const cPdf = await fetch(`${BASE}/api/machines/${id}/checklists/${checkId ?? 1}/export?fmt=pdf`, { headers: { cookie: hsee } });
  const cBody = await cPdf.json().catch(() => ({} as any));
  check(cPdf.status === 410 && /n'est plus générée/.test(String(cBody.error ?? "")) && String(cBody.replaced_by ?? "").includes("/export?gabarit=poste"),
    "l'export de la checklist répond 410 avec le motif et le document qui le remplace — pas un 404 muet",
    `HTTP ${cPdf.status} · ${String(cBody.error ?? "").slice(0, 60)}`);
  const cXls = await fetch(`${BASE}/api/machines/${id}/checklists/${checkId ?? 1}/export?fmt=xlsx`, { headers: { cookie: hsee } });
  check(cXls.status === 410, "le classeur de la checklist tombe en 410 comme son PDF : les deux formats du document retiré répondent pareil", `HTTP ${cXls.status}`);

  console.log("\n── E · périmètre, décisions et nettoyage ──");
  // Aucun compte HSEE n'existe dans la plante voisine : on le crée pour l'essai, on le supprime
  // à la fin. Sans ce compte, le franchissement de périmètre ne serait jamais réellement testé.
  const admin = await login("admin@leoni.tn", "Admin@2026!");
  const GHOST = "zz-test-voisine@leoni.tn";
  // résidu d'un run interrompu : le compte voisin est recréé à chaque fois, donc nettoyé d'abord
  const staleGhost = db.prepare("SELECT id FROM users WHERE email = ?").get(GHOST) as any;
  if (staleGhost) {
    await fetch(`${BASE}/api/users/${staleGhost.id}`, { method: "DELETE", headers: { cookie: admin } });
    console.log("\n  (suppression du compte voisin laissé par un run interrompu)");
  }
  const createdGhost = await fetch(`${BASE}/api/users`, {
    method: "POST", headers: { cookie: admin, "content-type": "application/json" },
    body: JSON.stringify({ name: `${MARK} HSEE WTNMH`, email: GHOST, password: "Test@2026!", role: "hsee_manager", site_code: "WTNMH" }),
  });
  const ghostBody = createdGhost.status === 201 ? await createdGhost.json().catch(() => ({})) : {};
  const ghost = ghostBody?.item?.id ? { email: GHOST, site_code: "WTNMH", id: Number(ghostBody.item.id) } : null;
  check(!!ghost, "le compte HSEE de la plante voisine est créé pour l'essai de franchissement", `HTTP ${createdGhost.status}`);
  const other = ghost ?? (db.prepare("SELECT email, site_code FROM users WHERE role = 'hsee_manager' AND site_code != 'WTNSB' AND active = 1 ORDER BY id LIMIT 1").get() as any);
  if (other) {
    const otherCookie = await login(other.email, ghost ? "Test@2026!" : "Hsee@2026!");
    const cross = await fetch(`${BASE}/api/machines/${id}`, { headers: { cookie: otherCookie } });
    check(cross.status === 403, `le compte ${other.site_code} ne lit pas une machine de la plante voisine`, `HTTP ${cross.status}`);
    const crossExport = await fetch(`${BASE}/api/machines/${id}/fiches/${ficheId}/export?fmt=pdf`, { headers: { cookie: otherCookie } });
    check(crossExport.status === 403, "l’export PDF est scopé comme la lecture", `HTTP ${crossExport.status}`);
    const crossReg = await fetch(`${BASE}/api/reports/machines`, { headers: { cookie: otherCookie } });
    const crossRows = await (await fetch(`${BASE}/api/machines`, { headers: { cookie: otherCookie } })).json();
    check(Number(crossReg.headers.get("x-hsee-rows") ?? -1) === (crossRows.items ?? []).length,
      "le registre exporté d’un compte planté contient exactement ses machines, ni plus ni moins",
      `entête ${crossReg.headers.get("x-hsee-rows")} · écran ${(crossRows.items ?? []).length}`);
  } else {
    console.log("  SKIP  aucun compte HSEE d’une autre plante, et création impossible");
  }
  if (ghost?.id) {
    const gone = await fetch(`${BASE}/api/users/${ghost.id}`, { method: "DELETE", headers: { cookie: admin } });
    check(gone.status === 200, "le compte voisin créé pour l'essai est supprimé", `HTTP ${gone.status}`);
  }
  const clamped = await fetch(`${BASE}/api/machines?site=WTNMH`, { headers: { cookie: hsee } });
  const clampedBody = await clamped.json().catch(() => ({}));
  check(clamped.status === 200 && (clampedBody.items ?? []).length > 0 && (clampedBody.items ?? []).every((m: any) => m.site_code === "WTNSB"),
    "un compte planté qui demande la plante voisine ne reçoit que ses machines", `HTTP ${clamped.status}`);
  const unknown = await fetch(`${BASE}/api/machines?site=SODA`, { headers: { cookie: hsee } });
  const unknownBody = await unknown.json().catch(() => ({}));
  check(unknown.status === 200 && (unknownBody.items ?? []).every((m: any) => m.site_code === "WTNSB"),
    "un code de plante inconnu n’élargit pas la portée du compte", `HTTP ${unknown.status}`);

  const rejectNoNote = await fetch(`${BASE}/api/machines/${id}/fiches/${ficheId}/review`, { method: "POST", headers: { cookie: hsee, "content-type": "application/json" }, body: JSON.stringify({ action: "reject" }) });
  check(rejectNoNote.status === 400, "un refus sans motif est refusé");
  const opReview = await fetch(`${BASE}/api/machines/${id}/fiches/${ficheId}/review`, { method: "POST", headers: { cookie: operator, "content-type": "application/json" }, body: JSON.stringify({ action: "validate" }) });
  check(opReview.status === 403, "un opérateur ne valide pas une fiche de sécurité", `HTTP ${opReview.status}`);
  const ok1 = await fetch(`${BASE}/api/machines/${id}/fiches/${ficheId}/review`, { method: "POST", headers: { cookie: hsee, "content-type": "application/json" }, body: JSON.stringify({ action: "validate", note: "contrôlé au poste" }) });
  check(ok1.status === 200, "le responsable HSEE valide la fiche", `HTTP ${ok1.status}`);
  const ok2 = await fetch(`${BASE}/api/machines/${id}/fiches/${ficheId}/review`, { method: "POST", headers: { cookie: hsee, "content-type": "application/json" }, body: JSON.stringify({ action: "validate" }) });
  check(ok2.status === 400, "une fiche déjà tranchée ne se re-valide pas", `HTTP ${ok2.status}`);

  const regen = await fetch(`${BASE}/api/machines/${id}/generate`, { method: "POST", headers: { cookie: hsee, "content-type": "application/json" }, body: "{}" });
  const regenBody = await regen.json().catch(() => ({}));
  check(regen.status === 201 && regenBody.version === "2.0", "regénérer produit une nouvelle version, sans écraser la première", `v${regenBody.version}`);
  const history = await (await fetch(`${BASE}/api/machines/${id}`, { headers: { cookie: hsee } })).json();
  check((history.fiches ?? []).length === 2 && (history.checklists ?? []).length === 0,
    "les deux versions de la fiche restent au dossier — et aucune checklist ne s'y est ajoutée, la génération ne la produit plus",
    `${(history.fiches ?? []).length} fiches · ${(history.checklists ?? []).length} checklists`);

  const reg = await fetch(`${BASE}/api/reports/machines`, { headers: { cookie: hsee } });
  const regBuf = new Uint8Array(await reg.arrayBuffer());
  const regWb = new ExcelJS.Workbook();
  await xlsx(regWb, regBuf);
  const regSheet = regWb.getWorksheet("1. Registre")!;
  check(Number(reg.headers.get("x-hsee-data-rows")) === regWb.worksheets.reduce((n, w) => n + Math.max(0, w.rowCount - 4), 0),
    "les compteurs annoncés par l’en-tête suivent les lignes réellement écrites",
    `entête ${reg.headers.get("x-hsee-data-rows")} · classeur ${regWb.worksheets.reduce((n, w) => n + Math.max(0, w.rowCount - 4), 0)}`);
  const mine = one("SELECT COUNT(*) n FROM machines");
  check(reg.status === 200 && regSheet.rowCount - 4 === mine, "le registre exporté contient bien toutes les machines du compte", `${regSheet.rowCount - 4} = ${mine}`);
  check(regWb.worksheets.length === 4 && reg.headers.get("x-hsee-sheets") === "4",
    "le registre du parc fait quatre feuilles, dont le comptage par sous-site", regWb.worksheets.map(w => w.name).join(" | "));
  {
    const head = (regSheet.getRow(4) as any).values.map((v: any) => String(v ?? ""));
    // une machine d'atelier occupe désormais la première ligne de l'export : la ligne du test se cherche
    // par son marqueur dans la feuille entière, et se vérifie trouvée — une ligne 5 lue au hasard ne prouve rien
    const regRowOf = (needle: RegExp) => {
      for (let i = 5; i <= regSheet.rowCount; i++) {
        const vals = (regSheet.getRow(i) as any).values.map((v: unknown) => String(v ?? ""));
        if (vals.some((v: string) => needle.test(v))) return vals;
      }
      return [] as string[];
    };
    const line = regRowOf(new RegExp(MARK));
    check(head.includes("Sous-site") && head.includes("Zone de process"),
      "la feuille 1 du registre a ses deux colonnes de classement", head.slice(4, 6).join(" / "));
    check(line.some((v: string) => /ZZ-TEST hall 2/i.test(v)) && line.some((v: string) => /Montage/i.test(v)),
      "la machine classée sort de l’export avec son sous-site et sa zone", line.slice(4, 6).join(" / "));
    const bySub = regWb.getWorksheet("4. Par sous-site")!;
    const flat4 = deaccent([...Array(bySub.rowCount).keys()].map(i => String((bySub.getRow(i + 1) as any).values ?? "")).join(" ").replace(/,/g, " "));
    check(/zz-test hall 2/.test(flat4) && /montage/.test(flat4),
      "la feuille « Par sous-site » compte bien le hall du test avec ses zones occupées", flat4.slice(0, 80));
  }
  const texts: string[] = [];
  regWb.getWorksheet("3. Couverture HSEE")!.eachRow(r => r.eachCell(c => texts.push(String(c.value ?? ""))));
  check(texts.some(t => /sans manuel|fonction de sécurité|Fiche validée/i.test(t)),
    "la feuille de couverture énumère les manquements attendus");
  check(texts.some(t => /ne revendique aucune certification/i.test(t)),
    "le registre rappelle lui aussi qu’il n’établit aucune certification");

  console.log("\n── F · l'écran du parc se rend, pas seulement l'API ──");
  const htmlRes = await fetch(`${BASE}/machines`, { headers: { cookie: hsee }, redirect: "manual" });
  const html = htmlRes.status === 200 ? await htmlRes.text() : "";
  check(htmlRes.status === 200 && /Parc machines/.test(html), "la page /machines répond en HTML à un compte autorisé", `HTTP ${htmlRes.status}`);
  check(/ZZ-TEST|MCH-WTNSB/.test(html), "la machine enregistrée apparaît dans le HTML rendu côté serveur");
  const detailRes = await fetch(`${BASE}/machines/${id}`, { headers: { cookie: hsee } });
  const detailHtml = await detailRes.text();
  check(detailRes.status === 200 && /Documents|Fiche de sécurité/.test(detailHtml),
    "la fiche machine (dossier, documents, documents générés) se rend côté serveur", `HTTP ${detailRes.status}`);
  const noCookie = await fetch(`${BASE}/machines`, { redirect: "manual" });
  check(noCookie.status === 307 || noCookie.status === 302, "sans session, la page est redirigée vers le login", `HTTP ${noCookie.status}`);

  console.log("\n── H · la langue du compte, l’A4 qu’elle habille, le tableau de bord en deux parties ──");
  {
    // H1 · le français est la langue de départ ; une valeur hors liste ne se substitue à rien
    check(DEFAULT_LANG === "fr", "la langue par défaut de la plateforme est le français");
    check(isLang("fr") && isLang("en"), "deux langues servies : fr et en");
    check(!isLang("de") && !isLang("ar") && !isLang(undefined) && !isLang(null), "une valeur hors liste n’est pas une langue de l’interface");
    check(pickLang(undefined) === "fr", "un compte sans préférence enregistrée lit en français");
    check(pickLang(null, "en") === "en", "le premier choix valide rencontré gagne, même en second candidat");
    check(pickLang("ar") === "fr", "l’arabe des mentions CLP ne devient pas la langue de l’interface");
    check(UI_LANGS.join(",") === "fr,en", "l’ordre des langues proposées est français puis anglais");

    // H2 · aucun libellé ne peut rester une clé à l'écran : t() rend la clé quand elle manque, ce
    // qu'aucun contrôle visuel ne montre. On relit donc les fichiers qui lisent ce dictionnaire — et
    // seulement eux, les autres écrans ont leur propre vocabulaire (les FDS gardent le leur).
    const fs2 = await import("fs");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const e of fs2.readdirSync(dir, { withFileTypes: true })) {
        const f = path.join(dir, e.name);
        if (e.isDirectory()) walk(f);
        else if (/\.(tsx|ts)$/.test(e.name)) files.push(f);
      }
    };
    walk(path.join(ROOT, "src"));
    const perFile = new Map<string, string[]>();
    const seen = new Set<string>();
    const usesDict = (src: string) => src.includes('lib/ui-lang') || src.includes('./ui-lang');
    for (const f of files) {
      const src = fs2.readFileSync(f, "utf8");
      if (!usesDict(src)) continue;
      const found = new Set<string>();
      for (const re of [/\bt\(\s*["']([^"']+)["']\s*[,)]/g, /\bpair\(\s*["']([^"']+)["']\s*[,)]/g,
                       /\bk=["']([^"']+)["']/g, /\bsub=["']([^"']+)["']/g]) {
        for (const m of src.matchAll(re)) if (/^[a-z][a-z0-9_.]*$/.test(m[1])) found.add(m[1]);
      }
      if (found.size) { for (const k of found) seen.add(k); perFile.set(path.relative(ROOT, f), [...found]); }
    }
    const missing: string[] = [];
    for (const [f, ks] of perFile) for (const k of ks) if (!UI[k]) missing.push(`${k} (${f})`);
    check(missing.length === 0,
      `les ${seen.size} clés appelées dans ${perFile.size} fichier(s) existent toutes dans le dictionnaire (${Object.keys(UI).length} entrées)`,
      missing.length ? `EN DÉFAUT : ${missing.slice(0, 8).join(", ")}` : "");
    // et les libellés de l'A4, enveloppés dans L("…") : cherchés par leur texte français dans la table
    // `p.*`, ils doivent tous y figurer, sinon la page imprimée reste muettement en français
    const exportSrc = fs2.readFileSync(path.join(ROOT, "src/lib/machine-export.ts"), "utf8");
    const frOf = new Set(Object.entries(UI).filter(([k]) => k.startsWith("p.")).map(([, e]) => e.fr));
    const printed = [...exportSrc.matchAll(/\bL\(\s*"([^"]+)"\s*\)/g)].map(m => m[1]);
    const orphanLabels = [...new Set(printed)].filter(x => !frOf.has(x));
    check(printed.length > 30 && orphanLabels.length === 0,
      `${new Set(printed).size} libellés imprimés passent par la table, chacun avec son équivalent anglais`,
      orphanLabels.length ? `EN DÉFAUT : ${orphanLabels.slice(0, 6).join(" | ")}` : `${printed.length} sites d’appel`);
    const frOnly = [...exportSrc.matchAll(/band\(\s*"([A-ZÀ-Ý][^"]{3,40})"/g)].map(m => m[1]).filter(x => !frOf.has(x));
    check(frOnly.length === 0, "aucun bandeau de l’A4 n’a été oublié hors de la table", frOnly.slice(0, 5).join(" | "));

    // H3 · les deux langues rendent un mot, et le dictionnaire n’est pas une copie du français
    let empty = 0;
    for (const [k, e] of Object.entries(UI)) {
      if (!String(e.fr ?? "").trim() || !String(e.en ?? "").trim()) empty++;
      if (t("fr", k) !== e.fr || t("en", k) !== e.en) empty++;
    }
    check(empty === 0, "chaque clé a son mot en français et en anglais, et t() les rend tels quels");
    const differing = Object.values(UI).filter(e => e.fr !== e.en).length;
    check(differing > Object.keys(UI).length * 0.5,
      "les libellés sont réellement bilingues, pas dupliqués", `${differing}/${Object.keys(UI).length} diffèrent`);
    check(t("fr", "p.ras") === "RAS" && t("en", "p.ras") === "N/A",
      "un libellé imprimé se lit dans les deux langues depuis la même entrée");
    check(t("fr", "marge.inexistante") === "marge.inexistante",
      "une clé absente se rend telle quelle : un libellé oublié se dénonce, il ne disparaît pas");
    check(pair("p.marque_type").fr === "Marque / type" && pair("p.marque_type").en === "Make / type",
      "pair() donne les deux langues d'une même légende, pour un écran qui doit rester bilingue");
    // une variable de libellé se substitue, et le français du gabarit reste unique dans la table
    check(t("fr", "nav.audit", { n: 3 }).length > 0, "t() accepte une interpolation sans perdre la clé");
    const frValues = Object.entries(UI).filter(([k]) => k.startsWith("p.")).map(([, e]) => e.fr);
    check(new Set(frValues).size === frValues.length,
      "deux libellés imprimés ne partagent pas le même texte français (la table se lit à l'envers)", `${frValues.length} libellés`);

    // H4 · le contrat en base : la préférence survit au changement de poste
    {
      const cols = db.prepare("PRAGMA table_info(users)").all() as any[];
      const c = cols.find(x => x.name === "lang");
      check(!!c, "les comptes portent leur langue (colonne users.lang)");
      check(!!c && c.notnull === 1, "la colonne est NOT NULL : une langue ne peut pas être absente d’un compte");
      check(!!c && String(c.dflt_value).includes("fr"), "le défaut en base est 'fr'");
      const out = db.prepare("SELECT COUNT(*) n FROM users WHERE lang NOT IN ('fr','en')").get() as any;
      check(Number(out?.n ?? 0) === 0, "aucun compte ne porte une langue hors liste");
    }

    // H5 · le sélecteur, par l'API : écriture en base, refus de ce qui n'est pas une langue, trace
    {
      const before = db.prepare("SELECT lang FROM users WHERE id = (SELECT id FROM users WHERE email = 'hsee@leoni.tn')").get() as any;
      const got = await (await fetch(`${BASE}/api/auth/lang`, { headers: { cookie: hsee } })).json();
      check(got.lang === (before?.lang ?? "fr") && (got.langs ?? []).join(",") === "fr,en",
        "GET /api/auth/lang renvoie la langue telle qu'elle est en base");
      const toEn = await fetch(`${BASE}/api/auth/lang`, {
        method: "POST", headers: { cookie: hsee, "content-type": "application/json" }, body: JSON.stringify({ lang: "en" }),
      });
      const toEnBody = await toEn.json().catch(() => ({}));
      const nowEn = db.prepare("SELECT lang FROM users WHERE email = 'hsee@leoni.tn'").get() as any;
      check(toEn.status === 200 && toEnBody.lang === "en" && nowEn?.lang === "en",
        "choisir EN s’écrit en base, pas seulement à l’écran");
      const auditRow = db.prepare("SELECT details FROM audit_log WHERE entity_type = 'user' AND action = 'update' ORDER BY id DESC LIMIT 1").get() as any;
      check(/langue/.test(String(auditRow?.details ?? "")), "le changement de langue est à la main courante", String(auditRow?.details ?? "").slice(0, 60));
      const badReq = await fetch(`${BASE}/api/auth/lang`, {
        method: "POST", headers: { cookie: hsee, "content-type": "application/json" }, body: JSON.stringify({ lang: "de" }),
      });
      const badBody = await badReq.json().catch(() => ({}));
      check(badReq.status === 400 && /Langue non prise en charge/.test(String(badBody.error)),
        "une langue que l’interface ne sait pas rendre est refusée, pas convertie en français", String(badBody.error ?? "").slice(0, 46));
      const anon2 = await fetch(`${BASE}/api/auth/lang`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lang: "en" }) });
      check(anon2.status === 401, "sans session, personne n’écrit de langue dans la base", `HTTP ${anon2.status}`);
      // la langue de l'autre compte n'a pas bougé : c'est bien une préférence par compte
      const other = db.prepare("SELECT lang FROM users WHERE email = 'admin@leoni.tn'").get() as any;
      check(["fr", "en"].includes(other?.lang), "un autre compte garde sa propre langue");
      await fetch(`${BASE}/api/auth/lang`, {
        method: "POST", headers: { cookie: hsee, "content-type": "application/json" },
        body: JSON.stringify({ lang: before?.lang ?? "fr" }),
      });
      const restored = db.prepare("SELECT lang FROM users WHERE email = 'hsee@leoni.tn'").get() as any;
      check(restored?.lang === (before?.lang ?? "fr"), "la langue du compte de test est rendue à son état d’avant essai");
    }

    // H6 · l'A4 : l'habillage suit la langue, le gabarit et le contenu restent
    {
      const { extractText, getDocumentProxy } = await import("unpdf");
      const deacc = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
      const sheet = async (lang: string) => {
        const res = await fetch(`${BASE}/api/machines/${id}/fiches/${ficheId}/export?fmt=pdf&gabarit=poste&lang=${lang}`, { headers: { cookie: hsee } });
        if (res.status !== 200) return { status: res.status, txt: "" };
        const { text } = await extractText(await getDocumentProxy(new Uint8Array(await res.arrayBuffer())), { mergePages: true });
        const raw = Array.isArray(text) ? text.join(" ") : String(text);
        return { status: res.status, txt: deacc(raw) };
      };
      const fr = await sheet("fr");
      const en = await sheet("en");
      check(fr.status === 200 && en.status === 200, "l’A4 « au poste » s’imprime dans les deux langues", `fr ${fr.status} · en ${en.status}`);
      const has = (hay: string, ...n: string[]) => n.every(x => hay.includes(x));
      // les bandeaux s'impriment en capitales (le gabarit le veut) : c'est sous cette forme qu'on les relit
      const missIn = (hay: string, ...n: string[]) => n.filter(x => !hay.includes(x));
      // les bandeaux s'impriment en capitales (le gabarit le veut) : c'est sous cette forme qu'on les relit
      const FR_BANDS = ["FICHE SECURITE AU POSTE DE TRAVAIL", "Marque / type", "Description de poste", "Emplacement", "LEGENDE",
        "PHOTO DU POSTE", "EQUIPEMENT DE PROTECTION INDIVIDUELLE OBLIGATOIRE (EPI)", "SECOURS", "INCENDIE",
        "CONSIGNES GENERALES", "CONSIGNES PARTICULIERES", "Mise a jour le", "Page 1 sur 1"];
      const EN_BANDS = ["WORKSTATION SAFETY SHEET", "Make / type", "Station description", "Location", "LEGEND",
        "STATION PHOTO", "PERSONAL PROTECTIVE EQUIPMENT (PPE)", "RESCUE", "FIRE", "GENERAL INSTRUCTIONS",
        "STATION-SPECIFIC INSTRUCTIONS", "Updated", "Page 1 of 1"];
      check(has(fr.txt, ...FR_BANDS), "le français de l’A4 reste mot pour mot le gabarit de l’annexe 5, légendes comprises",
        missIn(fr.txt, ...FR_BANDS).join(" | ").slice(0, 90));
      check(has(en.txt, ...EN_BANDS), "l’anglais rend les mêmes cases, aux mêmes places",
        missIn(en.txt, ...EN_BANDS).join(" | ").slice(0, 90));
      check(!has(fr.txt, "WORKSTATION SAFETY SHEET", "PERSONAL PROTECTIVE EQUIPMENT") && !has(en.txt, "PHOTO DU POSTE", "EQUIPEMENT DE PROTECTION"),
        "la langue demandée remplace bien la légende, dans un sens comme dans l’autre");
      const digits = (x: string) => (x.match(/\d{4,8}/g) ?? []).sort().join(",");
      check(digits(fr.txt) === digits(en.txt), "les numéros d’urgence sont les mêmes dans les deux langues", digits(fr.txt) || "aucun numéro sur cette fiche");
      // ce qui a été validé doit se retrouver sur les deux pages : c'est la seule invariance qui compte,
      // et elle se lit ligne à ligne — la mise en page, elle, est mesurée et peut tronquer un renvoi
      const posted = JSON.parse(String((db.prepare("SELECT poste FROM machine_fiches WHERE id = ?").get(ficheId) as any)?.poste ?? "{}"));
      const lines = [...(posted.generales ?? []), ...(posted.particulieres ?? []), ...(posted.hazards ?? [])]
        .map((x: any) => deacc(String(x?.text ?? x ?? ""))).filter(x => x.length > 24).slice(0, 12);
      const absentFr = lines.filter(x => !fr.txt.includes(x));
      const absentEn = lines.filter(x => !en.txt.includes(x));
      check(lines.length >= 6 && !absentFr.length && !absentEn.length,
        "les consignes et dangers validés se relisent à l'identique sur la page française et sur l’anglaise",
        `${lines.length} lignes comparées` + (absentFr.length || absentEn.length ? ` — absentes : fr ${absentFr.length} / en ${absentEn.length}` : ""));

      // et la classe Excel du même document suit la langue, sans changer une ligne de données
      const xfr = await (await fetch(`${BASE}/api/machines/${id}/fiches/${ficheId}/export?fmt=xlsx&gabarit=poste&lang=fr`, { headers: { cookie: hsee } })).arrayBuffer();
      const xen = await (await fetch(`${BASE}/api/machines/${id}/fiches/${ficheId}/export?fmt=xlsx&gabarit=poste&lang=en`, { headers: { cookie: hsee } })).arrayBuffer();
      const wbfr = await xlsx(new ExcelJS.Workbook(), new Uint8Array(xfr));
      const wben = await xlsx(new ExcelJS.Workbook(), new Uint8Array(xen));
      check(wbfr.worksheets[0].name === "1. Fiche au poste" && wben.worksheets[0].name === "1. Station sheet",
        "la feuille du classeur porte le nom attendu dans chaque langue", `${wbfr.worksheets[0].name} / ${wben.worksheets[0].name}`);
      const row4 = (wb: ExcelJS.Workbook) => (wb.worksheets[1].getRow(4).values as any[]).slice(1).map(v => String(v ?? ""));
      check(row4(wbfr).join("|") === "Bloc|Repère|Cellule|Contenu|Origine|Référence / source" &&
        row4(wben).join("|") === "Block|Item|Cell|Content|Origin|Reference / source",
        "les en-têtes de colonnes se traduisent, la ligne de données reste");
      const rowCount = (wb: ExcelJS.Workbook) => wb.worksheets[0].rowCount;
      check(rowCount(wbfr) === rowCount(wben), "le classeur garde le même nombre de lignes dans les deux langues", `${rowCount(wbfr)}`);
      // la langue du compte, sans rien demander : c'est elle qui guide l'impression
      const byAccount = await fetch(`${BASE}/api/machines/${id}/fiches/${ficheId}/export?fmt=pdf&gabarit=poste`, { headers: { cookie: hsee } });
      check(byAccount.status === 200, "un A4 demandé sans ?lang= se rend quand même, à la langue du compte");
      const { text: txtAuto } = await extractText(await getDocumentProxy(new Uint8Array(await byAccount.arrayBuffer())), { mergePages: true });
      check(deacc(Array.isArray(txtAuto) ? txtAuto.join(" ") : String(txtAuto)).includes("PHOTO DU POSTE"),
        "et prend la langue enregistrée sur le compte, ici le français");
    }

    // H7 · le tableau de bord en deux parties : Chimie, puis Machines — et la seconde dit le vrai du registre
    {
      const dash = await (await fetch(`${BASE}/api/dashboard?site=WTNSB`, { headers: { cookie: hsee } })).json();
      const reg = await (await fetch(`${BASE}/api/machines?site=WTNSB&limit=500&page=1`, { headers: { cookie: hsee } })).json();
      // le registre s'exporte par pages de 500 lignes : comparer un total à une page serait une faute de mesure.
      // Toutes les lignes sont relues, page par page — et le compte des pages se vérifie au passage
      const items: any[] = [...(reg.items ?? [])];
      const totalReg = Number(reg.total ?? items.length);
      for (let page = 2; items.length < totalReg && page <= 20; page++) {
        const next = await (await fetch(`${BASE}/api/machines?site=WTNSB&limit=500&page=${page}`, { headers: { cookie: hsee } })).json();
        const plus: any[] = next.items ?? [];
        if (!plus.length) break;
        items.push(...plus);
      }
      check(items.length === totalReg, "le registre paginé se relit en entier : aucune machine perdue entre les pages", `${items.length} lignes lues sur ${totalReg}`);
      const m = dash.machines;
      check(!!m, "le tableau de bord renvoie son bloc Machines");
      if (m) {
        check(Number(m.total) === Number(reg.total), "la partie Machines compte exactement les machines du registre", `${m.total} contre ${reg.total}`);
        check(Number(m.unclassified) === items.filter(it => !it.subsite_id || !it.zone_id).length,
          "les non classées sont comptées comme le registre les filtre", `${m.unclassified} au tableau de bord`);
        check(Number(m.no_manual) === items.filter(it => !it.manual_count).length, "les machines sans manuel, comme le registre les liste");
        check(Number(m.check_due) >= items.filter(it => it.next_check_at && it.next_check_at <= new Date().toISOString().slice(0, 10)).length,
          "les vérifications à faire couvrent au moins celles échues", `${m.check_due}`);
        check((m.sites ?? []).every((code: string) => code === "WTNSB"), "le bloc machines reste dans le périmètre demandé", (m.sites ?? []).join(","));
        check((m.gaps ?? []).every((g: any) => (g.why ?? []).length), "un écart remonté dit pourquoi il gêne l’affichage au poste");
        check((m.by_subsite ?? []).reduce((s: number, g: any) => s + Number(g.n), 0) === Number(m.total),
          "le comptage par sous-site ne perd ni ne double aucune machine");
        const keys = ["dash.part_chemicals", "dash.part_machines", "dash.m_machines", "dash.m_no_manual", "dash.m_fiche_draft", "dash.m_unclassified", "dash.m_check_due", "dash.m_gaps"];
        check(keys.every(k => UI[k] && UI[k].fr !== k && UI[k].en !== k), "les deux parties et leurs compteurs ont leur mot dans les deux langues");
      }
      const dashSrc = (await import("fs")).readFileSync(path.join(ROOT, "src/app/(app)/dashboard/DashboardClient.tsx"), "utf8");
      const parts = [...dashSrc.matchAll(/<PartHeader k="([^"]+)" sub="([^"]+)"/g)].map(x => [x[1], x[2]]);
      check(parts.length === 2 && parts[0][0] === "dash.part_chemicals" && parts[1][0] === "dash.part_machines",
        "le tableau de bord annonce exactement deux parties, Chimie puis Machines");
      const frozen = dashSrc.match(/(?:title|subtitle|centerLabel)=["'][A-ZÀ-Ý][^"']{6,}["']/g) ?? [];
      check(frozen.length === 0, "plus aucun libellé figé dans le code du tableau de bord", frozen.slice(0, 3).join(" / "));
      check(/MachinesPart/.test(dashSrc) && /data\?\.machines/.test(dashSrc), "la partie Machines est branchée sur le payload de l’API");
      const apiSrc = (await import("fs")).readFileSync(path.join(ROOT, "src/app/api/dashboard/route.ts"), "utf8");
      check(/dashboardParc\(user, site\)/.test(apiSrc), "le bloc machines est calculé sur le périmètre du compte, pas sur un choix de l’écran");
    }

    // H8 · d'où vient la langue d'un document : la demande explicite, sinon le compte qui imprime
    {
      const route = (await import("fs")).readFileSync(
        path.join(ROOT, "src/app/api/machines/[id]/fiches/[ficheId]/export/route.ts"), "utf8");
      const exportLib = (await import("fs")).readFileSync(path.join(ROOT, "src/lib/machine-export.ts"), "utf8");
      check(/searchParams\.get\("lang"\)/.test(route) && /\?\s*asked\s*:\s*\(\(user as any\)\?\.lang/.test(route),
        "l’export retient la langue demandée, et à défaut celle du compte qui imprime");
      check(/logo, lang \};/.test(route) && /gabarit === \"fiche\"/.test(route) && /, 410\);/.test(route),
        "un seul gabarit subsiste, donc la langue est portée sans condition — et l'analyse retirée répond 410 motivé");
      check(/\?\s*\(gabarit === \"poste\"\)/.test(route) === false,
        "plus de condition sur le gabarit pour décider de la langue : il n'y a plus qu'un document à traduire");
      const wired = (exportLib.match(/const L = posteLabels\(input\.lang\)/g) ?? []).length;
      check(wired === 2, "le PDF et le classeur du même A4 lisent la langue au même endroit", `${wired} builders instrumentés`);
      check(/export function posteLabels/.test(exportLib) && /POSTE_BY_FR\[fr\]/.test(exportLib),
        "la table se lit à l’envers par le texte français : le français rendu est donc mot pour mot l’original");
      const ficheLang = (exportLib.match(/posteLabels/g) ?? []).length;
      check(ficheLang <= 6, "l’analyse complète (gabarit « fiche ») n’est pas touchée : rien n’est traduit à la légère", `${ficheLang} mentions`);
    }
  }

  console.log("\n── I · le gabarit de l'annexe 5, les trois écrans du parc et la colonne de gauche ──");
  {
    const fs3 = await import("fs");
    const exportSrc = fs3.readFileSync(path.join(ROOT, "src/lib/machine-export.ts"), "utf8");

    // I1 · les quatre repères que l'annexe pose sur sa page, relus sur la nôtre
    check(/export const POSTE_GABARIT_ETAT = "08\.2023";/.test(exportSrc) && /POSTE_GABARIT_REF = "IT TN 3501 · Annexe 5"/.test(exportSrc),
      "l'état et la référence du gabarit suivi sont écrits une fois, dans le code, pas recopiés à la main");
    const sheetFr = await (await fetch(`${BASE}/api/machines/${id}/fiches/${ficheId}/export?fmt=pdf&gabarit=poste&lang=fr`, { headers: { cookie: hsee } }));
    const { extractText, getDocumentProxy } = await import("unpdf");
    const flat = async (res: Response) => {
      const { text } = await extractText(await getDocumentProxy(new Uint8Array(await res.arrayBuffer())), { mergePages: true });
      const raw = Array.isArray(text) ? text.join(" ") : String(text);
      return raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
    };
    const txtFr = await flat(sheetFr);
    check(/EQUIPEMENT DE PROTECTION INDIVIDUELLE OBLIGATOIRE \(EPI\)/.test(txtFr),
      "la rubrique EPI porte le titre de l'annexe, pas un raccourci inventé");
    check(/Etat 08\.2023/.test(txtFr) && /Page 1 sur 1/.test(txtFr),
      "le coin d'état de l'annexe est repris : Page 1 sur 1 · Etat 08.2023");
    check(/Mise a jour le \d{2}\/\d{4}/.test(txtFr) && /Date de creation \d{4}-\d{2}-\d{2}/.test(txtFr)
      && /Derniere modification \d{4}-\d{2}-\d{2}/.test(txtFr) && /version [\d.]+/.test(txtFr) && / par /.test(txtFr),
      "les cinq repères de suivi de l'annexe sont là : mise à jour, création, modification, version, par");
    // I1 bis · les deux repères annotés sur la photo, la ligne d'approbation, et leur traduction
    check(/bouton d.arret d.urgence/i.test(txtFr) && /bouton de mise en marche/i.test(txtFr),
      "l'annexe annotate la photo avec les deux boutons : la page générée les nomme aussi");
    check(/a relever sur le poste/i.test(txtFr),
      "un repère non saisi au dossier est annoncé comme à relever — la page ne place pas un arrêt d'urgence que personne n'a observé");
    check(/validation : Technique \/ process owner \/ HSEE/.test(txtFr),
      "la ligne d'approbation de l'annexe est reprise telle quelle : Technique / process owner / HSEE");
    const txtEn = await flat(await fetch(`${BASE}/api/machines/${id}/fiches/${ficheId}/export?fmt=pdf&gabarit=poste&lang=en`, { headers: { cookie: hsee } }));
    check(/Emergency stop button/.test(txtEn) && /Machine start button/.test(txtEn),
      "les deux repères se impriment dans la langue demandée, pas seulement en français");
    check(/approval: technique \/ process owner \/ HSEE/.test(txtEn),
      "la ligne d'approbation suit la langue de l'impression");
    check(!/pas de photo dans le dossier machine|photo illisible/.test(txtEn) && /no photo in the machine file|unreadable photo/.test(txtEn),
      "l'état du cadre photo était la dernière phrase française d'une page anglaise : elle se traduit désormais");
    const beforeButtons = await (await fetch(`${BASE}/api/machines/${id}`, { headers: { cookie: hsee, connection: "close" } })).json();
    check(typeof (beforeButtons as any).machine?.stop_button_at === "string" && typeof (beforeButtons as any).machine?.start_button_at === "string",
      "le registre relit les deux emplacements de boutons : la colonne existe, la fiche la trouve à la génération");
    const btnBody = JSON.stringify({ stop_button_at: "pupitre avant droit", start_button_at: "coffret latéral" });
    const wroteBtn = await (await fetch(`${BASE}/api/machines/${id}`, {
      method: "PATCH", headers: { cookie: hsee, "content-type": "application/json", connection: "close" }, body: btnBody,
    }));
    check(wroteBtn.status === 200, "les deux repères s'écrivent par le même PATCH que le reste du registre", `HTTP ${wroteBtn.status}`);
    const back = await (await fetch(`${BASE}/api/machines/${id}`, { headers: { cookie: hsee, connection: "close" } })).json();
    check((back as any).machine?.stop_button_at === "pupitre avant droit" && (back as any).machine?.start_button_at === "coffret latéral",
      "un repère saisi au dossier revient tel quel — la page au poste ne le réécrit pas");
    // La page A4 est un instantané du dossier : un repère saisi après la génération n'y figure pas, il
    // faut régénérer. C'est ce que l'on vérifie ici — et que la version affichée ne change pas toute seule.
    const reGen = await fetch(`${BASE}/api/machines/${id}/generate`, {
      method: "POST", headers: { cookie: hsee, "content-type": "application/json", connection: "close" },
      body: JSON.stringify({ ai: false }),
    });
    const reGenBody = await reGen.json().catch(() => ({}));
    check(reGen.status === 201, "le dossier modifié se régénère sur demande", `HTTP ${reGen.status}`);
    const newestBtn = db.prepare("SELECT id FROM machine_fiches WHERE machine_id = ? ORDER BY id DESC LIMIT 1").get(id) as any;
    const txtFrBtn = await flat(await fetch(`${BASE}/api/machines/${id}/fiches/${newestBtn.id}/export?fmt=pdf&gabarit=poste&lang=fr`, { headers: { cookie: hsee } }));
    check(/Bouton d.arret d.urgence : pupitre avant droit/.test(txtFrBtn) && /Bouton de mise en marche : coffret lateral/.test(txtFrBtn),
      "après régénération, la page A4 porte les deux repères à l'endroit saisi au dossier",
      `fiche ${newestBtn.id} · v${reGenBody?.version ?? "?"}`);
    const txtFrOld = await flat(await fetch(`${BASE}/api/machines/${id}/fiches/${ficheId}/export?fmt=pdf&gabarit=poste&lang=fr`, { headers: { cookie: hsee } }));
    check(!/pupitre avant droit/.test(txtFrOld),
      "la version déjà validée ne mute pas quand le dossier change : elle reste l'instantané de sa génération");
    await fetch(`${BASE}/api/machines/${id}`, {
      method: "PATCH", headers: { cookie: hsee, "content-type": "application/json", connection: "close" },
      body: JSON.stringify({ stop_button_at: "", start_button_at: "" }),
    });

    {
      const garde = String(ficheOne?.item?.poste?.classification ?? "").trim();
      check(garde ? txtFr.includes(garde) : !/\[Internal\]/.test(txtFr),
        "le mot de garde de la pièce d'origine se recopie sur la page générée, sans en inventer un",
        garde ? garde : "aucun mot de garde sur cette fiche — la page n'en imprime pas");
    }

    // I2 · les neuf types de documents : le libellé de la plateforme ne contredit pas le référentiel
    for (const k of MACHINE_DOC_KINDS) {
      const fr = UI[`mdk.${k}`];
      check(!!fr && fr.fr === DOC_KIND_FR[k]?.label, `le type « ${k} » a le même mot en français que le référentiel`, fr ? fr.en : "clé mdk absente");
    }

    // I3 · les trois écrans machines, par leurs vraies routes
    const vues = await (await fetch(`${BASE}/api/machine-park?vue=fiches`, { headers: { cookie: hsee } })).json();
    const lignes = (vues.items ?? []).find((r: any) => Number(r.id) === id);
    const newest = db.prepare("SELECT id, status, version FROM machine_fiches WHERE machine_id = ? ORDER BY id DESC LIMIT 1").get(id) as any;
    check(!!lignes && Number(lignes.fiche_id) === Number(newest?.id) && lignes.fiche_status === newest?.status,
      "l'écran « fiches au poste » relit exactement la fiche la plus récente du registre, sans second comptage",
      `${lignes?.fiche_id} · ${lignes?.fiche_status} contre ${newest?.id} · ${newest?.status}`);
    check(Number(vues.summary?.total) === Number(vues.items?.length),
      "le résumé de l'écran compte bien les lignes qu'il affiche", `${vues.summary?.total}`);
    const docs = await (await fetch(`${BASE}/api/machine-park?vue=documents&type=manual`, { headers: { cookie: hsee } })).json();
    const zz = (docs.items ?? []).find((d: any) => Number(d.machine_id) === id);
    check(!!zz && /ZZ-TEST/.test(String(zz.title)) && Number(zz.pages) > 0,
      "l'écran « manuels & fiches techniques » montre le manuel joint, lu par le moteur",
      zz ? `${zz.pages} p. · ${zz.text_chars} car.` : "absent");
    check((docs.items ?? []).every((d: any) => d.site_code === "WTNSB"), "la liste des documents reste dans la plante du compte");
    const onlyNo = await (await fetch(`${BASE}/api/machine-park?vue=documents&sans_manuel=1`, { headers: { cookie: hsee } })).json();
    check((onlyNo.items ?? []).every((d: any) => Number(d.machine_id) !== id),
      "le filtre « machines sans manuel » exclut celles qui en ont un", `${(onlyNo.items ?? []).length} ligne(s)`);
    const badVue = await fetch(`${BASE}/api/machine-park?vue=potins`, { headers: { cookie: hsee } });
    const badVueBody = await badVue.json().catch(() => ({}));
    check(badVue.status === 400 && /Vue attendue/.test(String(badVueBody.error)), "une vue inconnue est refusée en français");
    const anonVue = await fetch(`${BASE}/api/machine-park?vue=fiches`);
    check(anonVue.status === 401, "sans session, les vues d'ensemble du parc ne se lisent pas");
    for (const page of ["/machines/fiches", "/machines/documents", "/machines/emplacements"]) {
      const res = await fetch(`${BASE}${page}`, { headers: { cookie: hsee } });
      const html = res.status === 200 ? await res.text() : "";
      const visible = html.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " ");
      check(res.status === 200 && /Fiches au poste|Manuels|Sous-sites/.test(html), `l'écran ${page} se rend côté serveur`, `HTTP ${res.status}`);
      check(!/\b(mx|mdk|dash|title|nav)\.[a-z_0-9]+/.test(visible), `${page} n'affiche aucune clé de dictionnaire`);
    }

    // I4 · la colonne de gauche : les deux familles au même poids
    {
      const nav = fs3.readFileSync(path.join(ROOT, "src/components/sidebar.tsx"), "utf8");
      const groups = [...nav.matchAll(/title: t\('(nav\.[a-z]+)'\), items: \[([\s\S]*?)\n    \]|title: t\('(nav\.[a-z]+)'\), items: \[([\s\S]*?)\]/g)];
      const count = (name: string) => {
        const i = nav.indexOf(`t('${name}')`);
        if (i < 0) return -1;
        const j = nav.indexOf("title:", i + 10);
        const stop = j < 0 ? nav.length : j;
        return (nav.slice(i, stop).match(/href: '/g) ?? []).length;
      };
      const chem = count("nav.chemicals");
      const mach = count("nav.machines");
      check(chem > 0 && mach > 0 && chem - mach <= 1,
        "le menu pèse pareil des deux côtés : chimie et machines sont au même niveau", `${chem} entrée(s) chimie · ${mach} entrée(s) machines`);
      check(/href: '\/machines\/documents'/.test(nav) && /href: '\/machines\/fiches'/.test(nav) && /href: '\/machines\/emplacements'/.test(nav),
        "les trois écrans du parc sont atteignables depuis le menu, pas seulement depuis le registre");
      check(/Deux familles, deux colonnes de même poids/.test(nav), "l'équilibre est écrit dans le code, avec sa raison");
      const keys = [...nav.matchAll(/t\('(nav\.[a-z_]+)'\)/g)].map(m => m[1]);
      check(keys.every(k => UI[k]), "toutes les lignes du menu ont leur mot dans les deux langues", `${keys.length} libellés`);
    }
  }

  console.log("\n── G · le nettoyage laisse la base telle qu’elle était ──");
  const stored = await (await fetch(`${BASE}/api/machines/${id}/documents`, { headers: { cookie: hsee } })).json();
  const filePath = String(stored.items?.[0]?.file_path ?? "");
  const fileOnDisk = path.join(ROOT, "data", "uploads", path.basename(filePath));
  check(!!filePath && fs.existsSync(fileOnDisk), "pendant le test, le manuel est bien sur le disque", path.basename(filePath));
  db.close();

  await fetch(`${BASE}/api/machines/${id}`, { method: "DELETE", headers: { cookie: hsee } });
  // le référentiel créé pendant la recette repart avec la machine : la base doit revenir à son état d'avant
  for (const areaId of zzAreas) {
    await fetch(`${BASE}/api/machine-areas/${areaId}`, { method: "DELETE", headers: { cookie: hsee } });
  }
  zzAreas = [];
  const db2 = new Database(DB, { readonly: true });
  const recount = (t: string) => Number((db2.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as any)?.n ?? 0);
  const tables = ["machines", "machine_documents", "machine_fiches", "machine_checklists", "machine_areas"];
  check(JSON.stringify(tables.map(recount)) === JSON.stringify(beforeTables),
    "la suppression laisse la base exactement dans son état d’avant test", `${tables.map(recount).join("/")} contre ${beforeTables.join("/")}`);
  check(recount("machines") === beforeTables[0], "aucune machine de test ne subsiste au registre");
  check(!fs.existsSync(fileOnDisk), "le fichier du manuel retiré disparaît du disque");
  const auditAfter = recount("audit_log");
  check(auditAfter > auditBefore, "la main courante a gardé la trace de tout le parcours", `+${auditAfter - auditBefore} lignes`);
  const orphans = Number((db2.prepare("SELECT COUNT(*) n FROM machine_documents d LEFT JOIN machines m ON m.id = d.machine_id WHERE m.id IS NULL").get() as any)?.n ?? 0);
  check(orphans === 0, "aucun document orphelin après la suppression en cascade");
  const stale = Number((db2.prepare("SELECT COUNT(*) n FROM machines WHERE name LIKE ?").get(`${MARK}%`) as any)?.n ?? 0);
  check(stale === 0, "le nom de test a bien disparu de toutes les tables machines");
  check(Number((db2.prepare("SELECT COUNT(*) n FROM users WHERE email LIKE 'zz-test%'").get() as any)?.n ?? 0) === 0,
    "aucun compte de test ne subsiste après le parcours");
  db2.close();
}

/* ------------------------------------------------------------------ J · langue à l'écran */

/** Les chaînes françaises que le code rend lui-même, avec les fichiers qui les appellent. */
function screenLiterals(): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== "node_modules" && e.name !== ".next") walk(f); continue; }
      if (!/\.tsx$/.test(e.name)) continue;
      // les deux styles de guillemets comptent : un composant qui écrirait tr('…') au lieu de tr("…")
      // ne doit pas pouvoir échapper au contrôle des traductions — c'est exactement par là qu'un écran
      // entier restait français
      for (const m of fs.readFileSync(f, "utf8").matchAll(/\btr\(\s*(["'])((?:(?!\1)[^\\]|\\.)*)\1/g)) {
        const fr = m[2].replace(/\\"/g, '"').replace(/\\'/g, "'");
        const at = path.relative(ROOT, f);
        const list = out.get(fr) ?? [];
        if (!list.includes(at)) list.push(at);
        out.set(fr, list);
      }
    }
  };
  walk(path.join(ROOT, "src"));
  return out;
}

/**
 * Toute chaîne écrite en clair dans un écran, `tr()` ou non. Sert au seul contrôle des traductions
 * qui dorment : une clé de `SCREEN_EN` doit correspondre à une chaîne réellement présente dans le
 * code — sinon c'est un libellé supprimé de l'écran, et sa traduction part avec lui.
 */
let literalsInCode = new Set<string>();
function collectLiteralsInCode() {
  if (literalsInCode.size) return literalsInCode;
  const set = new Set<string>();
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== "node_modules" && e.name !== ".next") walk(f); continue; }
      if (!/\.tsx?$/.test(e.name) || f.endsWith("ui-lang.ts")) continue;
      const s = fs.readFileSync(f, "utf8");
      for (const m of s.matchAll(/(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')/g)) {
        const v = (m[1] ?? m[2] ?? "").replace(/\\(["'])/g, "$1");
        if (v.length > 2) set.add(v);
      }
      for (const m of s.matchAll(/>\s*([^<>{}\n]{3,200}?)\s*</g)) set.add(m[1].trim());
    }
  };
  walk(path.join(ROOT, "src"));
  literalsInCode = set;
  return set;
}

/**
 * J · la langue choisie à droite du sélecteur doit vider l'écran de français.
 *
 * Le dictionnaire `UI` couvre les libellés rangés par clé ; `SCREEN_EN` couvre ce que les écrans du
 * parc machines (et quelques autres) écrivent en clair dans le JSX. Les deux chemins sont gardés :
 * ici le second. La table est indexée par la chaîne française exacte, donc une traduction absente
 * se voit à l'écran en français — ce qui est tolérable une seconde, mais pas livré. D'où les deux
 * contrôles miroir : toute chaîne `tr()` a sa clé, toute clé sert encore quelque part.
 */
async function sectionJ(offline: boolean) {
  console.log("\n── J · aucun mot français ne survit quand la langue choisie est EN ──");
  const used = screenLiterals();
  const keys = Object.keys(SCREEN_EN);
  /* Une clé n'est « orpheline » que si rien ne la réclame. Les libellés des référentiels sont rendus
   * par valeur de table — `tr(FAMILY_FR[x].label)` — donc ils comptent comme utilisés ici. */
  const REFERENTIAL = [
    ...MACHINE_FAMILIES.map(f => FAMILY_FR[f]?.label ?? ""),
    ...MACHINE_STATUSES.map(x => STATUS_FR[x] ?? ""),
    ...Object.keys(DOC_KIND_FR).map(k => DOC_KIND_FR[k].label),
    ...(Object.keys(AREA_KIND_FR) as (keyof typeof AREA_KIND_FR)[]).flatMap(k => [AREA_KIND_FR[k].label, AREA_KIND_FR[k].one, AREA_KIND_FR[k].who]),
  ].filter(Boolean);
  const referential = new Set(REFERENTIAL);
  const missing = [...used.keys()].filter(k => !(k in SCREEN_EN));
  check(missing.length === 0,
    "toute chaîne rendue en clair par un écran a son pendant anglais dans SCREEN_EN",
    missing.length ? `${missing.length} absente(s) : ${missing.slice(0, 3).map(k => `« ${k.slice(0, 44)} »`).join(" · ")}` : `${used.size} chaînes, toutes traduites`);
  const inCode = collectLiteralsInCode();
  const orphans = keys.filter(k => !used.has(k) && !referential.has(k) && !inCode.has(k));
  check(orphans.length === 0,
    "aucune traduction ne dort dans la table : toute clé de SCREEN_EN est une chaîne réellement écrite dans un écran ou dans un référentiel",
    orphans.length ? `${orphans.length} orpheline(s) : ${orphans.slice(0, 3).map(k => `« ${k.slice(0, 44)} »`).join(" · ")}` : "table et code au même nombre");
  check(keys.every(k => screenLabel("fr", k) === k),
    "en français, tr() rend la chaîne d'origine au caractère près — la traduction ne réécrit jamais l'écran");
  const vars = (x: string) => (x.match(/\{[a-zA-Z0-9_]+\}/g) ?? []).sort().join(",");
  check(keys.every(k => vars(k) === vars(SCREEN_EN[k])),
    "les espaces de variables d'un libellé sont les mêmes dans les deux langues — pas d'interpolation perdue à la traduction");
  // Une valeur identique à la clé n'est pas un oubli si le mot s'écrivent pareil dans les deux langues ;
  // c'est une exception écrite, et elle est courte.
  const SAME = new Set(["Machine", "Docs", "Identification", "Version", "Photo", "Total", "Copie", "HYDROTEC GmbH", "PH-40/210", "SN-2019-0431"]);
  const untranslated = keys.filter(k => SCREEN_EN[k] === k && !SAME.has(k));
  check(untranslated.length === 0,
    "un libellé laissé tel quel en anglais est une exception nommée dans le test, jamais un silence",
    untranslated.slice(0, 3).map(k => `« ${k.slice(0, 44)} »`).join(" · "));

  // Les référentiels du parc rendent leurs libellés par valeur de table, pas par littéral : la table
  // d'écran doit les couvrir aussi, sinon l'anglais s'arrête aux chaînes écrites dans le JSX.
  const refMissing = REFERENTIAL.filter((v: string) => !(v in SCREEN_EN));
  check(refMissing.length === 0,
    "les libellés des référentiels du parc — familles, états, types de document, kinds d'emplacement — ont tous leur traduction d'écran",
    refMissing.length ? `${refMissing.length} sans traduction : ${refMissing.slice(0, 4).map(k => `« ${k} »`).join(" · ")}` : `${REFERENTIAL.length} valeurs de table couvertes`);

  if (offline) {
    console.log("   (la preuve à l'écran demande le serveur — ignorée en --offline)");
    return;
  }

  // Le compte de test lit sa langue en base : on la relève, on la change, on la rend telle quelle.
  const cookie = await login("admin@leoni.tn", "Admin@2026!");
  const H = { cookie, connection: "close" } as Record<string, string>;
  const before = await (await fetch(`${BASE}/api/auth/lang`, { headers: H })).json();
  const restore = String((before as any)?.lang ?? DEFAULT_LANG);
  const setLang = async (lang: string) => {
    const r = await fetch(`${BASE}/api/auth/lang`, {
      method: "POST", headers: { "content-type": "application/json", ...H }, body: JSON.stringify({ lang }),
    });
    check(r.status === 200, `la préférence du compte passe à « ${lang} » et s'écrit en base`, `HTTP ${r.status}`);
  };
  const visible = async (p: string) => {
    const html = await (await fetch(`${BASE}${p}`, { headers: H })).text();
    return html.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, "|")
      .replace(/&#x27;|&apos;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
  };
  const PAIRS: [string, string][] = [
    ["Enregistrer une machine", "Register a machine"],
    ["Recharger", "Reload"],
    ["Emplacements du parc", "Park locations"],
    ["Sous-sites", "Sub-sites"],
    ["Machine de production", "Production machine"],
  ];
  await setLang("en");
  const regEn = await visible("/machines");
  for (const [fr, en] of PAIRS) {
    check(regEn.includes(en) && !regEn.includes(fr),
      `registre rendu en anglais : « ${en} » à l'écran, « ${fr} » n'y est plus`,
      `anglais présent ${regEn.includes(en)} · français resté ${regEn.includes(fr)}`);
  }
  const areasEn = await visible("/machines/emplacements");
  check(!/Propre à la plante|Commune à toutes les plantes|Le classement que le registre/.test(areasEn),
    "le référentiel d'emplacements ne rend plus un mot de français sous EN");
  const alertsEn = await visible("/alerts");
  check(!/Vider la file|Marquer envoyé|aucun relais configuré|zone\(s\) en attente/.test(alertsEn),
    "la page d'alertes suit la langue du compte, elle aussi");
  const docsEn = await visible("/machines/documents");
  check(!/Téléversement|Aucun document au dossier|Joindre le manuel/.test(docsEn),
    "le dossier documentaire du parc suit la langue du compte");
  await setLang("fr");
  const regFr = await visible("/machines");
  for (const [fr] of PAIRS) {
    check(regFr.includes(fr), `en français, l'écran est rendu inchangé : « ${fr} »`);
  }
  check(!/Register a machine|Process zone/.test(regFr),
    "le français ne reçoit pas les ajouts de la traduction — un seul chemin de rendu par langue");
  if (restore !== "fr") await setLang(restore);
}

/* ------------------------------------------------------------------ K · le corpus de pictogrammes de danger */

/**
 * K · la page au poste montre des pictogrammes, et ils viennent d\u0027un corpus, pas d\u0027un coup de pinceau.
 *
 * Un pictogramme de sécurité est une donnée réglementaire : ISO 7010 définit le signe, l\u0027étiquette et
 * le sens. Ce que ce contrôle garantit, dans cet ordre : le fichier généré est jouable (chimique, pas
 * décoratif), chaque signe cite sa source et sa licence, la table de correspondance ne promet aucun
 * signe qui n\u0027existe pas, et un risque qu\u0027aucun signe ne décrit reste *sans* signe — la page ne
 * remplace pas un message absent par le triangle générique.
 */
function sectionK() {
  console.log("\n── K · le corpus ISO 7010 des dangers, et ce qu\u0027il autorise à imprimer ──");
  const keys = Object.keys(WARN_SIGN_LABELS) as WarnSignKey[];
  check(keys.length >= 18, "le corpus porte les signes des dangers de machine", `${keys.length} signes`);
  const badArt: string[] = [];
  const badBox: string[] = [];
  for (const k of keys) {
    const art = WARN_SIGNS[k];
    if (!art || !art.pieces.length) { badArt.push(`${k}: artwork absent`); continue; }
    if (!art.pieces.some(x => x.fill === "frame")) badArt.push(`${k}: pas de cadre (le triangle jaune)`);
    for (const pc of art.pieces) {
      const d = pc.d.trim();
      const cmds = new Set(d.match(/[A-Za-z]/g) ?? []);
      for (const c of cmds) if (!"MLCZ".includes(c)) badArt.push(`${k}: commande relative « ${c} » dans un chemin censé être absolu`);
      const nums = d.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
      if (!nums.length || Math.min(...nums) < -0.5 || Math.max(...nums) > 265.5) badBox.push(`${k}: hors du carré 265`);
    }
    const lab = WARN_SIGN_LABELS[k];
    if (!lab.src || !lab.lic) badArt.push(`${k}: source ou licence non citée`);
    if (!lab.fr.trim() || !lab.en.trim()) badArt.push(`${k}: légende manquante dans une langue`);
  }
  check(badArt.length === 0, "chaque signe a un cadre, des chemins absolus, sa source Commons et sa licence", badArt.slice(0, 3).join(" · "));
  check(badBox.length === 0, "tous les tracés tiennent dans l\u0027espace normalisé 265 × 265 partagé par l\u0027écran et le PDF", badBox.slice(0, 3).join(" · "));

  const riskKeys = RISK_FAMILIES.map(f => f.key);
  const unmapped = riskKeys.filter(k => !(k in RISK_WARN_SIGNS));
  check(unmapped.length === 0, "chaque famille de risques du registre a une ligne dans la table de correspondance", unmapped.join(", "));
  const ghost = Object.entries(RISK_WARN_SIGNS as Record<string, string[]>).flatMap(([k, v]) => v.filter(s => !keys.includes(s as WarnSignKey)).map(s => `${k} → ${s}`));
  check(ghost.length === 0, "la table ne promet aucun pictogramme absent du corpus", ghost.join(", "));
  const silent = riskKeys.filter(k => !((RISK_WARN_SIGNS as Record<string, string[]>)[k] ?? []).length);
  check(silent.length > 0 && silent.every(k => Array.isArray((RISK_WARN_SIGNS as Record<string, string[]>)[k])),
    "les risques qu\u0027aucun signe ISO ne décrit sont laissés sans pictogramme, et c\u0027est écrit dans la table", silent.join(", "));

  check(citedWarnCode("se conformer à ISO 7010 W012 avant intervention") === "voltage",
    "un manuel qui cite lui-même le code ISO impose ce pictogramme : la source reste le manuel");
  check(citedWarnCode("W099 n\u0027existe pas au catalogue") === null,
    "un code cité hors du corpus ne fait pas inventer un signe");
  check(warnSignFor("mechanical", "Pincement entre les galets d\u0027entraînement") === "rollers",
    "le mot du danger choisit le signe dans la famille autorisée (galets → rouleaux contrarotatifs)");
  check(warnSignFor("mechanical", "Écrasement de l'avant-bras par la presse") === "crush",
    "à défaut de mot plus précis que « galet » ou « main », le danger reste l'écrasement");
  check(warnSignFor("mechanical", "Blessure à la main au point d'entrée des rouleaux") === "rollers",
    "la table est ordonnée du plus précis au moins précis : les rouleaux passent avant la main, la main avant le générique");
  check(warnSignFor("noise_vibration", "Niveau sonore élevé au poste") === null,
    "aucun signe du corpus ne décrit le bruit : la case reste sans pictogramme, le texte suffit");
  check(warnSignFor("electrical", "Contact direct sous tension") === "voltage",
    "le risque électrique sort avec le signe de tension, pas avec un triangle vague");

  // Le générateur range les signes à côté des cases, dans le même ordre, et le gabarit les remplit de null
  const exportSrc = fs.readFileSync(path.join(ROOT, "src/lib/machine-export.ts"), "utf8");
  check(/const sign = \(poste\.hazard_signs as/.test(exportSrc) && /drawWarnSign\(page, sign, x0 \+ 3\.4, ct - 3\.2/.test(exportSrc),
    "la grille de la page A4 demande le pictogramme de chaque case au corpus, à la place qu\u0027elle a réservée");
  const genSrc = fs.readFileSync(path.join(ROOT, "src/lib/machine-gen.ts"), "utf8");
  check(/hazardSigns\.push\(warnSignFor\(r\.key, h, \(r\.evidences \?\? \[\]\)\.map/.test(genSrc),
    "le signe est choisi à partir des lignes du manuel qui justifient le danger — pas à partir du titre de la fiche");
  const tool = fs.readFileSync(path.join(ROOT, "tools/iso7010/gen-warn.py"), "utf8");
  check(/REJETÉ/.test(tool) && /cadres=/.test(tool),
    "le générateur du corpus signale les signes qu\u0027il n\u0027a pas su normaliser au lieu d\u0027en approcher un");
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  check(!("svgelements" in (pkg.dependencies ?? {})) && !("svgelements" in (pkg.devDependencies ?? {})),
    "svgelements reste un outil de fabrication du corpus, pas une dépendance de l\u0027application livrée");
}

/* ------------------------------------------------------------------ L · la photo reprise du manuel, et la page corrigée avant impression */

/** Un PNG 8 × 8, rouge à gauche, bleu à droite — l'image que le manuel « contient », sans dépendance externe. */
const FIGURE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGP4z8AAR0jM/wxDSwIA6TA/wRjsoYgAAAAASUVORK5CYII=", "base64");

/** Le manuel de test : du texte page 1, LA figure page 2, une page sans image page 3. */
async function manualWithFigure() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont("Helvetica");
  const png = await doc.embedPng(FIGURE_PNG);
  const lines = [
    "Notice de sécurité — presse HYDROTEST PH-40",
    "AVERTISSEMENT : danger électrique. Coupure et condamnation avant toute intervention.",
    "Pictogramme ISO 7010 W012 apposé sur l'armoire électrique.",
    "Risque d'écrasement de la main entre les plateaux.",
    "Arrêt d'urgence à portée de main, bouton rouge sur le pupitre.",
  ];
  const p1 = doc.addPage([595, 842]);
  let y = 790;
  for (const l of lines) { p1.drawText(l, { x: 46, y, size: 9, font }); y -= 16; }
  const p2 = doc.addPage([595, 842]);
  p2.drawText("Figure 1 — vue d'ensemble du poste, avec les commandes", { x: 46, y: 800, size: 9, font });
  p2.drawImage(png, { x: 60, y: 600, width: 120, height: 120 });
  const p3 = doc.addPage([595, 842]);
  p3.drawText("Annexe 2 — couples de serrage (aucune figure)", { x: 46, y: 800, size: 9, font });
  return Buffer.from(await doc.save());
}

/**
 * L · la photo du poste peut sortir du manuel, et la page au poste se corrige avant d'être imprimée.
 *
 * Deux demandes de l'exploitant, un seul contrôle : « la fiche doit montrer la photo de la machine,
 * prise dans le manuel ou dans ce que je téléverse » et « tout doit être éditable avant l'impression ».
 * Ce qui est vérifié ici, dans l'ordre : l'extraction retrouve bien l'image de LA page demandée et
 * rien d'autre ; le fichier écrit sur le disque est l'image du manuel, pixel pour pixel, pas une
 * capture recompressée ; le choix explicite de la photo prime sur la dernière pièce jointe ; le
 * pictogramme que le manuel cite nommément (« W012 ») ressort sur la grille ; la correction touche
 * les rubriques imprimées, est tracée, et ne touche pas ce qui engage la plante ; une fiche tranchée
 * est fermée ; et un signe hors corpus est refusé au lieu d'être dessiné quand même.
 */
async function sectionL() {
  console.log("\n── L · la photo reprise du manuel, la grille à pictogrammes, et la page corrigée avant impression ──");
  const alive = await fetch(`${BASE}/login`).then(r => r.status > 0).catch(() => false);
  if (!alive) { console.log("  (SKIP : serveur injoignable)"); return; }
  const cookie = await login("hsee@leoni.tn", "Hsee@2026!");
  const H = { cookie, "content-type": "application/json" };
  const j = async (r: Response) => (await r.json().catch(() => ({})) as any);

  const made = await j(await fetch(`${BASE}/api/machines`, {
    method: "POST", headers: H,
    body: JSON.stringify({ ...TEST_MACHINE, name: `${MARK}L — presse avec figure de manuel`, serial_number: "ZZ-L-0001" }),
  }));
  const mid = Number(made?.item?.id ?? made?.id ?? 0);
  check(mid > 0, "la machine de contrôle est créée", made?.error ?? `id ${mid}`);
  if (!mid) return;
  const cleanup: string[] = [];
  try {
    const fd = new FormData();
    const pdf = await manualWithFigure();
    fd.append("file", new Blob([pdf], { type: "application/pdf" }), "manuel avec figures.pdf");
    fd.append("kind", "manual"); fd.append("title", `${MARK}L manuel avec figure`); fd.append("issuer", "HYDROTEST");
    const up = await j(await fetch(`${BASE}/api/machines/${mid}/documents`, { method: "POST", headers: { cookie }, body: fd }));
    const docId = Number(up?.id ?? 0);
    check(docId > 0 && up?.pages === 3 && up?.text_chars > 100, "le manuel de trois pages est au dossier", `doc ${docId} · ${up?.pages} p.`);

    // ── L1 · ce que la page contient, et rien de plus ────────────────────────────────────────────
    const look2 = await j(await fetch(`${BASE}/api/machines/${mid}/documents/${docId}/figure?page=2`, { headers: { cookie } }));
    const look3 = await j(await fetch(`${BASE}/api/machines/${mid}/documents/${docId}/figure?page=3`, { headers: { cookie } }));
    check(look2?.item?.images?.length === 1 && look2.item.images[0].largeur === 8 && look2.item.pages === 3,
      "la page 2 du manuel est annoncée avec son unique figure, aux dimensions du fichier source",
      JSON.stringify(look2?.item?.images ?? []).slice(0, 70));
    check(look3?.item?.images?.length === 0,
      "une page de texte sans image est rendue comme telle — la liste des figures n'invente rien",
      `skipped ${JSON.stringify(look3?.item?.skipped ?? [])}`.slice(0, 60));
    const outOfRange = await fetch(`${BASE}/api/machines/${mid}/documents/${docId}/figure?page=12`, { headers: { cookie } });
    check(outOfRange.status === 400 && /12|compte/i.test(String((await outOfRange.json().catch(() => ({}))).error ?? "")),
      "un numéro de page hors du manuel est refusé, pas ramené à la dernière page", `HTTP ${outOfRange.status}`);

    // ── L2 · extraire, et vérifier ce qui est écrit sur disque ───────────────────────────────────
    const noFig = await fetch(`${BASE}/api/machines/${mid}/documents/${docId}/figure`, {
      method: "POST", headers: H, body: JSON.stringify({ page: 3 }),
    });
    const noFigBody = await j(noFig);
    check(noFig.status === 409 && /t.l.versez la photo/i.test(String(noFigBody?.error ?? "")),
      "sans image reprenable, l'extraction est refusée ET dit quoi faire à la place",
      `${noFig.status} · ${String(noFigBody?.error ?? "").slice(-46)}`);
    const notPdf = await fetch(`${BASE}/api/machines/${mid}/documents/${docId + 9999}/figure?page=1`, { headers: { cookie } });
    check(notPdf.status === 404, "une figure ne se cherche pas dans un document qui n'existe pas au dossier", `HTTP ${notPdf.status}`);

    const fig = await j(await fetch(`${BASE}/api/machines/${mid}/documents/${docId}/figure`, {
      method: "POST", headers: H, body: JSON.stringify({ page: 2 }),
    }));
    const f = fig?.item ?? {};
    check(f.document_id > 0 && f.kind === "png" && f.width === 8 && f.height === 8 && f.page === 2,
      "la figure du manuel devient une pièce jointe « photo » du dossier", JSON.stringify({ id: f.document_id, kind: f.kind, page: f.page }));
    check(/figure reprise du manuel/i.test(String(f.title ?? "")),
      "le titre de la pièce jointe dit d'où elle sort — manuel et page, pas une origine perdue", String(f.title ?? "").slice(0, 70));

    const raw = Buffer.from(await (await fetch(`${BASE}/api/machines/${mid}/documents/${f.document_id}?download=1`, { headers: { cookie } })).arrayBuffer());
    const sig = raw.subarray(0, 8).toString("hex");
    const ihdrW = raw.readUInt32BE(16), ihdrH = raw.readUInt32BE(20);
    let px: Buffer | null = null;
    try {
      const idatAt = raw.indexOf("IDAT") + 4;
      const len = raw.readUInt32BE(idatAt - 4);
      px = zlib.inflateSync(raw.subarray(idatAt, idatAt + len));
    } catch { /* dit par l'assertion suivante */ }
    check(sig === "89504e470d0a1a0a" && ihdrW === 8 && ihdrH === 8,
      "le fichier écrit est un PNG 8 × 8 : la figure extraite est bien celle du manuel", `${sig.slice(0, 8)}… ${ihdrW}×${ihdrH}`);
    // ligne 0 : un octet de filtre, puis 8 pixels RVB — rouge jusqu'à la colonne 3, bleu de 4 à 7,
    // exactement comme le PNG du manuel. Les indices sont ceux de ce décalage d'un octet par ligne.
    const px0 = [1, 2, 3].map(o => px ? px[o] : -1);
    const px5 = [1 + 4 * 3, 2 + 4 * 3, 3 + 4 * 3].map(o => px ? px[o] : -1);
    check(!!px && px.length === 8 * (1 + 8 * 3) && px0.join() === "255,0,0" && px5.join() === "0,0,255",
      "les pixels sont rendus tels quels — ni recompressés, ni recadrés, ni rééchantillonnés",
      px ? `${px.length} o · (0,0)=${px0} (4,0)=${px5}` : "IDAT illisible");

    // ── L3 · le choix de la photo, et ce qu'il écrase (ou non) ────────────────────────────────────
    const mrow = await j(await fetch(`${BASE}/api/machines/${mid}`, { headers: { cookie } }));
    check(Number(mrow?.machine?.photo_doc_id) === Number(f.document_id),
      "la fiche au poste est branchée sur CETTE image : le choix est enregistré à la machine", `photo_doc_id ${mrow?.machine?.photo_doc_id}`);
    const fdPhoto = new FormData();
    fdPhoto.append("file", new Blob([FIGURE_PNG], { type: "image/png" }), "photo televersee plus recente.png");
    fdPhoto.append("kind", "photo"); fdPhoto.append("title", `${MARK}L photo prise au poste`);
    const upPhoto = await j(await fetch(`${BASE}/api/machines/${mid}/documents`, { method: "POST", headers: { cookie }, body: fdPhoto }));
    check(Number(upPhoto?.id) > 0, "une photo téléversée entre au dossier (la seconde voie offerte à l'exploitant)", `doc ${upPhoto?.id}`);

    const wrongKind = await fetch(`${BASE}/api/machines/${mid}/photo`, { method: "POST", headers: H, body: JSON.stringify({ document_id: docId }) });
    check(wrongKind.status === 400 && /PNG|JPEG/i.test(String((await wrongKind.json().catch(() => ({})))?.error ?? "")),
      "on ne choisit pas un PDF comme photo : la page A4 n'imprime que PNG et JPEG", `HTTP ${wrongKind.status}`);
    const choose = await j(await fetch(`${BASE}/api/machines/${mid}/photo`, { method: "POST", headers: H, body: JSON.stringify({ document_id: f.document_id }) }));
    check(Number(choose?.item?.photo_doc_id) === Number(f.document_id),
      "le choix explicite peut être redit (revenir à la figure du manuel après avoir regardé ailleurs)", JSON.stringify(choose?.item ?? {}).slice(0, 60));

    // ── L4 · la génération suit le choix, et le pictogramme cité par le manuel ressort ────────────
    const gen = await j(await fetch(`${BASE}/api/machines/${mid}/generate`, { method: "POST", headers: H, body: JSON.stringify({ ai: false }) }));
    check(gen.status === 201 || gen?.version, "la fiche est générée depuis le dossier", `v${gen?.version ?? "?"} · ${gen?.risks ?? "?"} dangers`);
    const detail = await j(await fetch(`${BASE}/api/machines/${mid}`, { headers: { cookie } }));
    const ficheId = Number((detail?.fiches ?? [])[0]?.id ?? 0);
    check(ficheId > 0, "la fiche est relue au dossier après génération", `fiche ${ficheId}`);
    const fresh = await j(await fetch(`${BASE}/api/machines/${mid}/fiches/${ficheId}`, { headers: { cookie } }));
    const poste = fresh?.item?.poste ?? {};
    check(Number(poste?.photo?.doc_id) === Number(f.document_id) && /photo_p2/.test(String(poste?.photo?.file_path ?? poste?.photo?.file_name ?? "")),
      "la photo retenue par la fiche est la figure du manuel, pas la pièce jointe la plus récente", String(poste?.photo?.file_name ?? "—"));
    check((poste?.hazard_signs ?? []).includes("voltage"),
      "le manuel cite « ISO 7010 W012 » : c'est ce pictogramme qui équipe la grille, choisi à la source et non par nous",
      JSON.stringify(poste?.hazard_signs ?? []).slice(0, 70));
    check((poste?.hazards ?? []).length === (poste?.hazard_signs ?? []).length
      && (poste?.hazards ?? []).length >= 12 && (poste?.hazards ?? []).length % 3 === 0,
      "dangers et pictogrammes restent alignés case par case, sur la grille de douze cases de l'annexe prolongée par rangées complètes",
      `${(poste?.hazards ?? []).length} cases · ${(poste?.hazard_signs ?? []).filter((x: string) => x).length} pictogrammes`);

    const a4 = await fetch(`${BASE}/api/machines/${mid}/fiches/${ficheId}/export?fmt=pdf&gabarit=poste`, { headers: { cookie } });
    const { extractText, getDocumentProxy } = await import("unpdf");
    const a4text = deaccent(String((await extractText(await getDocumentProxy(new Uint8Array(await a4.arrayBuffer())), { mergePages: true })).text ?? ""));
    check(a4.headers.get("x-hsee-pages") === "1" && !/pas de photo dans le dossier machine/.test(a4text),
      "l'A4 tient sur une page et ne plaint pas d'une photo absente : l'image du manuel est bien embarquée", `X-HSEE-Pages ${a4.headers.get("x-hsee-pages")}`);

    // ── L5 bis · l'éditeur est atteignable depuis l'écran du parc, dans la langue du compte ───────
    const htmlOf = async (url: string) => (await (await fetch(`${BASE}${url}`, { headers: { cookie, connection: "close" } })).text())
      .replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, "|").replace(/&#x27;|&apos;/g, "'").replace(/\s+/g, " ");
    const fichesFr = await htmlOf("/machines/fiches");
    check(fichesFr.includes("Corriger") && fichesFr.includes("ZZ-TESTL"),
      "la liste des fiches au poste offre « Corriger » sur la fiche brouillon — l'édition est à portée de clic, pas planquée dans une API",
      fichesFr.includes("ZZ-TESTL") ? "ligne de la machine vue" : "machine absente de la liste");
    // la langue du compte s'impose ici et se rend ici : une exécution interrompue entre les deux ne doit
    // pas laisser le compte en anglais — c'est toute la section suivante qui lirait alors des libellés EN
    const lang0 = String(((await j(await fetch(`${BASE}/api/auth/lang`, { headers: { cookie } }))) ?? {}).lang ?? "fr");
    await fetch(`${BASE}/api/auth/lang`, { method: "POST", headers: H, body: JSON.stringify({ lang: "fr" }) });
    const fichesFr2 = await htmlOf("/machines/fiches");
    check(fichesFr2.includes("Corriger"), "ramené en français, l'écran rend bien « Corriger » — la preuve précédente ne tenait pas à la langue du compte",
      `lang0=${lang0}`);
    await fetch(`${BASE}/api/auth/lang`, { method: "POST", headers: H, body: JSON.stringify({ lang: "en" }) });
    const fichesEn = await htmlOf("/machines/fiches");
    check(fichesEn.includes("Edit") && !fichesEn.includes("Corriger"),
      "passé en anglais, le bouton suit la langue : aucun mot français ne survit sur l'écran des fiches",
      `Edit ${fichesEn.includes("Edit")} · Corriger resté ${fichesEn.includes("Corriger")}`);
    await fetch(`${BASE}/api/auth/lang`, { method: "POST", headers: H, body: JSON.stringify({ lang: "fr" }) });   // rendu explicite au français de l'établissement

    // ── L5 · corriger avant impression ───────────────────────────────────────────────────────────
    const corrected = `${MARK}l main a proteger sous le plateau`;
    const patch = await fetch(`${BASE}/api/machines/${mid}/fiches/${ficheId}`, {
      method: "PATCH", headers: H,
      body: JSON.stringify({
        description: "poste reglé par l'atelier — outillage range, garde corps ferme",
        hazards: [corrected, "bruit au poste (a verifier)"], hazard_signs: ["hand", ""],
        generales: ["ne pas retirer les protections", "consigne ajoutee par l'agent de maitrise"],
        secours_actions: ["arreter la machine (arret d'urgence)", "appeler le poste de secours"],
        stop_button_at: "pupitre, a droite du plateau", start_button_at: "",
      }),
    });
    const patched = await j(patch);
    check(patch.status === 200 && patched?.item?.edited?.fields?.length >= 5,
      "la correction est acceptée, rubrique par rubrique, et les rubriques touchées sont listées",
      `${patch.status} · ${(patched?.item?.edited?.fields ?? []).join(",")}`.slice(0, 90));
    check(/main a proteger/.test(String(patched?.item?.poste?.hazards?.[0] ?? "")) && patched?.item?.poste?.hazard_signs?.[0] === "hand",
      "la case corrigée garde le pictogramme choisi, et « RAS » reprend les cases laissées vides",
      JSON.stringify((patched?.item?.poste?.hazard_signs ?? []).slice(0, 3)));
    check(!/a verifier/.test(String((patched?.item?.poste?.hazards ?? []).slice(2).join(" "))) === false || (patched?.item?.poste?.hazards ?? []).filter((x: string) => x === "RAS").length >= 10,
      "le générateur ne laisse aucune case vide : ce qui n'est pas rempli devient « RAS »",
      `${(patched?.item?.poste?.hazards ?? []).filter((x: string) => x === "RAS").length} RAS`);
    check(typeof patched?.item?.edited?.by === "string" && patched.item.edited.by.length > 1,
      "qui a corrigé est écrit dans le document, comme l'annexe écrit « par : » en pied de page", String(patched?.item?.edited?.by));

    const a4b = await fetch(`${BASE}/api/machines/${mid}/fiches/${ficheId}/export?fmt=pdf&gabarit=poste`, { headers: { cookie } });
    const a4btext = deaccent(String((await extractText(await getDocumentProxy(new Uint8Array(await a4b.arrayBuffer())), { mergePages: true })).text ?? ""));
    check(a4btext.includes("main a proteger sous le plateau"),
      "la page imprimée porte la correction — l'édition n'est pas un champ de formulaire décoratif");
    check(a4btext.includes("pupitre, a droite du plateau"),
      "le repère du bouton d'arrêt d'urgence saisi dans l'éditeur ressort sous la photo");
    check(/a relever sur le poste/.test(a4btext),
      "le repère laissé vide est dit non relevé sur la page, jamais comblé par une supposition");

    const wb = await fetch(`${BASE}/api/machines/${mid}/fiches/${ficheId}/export?fmt=xlsx&gabarit=poste`, { headers: { cookie } });
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await wb.arrayBuffer() as any);
    check(flat2(book.worksheets[1]).toLowerCase().includes("main a proteger"),
      "le classeur au poste porte la même correction que le PDF (une seule source, deux sorties)");

    const bogus = await fetch(`${BASE}/api/machines/${mid}/fiches/${ficheId}`, { method: "PATCH", headers: H, body: JSON.stringify({ hazards: ["danger"], hazard_signs: ["W999_fantome"] }) });
    check(bogus.status === 400 && /corpus|iso 7010/i.test(String((await bogus.json().catch(() => ({})))?.error ?? "")),
      "un pictogramme hors corpus est refusé à l'écriture : la page n'affiche que les signes qu'elle possède", `HTTP ${bogus.status}`);
    const nothing = await fetch(`${BASE}/api/machines/${mid}/fiches/${ficheId}`, { method: "PATCH", headers: H, body: JSON.stringify({ secours: { contacts: [{ label: "198", value: "000" }] }, classification: "#[Public]" }) });
    check(nothing.status === 400,
      "les numéros de secours et la classification ne s'éditent pas depuis la fiche : une demande sans rubrique reconnue est refusée", `HTTP ${nothing.status}`);
    const after = await j(await fetch(`${BASE}/api/machines/${mid}/fiches/${ficheId}`, { headers: { cookie } }));
    check(String(after?.item?.poste?.classification ?? "") === "#[Internal]",
      "le refus n'a rien écrit : la classification de l'annexe est restée la sienne", String(after?.item?.poste?.classification));
    check((after?.item?.poste?.secours?.contacts ?? []).length >= 1 && !(after.item.poste.secours.contacts || []).some((c: any) => String(c.value) === "000"),
      "aucun contact de secours n'a été modifié par la tentative", JSON.stringify((after?.item?.poste?.secours?.contacts ?? []).map((c: any) => c.value)).slice(0, 60));

    const val = await fetch(`${BASE}/api/machines/${mid}/fiches/${ficheId}/review`, { method: "POST", headers: H, body: JSON.stringify({ action: "validate" }) });
    check(val.status === 200, "la fiche corrigée est soumise à validation", `HTTP ${val.status}`);
    const locked = await fetch(`${BASE}/api/machines/${mid}/fiches/${ficheId}`, { method: "PATCH", headers: H, body: JSON.stringify({ description: "tentative apres validation" }) });
    check(locked.status === 409, "une fiche validée ne se corrige plus : on regénère une version, on ne réécrit pas ce qui a été tranché", `HTTP ${locked.status}`);

    // ── L4 bis · la bande de tête signe le document : marque, service, plante, état ─────────────
    {
      const { getDocumentProxy, extractText } = await import("unpdf");
      const flat = async (b: ArrayBuffer) => {
        const d = await getDocumentProxy(new Uint8Array(b));
        const r: any = await extractText(d as any, { mergePages: true });
        return String(Array.isArray(r?.text) ? r.text.join(" ") : r?.text ?? "").replace(/\s+/g, " ");
      };
      // le corps de `a4` est déjà consommé par l'assertion précédente : on relit une copie, et on ne
      // touche pas au flux du test existant — un test qui lit un corps à la place d'un autre casse le voisin
      const a4fr2 = await fetch(`${BASE}/api/machines/${mid}/fiches/${ficheId}/export?fmt=pdf&gabarit=poste&lang=fr`, { headers: { cookie } });
      const a4en = await fetch(`${BASE}/api/machines/${mid}/fiches/${ficheId}/export?fmt=pdf&gabarit=poste&lang=en`, { headers: { cookie } });
      check(a4fr2.ok && a4en.ok, "les deux langues de l'A4 signé se téléchargent", `${a4fr2.status}/${a4en.status}`);
      const tfr = await flat(await a4fr2.arrayBuffer()), ten = await flat(await a4en.arrayBuffer());
      check(/LEONI \s*Service HSEE/.test(tfr) && /WTNSB/.test(tfr) && /Annexe 5/.test(tfr),
        "l'A4 porte la marque LEONI, le service HSEE et la plante dans sa bande de tête", JSON.stringify(tfr.slice(0, 130)));
      check(/Brouillon — à valider|Validée \d{4}-\d{2}-\d{2}/.test(tfr),
        "l'état du document s'imprime en tête, quel qu'il soit : une page arrachée de son classeur reste identifiée",
        JSON.stringify(tfr.slice(0, 130)));
      check(/HSEE service/.test(ten) && /Draft — to validate|Validated \d{4}-\d{2}-\d{2}/.test(ten) && !/Service HSEE|Brouillon — à valider/.test(ten),
        "en anglais la signature et l'état suivent la langue — aucun fragment français ne résiste sur la bande de tête",
        JSON.stringify(ten.slice(0, 150)));
      check(/Annexe 5/.test(tfr) && /Annexe 5/.test(ten),
        "la référence du gabarit reste invariante d'une langue à l'autre : le repère papier ne se traduit pas");
      // le logotype officiel déposé par la plante prend la main, et il n'est jamais redessiné
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "leoni-"));
      fs.mkdirSync(path.join(tmp, "assets"));
      fs.writeFileSync(path.join(tmp, "assets", "leoni-logo.png"), FIGURE_PNG);
      const found = findLeoniLogo(tmp);
      check(!!found && found.type === "png" && found.bytes.length === FIGURE_PNG.length,
        "assets/leoni-logo.png est découvert et ses octets partent intacts (aucune ré-encodation)", String(found?.bytes?.length ?? 0));
      const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), "leoni-vide-"));
      check(findLeoniLogo(tmp2) === null, "sans fichier déposé, c'est le tracé de la marque qui signe la page", "");
      fs.writeFileSync(path.join(tmp2, "x"), "");   // dossier sans assets/ : rien à embarquer
      check(findLeoniLogo(tmp2) === null, "un dossier sans assets/ ne fait pas apparaître de marque", "");
      fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(tmp2, { recursive: true, force: true });
    }

    // ── L6 · ce que le code promet, vérifié dans les fichiers ─────────────────────────────────────
    const glyphs = fs.readFileSync(path.join(ROOT, "src/components/glyphs.tsx"), "utf8");
    check(/strokeWidth=\{p\.fill === 'frame' \? 13 : undefined\}/.test(glyphs),
      "l'écran dessine la bordure noire du triangle, comme le PDF : le signe affiché et le signe imprimé sont le même dessin");
    const pdfFig = fs.readFileSync(path.join(ROOT, "src/lib/pdf-figure.ts"), "utf8");
    check(/DCTDecode/.test(pdfFig) && !/re-?encod|toJPEG|jpeg\(/i.test(pdfFig),
      "la reprise d'un JPEG du manuel est un copié-collé d'octets : aucun ré-encodage sur le chemin", "");
    const exportRoute = fs.readFileSync(path.join(ROOT, "src/app/api/machines/[id]/fiches/[ficheId]/route.ts"), "utf8");
    check(/export const PATCH = secured\(EDIT_ROLES/.test(exportRoute),
      "l'édition de la fiche est ouverte aux rôles qui éditent le registre, pas plus large");
  } finally {
    // la machine de contrôle repart avec ses fichiers : le registre laissé à l'utilisateur reste vide
    const w = new Database(DB);
    // les fichiers suivent les lignes : un nom lu APRÈS la suppression ne se retrouve plus
    for (const r of w.prepare(`SELECT file_path FROM machine_documents WHERE machine_id = ?`).all(mid) as { file_path: string }[]) cleanup.push(String(r.file_path));
    for (const t2 of ["machine_checklists", "machine_fiches", "machine_documents"]) w.prepare(`DELETE FROM ${t2} WHERE machine_id = ?`).run(mid);
    w.prepare(`DELETE FROM machines WHERE id = ?`).run(mid);
    w.close();
    const upDir = path.join(ROOT, "data", "uploads");
    for (const name of cleanup.filter(Boolean)) { try { fs.unlinkSync(path.join(upDir, path.basename(name))); } catch { /* déjà parti */ } }
  }
}

/* ------------------------------------------------------------------ exécution */

async function main() {
  sectionA();
  await sectionB();
  // `--offline` (ou HSEE_NO_HTTP=1) : ne exécute que les contrôles sans serveur — un argument,
  // pas une variable d'environnement, parce que la recette doit tourner sous cmd.exe sur Windows.
  const offline = process.argv.includes("--offline") || process.env.HSEE_NO_HTTP === "1";
  if (offline) console.log("\n  (mode --offline : sections C à G ignorées, elles exigent le serveur)");
  if (!offline) await sectionHttp();
  sectionK();
  await sectionJ(offline);
  if (!offline) await sectionL();
  console.log(`\n== ${pass} PASS / ${fails} FAIL ==`);
  if (fails) { console.log("ÉCHEC"); process.exit(1); }
  console.log("ALL PASS");
  const tmp = path.join(os.tmpdir(), "hsee-machines-unused");
  if (fs.existsSync(tmp)) fs.rmSync(tmp, { recursive: true, force: true });
}

main().catch(e => { console.error("ÉCHEC", e); process.exit(1); });
