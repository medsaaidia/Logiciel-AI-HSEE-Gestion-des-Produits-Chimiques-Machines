/* Seeds the HSEE platform from the WTNSB Luxshare green chemical workbook.
   Source: data/source/WTNSB_Luxshare green chemical data collection.xlsx
   (imported from Google Drive).

   WARNING — this REPLACES the database: `wipe()` deletes data/hsee.db* and every stored SDS file
   under data/uploads, then writes only the workbook's rows. It is how the demo is built, not how a
   plant refreshes its stock, so it now refuses to run against a populated base unless forced.
   To refresh the chemicals of a live plant without losing anything: /chemicals → « Import Excel »
   (upsert, never deletes), or `npm run seed -- --force` when the loss is intended.

   Run: npm run seed                 (drive workbook — default, refuses if data exists)
        npm run seed -- --force      (rebuild, loss assumed)
        npm run seed:demo            (original demo dataset)                            */
import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import { loadXlsxWorkbook, worksheetToAoa } from '../src/lib/xlsx-reader';
import { USERS } from './seed-data';
import { faFor, spillFor, fireFor, envFor, dispFor, type Tri, type Kind } from '../src/lib/hsee-templates';

const DATA_DIR = path.join(process.cwd(), 'data');
import { refuseDestructiveSeed } from './seed-guard';
const SOURCE = path.join(DATA_DIR, 'source', 'WTNSB_Luxshare green chemical data collection.xlsx');

function wipe() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  for (const f of ['hsee.db', 'hsee.db-wal', 'hsee.db-shm']) {
    const p = path.join(DATA_DIR, f);
    if (fs.existsSync(p)) fs.rmSync(p);
  }
  const up = path.join(DATA_DIR, 'uploads');
  if (fs.existsSync(up)) fs.rmSync(up, { recursive: true });
  fs.mkdirSync(up, { recursive: true });
}

const daysAgo = (d: number) => new Date(Date.now() - d * 86400_000).toISOString();
const clean = (v: any): string => (v === null || v === undefined ? '' : String(v).replace(/\s+/g, ' ').trim());
const isNum = (v: any): v is number => typeof v === 'number' && !Number.isNaN(v);
const normCas = (v: string) => v.replace(/^0+(?=\d)/, '').replace(/\s+/g, '');

/* ---------------- workbook parsing ---------------- */
type Wb = {
  company: Record<string, string>;
  inventory: any[]; // raw rows (0-based columns documented below)
  ingredients: Map<string, { name: string; cas: string; min: string; max: string }[]>;
  ghs: Map<string, { cls: string; codes: string; signal: string }[]>;
  use: Map<string, Record<string, string>>;
  voc: Map<string, string>;
};

