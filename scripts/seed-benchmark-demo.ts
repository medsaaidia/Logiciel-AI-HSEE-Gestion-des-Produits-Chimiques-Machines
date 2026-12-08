/* Populate the six satellite LEONI Tunisia plants with a demo chemical register so
 * the HSEE Country Manager's global overview & cross-site benchmark has real numbers
 * to compare. The WTNSB workbook plant is never touched.
 *
 *   npx tsx scripts/seed-benchmark-demo.ts            → seed every empty plant
 *   npx tsx scripts/seed-benchmark-demo.ts --purge    → delete all satellite plants
 *
 * Records are cloned from the WTNSB register (same GHS classification), then re-tagged
 * with the plant's own reference, store and stock levels — but each product gets its OWN
 * generated SDS file: reusing the WTNSB PDF path would attach one plant's safety sheet to
 * another plant's drum, and a wrongly-believed document is worse than a missing one.
 * levels. Each plant gets its own profile — SDS hygiene, storage equipment, low stock,
 * expired batches, waste drums — so the benchmark spread is visible.
 */
const DEMO = 'Demo country-pilot record (benchmark fixture) — replace with the plant’s own register.';

type LocSpec = {
  suffix: string; name: string; building: string; zone: string; category: string;
  capacity: number; ventilation: string; extinguisher: string; spillKit: 0 | 1;
  containment: 0 | 1; tempMin: number; tempMax: number; responsible: string;
};

type Profile = {
  size: number;
  sdsExpired: number;
  sdsExpiring: number;
  sdsMissing: number;
  lowStock: number;
  expiredBatches: number;
  waste: number;
  locations: LocSpec[];
};

const L = (suffix: string, name: string, building: string, zone: string, category: string,
  capacity: number, ventilation: string, extinguisher: string, spillKit: 0 | 1, containment: 0 | 1,
  tempMin: number, tempMax: number, responsible: string): LocSpec =>
  ({ suffix, name, building, zone, category, capacity, ventilation, extinguisher, spillKit, containment, tempMin, tempMax, responsible });

const WASTE_LOC = (suffix: string, cap: number) =>
  L(suffix, 'Hazardous Waste Accumulation', 'Utilities block', 'WST area', 'waste', cap, 'Natural', 'Powder', 1, 0, 5, 40, 'HSE team');

const PROFILES: Record<string, Profile> = {
  // biggest satellite — good discipline, a couple of late SDS renewals
  WTNSO: {
    size: 18, sdsExpired: 1, sdsExpiring: 2, sdsMissing: 1, lowStock: 2, expiredBatches: 0, waste: 2,
    locations: [
      L('LOC-01', 'Central Chemical Store', 'Central warehouse', 'Chemical store', 'storage', 24, 'Mechanical', 'CO2 + Foam', 1, 1, 5, 30, 'Warehouse team'),
      L('LOC-02', 'Line-side Day Store', 'Assembly hall A', 'Temporary stores', 'storage', 18, 'Natural', 'Powder', 1, 0, 10, 35, 'Production store team'),
      WASTE_LOC('LOC-03', 12),
    ],
  },
  // small plant, weak documentation
  WTNST: {
    size: 12, sdsExpired: 2, sdsExpiring: 1, sdsMissing: 3, lowStock: 3, expiredBatches: 1, waste: 1,
    locations: [
      L('LOC-01', 'Chemical Cabin', 'Workshop 2', 'Flammables store', 'storage', 10, 'Natural', 'CO2', 0, 0, 5, 25, 'Maintenance team'),
      L('LOC-02', 'Drum Yard', 'Open yard', 'Bulk drums', 'storage', 14, 'Natural', 'FOAM', 0, 1, 0, 45, 'Logistics & Stores'),
    ],
  },
  // reference plant for the country — near-perfect
  WTNMH: {
    size: 14, sdsExpired: 0, sdsExpiring: 1, sdsMissing: 0, lowStock: 1, expiredBatches: 0, waste: 1,
    locations: [
      L('LOC-01', 'Chemical Store A', 'Central warehouse', 'Chemical store', 'storage', 20, 'Mechanical', 'CO2 + Foam', 1, 1, 5, 28, 'HSE team'),
      L('LOC-02', 'Lab Store', 'Technical building', 'Laboratory', 'laboratory', 12, 'Mechanical', 'CO2', 1, 1, 15, 25, 'Laboratory'),
      WASTE_LOC('LOC-03', 16),
    ],
  },
  // mixed store with segregation problems
  WTNMN: {
    size: 9, sdsExpired: 1, sdsExpiring: 0, sdsMissing: 2, lowStock: 1, expiredBatches: 1, waste: 0,
    locations: [
      L('LOC-01', 'Shared Chemical Store', 'Warehouse 1', 'Single room', 'storage', 14, 'Natural', 'Powder', 1, 0, 5, 38, 'Warehouse team'),
    ],
  },
  // well-run store but heavy alert pressure (low stock + expiring SDS)
  WTNMS: {
    size: 11, sdsExpired: 0, sdsExpiring: 3, sdsMissing: 1, lowStock: 5, expiredBatches: 2, waste: 3,
    locations: [
      L('LOC-01', 'Chemical Store', 'Production building', 'Chemical store', 'storage', 14, 'Mechanical', 'CO2 + Foam', 1, 1, 5, 30, 'Warehouse team'),
      WASTE_LOC('LOC-02', 8),
    ],
  },
  // newest plant, over-filled single store
  WTNZG: {
    size: 6, sdsExpired: 1, sdsExpiring: 0, sdsMissing: 1, lowStock: 2, expiredBatches: 1, waste: 2,
    locations: [
      L('LOC-01', 'Temporary Chemical Cabinet', 'Hall C', 'Cabinet', 'storage', 4, 'None', '', 0, 0, 8, 42, 'Production team'),
    ],
  },
};

