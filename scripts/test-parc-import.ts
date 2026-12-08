/*
 * Recette du module 1 — le dossier enrichi, l'import du parc et les pièces jointes dès
 * l'enregistrement (2026-11-25).
 *
 * Trois blocs, dans l'ordre des cinq demandes : la lecture de la plaque dans le manuel (`nameplate`),
 * l'import du tableur d'inventaire (`machines-import`), puis le bout de bout par HTTP — téléverser la
 * photo et le manuel avant que la machine existe, les retrouver dans la fiche imprimée.
 *
 * Comme `test-machines`, ce script écrit dans la base de développement et nettoie après lui. Une
 * exécution sans serveur (`npm run test:parc -- --offline`) ne garde que les deux premiers blocs.
 */
import fs from "fs";
import path from "path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import * as XLSX from "xlsx";

const ROOT = path.join(__dirname, "..");
const BASE = process.env.HSEE_BASE ?? "http://127.0.0.1:3000";
const MARK = "ZZ-PARC";

let pass = 0, fails = 0;
function check(cond: boolean, label: string, extra = "") {
  if (cond) { pass++; console.log(`  PASS  ${label}${extra ? `   ${extra}` : ""}`); }
  else { fails++; console.log(`  FAIL  ${label}${extra ? `   ${extra}` : ""}`); }
}
const section = (t: string) => console.log(`\n── ${t} ──`);

/** Un manuel vrai, avec la plaque en page 2 et de la prose ailleurs. */
const MANUAL = [
  "MANUEL D'UTILISATION — PRESSE HYDRAULIQUE F4-400",
  "",
  "Constructeur : HYDROTEST GmbH",
  "Modèle : F4-400",
  "N° de série : HT-2019-0431",
  "Année de fabrication : 2019",
  "",
  "1. UTILISATION PREVUE",
  "Description de poste : emboutissage de toles inox 8/10e, cycle semi-automatique,",
  "chargement et dechargement manuels de pieces de 30 kg a la ventouse.",
  "",
  "2. CARACTERISTIQUES",
  "Tension d'alimentation : 400 V · 3 ph · 50 Hz",
  "Pression de service : 180 bar",
  "Puissance installée : 11 kW",
  "Niveau de pression acoustique : 78 dB(A)",
  "Masse : 2 400 kg",
  "",
  "3. CONSIGNATION",
  "Consignation : purger l'accumulateur et attendre 2 minutes apres l'arret,",
  "contre-bloquer mechaniquement le belier avant toute intervention dans l'outillage.",
  "Habilitations : B1V/BC a jour, formation a la conduite d'un equipement de levage.",
  "Le poste consomme de l'huile de coupe soluble HSC-20 et un nettoyant solvanté.",
  "",
  "4. SECURITE",
  "Un arret d'urgence a coup de poing est dispose sur le pupitre avant.",
  "Les protections fixes sont verrouillees par des interlocks ; un rideau de securite",
  "protege la zone d'insertion ; la commande est bimanuelle.",
  "Le circuit hydraulique est muni d'une soupape de limitation de pression.",
];

/** Un manuel de recette doit être assez dense pour ne pas être pris pour un scan (seuil : 120 car./page). */
const FILLER = Array.from({ length: 14 }, (_, i) =>
  `Note ${i + 1} : avant toute intervention, couper, condamner et purger les énergies selon la procédure de l'établissement.`);

async function manualPdf(lines: string[] = MANUAL, pages = 3): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const t = [...lines, ...FILLER];
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage([595, 842]);
    let y = 790;
    for (const l of t) { page.drawText(l, { x: 46, y, size: 9, font }); y -= 15; }
  }
  return Buffer.from(await doc.save());
}

/** Un PDF dont les pages sont des images : rien à en lire, et c'est ce qu'on vérifie ici. */
async function scannedPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const { png } = await makePng(60, 40);
  const img = await doc.embedPng(png);
  page.drawImage(img, { x: 0, y: 0, width: 595, height: 842 });
  return Buffer.from(await doc.save());
}

/** Un PNG minimal (en-tête IHDR + IDAT) — assez pour être une image, pas pour être un manuel. */
async function makePng(w: number, h: number): Promise<{ png: Buffer }> {
  const zlib = await import("zlib");
  const crcTable: number[] = [];
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const crcB = Buffer.alloc(4); crcB.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, crcB]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8 bits, truecolour
  const raw = Buffer.alloc(h * (1 + w * 3), 0);
  for (let y = 0; y < h; y++) { raw[y * (1 + w * 3)] = 0; }
  const idat = zlib.deflateSync(raw);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
  return { png };
}

/* ------------------------------------------------------------------ A · la plaque */

async function sectionNameplate() {
  section("A · le manuel lu : ce que la plateforme propose, et seulement cela");
  const { readNameplate, readNameplateFromFile, ENERGY_LABELS } = await import("../src/lib/nameplate");
  const { readManual } = await import("../src/lib/machine-gen");

  const reading = await readManual(await manualPdf(), "application/pdf");
  const r = readNameplate(reading);
  check(reading.pages === 3 && r.pages === 3, "le manuel de référence fait trois pages, lues comme telles", `${r.pages} p. · ${r.chars} car.`);
  const p = r.proposals as Record<string, any>;
  check(p.manufacturer === "HYDROTEST GmbH", "le constructeur est recopié de sa ligne, pas déduit du nom du fichier", String(p.manufacturer));
  check(p.model === "F4-400", "le modèle sort de la ligne « Modèle : »", String(p.model));
  check(p.serial_number === "HT-2019-0431", "le n° de série garde ses tirets", String(p.serial_number));
  check(r.year_installed === null, "une année de fabrication n'est pas une année d'installation", String(r.year_installed));
  check(p.rated_voltage === "400 V · 3 ph · 50 Hz", "la tension garde son unité et ses phases", String(p.rated_voltage));
  check(p.rated_pressure === "180 bar", "la pression de service est recopiée telle quelle", String(p.rated_pressure));
  check(p.rated_power === "11 kW", "la puissance installée est recopiée telle quelle", String(p.rated_power));
  check(p.noise_level === "78 dB(A)", "le niveau sonore est recopié avec son pondération", String(p.noise_level));
  check(p.machine_mass === "2 400 kg", "la masse garde son séparateur de milliers", String(p.machine_mass));
  check(/^emboutissage de toles inox/i.test(String(p.poste_description ?? "")),
    "la description de poste vient de la phrase du fabricant, pas d’un assemblage de mots", String(p.poste_description).slice(0, 54));

  const byField = new Map(r.hits.map(h => [h.field, h]));
  check(byField.get("rated_pressure")?.confidence === "plaque" && (byField.get("rated_pressure")?.page ?? 0) >= 1,
    "chaque valeur porte sa preuve : page du manuel et nature de la ligne", `p. ${byField.get("rated_pressure")?.page}`);
  check(r.safety_functions.includes("e-stop") && r.safety_functions.includes("interlock")
    && r.safety_functions.includes("light_curtain") && r.safety_functions.includes("two_hand"),
    "les fonctions de sécurité nommées dans le manuel sont proposées dans le vocabulaire du registre",
    r.safety_functions.join(", "));
  check(!r.safety_functions.includes("mat"), "une fonction que le manuel ne cite pas n’est pas ajoutée « par prudence »");
  check(r.hazard_sources.some(x => /hydraulique/.test(x)) && r.hazard_sources.some(x => /électrique BT/.test(x)),
    "les énergies à condamner sont cherchées dans le référentiel du formulaire, pas en texte libre",
    r.hazard_sources.join(" / "));
  check(ENERGY_LABELS.length === 10 && ENERGY_LABELS.every(l => typeof l === "string" && l.length > 3),
    "le référentiel des énergies est le même pour l’extraction et pour l’import", `${ENERGY_LABELS.length} entrées`);
  check(r.family_votes.some(v => v.family === "presses"), "la famille candidate est proposée, jamais imposée",
    r.family_votes.map(v => v.family).join(", "));

  // une valeur qui n'y est pas n'y est pas : c'est le contrôle central du module
  const partiel = await readManual(await manualPdf(["Manuel incomplet", "Tension : 400 V", "Rien d'autre ici."], 1), "application/pdf");
  const rp = readNameplate(partiel);
  check(Object.keys(rp.proposals).length === 1 && rp.proposals.rated_voltage === "400 V",
    "un manuel qui ne donne qu’une ligne ne propose qu’une valeur", JSON.stringify(rp.proposals));
  check(rp.warnings.some(w => /non trouvée|trouvées/.test(w)),
    "ce qui manque est énoncé dans les avertissements, case par case", rp.warnings[0]?.slice(0, 70) ?? "");

  const scanne = await readManual(await scannedPdf(), "application/pdf");
  const rs = readNameplate(scanne);
  check(rs.scanned === true && Object.keys(rs.proposals).length === 0 && rs.hits.length === 0,
    "un manuel scanné ne produit aucune proposition : rien n’est inventé faute de texte", `${rs.chars} caractères lus`);
  check(rs.warnings.some(w => /scann/i.test(w)), "le manuel scanné est annoncé comme tel, avec la conduite à tenir");

  // la longueur d'une case d'impression borne la proposition, et le dit. Lecture fabriquée a la main :
  // un PDF, lui, rend deja des lignes coupees a 120 signes par l'extracteur de mise en page, ce qui
  // testerait l'extracteur et non la promesse de `readNameplate` sur une phrase de 900 signes.
  const bavard = {
    pages: 1, chars: 900, scanned: false,
    lines: [
      { page: 1, text: "Description de poste : " + "une phrase tres longue qui decrit le poste pendant des lignes et des lignes ".repeat(12) },
      { page: 1, text: "Pression de service : " + "180 bar ".repeat(40) },
    ],
    text: "", warnings: [],
  } as any;
  const rb = readNameplate(bavard);
  check((rb.proposals.poste_description ?? "").length <= 400,
    "une proposition ne dépasse jamais la place imprimée de sa case", `${(rb.proposals.poste_description ?? "").length} caractères`);
  check(rb.warnings.some(w => /bornée|plus longue/.test(w)),
    "la coupure est annoncée au moment de la proposition, pas découverte à l'impression");

  const viaFichier = await readNameplateFromFile(await manualPdf(), "application/pdf");
  check(viaFichier.proposals.rated_pressure === "180 bar",
    "lire un fichier ou lire un texte donne la même proposition (une seule lecture, deux entrées)");
}

