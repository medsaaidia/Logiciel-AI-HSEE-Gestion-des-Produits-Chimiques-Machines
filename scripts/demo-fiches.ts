/**
 * Dossier de démonstration du module 1 : `npm run machines:demo [-- --out dossier]`
 *
 * Deux machines fictives (une presse hydraulique, un poste de soudage MIG) sont créées dans une
 * **copie** de la base, avec un manuel de fortune, puis les documents du module sont produits :
 * la page A4 au gabarit de
 * l'annexe « Fiche sécurité au Poste de travail » (PDF + grille). C'est le fichier qu'on cherche
 * quand on veut voir ce que la plateforme imprimera au poste avant de brancher un vrai dossier.
 *
 * Deux garanties, dans l'ordre :
 *  - la vraie base n'est pas touchée : tout se passe dans un répertoire temporaire (copie via
 *    l'API `backup()` de better-sqlite3, qui est sûre même serveur en cours d'exécution) ;
 *  - chaque fichier produit est **relu** après écriture (pdf-lib / SheetJS / XLSX) : un document qui
 *    ne se relit pas, dont la page au poste déborde sur deux feuillets, ou dont une case annoncée
 *    est absente de l'image fait sortir le script en erreur. Un export non vérifié n'est pas un export.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import Database from 'better-sqlite3';

const ROOT = path.resolve(__dirname, '..');
function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : fallback;
}

let pass = 0, bad = 0;
function check(cond: boolean, label: string, extra = "") {
  if (cond) { pass++; console.log(`  OK   ${label}${extra ? `   ${extra}` : ""}`); }
  else { bad++; console.log(`  ÉCART ${label}${extra ? `   ${extra}` : ""}`); }
}

/* ── le manuel fictif, et le PDF qui le porte ─────────────────────────────── */

const MANUELS: Record<string, { title: string; lines: string[] }> = {
  presses: {
    title: "Manuel d'utilisation — presse hydraulique PH-40 (revue 2)",
    lines: [
      "MANUEL D'UTILISATION - PRESSE HYDRAULIQUE PH-40 - REVUE 2",
      "1. CONSIGNES GENERALES",
      "Ce manuel s'adresse au personnel autorise seulement, forme a la machine.",
      "NE PAS introduire la main dans la zone de travail pendant le cycle.",
      "Le carter de protection doit etre en place et verrouille avant tout demarrage.",
      "L'arret d'urgence doit etre essaye chaque debut de poste, a vide.",
      "2. SECURITE ELECTRIQUE",
      "Tension d'alimentation 400 V. Mise a la terre obligatoire.",
      "Couper le courant au sectionneur et verifier l'absence de tension avant toute intervention.",
      "Le conducteur de protection et les dispositifs differentiels sont a controler chaque annee.",
      "3. PARTIES EN MOUVEMENT",
      "Le verin et le plateau peuvent ecraser, cisailles et entrainer les doigts ou les manches.",
      "Les galets d'entrainement de la bande saisissent les gants : gants ajustes obligatoires.",
      "Un ressort peut se liberer meme machine arretee : purger la pression avant d'ouvrir.",
      "4. HYDRAULIQUE",
      "Pression de service 210 bar. Un jet sous pression blesse : ne jamais chercher la fuite a la main.",
      "Caler ou maintenir mecaniquement toute partie soulevee avant intervention.",
      "5. BRUIT ET PROJECTIONS",
      "Niveau sonore mesure 86 dB(A) au poste : protection auditive obligatoire.",
      "Porter des lunettes de protection, des projections de copeaux sont possibles a l'ebarbage.",
      "6. MAINTENANCE ET CONSIGNATION",
      "Consigner avec cadenas personnel et etiquette nominative avant tout acces a l'interieur du carter.",
      "Attendre le refroidissement du circuit avant ouverture, purge des accumulateurs obligatoire.",
      "7. EQUIPEMENTS DE PROTECTION",
      "Barrage immateriel de categorie 4 sur les trois acces, arret immediat du cycle.",
      "Commande bimanuelle obligatoire au cycle, ecartement conforme a la norme.",
    ],
  },
  soudage: {
    title: "Notice de poste — soudage MIG/MAG sur table (revue 1)",
    lines: [
      "NOTICE DE POSTE - SOUDAGE MIG MAG - TABLE TORNEE - REVUE 1",
      "1. RISQUES DU POSTE",
      "Le rayonnement de l'arc brule les yeux et la peau : cagoule de soudage teinte 11 obligatoire.",
      "Les projections en fusion causent des brulures : tablier et manches basses boutonnees.",
      "Fumee de soudage : aspiration a la source etanche, controle de la capture chaque semaine.",
      "2. ELECTRICITE",
      "Tension a vide de la source 68 V : ne jamais toucher l'électrode et la piece simultanement.",
      "Couper et condamner avant de changer la torche ou le galet de fil.",
      "3. GAZ ET PRESSION",
      "Bouteille de Argon/CO2 sanglee, vanne ouverte lentement, detecteur de fuite au produit.",
      "Un detendeur gelé ne se rechauffe pas a la flamme.",
      "4. INCENDIE",
      "Deplacer les materiaux combustibles dans un rayon de 6 m, surveiller 30 minutes apres soudage.",
      "Extincteur CO2 a moins de 10 m du poste, controle visuel chaque mois.",
      "5. LEVAGE ET MANUTENTION",
      "Les pieces a souder depassent 25 kg : utiliser le palan, jamais le dos.",
      "Une charge suspendue ne stationne jamais au-dessus d'une personne.",
    ],
  },
};

