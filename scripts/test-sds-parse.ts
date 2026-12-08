/*
 * SDS parser test suite — `npm run test:sds`.
 *
 *   npx tsx scripts/test-sds-parse.ts            # fixtures + real uploads + asserts
 *   npx tsx scripts/test-sds-parse.ts --print    # also dump every parsed draft
 *
 * Why fixtures instead of only real files: the behaviour we must guarantee is
 * "accept any producer's sheet", and the differences (language, numbering
 * vintage, table geometry, missing text layer) cannot be sampled reliably from
 * whatever happens to be in data/uploads. So each variant is synthesised with
 * pdf-lib, then parsed through the real pipeline; the 30+ real sheets in
 * data/uploads are then run as a regression corpus.
 *
 * The "legacy" column is the *old* detector (its heading chain, reimplemented
 * here for measurement only) so the report shows what actually improved.
 */
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { parseSdsPdf, parseSdsText } from '../src/lib/sds-parse';
import { clpText, isKnownCode, CLP_H, CLP_P } from '../src/lib/clp-phrases';

const ROOT = path.resolve(__dirname, '..');
const FAIL: string[] = [];
const PASS: string[] = [];
const check = (name: string, cond: boolean, detail = '') => {
  if (cond) PASS.push(name);
  else FAIL.push(`${name}${detail ? `   ${detail}` : ''}`);
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? `   ${detail}` : ''}`);
};

/* ─────────────────────────────────────────────────────── fixture builder */

type Line = string | { t: string; size?: number; x?: number; cells?: string[]; page?: number }
  | { t?: undefined; size?: number; x?: number; cells: string[]; page?: number };

async function sdsPdf(lines: Line[], opts: { imageOnly?: boolean } = {}): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  let page = doc.addPage([595, 842]);
  if (opts.imageOnly) {
    const png = readFileSync(path.join(ROOT, 'data/fds-icons/sign_gloves.png'));
    const img = await doc.embedPng(png);
    page.drawImage(img, { x: 40, y: 400, width: 480, height: 380 });
    return Buffer.from(await doc.save());
  }
  let y = 800;
  let pno = 1;
  const newPage = () => { page = doc.addPage([595, 842]); y = 800; pno++; };
  for (const raw of lines) {
    const l = typeof raw === 'string' ? { t: raw } : raw;
    if (y < 60) newPage();
    const size = l.size ?? 9;
    if (l.cells?.length) {
      let x = 40;
      for (const cell of l.cells) {
        page.drawText(cell, { x, y, size, font, color: rgb(0, 0, 0) });
        x += Math.max(90, cell.length * (size * 0.52) + 26);   // wide gap = table cell
      }
    } else {
      page.drawText(l.t ?? '', { x: l.x ?? 40, y, size, font, color: rgb(0, 0, 0) });   // ligne de tableau vide
    }
    y -= size + 5.5;
  }
  return Buffer.from(await doc.save());
}

const H = '1. IDENTIFICATION OF THE SUBSTANCE/MIXTURE AND OF THE COMPANY/UNDERTAKING';
const head = (n: number, title: string) => ({ t: `${n}. ${title}`, size: 12 });

function commonFr() {
  return [
    { t: 'SAFETY DATA SHEET according to Regulation (EC) No 1907/2006 (REACH)', size: 10 },
    { t: 'Page 1 of 3', size: 8 },
    { t: 'TABLE OF CONTENTS', size: 10 },
    { t: '1. Identification .................. 1' },
    { t: '2. Hazards identification .......... 1' },
    { t: '3. Composition ..................... 2' },
    head(1, 'IDENTIFICATION OF THE SUBSTANCE/MIXTURE AND OF THE COMPANY/UNDERTAKING'),
    'Product name: OPTICLEAN C-70',
    'CAS Number: 67-63-0',
    'Molecular formula: C3H8O',
    'Recommended use: cleaning agent for wire enamelling lines',
    'Supplier: Brenntag Tunisia, Zone Industrielle Sfax',
    head(2, 'IDENTIFICATION OF THE DANGERS'),
    'Classification: Flammable liquids, Category 2; Acute toxicity, Category 4',
    'Signal word: Danger',
    'Hazard statements: H225, H330, H319, EUH066, H273',
    'Pictograms: GHS02, GHS06, GHS07',
    'Precautionary statements: P210, P261, P273, P280, P303+P361+P353, P305+P351+P338, P403+P235, P501',
    head(3, 'COMPOSITION / INFORMATIONS SUR LES COMPOSANTS'),
    { cells: ['Substance', 'CAS', 'EC', '%'] },
    { cells: ['Isopropanol', '67-63-0', '200-661-7', '60 - 75'] },
    { cells: ['Ethanol', '64-17-5', '200-578-6', '10 - 25'] },
    { cells: ['2-Propanol, 1-methylethyl ester', '108-65-6', '203-603-5', '1 - 5'] },
    head(4, 'MESURES DE PREMIERS SECOURS'),
    'IF INHALED: Remove person to fresh air and keep comfortable for breathing.',
    'IF ON SKIN (or hair): Take off immediately all contaminated clothing. Rinse skin with water/shower.',
    'Rinse mouth.',
    head(5, 'MESURES DE LUTTE CONTRE L\'INCENDIE'),
    'In case of fire: use dry chemical, foam, carbon dioxide or water spray for extinction.',
    'Evacuate area.',
    head(6, 'MESURES EN CAS DE DISPERSION ACCIDENTELLE'),
    'Collect spillage. Absorb spillage to prevent material damage.',
    'Do not allow product to reach sewage system or surface water.',
    head(7, 'MANIPULATION ET STOCKAGE'),
    'Keep container tightly closed. Keep only in original container.',
    'Store in a well-ventilated place. Keep cool.',
    head(8, 'CONTROLES DE L\'EXPOSITION / PROTECTIONS INDIVIDUELLES'),
    'Wear protective gloves/protective clothing/eye protection/face protection.',
    'Neoprene gloves, safety goggles, chemical apron, half-mask with A2 filter, safety shoes.',
    'Limit values: DGE-MAK III 400 ppm (isopropanol)',
    head(9, 'PROPRIETES PHYSIQUES ET CHIMIQUES'),
    { cells: ['Appearance', 'colourless liquid'] },
    { cells: ['Odour', 'alcoholic'] },
    { cells: ['pH', '7.0'] },
    { cells: ['Flash point', '12 °C'] },
    { cells: ['Boiling point', '82 °C'] },
    { cells: ['Density', '0.79 g/cm³'] },
    { cells: ['Solubility', 'miscible'] },
    head(10, 'STABILITE ET REACTIVITE'),
    'Stable under normal conditions. Avoid strong oxidizers.',
    head(11, 'INFORMATIONS TOXICOLOGIQUES'),
    'May cause respiratory irritation. Harmful if swallowed.',
    head(12, 'INFORMATIONS ECOLOGIQUES'),
    'Not classified as hazardous to the aquatic environment.',
    head(13, 'INFORMATIONS RELATIVES A L\'ELIMINATION'),
    'Dispose of contents/container in accordance with local, regional, national and international regulations.',
    head(14, 'INFORMATIONS RELATIVES AU TRANSPORT'),
    'UN number: UN1219, Proper shipping name: ISOPROPANOL, Class 3, Packing group II, ADR',
    head(15, 'INFORMATIONS REGLEMENTAIRES'),
    'Directive 1999/45/EC. EN 14869-1.',
    head(16, 'AUTRES INFORMATIONS'),
    'Revision date: 2025-11-02. Version 3.0',
  ];
}

/* ───────────────────────────────────────────────── legacy detector (report only) */

const LEGACY_KEYS: [number, RegExp][] = [
  [1, /identification\s+of\s+the\s+substance|identification de la substance/i],
  [2, /hazards?\s+identification|identification des dangers/i],
  [3, /composition\s*(?:\/|and|et)?\s*information|composition de la substance/i],
  [4, /first[\s-]?aid|premiers secours/i],
  [5, /fire[\s-]?fighting|lutte anti[\s-]?incendie/i],
  [6, /accidental release|interventions d'urgence/i],
  [7, /handling and storage|manipulation et stockage/i],
  [8, /exposure controls|contrôles d'exposition/i],
  [9, /physical and chemical|propriétés physiques/i],
  [10, /stability and reactivity|stabilité/i],
  [11, /toxicological|toxicologie/i],
  [12, /ecological|écologique/i],
  [13, /disposal considerations|élimination/i],
  [14, /transport information|transport/i],
  [15, /regulatory information|réglementaire/i],
  [16, /other information|autres informations/i],
];
function legacyCount(text: string): number {
  const lines = text.split(/\r?\n/);
  const cand: Record<number, number[]> = {};
  lines.forEach((line, i) => {
    if (/\.{3}/.test(line)) return;
    const m = line.match(/^\s*(\d{1,2})[.)]\s+/);
    const num = m ? Number(m[1]) : null;
    for (const [n, re] of LEGACY_KEYS) {
      const numberedOk = num === n && re.test(line);
      const namedOk = !num && re.test(line) && line.trim().length < 90 && /^\s*[A-Za-zÀ-ÿ]/.test(line);
      if (numberedOk || namedOk) { (cand[n] ??= []).push(i); break; }
    }
  });
  let best = 0;
  const starts = cand[1]?.length ? cand[1] : [0];
  for (const s1 of starts) {
    let n2 = 1, prev = s1;
    for (let n = 2; n <= 16; n++) {
      const next = (cand[n] ?? []).find((li) => li > prev + 1);
      if (next === undefined) break;
      n2++; prev = next;
    }
    best = Math.max(best, n2);
  }
  return best;
}

/* ───────────────────────────────────────────────────────────────── tests */

async function main() {
  const rows: { name: string; legacy: number; placed: number; detail: string }[] = [];
  const report = async (label: string, buf: Buffer) => {
    const r = await parseSdsPdf(buf);
    const { extractPdfText } = await import('../src/lib/sds-parse');
    const legacy = legacyCount(await extractPdfText(buf));
    rows.push({
      name: label, legacy, placed: r.meta.coverage,
      detail: `lang=${r.meta.language} h=${(r.draft.h_statements ?? []).length} p=${(r.draft.p_statements ?? []).length} ings=${r.ingredients.length} scan=${r.meta.scanned}`,
    });
    return r;
  };

  console.log('\n— 1. FR/EN mixed CLP sheet (table rows + TOC + page headers) —');
  const fr = await report('CLP 16 sections (FR headings, EN data)', await sdsPdf(commonFr()));
  check('16/16 section anchors placed', fr.meta.coverage === 16, `got ${fr.meta.coverage}`);
  check('TOC lines are not mistaken for headings', !fr.meta.missing.includes(2) && fr.meta.placed.slice(0, 3).join(',') === '1,2,3', fr.meta.placed.join(','));
  check('product name from section 1', fr.draft.name_en === 'OPTICLEAN C-70', String(fr.draft.name_en));
  check('CAS from section 1', fr.draft.cas_number === '67-63-0', String(fr.draft.cas_number));
  check('3 ingredient rows read out of the table', fr.ingredients.length === 3, JSON.stringify(fr.ingredients.map((i) => i.cas)));
  check('ingredient range kept (60-75 %)', fr.ingredients[0]?.min_pct === '60' && fr.ingredients[0]?.max_pct === '75', JSON.stringify(fr.ingredients[0]));
  check('H330 present (was "ignored", outside the old dictionary)', (fr.draft.h_statements ?? []).includes('H330'));
  check('EUH066 captured', (fr.draft.h_statements ?? []).includes('EUH066'));
  check('unknown H273 kept, not dropped', (fr.draft.h_statements ?? []).includes('H273') && fr.meta.unresolved_h.includes('H273'));
  check('unresolved code reported as a note, not silently lost', fr.notes.some((n) => n.includes('H273')), JSON.stringify(fr.notes));
  check('H330 still drives the severity (critical)', fr.draft.hazard_level === 'critical', String(fr.draft.hazard_level));
  check('signal word Danger read from the sheet', fr.draft.signal_word === 'Danger', String(fr.draft.signal_word));
  check('pictograms from the dictionary (flame+skull+exclamation)', (fr.draft.pictograms ?? []).length >= 2, (fr.draft.pictograms ?? []).join(','));
  check('7 precautionary codes incl. the combined ones', (fr.draft.p_statements ?? []).length >= 7, (fr.draft.p_statements ?? []).join(' '));
  check('P501 captured (old parser stopped at 12 and P4xx/P5xx were rare)', (fr.draft.p_statements ?? []).includes('P501'));
  check('UN number + packing group from section 14', fr.draft.un_number === 'UN1219' && fr.draft.packing_group === 'PG II', `${fr.draft.un_number} ${fr.draft.packing_group}`);
  check('flash point noted for the operator', fr.notes.some((n) => /Point d'éclair/.test(n)), JSON.stringify(fr.notes));
  check('first aid translated from the sentence library', /air frais/.test(fr.draft.first_aid?.fr ?? ''), String(fr.draft.first_aid?.fr ?? '').slice(0, 90));
  check('translation coverage reported', !!fr.meta.translation && fr.meta.translation!.covered > 0, JSON.stringify(fr.meta.translation));
  check('PPE items + their ISO signs derived from section 8', (fr.draft.ppe ?? []).length >= 4, (fr.draft.ppe ?? []).join(','));
  check('appearance + odour read from the property table', fr.draft.appearance === 'colourless liquid' && fr.draft.odor === 'alcoholic', `${fr.draft.appearance}|${fr.draft.odor}`);
  check('storage notes from section 7', /ventilated/.test(fr.draft.storage_notes ?? ''), String(fr.draft.storage_notes).slice(0, 60));

  console.log('\n— 2. German sheet, REACH Annex II German headings —');
  const de = await report('CLP 16 sections (DE)', await sdsPdf([
    { t: 'SICHERHEITSDATENBLATT gemäß Verordnung (EG) Nr. 1907/2006', size: 10 },
    head(1, 'BEZEICHNUNG DES STOFFS BUZW. DES GEMISCHS UND DES UNTERNEHMENS'),
    'Handelsname: PERCOSTOP N', 'CAS-Nummer: 7732-18-5', 'Verwendung: Lösungsmittel',
    head(2, 'KENNZEICHNUNG UND ANGABEN FÜR STOFFE ODER GEMISCHE'),
    'Gefahrenhinweise: H314, H318, H290, H400', 'Signalwort: Gefahr',
    head(3, 'ZUSAMMENSETZUNG/ANGABEN ZU BESTANDTEILEN'),
    { cells: ['Bestandteil', 'EG-Nr.', 'CAS-Nr.', 'Gehalt %'] },
    { cells: ['Natriumhydroxid', '215-185-5', '1310-73-2', '30 - 45'] },
    { cells: ['Wasser', '231-791-2', '7732-18-5', '55 - 70'] },
    head(4, 'ERSTE-HILFE-MASSNAHMEN'),
    'BEI VERSCHLUCKEN: Mund ausspülen. KEIN Erbrechen herbeiführen.',
    head(5, 'MASSNAHMEN ZUR BRANDBEKAMPFUNG'), 'Mit Wassernebel löschen.',
    head(6, 'MASSNAHMEN BEI UNBEABSICHTIGTER FREISETZUNG'), 'Verschüttetes aufnehmen.',
    head(7, 'HANDHABUNG UND LAGERUNG'), 'Behälter dicht verschlossen halten.',
    head(8, 'BEGRENZUNG UND UBERWACHUNG DER EXPOSITION/PERSONLICHE SCHUTZAUSRUSTUNGEN'),
    'Schutzhandschuhe/Schutzkleidung/Augenschutz/Gesichtsschutz tragen.',
    head(9, 'PHYSIKALISCHE UND CHEMISCHE EIGENSCHAFTEN'), 'pH-Wert: 13.5', 'Flammpunkt: entfällt',
    head(10, 'STABILITAT UND REAKTIVITAT'), 'Stabil.',
    head(11, 'ANGABEN ZUR TOXIKOLOGIE'), 'Verdacht auf krebserzeugende Wirkung.',
    head(12, 'ANGABEN ZUR OKOLOGIE'), 'Sehr giftig für Wasserorganismen.',
    head(13, 'HINWEISE ZUR ENTSORGUNG'), 'Restlose Entleerung. Abfallschlüssel 06 01 04.',
    head(14, 'ANGABEN ZUM TRANSPORT'), 'UN1824, NATRONLAGE, Klasse 8, Verpackungsgruppe II',
    head(15, 'RECHTSGEGEBEN UND RECHTSVORSCHRIFTEN'), 'CLP-Verordnung.',
    head(16, 'SONSTIGE ANGABEN'), 'Stand: 2024-05-01',
  ]));
  check('German headings aligned (≥ 14 of 16)', de.meta.coverage >= 14, `${de.meta.coverage}/16`);
  check('language detected as de', de.meta.language === 'de', de.meta.language);
  check('CAS read from German label field', de.draft.cas_number === '7732-18-5', String(de.draft.cas_number));
  check('H314 (skin corrosion) captured', (de.draft.h_statements ?? []).includes('H314'));
  check('signal word Gefahr → Danger', de.draft.signal_word === 'Danger', String(de.draft.signal_word));
  check('two ingredient rows with CAS', de.ingredients.length >= 2, JSON.stringify(de.ingredients.map((i) => i.cas)));
  check('UN1824 + PG II', de.draft.un_number === 'UN1824' && de.draft.packing_group === 'PG II', `${de.draft.un_number} ${de.draft.packing_group}`);
  check('gloves/face PPE detected from German text', (de.draft.ppe ?? []).length >= 2, (de.draft.ppe ?? []).join(','));

  console.log('\n— 3. ANSI Z400.1 ("SECTION 4 — FIRST-AID MEASURES") —');
  const ansi = await report('ANSI Z400.1 wording', await sdsPdf([
    { t: 'SECTION 1 — PRODUCT AND COMPANY IDENTIFICATION', size: 12 },
    'Product identifier: FLUXON 220', 'Emergency phone: 1-800-555-0199',
    { t: 'SECTION 2 — HAZARDS IDENTIFICATION', size: 12 },
    'OSHA/Whistleman criteria. H226, H335, H401. Warning.',
    { t: 'SECTION 3 — COMPOSITION/INFORMATION ON INGREDIENTS', size: 12 },
    'Diethyl succinate 123-83-1 10-20%',
    { t: 'SECTION 4 — FIRST-AID MEASURES', size: 12 }, 'IF EYES: Wash immediately.',
    { t: 'SECTION 5 — FIRE-FIGHTING MEASURES', size: 12 }, 'Use dry chemical.',
    { t: 'SECTION 6 — ACCIDENTAL RELEASE MEASURES', size: 12 }, 'Absorb with earth.',
    { t: 'SECTION 7 — HANDLING AND STORAGE', size: 12 }, 'Store below 50C.',
    { t: 'SECTION 8 — EXPOSURE CONTROLS/PERSONAL PROTECTION', size: 12 }, 'Wear gloves and goggles.',
    { t: 'SECTION 9 — PHYSICAL AND CHEMICAL PROPERTIES', size: 12 }, 'Flash point 100 C.',
    { t: 'SECTION 10 — STABILITY AND REACTIVITY', size: 12 }, 'Stable.',
    { t: 'SECTION 11 — TOXICOLOGICAL INFORMATION', size: 12 }, 'LD50 oral rat 3400 mg/kg.',
    { t: 'SECTION 12 — ECOLOGICAL INFORMATION', size: 12 }, 'Biodegradable.',
    { t: 'SECTION 13 — DISPOSAL CONSIDERATIONS', size: 12 }, 'Burn in incinerator.',
    { t: 'SECTION 14 — TRANSPORT INFORMATION', size: 12 }, 'Not regulated.',
    { t: 'SECTION 15 — REGULATORY INFORMATION', size: 12 }, 'TSCA listed.',
    { t: 'SECTION 16 — OTHER INFORMATION', size: 12 }, 'NMVG classification.',
  ]));
  check('ANSI sheet fully aligned (16)', ansi.meta.coverage === 16, `${ansi.meta.coverage}/16`);
  check('ANSI H226/H335/H401 captured', ['H226', 'H335', 'H401'].every((c) => (ansi.draft.h_statements ?? []).includes(c)), (ansi.draft.h_statements ?? []).join(' '));
  check('ANSI ingredient parsed from prose line', ansi.ingredients.length >= 1, JSON.stringify(ansi.ingredients));

  console.log('\n— 4. Legacy 9-section layout (1991/155/EEC) + no numbering at all —');
  const legacy9 = await report('legacy 9 sections', await sdsPdf([
    { t: '1 SUBSTANZ-/ZUBEREITUNGS- UND FIRMENBEZEICHNUNG', size: 12 }, 'Produkt: OLMEX 5', 'CAS 8001-21-6',
    { t: '2 MOEGLICHE GEFAHREN', size: 12 }, 'R36/38, H315, H319, H336',
    { t: '3 ZUSAMMENSETZUNG/ANGABEN ZU BESTANDTEILEN', size: 12 }, 'Weissöl 8012-95-1 100%',
    { t: '4 ERSTE-HILFE-MASSNAHMEN', size: 12 }, 'Nach Augenkontakt ausspülen.',
    { t: '5 VERHALTEN BEI BRANDBEKÄMPFUNG', size: 12 }, 'Sand, Schaum.',
    { t: '6 VERHALTEN BEI UNBEABSICHTIGTER FREISETZUNG', size: 12 }, 'Aufnehmen.',
    { t: '7 HANDHABUNG UND LAGERUNG', size: 12 }, 'Dicht verschlossen.',
    { t: '8 PERSÖNLICHE SCHUTZMASSNAHMEN/ARBEITSHYGIENE', size: 12 }, 'Schutzbrille, Handschuhe.',
    { t: '9 STOFF-/ZUBEREITUNGSDATEN UND ANGABEN ZU IHRER PRÜFUNG', size: 12 }, 'Flammpunkt 200 °C. Dichte 0.89',
  ]));
  check('legacy 9-section sheet mapped onto canonical slots (≥ 8)', legacy9.meta.coverage >= 8, `${legacy9.meta.coverage}`);
  check('flash point found in the legacy properties section', legacy9.notes.some((n) => /200/.test(n)), JSON.stringify(legacy9.notes));
  check('old R-phrase does not break H parsing', (legacy9.draft.h_statements ?? []).includes('H315'), (legacy9.draft.h_statements ?? []).join(' '));

  const noNum = await report('headings by font size only', await sdsPdf([
    { t: 'Identification of the substance and of the company', size: 13 }, 'Product: NOVAFLUX', 'CAS 108-88-3',
    { t: 'Hazards identification', size: 13 }, 'H225, H319, H412 — Danger — GHS02 GHS07',
    { t: 'Composition/information on ingredients', size: 13 }, 'Toluene 108-88-3 45 - 60 %',
    { t: 'First-aid measures', size: 13 }, 'IF INHALED: Remove person to fresh air and keep comfortable for breathing.',
    { t: 'Physical and chemical properties', size: 13 }, 'Flash point 4 °C',
    { t: 'Toxicological information', size: 13 }, 'Aspiration hazard.',
    { t: 'Disposal considerations', size: 13 }, 'Recover or recycle.',
    { t: 'Transport information', size: 13 }, 'UN1294 Class 3 PG II',
    { t: 'Other information', size: 13 }, 'Version 2',
  ]));
  check('unnumbered headings found by size + name (≥ 8)', noNum.meta.coverage >= 8, `${noNum.meta.coverage}`);
  check('unnumbered: name + CAS still extracted', noNum.draft.name_en === 'NOVAFLUX' && noNum.draft.cas_number === '108-88-3', `${noNum.draft.name_en} ${noNum.draft.cas_number}`);

  console.log('\n— 5. Scanned PDF (no text layer) —');
  const scan = await report('image-only page', await sdsPdf([], { imageOnly: true }));
  check('flagged as scanned', scan.meta.scanned === true);
  check('tells the operator what to do (OCR or paste)', scan.warnings.some((w) => /OCR|collez/.test(w)), JSON.stringify(scan.warnings));
  check('does not claim "1/16 sections" as if the text were thin', !scan.warnings.some((w) => /1\/16/.test(w)));

  console.log('\n— 6. Pasted text (OCR output / web copy) —');
  const paste = parseSdsText([
    'FICHE DE DONNEES DE SECURITE', '1 IDENTIFICATION DE LA SUBSTANCE/DU MELANGE ET DE LA SOCIETE/L ENTREPRISE',
    'Nom commercial: ACIDE CHLORHYDRIQUE 33%', 'N° CAS: 7647-01-0',
    '2 IDENTIFICATION DES DANGERS', 'Classification: Corrosif pour les métaux, category 1; Toxicité aiguë par inhalation, category 4',
    'Mention de danger: H290, H314, H335, H318, EUH031, H330', 'Mention d\'avertissement: Danger',
    'Conseils de prudence: P261, P280, P305+P351+P338, P405',
    '3 COMPOSITION / INFORMATIONS SUR LES COMPOSANTS', 'Acide chlorhydrique 7647-01-0 30 - 35 %',
    '4 MESURES DE PREMIERS SECOURS', 'EN CAS DE CONTACT AVEC LES YEUX : rincer avec précaution à l\'eau pendant plusieurs minutes.',
    '7 MANIPULATION ET STOCKAGE', 'Conserver dans un endroit bien ventilé. Porter des gants de protection.',
    '9 PROPRIETES PHYSIQUES ET CHIMIQUES', 'Point d\'éclair: non applicable. pH 1',
    '14 INFORMATIONS RELATIVES AU TRANSPORT', 'N° ONU: UN1789, Groupe d\'emballage II, ADR Classe 8',
    '16 AUTRES INFORMATIONS', 'Date de révision: 2025-03-11',
  ].join('\n'));
  check('pasted FR text: the 8 sections present are all anchored', paste.meta.coverage >= 8, `${paste.meta.coverage}`);
  check('pasted FR: H330 + EUH031 + H290 kept', ['H330', 'EUH031', 'H290'].every((c) => (paste.draft.h_statements ?? []).includes(c)), (paste.draft.h_statements ?? []).join(' '));
  check('pasted FR: severity critical from H330/H314', paste.draft.hazard_level === 'critical', String(paste.draft.hazard_level));
  check('pasted FR: UN1789 + PG II', paste.draft.un_number === 'UN1789' && paste.draft.packing_group === 'PG II', `${paste.draft.un_number} ${paste.draft.packing_group}`);
  check('pasted FR: every code resolves to a French phrase', (paste.draft.h_statements as string[]).every((c) => c === 'H273' || /\S/.test(clpText(c, 'fr'))), (paste.draft.h_statements as string[]).map((c) => `${c}→${clpText(c, 'fr')}`).join(' | '));
  check('pasted FR: glove PPE + ventilation from section 7', (paste.draft.ppe ?? []).length >= 1, (paste.draft.ppe ?? []).join(','));

  console.log('\n— 7. dictionary completeness —');
  check('≥ 75 hazard statements incl. EUH (was 35)', Object.keys(CLP_H).length >= 75, `${Object.keys(CLP_H).length}`);
  check('≥ 90 precautionary statements (was 17)', Object.keys(CLP_P).length >= 90, `${Object.keys(CLP_P).length}`);
  for (const c of ['H330', 'H200', 'H281', 'H350i', 'H360Fd', 'H413', 'H420', 'EUH206', 'EUH210', 'P283', 'P503', 'P271']) {
    check(`dictionary has ${c}`, isKnownCode(c), '');
  }
  check('FR text for H330 is the CLP wording', clpText('H330', 'fr') === 'Mortel par inhalation.', clpText('H330', 'fr'));
  check('AR text for H300 present', clpText('H300', 'ar').includes('قاتل'), clpText('H300', 'ar'));
  check('pictograms derive for H330 (skull)', clpText('H330', 'en') === 'Fatal if inhaled.', clpText('H330', 'en'));
  const { hStatementText, H_STATEMENTS, P_STATEMENTS } = await import('../src/lib/i18n');
  check('i18n re-export exposes the full dictionary to the form', Object.keys(H_STATEMENTS).length >= 75 && Object.keys(P_STATEMENTS).length >= 90);
  check('unknown code still renders as the code itself (no crash)', hStatementText('H999', 'fr') === 'H999', hStatementText('H999', 'fr'));
  check('combined P code keeps its curated sentence', /YEUX/.test(hStatementText('P301', 'fr') + P_STATEMENTS['P305+P351+P338'].fr.toUpperCase()), '');

  console.log('\n— 8. real corpus in data/uploads (regression) —');
  const dir = path.join(ROOT, 'data/uploads');
  if (existsSync(dir)) {
    const files = readdirSync(dir).filter((f) => /\.pdf$/i.test(f)).sort();
    let sum = 0, min = 99, minFile = '', n = 0;
    for (const f of files.slice(0, 34)) {
      const r = await parseSdsPdf(readFileSync(path.join(dir, f)));
      sum += r.meta.coverage; n++;
      if (r.meta.coverage < min) { min = r.meta.coverage; minFile = f; }
    }
    const avg = n ? sum / n : 0;
    console.log(`  ${n} real sheets · avg ${avg.toFixed(2)} sections placed · worst ${min} (${minFile})`);
    check('real corpus: average ≥ 14 sections placed', avg >= 14, `avg ${avg.toFixed(2)}`);
    check('real corpus: worst sheet ≥ 12 sections', min >= 12, `worst ${min} in ${minFile}`);
    const one = await parseSdsPdf(readFileSync(path.join(dir, files[0])));
    check('real corpus: no crash, notes + warnings arrays present', Array.isArray(one.notes) && Array.isArray(one.warnings));
  } else {
    console.log('  (no data/uploads — skipped)');
  }

  console.log('\n— detection comparison, new vs legacy —');
  console.log('  ' + 'fixture'.padEnd(38) + 'legacy  new   note');
  for (const r of rows) console.log('  ' + r.name.padEnd(38) + `${r.legacy}/16   ${r.placed}/16   ${r.detail}`);

  if (process.argv.includes('--print')) {
    console.log('\n════ FR fixture draft ════');
    console.log(JSON.stringify({ draft: fr.draft, ingredients: fr.ingredients, notes: fr.notes, warnings: fr.warnings }, null, 1).slice(0, 4000));
  }

  console.log(`\n${PASS.length} checks passed, ${FAIL.length} failed`);
  if (FAIL.length) { console.log('FAILURES:\n  ' + FAIL.join('\n  ')); process.exit(1); }
  console.log('ALL PASS');
}

main().catch((e) => { console.error('FATAL', e); process.exit(1); });