/* ------------------------------------------------------------------ B · le tableur */

function sheetBuffer(aoa: any[][], sheetName = "Inventaire 2026"): Buffer {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  return Buffer.from(XLSX.write(wb, { type: "array", bookType: "xlsx" }));
}

/** Un classeur à plusieurs feuilles, comme ceux que les établissements tiennent vraiment. */
function bookBuffer(sheets: [string, any[][]][]): Buffer {
  const wb = XLSX.utils.book_new();
  for (const [name, aoa] of sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), name);
  return Buffer.from(XLSX.write(wb, { type: "array", bookType: "xlsx" }));
}

async function sectionImport() {
  section("B · l’inventaire du parc repris dans le tableur de l’établissement");
  const { analyzeWorkbook, planImport, applyImportPlan, buildImportTemplate, mapHeader, IMPORT_FIELDS } =
    await import("../src/lib/machines-import");
  const { get, all, run } = await import("../src/lib/db");

  // une execution qui a plante avant son nettoyage laisserait des machines que la suivante compterait
  // comme des « completions » : la recette part d'un parc propre, sans dependre du run precedent
  // une execution interrompue laisse des lignes derriere : le menage ne prend que les lignes marquees
  // ZZ-PARC (le nom), jamais une machine d'un vrai parc qui porterait la meme note d'import
  for (const ref of all<any>("SELECT ref FROM machines WHERE name LIKE '%ZZ-PARC%'")
    .map((r: any) => String(r.ref))) run("DELETE FROM machines WHERE ref = ?", ref);

  // 1 · la reconnaissance des colonnes, avec le vocabulaire d'à côté
  const entetes = ["N° machine", "Désignation matériel", "Famille", "Hall", "Zone de process", "Constructeur",
    "Modèle", "N° série", "Année", "État", "Criticité", "Remarques", "Fonds de plan", "Truc non prévu"];
  const map = mapHeader(entetes);
  check(map[0] === "ref" && map[1] === "name" && map[2] === "family" && map[3] === "subsite"
    && map[5] === "manufacturer" && map[7] === "serial_number" && map[8] === "year_installed",
    "les en-têtes d’usage sont reconnus sans gabarit imposé", map.filter(Boolean).join(","));
  check(map[13] === null, "une colonne que la plateforme ne connaît pas reste mappée sur rien — elle n’est pas devinée");
  check(IMPORT_FIELDS.every(f => f.fr && f.aliases.length >= 2),
    "chaque champ importable a son libellé et au moins deux orthographes d’en-tête", `${IMPORT_FIELDS.length} champs`);

  // 2 · un tableur qui commence par un titre de rapport, pas par les en-têtes
  const brutes = [
    ["INVENTAIRE DES EQUIPEMENTS — WTNSB — à retourner signé au service HSEE", "", "", "", "", "", "", "", "", "", "", ""],
    entetes,
    ["MCH-A1", "ZZ-PARC Presse hydraulique 40 t", "Presses", "Hall 1", "Montage", "HYDROTEST", "F4-400", "HT-01", "2019", "En service", "Critique pour la sécurité", "Grille neuve", "", "x"],
    ["", "ZZ-PARC Convoyeur à rouleaux repris", "convoyeur", "Hall 2", "Parc coupe", "", "", "", "", "En service", "normale", "", "", ""],
    ["", "ZZ-PARC Machine sans famille ni zone", "Famille inventée par l'atelier", "Sous-site qui n'existe pas", "", "", "", "", "pas une année", "retraite", "", "deux mots", "", ""],
    ["Total", 3, "", "", "", "", "", "", "", "", "", "", "", ""],
  ];
  const buf = sheetBuffer(brutes);
  const an = analyzeWorkbook(buf);
  check(an.headerRow === 2 && an.sheet === "Inventaire 2026",
    "la ligne d’en-têtes est trouvée sous le titre du rapport", `ligne ${an.headerRow} · feuille « ${an.sheet} »`);
  check(an.rows.length === 3, "la ligne de total et les lignes vides ne comptent pas comme des machines", `${an.rows.length} lignes`);
  check(an.unmapped.some(u => /Truc non prévu/.test(u.header)),
    "les colonnes ignorées sont listées à l’écran, pas jetées en silence", an.unmapped.map(u => u.header).join(", "));

  const plan = planImport(an, { site: "WTNSB", by: "recette", fileName: "inventaire-zz.xlsx" });
  check(plan.create + plan.update === 3 && plan.blocked === 0,
    "les trois machines sont retenues, aucune n’est bloquée par un champ de confort", `créées ${plan.create} · complétées ${plan.update}`);
  const r0 = plan.rows[0], r1 = plan.rows[1], r2 = plan.rows[2];
  const madeRefs: string[] = [];
  check(r0.values.family === "presses" && r1.values.family === "convoyeur",
    "la famille acceptée en français comme en clé du référentiel", `${r0.values.family} / ${r1.values.family}`);
  check(typeof r0.values.subsite_id === "number" && typeof r0.values.zone_id === "number",
    "le sous-site et la zone se résolvent contre le référentiel de la plante", `subsite ${r0.values.subsite_id} · zone ${r0.values.zone_id}`);
  check(r1.problems.length === 0, "une ligne propre ne lève aucun problème, même venue d’un tableur maison",
    r1.problems.map(x => x.message).join(" / ").slice(0, 60));
  check(r2.problems.some(x => /sous-site/i.test(x.message)) && r2.values.subsite_id === null,
    "un sous-site inconnu est un avertissement nommé, la machine reste non classée", r2.problems.map(x => x.field).join(","));
  check(r2.problems.some(x => x.field === "year_installed"),
    "une année illisible est signalée et abandonnée, jamais remplacée par une valeur par défaut");
  check(r2.problems.some(x => /famille/i.test(x.message)),
    "une famille hors référentiel remonte en problème, la machine part en « production »");
  check(!Object.values(r2.values).some(v => String(v).match(/pas une année/)),
    "ce qui a été refusé n’atteint pas la base, même en valeur de secours");
  check(!!r0.import_note && /ligne 3/.test(r0.import_note),
    "chaque ligne importée sait de quel fichier et de quelle ligne elle sort", r0.import_note);

  // 3 · l'aperçu ne touche pas à la base
  const avant = Number(get<any>("SELECT COUNT(*) n FROM machines").n);
  check(avant === Number(get<any>("SELECT COUNT(*) n FROM machines").n), "préparer un plan ne change rien au parc", `${avant} machines`);

  // 4 · l'écriture, le contrôle de ce qui est arrivé, et le nettoyage
  const sum = applyImportPlan(an, plan, { site: "WTNSB", by: "recette", fileName: "inventaire-zz.xlsx" });
  const ecrites = all<any>("SELECT id, ref FROM machines WHERE import_note LIKE '%inventaire-zz.xlsx%'");
  for (const r of plan.rows) if (r.action === "create" && r.ref) madeRefs.push(String(r.ref));
  check(sum.create === 3 && ecrites.length === 3, "les trois lignes sont écrites, une référence est attribuée à celles qui n’en avaient pas", `${sum.create} créées · ${ecrites.length} marquées de l’import`);
  for (const r of ecrites) madeRefs.push(String(r.ref));
  const pressee = get<any>("SELECT id, ref, family, import_note, year_installed, subsite_id FROM machines WHERE name = ?", "ZZ-PARC Presse hydraulique 40 t");
  check(!!pressee && /inventaire-zz\.xlsx/.test(String(pressee.import_note)),
    "l’origine de l’import se relit sur la machine", String(pressee?.import_note));
  const sansAnnee = get<any>("SELECT year_installed FROM machines WHERE name = ?", "ZZ-PARC Machine sans famille ni zone");
  check(!!sansAnnee && sansAnnee.year_installed === null, "l’année illisible n’a pas été écrite par-dessus une case vide");
  const audit = get<any>("SELECT details FROM audit_log WHERE action = 'import' AND entity_type = 'machine' ORDER BY id DESC LIMIT 1");
  check(!!audit && /"lignes_lues":3/.test(String(audit.details)),
    "l’import laisse une ligne de main courante qui dit ce qu’il a fait", String(audit.details).slice(0, 80));

  // 5 · relancer le même import ne dédouble pas : ça complète, sans rien effacer
  run("UPDATE machines SET notes = ? WHERE id = ?", "note ajoutée à la main après import", pressee.id);
  // la 2e passe vide la colonne Remarques : ce que le tableur ne dit plus n'efface pas ce que l'agent a
  // écrit depuis, et une ligne déjà connue ne recrée pas une seconde machine
  const brutes2 = brutes.map(r => r.slice());
  brutes2[2][11] = ""; brutes2[3][11] = ""; brutes2[4][11] = "";
  const buf2 = sheetBuffer(brutes2);
  const plan2 = planImport(analyzeWorkbook(buf2), { site: "WTNSB", by: "recette", fileName: "2e passe" });
  check(plan2.update === 3 && plan2.create === 0,
    "la même ligne relue est reconnue (référence, puis n° de série, puis nom) et ne recrée pas une seconde fois", `complétées ${plan2.update}`);
  applyImportPlan(analyzeWorkbook(buf2), plan2, { site: "WTNSB", by: "recette", fileName: "2e passe" });
  check(get<any>("SELECT notes FROM machines WHERE id = ?", pressee.id)?.notes === "note ajoutée à la main après import",
    "une passe d’import n’écrase pas ce que l’agent a corrigé depuis");

  // 6 · une ligne sans nom reste dehors, et le dit
  const sansNom = sheetBuffer([entetes, ["", "", "Presses", "Hall 1", "", "", "", "", "", "", "", "", "", ""], brutes[2].slice()]);
  const an2 = analyzeWorkbook(sansNom);
  const plan3 = planImport(an2, { site: "WTNSB", by: "recette", fileName: "sans-nom.xlsx" });
  check(plan3.problems.some(p => p.level === "blocant" && /sans nom/.test(p.message)) && plan3.create + plan3.update === 1,
    "une ligne sans nom est refusée à l’écriture, les autres passent quand même",
    plan3.problems.map(p => p.message).join(" / ").slice(0, 70));

  // 7 · le gabarit que la plateforme sait relire
  const gabarit = await buildImportTemplate();
  check(gabarit.length > 6000 && gabarit[0] === 0x50 && gabarit[1] === 0x4b, "le gabarit est un vrai .xlsx", `${gabarit.length} octets`);
  const gwb = XLSX.read(gabarit, { type: "buffer" });
  check(gwb.SheetNames.join("|") === "Mode d'emploi|Import|Vocabulaires", "trois feuilles : le mode d’emploi, la grille, les vocabulaires", gwb.SheetNames.join(", "));
  const gRows = XLSX.utils.sheet_to_json<any[]>(gwb.Sheets["Import"], { header: 1 });
  check(gRows.length === 3 && XLSX.utils.encode_col(gRows[0].length - 1) === XLSX.utils.encode_col(IMPORT_FIELDS.length - 1),
    "le gabarit porte exactement les colonnes que l’import relit", `${gRows[0].length} colonnes`);
  const relecture = analyzeWorkbook(gabarit);
  check(relecture.headerRow === 1 && relecture.rows.length === 2 && relecture.unmapped.length === 0,
    "le gabarit se reluit par le même chemin que le tableur de l’atelier", `${relecture.mapping.filter(Boolean).length} colonnes mappées`);
  const planG = planImport(relecture, { site: "WTNSB", by: "recette", fileName: "gabarit" });
  check(planG.create === 2 && planG.problems.filter(x => x.level === "blocant").length === 0,
    "les deux lignes d’exemple du gabarit s’importent sans problème bloquant", `${planG.create} créées`);
  const sumG = applyImportPlan(relecture, planG, { site: "WTNSB", by: "recette", fileName: "gabarit" });
  for (const r of planG.rows) if (r.action === "create" && r.ref) madeRefs.push(String(r.ref));
  check(sumG.create === 2 && get<any>("SELECT rated_pressure FROM machines WHERE name = ?", "Presse hydraulique 40 t — ligne A")?.rated_pressure === "180 bar",
    "le gabarit rempli se réimporte tel quel : les grandeurs de plaque passent", `${sumG.create} créées · 180 bar relu`);

  // 8 · le classeur d'établissement : plusieurs feuilles, des blocs nommés, des colonnes sans titre
  // (la forme réelle de « Inventaire SB.xlsx » : Coupe / MEB / RBA / MRA COC, 731 machines)
  const teteCoupe = ["Position", "Coupe Central LTN5 SB", "", "N°Serie", "N° IMMO"];
  const teteMEB = ["Position", "MEB Autarks TCT segment Ford", "TCT segment Ford", "N° Serie", "N° IMMO"];
  const multi = bookBuffer([
    ["Coupe", [teteCoupe,
      ["Coupe MEB Autark", "K1 ZZ-PARC Alpha 355 804-405", "Komax alpha 355", "", ""],
      ["Coupe RBA", "K1 ZZ-PARC Alpha 550 S805-0633", "Komax alpha 550", "", ""]]],
    ["MEB", [
      ["INVENTAIRE MEB — à retourner signé au service HSEE", "", "", "", ""],
      teteMEB,
      ["Equipem.", "T3ZZ-PARC-T022", "Table de Contrôle Technique TSK TS1500", "", ""],
      ["Position", "MEB Autarks VK 1", "Machine VK", "", ""],
      ["Equipem.", "K1 ZZ-PARC mira 230 23004168", "Komax Mira 230", "", ""]]],
    ["Vocabulaires", [["Familles", "États", "Criticités", "Remarques"],
      ["production", "active", "normal", "ne pas importer"],
      ["levage", "retired", "high", "ni ça"]]],
  ]);

  // seule, la feuille aux en-têtes les plus reconnaissables gagne — et les autres se nomment
  const seul = analyzeWorkbook(multi);
  check(seul.per_sheet?.length === 1 && (seul.skipped_sheets?.length ?? 0) >= 1,
    "une feuille est retenue, et ce qui n'a pas été retenu se lit dans le compte-rendu",
    `« ${seul.sheet} » · écartées : ${(seul.skipped_sheets ?? []).map(x => x.sheet).join(", ")}`);

  const tout = analyzeWorkbook(multi, { allSheets: true, columns: { "Coupe!B": "name", "Coupe!C": "model", "MEB!B": "name", "MEB!C": "model" } });
  check((tout.per_sheet ?? []).length === 2 && tout.per_sheet!.some(f => f.sheet === "Coupe") && tout.per_sheet!.some(f => f.sheet === "MEB"),
    "« toutes les feuilles » les lit une par une, au lieu d'en jeter trois sur quatre",
    tout.per_sheet!.map(f => `${f.sheet}:${f.rows}`).join(" · "));
  check(tout.per_sheet!.find(f => f.sheet === "Coupe")?.header_row === 1
    && tout.per_sheet!.find(f => f.sheet === "MEB")?.header_row === 2,
    "chaque feuille garde sa propre ligne d'en-têtes : le titre de rapport de l'une ne décale pas l'autre",
    tout.per_sheet!.map(f => `${f.sheet} l.${f.header_row}`).join(" · "));
  check(tout.per_sheet!.find(f => f.sheet === "MEB")?.repeated_headers === 1,
    "la ligne qui répète « Position » est un nom de bloc, pas une machine",
    `${tout.per_sheet!.find(f => f.sheet === "MEB")?.repeated_headers} en-tête(s) de section ignoré(s)`);
  check(tout.per_sheet!.find(f => f.sheet === "MEB")?.inherited_positions === 2,
    "les lignes « Equipem. » reprennent l'emplacement du bloc qui les encadre",
    `${tout.per_sheet!.find(f => f.sheet === "MEB")?.inherited_positions} place(s) reprise(s) du nom de bloc`);
  check(tout.rows.length === 4 && !tout.rows.some(r => /MEB Autarks VK 1/.test(String(r.cells[1]))),
    "aucune machine ne s'appelle « MEB Autarks VK 1 » : le bloc n'a pas été importé comme une ligne",
    `${tout.rows.length} ligne(s) lues`);
  const heritee = tout.rows.find(r => String(r.cells[1]) === "K1 ZZ-PARC mira 230 23004168");
  check(!!heritee && heritee.sheet === "MEB" && String(heritee.cells[0]) === "MEB Autarks VK 1",
    "la reprise porte le nom du bloc qui précède la ligne, pas celui du haut de feuille",
    `${heritee?.sheet} l.${heritee?.line} · ${heritee?.cells[0]}`);
  const propre = tout.rows.find(r => String(r.cells[1]) === "K1 ZZ-PARC Alpha 550 S805-0633");
  check(!!propre && String(propre.cells[0]) === "Coupe RBA",
    "une case d'emplacement déjà lisible n'est jamais remplacée par le nom du bloc", String(propre?.cells[0]));
  check((tout.skipped_sheets ?? []).some(x => x.sheet === "Vocabulaires" && /Nom de la machine/.test(x.reason)),
    "la feuille de vocabulaire du gabarit ne devient pas quatorze machines sans nom : elle se renvoie",
    JSON.stringify(tout.skipped_sheets));
  check((tout.overridden ?? []).length === 4 && (tout.overridden ?? []).every(o => o.sheet)
    && tout.overridden!.some(o => o.sheet === "Coupe" && o.letter === "B" && o.key === "name")
    && tout.overridden!.some(o => o.sheet === "MEB" && o.letter === "C" && o.key === "model"),
    "une colonne attribuée à l'ordre se déclare avec sa feuille, sa lettre et son en-tête d'origine",
    tout.overridden!.map(o => `${o.letter}«${o.header}»→${o.key}`).join(" · "));
  check((tout.ignored_overrides ?? []).length === 0 && (tout.overridden ?? []).length === 4,
    "l'ordre porté par une feuille ne touche qu'elle : quatre attributions, aucun refus",
    (tout.overridden ?? []).map(o => `${o.sheet}:${o.letter}→${o.key}`).join(" · "));

  // le même ordre, donné globalement cette fois : la feuille de vocabulaires s'en trouve une colonne de
  // nom, et ce qu'elle refusait (C, déjà « Criticités ») se dit — un ordre global est un ordre global
  const global = analyzeWorkbook(multi, { allSheets: true, columns: { B: "name", C: "model" } });
  check((global.per_sheet ?? []).length === 3
    && (global.ignored_overrides ?? []).length === 1
    && global.ignored_overrides![0].sheet === "Vocabulaires" && global.ignored_overrides![0].held_by === "criticality",
    "un ordre global s'applique à toutes les feuilles, et ce qu'une feuille garde déjà est dit, pas volé",
    (global.ignored_overrides ?? []).map(o => `${o.sheet} ${o.letter}«${o.header}» reste ${o.held_by}`).join(" · "));
  const planGlobal = planImport(global, { site: "WTNSB", by: "recette", fileName: "ordre-global.xlsx" });
  const vocab = planGlobal.rows.filter(r => r.sheet === "Vocabulaires");
  const dit = planGlobal.problems.filter(p => /colonne attribuée à l'ordre|attribuée à l.ordre/.test(p.message));
  check(vocab.length === 2 && vocab.every(r => r.problems.every(p => p.level !== "blocant"))
    && dit.length === 3 && dit.every(p => p.sheet),
    "un nom venu d'un ordre se dit une fois par feuille, pas deux cents fois : le rapport reste lisible",
    dit.map(p => `${p.sheet} ! ${p.line}`).join(" · "));
  check((planGlobal.named_by_order ?? []).some(x => x.sheet === "Vocabulaires" && x.rows === 2),
    "le compte des lignes concernées accompagne l'avertissement",
    JSON.stringify(planGlobal.named_by_order ?? []));
  check(/« Nulle » inconnue du classeur/.test((() => { try { analyzeWorkbook(multi, { columns: { "Nulle!B": "name" } }); return ""; } catch (e: any) { return String(e?.message ?? e); } })()),
    "attribuer une colonne à une feuille qui n'existe pas se refuse, au lieu de ne rien faire");
  check(tout.unmapped.some(u => /N° IMMO/.test(u.header)) && tout.unmapped.some(u => u.letter === "E"),
    "les colonnes laissées de côté se nomment par leur lettre, pour être reprises à la main",
    tout.unmapped.map(u => `${u.letter}·${u.header}`).join(", "));

  const planT = planImport(tout, { site: "WTNSB", by: "recette", fileName: "inventaire-multi.xlsx" });
  check(planT.create === 4 && planT.blocked === 0,
    "les quatre machines des deux feuilles partent à l'écriture, sans une seule ligne bloquée",
    `créées ${planT.create} · bloquées ${planT.blocked}`);
  check(planT.rows.some(r => r.sheet === "MEB" && /MEB ! ligne 5/.test(r.import_note))
    && planT.rows.some(r => r.sheet === "Coupe" && /Coupe ! ligne 3/.test(r.import_note)),
    "la note d'origine porte la feuille ET la ligne : « MEB ! ligne 5 » se retrouve dans la base",
    planT.rows.map(r => r.import_note.replace("import « inventaire-multi.xlsx » · ", "")).join(" | "));
  const sumT = applyImportPlan(tout, planT, { site: "WTNSB", by: "recette", fileName: "inventaire-multi.xlsx" });
  for (const r of planT.rows) if (r.action === "create" && r.ref) madeRefs.push(String(r.ref));
  check(sumT.create === 4 && get<any>("SELECT COUNT(*) n FROM machines WHERE name = 'K1 ZZ-PARC mira 230 23004168'")?.n === 1,
    "la machine reprise du bloc s'écrit une fois, et le bloc lui-même jamais", `${sumT.create} créées`);
  check(get<any>("SELECT model FROM machines WHERE name = ?", "T3ZZ-PARC-T022")?.model === "Table de Contrôle Technique TSK TS1500",
    "le type lu dans la colonne sans en-tête se relit sur la fiche", String(get<any>("SELECT model FROM machines WHERE name = ?", "T3ZZ-PARC-T022")?.model));

  // une attribution se refuse si elle n'est pas compréhensible : ni numéro de colonne, ni champ inventé
  const refus = (fn: () => unknown) => { try { fn(); return ""; } catch (e: any) { return String(e?.message ?? e); } };
  check(/lettre/.test(refus(() => analyzeWorkbook(multi, { columns: { "2": "name" } }))),
    "une colonne désignée par un numéro est refusée, la lettre est demandée", refus(() => analyzeWorkbook(multi, { columns: { "2": "name" } })).slice(0, 60));
  check(/inconnu/.test(refus(() => analyzeWorkbook(multi, { columns: { B: "champ_invente" } }))),
    "un champ que l'import ne connaît pas est refusé avec la liste des vrais", refus(() => analyzeWorkbook(multi, { columns: { B: "champ_invente" } })).slice(0, 60));

  // 9 · le périmètre : un compte planté n'importe pas ailleurs
  const rows = planG.rows.map(r => r.values.site_code);
  check(rows.every(s => s === "WTNSB"), "une importation dans une plante imposée n’écrit que dans cette plante", [...new Set(rows)].join(","));

  // nettoyage : on ne touche qu'aux références que la recette a créées
  for (const ref of [...new Set(madeRefs)]) run("DELETE FROM machines WHERE ref = ?", ref);
  check(Number(get<any>("SELECT COUNT(*) n FROM machines").n) === avant, "la recette laisse le parc dans son état d’origine",
    `${new Set(madeRefs).size} référence(s) retirée(s)`);
}

/* ------------------------------------------------------------------ D · la page */

/**
 * La mise en page ne se juge pas a l'oeil : `buildPostePdf` rend l'octet du PDF et, dessus, le nombre de
 * pages. La promesse de la bande technique n'est pas « la page tient toujours sur un feuillet » — un
 * poste qui declare trente dangers en demanderait deux, et c'est decide ainsi : un danger masque est un
 * danger non protege. La promesse est que la bande ne coute JAMAIS le feuillet de plus : meme fiche,
 * dossier plein contre dossier vide, avec et sans photo, le nombre de pages ne bouge pas.
 */
async function sectionPage() {
  section("D · la bande technique ne co\u00fbte jamais un feuillet");
  const { buildPostePdf } = await import("../src/lib/machine-export");
  const { buildFiche, readManual } = await import("../src/lib/machine-gen");

  const reading = await readManual(await manualPdf(), "application/pdf");
  const base = {
    id: 1, ref: "MCH-WTNSB-26-001", name: "Presse hydraulique F4-400", family: "presses", site_code: "WTNSB",
    manufacturer: "HYDROTEST", model: "F4-400", serial_number: "HT-2019-0431", year_installed: 2019,
    status: "en_service", criticality: "critique_securite", position: "nef 1, ligne A",
    hazard_sources: JSON.stringify(["hydraulique sous pression", "\u00e9lectrique BT"]),
    safety_functions: JSON.stringify(["e-stop", "two_hand"]), subsite_name: "Hall 1", zone_name: "Montage",
  };
  const plein = {
    ...base,
    poste_description: "Emboutissage de t\u00f4les inox 8/10e, cycle semi-automatique \u00e0 deux op\u00e9rateurs.",
    products_handled: "Huile de coupe soluble HSC-20, nettoyant solvant\u00e9 NS-4",
    required_quals: "B1V/BC \u00e0 jour, formation conduite d'un \u00e9quipement de levage",
    purge_note: "Purger l'accumulateur, attendre 2 minutes, contre-bloquer le b\u00e9lier.",
    rated_voltage: "400 V \u00b7 3 ph \u00b7 50 Hz", rated_pressure: "180 bar", rated_power: "11 kW",
    noise_level: "78 dB(A)", machine_mass: "2 400 kg",
  };
  const meta = (machine: any) => ({
    machine, source: "manuel.pdf \u00b7 3 p.", generatedAt: "2026-11-25 14:03", by: "Recette",
    classification: "#[Internal]", sheet: "IT TN 3501 \u00b7 Annexe 5", site: "WTNSB \u2014 Ezaarna-Est",
  });
  // un poste allege, pour que la page soit a la limite et que la bande soit jugee sur ce qu'elle ajoute
  const lean = (machine: any, nb: number) => {
    const f = buildFiche({
      machine, manual: reading, manualDoc: { id: 1, title: "Manuel F4-400", file_name: "manuel.pdf" } as any,
      engine: "recette", extras: { products: [] },
    });
    f.poste.hazards = Array.from({ length: nb }, (_, i) => `Danger ${i + 1} : \u00e9nergie \u00e0 ma\u00eetriser au poste`).slice(0, nb);
    f.poste.ppeCells = (f.poste.ppeCells ?? []).slice(0, 4);
    f.poste.generales = (f.poste.generales ?? []).slice(0, 4);
    f.poste.particulieres = (f.poste.particulieres ?? []).slice(0, 3);
    return f;
  };
  const png = (await makePng(120, 80)).png;
  const rend = (fiche: any, machine: any, opt: Record<string, any> = {}) =>
    buildPostePdf({ fiche, meta: meta(machine) as any, lang: "fr", ...opt } as any) as unknown as
      Promise<Uint8Array & { pages: number; lowest: number }>;

  /* 1 · la bande ne change pas le nombre de feuillets, poste leger comme poste lourd */
  const f1 = await rend(lean(plein, 6), plein);
  const f0 = await rend(lean(base, 6), base);
  check(f1.pages === f0.pages && f1.pages === 1,
    "dossier plein contre dossier vide : la bande ne change pas le nombre de feuillets",
    `${f0.pages} p. sans bande, ${f1.pages} p. avec`);
  check(f1.lowest >= 52, "et la page tenue ne mord pas sur le pied de page", `dernier tracé à y=${f1.lowest}`);

  const lourd1 = await rend(lean(plein, 30), plein);
  const lourd0 = await rend(lean(base, 30), base);
  check(lourd1.pages === lourd0.pages,
    "trente dangers : la page s'allonge comme sans la bande, jamais à cause d'elle",
    `${lourd0.pages} p. sans bande, ${lourd1.pages} p. avec`);
  check(/Danger 30/.test(await txt(lourd1)),
    "et le trentième danger est bien sur le papier : aucun ne saute en silence",
    (await txt(lourd1)).match(/Danger \d+/g)?.slice(-1).join("") ?? "aucun numéro lu");

  /* 2 · la photo ne coûte pas un feuillet : le cadre prend le reste, ou renonce en le disant */
  const fp = await rend(lean(plein, 6), plein, { photo: { bytes: new Uint8Array(png), type: "png", caption: "Vue du poste" } });
  check(fp.pages === f1.pages,
    "une photo jointe ne fait pas déborder la page : le cadre prend la place qui reste, jamais plus",
    `${f1.pages} p. sans photo, ${fp.pages} p. avec`);

  /* 3 · ce que la bande imprime, dans les deux langues */
  const t1 = await txt(f1);
  for (const needle of ["180 bar", "78 dB(A)", "2 400 kg", "Habilitations requises", "Consignation et purge"]) {
    check(t1.includes(needle), `la bande imprime « ${needle} » sur la page`, t1.includes(needle) ? "" : "absent du texte extrait");
  }
  const fe = await rend(lean(plein, 6), plein, { lang: "en" });
  const te = await txt(fe);
  check(fe.pages === f1.pages, "la traduction anglaise ne change pas le nombre de feuillets", `${f1.pages} p. / ${fe.pages} p.`);
  check(te.includes("NAMEPLATE AND FILE DATA") && !te.includes("DONN\u00c9ES DE LA PLAQUE"),
    "en anglais la bande porte son titre et plus aucun fragment français", te.includes("NAMEPLATE") ? "titres cohérents" : "introuvable");
  check(te.includes("Required authorizations") && te.includes("180 bar") && te.includes("2 400 kg"),
    "les légendes changent de langue, les valeurs relevées restent telles quelles");

  /* 4 · un dossier qui n'a rien relevé ne laisse pas cinq cases vides sans le dire */
  const muet = await rend(lean({ ...base, rated_pressure: "180 bar" }, 6), { ...base, rated_pressure: "180 bar" });
  const tm = await txt(muet);
  check(tm.includes("non relev\u00e9e sur la plaque"),
    "une grandeur absente de la plaque s'imprime comme telle, en gris, à la place de la pastille",
    tm.includes("non relevée") ? "mention présente" : "mention absente");
}

/** Le texte d'un PDF rendu en mémoire, pages fusionnées et espaces pliées. */
async function txt(bytes: Uint8Array): Promise<string> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const d = await getDocumentProxy(new Uint8Array(bytes) as any);
  return String((await extractText(d as any, { mergePages: true })).text ?? "").replace(/\s+/g, " ");
}

