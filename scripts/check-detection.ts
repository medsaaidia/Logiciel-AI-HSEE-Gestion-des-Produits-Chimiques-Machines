/*
 * Corpus de difficulté pour la détection — FDS et manuelles de machines importées.
 *
 * Le parc de l'établissement contient 96 FDS générées depuis le classeur : elles sont propres,
 * monocolumnes, et ne portent ni énoncés P ni ligne « Couleur ». Elles ne peuvent donc pas dire si
 * le détecteur tient la diversité réelle. Ce fichier aligne onze mises en page que les fournisseurs
 * publient vraiment (tableaux à deux colonnes, codes espacés « H 225 », listes où la lettre n'est
 * écrite qu'une fois, groupes « P301+P310+P330 », libellés français ou arabes, valeur vide après le
 * deux-points, « Odeur : Aucune ») et exige du parseur qu'il rende exactement ce que le document dit.
 *
 * Deux usages :
 *   npm run check:detection            → assertions sur les deux corpus + couverture mesurée sur les 96 FDS
 *   npm run check:detection -- --json  → mêmes résultats en JSON (consommé par la revue et par les tests)
 *
 * La sortie est en français, comme les autres suites, et l'exit code est non nul au premier manquement.
 */
import fs from "fs";
import path from "path";

const ROOT = path.join(__dirname, "..");
const AS = (p: string) => path.join(ROOT, p);

type Attendu = {
  /** ce que le document annonce, ligne à ligne, tel qu'un extracteur de texte le rendrait */
  nom: string;
  texte: string;
  h?: string[];
  p?: string[];
  /** aucune autre référence H…/P… ne doit être inventée */
  h_exact?: boolean;
  couleur?: string;
  odeur?: string;
  signal?: string;
  /** ce que le détecteur doit refuser d'inventer */
  absent?: string[];
  /** rangement et déchet : les deux cases que le registre laissait vides */
  temp_min?: number;
  /** la case « rangement » doit retenir ceci, et pas cela (un bloc §7 recopié tout entier) */
  rangement?: { contient: string[]; exclu: string[] };
  /** un renvoi du fournisseur ne doit pas être annoncé comme une mesure lue */
  notes_absentes?: string[];
  temp_max?: number;
  dechet?: string;
};

