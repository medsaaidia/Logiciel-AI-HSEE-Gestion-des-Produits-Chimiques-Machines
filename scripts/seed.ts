/* Seeds the HSEE platform with realistic LEONI Tunisia data.

   Run: npm run seed:demo            refuses to touch a populated database
        npm run seed:demo -- --force  … and rebuilds it when the loss is assumed

   Like `npm run seed`, this REPLACES data/hsee.db and deletes data/uploads — it is not a way to
   refresh the stock of a live plant. See `scripts/seed-guard.ts`. */
import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import { CHEMICALS, INVENTORY, LOCATIONS, MOVEMENTS, SHEETS_SEED, SUPPLIERS, USERS, AUDIT } from './seed-data';

const DATA_DIR = path.join(process.cwd(), 'data');
import { refuseDestructiveSeed } from './seed-guard';
import { DEFAULT_SITE } from '../src/lib/sites';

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
const dateOnly = (iso: string) => iso.slice(0, 10);

import { faFor, spillFor, fireFor, envFor, dispFor, type Tri } from '../src/lib/hsee-templates';

/* ---------------- main ---------------- */
async function main() {
  refuseDestructiveSeed('npm run seed:demo');
  wipe();
  const { get, run, all } = await import('../src/lib/db');
  const { buildSdsPdf } = await import('../src/lib/pdf');

  // 1. users
  for (const u of USERS) {
    const hash = await bcrypt.hash(u.password, 10);
    run('INSERT INTO users (name,email,password_hash,role,department,phone,active) VALUES (?,?,?,?,?,?,1)',
      u.name, u.email.toLowerCase(), hash, u.role, u.department, u.phone);
  }
  console.log(`✓ ${USERS.length} users`);

  // 2. suppliers
  const supId = new Map<string, number>();
  for (const s of SUPPLIERS) {
    const r = run(
      `INSERT INTO suppliers (code,name,contact,email,phone,address,country,website,certification,rating,status,notes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      s.code, s.name, s.contact, s.email, s.phone, s.address, s.country, s.website, s.certification, s.rating, s.status, s.notes
    );
    supId.set(s.code, r.lastInsertRowid as number);
  }
  console.log(`✓ ${SUPPLIERS.length} suppliers`);

  // 3. locations
  const locId = new Map<string, number>();
  for (const l of LOCATIONS) {
    const r = run(
      `INSERT INTO locations (code,name,building,zone,category,capacity_units,ventilation,fire_extinguisher,spill_kit,secondary_containment,temp_min,temp_max,responsible,status,notes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      l.code, l.name, l.building, l.zone, l.category, l.capacity_units, l.ventilation, l.fire_extinguisher,
      l.spill_kit, l.secondary_containment, l.temp_min, l.temp_max, l.responsible, l.status, l.notes
    );
    locId.set(l.code, r.lastInsertRowid as number);
  }
  console.log(`✓ ${LOCATIONS.length} locations`);

  // 4. chemicals
  const chemId = new Map<string, number>();
  for (const c of CHEMICALS) {
    const n: Tri = { en: c.en, fr: c.fr, ar: c.ar };
    const catLabel = c.wasteCat.replace(/_/g, ' ');
    const first_aid = { ...faFor(c.kind, n), ...(c.fa ?? {}) };
    const spill = { ...spillFor(c.kind), ...(c.spill ?? {}) };
    const fire = { ...fireFor(c.kind), ...(c.fire ?? {}) };
    const environmental = { ...envFor(c.kind), ...(c.env ?? {}) };
    const disposal_method = { ...dispFor(c.kind, c.wasteCode, catLabel), ...(c.disp ?? {}) };
    const r = run(
      `INSERT INTO chemicals (ref,name_en,name_fr,name_ar,cas_number,molecular_formula,un_number,packing_group,
        gh_class,signal_word,pictograms,h_statements,p_statements,physical_state,appearance,odor,hazard_level,
        nfpa_h,nfpa_f,nfpa_r,reactivity_group,supplier_id,location_id,quantity,unit,min_quantity,capacity,
        temp_min,temp_max,storage_notes,ppe,first_aid,emergency,environmental,waste_code,waste_category,
        disposal_method,status,notes,created_by,created_at,updated_at)
       VALUES (${Array(40).fill('?').join(',')},datetime('now','-90 days'),datetime('now'))`,
      c.ref, c.en, c.fr, c.ar, c.cas, c.formula, c.un ?? '', c.pg ?? '',
      c.gh, c.signal, JSON.stringify(c.pictos), JSON.stringify(c.h), JSON.stringify(c.p),
      c.state, c.appearance, c.odor, c.hazard,
      c.nfpa[0], c.nfpa[1], c.nfpa[2], c.group,
      supId.get(c.supplier) ?? null, locId.get(c.location) ?? null,
      c.qty, c.unit, c.min, c.capacity,
      c.tmin, c.tmax, c.storage,
      JSON.stringify(c.ppe),
      JSON.stringify(first_aid),
      JSON.stringify({ spill, fire }),
      JSON.stringify(environmental),
      c.wasteCode, c.wasteCat,
      JSON.stringify(disposal_method),
      c.status ?? 'active', c.notes ?? '',
      'Rania Khelifi',
    );
    chemId.set(c.ref, r.lastInsertRowid as number);
  }
  console.log(`✓ ${CHEMICALS.length} chemicals`);

  // 5. SDS documents (generate real PDFs for most products; two deliberately missing)
  let sdsCount = 0;
  let sdsIdx = 0;
  const uploads = path.join(DATA_DIR, 'uploads');
  for (const c of CHEMICALS) {
    if (c.sds === null || c.sds === undefined) continue;
    const id = chemId.get(c.ref)!;
    const title = `${c.en} — Safety Data Sheet`;
    const fileName = `${c.ref.replace(/[^A-Z0-9-]/gi, '')}-sds-${(c.sds.lang ?? 'en')}.pdf`;
    const bytes = await buildSdsPdf({
      site: DEFAULT_SITE,   // en-tête et numéros d’urgence explicites, jamais le repli implicite
      ref: c.ref, name: c.en, cas: c.cas, formula: c.formula,
      ghClass: c.gh, signal: c.signal || '—', hazard: c.h.length ? c.h : ['not classified'],
      issuer: c.sds.issuer, issueDate: c.sds.issue,
    });
    const dest = path.join(uploads, fileName);
    fs.writeFileSync(dest, Buffer.from(bytes));
    const expired = new Date(c.sds.expiry + 'T00:00:00').getTime() < Date.now();
    run(
      `INSERT INTO sds_documents (chemical_id,title,version,language,issuer,file_name,file_path,mime_type,size,issue_date,expiry_date,status,uploaded_by,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, title, c.sds.version ?? '1.0', c.sds.lang ?? 'en', c.sds.issuer, fileName, fileName,   // nom, pas chemin
      'application/pdf', fs.statSync(dest).size, c.sds.issue ?? dateOnly(c.sds.expiry),
      c.sds.expiry, expired ? 'expired' : 'current',
      Math.random() > 0.5 ? 'Rania Khelifi' : 'Mohamed Trabelsi',
      daysAgo(30 + (sdsIdx++ % 40)),
    );
    sdsCount++;
  }
  console.log(`✓ ${sdsCount} SDS documents (PDF files in data/uploads)`);

  // 6. inventory
  const invIds = new Map<string, number>(); // `${ref}:${location}:${batch}` -> id
  for (const inv of INVENTORY) {
    const id = chemId.get(inv.ref);
    if (!id) { console.warn('  ! unknown ref in inventory:', inv.ref); continue; }
    const locKey = inv.location ?? CHEMICALS.find(c => c.ref === inv.ref)!.location;
    const lid = locId.get(locKey);
    if (!lid) { console.warn('  ! unknown location:', locKey); continue; }
    const chem = CHEMICALS.find(c => c.ref === inv.ref)!;
    const r = run(
      `INSERT INTO inventories (chemical_id,location_id,batch_no,quantity,unit,min_level,expiry_date,received_at,status,notes,updated_at,updated_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, lid, inv.batch, inv.qty, chem.unit, inv.min ?? 0, inv.expiry ?? null,
      daysAgo(inv.daysAgo ?? 30), inv.status ?? 'ok', inv.notes ?? '',
      daysAgo(inv.daysAgo ?? 30), 'Nizar Bouzid',
    );
    invIds.set(`${inv.ref}:${locKey}:${inv.batch}`, r.lastInsertRowid as number);
  }
  // sync chemical totals (exclude waste lines)
  run(`UPDATE chemicals SET quantity = COALESCE((SELECT SUM(quantity) FROM inventories i WHERE i.chemical_id = chemicals.id AND i.status != 'waste'), 0)`);
  console.log(`✓ ${INVENTORY.length} inventory lines`);

  // 7. movements (historical)
  for (const m of MOVEMENTS) {
    const id = chemId.get(m.ref);
    if (!id) continue;
    const chem = CHEMICALS.find(c => c.ref === m.ref)!;
    const locKey = m.location ?? chem.location;
    const lid = locId.get(locKey) ?? null;
    const invRow = INVENTORY.find(i => i.ref === m.ref && (m.location ? i.location === m.location : true));
    const invId = invRow ? invIds.get(`${m.ref}:${invRow.location ?? chem.location}:${invRow.batch}`) ?? null : null;
    const userRow = get<{ id: number }>('SELECT id FROM users WHERE name = ?', m.by);
    const delta = m.type === 'receive' ? m.qty : m.type === 'issue' || m.type === 'dispose' ? -m.qty : m.qty;
    run(
      `INSERT INTO movements (inventory_id,chemical_id,location_id,type,quantity,unit,note,user_id,user_name,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      invId, id, lid, m.type, delta, chem.unit, m.note, userRow?.id ?? null, m.by, daysAgo(m.daysAgo),
    );
  }
  console.log(`✓ ${MOVEMENTS.length} movements`);

  // 8. safety sheets
  for (const s of SHEETS_SEED) {
    const id = chemId.get(s.ref);
    if (!id) continue;
    run('INSERT INTO safety_sheets (chemical_id,language,version,generated_by,created_at) VALUES (?,?,?,?,?)',
      id, s.language, 1, s.by, daysAgo(s.daysAgo));
  }
  console.log(`✓ ${SHEETS_SEED.length} safety sheets`);

  // 9. audit entries
  for (const a of AUDIT) {
    const user = get<{ id: number }>('SELECT id FROM users WHERE name = ?', a.user);
    let entityId: number | null = null;
    let label = a.label ?? '';
    if (typeof a.ref === 'string' && chemId.has(a.ref)) {
      entityId = chemId.get(a.ref)!;
      if (a.entity === 'chemical') label = `${a.ref} — ${CHEMICALS.find(c => c.ref === a.ref)!.en}`;
      if (a.entity === 'sds') label = label || a.ref;
    } else if (typeof a.ref === 'number') {
      entityId = a.ref;
    }
    const created = a.hoursAgo !== undefined
      ? new Date(Date.now() - (a.daysAgo * 86400 + a.hoursAgo * 3600) * 1000).toISOString()
      : daysAgo(a.daysAgo);
    run(
      `INSERT INTO audit_log (user_id,user_name,action,entity_type,entity_id,entity_label,details,created_at)
       VALUES (?,?,?,?,?,?,?,?)`,
      user?.id ?? null, a.user, a.action, a.entity, entityId, label,
      JSON.stringify(a.details ?? {}), created,
    );
  }
  console.log(`✓ ${AUDIT.length} audit entries`);

  // summary
  const s = {
    users: get<any>('SELECT COUNT(*) n FROM users')!.n,
    chemicals: get<any>('SELECT COUNT(*) n FROM chemicals')!.n,
    locations: get<any>('SELECT COUNT(*) n FROM locations')!.n,
    suppliers: get<any>('SELECT COUNT(*) n FROM suppliers')!.n,
    sds: get<any>('SELECT COUNT(*) n FROM sds_documents')!.n,
    inventory: get<any>('SELECT COUNT(*) n FROM inventories')!.n,
    movements: get<any>('SELECT COUNT(*) n FROM movements')!.n,
    audit: get<any>('SELECT COUNT(*) n FROM audit_log')!.n,
    sheets: get<any>('SELECT COUNT(*) n FROM safety_sheets')!.n,
  };
  console.log('\n=== SEED COMPLETE ===');
  console.table(s);
  console.log('Demo logins: admin@leoni.tn / hsee@leoni.tn / supervisor@leoni.tn / operator@leoni.tn');
}

main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
