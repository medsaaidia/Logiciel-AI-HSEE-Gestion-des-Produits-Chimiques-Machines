/* Country-level HSEE scorecard + cross-site benchmark (LEONI Tunisia).
 *
 * Every figure is produced by the same scorers that power /compliance, so the
 * country overview and a plant's own dashboard can never disagree. The four
 * pillars are combined into one comparable HSEE score per site.
 */
import { all } from './db';
import { DEFAULT_SITE, SITE_CODES, SITE_META } from './sites';
import { collectAlerts, chemicalCompliance, latestSdsMap, locationCompliance } from './compliance';
import { sdsStatus } from './utils';

import { PILLAR_WEIGHTS, PILLARS, type PillarKey } from './benchmark-weights';

export { PILLAR_WEIGHTS, PILLARS };
export type { PillarKey };

export type BenchmarkStatus = 'compliant' | 'warning' | 'non_compliant' | 'no_data';

export interface SiteScorecard {
  site: string;
  label: string;
  note: string;
  hasData: boolean;
  /* register */
  chemicals: number;
  activeChemicals: number;
  highHazard: number;
  criticalHazard: number;
  hazardShare: number;
  /* storage & stock */
  locations: number;
  locationsFailing: number;
  stockLines: number;
  lowStock: number;
  wasteLines: number;
  /* documentation */
  sdsDocs: number;
  sdsExpired: number;
  sdsExpiring: number;
  missingSds: number;
  sdsCoverage: number;
  /* pillar scores 0..100 */
  storage: number;
  documentation: number;
  sds: number;
  alerts_score: number;
  /* composite */
  score: number;
  status: BenchmarkStatus;
  alerts: number;
  criticalAlerts: number;
  rank: number;
}

export interface PillarSpread {
  key: PillarKey;
  label: string;
  average: number;
  best: { site: string; value: number };
  worst: { site: string; value: number };
  gap: number;
  sites: { label: string; value: number; color?: string }[];
}

export interface CountryTotals {
  sites: number;
  sitesReporting: number;
  sitesEmpty: number;
  chemicals: number;
  activeChemicals: number;
  highHazard: number;
  criticalHazard: number;
  locations: number;
  locationsFailing: number;
  stockLines: number;
  lowStock: number;
  wasteLines: number;
  sdsDocs: number;
  sdsExpired: number;
  sdsExpiring: number;
  missingSds: number;
  sdsCoverage: number;
  storageScore: number;
  docScore: number;
  score: number;
  alerts: number;
  criticalAlerts: number;
  leader: SiteScorecard | null;
  laggard: SiteScorecard | null;
  gap: number;
}

export interface CountryBenchmark {
  sites: SiteScorecard[];
  totals: CountryTotals;
  pillarSpreads: PillarSpread[];
  hazardDist: { hazard_level: string; n: number }[];
}

/** Which scorecard field carries each pillar's score */
export const PILLAR_FIELD: Record<PillarKey, keyof SiteScorecard> = {
  storage: 'storage',
  documentation: 'documentation',
  sds: 'sds',
  alerts: 'alerts_score',
};

const scoreTone = (v: number): BenchmarkStatus =>
  v >= 85 ? 'compliant' : v >= 70 ? 'warning' : 'non_compliant';

const pct = (part: number, whole: number): number => (whole > 0 ? Math.round((part / whole) * 100) : 0);

const clamp100 = (v: number): number => Math.max(0, Math.min(100, Math.round(v)));