async function parseWorkbook(): Promise<Wb> {
  if (!fs.existsSync(SOURCE)) {
    throw new Error(`Workbook not found at ${SOURCE}\nCopy "WTNSB_Luxshare green chemical data collection.xlsx" into data/source/ first.`);
  }
  const wb = await loadXlsxWorkbook(fs.readFileSync(SOURCE));
  const aoa = (name: string): any[][] => {
    const ws = wb.getWorksheet(name);
    if (!ws) throw new Error(`Sheet "${name}" missing in workbook`);
    return worksheetToAoa(ws, { blankrows: false, defval: null, raw: true });
  };

  // 1. Instruction
  const company: Record<string, string> = {};
  for (const r of aoa('1. Instruction')) if (r[0] && r[1]) company[clean(r[0]).toLowerCase()] = clean(r[1]);

  // 2. Chemical Inventory — cols: 0 NO. 1 ID 2 name 3 mfr 4 category 5 annual 6 unit 7 persons 8 location 9 maxVol 10 unit 11 incompat
  const inventory = aoa('2. Chemical Inventory').filter(r => r[1] && /^\d{4}-\d+$/.test(clean(r[1])));

  // 3. Ingredients — forward-fill ID; cols 0 ID 1 name 2 mfr 3 ingredient 4 cas 5 min 6 max
  const ingredients = new Map<string, { name: string; cas: string; min: string; max: string }[]>();
  let cur = '';
  for (const r of aoa('3.Ingredients')) {
    const id = clean(r[0]);
    if (id && id !== 'ID #' && /^\d{4}-\d+$/.test(id)) cur = id;
    if (!cur) continue;
    const name = clean(r[3]);
    if (!name || name === '/' || name.length > 300 || name.startsWith('Please note')) continue;
    const cas = clean(r[4]) === '/' ? '' : normCas(clean(r[4]));
    const pct = (v: any) => (v === null || v === undefined || clean(v) === '/' ? '' : isNum(v) ? `${+(v * 100).toFixed(4)}%` : clean(v));
    if (!cas && pct(r[5]) === '' && pct(r[6]) === '') continue; // all-slash placeholder rows
    const arr = ingredients.get(cur) ?? [];
    arr.push({ name, cas, min: pct(r[5]), max: pct(r[6]) });
    ingredients.set(cur, arr);
  }

  // 4. GHS — forward-fill ID; cols 0 ID 3 class 4 codes 5 signal
  const ghs = new Map<string, { cls: string; codes: string; signal: string }[]>();
  cur = '';
  for (const r of aoa('4. GHS')) {
    const id = clean(r[0]);
    if (id && id !== 'ID #' && /^\d{4}-\d+$/.test(id)) cur = id;
    if (!cur) continue;
    const cls = clean(r[3]);
    if (!cls || cls === '#REF!' || cls === 'None') continue;
    const arr = ghs.get(cur) ?? [];
    arr.push({ cls, codes: clean(r[4]), signal: clean(r[5]) });
    ghs.set(cur, arr);
  }

  // 5. Use and Control — header-name columns; one row per ID
  const ucRows = aoa('5. Use and Control');
  const header = ucRows[0].map((h: any) => clean(h));
  const use = new Map<string, Record<string, string>>();
  for (const r of ucRows.slice(1)) {
    const id = clean(r[0]);
    if (!/^\d{4}-\d+$/.test(id)) continue;
    const rec: Record<string, string> = {};
    header.forEach((h, i) => { if (h) rec[h] = clean(r[i]); });
    use.set(id, rec);
  }

  // 6. VOC — keep Standard Compliance per ID (col 7 by header)
  const vocRows = aoa('6 VOC&Restricted substances');
  const vocHeader = vocRows[0].map((h: any) => clean(h));
  const stdIdx = vocHeader.indexOf('Standard Compliance');
  const voc = new Map<string, string>();
  cur = '';
  for (const r of vocRows.slice(1)) {
    const id = clean(r[0]);
    if (/^\d{4}-\d+$/.test(id)) cur = id;
    if (!cur) continue;
    const v = clean(r[stdIdx]);
    if (v && v !== 'None' && !voc.has(cur)) voc.set(cur, v);
  }

  return { company, inventory, ingredients, ghs, use, voc };
}

/* ---------------- derivations ---------------- */
const GH_MAP: [RegExp, string][] = [
  [/^Skin corrosion\/irritation, 1/, 'Skin corrosion'],
  [/^Serious eye damage\/eye irritation, 1/, 'Skin corrosion'],
  [/^Acute toxicity/, 'Acute toxicity'],
  [/^Carcinogenicity/, 'Health hazard'],
  [/^Specific target organ/, 'STOT'],
  [/^Flammable liquids/, 'Flammable liquids'],
  [/^Aerosols/, 'Flammable liquids'],
  [/^Corrosive to metals/, 'Corrosive to metals'],
  [/^Hazardous to the aquatic/, 'Hazardous to the environment'],
  [/^Skin corrosion\/irritation/, 'Irritant'],
  [/^Serious eye damage\/eye irritation/, 'Irritant'],
];
const GH_RANK = ['Skin corrosion', 'Acute toxicity', 'Health hazard', 'Flammable liquids', 'Corrosive to metals', 'STOT', 'Hazardous to the environment', 'Irritant'];
const NON_HAZ = /^No GHS Category|^Non-GHS Compliance/;

