/*
 * Excel import — accepts a "green chemical data collection" workbook (the LEONI
 * template used for WTNSB) and upserts its chemicals/ingredients into ONE site.
 *
 * Upsert rules (per site):
 *   - match by `ref` scoped to the site, else by name(+CAS) scoped to the site;
 *   - matching rows are updated, new rows inserted, nothing is ever deleted;
 *   - a ref already owned by ANOTHER site is reported as a conflict and skipped.
 *
 * Sheet mapping mirrors scripts/seed-drive.ts (the WTNSB seed).
 */
import { loadXlsxWorkbook, worksheetToAoa } from './xlsx-reader';
import { get, getDb, run } from './db';
import { logAudit } from './audit';
import { faFor, spillFor, fireFor, envFor, dispFor, type Kind } from './hsee-templates';

const clean = (v: any): string => (v === null || v === undefined ? '' : String(v).replace(/\s+/g, ' ').trim());
const isNum = (v: any): v is number => typeof v === 'number' && !Number.isNaN(v);
const normCas = (v: string) => v.replace(/^0+(?=\d)/, '').replace(/\s+/g, '');
const ID_RE = /^\d{4}-\d+$/;
const MAX_ROWS = 1000;

export interface ImportSummary {
  site: string;
  rows: number;
  inserted: number;
  updated: number;
  conflicts: string[];
  skipped: number;
  ingredients: number;
  suppliers_created: number;
  locations_created: number;
}

/* ---------------- derivations (kept in sync with scripts/seed-drive.ts) ---------------- */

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

  const hazard = ghClass === 'Skin corrosion' || ghClass === 'Acute toxicity' ? 3
    : ghClass === 'Health hazard' || ghClass === 'STOT' ? 2
    : ghClass === 'Irritant' ? 1 : 0;
  const flamm = codes.includes('H222') || codes.includes('H225') ? 3
    : codes.includes('H226') ? 2
    : codes.some(c => /^H22[789]$/.test(c)) ? 1 : 0;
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
  if (m.includes('castrol') || m.includes('shell')) return 'United Kingdom';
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

/* ---------------- workbook parsing ---------------- */

type Wb = {
  inventory: any[][];
  ingredients: Map<string, { name: string; cas: string; min: string; max: string }[]>;
  ghs: Map<string, { cls: string; codes: string; signal: string }[]>;
  use: Map<string, Record<string, string>>;
  voc: Map<string, string>;
};

function sheetBy(wb: Awaited<ReturnType<typeof loadXlsxWorkbook>>, re: RegExp) {
  return wb.worksheets.find(ws => re.test(ws.name.trim())) ?? null;
}

const aoa = (ws: ReturnType<typeof sheetBy>): any[][] =>
  ws ? worksheetToAoa(ws, { blankrows: false, defval: null, raw: true }) : [];

export async function parseWorkbookBuffer(buf: Buffer): Promise<Wb> {
  const wb = await loadXlsxWorkbook(buf);

  const invWs = sheetBy(wb, /^2[\.\s_-]*chemical\s*inventory/i)
    ?? sheetBy(wb, /chemical\s*inventory/i);
  if (!invWs) {
    throw new Error('Sheet "2. Chemical Inventory" not found — please upload the LEONI green chemical data collection workbook (.xlsx).');
  }
  const inventory = aoa(invWs).filter(r => r && r[1] && ID_RE.test(clean(r[1]))).slice(0, MAX_ROWS);

  // 3. Ingredients — forward-fill ID; cols 0 ID 1 name 2 mfr 3 ingredient 4 cas 5 min 6 max
  const ingredients = new Map<string, { name: string; cas: string; min: string; max: string }[]>();
  let cur = '';
  for (const r of aoa(sheetBy(wb, /^3[\.\s_-]*ingredients/i) ?? sheetBy(wb, /ingredients/i))) {
    const id = clean(r[0]);
    if (id && id !== 'ID #' && ID_RE.test(id)) cur = id;
    if (!cur) continue;
    const name = clean(r[3]);
    if (!name || name === '/' || name.length > 300 || name.startsWith('Please note')) continue;
    const cas = clean(r[4]) === '/' ? '' : normCas(clean(r[4]));
    const pct = (v: any) => (v === null || v === undefined || clean(v) === '/' ? '' : isNum(v) ? `${+(v * 100).toFixed(4)}%` : clean(v));
    if (!cas && pct(r[5]) === '' && pct(r[6]) === '') continue;
    const arr = ingredients.get(cur) ?? [];
    arr.push({ name, cas, min: pct(r[5]), max: pct(r[6]) });
    ingredients.set(cur, arr);
  }

  // 4. GHS — forward-fill ID; cols 0 ID 3 class 4 codes 5 signal
  const ghs = new Map<string, { cls: string; codes: string; signal: string }[]>();
  cur = '';
  for (const r of aoa(sheetBy(wb, /^4[\.\s_-]*ghs/i) ?? sheetBy(wb, /ghs/i))) {
    const id = clean(r[0]);
    if (id && id !== 'ID #' && ID_RE.test(id)) cur = id;
    if (!cur) continue;
    const cls = clean(r[3]);
    if (!cls || cls === '#REF!' || cls === 'None') continue;
    const arr = ghs.get(cur) ?? [];
    arr.push({ cls, codes: clean(r[4]), signal: clean(r[5]) });
    ghs.set(cur, arr);
  }

  // 5. Use and Control — header-name columns
  const use = new Map<string, Record<string, string>>();
  const ucRows = aoa(sheetBy(wb, /^5[\.\s_-]*use\s*and\s*control/i) ?? sheetBy(wb, /use\s*and\s*control/i));
  if (ucRows.length) {
    const header = ucRows[0].map((h: any) => clean(h));
    for (const r of ucRows.slice(1)) {
      const id = clean(r[0]);
      if (!ID_RE.test(id)) continue;
      const rec: Record<string, string> = {};
      header.forEach((h, i) => { if (h) rec[h] = clean(r[i]); });
      use.set(id, rec);
    }
  }

  // 6. VOC — Standard Compliance per ID
  const voc = new Map<string, string>();
  const vocRows = aoa(sheetBy(wb, /^6[\.\s_-]*voc/i) ?? sheetBy(wb, /voc/i));
  if (vocRows.length) {
    const vocHeader = vocRows[0].map((h: any) => clean(h));
    const stdIdx = vocHeader.indexOf('Standard Compliance');
    cur = '';
    for (const r of vocRows.slice(1)) {
      const id = clean(r[0]);
      if (ID_RE.test(id)) cur = id;
      if (!cur || stdIdx < 0) continue;
      const v = clean(r[stdIdx]);
      if (v && v !== 'None' && !voc.has(cur)) voc.set(cur, v);
    }
  }

  return { inventory, ingredients, ghs, use, voc };
}

