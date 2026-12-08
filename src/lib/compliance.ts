import { all, get } from './db';
import { DEFAULT_SITE } from './sites';
import { compatibilityOf, SEVERITY_RANK } from './compat';
import { daysUntil, sdsStatus } from './utils';
import type { Chemical, LocationRow, SdsDocument } from './types';

export interface Check {
  key: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface LocationCompliance {
  location: LocationRow;
  checks: Check[];
  score: number; // 0..100
  status: 'compliant' | 'warning' | 'non_compliant';
  chemicals: number;
}

export interface ChemicalCompliance {
  chemical: Chemical;
  checks: Check[];
  score: number;
  status: 'compliant' | 'warning' | 'non_compliant';
}

/** Latest SDS revision per chemical (exported so the country benchmark scores identically). */
export function latestSdsMap(): Map<number, SdsDocument> {
  const rows = all<SdsDocument>(
    `SELECT s.* FROM sds_documents s
     JOIN (SELECT chemical_id, MAX(id) mid FROM sds_documents GROUP BY chemical_id) m
     ON s.id = m.mid`
  );
  return new Map(rows.map(r => [r.chemical_id, r]));
}

/** Evaluate storage compliance for every location */
export function locationCompliance(site?: string): LocationCompliance[] {
  const locations = site ? all<LocationRow>('SELECT * FROM locations WHERE site_code = ? ORDER BY code', site) : all<LocationRow>('SELECT * FROM locations ORDER BY code');
  const chemicals = site ? all<Chemical>('SELECT * FROM chemicals WHERE site_code = ?', site) : all<Chemical>('SELECT * FROM chemicals');
  const sds = latestSdsMap();
  const inv = all<{ location_id: number; chemical_id: number; quantity: number; status: string }>(
    'SELECT location_id, chemical_id, quantity, status FROM inventories'
  );

  return locations.map(loc => {
    const atLoc = chemicals.filter(c => c.location_id === loc.id);
    const invAtLoc = inv.filter(i => i.location_id === loc.id);
    const checks: Check[] = [];

    // 1. Valid SDS coverage
    const noSds = atLoc.filter(c => {
      const doc = sds.get(c.id);
      return !doc || sdsStatus(doc.expiry_date) === 'expired' || sdsStatus(doc.expiry_date) === 'none';
    });
    checks.push({
      key: 'sds',
      label: 'Current SDS available for all chemicals',
      passed: atLoc.length > 0 ? noSds.length === 0 : true,
      detail: atLoc.length === 0 ? 'No chemicals assigned' : noSds.length === 0 ? `All ${atLoc.length} SDS valid` : `Missing/expired SDS: ${noSds.map(c => c.ref).join(', ')}`,
    });

    // 2. Segregation of incompatible groups
    const groups = [...new Set(atLoc.map(c => c.reactivity_group))];
    const clashes: string[] = [];
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        const cmp = compatibilityOf(groups[i], groups[j]);
        if (cmp.severity === 'incompatible') clashes.push(`${groups[i]} ⨯ ${groups[j]}`);
      }
    }
    checks.push({
      key: 'segregation',
      label: 'No incompatible groups co-located',
      passed: clashes.length === 0,
      detail: clashes.length === 0 ? groups.length ? `Groups: ${groups.join(', ')}` : 'Empty location' : `Clashes: ${clashes.join('; ')}`,
    });

    // 3. Capacity utilization
    const util = loc.capacity_units > 0 ? invAtLoc.length / loc.capacity_units : 0;
    checks.push({
      key: 'capacity',
      label: 'Capacity utilization ≤ 90%',
      passed: util <= 0.9,
      detail: `${invAtLoc.length}/${loc.capacity_units} storage slots used (${Math.round(util * 100)}%)`,
    });

    // 4. Safety equipment present
    checks.push({
      key: 'equipment',
      label: 'Fire extinguisher + spill kit present',
      passed: !!loc.fire_extinguisher && !!loc.spill_kit,
      detail: `Extinguisher: ${loc.fire_extinguisher || 'MISSING'} · Spill kit: ${loc.spill_kit ? 'Yes' : 'NO'}`,
    });

    // 5. Secondary containment
    checks.push({
      key: 'containment',
      label: 'Secondary containment (bunding)',
      passed: !!loc.secondary_containment,
      detail: loc.secondary_containment ? 'Drip trays / bunding installed' : 'No secondary containment',
    });

    // 6. Classification completeness
    const unclassified = atLoc.filter(c => !c.h_statements || c.h_statements === '[]');
    checks.push({
      key: 'classification',
      label: 'GHS/CLP classification complete',
      passed: unclassified.length === 0,
      detail: unclassified.length === 0 ? 'All chemicals classified' : `Unclassified: ${unclassified.map(c => c.ref).join(', ')}`,
    });

    // 7. Ventilation
    checks.push({
      key: 'ventilation',
      label: 'Ventilation system operational',
      passed: (loc.ventilation || '').toLowerCase() !== 'none',
      detail: `Type: ${loc.ventilation || 'None'}`,
    });

    const passed = checks.filter(c => c.passed).length;
    const score = checks.length ? Math.round((passed / checks.length) * 100) : 100;
    const status = score >= 90 ? 'compliant' : score >= 70 ? 'warning' : 'non_compliant';
    return { location: loc, checks, score, status, chemicals: atLoc.length };
  });
}