const PICTO_BY_CODE: [RegExp, string][] = [
  [/^H22[25679]|^H228/, 'flame'],
  [/^H22[29]/, 'gas_cylinder'],
  [/^H290$|^H314$|^H318$/, 'corrosion'],
  [/^H30[0-3]$|^H31[01]$|^H330$/, 'skull'],
  [/^H334$|^H351$|^H373$/, 'health'],
  [/^H4[01]\d/, 'environment'],
  [/^H3(?!00$|10$|14$|18$|30$|34$|51$|73$)[0-9]{2}$/, 'exclamation'],
];

function mapGhs(rows: { cls: string; codes: string; signal: string }[]) {
  const hazards = rows.filter(r => !NON_HAZ.test(r.cls) && !/^#N\/A$|^NA$/.test(r.codes));
  const codes: string[] = [];
  for (const r of hazards) for (const m of r.codes.matchAll(/H\d{3}/g)) if (!codes.includes(m[0])) codes.push(m[0]);
  let signal = '';
  if (hazards.some(r => /^Danger/.test(r.signal))) signal = 'Danger';
  else if (hazards.some(r => /^Warning/.test(r.signal))) signal = 'Warning';

  const mapped = hazards.map(r => GH_MAP.find(([re]) => re.test(r.cls))?.[1]).filter(Boolean) as string[];
  let ghClass = 'Not classified';
  for (const cand of GH_RANK) if (mapped.includes(cand)) { ghClass = cand; break; }

  const pictos: string[] = [];
  for (const c of codes) for (const [re, p] of PICTO_BY_CODE) if (re.test(c) && !pictos.includes(p)) pictos.push(p);

  const hazard =
    ghClass === 'Skin corrosion' || ghClass === 'Acute toxicity' ? 3 :
    ghClass === 'Health hazard' || ghClass === 'STOT' ? 2 :
    ghClass === 'Irritant' ? 1 : 0;
  const flamm =
    codes.includes('H222') || codes.includes('H225') ? 3 :
    codes.includes('H226') ? 2 :
    codes.some(c => /^H22[789]$/.test(c)) ? 1 : 0;
  const level = signal === 'Danger' ? 'high' : signal === 'Warning' ? 'medium' : 'low';
  return { ghClass, signal, codes, pictos, nfpaH: hazard, nfpaF: flamm, level };
}

function countryFor(mfr: string): string {
  const m = mfr.toLowerCase();
  if (m.includes('gmbh') || /\bkg\b/.test(m) || m.includes('münchen') || m.includes('munich')) return 'Germany';
  if (m.includes('b.v.')) return 'Netherlands';
  if (/\bs\.?a\.?r\.?l\b/.test(m)) return 'Luxembourg';
  if (/\binc\b/.test(m)) return 'United States';
  if (m.includes('dmcc')) return 'United Arab Emirates';
  if (m.includes('castrol')) return 'United Kingdom';
  if (m.includes('shell')) return 'United Kingdom';
  if (m.includes('total') || m.includes('lanxess') || m.includes('acmos') || m.includes('inventec') || /\bsa$/.test(m) || m.includes('sas')) return 'France';
  if (m.includes('komax')) return 'Switzerland';
  if (m.includes('basf')) return 'Germany';
  return '';
}

function groupFor(category: string, ghClass: string, name: string, incompat: string): { group: string; kind: Kind } {
  const c = category.toLowerCase();
  const blob = `${name} ${incompat}`.toLowerCase();
  const bleach = /bleach|chlorin|hypochlorit|liberates toxic|keep away from acids/.test(blob);

  let group: string;
  if (/lubrication|hydraulic|heat dissipat/.test(c)) group = 'oils';
  else if (/bonding|adhesive|molding/.test(c)) group = 'adhesives';
  else if (/cleaning/.test(c)) group = 'solvents';
  else if (/surface treatment/.test(c)) group = bleach ? 'oxidizers' : ghClass === 'Flammable liquids' ? 'solvents' : 'acids';
  else if (/not included/.test(c)) group = 'flammables';
  else group = ghClass === 'Flammable liquids' ? 'flammables' : 'solvents';

  let kind: Kind;
  if (group === 'oxidizers') kind = 'oxidizer';
  else if (group === 'acids') kind = 'acid';
  else if (group === 'flammables' || ghClass === 'Flammable liquids') kind = 'flammable';
  else if (ghClass === 'Acute toxicity' || ghClass === 'Health hazard' || ghClass === 'STOT') kind = 'tox';
  else if (group === 'bases') kind = 'base';
  else kind = 'low';
  return { group, kind };
}

function ppeFrom(use: Record<string, string>): string[] {
  const ppe: string[] = [];
  const add = (k: string) => { if (!ppe.includes(k)) ppe.push(k); };
  if (use['PPE - breathe'] === 'Half-Face') add('half_mask');
  const eyes = use['PPE - eyes&face'];
  if (eyes === 'Safety Glasses Only' || eyes === 'Chemical Goggles Only') add('goggles');
  const body = use['PPE - body'];
  if (body === 'Other') add('chemical_apron');
  if (body === 'Hazmat Suit') { add('chemical_apron'); add('face_shield'); }
  const hands = use['PPE - hands&feet'];
  if (hands?.includes('Chemical Gloves')) add('neoprene_gloves');
  if (hands?.includes('Boots')) add('safety_shoes');
  return ppe;
}

const WASTE_BY_GROUP: Record<string, string> = {
  oils: 'oily', flammables: 'oily', solvents: 'non_halogenated_solvent',
  acids: 'acid', oxidizers: 'oxidizing', adhesives: 'adhesive',
  bases: 'alkaline', salts: 'general', gases: 'general', water_reactive: 'general',
};

/* ---------------- main ---------------- */
async function main() {
  refuseDestructiveSeed('npm run seed');
  wipe();
  const { get, run } = await import('../src/lib/db');
  const { buildSdsPdf } = await import('../src/lib/pdf');
  const { DEFAULT_SITE } = await import('../src/lib/sites');
  const wb = await parseWorkbook();
  console.log(`✓ workbook parsed — ${wb.inventory.length} inventory rows, company: ${wb.company['comany name'] ?? 'LEONI WTNSB'}`);

  // 1. users — demo accounts + two placeholder workbook contacts (no personal emails/phones committed)
  const contactPassword = process.env.HSEE_DEMO_PASSWORD || 'ChangeMe!2026';
  const driveUsers = [
    { name: 'HSEE Contact 1', email: 'hsee-contact-1@example.invalid', password: contactPassword, role: 'admin', department: 'HSEE', phone: '' },
    { name: 'HSEE Contact 2', email: 'hsee-contact-2@example.invalid', password: contactPassword, role: 'hsee_manager', department: 'HSEE', phone: '' },
  ];
  for (const u of [...USERS, ...driveUsers]) {
    const hash = await bcrypt.hash(u.password, 10);
    run('INSERT INTO users (name,email,password_hash,role,department,phone,active) VALUES (?,?,?,?,?,?,1)',
      u.name, u.email.toLowerCase(), hash, u.role, u.department, u.phone);
  }
  console.log(`✓ ${USERS.length + driveUsers.length} users (demo ×${USERS.length} + workbook contacts ×${driveUsers.length})`);

  // 2. suppliers — unique manufacturers from the inventory
  const manufacturers = [...new Set(wb.inventory.map(r => clean(r[3])).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const supId = new Map<string, number>();
  manufacturers.forEach((m, i) => {
    const r = run(
      `INSERT INTO suppliers (code,name,contact,email,phone,address,country,website,certification,rating,status,notes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      `SUP-${String(i + 1).padStart(3, '0')}`, m, '', '', '', '', countryFor(m), '', '', 3, 'active',
      'Manufacturer as declared in the WTNSB green chemical data collection (V2, 2026).'
    );
    supId.set(m, r.lastInsertRowid as number);
  });
  console.log(`✓ ${manufacturers.length} suppliers`);

  // 3. locations — the two main storage areas declared in the workbook
  const locDefs = [
    { key: 'Temporary Storage Area', code: 'LOC-01', building: 'Production & assembly halls', zone: 'Temporary stores', ventilation: 'Natural', fire_extinguisher: 'CO2 + Foam', responsible: 'Production store team', capacity_units: 24, notes: 'Temporary storage feeding production lines (workbook main location).' },
    { key: 'Chemical Warehouse', code: 'LOC-02', building: 'Central warehouse', zone: 'Chemical store', ventilation: 'Mechanical', fire_extinguisher: 'DCP + Foam', responsible: 'Warehouse team', capacity_units: 12, notes: 'Centralised chemical warehouse (workbook main location).' },
  ];
  const locId = new Map<string, number>();
  for (const l of locDefs) {
    const r = run(
      `INSERT INTO locations (code,name,building,zone,category,capacity_units,ventilation,fire_extinguisher,spill_kit,secondary_containment,temp_min,temp_max,responsible,status,notes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      l.code, l.key, l.building, l.zone, 'storage', l.capacity_units, l.ventilation, l.fire_extinguisher,
      1, 1, 5, 30, l.responsible, 'active', l.notes
    );
    locId.set(l.key, r.lastInsertRowid as number);
  }
  console.log(`✓ ${locDefs.length} locations`);

  // 4. chemicals + ingredients
  const chemId = new Map<string, number>();
  let ingCount = 0;
  for (const row of wb.inventory) {
    const ref = clean(row[1]);
    const name = clean(row[2]);
    const mfr = clean(row[3]);
    const category = clean(row[4]);
    const annual = isNum(row[5]) ? row[5] : 0;
    const annualUnit = clean(row[6]) || 'L';
    const persons = isNum(row[7]) ? row[7] : 0;
    const locKey = clean(row[8]);
    const capacity = isNum(row[9]) ? row[9] : 0;
    const unit = clean(row[10]) || annualUnit;
    const incompatRaw = clean(row[11]);
    const incompat = /^(NA|not determined|)$/i.test(incompatRaw) ? '' : incompatRaw;

    const g = wb.ghs.get(ref) ?? [];
    const { ghClass, signal, codes, pictos, nfpaH, nfpaF, level } = mapGhs(g);
    const { group, kind } = groupFor(category, ghClass, name, incompatRaw);

    const state = g.some(r => /Aerosols/.test(r.cls)) ? 'aerosol'
      : /grease|petamo|microlube|antiblock/i.test(name) ? 'solid'
      : 'liquid';
    const appearance = state === 'aerosol' ? 'Pressurised aerosol / spray' : state === 'solid' ? 'Solid / paste (as supplied)' : 'Liquid (as supplied)';

    // primary CAS = ingredient with the highest Max%
    const ings = wb.ingredients.get(ref) ?? [];
    const casNums = ings.filter(i => /^\d{2,7}-\d{2}-\d$/.test(i.cas));
    const toF = (p: string) => { const n = parseFloat(p); return Number.isFinite(n) ? n : -1; };
    const primaryCas = casNums.length
      ? casNums.reduce((a, b) => (toF(b.max) > toF(a.max) ? b : a)).cas
      : '';

    const uc = wb.use.get(ref) ?? {};
    const useNoteParts = [
      uc['Application Purpose'] && `Use: ${uc['Application Purpose']}`,
      uc['Application Method'] && `Method: ${uc['Application Method']}`,
      uc['Auto/Manual'] && uc['Enclosed/Semi/Open'] && `${uc['Auto/Manual']} / ${uc['Enclosed/Semi/Open']}`,
      uc['Ventilation'] && `Ventilation: ${uc['Ventilation']}`,
      uc['Frequency'] && `Frequency: ${uc['Frequency']}`,
      isNum(row[7]) && `Trained handlers: ${persons}`,
      annual > 0 && `Annual consumption: ${annual} ${annualUnit}`,
      wb.voc.get(ref) && `Standard compliance (workbook §6): ${wb.voc.get(ref)}`,
    ].filter(Boolean) as string[];
    const notes = useNoteParts.join('. ') + (useNoteParts.length ? '.' : '');

    const first_aid = faFor(kind, { en: name, fr: name, ar: name });
    const spill = spillFor(kind);
    const fire = fireFor(kind);
    const environmental = envFor(kind);
    const wasteCat = WASTE_BY_GROUP[group] ?? 'general';
    const disposal = dispFor(kind, 'WTNSB drums', wasteCat.replace(/_/g, ' '));
    const minQty = Math.round(capacity * 0.1 * 100) / 100;

    const r = run(
      `INSERT INTO chemicals (ref,name_en,name_fr,name_ar,cas_number,molecular_formula,un_number,packing_group,
        gh_class,signal_word,pictograms,h_statements,p_statements,physical_state,appearance,odor,hazard_level,
        nfpa_h,nfpa_f,nfpa_r,reactivity_group,supplier_id,location_id,quantity,unit,min_quantity,capacity,
        temp_min,temp_max,storage_notes,ppe,first_aid,emergency,environmental,waste_code,waste_category,
        disposal_method,status,notes,created_by,created_at,updated_at)
       VALUES (${Array(40).fill('?').join(',')},datetime('now','-60 days'),datetime('now'))`,
      ref, name, name, name, primaryCas, '', '', '',
      ghClass, signal, JSON.stringify(pictos), JSON.stringify(codes), JSON.stringify([]),
      state, appearance, '', level,
      nfpaH, nfpaF, g.some(x => /Aerosols/.test(x.cls)) ? 1 : 0, group,
      supId.get(mfr) ?? null, locId.get(locKey) ?? null,
      capacity, unit, minQty, capacity,
      null, null,
      incompat || 'Store in the assigned area per SDS section 7; segregate per the compatibility matrix.',
      JSON.stringify(ppeFrom(uc)),
      JSON.stringify(first_aid),
      JSON.stringify({ spill, fire }),
      JSON.stringify(environmental),
      '', wasteCat,
      JSON.stringify(disposal),
      'active', notes,
      'Mohamed Saaidia',
    );
    const cid = r.lastInsertRowid as number;
    chemId.set(ref, cid);

    ings.forEach((ig, i) => {
      run('INSERT INTO ingredients (chemical_id,name,cas,min_pct,max_pct,sort) VALUES (?,?,?,?,?,?)',
        cid, ig.name, ig.cas, ig.min, ig.max, i);
      ingCount++;
    });
  }
  console.log(`✓ ${chemId.size} chemicals + ${ingCount} ingredients`);

  // 5. SDS documents — generated reference copies for every product
  let sdsCount = 0;
  const uploads = path.join(DATA_DIR, 'uploads');
  const issue = new Date();
  const expiry = new Date(Date.now() + 730 * 86400_000);
  for (const row of wb.inventory) {
    const ref = clean(row[1]);
    const cid = chemId.get(ref)!;
    const name = clean(row[2]);
    const mfr = clean(row[3]);
    const chem = get<any>('SELECT cas_number, gh_class, signal_word, h_statements, site_code FROM chemicals WHERE id = ?', cid)!;
    const fileName = `${ref.replace(/[^A-Z0-9-]/gi, '')}-sds-en.pdf`;
    const bytes = await buildSdsPdf({
      site: chem.site_code || DEFAULT_SITE,   // en-tête et numéros d’urgence du site du classeur
      ref, name, cas: chem.cas_number, formula: '',
      ghClass: chem.gh_class, signal: chem.signal_word || '—',
      hazard: JSON.parse(chem.h_statements),
      issuer: `${mfr} — reference copy generated from the WTNSB workbook (upload the official supplier SDS to replace)`,
      issueDate: issue.toISOString().slice(0, 10),
    });
    fs.writeFileSync(path.join(uploads, fileName), Buffer.from(bytes));
    run(
      `INSERT INTO sds_documents (chemical_id,title,version,language,issuer,file_name,file_path,mime_type,size,issue_date,expiry_date,status,uploaded_by,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      cid, `${name} — Safety Data Sheet (workbook reference)`, 'V2', 'en',
      mfr, fileName, fileName, 'application/pdf', bytes.length,   // nom seulo: résolu via data/uploads
      issue.toISOString().slice(0, 10), expiry.toISOString().slice(0, 10), 'current', 'Mohamed Saaidia',
      daysAgo(30),
    );
    sdsCount++;
  }
  console.log(`✓ ${sdsCount} SDS PDFs generated`);

  // 6. inventory lines (one stock line per product at its declared location)
  let invCount = 0;
  const invIds = new Map<string, number>();
  for (const row of wb.inventory) {
    const ref = clean(row[1]);
    const cid = chemId.get(ref)!;
    const locKey = clean(row[8]);
    const unit = clean(row[10]) || 'L';
    const cap = isNum(row[9]) ? row[9] : 0;
    const min = Math.round(cap * 0.1 * 100) / 100;
    const r = run(
      `INSERT INTO inventories (chemical_id,location_id,batch_no,quantity,unit,min_level,expiry_date,received_at,status,notes,updated_at,updated_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      cid, locId.get(locKey) ?? 1, `WB-${ref}`, cap, unit, min, null,
      daysAgo(45), cap > min ? 'ok' : 'low', 'Imported from the WTNSB workbook (Max Storage Volume).',
      daysAgo(0), 'Mohamed Saaidia',
    );
    invIds.set(ref, r.lastInsertRowid as number);
    invCount++;
  }
  run(`UPDATE chemicals SET quantity = COALESCE((SELECT SUM(quantity) FROM inventories i WHERE i.chemical_id = chemicals.id AND i.status != 'waste'), 0)`);
  console.log(`✓ ${invCount} inventory lines`);

  // 7. movements — a consistent receipt/issue ledger ending at current stock
  let movCount = 0;
  const uStore = get<any>('SELECT id,name FROM users WHERE email = ?', 'store@leoni.tn')!;
  const uOper = get<any>('SELECT id,name FROM users WHERE email = ?', 'operator@leoni.tn')!;
  for (const row of wb.inventory) {
    const ref = clean(row[1]);
    const cid = chemId.get(ref)!;
    const locKey = clean(row[8]);
    const lid = locId.get(locKey) ?? null;
    const unit = clean(row[10]) || 'L';
    const cap = isNum(row[9]) ? row[9] : 0;
    const annual = isNum(row[5]) ? row[5] : 0;
    if (cap <= 0) continue;
    const inv = invIds.get(ref)!;
    const add = (type: string, qty: number, d: number, note: string, by: any) => {
      if (qty <= 0) return;
      run(`INSERT INTO movements (inventory_id,chemical_id,location_id,type,quantity,unit,note,user_id,user_name,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        inv, cid, lid, type, type === 'issue' ? -qty : qty, unit, note, by.id, by.name, daysAgo(d));
      movCount++;
    };
    add('receive', cap, 40, 'Initial receipt — imported opening stock (WTNSB workbook).', uStore);
    const x = Math.min(annual * 0.25, cap * 0.5);
    if (x > 0) {
      add('issue', x, 18, 'Issued to production lines.', uOper);
      add('receive', x, 7, 'Replenishment delivery from supplier.', uStore);
    }
  }
  console.log(`✓ ${movCount} movements`);

  // 8. safety sheets for two representative products
  const sheets: [string, string, number][] = [['2026-4', 'en', 4], ['2026-4', 'fr', 4], ['2026-4', 'ar', 3], ['2025-14', 'en', 2], ['2025-14', 'ar', 2]];
  for (const [ref, lang, d] of sheets) {
    const cid = chemId.get(ref);
    if (!cid) continue;
    run('INSERT INTO safety_sheets (chemical_id,language,version,generated_by,created_at) VALUES (?,?,?,?,?)',
      cid, lang, 1, 'Rania Khelifi', daysAgo(d));
  }
  console.log(`✓ ${sheets.length} safety sheets`);

  // 9. audit trail
  const auditRows: [string | null, string, string, string, number | null, string, any, number][] = [
    [uStore.id, uStore.name, 'import', 'system', null, 'WTNSB_Luxshare green chemical data collection.xlsx',
      { source: 'Google Drive', version: wb.company['version'] || 'V2', report_year: wb.company['report year'] || '2026', chemicals: chemId.size, ingredients: ingCount }, 6],
    [null, 'Ahmed Ben Salah', 'login', 'session', null, 'admin@leoni.tn', {}, 5],
    [null, 'Rania Khelifi', 'login', 'session', null, 'hsee@leoni.tn', {}, 5],
    [null, 'Mohamed Trabelsi', 'login', 'session', null, 'supervisor@leoni.tn', {}, 4],
    [null, 'Amel Jemal', 'login', 'session', null, 'operator@leoni.tn', {}, 4],
    [null, 'Nizar Bouzid', 'login', 'session', null, 'store@leoni.tn', {}, 3],
    [uStore.id, uStore.name, 'create', 'chemical', chemId.get('2026-4') ?? null, '2026-4 — NEOWASH M1', {}, 2],
    [uStore.id, uStore.name, 'create', 'chemical', chemId.get('2025-14') ?? null, '2025-14 — Electro Contact Cleaner', {}, 2],
    [null, 'Rania Khelifi', 'generate_sheet', 'safety_sheet', null, '2026-4 — workplace safety sheet (EN/FR/AR)', { languages: ['en', 'fr', 'ar'] }, 1],
    [null, 'Mohamed Saaidia', 'upload', 'sds', null, 'Workbook reference SDS batch (34 PDFs)', { count: 34 }, 1],
  ];
  for (const [uid, uname, action, entity, eid, label, details, d] of auditRows) {
    run(`INSERT INTO audit_log (user_id,user_name,action,entity_type,entity_id,entity_label,details,created_at) VALUES (?,?,?,?,?,?,?,?)`,
      uid, uname, action, entity, eid, label, JSON.stringify(details), daysAgo(d));
  }
  console.log(`✓ ${auditRows.length} audit entries`);

  // summary
  const s = {
    users: get<any>('SELECT COUNT(*) n FROM users')!.n,
    suppliers: get<any>('SELECT COUNT(*) n FROM suppliers')!.n,
    locations: get<any>('SELECT COUNT(*) n FROM locations')!.n,
    chemicals: get<any>('SELECT COUNT(*) n FROM chemicals')!.n,
    ingredients: get<any>('SELECT COUNT(*) n FROM ingredients')!.n,
    sds: get<any>('SELECT COUNT(*) n FROM sds_documents')!.n,
    inventory: get<any>('SELECT COUNT(*) n FROM inventories')!.n,
    movements: get<any>('SELECT COUNT(*) n FROM movements')!.n,
    sheets: get<any>('SELECT COUNT(*) n FROM safety_sheets')!.n,
    audit: get<any>('SELECT COUNT(*) n FROM audit_log')!.n,
  };
  console.log('\n=== DRIVE SEED COMPLETE (WTNSB workbook V2 / 2026) ===');
  console.table(s);
  console.log('Logins: demo accounts from scripts/seed-drive.ts + hsee-contact-1@example.invalid / hsee-contact-2@example.invalid (password from HSEE_DEMO_PASSWORD).');
}

main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
