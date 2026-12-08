'use client';
import Link from 'next/link';
import { fetchOk } from '@/lib/fetcher';
import { useSite } from '@/lib/use-site';
import { useCallback, useEffect, useState } from 'react';
import { Icon } from '@/components/icons';
import { Badge, Button, Card, CardHeader, EmptyState, ErrorState, StatusPill } from '@/components/ui';
import { BarList, ColumnChart, DonutChart, ScoreMeter } from '@/components/charts';
import { cn, downloadText, formatDate, formatQty, relativeTime, toCsv } from '@/lib/utils';
import { SITE_META } from '@/lib/sites';
import { canViewCountry } from '@/lib/roles';
import { PILLARS } from '@/lib/benchmark-weights';
import type { Role } from '@/lib/types';
import { useLang } from '@/components/lang';

const HAZARD_COLORS: Record<string, string> = { critical: '#dc2626', high: '#ea580c', medium: '#d97706', low: '#16a34a' };
const PILLAR_COLORS = ['#1b67f1', '#0ea5b7', '#f59e0b', '#dc2626'];

/* ---------- payload shapes (mirrors src/lib/benchmark.ts) ---------- */
interface Scorecard {
  site: string; label: string; note: string; hasData: boolean;
  chemicals: number; activeChemicals: number; highHazard: number; criticalHazard: number; hazardShare: number;
  locations: number; locationsFailing: number; stockLines: number; lowStock: number; wasteLines: number;
  sdsDocs: number; sdsExpired: number; sdsExpiring: number; missingSds: number; sdsCoverage: number;
  storage: number; documentation: number; sds: number; alerts_score: number;
  score: number; status: 'compliant' | 'warning' | 'non_compliant' | 'no_data';
  alerts: number; criticalAlerts: number; rank: number;
}
interface PillarSpread {
  key: string; label: string; average: number; gap: number;
  best: { site: string; value: number }; worst: { site: string; value: number };
  sites: { label: string; value: number }[];
}
interface Benchmark { sites: Scorecard[]; totals: any; pillarSpreads: PillarSpread[]; hazardDist: { hazard_level: string; n: number }[] }
interface DashData {
  mode?: 'country' | 'site';
  kpis: Record<string, number>;
  hazardDist: { hazard_level: string; n: number }[];
  invByLocation: any[];
  lowStock: any[];
  sdsAttention: any[];
  recentAudit: any[];
  alerts: any[];
  compliance: any[];
  wasteLines: any[];
  benchmark?: Benchmark;
  machines?: {
    total: number; no_manual: number; fiche_draft: number; fiche_validated: number;
    unclassified: number; check_due: number; sites: string[];
    by_subsite: { name: string; n: number }[];
    gaps: { id: number; ref: string; name: string; why: string[] }[];
  };
}