const DAY = 86_400_000;
const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY).toISOString().slice(0, 10);

function rng(seed: number) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

async function main() {
  const { all, get, run } = await import('../src/lib/db');
  const { DEFAULT_SITE, SITE_CODES } = await import('../src/lib/sites');
  const { buildSdsPdf } = await import('../src/lib/pdf');
  const { writeFileSync, mkdirSync } = await import('node:fs');
  const { join } = await import('node:path');
  const safeParse = (v: any) => { try { const x = JSON.parse(v ?? '[]'); return Array.isArray(x) ? x : []; } catch { return []; } };
  const purge = process.argv.includes('--purge');
  const satellites = SITE_CODES.filter(c => c !== DEFAULT_SITE);

  if (purge) {
    for (const site of satellites) {
      const ids = (all<{ id: number }>('SELECT id FROM chemicals WHERE site_code = ?', site)).map(r => r.id);
      for (const id of ids) {
        run('DELETE FROM inventories WHERE chemical_id = ?', id);
        run('DELETE FROM sds_documents WHERE chemical_id = ?', id);
        run('DELETE FROM safety_sheets WHERE chemical_id = ?', id);
      }
      run('DELETE FROM chemicals WHERE site_code = ?', site);
      run('DELETE FROM locations WHERE site_code = ?', site);
      run('DELETE FROM site_settings WHERE site_code = ?', site);
      console.log(`✓ purged ${site} (${ids.length} chemicals)`);
    }
    return;
  }

  const templates = all<any>('SELECT * FROM chemicals WHERE site_code = ? ORDER BY id', DEFAULT_SITE);
  if (!templates.length) throw new Error('No WTNSB template chemicals found — run scripts/seed-drive.ts first.');
  const sdsByTemplate = new Map<number, any>();
  for (const d of all<any>('SELECT s.* FROM sds_documents s JOIN (SELECT chemical_id, MAX(id) mid FROM sds_documents GROUP BY chemical_id) m ON s.id = m.mid')) {
    sdsByTemplate.set(d.chemical_id, d);
  }
  const author = (get<any>('SELECT name FROM users ORDER BY id LIMIT 1')?.name as string) ?? 'HSEE Platform';
  const keys = Object.keys(templates[0]).filter(k => k !== 'id');

  for (const [siteIdx, site] of satellites.entries()) {
    if (get<any>('SELECT COUNT(*) n FROM chemicals WHERE site_code = ?', site)!.n > 0) {
      console.log(`— ${site} already has a register, skipping`);
      continue;
    }
    const p = PROFILES[site];
    const rand = rng(1000 + siteIdx * 97);

    // 1. locations
    const locIds: number[] = [];
    for (const spec of p.locations) {
      const code = `${site}-${spec.suffix}`;
      let id = get<any>('SELECT id FROM locations WHERE code = ?', code)?.id as number | undefined;
      if (!id) {
        id = run(
          `INSERT INTO locations (code,site_code,name,building,zone,category,capacity_units,ventilation,fire_extinguisher,spill_kit,secondary_containment,temp_min,temp_max,responsible,status,notes)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'active',?)`,
          code, site, spec.name, spec.building, spec.zone, spec.category, spec.capacity, spec.ventilation,
          spec.extinguisher, spec.spillKit, spec.containment, spec.tempMin, spec.tempMax, spec.responsible, DEMO
        ).lastInsertRowid as number;
      }
      locIds.push(id);
    }
    const storageLocs = locIds.filter(id => all<any>('SELECT * FROM locations WHERE id = ?', id)[0]?.category !== 'waste');
    const wasteLocs = locIds.filter(id => all<any>('SELECT * FROM locations WHERE id = ?', id)[0]?.category === 'waste');

    // 2. chemicals — spread across the WTNSB register so hazard mix varies
    const start = (siteIdx * 5) % templates.length;
    const picked = Array.from({ length: p.size }, (_, i) => templates[(start + i * 7) % templates.length]);
    const created: any[] = [];
    picked.forEach((tpl, i) => {
      const ref = `${site.slice(3)}-${String(101 + i)}`;
      if (get<any>('SELECT id FROM chemicals WHERE ref = ?', ref)) return;
      const loc = storageLocs[i % storageLocs.length] ?? locIds[0];
      const qty = Math.max(1, Math.round((tpl.quantity || 10) * (0.4 + rand() * 0.9)));
      const overrides: Record<string, any> = {
        ref,
        name_en: `${tpl.name_en} — ${site}`,
        site_code: site,
        location_id: loc,
        quantity: qty,
        min_quantity: Math.max(1, Math.round(qty * 0.25)),
        status: 'active',
        notes: DEMO,
        created_by: author,
      };
      const values = keys.map(k => (k in overrides ? overrides[k] : tpl[k]));
      run(`INSERT INTO chemicals (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, ...values);
      created.push(get<any>('SELECT * FROM chemicals WHERE ref = ?', ref));
    });

    // 3. SDS documents — one file PER product, never a borrowed path.
    //
    // This used to point every satellite product at the WTNSB PDF of the same substance, which
    // meant the "official document" of a WTNMH drum opened the safety sheet of a WTNSB product.
    // A shared attachment is worse than a missing one, because it is believed; the demo now
    // generates a real document for each row, named after the product and its id.
    for (let i = 0; i < created.length; i++) {
      const c = created[i];
      if (i < p.sdsMissing) continue;
      const src = sdsByTemplate.get(picked[i].id);
      const expiry = i < p.sdsMissing + p.sdsExpired ? isoDay(-30 - i * 9)
        : i < p.sdsMissing + p.sdsExpired + p.sdsExpiring ? isoDay(20 + i * 9)
        : isoDay(500 + i * 21);
      const st = expiry < isoDay(0) ? 'expired' : expiry <= isoDay(60) ? 'expiring' : 'current';
      const fileName = `${c.site_code}-${c.ref}-${c.id}-sds-en.pdf`;
      const uploadsDir = join(process.cwd(), 'data', 'uploads');
      mkdirSync(uploadsDir, { recursive: true });
      const dest = join(uploadsDir, fileName);
      const bytes = await buildSdsPdf({
        site: c.site_code ?? undefined,   // sinon la fiche d’une plante satellite porterait l’adresse de WTNSB
        ref: c.ref, name: c.name_en, cas: c.cas_number || '', formula: c.molecular_formula || '',
        ghClass: c.gh_class || '', signal: c.signal_word || '—', hazard: safeParse(c.h_statements),
        issuer: `${src?.issuer || 'Supplier'} — demonstration copy generated for ${c.site_code}; replace with the supplier SDS`,
        issueDate: isoDay(-700),
      });
      writeFileSync(dest, Buffer.from(bytes));
      run(
        `INSERT INTO sds_documents (chemical_id,title,version,language,issuer,file_name,file_path,mime_type,size,issue_date,expiry_date,status,uploaded_by)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        c.id, `${c.name_en} — Safety Data Sheet`, 'V1', 'en', src?.issuer || 'Supplier',
        fileName, fileName, 'application/pdf', bytes.length, isoDay(-700), expiry, st, author
      );
    }

    // 4. stock lines — low stock, expired batches and waste drums per the profile
    created.forEach((c, i) => {
      const isWaste = i < p.waste && wasteLocs.length > 0;
      const low = !isWaste && i >= p.waste && i < p.waste + p.lowStock;
      const minQty = c.min_quantity || Math.max(1, Math.round(c.quantity * 0.25));
      const qty = low ? Math.round(minQty * 0.5) : Math.round(minQty * (2 + rand() * 3));
      const expired = !isWaste && i >= p.waste + p.lowStock && i < p.waste + p.lowStock + p.expiredBatches;
      run(
        `INSERT INTO inventories (chemical_id,location_id,batch_no,quantity,unit,min_level,expiry_date,received_at,status,notes,updated_at,updated_by)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        c.id, isWaste ? wasteLocs[i % wasteLocs.length] : c.location_id,
        `${site}-${c.ref}`, qty, c.unit, minQty,
        expired ? isoDay(-10 - i) : isoDay(300 + i * 20),
        isoDay(-60 - i), isWaste ? 'waste' : 'ok',
        isWaste ? 'Awaiting licensed disposal — demo fixture.' : DEMO,
        new Date().toISOString(), author
      );
    });

    console.log(`✓ ${site}: ${created.length} chemicals, ${locIds.length} locations, ${created.length} stock lines ` +
      `(${p.sdsExpired} expired SDS, ${p.sdsMissing} missing, ${p.lowStock} low stock, ${p.waste} waste drums)`);
  }
}

main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