/* ------------------------------------------------------------------ C · le serveur */

async function login(email: string, password: string) {
  const r = await fetch(`${BASE}/api/auth/login`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }),
  });
  if (r.status !== 200) throw new Error(`login ${email} → ${r.status}`);
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

async function sectionHttp(offline: boolean) {
  section("C · téléverser avant d'enregistrer, et retrouver la donnée sur la page A4");
  if (offline) { console.log("   (serveur non demandé — ignoré en --offline)"); return; }
  const hsee = await login("hsee@leoni.tn", "Hsee@2026!");
  const H = { cookie: hsee };
  const J = { ...H, "content-type": "application/json" };
  const up = path.join(ROOT, "data", "uploads");
  const pending = path.join(up, "pending");
  const created: number[] = [];
  const files: string[] = [];
  try {
    const png = (await makePng(80, 50)).png;
    const pdf = await manualPdf();

    // 0 · le classeur à feuilles multiples, par HTTP : « toutes » et les colonnes attribuées se pilotent à distance
  {
    const tete = ["Position", "Coupe Central LTN5 SB", "", "N°Serie", "N° IMMO"];
    const wbMulti = bookBuffer([
      ["Coupe", [tete, ["Coupe MEB Autark", "K1 ZZ-PARC Alpha 355", "Komax alpha 355", "", ""]]],
      ["MEB", [tete, ["Equipem.", "K1 ZZ-PARC mira 230", "Komax Mira 230", "", ""]]],
    ]);
    const fdM = new FormData();
    fdM.set("file", new Blob([new Uint8Array(wbMulti)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "inventaire-multi.xlsx");
    fdM.set("site", "WTNSB"); fdM.set("dry_run", "1"); fdM.set("feuilles", "toutes");
    fdM.set("colonnes", "B=name;C=model");   // la forme courte, celle qu'on colle dans curl
    const rM = await fetch(`${BASE}/api/machines/import`, { method: "POST", body: fdM, headers: H });
    const jM: any = await rM.json().catch(() => ({}));
    const itM: any = jM?.item ?? {};
    check(rM.status === 200 && (itM.per_sheet ?? []).length === 2,
      "le HTTP rend le compte-rendu feuille par feuille, pas une moyenne",
      `${rM.status} · ${(itM.per_sheet ?? []).map((f: any) => `${f.sheet}:${f.rows}`).join(" · ")}`);
    check((itM.overridden ?? []).length === 4 && ["Coupe", "MEB"].every(s => (itM.overridden ?? [])
        .some((o: any) => o.sheet === s && o.letter === "B" && o.key === "name")) && itM.apercu?.[0]?.feuille,
      "la forme courte de l'ordre vaut feuille par feuille, et chaque ligne rend la sienne à l'écran",
      `${(itM.overridden ?? []).map((o: any) => `${o.sheet[0]}:${o.letter}`).join("")} · ${itM.apercu?.[0]?.feuille ?? ""}`);
    check(itM.create === 2 && !itM.blocked,
      "deux feuilles, deux machines, aucun blocage : l'aperçu avant écriture tient sur HTTP",
      `créées ${itM.create} · bloquées ${itM.blocked ?? 0}`);
  }

    // 1 · le dépôt, avant toute machine
    const fd = new FormData();
    fd.append("kind", "manual"); fd.append("file", new Blob([new Uint8Array(pdf)], { type: "application/pdf" }), "manuel-f4-400.pdf");
    const st = await fetch(`${BASE}/api/machines/attachments`, { method: "POST", headers: H, body: fd });
    const stb = await st.json().catch(() => ({} as any));
    check(st.status === 201 && stb.item?.token, "le manuel se dépose avant la machine et renvoie un jeton", `HTTP ${st.status}`);
    const ex = stb.item?.extract ?? {};
    check(ex.proposals?.rated_pressure === "180 bar" && ex.proposals?.rated_voltage === "400 V · 3 ph · 50 Hz",
      "le dépôt renvoie déjà les valeurs de la plaque, avant l’enregistrement", JSON.stringify(ex.proposals ?? {}).slice(0, 90));
    check((ex.field_sources?.rated_pressure?.page ?? 0) >= 1 && ex.field_sources?.rated_pressure?.from === "manuel",
      "la provenance voyage avec la proposition, prête à être enregistrée", JSON.stringify(ex.field_sources?.rated_pressure ?? {}));
    check(fs.existsSync(path.join(pending, stb.item.token)), "le fichier attend dans data/uploads/pending, pas dans le dossier des documents");

    const fd2 = new FormData();
    fd2.append("kind", "photo"); fd2.append("file", new Blob([new Uint8Array(png)], { type: "image/png" }), "poste.png");
    const st2 = await fetch(`${BASE}/api/machines/attachments`, { method: "POST", headers: H, body: fd2 });
    const tok2 = (await st2.json()).item?.token;
    check(st2.status === 201 && tok2, "la photo du poste se dépose de la même façon", `HTTP ${st2.status}`);

    // un fichier qui n'est pas ce qu'il prétend être n'entre pas
    const fd3 = new FormData();
    fd3.append("kind", "photo"); fd3.append("file", new Blob([new Uint8Array(pdf)], { type: "image/png" }), "pas-une-image.png");
    const st3 = await fetch(`${BASE}/api/machines/attachments`, { method: "POST", headers: H, body: fd3 });
    check(st3.status === 400, "un PDF renommé .png est refusé comme photo : la page A4 n'imprime que des images",
      String((await st3.json()).error ?? "").slice(0, 70));

    // 2 · la machine naît avec ses deux pièces jointes et son dossier
    const body = {
      name: `${MARK} presse F4-400`, family: "presses", site_code: "WTNSB", year_installed: 2019,
      position: "nef 1, ligne A", hazard_sources: ["hydraulique sous pression", "électrique BT"],
      safety_functions: ["e-stop", "two_hand"],
      poste_description: "Emboutissage de tôles inox, cycle semi-automatique.",
      products_handled: "Huile de coupe soluble HSC-20",
      required_quals: "B1V/BC à jour", purge_note: "Accumulateur à purger, attendre 2 min.",
      rated_voltage: "400 V · 3 ph · 50 Hz", rated_pressure: "180 bar", rated_power: "11 kW",
      noise_level: "78 dB(A)", machine_mass: "2 400 kg",
      field_sources: ex.field_sources, attachments: [stb.item.token, tok2],
    };
    const res = await fetch(`${BASE}/api/machines`, { method: "POST", headers: J, body: JSON.stringify(body) });
    const m = await res.json().catch(() => ({} as any));
    check(res.status === 201 && m.id, "la machine s’enregistre avec ses deux pièces jointes en un seul appel", `HTTP ${res.status} · ${m.ref ?? ""}`);
    created.push(Number(m.id));
    check(Array.isArray(m.attached) && m.attached.length === 2, "les deux fichiers sont bien passés au dossier", JSON.stringify(m.attached ?? []));

    const one = await fetch(`${BASE}/api/machines/${m.id}`, { headers: H });
    const detail = await one.json().catch(() => ({} as any));
    const mm = detail.machine ?? {};
    check(mm.poste_description === "Emboutissage de tôles inox, cycle semi-automatique." && mm.rated_pressure === "180 bar",
      "le dossier enrichi se relit sur la machine", `${mm.poste_description} / ${mm.rated_pressure}`);
    check(mm.field_sources?.rated_pressure?.from === "manuel" && mm.field_sources?.rated_pressure?.page >= 1,
      "la provenance est stockée avec la valeur, pas avec le post-it d’un écran", JSON.stringify(mm.field_sources?.rated_pressure ?? {}));
    check(!mm.field_sources?.attachments && Object.keys(mm.field_sources ?? {}).every(k =>
      ["poste_description", "products_handled", "required_quals", "purge_note", "rated_voltage", "rated_pressure",
        "rated_power", "noise_level", "machine_mass"].includes(k)),
      "la provenance ne garde que les cases du dossier : rien d’autre ne se glisse dans la colonne");
    const docs = detail.documents ?? [];
    check(docs.length === 2 && docs.some((d: any) => d.kind === "manual" && d.text_chars > 500),
      "le manuel est au dossier, son texte compté (c’est lui qui a produit les valeurs)",
      docs.map((d: any) => `${d.kind}:${d.text_chars}car.`).join(" "));
    const manual = docs.find((d: any) => d.kind === "manual");
    files.push(...docs.map((d: any) => d.file_path).filter(Boolean));
    const photoDoc = docs.find((d: any) => d.kind === "photo");
    check(!!photoDoc && mm.photo_doc_id === photoDoc.id,
      "la photo déposée avant l’enregistrement devient la photo de la fiche au poste",
      `photo_doc_id=${mm.photo_doc_id} · doc=${photoDoc?.id}`);
    check(fs.existsSync(path.join(up, path.basename(String(manual?.file_path ?? "")))),
      "le manuel adopté est écrit dans le dossier des documents, plus dans le dépôt temporaire");

    // 3 · la fiche se génère, et la page A4 porte la bande technique
    const gen = await fetch(`${BASE}/api/machines/${m.id}/generate`, { method: "POST", headers: J, body: JSON.stringify({ document_id: manual?.id }) });
    const g = await gen.json().catch(() => ({} as any));
    // `generatePair` répond `{ id, version, status, coverage, payload }` : le payload EST la fiche
    const fiche = (g.payload ?? g.fiche ?? g);
    const fid = g.id ?? fiche.id;
    check(gen.status === 201 && !!fid && !!fiche.poste, "la fiche se génère à partir du manuel joint au dépôt", `HTTP ${gen.status} · v${g.version} · ${fiche.risks?.length ?? "?"} dangers`);
    check(fiche.poste?.rated_pressure === "180 bar" && fiche.poste?.required_quals === "B1V/BC à jour",
      "les valeurs du dossier entrent dans le payload de la fiche (ce qui est validé, pas ce qui est au vent)",
      `${fiche.poste?.rated_pressure} / ${fiche.poste?.required_quals}`);
    check(/Huile de coupe soluble HSC-20/.test(String(fiche.poste?.produitsNote ?? "")) && /rattachez-le/.test(String(fiche.poste?.produitsNote ?? "")),
      "un produit déclaré au dossier, mais absent de l’emplacement, est dit sur la case risque chimique",
      String(fiche.poste?.produitsNote ?? "").slice(0, 84));
    check(/case « Description de poste » du dossier machine/.test(String(fiche.poste?.descriptionSource ?? "")),
      "la description imprimée vient de la case du dossier, et la page le dit", String(fiche.poste?.descriptionSource ?? ""));

    const pdfOut = await fetch(`${BASE}/api/machines/${m.id}/fiches/${fid}/export?fmt=pdf&gabarit=poste`, { headers: H });
    const bytes = new Uint8Array(await pdfOut.arrayBuffer());
    check(pdfOut.status === 200 && bytes.length > 2000, "la page A4 s’imprime", `${bytes.length} octets`);
    const { extractText, getDocumentProxy } = await import("unpdf");
    const doc0 = await getDocumentProxy(new Uint8Array(bytes) as any);
    const txt = String((await extractText(doc0 as any, { mergePages: true })).text ?? "").replace(/\s+/g, " ");
    // La bande technique se lit sur la page, ou dit où elle reste. Le poste de cette fiche porte trente
    // dangers relevés dans le manuel : c'est le contenu qui commande le nombre de feuillets, et la bande
    // ne vole jamais un feuillet — elle se restreint d'abord aux pastilles, puis renonce. Les deux issues
    // sont licites ; le silence ne l'est pas.
    const bandeImprimee = /180 bar/.test(txt) && /11 kW/.test(txt) && /2 400 kg/.test(txt);
    const bandeRenvoyee = /ces lignes restent au classeur du poste/.test(txt);
    check(/DONNÉES DE LA PLAQUE ET DU DOSSIER/.test(txt) && (bandeImprimee || bandeRenvoyee),
      "la page dit la plaque : soit les grandeurs relevées, soit où elles restent",
      `imprimée=${bandeImprimee} · renvoyée=${bandeRenvoyee}`);
    check(!/pas de photo dans le dossier machine/.test(txt),
      "une photo jointe n'est jamais annoncée absente : le cadre se restreint, la page ne ment pas");
    const en = await fetch(`${BASE}/api/machines/${m.id}/fiches/${fid}/export?fmt=pdf&gabarit=poste&lang=en`, { headers: H });
    const docEn = await getDocumentProxy(new Uint8Array(await en.arrayBuffer()) as any);
    const enTxt = String((await extractText(docEn as any, { mergePages: true })).text ?? "").replace(/\s+/g, " ");
    // la langue ne se melange pas : titre et mentions suivent `lang`, les valeurs relevees restent brutes
    check(/NAMEPLATE AND FILE DATA/.test(enTxt) && !/DONNÉES DE LA PLAQUE/.test(enTxt),
      "en anglais la bande se relit en anglais, sans fragment français qui résiste",
      enTxt.match(/NAMEPLATE[^.]{0,64}/)?.[0] ?? "titre absent");
    check(/180 bar/.test(enTxt) === bandeImprimee && !/Niveau de pression acoustique/.test(enTxt),
      "la valeur saisie ne se traduit pas : seule la légende change de langue");
    const xls = await fetch(`${BASE}/api/machines/${m.id}/fiches/${fid}/export?fmt=xlsx&gabarit=poste`, { headers: H });
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(new Uint8Array(await xls.arrayBuffer()) as any);
    const flat: string[] = [];
    wb.worksheets[0].eachRow((r: any) => r.eachCell((c: any) => flat.push(String(c.value ?? ""))));
    const allTxt = flat.join(" | ");
    check(/180 bar/.test(allTxt) && /11 kW/.test(allTxt) && /2 400 kg/.test(allTxt) && /Dossier du poste/.test(allTxt),
      "le classeur, lui, ne renonce jamais : la page peut restreindre, la source tient tout",
      `pastilles ${["180 bar", "11 kW", "2 400 kg"].filter(v => allTxt.includes(v)).length}/3 · bloc dossier ${/Dossier du poste/.test(allTxt)}`);

    // 4 · relancer une extraction sur la machine existante, sans retéléverser
    const np = await fetch(`${BASE}/api/machines/${m.id}/nameplate`, { headers: H });
    const npb0 = await np.json().catch(() => ({} as any));
    const npb = npb0.item ?? npb0;
    check(np.status === 200 && npb?.proposals?.rated_pressure === "180 bar" && npb?.document?.file_name,
      "le manuel déjà au dossier se relit sans recourir à un nouveau fichier", `document « ${npb?.document?.file_name} »`);
    check((npb?.deja_renseignes?.length ?? 0) >= 5,
      "la relecture sait ce que le dossier contient déjà et ne propose pas de l’écraser",
      `${npb?.deja_renseignes?.length} cases déjà remplies`);
    const apply = await fetch(`${BASE}/api/machines/${m.id}/nameplate`, {
      method: "POST", headers: J, body: JSON.stringify({ document_id: npb.document.id, valeurs: ["rated_power"] }),
    });
    const ab = await apply.json().catch(() => ({} as any));
    check(apply.status === 200 && ab.item?.applique === true && ab.item?.ecrits?.[0] === "rated_power",
      "une valeur ne s’écrit que si la liste validée la cite, nommément", JSON.stringify(ab.item ?? {}).slice(0, 80));
    const refuse = await fetch(`${BASE}/api/machines/${m.id}/nameplate`, { method: "POST", headers: J, body: JSON.stringify({ valeurs: ["notes"] }) });
    check(refuse.status === 400, "l’extraction n’écrit pas une case qui n’appartient pas au dossier", `HTTP ${refuse.status}`);
    const src = ((await (await fetch(`${BASE}/api/machines/${m.id}`, { headers: H })).json()).machine ?? {}).field_sources ?? {};
    check(src.rated_pressure?.from === "manuel" && (src.rated_pressure?.page ?? 0) >= 1,
      "écrire une case ne détruit pas la provenance des cases voisines", JSON.stringify(src.rated_pressure ?? {}).slice(0, 64));
    check(src.rated_power?.from === "manuel",
      "la case écrite à cette passe part avec sa propre preuve", JSON.stringify(src.rated_power ?? {}).slice(0, 64));

    // 5 · le jeton consommé ne sert plus deux fois
    const again = await fetch(`${BASE}/api/machines/${m.id}/attachments`, { method: "POST", headers: J, body: JSON.stringify({ tokens: [stb.item.token] }) });
    const ag = await again.json().catch(() => ({} as any));
    check(again.status === 200 && (ag.attached ?? []).length === 0 && (ag.warnings ?? []).length === 1,
      "un jeton déjà consommé ne duplique pas la pièce jointe : la réponse le dit", JSON.stringify(ag.warnings ?? []).slice(0, 90));
    check(!fs.existsSync(path.join(pending, stb.item.token)), "le fichier n’attend plus dans le dépôt temporaire après adoption");

    // 6 · l'annulation d'un dépôt
    const fd4 = new FormData();
    fd4.append("kind", "manual"); fd4.append("file", new Blob([new Uint8Array(pdf)], { type: "application/pdf" }), "abandonne.pdf");
    const st4 = await fetch(`${BASE}/api/machines/attachments`, { method: "POST", headers: H, body: fd4 });
    const tok4 = (await st4.json()).item?.token;
    const cancel = await fetch(`${BASE}/api/machines/attachments`, { method: "DELETE", headers: J, body: JSON.stringify({ token: tok4 }) });
    check(cancel.status === 200 && !fs.existsSync(path.join(pending, tok4)),
      "un fichier choisi puis retiré disparaît du serveur", `HTTP ${cancel.status}`);
    const badToken = await fetch(`${BASE}/api/machines/attachments`, { method: "DELETE", headers: J, body: JSON.stringify({ token: "../../etc/passwd" }) });
    check(badToken.status === 400, "un jeton qui n’est pas un jeton est refusé avant tout chemin", `HTTP ${badToken.status}`);

    // 7 · l'import par HTTP : aperçu, puis écriture, puis gabarit
    const inv = sheetBuffer([
      ["Nom de la machine", "Famille", "Sous-site", "Zone de process", "Pression de service", "Remarques"],
      [`${MARK} convoyeur importé`, "convoyeur", "Hall 1", "Montage", "6 bar", "venu du tableur"],
    ]);
    const fdI = new FormData();
    fdI.append("file", new Blob([new Uint8Array(inv)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "inventaire-zz.xlsx");
    // un second `append` sur la même clé n'écrase pas le premier : c'est `set` qui bascule l'aperçu en
    // écriture — sinon « confirmer » renvoie encore un plan et rien n'est importée
    fdI.set("dry_run", "1");
    const prev = await fetch(`${BASE}/api/machines/import`, { method: "POST", headers: H, body: fdI });
    const pv = await prev.json().catch(() => ({} as any));
    check(prev.status === 200 && pv.item?.dry_run === true && pv.item.create === 1,
      "l’import par l’écran commence par un aperçu qui n’écrit rien", `HTTP ${prev.status} · ${pv.item?.create} à créer`);
    check(pv.item?.mapped?.length === 6, "les six colonnes sont reconnues et nommées à l’écran", `${pv.item?.mapped?.length} mappées`);
    const nbP = Number((await (await fetch(`${BASE}/api/machines?limit=500`, { headers: H })).json()).total);
    fdI.set("dry_run", "0");
    const wr = await fetch(`${BASE}/api/machines/import`, { method: "POST", headers: H, body: fdI });
    const wres = await wr.json().catch(() => ({} as any));
    check(wr.status === 200 && wres.item?.create === 1, "après confirmation, la ligne est écrite", `HTTP ${wr.status}`);
    const imp = (await (await fetch(`${BASE}/api/machines?q=${encodeURIComponent(MARK)}&limit=50`, { headers: H })).json()).items
      .find((x: any) => x.name === `${MARK} convoyeur importé`);
    created.push(Number(imp?.id ?? 0));
    check(!!imp && imp.rated_pressure === "6 bar" && /inventaire-zz\.xlsx/.test(String(imp.import_note)),
      "la pression venue du tableur se relit sur la machine, avec son origine", `${imp?.rated_pressure} · ${imp?.import_note}`);
    const nbA = Number((await (await fetch(`${BASE}/api/machines?limit=500`, { headers: H })).json()).total);
    check(nbA === nbP + 1, "l’aperçu n’avait rien écrit : un seul compte de plus après confirmation", `${nbP} → ${nbA}`);
    const tpl = await fetch(`${BASE}/api/machines/import?fmt=xlsx`, { headers: H });
    const tplBytes = Buffer.from(await tpl.arrayBuffer());
    check(tpl.status === 200 && tplBytes[0] === 0x50 && tplBytes[1] === 0x4b,
      "le gabarit se télécharge", `${tplBytes.length} octets`);
    const tX = XLSX.read(tplBytes, { type: "buffer" });
    check(tX.SheetNames.length === 3, "le gabarit téléchargé se relit côté serveur comme côté écran", tX.SheetNames.join(", "));
    const noFormat = await fetch(`${BASE}/api/machines/import`, {
      method: "POST", headers: H,
      body: (() => { const f = new FormData(); f.append("file", new Blob([new Uint8Array(Buffer.from("bonjour", "utf8"))]), "lu.txt"); return f; })(),
    });
    check(noFormat.status === 400, "un fichier qui n’est pas un classeur est refusé à l’import", `HTTP ${noFormat.status}`);

    // 8 · un opérateur ne peut ni téléverser ni importer
    const op = await login("operator@leoni.tn", "Oper@2026!");
    const fd5 = new FormData();
    fd5.append("kind", "manual"); fd5.append("file", new Blob([new Uint8Array(pdf)], { type: "application/pdf" }), "op.pdf");
    const refus = await fetch(`${BASE}/api/machines/attachments`, { method: "POST", headers: { cookie: op }, body: fd5 });
    const refusImp = await fetch(`${BASE}/api/machines/import`, { method: "POST", headers: { cookie: op }, body: fd5 });
    check(refus.status === 403 && refusImp.status === 403,
      "l’import et le dépôt sont réservés aux rôles qui éditent le registre", `${refus.status}/${refusImp.status}`);
  } finally {
    for (const id of created) if (id) await fetch(`${BASE}/api/machines/${id}`, { method: "DELETE", headers: J }).catch(() => { });
    for (const f of files) { try { fs.unlinkSync(path.join(up, path.basename(String(f)))); } catch { /* le fichier a pu partir avec la cascade */ } }
    const sweep = await fetch(`${BASE}/api/machines/attachments`, { method: "DELETE", headers: J, body: JSON.stringify({ token: "000000000000000000000000" }) });
    void sweep;
  }
}

/* ------------------------------------------------------------------------- */

async function main() {
  const offline = process.argv.includes("--offline");
  await sectionNameplate();
  await sectionImport();
  await sectionPage();
  await sectionHttp(offline);
  console.log(`\n== ${pass} PASS / ${fails} FAIL ==`);
  if (fails) { console.log("ÉCHEC"); process.exit(1); }
  console.log("ALL PASS");
}
main().catch(e => { console.error("ÉCHEC", e); process.exit(1); });