/* ---------------- supplier / location resolution ---------------- */

function resolveSupplier(mfr: string, userName: string): { id: number | null; created: boolean } {
  if (!mfr) return { id: null, created: false };
  const existing = get<{ id: number }>('SELECT id FROM suppliers WHERE name = ? COLLATE NOCASE', mfr);
  if (existing) return { id: existing.id, created: false };
  // next SUP-xxx code
  let n = (get<{ n: number }>('SELECT COUNT(*) n FROM suppliers')?.n ?? 0) + 1;
  let code = `SUP-${String(n).padStart(3, '0')}`;
  while (get('SELECT id FROM suppliers WHERE code = ?', code)) { n++; code = `SUP-${String(n).padStart(3, '0')}`; }
  const r = run(
    `INSERT INTO suppliers (code,name,country,status,notes) VALUES (?,?,?,?,?)`,
    code, mfr, countryFor(mfr), 'active',
    `Manufacturer declared in an Excel workbook imported by ${userName}.`
  );
  return { id: Number(r.lastInsertRowid), created: true };
}

function resolveLocation(locKey: string, site: string, userName: string): { id: number | null; created: boolean } {
  if (!locKey) return { id: null, created: false };
  const existing = get<{ id: number }>('SELECT id FROM locations WHERE name = ? AND site_code = ?', locKey, site);
  if (existing) return { id: existing.id, created: false };
  const known = locKey === 'Temporary Storage Area'
    ? { building: 'Production & assembly halls', zone: 'Temporary stores' }
    : locKey === 'Chemical Warehouse'
      ? { building: 'Central warehouse', zone: 'Chemical store' }
      : { building: '', zone: 'Imported from workbook' };
  let n = (get<{ n: number }>('SELECT COUNT(*) n FROM locations WHERE site_code = ?', site)?.n ?? 0) + 1;
  let code = `LOC-${site}-${String(n).padStart(2, '0')}`;
  while (get('SELECT id FROM locations WHERE code = ?', code)) { n++; code = `LOC-${site}-${String(n).padStart(2, '0')}`; }
  const r = run(
    `INSERT INTO locations (code,name,building,zone,category,capacity_units,ventilation,fire_extinguisher,responsible,status,notes,site_code)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    code, locKey, known.building, known.zone, 'storage', 24, 'Natural', 'CO2 + Foam',
    'Imported', 'active', `Storage area declared in a workbook imported by ${userName}.`, site
  );
  return { id: Number(r.lastInsertRowid), created: true };
}

/* ---------------- main import ---------------- */

export async function importWorkbookBuffer(buf: Buffer, site: string, userName: string): Promise<ImportSummary> {
  const wb = await parseWorkbookBuffer(buf);

  const summary: ImportSummary = {
    site, rows: wb.inventory.length, inserted: 0, updated: 0, conflicts: [], skipped: 0,
    ingredients: 0, suppliers_created: 0, locations_created: 0,
  };
  if (!wb.inventory.length) throw new Error('No inventory rows found (column "ID" must contain values like 2026-4).');

  const tx = getDb().transaction(() => {
    for (const row of wb.inventory) {
      const ref = clean(row[1]);
      const name = clean(row[2]);
      if (!ref || !name) { summary.skipped++; continue; }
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

      const ings = wb.ingredients.get(ref) ?? [];
      const casNums = ings.filter(i => /^\d{2,7}-\d{2}-\d$/.test(i.cas));
      const toF = (p: string) => { const n = parseFloat(p); return Number.isFinite(n) ? n : -1; };
      const primaryCas = casNums.length ? casNums.reduce((a, b) => (toF(b.max) > toF(a.max) ? b : a)).cas : '';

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
      const disposal = dispFor(kind, `${site} drums`, wasteCat.replace(/_/g, ' '));
      const minQty = Math.round(capacity * 0.1 * 100) / 100;

      const sup = resolveSupplier(mfr, userName);
      if (sup.created) summary.suppliers_created++;
      const loc = resolveLocation(locKey, site, userName);
      if (loc.created) summary.locations_created++;

      const fields = {
        name_en: name, name_fr: name, name_ar: name, cas_number: primaryCas,
        gh_class: ghClass, signal_word: signal,
        pictograms: JSON.stringify(pictos), h_statements: JSON.stringify(codes), p_statements: JSON.stringify([]),
        physical_state: state, appearance, hazard_level: level,
        nfpa_h: nfpaH, nfpa_f: nfpaF, nfpa_r: state === 'aerosol' ? 1 : 0, reactivity_group: group,
        supplier_id: sup.id, location_id: loc.id,
        unit, capacity,
        storage_notes: incompat || 'Store in the assigned area per SDS section 7; segregate per the compatibility matrix.',
        ppe: JSON.stringify(ppeFrom(uc)),
        first_aid: JSON.stringify(first_aid),
        emergency: JSON.stringify({ spill, fire }),
        environmental: JSON.stringify(environmental),
        waste_code: '', waste_category: wasteCat, disposal_method: JSON.stringify(disposal),
        status: 'active', notes,
      };

      // ---- upsert (site-scoped) ----
      const byRef = get<{ id: number; site_code: string }>('SELECT id, site_code FROM chemicals WHERE ref = ?', ref);
      let chemId: number;
      if (byRef && byRef.site_code !== site) {
        summary.conflicts.push(`${ref}: already registered on site ${byRef.site_code}`);
        continue;
      }
      if (byRef) {
        chemId = byRef.id;
      } else {
        const byName = primaryCas
          ? get<{ id: number }>('SELECT id FROM chemicals WHERE site_code = ? AND lower(name_en) = lower(?) AND cas_number = ?', site, name, primaryCas)
          : get<{ id: number }>('SELECT id FROM chemicals WHERE site_code = ? AND lower(name_en) = lower(?)', site, name);
        chemId = byName?.id ?? 0;
      }

      if (chemId) {
        // `quantity` and `min_quantity` are deliberately NOT part of the update: the workbook
        // carries no current-stock and no alert-threshold column — it carries a maximum storage
        // quantity. Writing the capacity into `quantity` (what this import used to do) made two
        // controls tautological on every imported row, because `quantity > capacity` and
        // `quantity <= min_quantity` can then never be true. The stock figure belongs to the zone
        // responsible, entered on /inventory; a re-import refreshes the hazard data, not the shelf.
        const sets = Object.keys(fields).map(k => `${k} = ?`).join(', ');
        run(`UPDATE chemicals SET ${sets}, site_code = ?, updated_at = datetime('now') WHERE id = ?`,
          ...Object.values(fields), site, chemId);
        summary.updated++;
      } else {
        // a brand-new product starts at 0 in stock — nothing has been received yet. `min_quantity`
        // is derived (10 % of the declared capacity) because the sheet does not give one: it is a
        // starting point for the responsible to confirm, not a measured value.
        const newFields = { ...fields, quantity: 0, min_quantity: minQty };
        const cols = ['ref', 'site_code', 'created_by', ...Object.keys(newFields)];
        const vals = [ref, site, userName, ...Object.values(newFields)];
        const ph = cols.map(() => '?').join(',');
        try {
          run(`INSERT INTO chemicals (${cols}) VALUES (${ph})`, ...vals);
          summary.inserted++;
          chemId = Number(get<{ id: number }>('SELECT id FROM chemicals WHERE ref = ?', ref)!.id);
        } catch (e: any) {
          if (String(e?.message ?? '').includes('UNIQUE')) summary.conflicts.push(`${ref}: reference already exists`);
          else throw e;
          continue;
        }
      }

      // refresh composition rows for this chemical
      if (ings.length) {
        run('DELETE FROM ingredients WHERE chemical_id = ?', chemId);
        ings.forEach((ig, i) => {
          run('INSERT INTO ingredients (chemical_id,name,cas,min_pct,max_pct,sort) VALUES (?,?,?,?,?,?)',
            chemId, ig.name, ig.cas, ig.min, ig.max, i);
          summary.ingredients++;
        });
      }
    }
  });
  tx();

  logAudit({
    userName,
    action: 'import',
    entityType: 'excel_import',
    entityId: null,
    entityLabel: `Excel workbook → ${site}`,
    details: {
      site, rows: summary.rows, inserted: summary.inserted, updated: summary.updated,
      conflicts: summary.conflicts.length, ingredients: summary.ingredients,
    },
  });

  return summary;
}