/* ── le corpus : onze FDS, onze pièges différents ────────────────────── */
const CORPUS: Attendu[] = [
  {
    nom: "étiquette française, codes espacés et groupes de conseils",
    texte: [
      "2. IDENTIFICATION DES DANGERS",
      "2.1 Classification de la substance ou du mélange",
      "Mention d'avertissement : Attention",
      "Mentions de danger :",
      "H 225 : Liquide et vapeurs très inflammables.",
      "H 315 : Provoque une irritation cutanée.",
      "H 319 : Provoque une sévère irritation des yeux.",
      "EUH 066 : L'exposition répétée peut provoquer dessèchement ou gerçures de la peau.",
      "Conseils de prudence :",
      "P 210 : Tenir à l'écart de la chaleur et des surfaces chaudes.",
      "P 261 : Éviter de respirer les poussières, fumées, gaz, brouillards, vapeurs, aérosols.",
      "P 280 : Porter des gants de protection et un équipement de protection des yeux.",
      "P 303+P 361+P 353 : SI SUR LA PEAU : Enlever immédiatement les vêtements contaminés.",
      "P 403+P 233 : Stocker dans un endroit bien ventilé. Maintenir le récipient fermé.",
      "7. MANIPULATION ET STOCKAGE",
      "Conditions de stockage : conserver entre 10 °C et 30 °C, à l'abri du gel.",
      "13. CONSIDERATIONS RELATIVES A L'ELIMINATION",
      "Code déchet : 08 01 11* — emballages souillés contenant des substances dangereuses.",
      "9. PROPRIÉTÉS PHYSIQUES ET CHIMIQUES",
      "Aspect : liquide",
      "Couleur : brun à noir",
      "Odeur : caractéristique, éthérée",
      "Seuil d'odeur : non déterminé",
    ].join("\n"),
    h: ["H225", "H315", "H319", "EUH066"],
    p: ["P210", "P261", "P280", "P303", "P361", "P353", "P403", "P233"],
    couleur: "brun",
    odeur: "caractéristique",
    signal: "Warning",
    temp_min: 10,
    temp_max: 30,
    dechet: "08 01 11*",
  },
  {
    nom: "tableau anglais à deux colonnes : la lettre seule sur sa ligne",
    texte: [
      "2. HAZARD IDENTIFICATION",
      "Signal word: Warning",
      "Hazard statement",
      "H",
      "225",
      "Highly flammable liquid and vapour",
      "H",
      "336",
      "May cause drowsiness or dizziness",
      "Precautionary statement",
      "P",
      "210",
      "Keep away from heat, hot surfaces, sparks, open flames",
      "P",
      "370+372",
      "If in case of fire or exposure: seek medical advice",
      "8. EXPOSURE CONTROLS",
      "Appearance: clear liquid",
      "Colour: colourless",
      "Odour: petroleum-like",
    ].join("\n"),
    h: ["H225", "H336"],
    p: ["P210", "P370", "P372"],
    couleur: "colourless",
    odeur: "petroleum",
    signal: "Warning",
  },
  {
    nom: "liste où la lettre n'est écrite qu'une fois",
    texte: [
      "2. IDENTIFICATION DES DANGERS",
      "Mentions de danger : H225, 315, 336, H411",
      "Conseils de prudence : P210, 233, 240, 243, P280, 303+361+353, P403+233",
      "9. PROPRIÉTÉS PHYSIQUES ET CHIMIQUES",
      "Aspect / Couleur : liquide incolore",
      "Odeur : essence",
    ].join("\n"),
    h: ["H225", "H315", "H336", "H411"],
    p: ["P210", "P233", "P240", "P243", "P280", "P303", "P361", "P353", "P403", "P233"],
    couleur: "incolore",
    odeur: "essence",
  },
  {
    nom: "colonnes agglutinées par l'extraction",
    texte: [
      "2. HAZARDS IDENTIFICATION",
      "ClassificationH225H315H319Flammable liquidCategory 2",
      "PrecautionaryCodeH225H319AdviceP210P233P280P370",
      "9. PHYSICAL AND CHEMICAL PROPERTIES",
      "AppearanceClear liquidColourColourlessOdourCharacteristic",
    ].join("\n"),
    h: ["H225", "H315", "H319"],
    p: ["P210", "P233", "P280", "P370"],
    couleur: "colourless",
    odeur: "characteristic",
  },
  {
    nom: "codes avec tiret et libellé allemand",
    texte: [
      "2. KENNZEICHNUNG",
      "Gefahrenhinweise: H-225, H-319, EUH-066",
      "Sicherheitshinweise: P-210, P-240, P-280, P-303+P-361+P-353",
      "9. PHYSIKALISCHE UND CHEMISCHE INFORMATIONEN",
      "Erscheinungsbild: Flüssig",
      "Farbe: blau",
      "Geruch: charakteristisch",
    ].join("\n"),
    h: ["H225", "H319", "EUH066"],
    p: ["P210", "P240", "P280", "P303", "P361", "P353"],
    couleur: "blau",
  },
  {
    nom: "bornes isolées, Fahrenheit et protection contre le gel",
    texte: [
      "2. HAZARD IDENTIFICATION",
      "Hazard statements: H225 H319 H336",
      "Precautionary statements: P210 P240 P280 P370 P403",
      "7. HANDLING AND STORAGE",
      "Safe handling: Use only in well-ventilated areas; keep away from ignition sources. Storage conditions: Keep container tightly closed. Do not freeze. Store below 86 °F. Incompatible materials: See compatibility group guidance.",
      "9. PHYSICAL AND CHEMICAL PROPERTIES",
      "Appearance: clear liquid",
      "Colour: amber",
      "13. DISPOSAL CONSIDERATIONS",
      "Waste code: 15 01 10*",
      "Flash point / boiling point: Refer to product-specific information",
    ].join("\n"),
    h: ["H225", "H319", "H336"],
    p: ["P210", "P240", "P280", "P370", "P403"],
    couleur: "amber",
    temp_max: 30,
    temp_min: 0,
    dechet: "15 01 10*",
    rangement: { contient: ["Keep container tightly closed", "86"], exclu: ["Safe handling", "Incompatible materials"] },
    notes_absentes: ["Point d.?clair lu"],
  },
  {
    nom: "libellé laissé vide, valeur sur la ligne suivante",
    texte: [
      "2. IDENTIFICATION DES DANGERS",
      "Mentions de danger : H225 H319",
      "Conseils de prudence : P210 P240 P280 P370 P403",
      "9. PROPRIÉTÉS PHYSIQUES ET CHIMIQUES",
      "Aspect / Couleur :",
      "Odeur :",
      "Autres informations : pH non déterminé",
    ].join("\n"),
    h: ["H225", "H319"],
    p: ["P210", "P240", "P280", "P370", "P403"],
    absent: ["Autres informations"],
  },
  {
    nom: "« Aucune » n'est pas une odeur",
    texte: [
      "2. IDENTIFICATION DES DANGERS",
      "Mentions de danger : H315 H319 H335",
      "Conseils de prudence : P261 P280 P302 P305+P351+P338",
      "9. PROPRIÉTÉS PHYSIQUES ET CHIMIQUES",
      "Aspect : solide",
      "Couleur : blanc",
      "Odeur : Aucune",
      "Seuil d'odeur : Non applicable",
    ].join("\n"),
    h: ["H315", "H319", "H335"],
    p: ["P261", "P280", "P302", "P305", "P351", "P338"],
    couleur: "blanc",
    absent: ["Aucune", "Non applicable"],
  },
  {
    nom: "FDS arabe : libellés arabes autour des codes CLP",
    texte: [
      "2. تحديد الأخطار",
      "كلمة التحذير: خطر",
      "عبارات الخطر: H225 H319 H411",
      "عبارات الحذر: P210 P240 P280 P370",
      "9. الخصائص الفيزيائية والكيميائية",
      "المظهر: سائل",
      "اللون: أخضر",
    ].join("\n"),
    h: ["H225", "H319", "H411"],
    p: ["P210", "P240", "P280", "P370"],
    couleur: "أخضر",
  },
  {
    nom: "beaucoup de codes : la coupe doit être annoncée",
    texte: [
      "2. HAZARD IDENTIFICATION",
      ...Array.from({ length: 30 }, (_, i) => `H${200 + i}: Statement number ${i}.`),
      "9. PHYSICAL AND CHEMICAL PROPERTIES",
      "Appearance: viscous liquid",
      "Colour: dark brown",
    ].join("\n"),
    h: ["H200", "H201", "H202", "H225", "H229"],
    couleur: "brown",
  },
  {
    nom: "codes hors dictionnaire : conservés, pas inventés",
    texte: [
      "2. HAZARD IDENTIFICATION",
      "Hazard statements: H201 H202 H273",
      "Precautionary statements: P101 P109",
      "Colour: pale yellow",
    ].join("\n"),
    h: ["H201", "H202", "H273"],
    p: ["P101", "P109"],
    couleur: "pale yellow",
  },
  {
    nom: "section 2 hors d'usage : les codes restent pris dans tout le document",
    texte: [
      "SECTION TWO — RISKS",
      "read this before use",
      "10. STABILITY AND REACTIVITY",
      "Stable under normal conditions.",
      "16. OTHER INFORMATION",
      "Full classification text: H225 H226 H302 H315 H319 H335 H336 H412",
      "Full precautionary text: P210 P240 P260 P264 P270 P271 P280 P301+P312+P330 P302+P352 P305+P351+P338 P403+P233 P405 P501",
      "Colour: light amber",
    ].join("\n"),
    h: ["H225", "H226", "H302", "H315", "H319", "H335", "H336", "H412"],
    p: ["P210", "P240", "P260", "P264", "P270", "P271", "P280", "P301", "P312", "P330", "P302", "P352", "P305", "P351", "P338", "P403", "P233", "P405", "P501"],
    couleur: "amber",
  },
];