export default function DashboardClient({ role = 'operator' }: { role?: string }) {
  const { t, lang } = useLang();
  const countryAccess = canViewCountry(role as Role);
  const [site, setSite] = useSite();
  const [view, setView] = useState<'country' | 'site'>(countryAccess ? 'country' : 'site');
  const [data, setData] = useState<DashData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  /* Un seul bouton pour deux familles. « Le tableau de bord sur deux parties » ne veut pas dire
   * « les deux en même temps » quand on pilote une ligne : le basculeur laisse l'opérateur avec la
   * seule moitié qui le concerne. Le choix est local à l'écran (ce n'est pas une préférence de
   * compte, c'est un filtre de travail du jour), et « les deux » reste la vue de départ pour que
   * personne ne croie que l'autre famille a disparu de la plateforme. */
  const [partie, setPartie] = useState<Partie>("all");
  const showChem = partie !== "machines";
  const showMach = partie !== "chemicals";

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    const url = view === 'country' ? '/api/dashboard?scope=country' : `/api/dashboard?site=${site}`;
    fetchOk(url)
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('Failed to load dashboard'))))
      .then(d => setData(d))
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [site, view]);

  useEffect(load, [load]);

  const openSite = (code: string) => { setSite(code); setView('site'); };

  const scopeLabel = view === 'country'
    ? 'LEONI Tunisia · all plants'
    : SITE_META[site]?.label ?? site;

  return (
    <div className="space-y-5">
      {/* Header + scope switch */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">
            {view === 'country' ? t('dash.h_country') : t('dash.h_plant')}
          </h2>
          <p className="text-[13px] text-slate-500 mt-0.5">
            {new Date().toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
            {' · '}{scopeLabel}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {countryAccess ? (
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              <button onClick={() => setView('country')}
                className={cn('px-3 h-8 rounded-[7px] text-[12px] font-bold transition-all',
                  view === 'country' ? 'bg-white text-brand-700 shadow-sm ring-1 ring-slate-200' : 'text-slate-500 hover:text-slate-700')}>
                <Icon name="chart" className="w-3.5 h-3.5 inline mr-1.5 -mt-0.5" />{t('dash.h_benchmark')}
              </button>
              <button onClick={() => setView('site')}
                className={cn('px-3 h-8 rounded-[7px] text-[12px] font-bold transition-all',
                  view === 'site' ? 'bg-white text-brand-700 shadow-sm ring-1 ring-slate-200' : 'text-slate-500 hover:text-slate-700')}>
                <Icon name="building" className="w-3.5 h-3.5 inline mr-1.5 -mt-0.5" />{t('dash.h_site_only', { site })}
              </button>
            </div>
          ) : null}
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 ring-1 ring-slate-200 no-print" role="group" aria-label={t('dash.toggle_aria')}>
            {PARTIES.map(([id, key]) => (
              <button key={id} onClick={() => setPartie(id)} aria-pressed={partie === id}
                className={cn('px-2.5 h-8 rounded-[7px] text-[12px] font-bold transition-all',
                  partie === id ? 'bg-white text-brand-700 shadow-sm ring-1 ring-slate-200' : 'text-slate-500 hover:text-slate-700')}>
                {t(key)}
              </button>
            ))}
          </div>
          <Link href="/chemicals?new=1"><Button size="sm" icon="plus">{t('dash.h_new')}</Button></Link>
          <Button variant="secondary" size="sm" icon="refresh" onClick={load} loading={loading && !!data}>{t('dash.h_refresh')}</Button>
        </div>
      </div>

      {error ? <ErrorState message={error} onRetry={load} /> : null}
      {!data && !error ? <DashboardSkeleton /> : null}

      {/*
       * Le tableau de bord a deux parties annoncées chacune par son bandeau : la chimie d'un côté
       * (produits, stock, FDS, stockage, déchets), le parc machines de l'autre. Les deux lisent le
       * même périmètre — la plante choisie ou le pays — pour que les chiffres se recoupent à l'œil.
       */}
      {showChem ? (
        <>
          <PartHeader k="dash.part_chemicals" sub="dash.part_chemicals_sub" />
          {data && view === 'country' && data.benchmark ? (
            <CountryView data={data} benchmark={data.benchmark} onOpenSite={openSite} />
          ) : data && view === 'site' ? (
            <PlantView data={data} />
          ) : null}
        </>
      ) : null}

      {showMach ? (
        <>
          <PartHeader k="dash.part_machines" sub="dash.part_machines_sub" />
          <MachinesPart machines={data?.machines} loading={!data} site={data?.mode === "site" ? site : null} />
        </>
      ) : null}
    </div>
  );
}

export type Partie = "all" | "chemicals" | "machines";

/** L'ordre d'affichage du basculeur : la vue complète d'abord, puis une famille par bouton. */
/* Les deux boutons de famille reprennent les libellés des bandeaux de partie : ce que le basculeur
 * annonce est exactement ce qu'il montre, sans seconde formulation à traduire et à faire dériver. */
const PARTIES: [Partie, string][] = [["all", "dash.part_all"], ["chemicals", "dash.part_chemicals"], ["machines", "dash.part_machines"]];

/** Un bandeau de partie : le titre dit ce qu'on regarde, la note dit ce que ça couvre. */
function PartHeader({ k, sub }: { k: string; sub: string }) {
  const { t } = useLang();
  return (
    <div className="flex flex-wrap items-end justify-between gap-2 pt-1 border-b border-slate-200 pb-2">
      <div>
        <h3 className="text-[15px] font-extrabold text-slate-900 tracking-tight">{t(k)}</h3>
        <p className="text-[11.5px] text-slate-500 mt-0.5">{t(sub)}</p>
      </div>
    </div>
  );
}

const GAP_KEYS: Record<string, string> = {
  manual: 'dash.m_gap_manual', no_fiche: 'dash.m_gap_no_fiche', draft: 'dash.m_gap_draft', rejected: 'dash.m_gap_draft',
  unclassified: 'dash.m_gap_unclassified', no_position: 'dash.m_gap_position', check_late: 'dash.m_gap_check', check_soon: 'dash.m_gap_check', check_unplanned: 'dash.m_gap_check',
};

/**
 * La seconde partie du tableau de bord : le parc, vu par ce qui manque. Les chiffres viennent de
 * `/api/dashboard`, calculés sur les mêmes lignes que le registre — pas d'un second comptage.
 */
function MachinesPart({ machines, loading, site }: { machines?: NonNullable<DashData['machines']>; loading?: boolean; site: string | null }) {
  const { t } = useLang();
  if (loading || !machines) return <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">{[0, 1, 2, 3, 4, 5].map(i => <div key={i} className="h-[86px] rounded-xl bg-slate-100/70 animate-pulse" />)}</div>;
  const m = machines;
  const register = (gap?: string) => {
    const p = new URLSearchParams(); if (site) p.set('site', site); if (gap) p.set('gap', gap);
    return `/machines${p.size ? `?${p}` : ''}`;
  };
  if (!m.total) {
    return (
      <Card>
        <EmptyState compact icon="settings" title={t('dash.m_none')} description={t('dash.m_none_sub')}
          action={<Link href="/machines"><Button size="sm" icon="plus">{t('m.new')}</Button></Link>} />
      </Card>
    );
  }
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">
        <KpiCard icon="settings" tone="brand" label={t('dash.m_machines')} value={m.total} sub={m.sites.length ? m.sites.join(' · ') : t('c.plant')} href={register()} />
        <KpiCard icon="book" tone={m.no_manual ? 'red' : 'green'} label={t('dash.m_no_manual')} value={m.no_manual} sub={t('dash.m_gap_manual')} href={register("no_manual")} />
        <KpiCard icon="file" tone={m.fiche_draft ? 'amber' : 'green'} label={t('dash.m_fiche_draft')} value={m.fiche_draft} sub={`${m.fiche_validated} ${t('dash.m_fiche_ok').toLowerCase()}`} href={register("fiche_draft")} />
        <KpiCard icon="pin" tone={m.unclassified ? 'amber' : 'green'} label={t('dash.m_unclassified')} value={m.unclassified} sub={t('dash.m_by_sub_sub')} href={register("unclassified")} />
        <KpiCard icon="clock" tone={m.check_due ? 'amber' : 'green'} label={t('dash.m_check_due')} value={m.check_due} sub={t('dash.m_gap_check')} href={register("check_due")} />
        <KpiCard icon="shield" tone="cyan" label={t('dash.m_fiche_ok')} value={m.fiche_validated} sub={`${Math.round((m.fiche_validated / Math.max(1, m.total)) * 100)} %`} href="/machines/fiches" />
      </div>
      <div className="grid lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader title={t('dash.m_by_sub')} subtitle={t('dash.m_by_sub_sub')}
            action={<Link href="/machines" className="text-[12px] font-bold text-brand-700 hover:underline">{t('dash.m_register')}</Link>} />
          {m.by_subsite.length ? (
            <BarList data={m.by_subsite.map(g => ({ label: g.name, value: g.n }))} />
          ) : <EmptyState compact icon="pin" title={t('m.areas_none')} description={t('m.areas_none_sub')} />}
        </Card>
        <Card>
          <CardHeader title={t('dash.m_gaps')} />
          {m.gaps.length ? (
            <ul className="divide-y divide-slate-100">
              {m.gaps.map(g => (
                <li key={g.id} className="py-2 flex items-start gap-2.5">
                  <Link href={`/machines/${g.id}`} className="font-mono text-[11.5px] font-bold text-brand-700 hover:underline shrink-0 pt-0.5">{g.ref}</Link>
                  <span className="min-w-0">
                    <Link href={`/machines/${g.id}`} className="block text-[12.5px] font-semibold text-slate-800 hover:underline truncate">{g.name}</Link>
                    <span className="block text-[11px] text-slate-500">{[...new Set(g.why.map(w => t(GAP_KEYS[w] ?? w)))].join(' · ')}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : <EmptyState compact icon="check" title={t('dash.m_clear')} />}
        </Card>
      </div>
    </div>
  );
}

/* =================================================================== */
/*  COUNTRY OVERVIEW + CROSS-SITE BENCHMARK                            */
/* =================================================================== */
function CountryView({ data, benchmark: b, onOpenSite }: {
  data: DashData; benchmark: Benchmark; onOpenSite: (code: string) => void;
}) {
  // les libellés viennent de la langue du compte, pas d'un choix de l'écran ; les totaux du
  // benchmark s'appellent `tot` ici — ils occupaient déjà le nom `t` du composant
  const { t, tr } = useLang();
  const tot = b.totals;
  const ranked = [...b.sites].sort((x, y) => (x.rank || 99) - (y.rank || 99) || x.site.localeCompare(y.site));
  const issues = countryIssues(b.sites);

  const exportCsv = () => {
    const head = ['Plant', 'Rank', 'HSEE score', 'Status', 'Chemicals', 'Active', 'High hazard', 'Critical hazard',
      'Locations', 'Locations failing', 'Stock lines', 'Low stock', 'Waste lines', 'SDS docs', 'SDS expired',
      'SDS expiring', 'SDS missing', 'SDS coverage %', 'Storage score', 'Register score', 'Alert pressure score',
      'Open alerts', 'Critical alerts'];
    downloadText(`hsee-benchmark-leoni-tunisia-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(head, ranked.map(r => [r.site, r.rank || '', r.score, r.status.replace('_', ' '), r.chemicals, r.activeChemicals,
        r.highHazard, r.criticalHazard, r.locations, r.locationsFailing, r.stockLines, r.lowStock, r.wasteLines,
        r.sdsDocs, r.sdsExpired, r.sdsExpiring, r.missingSds, r.sdsCoverage, r.storage, r.documentation,
        r.alerts_score, r.alerts, r.criticalAlerts])));
  };

  return (
    <div className="space-y-5">
      {/* country KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">
        <KpiCard icon="building" tone="brand" label={t("dash.k_plants")} value={`${tot.sitesReporting}/${tot.sites}`}
          sub={tot.sitesEmpty ? `${tot.sitesEmpty} without a register` : 'full country coverage'} href="/sites" />
        <KpiCard icon="flask" tone="brand" label={t("dash.k_scope")} value={tot.chemicals}
          sub={`${tot.activeChemicals} active · ${tot.locations} stores`} href="/chemicals" />
        <KpiCard icon="hazard" tone="red" label={t("dash.k_highhazard_products")} value={tot.highHazard}
          sub={`${tot.criticalHazard} critical · ${tot.stockLines} stock lines`} href="/chemicals?hazard=critical" />
        <KpiCard icon="book" tone={tot.missingSds + tot.sdsExpired ? 'red' : 'amber'} label={t("dash.k_sds_coverage")} value={`${tot.sdsCoverage}%`}
          sub={`${tot.missingSds} missing · ${tot.sdsExpired} expired · ${tot.sdsExpiring} expiring`} href="/sds" />
        <KpiCard icon="shield" tone={tot.score >= 85 ? 'green' : 'amber'} label={t("dash.k_country_score")} value={`${tot.score}%`}
          sub={tot.leader ? `best ${tot.leader.site} ${tot.leader.score}% · gap ${tot.gap} pts` : 'no data yet'} href="/compliance" />
        <KpiCard icon="alert" tone={tot.criticalAlerts ? 'red' : 'amber'} label={t("dash.k_alerts")} value={tot.alerts}
          sub={`${tot.criticalAlerts} critical · ${tot.lowStock} low stock · ${tot.wasteLines} waste drums`} href="/inventory?status=waste" />
      </div>

      {tot.sitesEmpty ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-[12.5px] text-amber-800">
          <Icon name="alert" className="w-4 h-4" />
          <span className="font-semibold">{tot.sitesEmpty} plant(s) have no register yet</span>
          <span className="text-amber-700">— they are excluded from the ranking until their green-chemical workbook is imported.</span>
          <Link href="/chemicals" className="ml-auto font-bold text-amber-900 underline decoration-amber-400 hover:no-underline">Import Excel →</Link>
        </div>
      ) : null}

      {/* benchmark table */}
      <Card padded={false} className="overflow-hidden">
        <div className="px-5 pt-5">
          <CardHeader
            title={t("dash.c_benchmark")}
            subtitle={`Ranked on 4 weighted pillars — storage ${PILLARS[0].weight * 100}% · register ${PILLARS[1].weight * 100}% · SDS ${PILLARS[2].weight * 100}% · alert pressure ${PILLARS[3].weight * 100}%`}
            action={
              <div className="flex items-center gap-2">
                <Button size="sm" variant="secondary" icon="download" onClick={exportCsv}>Export CSV</Button>
                <Link href="/reports" className="text-[12px] font-bold text-brand-700 hover:underline">Full report →</Link>
              </div>
            }
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead className="bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wide">
              <tr>
                <th scope="col" className="text-left font-bold px-5 py-2.5 w-10">#</th>
                <th scope="col" className="text-left font-bold px-3 py-2.5">Plant</th>
                <th scope="col" className="text-left font-bold px-3 py-2.5 min-w-[150px]">HSEE score</th>
                <th scope="col" className="text-right font-bold px-3 py-2.5">Register</th>
                <th scope="col" className="text-right font-bold px-3 py-2.5 hidden sm:table-cell">High hazard</th>
                <th scope="col" className="text-left font-bold px-3 py-2.5 min-w-[120px]">{t("dash.k_sds_coverage")}</th>
                <th scope="col" className="text-left font-bold px-3 py-2.5 min-w-[120px] hidden md:table-cell">Storage</th>
                <th scope="col" className="text-right font-bold px-3 py-2.5 hidden lg:table-cell">Waste</th>
                <th scope="col" className="text-right font-bold px-3 py-2.5">Alerts</th>
                <th scope="col" className="px-5 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ranked.map(s => (
                <tr key={s.site} onClick={() => onOpenSite(s.site)}
                  className="group hover:bg-brand-50/40 cursor-pointer transition-colors" tabIndex={0} role="link" onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}>
                  <td className="px-5 py-3">
                    <span className={cn('inline-flex w-6 h-6 rounded-lg items-center justify-center text-[11px] font-extrabold tabular',
                      s.rank === 1 ? 'bg-amber-100 text-amber-700' : s.rank === 2 ? 'bg-slate-200 text-slate-600' :
                      s.rank === 3 ? 'bg-orange-100 text-orange-700' : 'bg-slate-100 text-slate-400')}>
                      {s.rank || '—'}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <div className="font-bold text-slate-900 group-hover:text-brand-700">{s.site}</div>
                    <div className="text-[11px] text-slate-400 max-w-[190px] truncate">{s.label.replace(`${s.site} — `, '') || s.note || 'LEONI Tunisia'}</div>
                  </td>
                  <td className="px-3 py-3">
                    {s.hasData
                      ? <div className="flex items-center gap-2"><ScoreMeter value={s.score} className="w-24" /><StatusPill status={s.status} /></div>
                      : <Badge color="slate">{tr("Aucun registre pour l’instant")}</Badge>}
                  </td>
                  <td className="px-3 py-3 text-right tabular">
                    <div className="font-bold text-slate-800">{s.chemicals}</div>
                    <div className="text-[10.5px] text-slate-400">{s.stockLines} stock lines</div>
                  </td>
                  <td className="px-3 py-3 text-right tabular hidden sm:table-cell">
                    <span className={cn('font-bold', s.hazardShare > 35 ? 'text-red-600' : s.hazardShare > 20 ? 'text-amber-600' : 'text-slate-600')}>{s.highHazard}</span>
                    <div className="text-[10.5px] text-slate-400">{s.hazardShare}% of register</div>
                  </td>
                  <td className="px-3 py-3">
                    {s.hasData ? (
                      <>
                        <div className="flex items-baseline gap-1.5">
                          <span className={cn('font-extrabold tabular', s.sdsCoverage >= 95 ? 'text-emerald-600' : s.sdsCoverage >= 80 ? 'text-amber-600' : 'text-red-600')}>{s.sdsCoverage}%</span>
                          <span className="text-[10.5px] text-slate-400">valid SDS</span>
                        </div>
                        <div className="text-[10.5px] text-slate-400">{s.missingSds} missing · {s.sdsExpired} expired · {s.sdsExpiring} expiring</div>
                      </>
                    ) : <span className="text-slate-300">—</span>}
                  </td>
                  <td className="px-3 py-3 hidden md:table-cell">
                    {s.hasData ? (
                      <>
                        <div className="flex items-baseline gap-1.5">
                          <span className="font-extrabold text-slate-700 tabular">{s.storage}%</span>
                          <span className="text-[10.5px] text-slate-400">{s.locations} stores</span>
                        </div>
                        <div className={cn('text-[10.5px]', s.locationsFailing ? 'text-red-600 font-semibold' : 'text-slate-400')}>
                          {s.locationsFailing ? `${s.locationsFailing} failing compliance` : 'all compliant'}
                        </div>
                      </>
                    ) : <span className="text-slate-300">—</span>}
                  </td>
                  <td className="px-3 py-3 text-right tabular hidden lg:table-cell">
                    <span className="font-bold text-slate-700">{s.wasteLines}</span>
                    <div className="text-[10.5px] text-slate-400">{s.lowStock} low stock</div>
                  </td>
                  <td className="px-3 py-3 text-right tabular">
                    <span className={cn('font-extrabold', s.criticalAlerts ? 'text-red-600' : s.alerts ? 'text-amber-600' : 'text-emerald-600')}>{s.alerts}</span>
                    {s.criticalAlerts ? <div className="text-[10.5px] text-red-500 font-semibold">{s.criticalAlerts} critical</div> : null}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <Icon name="arrowRight" className="w-4 h-4 text-slate-300 group-hover:text-brand-600 group-hover:translate-x-0.5 transition-all inline" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="px-5 py-2.5 border-t border-slate-100 bg-slate-50/60 text-[11.5px] text-slate-500 flex flex-wrap gap-x-4 gap-y-1">
          <span><b className="text-slate-700">{tot.leader?.site ?? '—'}</b> leads at {tot.leader?.score ?? 0}%</span>
          {tot.laggard ? <span><b className="text-slate-700">{tot.laggard.site}</b> trails at {tot.laggard.score}% — spread {tot.gap} points</span> : null}
          <span className="ml-auto">{tr("Cliquez sur une ligne pour ouvrir le tableau de bord de ce site.")}</span>
        </div>
      </Card>

      {/* pillar-by-pillar comparison */}
      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {b.pillarSpreads.map((p, i) => (
          <Card key={p.key}>
            <CardHeader title={p.label} subtitle={`Country average ${p.average}% · spread ${p.gap} pts`} />
            <ColumnChart height={128} unit="%" data={p.sites.map((s, j) => ({
              ...s,
              color: s.label === p.best.site ? 'linear-gradient(180deg,#34d399,#059669)'
                : s.label === p.worst.site && p.gap > 0 ? 'linear-gradient(180deg,#fca5a5,#dc2626)'
                : PILLAR_COLORS[i % PILLAR_COLORS.length] + 'cc',
            }))} />
            <div className="mt-3 flex items-center justify-between text-[11px]">
              <span className="text-emerald-700 font-semibold">Best <b>{p.best.site}</b> {p.best.value}%</span>
              <span className="text-red-600 font-semibold">Worst <b>{p.worst.site}</b> {p.worst.value}%</span>
            </div>
          </Card>
        ))}
      </div>

      {/* ranking + register + hazard mix */}
      <div className="grid lg:grid-cols-3 gap-4">
        <Card>
          <CardHeader title={t("dash.c_ranking")} subtitle={t("dash.s_score")} />
          <BarList data={ranked.filter(s => s.hasData).map(s => ({
            label: s.site, value: s.score, sub: `${s.chemicals} chem · ${s.alerts} alerts`,
            color: s.score >= 85 ? 'linear-gradient(90deg,#34d399,#059669)'
              : s.score >= 70 ? 'linear-gradient(90deg,#fbbf24,#d97706)' : 'linear-gradient(90deg,#f87171,#dc2626)',
          }))} max={100} unit="%" />
        </Card>

        <Card>
          <CardHeader title={t("dash.c_register")} subtitle={t("dash.s_register")}
            action={<Link href="/chemicals" className="text-[12px] font-bold text-brand-700 hover:underline">Register →</Link>} />
          <BarList data={ranked.map(s => ({
            label: s.site, value: s.chemicals, sub: s.hasData ? `${s.highHazard} high/critical · ${s.stockLines} lines` : 'no register',
            color: s.hasData ? undefined : '#e2e8f0',
          }))} />
          <div className="mt-4 pt-3 border-t border-slate-100 grid grid-cols-3 gap-2 text-center">
            {[
              { l: 'Stock lines', v: tot.stockLines },
              { l: 'Low stock', v: tot.lowStock },
              { l: 'Waste drums', v: tot.wasteLines },
            ].map(x => (
              <div key={x.l}>
                <div className="text-[15px] font-extrabold text-slate-900 tabular">{x.v}</div>
                <div className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">{x.l}</div>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader title={t("dash.c_hazard_country")} subtitle={t("dash.s_hazard_country")} />
          <div className="flex justify-center py-1">
            <DonutChart
              centerLabel={t("dash.center_chemicals")}
              data={(['critical', 'high', 'medium', 'low'] as const).map(lvl => ({
                label: lvl[0].toUpperCase() + lvl.slice(1),
                value: b.hazardDist.find(h => h.hazard_level === lvl)?.n ?? 0,
                color: HAZARD_COLORS[lvl],
              })).filter(d => d.value > 0)}
            />
          </div>
        </Card>
      </div>

      {/* priorities + alerts */}
      <div className="grid lg:grid-cols-2 gap-4">
        <Card padded={false}>
          <div className="px-5 pt-5"><CardHeader title={t("dash.c_priorities")} subtitle={t("dash.s_priorities")} /></div>
          {issues.length ? (
            <ul className="divide-y divide-slate-100 max-h-[330px] overflow-y-auto">
              {issues.map((it, i) => (
                <li key={i} className="flex items-center gap-3 px-5 py-2.5">
                  <Badge color={it.sev === 'high' ? 'red' : 'amber'}>{it.sev}</Badge>
                  <span className="text-[12.5px] text-slate-700 grow min-w-0"><b className="text-slate-900">{it.site}</b> — {it.text}</span>
                  <button onClick={() => onOpenSite(it.site)} className="text-[11.5px] font-bold text-brand-700 hover:underline shrink-0">Open</button>
                </li>
              ))}
            </ul>
          ) : <EmptyState compact icon="check" title={t("dash.c_no_gaps")} description="Every reporting plant is above the country thresholds." />}
        </Card>

        <AlertsCard alerts={data.alerts} showSite />
      </div>

      {/* cross-plant document & stock actions */}
      <div className="grid lg:grid-cols-2 gap-4">
        <SdsTable rows={data.sdsAttention} showSite />
        <StockTable rows={data.lowStock} showSite />
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2" padded={false}>
          <div className="px-5 pt-5"><CardHeader title={t("dash.c_activity_country")} subtitle={t("dash.s_audit_country")} action={<Link href="/audit" className="text-[12px] font-bold text-brand-700 hover:underline">{t("dash.l_trail")}</Link>} /></div>
          <AuditList rows={data.recentAudit} />
        </Card>

        <Card padded={false}>
          <div className="px-5 pt-5"><CardHeader title={t("dash.c_waste_country")} subtitle={t("dash.s_waste_country")} /></div>
          {data.wasteLines.length ? (
            <ul className="divide-y divide-slate-100 max-h-[320px] overflow-y-auto">
              {data.wasteLines.map((w: any) => (
                <li key={w.id} className="px-5 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-semibold text-slate-800 truncate">{w.name_en}</span>
                    <Badge color="cyan">{formatQty(w.quantity)} {w.unit}</Badge>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    <b className="text-slate-500">{w.site}</b> · {w.location_code}{w.batch_no ? ` · ${w.batch_no}` : ''}
                  </div>
                </li>
              ))}
            </ul>
          ) : <EmptyState compact icon="trashWaste" title={t("dash.c_no_waste")} description="Waste drums appear here once marked for disposal." />}
        </Card>
      </div>
    </div>
  );
}

/** Convert scorecards into an actionable, ordered gap list */
function countryIssues(sites: Scorecard[]): { site: string; text: string; sev: 'high' | 'medium' }[] {
  const out: { site: string; text: string; sev: 'high' | 'medium'; weight: number }[] = [];
  for (const s of sites) {
    if (!s.hasData) {
      out.push({ site: s.site, text: 'No chemical register imported — plant cannot be audited remotely', sev: 'medium', weight: 4 });
      continue;
    }
    if (s.criticalAlerts) out.push({ site: s.site, text: `${s.criticalAlerts} critical alert(s) open — SDS or expired batches`, sev: 'high', weight: 30 + s.criticalAlerts * 10 });
    if (s.sdsExpired) out.push({ site: s.site, text: `${s.sdsExpired} expired SDS — renewal overdue`, sev: 'high', weight: 20 + s.sdsExpired * 6 });
    if (s.missingSds) out.push({ site: s.site, text: `${s.missingSds} chemical(s) without any SDS on file`, sev: 'high', weight: 18 + s.missingSds * 6 });
    if (s.locationsFailing) out.push({ site: s.site, text: `${s.locationsFailing} storage area(s) failing compliance checks`, sev: 'high', weight: 16 + s.locationsFailing * 5 });
    if (s.sdsCoverage < 90) out.push({ site: s.site, text: `SDS coverage at ${s.sdsCoverage}% — below the 90% country target`, sev: 'medium', weight: 12 });
    if (s.lowStock > 2) out.push({ site: s.site, text: `${s.lowStock} stock lines at or below minimum`, sev: 'medium', weight: 8 + s.lowStock });
    if (s.hazardShare > 35) out.push({ site: s.site, text: `${s.hazardShare}% of the register is high or critical hazard`, sev: 'medium', weight: 7 });
    if (s.wasteLines > 2) out.push({ site: s.site, text: `${s.wasteLines} waste drums awaiting licensed disposal`, sev: 'medium', weight: 5 + s.wasteLines });
  }
  return out.sort((a, b) => b.weight - a.weight).slice(0, 12)
    .map(({ site, text, sev }) => ({ site, text, sev }));
}

/* =================================================================== */
/*  PLANT (single-site) DASHBOARD                                      */
/* =================================================================== */
function PlantView({ data }: { data: DashData }) {
  // les libellés viennent de la langue du compte, pas d'un choix de l'écran
  const { t } = useLang();
  const k = data.kpis;
  return (
    <div className="space-y-5">
      <AlertsCard alerts={data.alerts} />

      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">
        <KpiCard icon="flask" tone="brand" label={t("dash.k_chemicals")} value={k.chemicals} sub={`${k.activeChemicals} active`} href="/chemicals" />
        <KpiCard icon="hazard" tone="red" label={t("dash.k_highhazard")} value={k.highHazard} sub={t("dash.b_high")} href="/chemicals?hazard=critical" />
        <KpiCard icon="book" tone={k.sdsExpired ? 'red' : 'amber'} label={t("dash.k_sds_attention")} value={k.sdsExpired + k.sdsExpiring + k.chemicalsMissingSds} sub={`${k.sdsExpired} expired · ${k.sdsExpiring} expiring · ${k.chemicalsMissingSds} missing`} href="/sds" />
        <KpiCard icon="shield" tone={k.avgCompliance >= 90 ? 'green' : 'amber'} label={t("dash.c_compliance")} value={`${k.avgCompliance}%`} sub={`${k.locationsNonCompliant} location(s) failing`} href="/compliance" />
        <KpiCard icon="box" tone={k.lowStock ? 'amber' : 'green'} label={t("dash.k_lowstock")} value={k.lowStock} sub={t("dash.b_lowstock")} href="/inventory?status=low" />
        <KpiCard icon="trashWaste" tone="cyan" label={t("dash.k_waste")} value={k.wasteLines} sub={t("dash.b_waste")} href="/inventory?status=waste" />
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <Card>
          <CardHeader title={t("dash.c_hazard_mix")} subtitle={t("dash.s_hazard_site")} />
          <div className="flex justify-center py-1">
            <DonutChart
              centerLabel={t("dash.center_chemicals")}
              data={[
                { label: 'Critical', value: data.hazardDist.find(h => h.hazard_level === 'critical')?.n ?? 0, color: HAZARD_COLORS.critical },
                { label: 'High', value: data.hazardDist.find(h => h.hazard_level === 'high')?.n ?? 0, color: HAZARD_COLORS.high },
                { label: 'Medium', value: data.hazardDist.find(h => h.hazard_level === 'medium')?.n ?? 0, color: HAZARD_COLORS.medium },
                { label: 'Low', value: data.hazardDist.find(h => h.hazard_level === 'low')?.n ?? 0, color: HAZARD_COLORS.low },
              ].filter(d => d.value > 0)}
            />
          </div>
        </Card>

        <Card>
          <CardHeader title={t("dash.c_stock_loc")} subtitle={t("dash.s_stock_loc")}
            action={<Link href="/inventory" className="text-[12px] font-bold text-brand-700 hover:underline">{t("dash.l_open")}</Link>} />
          <BarList data={data.invByLocation.filter(l => l.lines > 0).map(l => ({ label: `${l.code} — ${l.name}`, value: l.lines, sub: l.category }))} />
        </Card>

        <Card>
          <CardHeader title={t("dash.c_compliance")} subtitle={t("dash.s_compliance")}
            action={<Link href="/compliance" className="text-[12px] font-bold text-brand-700 hover:underline">{t("dash.l_details")}</Link>} />
          <div className="space-y-3.5">
            {data.compliance.map(c => (
              <div key={c.code}>
                <div className="flex items-baseline justify-between mb-1 gap-2">
                  <span className="text-[12.5px] font-semibold text-slate-700 truncate">{c.code} <span className="text-slate-400 font-normal">· {c.chemicals} chem</span></span>
                  <StatusPill status={c.status} />
                </div>
                <ScoreMeter value={c.score} />
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <SdsTable rows={data.sdsAttention} />
        <StockTable rows={data.lowStock} />
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2" padded={false}>
          <div className="px-5 pt-5"><CardHeader title={t("dash.c_activity")} subtitle={t("dash.s_audit_site")} action={<Link href="/audit" className="text-[12px] font-bold text-brand-700 hover:underline">{t("dash.l_trail")}</Link>} /></div>
          <AuditList rows={data.recentAudit} />
        </Card>

        <Card padded={false}>
          <div className="px-5 pt-5"><CardHeader title={t("dash.c_waste_queue")} subtitle={t("dash.s_waste_site")} /></div>
          {data.wasteLines.length ? (
            <ul className="divide-y divide-slate-100 max-h-[320px] overflow-y-auto">
              {data.wasteLines.map((w: any) => (
                <li key={w.id} className="px-5 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-semibold text-slate-800 truncate">{w.name_en}</span>
                    <Badge color="cyan">{formatQty(w.quantity)} {w.unit}</Badge>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">{w.location_code}{w.batch_no ? ` · ${w.batch_no}` : ''}{w.notes ? ` · ${w.notes}` : ''}</div>
                </li>
              ))}
            </ul>
          ) : <EmptyState compact icon="trashWaste" title={t("dash.c_no_waste")} description="Waste drums appear here once marked for disposal." />}
        </Card>
      </div>
    </div>
  );
}

/* =================================================================== */
/*  SHARED PIECES                                                      */
/* =================================================================== */
function AlertsCard({ alerts, showSite }: { alerts: any[]; showSite?: boolean }) {
  // les libellés viennent de la langue du compte, pas d'un choix de l'écran
  const { t } = useLang();
  const critical = alerts.filter(a => a.severity === 'critical');
  if (!alerts.length) {
    return (
      <Card>
        <EmptyState compact icon="check" title={t("dash.c_no_alerts")} description="Every plant is clear of critical and high-severity alerts right now." />
      </Card>
    );
  }
  return (
    <Card padded={false} className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 sm:px-5 py-3 bg-gradient-to-r from-red-50 via-amber-50 to-white border-b border-slate-100">
        <span className={cn('w-8 h-8 rounded-lg flex items-center justify-center shrink-0', critical.length ? 'bg-red-100 text-red-600' : 'bg-amber-100 text-amber-600')}>
          <Icon name="alert" className="w-[18px] h-[18px]" />
        </span>
        <div className="grow min-w-0">
          <p className="text-[13.5px] font-bold text-slate-900">
            {alerts.length} open HSEE alert{alerts.length > 1 ? 's' : ''}
            {critical.length ? <span className="text-red-600"> · {critical.length} critical</span> : null}
          </p>
          <p className="text-[12px] text-slate-500 truncate">{alerts.slice(0, 3).map(a => a.title).join('  ·  ')}</p>
        </div>
        <div className="flex gap-2">
          <Link href="/sds"><Button size="sm" variant="secondary">Review SDS</Button></Link>
          <Link href="/compliance"><Button size="sm" variant="secondary">Compliance</Button></Link>
        </div>
      </div>
      <ul className="divide-y divide-slate-100 max-h-52 overflow-y-auto">
        {alerts.slice(0, 8).map((a, i) => (
          <li key={i}>
            <Link href={a.href} className="flex items-center gap-3 px-4 sm:px-5 py-2.5 hover:bg-slate-50 transition-colors">
              <Badge color={a.severity === 'critical' ? 'red' : a.severity === 'high' ? 'orange' : 'amber'}>{a.severity}</Badge>
              {showSite ? <Badge color="slate">{a.site}</Badge> : null}
              <span className="text-[12.5px] font-semibold text-slate-700 truncate">{a.title}</span>
              <span className="text-[11.5px] text-slate-400 truncate hidden sm:block grow">{a.detail}</span>
              <Icon name="chevronRight" className="w-4 h-4 text-slate-300 shrink-0" />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function AuditList({ rows }: { rows: any[] }) {
  // les libellés viennent de la langue du compte, pas d'un choix de l'écran
  const { t } = useLang();
  return (
    <ul className="divide-y divide-slate-100 max-h-[320px] overflow-y-auto">
      {rows.length ? rows.map((a: any) => (
        <li key={a.id} className="flex items-start gap-3 px-5 py-3">
          <span className={cn('w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5',
            a.action.includes('delete') ? 'bg-red-50 text-red-600' :
            a.action.includes('create') || a.action.includes('upload') || a.action.includes('generate') ? 'bg-emerald-50 text-emerald-600' :
            a.action.includes('login') ? 'bg-blue-50 text-blue-600' : 'bg-slate-100 text-slate-500')}>
            <Icon name={a.action.includes('delete') ? 'trash' : a.action.includes('upload') ? 'upload' : a.action.includes('login') ? 'lock' : a.action.includes('generate') ? 'file' : 'edit'} className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0 grow">
            <p className="text-[12.5px] text-slate-700"><b className="text-slate-900">{a.user_name}</b> {verb(a.action)} <span className="font-semibold">{a.entity_label || a.entity_type}</span></p>
            <p className="text-[11px] text-slate-400">{a.entity_type} · {relativeTime(a.created_at)}</p>
          </div>
          <Badge color="slate" className="shrink-0">{a.action}</Badge>
        </li>
      )) : <EmptyState compact icon="history" title={t("dash.c_no_activity")} />}
    </ul>
  );
}

function SdsTable({ rows, showSite }: { rows: any[]; showSite?: boolean }) {
  // les libellés viennent de la langue du compte, pas d'un choix de l'écran
  const { t } = useLang();
  return (
    <Card padded={false}>
      <div className="px-5 pt-5">
        <CardHeader
          title={showSite ? 'SDS renewals across plants' : 'SDS expiring soon'}
          subtitle={showSite ? 'Documents expiring within 60 days, worst first' : 'Documents requiring renewal within 60 days'}
          action={<Link href="/sds" className="text-[12px] font-bold text-brand-700 hover:underline">Library →</Link>}
        />
      </div>
      {rows.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead className="bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wide">
              <tr>
                <th scope="col" className="text-left font-bold px-5 py-2">Chemical</th>
                {showSite ? <th scope="col" className="text-left font-bold px-3 py-2">Plant</th> : null}
                <th scope="col" className="text-left font-bold px-3 py-2">Expiry</th>
                <th scope="col" className="text-left font-bold px-3 py-2">Status</th>
                <th scope="col" className="px-5 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r: any) => (
                <tr key={r.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-2.5">
                    <Link href={`/chemicals/${r.chemical_id}`} className="font-semibold text-slate-800 hover:text-brand-700">{r.name_en}</Link>
                    <div className="text-[11px] text-slate-400">{r.ref}</div>
                  </td>
                  {showSite ? <td className="px-3 py-2.5"><Badge color="slate">{r.site}</Badge></td> : null}
                  <td className="px-3 py-2.5 tabular text-slate-600">{formatDate(r.expiry_date)}
                    <div className={cn('text-[11px] font-semibold', r.days < 0 ? 'text-red-600' : 'text-amber-600')}>
                      {r.days < 0 ? `${Math.abs(r.days)}d overdue` : `${r.days}d left`}
                    </div>
                  </td>
                  <td className="px-3 py-2.5"><StatusPill status={r.status} /></td>
                  <td className="px-5 py-2.5 text-right"><Link href="/sds" className="text-brand-600 hover:text-brand-800 font-bold text-[12px]">Renew</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState compact icon="check"
          title={t("dash.c_no_renewals")}
          description={showSite ? 'Every plant’s documents are valid for more than 60 days.' : 'All documents on file are valid for more than 60 days.'} />
      )}
    </Card>
  );
}

function StockTable({ rows, showSite }: { rows: any[]; showSite?: boolean }) {
  // les libellés viennent de la langue du compte, pas d'un choix de l'écran
  const { t } = useLang();
  return (
    <Card padded={false}>
      <div className="px-5 pt-5">
        <CardHeader
          title={showSite ? 'Reorder needed across plants' : 'Reorder needed'}
          subtitle={t("dash.s_lowstock")}
          action={<Link href="/inventory?status=low" className="text-[12px] font-bold text-brand-700 hover:underline">Stock →</Link>}
        />
      </div>
      {rows.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead className="bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wide">
              <tr>
                <th scope="col" className="text-left font-bold px-5 py-2">Chemical</th>
                {showSite ? <th scope="col" className="text-left font-bold px-3 py-2">Plant</th> : null}
                <th scope="col" className="text-left font-bold px-3 py-2">On hand</th>
                <th scope="col" className="text-left font-bold px-5 py-2">Minimum · Location</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r: any) => (
                <tr key={r.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-2.5">
                    <div className="font-semibold text-slate-800 max-w-[200px] truncate">{r.name_en}</div>
                    <div className="text-[11px] text-slate-400 font-normal">{r.ref}</div>
                  </td>
                  {showSite ? <td className="px-3 py-2.5"><Badge color="slate">{r.site}</Badge></td> : null}
                  <td className="px-3 py-2.5 font-bold text-red-600 tabular">{formatQty(r.quantity)} {r.unit}</td>
                  <td className="px-5 py-2.5 text-slate-500 tabular">
                    {formatQty(r.min_level)} {r.unit}
                    <div className="mt-0.5"><Badge color="slate">{r.location_code}</Badge></div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState compact icon="check" title={t("dash.c_stock_ok")}
          description={showSite ? 'No plant has an inventory line below its minimum level.' : 'No inventory line is below its minimum level.'} />
      )}
    </Card>
  );
}

function verb(action: string): string {
  if (action === 'create') return 'created';
  if (action === 'update') return 'updated';
  if (action === 'delete') return 'deleted';
  if (action === 'upload') return 'uploaded SDS for';
  if (action === 'download') return 'downloaded';
  if (action === 'login') return 'signed in from';
  if (action === 'logout') return 'signed out';
  if (action === 'generate') return 'generated safety sheet for';
  if (action.startsWith('movement.')) return `recorded ${action.split('.')[1]} for`;
  return action;
}

function KpiCard({ icon, label, value, sub, href, tone }: { icon: string; label: string; value: number | string; sub: string; href: string; tone: 'brand' | 'red' | 'amber' | 'green' | 'cyan' }) {
  const tones = {
    brand: 'bg-brand-50 text-brand-600 ring-brand-100',
    red: 'bg-red-50 text-red-600 ring-red-100',
    amber: 'bg-amber-50 text-amber-600 ring-amber-100',
    green: 'bg-emerald-50 text-emerald-600 ring-emerald-100',
    cyan: 'bg-cyan-50 text-cyan-600 ring-cyan-100',
  }[tone];
  return (
    <Link href={href} className="group bg-white rounded-xl border border-slate-200/80 shadow-card p-4 flex flex-col justify-between hover:shadow-pop hover:border-brand-300/70 hover:-translate-y-0.5 transition-all">
      <div className="flex items-start justify-between">
        <span className={cn('w-9 h-9 rounded-lg ring-1 flex items-center justify-center', tones)}>
          <Icon name={icon} className="w-[18px] h-[18px]" />
        </span>
        <Icon name="arrowRight" className="w-4 h-4 text-slate-300 group-hover:text-brand-500 group-hover:translate-x-0.5 transition-all" />
      </div>
      <div className="mt-3">
        <div className="text-2xl font-extrabold text-slate-900 tabular leading-none">{value}</div>
        <div className="text-[12.5px] font-bold text-slate-600 mt-1.5">{label}</div>
        <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">{sub}</div>
      </div>
    </Link>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="skeleton h-9 w-9 rounded-lg" />
            <div className="skeleton h-7 w-16" />
            <div className="skeleton h-3.5 w-24" />
          </div>
        ))}
      </div>
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
        <div className="skeleton h-4 w-48" />
        {Array.from({ length: 6 }).map((_, i) => <div key={i} className="skeleton h-9 w-full" />)}
      </div>
      <div className="grid lg:grid-cols-3 gap-4">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="skeleton h-4 w-40" />
            <div className="skeleton h-40 w-full rounded-lg" />
          </div>
        ))}
      </div>
    </div>
  );
}