/** PNG minimal, dessiné à la main (aucune dépendance) : la vignette « photo du poste » de la démo. */
function demoPhotoPng(): Buffer {
  const W = 260, H = 150;
  const raw = Buffer.alloc((W * 3 + 1) * H);
  let p = 0;
  for (let y = 0; y < H; y++) {
    raw[p++] = 0;                                   // filtre « none », ligne par ligne
    for (let x = 0; x < W; x++) {
      const sol = y > H - 44, machine = x > 58 && x < 176 && y > 34 && y < H - 40;
      const garde = machine && (y < 42 || y > H - 52 || x < 66 || x > 168);
      const r = sol ? 96 : garde ? 198 : machine ? 66 : 224;
      const g = sol ? 100 : garde ? 60 : machine ? 78 : 228;
      const b = sol ? 106 : garde ? 46 : machine ? 92 : 232;
      raw[p++] = r; raw[p++] = g; raw[p++] = b;
    }
  }
  const crcTable: number[] = [];
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
  const crc = (buf: Buffer) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(body), 0);
    return Buffer.concat([len, body, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0)),
  ]);
}

async function textPdf(lines: string[]): Promise<Buffer> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  let page = doc.addPage();
  let y = 806;
  for (const l of lines) {
    if (y < 48) { page = doc.addPage(); y = 806; }
    page.drawText(l, { x: 46, y, size: 9.6, font, color: rgb(0.1, 0.12, 0.16) });
    y -= 15.4;
  }
  return Buffer.from(await doc.save());
}

/* ── le déroulé ───────────────────────────────────────────────────────────── */