/* ── le corpus des manuels : la plaque gravée, le tableau, la prose qui n'est pas une plaque ── */

type Manuel = {
  nom: string;
  lignes: string[];
  /** clé du dossier → valeur attendue */
  attendus: Record<string, string | RegExp>;
  /** clé qui doit rester vide, quoi que dise le texte */
  vides?: string[];
};

const MANUELS: Manuel[] = [
  {
    nom: "plaque gravée, sans ponctuation",
    lignes: [
      "HYDROTEST GmbH",
      "TYPE F4-400",
      "Nr. 2019-0431",
      "Ue 400 V~ 3 ph 50 Hz",
      "Pe 11 kW",
      "m 2 400 kg",
      "LpA 78 dB(A)",
      "Baujahr 2019",
    ],
    attendus: {
      model: "F4-400",
      rated_voltage: /^400 V/,
      rated_power: "11 kW",
      machine_mass: "2 400 kg",
      noise_level: "78 dB(A)",
    },
  },
  {
    nom: "tableau du manuel : la valeur dans la cellule du dessous",
    lignes: [
      "Données techniques",
      "Tension d'alimentation",
      "400 V · 3 ph · 50 Hz",
      "Puissance installée",
      "11 kW",
      "Pression de service",
      "180 bar",
      "Niveau de pression acoustique",
      "78 dB(A)",
      "Masse de la machine",
      "2 400 kg",
    ],
    attendus: {
      rated_voltage: /^400 V · 3 ph · 50 Hz$/,
      rated_power: "11 kW",
      rated_pressure: "180 bar",
      noise_level: "78 dB(A)",
      machine_mass: "2 400 kg",
    },
  },
  {
    nom: "libellé rappelé au milieu de la ligne",
    lignes: [
      "Table 3 — Rated power: 5.5 kW",
      "Table 4 — Sound pressure level: 79 dB(A)",
      "See chapter 2 for the description of the machine.",
    ],
    attendus: { rated_power: "5.5 kW", noise_level: "79 dB(A)" },
  },
  {
    nom: "plaque allemande, abréviations comprises",
    lignes: [
      "Modell HB-250",
      "Werknummer 24-1187",
      "Nennspannung 400 V",
      "Gesamtleistung 7,5 kW",
      "Betriebsdruck 60 bar",
      "Schalldruckpegel 79 dB(A)",
      "Gesamtgewicht 1 850 kg",
    ],
    attendus: {
      rated_voltage: "400 V",
      rated_power: /7[,\.]5 kW/,
      rated_pressure: "60 bar",
      noise_level: "79 dB(A)",
      machine_mass: "1 850 kg",
      serial_number: "24-1187",
    },
  },
  {
    nom: "la prose du manuel n'est pas une plaque",
    lignes: [
      "2. MISE EN SERVICE",
      "La pression de service doit être contrôlée tous les six mois par une personne habilitée.",
      "La puissance installée est indiquée sur la plaque signalétique fixée au bâti.",
      "Le niveau sonore dépend du montage ; porter un casque anti-bruit au poste.",
      "Ne jamais dépasser 2 tonnes sur le pont roulant du hall C.",
    ],
    attendus: {},
    vides: ["rated_pressure", "rated_power", "noise_level", "machine_mass"],
  },
];