/** Evaluate regulatory/document compliance per chemical */
export function chemicalCompliance(chemicals?: Chemical[], site?: string): ChemicalCompliance[] {
  const list = chemicals ?? (site ? all<Chemical>('SELECT * FROM chemicals WHERE site_code = ? ORDER BY ref', site) : all<Chemical>('SELECT * FROM chemicals ORDER BY ref'));
  const sds = latestSdsMap();
  const locations = new Map((site ? all<LocationRow>('SELECT * FROM locations WHERE site_code = ?', site) : all<LocationRow>('SELECT * FROM locations')).map(l => [l.id, l]));

  return list.map(c => {
    const doc = sds.get(c.id);
    const st = doc ? sdsStatus(doc.expiry_date) : 'none';
    const checks: Check[] = [];

    checks.push({
      key: 'sds',
      label: 'SDS on file & unexpired',
      passed: st === 'current' || st === 'expiring',
      detail: !doc ? 'No SDS uploaded' : st === 'expired' ? `Expired ${doc.expiry_date}` : st === 'expiring' ? `Expires ${doc.expiry_date} (${daysUntil(doc.expiry_date)}d)` : `Valid until ${doc.expiry_date}`,
    });

    const hasClass = !!(c.gh_class && (
      c.gh_class === 'Not classified'
      || (c.h_statements && c.h_statements !== '[]' && c.signal_word)
    ));
    checks.push({
      key: 'class',
      label: 'GHS classification & label elements',
      passed: hasClass,
      detail: hasClass ? `${c.gh_class} · ${c.signal_word}` : 'Incomplete classification',
    });

    const hasPpe = !!(c.ppe && c.ppe !== '[]');
    checks.push({
      key: 'ppe',
      label: 'PPE requirements documented',
      passed: hasPpe,
      detail: hasPpe ? 'PPE matrix present' : 'No PPE defined',
    });

    const hasWaste = !!(c.waste_category && c.disposal_method && c.disposal_method !== '{}');
    checks.push({
      key: 'waste',
      label: 'Waste stream & disposal route defined',
      passed: hasWaste,
      detail: hasWaste ? c.waste_category : 'Missing waste classification',
    });

    const loc = c.location_id ? locations.get(c.location_id) : undefined;
    checks.push({
      key: 'storage',
      label: 'Stored in an approved active location',
      passed: !!loc && loc.status === 'active',
      detail: loc ? `${loc.code} — ${loc.status}` : 'No location assigned',
    });

    const passed = checks.filter(x => x.passed).length;
    const score = Math.round((passed / checks.length) * 100);
    const status = score >= 90 ? 'compliant' : score >= 70 ? 'warning' : 'non_compliant';
    return { chemical: c, checks, score, status };
  });
}

export interface Alert {
  /** `capacity_exceeded` and `stock_review_due` are produced by src/lib/alerts.ts */
  kind: 'sds_expired' | 'sds_expiring' | 'low_stock' | 'location' | 'inventory_expired' | 'capacity_exceeded' | 'stock_review_due';
  severity: 'critical' | 'high' | 'medium';
  title: string;
  detail: string;
  href: string;
  /** Plant the alert belongs to — lets the country view group and drill down. */
  site: string;
  /** Facts the French notification mail is composed from (never the English UI title). */
  data?: Record<string, any>;
}

