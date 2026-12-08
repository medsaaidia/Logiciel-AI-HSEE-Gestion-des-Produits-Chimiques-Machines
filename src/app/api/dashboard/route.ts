import { NextRequest } from 'next/server';
import { all, get } from '@/lib/db';
import { ok, secured } from '@/lib/api';
import { effSite } from '@/lib/scope';
import { collectAlerts, chemicalCompliance, locationCompliance } from '@/lib/compliance';
import { countryBenchmark } from '@/lib/benchmark';
import { daysUntil, sdsStatus } from '@/lib/utils';
import { isSite } from '@/lib/sites';
import { canViewCountry } from '@/lib/roles';
import { dashboardParc } from '@/lib/machines-db';

export const GET = secured([], async (req: NextRequest, { user }) => {
  const sp = req.nextUrl.searchParams.get('site');
  // a plant-bound account is always clamped to its own plant, whatever it asks for
  const site = effSite(user, sp);
  const sk = site ? [site] : [];
  // ?scope=country adds the consolidated LEONI Tunisia benchmark (HSEE Country Manager view)
  const country = req.nextUrl.searchParams.get('scope') === 'country' && canViewCountry(user.role);

  const totals = get<any>(
    `SELECT
      (SELECT COUNT(*) FROM chemicals ${site ? 'WHERE site_code = ?' : ''}) as chemicals,
      (SELECT COUNT(*) FROM chemicals WHERE status = 'active' ${site ? 'AND site_code = ?' : ''}) as active_chemicals,
      (SELECT COUNT(*) FROM chemicals WHERE hazard_level IN ('high','critical') ${site ? 'AND site_code = ?' : ''}) as high_hazard,
      (SELECT COUNT(*) FROM locations ${site ? 'WHERE site_code = ?' : ''}) as locations,
      (SELECT COUNT(*) FROM suppliers WHERE status = 'active') as suppliers,
      (SELECT COUNT(*) FROM inventories i JOIN locations l ON l.id = i.location_id ${site ? 'WHERE l.site_code = ?' : ''}) as stock_lines,
      (SELECT COUNT(*) FROM sds_documents s JOIN chemicals c ON c.id = s.chemical_id ${site ? 'WHERE c.site_code = ?' : ''}) as sds_docs,
      (SELECT COUNT(*) FROM inventories i JOIN locations l ON l.id = i.location_id WHERE i.status = 'waste' ${site ? 'AND l.site_code = ?' : ''}) as waste_lines`,
    ...sk, ...sk, ...sk, ...sk, ...sk, ...sk, ...sk
  )!;

  const hazardDist = all<{ hazard_level: string; n: number }>(
    `SELECT hazard_level, COUNT(*) n FROM chemicals ${site ? 'WHERE site_code = ?' : ''} GROUP BY hazard_level`,
    ...sk
  );

  const sdsRows = all<{ chemical_id: number; expiry_date: string; title: string }>(
    `SELECT s.chemical_id, s.expiry_date, s.title FROM sds_documents s
     JOIN chemicals c ON c.id = s.chemical_id
     WHERE s.expiry_date IS NOT NULL ${site ? 'AND c.site_code = ?' : ''}`,
    ...sk
  );
  let sdsExpired = 0; let sdsExpiring = 0;
  for (const r of sdsRows) {
    const st = sdsStatus(r.expiry_date);
    if (st === 'expired') sdsExpired++;
    else if (st === 'expiring') sdsExpiring++;
  }
  const chemicalsMissingSds = get<any>(
    `SELECT COUNT(*) n FROM chemicals c WHERE NOT EXISTS (SELECT 1 FROM sds_documents s WHERE s.chemical_id = c.id)
     ${site ? 'AND c.site_code = ?' : ''}`,
    ...sk
  )?.n ?? 0;

  const compliance = locationCompliance(site ?? undefined);
  const avgCompliance = compliance.length ? Math.round(compliance.reduce((s, c) => s + c.score, 0) / compliance.length) : 100;

  const lowStock = all<any>(
    `SELECT i.id, i.quantity, i.min_level, i.unit, c.name_en, c.ref, c.hazard_level, c.site_code as site, l.code as location_code
     FROM inventories i JOIN chemicals c ON c.id = i.chemical_id JOIN locations l ON l.id = i.location_id
     WHERE i.status != 'waste' AND i.min_level > 0 AND i.quantity <= i.min_level ${site ? 'AND c.site_code = ?' : ''}
     ORDER BY (i.quantity / NULLIF(i.min_level,0)) ASC LIMIT 8`,
    ...sk
  );

  const lowStockCount = get<any>(
    `SELECT COUNT(*) n FROM inventories i JOIN chemicals c ON c.id = i.chemical_id
     WHERE i.status != 'waste' AND i.min_level > 0 AND i.quantity <= i.min_level ${site ? 'AND c.site_code = ?' : ''}`,
    ...sk
  )?.n ?? 0;

  const sdsAttention = all<any>(
    `SELECT s.id, s.chemical_id, s.title, s.expiry_date, c.name_en, c.ref, c.site_code as site
     FROM sds_documents s JOIN chemicals c ON c.id = s.chemical_id
     WHERE s.expiry_date IS NOT NULL AND date(s.expiry_date) <= date('now','+60 days') ${site ? 'AND c.site_code = ?' : ''}
     ORDER BY s.expiry_date ASC LIMIT 8`,
    ...sk
  ).map(r => ({ ...r, days: daysUntil(r.expiry_date), status: sdsStatus(r.expiry_date) }));

  const invByLocation = all<any>(
    `SELECT l.code, l.name, l.category, COUNT(i.id) as lines, COALESCE(SUM(CASE WHEN i.status != 'waste' THEN 1 ELSE 0 END),0) as active_lines
     FROM locations l LEFT JOIN inventories i ON i.location_id = l.id
     ${site ? 'WHERE l.site_code = ?' : ''}
     GROUP BY l.id ORDER BY l.code`,
    ...sk
  );

  const recentAudit = all<any>(
    'SELECT * FROM audit_log ORDER BY id DESC LIMIT 8'
  );

  const chemComp = chemicalCompliance(undefined, site ?? undefined);
  const nonCompliantChemicals = chemComp.filter(c => c.status !== 'compliant').length;

  const wasteLines = all<any>(
    `SELECT i.id, i.quantity, i.unit, i.batch_no, i.notes, c.name_en, c.site_code as site, l.code as location_code
     FROM inventories i JOIN chemicals c ON c.id = i.chemical_id JOIN locations l ON l.id = i.location_id
     WHERE i.status = 'waste' ${site ? 'AND c.site_code = ?' : ''} ORDER BY i.updated_at DESC`,
    ...sk
  );

  // le tableau de bord a deux parties : la chimie (tout ce qui précède) et le parc machines. Le
  // bloc machines est calculé ici, sur le périmètre du compte, pour que l'écran n'ait pas à rejouer
  // les filtres du registre lui-même
  const machines = dashboardParc(user, site);

  return ok({
    machines,
    kpis: {
      chemicals: totals.chemicals,
      activeChemicals: totals.active_chemicals,
      highHazard: totals.high_hazard,
      locations: totals.locations,
      suppliers: totals.suppliers,
      stockLines: totals.stock_lines,
      sdsDocs: totals.sds_docs,
      sdsExpired,
      sdsExpiring,
      chemicalsMissingSds,
      avgCompliance,
      wasteLines: totals.waste_lines,
      lowStock: lowStockCount,
      nonCompliantChemicals,
      locationsNonCompliant: compliance.filter(c => c.status === 'non_compliant').length,
    },
    hazardDist,
    invByLocation,
    lowStock,
    sdsAttention,
    recentAudit,
    alerts: collectAlerts(site ?? undefined),
    compliance: compliance.map(c => ({ code: c.location.code, name: c.location.name, site: c.location.site_code, score: c.score, status: c.status, chemicals: c.chemicals })),
    wasteLines,
    site: site ?? 'ALL',
    mode: country ? 'country' : 'site',
    ...(country ? { benchmark: countryBenchmark() } : {}),
  });
});