/* ── exécution ──────────────────────────────────────────────────────────── */
const FAIL: string[] = [];
const PASS: string[] = [];
const check = (name: string, cond: boolean, detail = "") => {
  if (cond) PASS.push(name);
  else FAIL.push(`${name}${detail ? ` — ${detail}` : ""}`);
};

async function main() {
  const { parseSdsText } = await import("../src/lib/sds-parse");
  const json = process.argv.includes("--json");
  const rapport: any[] = [];

  for (const cas of CORPUS) {
    const res = parseSdsText(cas.texte);
    const d = res.draft as Record<string, any>;
    const h = (d.h_statements ?? []) as string[];
    const p = (d.p_statements ?? []) as string[];
    const aspect = String(d.appearance ?? "");
    const notes = (res.notes ?? []).join(" · ");

    const manquantsH = (cas.h ?? []).filter(c => !h.includes(c));
    const manquantsP = (cas.p ?? []).filter(c => !p.includes(c));
    check(`${cas.nom} · énoncés de danger`, !manquantsH.length, `attendu ${(cas.h ?? []).join(",")} · manquant ${manquantsH.join(",")}${h.length ? ` · rendu ${h.join(",")}` : ""}`);
    check(`${cas.nom} · conseils de prudence`, !manquantsP.length, `attendu ${(cas.p ?? []).join(",")} · manquant ${manquantsP.join(",")}${p.length ? ` · rendu ${p.slice(0, 8).join(",")}${p.length > 8 ? "…" : ""}` : ""}`);
    if (cas.couleur) check(`${cas.nom} · couleur`, new RegExp(cas.couleur, "i").test(aspect), `« ${cas.couleur} » absent d'« aspect » = « ${aspect || "(vide)"} »`);
    if (cas.odeur) check(`${cas.nom} · odeur`, new RegExp(cas.odeur, "i").test(String(d.odor ?? "")), `« ${cas.odeur} » absent d'« odeur » = « ${d.odor ?? "(vide)"} »`);
    if (cas.temp_min !== undefined) check(`${cas.nom} · température basse`, Number(d.temp_min) === cas.temp_min, `temp_min = ${JSON.stringify(d.temp_min)} au lieu de ${cas.temp_min}`);
    if (cas.temp_max !== undefined) check(`${cas.nom} · température haute`, Number(d.temp_max) === cas.temp_max, `temp_max = ${JSON.stringify(d.temp_max)} au lieu de ${cas.temp_max}`);
    if (cas.dechet) check(`${cas.nom} · code déchet`, String(d.waste_code ?? "") === cas.dechet, `waste_code = « ${d.waste_code ?? "(vide)"} » au lieu de « ${cas.dechet} »`);
    if (cas.signal) check(`${cas.nom} · mention d'avertissement`, d.signal_word === cas.signal, `« ${d.signal_word || "(vide)"} » au lieu de « ${cas.signal} »`);
    for (const interdit of cas.absent ?? []) {
      check(`${cas.nom} · « ${interdit} » refusé`, !new RegExp(interdit, "i").test(`${aspect} ${d.odor ?? ""}`), `le détecteur a recopié « ${interdit} » dans aspect/odeur`);
    }
    if (cas.rangement) {
      const v = String(d.storage_notes ?? "");
      for (const mot of cas.rangement.contient)
        check(`${cas.nom} · rangement retient « ${mot} »`, new RegExp(mot, "i").test(v),
          `storage_notes = « ${v.slice(0, 130) || "(vide)"} »`);
      for (const mot of cas.rangement.exclu)
        check(`${cas.nom} · rangement ne recopie pas « ${mot} »`, !new RegExp(mot, "i").test(v),
          `la case rangement a avalé « ${mot} » : ${v.slice(0, 130)}`);
    }
    for (const motif of cas.notes_absentes ?? [])
      check(`${cas.nom} · aucune mesure annoncée pour « ${motif} »`, !new RegExp(motif, "i").test(notes),
        `le renvoi du fournisseur a été présenté comme lu : ${(notes.match(new RegExp(`[^·]{0,70}${motif}[^·]{0,70}`, "i")) ?? [""])[0].trim()}`);
    rapport.push({ cas: cas.nom, h: h.length, p: p.length, aspect, odeur: d.odor ?? "", manqués_h: manquantsH, manqués_p: manquantsP, notes , cles: Object.keys(d) });
  }

  /* ── les manuels : ce que la plateforme propose, et seulement cela ── */
  const { readNameplate } = await import("../src/lib/nameplate");
  const lecture = (lignes: string[]) => readNameplate({
    pages: 1, chars: lignes.join("\n").length, scanned: false,
    lines: lignes.map(t => ({ page: 1, text: t })), text: lignes.join("\n"), warnings: [],
  } as any);
  const bilans: { cas: string; proposes: number; attendu: number; manques: string[] }[] = [];
  for (const m of MANUELS) {
    const r = lecture(m.lignes);
    const p = r.proposals as Record<string, string>;
    const manques: string[] = [];
    for (const [champ, dit] of Object.entries(m.attendus)) {
      const eu = p[champ] ?? "";
      const bon = dit instanceof RegExp ? dit.test(eu) : eu.includes(dit);
      check(`manuel · ${m.nom} · ${champ}`, bon, eu ? `« ${eu} »` : `rien proposé (${Object.keys(p).join(", ") || "aucune proposition"})`);
      if (!bon) manques.push(champ);
    }
    for (const vide of m.vides ?? [])
      check(`manuel · ${m.nom} · ${vide} reste vide`, !p[vide], `proposé « ${p[vide]} » — la preuve manque dans le texte`);
    bilans.push({ cas: m.nom, proposes: Object.keys(p).length, attendu: Object.keys(m.attendus).length, manques });
  }

  /* couverture mesurée sur les FDS réellement stockées : rien n'est affirmé, tout est compté */
  const dir = AS("data/uploads");
  const mes = { fichiers: 0, erreur: 0, h: 0, p: 0, aspect: 0, couleur: 0, odeur: 0, cas: 0, un: 0, signal: 0, temp: 0, dechet: 0 };
  if (fs.existsSync(dir)) {
    const { parseSdsPdf, extractPdfText } = await import("../src/lib/sds-parse");
    for (const f of fs.readdirSync(dir).filter(x => /\.pdf$/i.test(x)).sort()) {
      try {
        const buf = fs.readFileSync(path.join(dir, f));
        const d = (await parseSdsPdf(buf)).draft as Record<string, any>;
        const texte = await extractPdfText(buf);
        mes.fichiers++;
        if ((d.h_statements ?? []).length) mes.h++;
        if ((d.p_statements ?? []).length) mes.p++;
        if (d.appearance) mes.aspect++;
        if (/\b(?:couleur|colou?r|farbe|kleur|colore)\s*:/i.test(texte)) mes.couleur++;
        if (d.odor) mes.odeur++;
        if (d.cas_number) mes.cas++;
        if (d.un_number) mes.un++;
        if (d.signal_word) mes.signal++;
        if (d.temp_min !== undefined || d.temp_max !== undefined) mes.temp++;
        if (d.waste_code) mes.dechet++;
      } catch { mes.erreur++; }
    }
  }

  /* ── dernière marche : toute clé produite par le parseur doit avoir une colonne où s'écrire ── */
  const produites = new Set<string>(rapport.flatMap(r => r.cles));
  const colonnes = new Set<string>();
  const base = { produits: 0, temp: 0, dechet: 0, aspect: 0, odeur: 0, h: 0, p: 0 };
  try {
    const Database = (await import("better-sqlite3")).default;
    const db = new Database(AS("data/hsee.db"), { readonly: true });
    for (const r of db.prepare("PRAGMA table_info(chemicals)").all() as any[]) colonnes.add(String(r.name));
    const lu = db.prepare(`SELECT COUNT(*) AS produits,
        SUM(temp_min IS NOT NULL OR temp_max IS NOT NULL) AS temp,
        SUM(waste_code IS NOT NULL AND waste_code <> '') AS dechet,
        SUM(appearance IS NOT NULL AND appearance <> '') AS aspect,
        SUM(odor IS NOT NULL AND odor <> '') AS odeur,
        SUM(h_statements IS NOT NULL AND h_statements <> '[]') AS h,
        SUM(p_statements IS NOT NULL AND p_statements <> '[]') AS p
      FROM chemicals`).get() as any;
    Object.assign(base, lu);
    db.close();
  } catch { /* base absente : la mesure s'arrête au corpus */ }

  if (colonnes.size) {
    const orphelines = [...produites].filter(c => !colonnes.has(c));
    check("toute clé du brouillon d'import a sa colonne dans le registre", orphelines.length === 0,
      orphelines.length ? `nulle part où s'écrire : ${orphelines.join(", ")}` : `${produites.size} clés du corpus, toutes logées`);
  }

  if (json) { console.log(JSON.stringify({ assertions: { pass: PASS.length, fail: FAIL.length, manquants: FAIL }, corpus: rapport, stockees: mes, registre: base, brouillon: [...produites] }, null, 1)); }
  else {
    console.log("\n── corpus de difficulté ──");
    for (const r of rapport)
      console.log(`  ${r.manqués_h.length + r.manqués_p.length ? "→" : " "} ${r.cas}\n      ${r.h} code(s) H, ${r.p} code(s) P · aspect « ${(r.aspect || "—").slice(0, 34)} » · odeur « ${(r.odeur || "—").slice(0, 18)} »${r.manqués_h.length ? `\n      H manquants : ${r.manqués_h.join(", ")}` : ""}${r.manqués_p.length ? `\n      P manquants : ${r.manqués_p.join(", ")}` : ""}`);
    console.log("\n── manuels de machines ──");
    for (const b of bilans)
      console.log(`  ${b.manques.length ? "→" : " "} ${b.cas} · ${b.proposes} proposition(s) sur ${b.attendu} attendue(s)${b.manques.length ? ` · manque : ${b.manques.join(", ")}` : ""}`);
    console.log(`\n── FDS réellement stockées (${mes.fichiers} fichiers${mes.erreur ? `, ${mes.erreur} illisibles` : ""}) ──`);
    console.log(`  énoncés H : ${mes.h} · conseils P : ${mes.p} · mention d'avertissement : ${mes.signal}`);
    console.log(`  aspect : ${mes.aspect} · couleur annoncée par le document : ${mes.couleur} · odeur : ${mes.odeur} · CAS : ${mes.cas} · UN : ${mes.un}`);
    console.log(`  plage de stockage : ${mes.temp} · code déchet : ${mes.dechet}`);
    console.log(`  dans le registre (${base.produits} produits) : aspect ${base.aspect} · odeur ${base.odeur} · H ${base.h} · P ${base.p} · stockage ${base.temp} · déchet ${base.dechet} — ce que les documents importés n'apportaient pas reste à saisir à la main`);
  }
  console.log(`\n${PASS.length} PASS / ${FAIL.length} FAIL`);
  if (FAIL.length) { for (const f of FAIL) console.log("   FAIL " + f); process.exit(1); }
}
main().catch(e => { console.error(e); process.exit(1); });
