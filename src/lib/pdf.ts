// Generates realistic sample SDS (PDF) documents for seeded chemicals — no external deps.
import { PDFDocument, StandardFonts, rgb, PDFPage, PDFFont } from 'pdf-lib';
import { emergencyFor } from './site-settings';
import { SITE_META } from './sites';

interface SdsInput {
  site?: string; // plant code; the emergency numbers are read from its site_settings row
  ref: string;
  name: string;
  cas: string;
  formula: string;
  ghClass: string;
  signal: string;
  hazard: string[]; // H-codes
  issuer?: string;
  issueDate?: string;
}

const MARGIN = 56;

export async function buildSdsPdf(input: SdsInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Safety Data Sheet — ${input.name}`);
  doc.setAuthor(input.issuer ?? 'LEONI HSEE Department');
  doc.setSubject(`SDS ${input.ref} / CAS ${input.cas}`);

  const reg = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ital = await doc.embedFont(StandardFonts.HelveticaOblique);

  let page: PDFPage = doc.addPage([595, 842]); // A4
  let y = 786;
  // The plant and its emergency numbers come from site_settings — nothing is hardcoded.
  const site = SITE_META[String(input.site ?? '')] ? String(input.site) : 'WTNSB';
  const em = emergencyFor(site);

  const ensure = (need: number) => {
    if (y - need < 70) {
      page = doc.addPage([595, 842]);
      y = 786;
      header();
    }
  };

  const text = (str: string, opts: { size?: number; font?: PDFFont; color?: ReturnType<typeof rgb>; x?: number; indent?: number } = {}) => {
    const size = opts.size ?? 9.5;
    const font = opts.font ?? reg;
    const color = opts.color ?? rgb(0.12, 0.14, 0.18);
    const x = opts.x ?? MARGIN + (opts.indent ?? 0);
    const maxWidth = 595 - x - MARGIN;
    const words = str.split(' ');
    let line = '';
    const lines: string[] = [];
    for (const w of words) {
      const test = line ? line + ' ' + w : w;
      if (font.widthOfTextAtSize(test, size) > maxWidth) {
        if (line) lines.push(line);
        line = w;
      } else line = test;
    }
    if (line) lines.push(line);
    for (const l of lines) {
      ensure(size + 4);
      page.drawText(l, { x, y, size, font, color });
      y -= size + 3.5;
    }
  };

  const rule = () => {
    ensure(12);
    page.drawLine({ start: { x: MARGIN, y: y + 4 }, end: { x: 595 - MARGIN, y: y + 4 }, thickness: 0.6, color: rgb(0.75, 0.78, 0.82) });
    y -= 6;
  };

  const section = (num: string, title: string) => {
    ensure(34);
    y -= 8;
    page.drawRectangle({ x: MARGIN, y: y - 4, width: 595 - 2 * MARGIN, height: 18, color: rgb(0.06, 0.24, 0.47) });
    page.drawText(`${num}. ${title}`, { x: MARGIN + 8, y: y + 1, size: 10.5, font: bold, color: rgb(1, 1, 1) });
    y -= 22;
  };

  const header = () => {
    page.drawRectangle({ x: 0, y: 792, width: 595, height: 50, color: rgb(0.04, 0.13, 0.25) });
    page.drawText('LEONI', { x: MARGIN, y: 812, size: 20, font: bold, color: rgb(1, 1, 1) });
    page.drawText('SAFETY DATA SHEET (SDS/MSDS)', { x: MARGIN + 86, y: 815, size: 11, font: bold, color: rgb(0.55, 0.76, 1) });
    page.drawText(`HSEE Department — LEONI ${site}, ${SITE_META[site]?.label ?? ''}`, { x: MARGIN + 86, y: 801, size: 8, font: reg, color: rgb(0.8, 0.86, 0.94) });
    page.drawText('Page', { x: 520, y: 806, size: 8, font: reg, color: rgb(0.8, 0.86, 0.94) });
    y = 776;
  };

  header();

  text('1. IDENTIFICATION OF THE SUBSTANCE/PREPARATION', { font: bold, size: 11 });
  y -= 2;
  text(`Product name: ${input.name}   |   Internal ref: ${input.ref}`);
  text(`CAS number: ${input.cas || 'mixture — not applicable'}   |   Formula: ${input.formula || '—'}`);
  text(`Intended use: Manufacturing process chemical — wire & cable harness assembly (LEONI Tunisia).`);
  text(`Supplier / issuer: ${input.issuer ?? 'LEONI Tunisia — HSEE Department'}`);
  text(`Emergency contacts: HSEE duty ${em.hsee_number} \u00b7 Fire/SOS ${em.fire_number} \u00b7 Civil protection ${em.civil_number} \u00b7 First aid room ${em.injury_number}`);
  text(`Issue date: ${input.issueDate ?? new Date().toISOString().slice(0, 10)} — Revision: 1.0 — Valid 3 years.`);

  section('2', 'HAZARDS IDENTIFICATION');
  text(`Classification: ${input.ghClass}`);
  text(`Signal word: ${input.signal}`);
  text(`Hazard statements: ${input.hazard.join(', ')}`);
  text(`Pictograms: GHS02/GHS05/GHS07/GHS08/GHS09 as applicable (see label).`);

  section('3', 'COMPOSITION / INFORMATION ON INGREDIENTS');
  text('Contains no components above 0.1% w/w requiring disclosure beyond the identity shown in section 1; full composition is trade-confidential in accordance with Regulation (EC) 1907/2006 Annex II.');

  section('4', 'FIRST-AID MEASURES');
  text('Inhalation: Remove to fresh air; seek medical attention if symptoms persist.');
  text('Skin contact: Remove contaminated clothing; rinse with plenty of water for at least 15 minutes.');
  text('Eye contact: Rinse cautiously with water for 15 minutes; remove contact lenses if present.');
  text('Ingestion: Rinse mouth; do NOT induce vomiting; call a poison centre immediately.');
  text('Most important symptoms/effects: See section 2.');
  text('Note to physician: Treat symptomatically. Product may be aspirated into lungs causing chemical pneumonitis.');

  section('5', 'FIREFIGHTING MEASURES');
  text('Extinguishing media: Water spray, dry chemical, foam, carbon dioxide.');
  text('Hazards from combustion gases: Carbon oxides, and possibly hydrogen halides / irritating fumes depending on the product.');
  text('Special protective equipment: Firefighters must wear self-contained breathing apparatus and full protective gear.');

  section('6', 'ACCIDENTAL RELEASE MEASURES');
  text('Personal precautions: Evacuate non-essential personnel; wear PPE per section 8.');
  text('Environmental precautions: Prevent entry into drains, soil or watercourses.');
  text('Cleanup: Absorb with inert material (vermiculite/sand), collect into labelled hazardous-waste drums, ventilate area.');

  section('7', 'HANDLING AND STORAGE');
  text('Safe handling: Use only in well-ventilated areas; avoid breathing vapour/mist; keep away from ignition sources.');
  text('Storage conditions: Store in original tightly-closed container, in the assigned chemical store, at 10–30 °C unless specified otherwise.');
  text('Incompatible materials: See compatibility group guidance in the HSEE platform.');

  section('8', 'EXPOSURE CONTROLS / PERSONAL PROTECTION');
  text('Occupational exposure limits: Follow national OEL (INNORPI) and supplier SDS values where stricter.');
  text('Respiratory: Organic vapour / ABEK cartridges if ventilation is insufficient.');
  text('Hand protection: Chemical-resistant gloves (nitrile/neoprene per EN 374).');
  text('Eye protection: Chemical splash goggles (EN 166); face shield when handling corrosives.');
  text('Body: Chemical-resistant apron/coverall; safety shoes.');

  section('9', 'PHYSICAL AND CHEMICAL PROPERTIES');
  text('Appearance/odour: See product label and platform record.');
  text('pH / flash point / boiling point: Refer to product-specific test data on the label or technical data sheet.');
  text('Solubility: Miscibility with water is product-specific; see technical data sheet.');

  section('10', 'STABILITY AND REACTIVITY');
  text('Stable under recommended storage conditions. Avoid heat, sparks, strong oxidizers, strong acids and strong bases.');

  section('11', 'TOXICOLOGICAL INFORMATION');
  text('Acute toxicity: See classification in section 2. Repeated-dose / mutagenicity data available from the supplier upon request.');
  text('Irritation / sensitisation: Refer to GHS classification and hazard statements.');

  section('12', 'ECOLOGICAL INFORMATION');
  text('Avoid release to the environment. Aquatic toxicity classification is shown in section 2 (GHS09 where applicable).');

  section('13', 'DISPOSAL CONSIDERATIONS');
  text('Dispose of via a licensed hazardous-waste contractor in accordance with local regulations (LR99-11 / Decree 98-278).');
  text('Waste code: see the product record in the HSEE platform. Do not discharge to drains.');

  section('14', 'TRANSPORT INFORMATION');
  text('UN number / packing group: see section 1 of the product label and platform record (ADR/RID applicable for road transport).');

  section('15', 'REGULATORY INFORMATION');
  text('CLP Regulation (EC) 1272/2008 · OSHA 29 CFR 1910.1200 · GHS Rev. 10 · Tunisian standards INNORPI / LR99-11.');

  section('16', 'OTHER INFORMATION');
  text('This simplified document is generated for demonstration purposes inside the LEONI HSEE platform. Always consult the supplier-issued SDS revision before use.');
  text('Training: Operators must complete the workplace instruction sheet derived from this SDS before handling the product.', { font: ital });

  // Footer lines on every page would need post-pass; add disclaimer at end instead.
  y -= 14;
  rule();
  text(`Document ref: SDS-${input.ref}-${(input.issueDate ?? '').slice(0, 4) || '2026'} · Generated by LEONI HSEE Chemical Management Platform`, { size: 8, font: ital, color: rgb(0.4, 0.44, 0.5) });

  return doc.save();
}
