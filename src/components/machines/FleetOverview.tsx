'use client';
import { useMemo } from 'react';
import { Icon } from '@/components/icons';
import { useLang } from '@/components/lang';
import { FAMILY_FR, STATUS_FR } from '@/lib/machines';
import { machineInsights } from '@/lib/machine-insights';

type Props = { items: any[]; complete: boolean; onGap: (gap: string) => void; onStatus: (status: string) => void; onFamily: (family: string) => void };
export default function FleetOverview({ items, complete, onGap, onStatus, onFamily }: Props) {
  const { t, tr } = useLang();
  const data = useMemo(() => machineInsights(items), [items]);
  const tiles = [
    { key: 'check_overdue', label: t('fleet.overdue'), value: data.overdue, icon: 'clock', color: 'text-rose-700', bg: 'bg-rose-50' },
    { key: 'check_soon', label: t('fleet.soon'), value: data.soon, icon: 'history', color: 'text-amber-700', bg: 'bg-amber-50' },
    { key: 'check_unplanned', label: t('fleet.unplanned'), value: data.unplanned, icon: 'clock', color: 'text-slate-700', bg: 'bg-slate-100' },
    { key: 'no_manual', label: t('fleet.noManual'), value: data.noManual, icon: 'book', color: 'text-orange-700', bg: 'bg-orange-50' },
    { key: 'no_fiche', label: t('fleet.noSheet'), value: data.noFiche, icon: 'file', color: 'text-blue-700', bg: 'bg-blue-50' },
    { key: 'unclassified', label: t('fleet.unclassified'), value: data.unclassified, icon: 'pin', color: 'text-violet-700', bg: 'bg-violet-50' },
  ];
  return <section aria-labelledby="fleet-overview-title" className="space-y-3">
    <div className="flex flex-wrap items-end justify-between gap-2"><div><p className="text-[11px] font-bold uppercase tracking-[0.16em] text-brand-700">{t('fleet.eyebrow')}</p><h3 id="fleet-overview-title" className="mt-1 text-lg font-bold text-slate-900">{t('fleet.title')}</h3></div><p className="text-xs text-slate-500">{complete ? t('fleet.scope', { n: data.total }) : t('fleet.incomplete')}</p></div>
    <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
      {tiles.map(tile => <button key={tile.key} type="button" disabled={!complete} onClick={() => onGap(tile.key)} className="group text-left rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-brand-300 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 disabled:opacity-60 disabled:cursor-not-allowed" aria-label={`${tile.label}: ${complete ? tile.value : '—'}`}>
        <span className={`inline-flex rounded-lg p-2 ${tile.bg} ${tile.color}`}><Icon name={tile.icon} className="h-4 w-4" /></span>
        <span className="mt-3 block text-2xl font-bold tabular-nums text-slate-900">{complete ? tile.value : '—'}</span><span className="mt-1 block text-xs font-medium text-slate-600">{tile.label}</span><span className="mt-2 block text-[11px] font-semibold text-brand-700">{t('fleet.view')} →</span>
      </button>)}
    </div>
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-center justify-between"><h4 className="font-bold text-sm text-slate-900">{t('fleet.status')}</h4><span className="text-xs text-slate-400">{t('fleet.clickFilter')}</span></div>
        <div className="mt-4 space-y-3">{complete && data.statuses.length ? data.statuses.map(([key, n]) => <button type="button" key={key} onClick={() => onStatus(key)} className="w-full text-left group"><span className="flex justify-between gap-3 text-xs"><span className="font-medium text-slate-700 group-hover:text-brand-700">{tr(STATUS_FR[key] ?? key)}</span><span className="tabular-nums font-bold text-slate-800">{n} <span className="font-normal text-slate-400">/ {data.total}</span></span></span><span className="mt-1.5 block h-1.5 rounded-full bg-slate-100"><span className="block h-full rounded-full bg-brand-500" style={{width: `${data.total ? n / data.total * 100 : 0}%`}} /></span></button>) : <p className="text-xs text-slate-500">{complete ? t('fleet.empty') : t('fleet.loading')}</p>}</div>
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-center justify-between"><h4 className="font-bold text-sm text-slate-900">{t('fleet.families')}</h4><span className="text-xs text-slate-400">{t('fleet.clickFilter')}</span></div>
        <div className="mt-4 space-y-3">{complete && data.families.length ? data.families.slice(0, 5).map(([key, n]) => <button type="button" key={key} onClick={() => onFamily(key)} className="w-full text-left group"><span className="flex justify-between gap-3 text-xs"><span className="font-medium text-slate-700 group-hover:text-brand-700">{tr(FAMILY_FR[key]?.label ?? key)}</span><span className="tabular-nums font-bold text-slate-800">{n} <span className="font-normal text-slate-400">/ {data.total}</span></span></span><span className="mt-1.5 block h-1.5 rounded-full bg-slate-100"><span className="block h-full rounded-full bg-indigo-400" style={{width: `${data.total ? n / data.total * 100 : 0}%`}} /></span></button>) : <p className="text-xs text-slate-500">{complete ? t('fleet.empty') : t('fleet.loading')}</p>}</div>
        {complete && data.families.length > 5 && <p className="mt-3 text-[11px] text-slate-400">{t('fleet.topFive')}</p>}
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-2 text-xs"><span className="font-semibold text-slate-600">{t('fleet.additional')} :</span><button type="button" disabled={!complete} onClick={() => onGap('fiche_review')} className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50">{t('fleet.reviewCount', { n: complete ? data.review : '—' })} →</button><button type="button" disabled={!complete} onClick={() => onGap('critical')} className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50">{t('fleet.criticalCount', { n: complete ? data.critical : '—' })} →</button></div>
    <p className="text-xs text-slate-500">{t('fleet.disclaimer')}</p>
  </section>;
}