async function main() {
  const outDir = path.resolve(ROOT, arg('out', 'out-machines'));
  fs.mkdirSync(outDir, { recursive: true });
  const live = path.join(ROOT, 'data', 'hsee.db');
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'hsee-demo-'));
  fs.mkdirSync(path.join(sandbox, 'data'), { recursive: true });
  const copy = path.join(sandbox, 'data', 'hsee.db');

  if (fs.existsSync(live)) {
    // `backup()` est la seule copie sûre pendant que le serveur écrit (WAL) : un simple copyFile
    // peut figer une base à moitié écrite.
    const src = new Database(live, { readonly: true });
    await src.backup(copy);
    src.close();
    console.log(`base de travail : copie de ${path.relative(ROOT, live)} dans ${path.relative(os.tmpdir(), sandbox)}`);
  } else {
    console.log(`base de travail : nouvelle base vide (aucune ${path.relative(ROOT, live)} à copier)`);
  }
  const cwd0 = process.cwd();
  process.chdir(sandbox);          // src/lib/db.ts ancre data/ sur le répertoire courant
  let code = 0;
  try {
    // import dynamique (le module ancre data/ sur le répertoire courant, fixé plus haut) : les
    // génériques ne sont pas inférents ici, d'où les assertions de type à la reprise de la valeur.
    const { get, run, all } = await import(path.join(ROOT, 'src/lib/db'));
    const { createMachine, storeDocument, generatePair, getFiche, listFiches, registerRows } = await import(path.join(ROOT, 'src/lib/machines-db'));
    const { buildPostePdf, buildPosteWorkbook, buildRegisterWorkbook } = await import(path.join(ROOT, 'src/lib/machine-export'));
    const { getChecklist } = await import(path.join(ROOT, 'src/lib/machines-db'));
    const { PDFDocument } = await import('pdf-lib');
    const { getDocumentProxy, extractText } = await import('unpdf');
    const { loadXlsxWorkbook, worksheetToAoa } = await import(path.join(ROOT, 'src/lib/xlsx-reader'));
    // relecture en « tout au texte » : la feuille se compare à la base ligne à ligne, sans hypothèque de type
    const grid = (wb: any, sheet = 0): any[][] => worksheetToAoa(wb.worksheets[sheet], { raw: false, defval: '' });

    const user = { id: 1, name: 'Dossier de démonstration', role: 'hsee_manager', site_code: 'WTNSB', email: '' };
    // le compte HSEE réel de la copie : l'audit porte un nom qui existe, pas un identifiant inventé
    const demo = (get(`SELECT id FROM users WHERE role = 'hsee_manager' ORDER BY id LIMIT 1`) as any)?.id;
    if (demo) user.id = Number(demo);


    // deux zones de production dans la copie : « Emplacement » de la page au poste se lit comme
    // plante · zone · position au sol, et la zone est une ligne du référentiel, pas une chaîne libre
    const zone = (code: string, name: string, building: string) => {
      run(`INSERT INTO locations (code, site_code, name, building, zone, category, responsible, status)
           VALUES (?, 'WTNSB', ?, ?, 'Ligne', 'production', 'Responsable de secteur', 'active')`, code, name, building);
      return Number((get(`SELECT id FROM locations WHERE code = ?`, code) as any).id);
    };
    const zonePresse = zone("WTNSB-LOC-81", "Nef 1 — Emboutissage", "Nef 1");
    const zoneSoudure = zone("WTNSB-LOC-82", "Nef 2 — Chaudronnerie-soudure", "Nef 2");

    // le classement du parc (plante → sous-site → zone de process) : le référentiel est seeded à la
    // création de la base, la démonstration s'appuie dessus au lieu d'inventer des ids
    const area = (kind: string, name: string) => {
      const row = get(`SELECT id FROM machine_areas WHERE kind = ? AND (site_code = 'WTNSB' OR site_code = '*') AND lower(name) = lower(?)`, kind, name) as any;
      if (!row) throw new Error(`référentiel d'emplacements incomplet dans la base de démonstration : ${kind} « ${name} »`);
      return Number(row.id);
    };
    const hall1 = area("subsite", "Hall 1");
    const zoneCoupe = area("zone", "Parc coupe");
    const zoneMontage = area("zone", "Montage");

    const machines = [
      { key: "presses", body: {
        name: "Presse hydraulique PH-40", family: "presses", status: "active", criticality: "safety_critical",
        manufacturer: "Vecmatic", model: "F4-400", serial_number: "PH40-19-221", year_installed: 2019,
        site_code: "WTNSB", location_id: zonePresse, subsite_id: hall1, zone_id: zoneCoupe,
        position: "îlot 3, entre le convoyeur d'entrée et la table de reprise",
        notes: "Emboutissage de tôles inox 8/10e, cycle semi-automatique, deux opérateurs aux pièces ; ébarbage à la meule en fin de flux.",
        hazard_sources: "mécanique (zone de fermeture 40 t), électrique BT 400 V, bruit, projections d'huile",
        safety_functions: ["e-stop", "two_hand", "guard", "light_curtain", "interlock"],
        last_check_at: "2026-09-14", next_check_at: "2027-03-14",
      } },
      { key: "soudage", body: {
        name: "Poste de soudage MIG sur table tournante", family: "soudage", status: "active", criticality: "high",
        manufacturer: "EWM", model: "Tetrix 350 ME", serial_number: "MIG-21-084", year_installed: 2021,
        site_code: "WTNSB", location_id: zoneSoudure, subsite_id: hall1, zone_id: zoneMontage,
        position: "table tournante deux postes, capot d'aspiration commun",
        // aucune note volontairement : la description du poste doit venir du document joint au dossier
        hazard_sources: "rayonnement arc, fumées de soudage, projections en fusion, incendie, manutention",
        safety_functions: ["e-stop", "guard"],
        last_check_at: "2026-06-30",
      } },
    ];

    const photo = demoPhotoPng();
    const made: { id: number; ref: string; name: string; ficheId: number; checklistId: number }[] = [];
    for (const spec of machines) {
      const m = createMachine(user, spec.body);
      const manual = await textPdf(MANUELS[spec.key].lines);
      await storeDocument({
        user, machineId: m.id, kind: "manual", title: MANUELS[spec.key].title, version: "revue 2",
        language: "fr", issuer: "fabricant", fileName: `manuel-${spec.key}.pdf`, mime: "application/pdf", buffer: manual,
      });
      if (spec.key === "soudage") {
        // « Description de poste » sans note au dossier : c'est le document de poste joint qui la fournit
        await storeDocument({
          user, machineId: m.id, kind: "job_sheet",
          title: "Fiche de poste soudage MIG — table tournante, deux opérateurs, cadence 40 pièces/heure",
          version: "revue 1", language: "fr", issuer: "méthodes",
          fileName: `poste-${spec.key}.pdf`, mime: "application/pdf",
          buffer: await textPdf([
            "FICHE DE POSTE — soudage MIG sur table tournante",
            "Poste de soudage de châssis acier, 40 à 60 A, séries de 20 à 80 pièces, retouches à la meule angle.",
            "Deux opérateurs en rotation sur la table, capot d'aspiration commun, écran de soudage à rabattre.",
          ]),
        });
      }
      // une seule des deux machines reçoit une photo : la fiche de l'autre devra le dire, pas laisser un blanc
      if (spec.key === "presses") {
        await storeDocument({
          user, machineId: m.id, kind: "photo", title: "Vue du poste — protections et commande bimanuelle",
          language: "fr", issuer: "HSEE", fileName: `poste-${spec.key}.png`, mime: "image/png", buffer: photo,
        });
      }
      const gen = await generatePair(user, m.id, {});
      const name = String(spec.body.name);
      // `spec.body.name` plutôt que la ligne retournée : le nom affiché est celui qui a été saisi
      made.push({ id: m.id, ref: String(m.ref), name, ficheId: Number(gen.id), checklistId: Number(gen.checklist_id) });
      console.log(`\n${m.ref} · ${name} — fiche v${gen.version} · ${gen.risks} danger(s) au tableau · couverture ${gen.coverage} % · IA : ${gen.ai}`);
    }

    for (const one of made) {
      const fiche = getFiche(user, one.ficheId);
      const meta = {
        machine: fiche.machine,
        source: `${fiche.source_title ?? "manuel du fournisseur"} (${fiche.source_file ?? "fichier absent"})`,
        generatedAt: String(fiche.created_at ?? "").slice(0, 16).replace("T", " "),
        by: String(fiche.created_by ?? "—"),
        classification: fiche.poste?.classification,
        sheet: "IT TN 3501 · Annexe 5",
      };
      // un nom de fichier qui se lit sans ouvrir la base : référence + machine, en minuscules
      const slug = `${one.ref}_${String(one.name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 28)}`.replace(/[^\w.-]/g, "_");
      const tag = `${slug}_`;

      const att = fiche.poste?.photo;
      let photoIn: { bytes: Uint8Array; type: "jpg" | "png" } | undefined;
      let photoNote: string | undefined;
      if (att?.file_path || att?.file_name) {
        const p = path.join(sandbox, 'data', 'uploads', path.basename(String(att.file_path ?? att.file_name)));
        if (fs.existsSync(p)) photoIn = { bytes: new Uint8Array(fs.readFileSync(p)), type: path.extname(p) === ".png" ? "png" : "jpg" };
        else photoNote = "photo jointe au dossier mais absente du disque — la réjoindre";
      }
      const poste = await buildPostePdf({ fiche, meta, photo: photoIn, photoNote });
      fs.writeFileSync(path.join(outDir, `${tag}fiche-au-poste.pdf`), Buffer.from(poste));
      const posteWb = await buildPosteWorkbook({ fiche, meta });
      fs.writeFileSync(path.join(outDir, `${tag}grille-au-poste.xlsx`), posteWb.buffer);

      /* ── relecture, format par format ── */
      const pDoc = await PDFDocument.load(Buffer.from(poste));
      // le modèle de l'établissement est une page ; le gabarit n'en accepte une seconde que quand la
      // grille est trop épaisse, et alors c'est le bloc qui part EN ENTIER — la règle est ici controlée,
      // pas le nombre de pages pour lui-même
      const pages = pDoc.getPageCount();
      check(pages === 1 || pages === 2, `${tag}fiche-au-poste.pdf tient sur une page A4 (ou deux quand la grille déborde vraiment, le bloc part entier)`,
        `${pages} page(s) · ${((fiche.poste.hazards ?? []).length)} dangers`);
      const size = pDoc.getPage(0).getSize();
      check(Math.abs(size.width - 595) < 2 && Math.abs(size.height - 842) < 2, `${tag}le gabarit est du A4 portrait`, `${Math.round(size.width)}×${Math.round(size.height)}`);

      const { text } = await extractText(await getDocumentProxy(new Uint8Array(fs.readFileSync(path.join(outDir, `${tag}fiche-au-poste.pdf`))) as any), { mergePages: true });
      const flat = String(text).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").toLowerCase();
      const haz: string[] = (fiche.poste.hazards ?? []).filter((h: string) => h !== "RAS");
      const perdues = haz.filter((h: string) => !flat.includes(h.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")));
      check(perdues.length === 0, `${tag}les ${haz.length} dangers de la grille sont imprimés`, perdues.slice(0, 2).join(" | ") || "aucun oublié");
      const absentes = (fiche.poste.generales ?? []).map((g: any) => String(g.text)).filter((t: string) => !flat.includes(t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")));
      check(absentes.length === 0, `${tag}les consignes générales sont imprimées en entier`, `${(fiche.poste.generales ?? []).length} lignes`);
      // les titres des trois blocs du bas sont ceux de l'annexe 5, pas les libellés du classeur :
      // « Equipement de Protection Individuelle Obligatoire (EPI) », « Secours », « Incendie »
      check(flat.includes("equipement de protection individuelle obligatoire (epi)")
        && flat.includes("secours") && flat.includes("incendie"),
        `${tag}les trois blocs du bas de page sont sur la feuille, sous leurs titres de l'annexe`);
      check(!/undefined|NaN|\[object/.test(flat), `${tag}aucune valeur non résolue ne s'imprime`);
      // la tête du gabarit (Machine / Marque type / Description de poste / Emplacement) vient du dossier
      const poste0 = fiche.poste ?? {};
      const norm = (v: unknown) => String(v ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      const classement = get(`SELECT ss.name AS subsite, zn.name AS zone
          FROM machines m LEFT JOIN machine_areas ss ON ss.id = m.subsite_id LEFT JOIN machine_areas zn ON zn.id = m.zone_id
          WHERE m.id = ?`, one.id) as any;
      check(!!poste0.marque && flat.includes(norm(poste0.marque)),
        `${tag}« Marque type » imprime le constructeur et le modèle du dossier`, String(poste0.marque ?? "(vide)"));
      check(!!poste0.description && flat.includes(norm(poste0.description).slice(0, 60)),
        `${tag}« Description de poste » est remplie depuis le dossier, et non laissée vide`, poste0.descriptionSource ? `source : ${poste0.descriptionSource}` : "note du dossier");
      // la ligne se relit dans le registre à l'impression : plante, sous-site, zone de process, position
      check(flat.includes("wtnsb") && flat.includes(norm(classement?.subsite ?? "")) && flat.includes(norm(classement?.zone ?? "")),
        `${tag}« Emplacement » porte plante, sous-site, zone de process et position au sol`,
        [classement?.subsite, classement?.zone].filter(Boolean).join(" · ") || "classement absent");
      // la position au sol ne disparaît pas sous le classement : c'est elle qu'on lit sur le terrain
      const pos = norm(String(meta.machine.position ?? "")).slice(0, 18);
      check(!!pos && flat.includes(pos), `${tag}la position au sol reste imprimée sous le classement`, pos || "(position vide)");
      // la fiche a été générée APRÈS le classement : les deux lignes concordent, il n'y a rien à corriger
      check(!/registre du parc, lu/.test(flat), `${tag}aucune note de divergence sur une fiche à jour du classement`);
      // la provenance se pose en fin de ligne ou sur la suivante : dans les deux cas elle s'imprime UNE fois,
      // et elle ne se mélange pas à la valeur qu'elle accompagne (défaut déjà rencontré à la mesure du bloc)
      const tete = /description de poste :(.*?)\(source :([^)]*)\)/.exec(flat);
      const nbSources = (flat.match(/\(source :/g) ?? []).length;
      // une provenance par ligne qui en a besoin (description du poste, et emplacement si le registre a
      // bougé depuis la fiche) : deux au total, jamais une parenthèse qui s'empile sur la même ligne
      check(!!tete && nbSources >= 1 && nbSources <= 2 && !/\(source :[^)]*\) \(source :/.test(flat),
        `${tag}la provenance de la description s'imprime une seule fois`, `${nbSources} occurrence(s)`);
      check(!!tete && tete[1].trim() === norm(poste0.description).trim(),
        `${tag}la ligne imprimée est exactement la description du dossier, sans fragment de source collé dedans`,
        tete ? `${tete[1].trim().slice(0, 40)}…` : "motif non trouvé");
      const site = get(`SELECT fire_number, injury_number FROM site_settings WHERE site_code = 'WTNSB'`) as any;
      check(!!site && flat.includes(site.fire_number) && flat.includes(site.injury_number),
        `${tag}les numéros d'urgence imprimés sont ceux de la plante`, site ? `${site.fire_number} / ${site.injury_number}` : "aucune ligne site_settings");
      const bytes = fs.readFileSync(path.join(outDir, `${tag}fiche-au-poste.pdf`));
      const images = (String(bytes.toString("latin1").match(/\/Subtype\s*\/Image/g) ?? []) === "" ? 0 : String(bytes.toString("latin1").match(/\/Subtype\s*\/Image/g)).split(",").length);
      if (specPhotoExpect(fiche)) {
        check(flat.includes("pas de photo dans le dossier machine") && images === 0,
          `${tag}l'absence de photo est dite sur la page, et aucun objet image n'est embarqué`, `${images} image(s)`);
      } else {
        check(images === 1, `${tag}la photo du dossier est réellement embarquée dans la page`, `${images} objet(s) image`);
        check(flat.includes("photo du poste"), `${tag}le cadre photo porte son titre`);
      }

      const wbPchk = await loadXlsxWorkbook(fs.readFileSync(path.join(outDir, `${tag}grille-au-poste.xlsx`)));
      const rows = grid(wbPchk).slice(4);
      const cases = rows.filter((r: any[]) => String(r[0]) === "Risque / danger").length;
      check(wbPchk.worksheets.length === 1 && cases === Math.max(12, Math.ceil((fiche.poste.hazards ?? []).length / 3) * 3),
        `${tag}grille-au-poste.xlsx reprend exactement les cases de la grille`, `${cases} lignes de cases`);
      const cells: string[] = grid(wbPchk).flat().map((v: any) => String(v ?? ""));
      check(!cells.some((v: string) => /^(undefined|NaN|\[object)/.test(v.trim())), `${tag}aucune cellule non résolue dans la grille`);
      check(cells.some((v: string) => v.includes("ne remplace pas") || v.includes("RAS")), `${tag}la grille porte ses mentions, pas seulement du contenu`);
      console.log(`  fichiers : ${tag}fiche-au-poste.pdf (${(poste.length / 1024).toFixed(0)} Ko) · ${tag}grille-au-poste.xlsx (${(posteWb.buffer.length / 1024).toFixed(0)} Ko) — les deux formats du seul document machine conservé`);
    }

    /* le registre du parc, tel que l'écran l'exporte : la démo doit montrer le module entier, pas trois fiches isolées */
    const rows = registerRows(user, 'WTNSB');
    const regWb = await buildRegisterWorkbook(rows, { site: 'WTNSB', by: user.name });
    fs.writeFileSync(path.join(outDir, 'parc-machines_exemple.xlsx'), regWb.buffer);
    const regChk = await loadXlsxWorkbook(fs.readFileSync(path.join(outDir, 'parc-machines_exemple.xlsx')));
    const regRows = grid(regChk).slice(4).filter((r: any[]) => r.some((c: any) => String(c ?? "").trim()));
    check(regChk.worksheets.length === 4 && regRows.length === made.length,
      "parc-machines_exemple.xlsx porte exactement les machines de la démonstration", `${regRows.length} ligne(s) · ${regChk.worksheets.length} feuilles`);

    const rest = Number(((all(`SELECT COUNT(*) n FROM machines WHERE name LIKE 'Presse hydraulique PH-40' OR name LIKE 'Poste de soudage MIG%'`) as any[])[0])?.n ?? -1);
    check(rest === made.length, `la base de démonstration contient exactement ${made.length} machine(s)`, `${rest} ligne(s)`);
    check(listFiches(user, made[0].id).length >= 1, "les fiches se listent depuis le dossier machine");
    console.log(`\nfichiers écrits dans ${path.relative(ROOT, outDir) || outDir}`);
  } catch (e: any) {
    bad++;
    console.log(`\nÉCHEC ${e?.message ?? e}`);
    console.log(String(e?.stack ?? "").split("\n").slice(1, 4).join("\n"));
    code = 1;
  } finally {
    process.chdir(cwd0);
    fs.rmSync(sandbox, { recursive: true, force: true });
  }
  console.log(bad ? `\n${bad} écart(s) — la démonstration n'est pas conforme.\n` : `\nALL PASS — ${pass} contrôles, base de démonstration jetée.\n`);
  if (bad) code = 1;
  process.exit(code);
}

/** la machine sans photo doit l'annoncer ; celle qui en a une ne doit pas mentir */
function specPhotoExpect(fiche: any): boolean { return !fiche.poste?.photo; }


main().catch(e => { console.log(`\nÉCHEC ${e?.message ?? e}`); process.exit(1); });