export function collectAlerts(site?: string): Alert[] {
  const alerts: Alert[] = [];
  const sds = latestSdsMap();

  for (const [, doc] of sds) {
    const st = sdsStatus(doc.expiry_date);
    if (st === 'expired') {
      const ch = get<Chemical>('SELECT * FROM chemicals WHERE id = ?', doc.chemical_id);
    if (site && (!ch || ch.site_code !== site)) continue;
      alerts.push({ kind: 'sds_expired', severity: 'critical', title: `SDS expired — ${ch?.name_en ?? doc.title}`, detail: `Expired on ${doc.expiry_date}. Replace with the supplier revision.`, href: '/sds', site: ch?.site_code ?? DEFAULT_SITE, chemical_id: doc.chemical_id, data: { chemical: ch?.name_fr || ch?.name_en || doc.title, date: doc.expiry_date } } as any);
    } else if (st === 'expiring') {
      const ch = get<Chemical>('SELECT * FROM chemicals WHERE id = ?', doc.chemical_id);
    if (site && (!ch || ch.site_code !== site)) continue;
      alerts.push({ kind: 'sds_expiring', severity: 'medium', title: `SDS expiring — ${ch?.name_en ?? doc.title}`, detail: `Valid until ${doc.expiry_date} (${daysUntil(doc.expiry_date)} days).`, href: '/sds', site: ch?.site_code ?? DEFAULT_SITE, chemical_id: doc.chemical_id, data: { chemical: ch?.name_fr || ch?.name_en || doc.title, date: doc.expiry_date } } as any);
    }
  }

  const stocks = all<{ id: number; quantity: number; min_level: number; unit: string; status: string;
                       chemical_id: number; location_id: number; batch_no: string; loc_site: string | null }>(
    // the *zone* decides which plant an alert belongs to: `locations.site_code` is
    // authoritative, and the responsible we mail is the one named on that zone.
    `SELECT i.id, i.quantity, i.min_level, i.unit, i.status, i.chemical_id, i.location_id, i.batch_no,
            l.site_code AS loc_site
     FROM inventories i LEFT JOIN locations l ON l.id = i.location_id
     WHERE i.status != 'waste'`
  );
  for (const s of stocks) {
    if (s.min_level > 0 && s.quantity <= s.min_level) {
      const ch = get<Chemical>('SELECT * FROM chemicals c JOIN inventories i ON i.chemical_id = c.id WHERE i.id = ?', s.id);
      const asite = s.loc_site ?? ch?.site_code ?? DEFAULT_SITE;
      if (site && asite !== site) continue;
      alerts.push({ kind: 'low_stock', severity: 'high', title: `Low stock — ${ch?.name_en ?? 'Chemical'}`, detail: `${s.quantity} ${s.unit} on hand (min ${s.min_level} ${s.unit}).`, href: '/inventory', site: asite, chemical_id: s.chemical_id, location_id: s.location_id, data: { chemical: ch?.name_fr || ch?.name_en, ref: ch?.ref, qty: s.quantity, unit: s.unit, min: s.min_level, batch: s.batch_no, inventory_id: s.id } } as any);
    }
  }

  const expInv = all<{ id: number; expiry_date: string; unit: string; chemical_id: number; location_id: number; batch_no: string; loc_site: string | null }>(
    `SELECT i.id, i.expiry_date, i.unit, i.chemical_id, i.location_id, i.batch_no, l.site_code AS loc_site
     FROM inventories i LEFT JOIN locations l ON l.id = i.location_id
     WHERE i.expiry_date IS NOT NULL AND i.expiry_date < date('now') AND i.status != 'waste'`
  );
  for (const row of expInv) {
    const ch = get<Chemical>('SELECT * FROM chemicals WHERE id = ?', row.chemical_id);
    const asite = row.loc_site ?? ch?.site_code ?? DEFAULT_SITE;
    if (site && asite !== site) continue;
    alerts.push({ kind: 'inventory_expired', severity: 'critical', title: `Batch expired — ${ch?.name_en ?? ''}`, detail: `Batch expired on ${row.expiry_date} — quarantine required.`, href: '/inventory', site: asite, chemical_id: row.chemical_id, location_id: row.location_id, data: { chemical: ch?.name_fr || ch?.name_en, batch: row.batch_no, date: row.expiry_date, inventory_id: row.id } } as any);
  }

  for (const lc of locationCompliance(site)) {
    if (lc.status === 'non_compliant') {
      alerts.push({ kind: 'location', severity: 'high', title: `Storage compliance — ${lc.location.code}`, detail: `Score ${lc.score}% — review failed checks.`, href: '/compliance', site: lc.location.site_code, data: { location: lc.location.code, location_name: lc.location.name, score: lc.score, location_id: lc.location.id } } as any);
    }
  }

  const rank = { critical: 0, high: 1, medium: 2 } as const;
  return alerts.sort((a, b) => rank[a.severity] - rank[b.severity]);
}