/** Build the benchmark scorecard for every LEONI Tunisia plant. */
export function countryBenchmark(): CountryBenchmark {
  /* ---- register aggregates, one pass ---- */
  const chemAgg = new Map<string, any>(
    all<any>(
      `SELECT site_code,
              COUNT(*) AS chemicals,
              SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_chemicals,
              SUM(CASE WHEN hazard_level IN ('high','critical') THEN 1 ELSE 0 END) AS high_hazard,
              SUM(CASE WHEN hazard_level = 'critical' THEN 1 ELSE 0 END) AS critical_hazard
       FROM chemicals GROUP BY site_code`
    ).map(r => [r.site_code as string, r])
  );

  const locAgg = new Map<string, number>(
    all<any>('SELECT site_code, COUNT(*) AS n FROM locations GROUP BY site_code').map(r => [r.site_code as string, r.n as number])
  );

  const invAgg = new Map<string, any>(
    all<any>(
      `SELECT c.site_code,
              COUNT(*) AS lines,
              SUM(CASE WHEN i.status = 'waste' THEN 1 ELSE 0 END) AS waste,
              SUM(CASE WHEN i.status != 'waste' AND i.min_level > 0 AND i.quantity <= i.min_level THEN 1 ELSE 0 END) AS low
       FROM inventories i JOIN chemicals c ON c.id = i.chemical_id GROUP BY c.site_code`
    ).map(r => [r.site_code as string, r])
  );

  /* ---- SDS status, latest revision per chemical (same rule as /compliance) ---- */
  const chemSite = new Map<number, string>(all<{ id: number; site_code: string }>('SELECT id, site_code FROM chemicals').map(c => [c.id, c.site_code]));
  const sdsDocs = new Map<string, number>();
  const sdsExpired = new Map<string, number>();
  const sdsExpiring = new Map<string, number>();
  const sdsValid = new Map<string, number>();
  const chemsWithSds = new Set<number>();
  for (const [chemId, doc] of latestSdsMap()) {
    const site = chemSite.get(chemId) ?? DEFAULT_SITE;
    sdsDocs.set(site, (sdsDocs.get(site) ?? 0) + 1);
    const st = sdsStatus(doc.expiry_date);
    if (st === 'expired') sdsExpired.set(site, (sdsExpired.get(site) ?? 0) + 1);
    else if (st === 'expiring') sdsExpiring.set(site, (sdsExpiring.get(site) ?? 0) + 1);
    if (st === 'current' || st === 'expiring') {
      sdsValid.set(site, (sdsValid.get(site) ?? 0) + 1);
      chemsWithSds.add(chemId);
    }
  }

  /* ---- compliance scorers (one country-wide pass, then grouped by plant) ---- */
  const locScores = new Map<string, number[]>();
  const locFailing = new Map<string, number>();
  for (const lc of locationCompliance()) {
    const site = lc.location.site_code ?? DEFAULT_SITE;
    locScores.set(site, [...(locScores.get(site) ?? []), lc.score]);
    if (lc.status === 'non_compliant') locFailing.set(site, (locFailing.get(site) ?? 0) + 1);
  }

  const chemScores = new Map<string, number[]>();
  for (const cc of chemicalCompliance()) {
    const site = cc.chemical.site_code ?? DEFAULT_SITE;
    chemScores.set(site, [...(chemScores.get(site) ?? []), cc.score]);
  }

  /* ---- open alerts per plant ---- */
  const alertCount = new Map<string, number>();
  const alertSeverity = new Map<string, { critical: number; high: number; medium: number }>();
  for (const a of collectAlerts()) {
    const site = a.site || DEFAULT_SITE;
    alertCount.set(site, (alertCount.get(site) ?? 0) + 1);
    const sev = alertSeverity.get(site) ?? { critical: 0, high: 0, medium: 0 };
    sev[a.severity] += 1;
    alertSeverity.set(site, sev);
  }

  const mean = (xs: number[]): number => (xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : 0);

  const sites: SiteScorecard[] = SITE_CODES.map(code => {
    const chem = chemAgg.get(code) ?? {};
    const chemicals: number = chem.chemicals ?? 0;
    const highHazard: number = chem.high_hazard ?? 0;
    const inv = invAgg.get(code) ?? {};
    const expired = sdsExpired.get(code) ?? 0;
    const expiring = sdsExpiring.get(code) ?? 0;

    const storage = locScores.has(code) ? mean(locScores.get(code)!) : chemicals ? 0 : 100;
    const documentation = chemScores.has(code) ? mean(chemScores.get(code)!) : chemicals ? 0 : 100;
    const sds = chemicals ? pct(sdsValid.get(code) ?? 0, chemicals) : 100;
    const sev = alertSeverity.get(code) ?? { critical: 0, high: 0, medium: 0 };
    const alertsScore = clamp100(100 - 8 * sev.critical - 3 * sev.high - 1 * sev.medium);
    const score = clamp100(
      storage * PILLAR_WEIGHTS.storage + documentation * PILLAR_WEIGHTS.documentation +
      sds * PILLAR_WEIGHTS.sds + alertsScore * PILLAR_WEIGHTS.alerts
    );

    const withSdsCount = sdsValid.get(code) ?? 0;
    return {
      site: code,
      label: SITE_META[code]?.label ?? code,
      note: SITE_META[code]?.note ?? '',
      hasData: chemicals > 0,
      chemicals,
      activeChemicals: chem.active_chemicals ?? 0,
      highHazard,
      criticalHazard: chem.critical_hazard ?? 0,
      hazardShare: pct(highHazard, chemicals),
      locations: locAgg.get(code) ?? 0,
      locationsFailing: locFailing.get(code) ?? 0,
      stockLines: inv.lines ?? 0,
      lowStock: inv.low ?? 0,
      wasteLines: inv.waste ?? 0,
      sdsDocs: sdsDocs.get(code) ?? 0,
      sdsExpired: expired,
      sdsExpiring: expiring,
      missingSds: Math.max(0, chemicals - (sdsDocs.get(code) ?? 0)),
      sdsCoverage: chemicals ? pct(withSdsCount, chemicals) : 0,
      storage,
      documentation,
      sds,
      alerts_score: alertsScore,
      score: chemicals ? score : 0,
      status: chemicals ? scoreTone(score) : 'no_data',
      alerts: alertCount.get(code) ?? 0,
      criticalAlerts: sev.critical,
      rank: 0,
    };
  });

  /* ---- ranks: only plants with a register are ranked ---- */
  [...sites]
    .filter(s => s.hasData)
    .sort((a, b) => b.score - a.score || b.chemicals - a.chemicals)
    .forEach((s, i) => { s.rank = i + 1; });

  const reporting = sites.filter(s => s.hasData);

  const totals: CountryTotals = {
    sites: sites.length,
    sitesReporting: reporting.length,
    sitesEmpty: sites.length - reporting.length,
    chemicals: sites.reduce((s, x) => s + x.chemicals, 0),
    activeChemicals: sites.reduce((s, x) => s + x.activeChemicals, 0),
    highHazard: sites.reduce((s, x) => s + x.highHazard, 0),
    criticalHazard: sites.reduce((s, x) => s + x.criticalHazard, 0),
    locations: sites.reduce((s, x) => s + x.locations, 0),
    locationsFailing: sites.reduce((s, x) => s + x.locationsFailing, 0),
    stockLines: sites.reduce((s, x) => s + x.stockLines, 0),
    lowStock: sites.reduce((s, x) => s + x.lowStock, 0),
    wasteLines: sites.reduce((s, x) => s + x.wasteLines, 0),
    sdsDocs: sites.reduce((s, x) => s + x.sdsDocs, 0),
    sdsExpired: sites.reduce((s, x) => s + x.sdsExpired, 0),
    sdsExpiring: sites.reduce((s, x) => s + x.sdsExpiring, 0),
    missingSds: sites.reduce((s, x) => s + x.missingSds, 0),
    sdsCoverage: pct(sites.reduce((s, x) => s + (x.chemicals ? Math.round((x.sdsCoverage / 100) * x.chemicals) : 0), 0), sites.reduce((s, x) => s + x.chemicals, 0)),
    storageScore: mean(reporting.flatMap(s => locScores.get(s.site) ?? [])),
    docScore: mean(reporting.flatMap(s => chemScores.get(s.site) ?? [])),
    score: mean(reporting.map(s => s.score)),
    alerts: sites.reduce((s, x) => s + x.alerts, 0),
    criticalAlerts: sites.reduce((s, x) => s + x.criticalAlerts, 0),
    leader: reporting[0] ?? null,
    laggard: reporting.length > 1 ? reporting[reporting.length - 1] : null,
    gap: reporting.length > 1 ? Math.max(...reporting.map(s => s.score)) - Math.min(...reporting.map(s => s.score)) : 0,
  };
  // leader / laggard must follow the ranking, not the SITE_CODES order
  const ranked = [...reporting].sort((a, b) => a.rank - b.rank);
  totals.leader = ranked[0] ?? null;
  totals.laggard = ranked.length > 1 ? ranked[ranked.length - 1] : null;

  const pillarSpreads: PillarSpread[] = PILLARS.map(p => {
    const field = PILLAR_FIELD[p.key];
    const values = sites.filter(s => s.hasData).map(s => ({ site: s.site, value: s[field] as number }));
    const sorted = [...values].sort((a, b) => b.value - a.value);
    return {
      key: p.key,
      label: p.label,
      average: mean(values.map(v => v.value)),
      best: sorted[0] ?? { site: '—', value: 0 },
      worst: sorted[sorted.length - 1] ?? { site: '—', value: 0 },
      gap: sorted.length ? sorted[0].value - sorted[sorted.length - 1].value : 0,
      sites: sites.map(s => ({ label: s.site, value: s.hasData ? (s[field] as number) : 0 })),
    };
  });

  const hazardDist = all<{ hazard_level: string; n: number }>(
    'SELECT hazard_level, COUNT(*) n FROM chemicals GROUP BY hazard_level'
  );

  return { sites, totals, pillarSpreads, hazardDist };
}
