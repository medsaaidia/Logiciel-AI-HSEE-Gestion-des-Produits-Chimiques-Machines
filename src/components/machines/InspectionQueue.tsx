'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Icon } from '@/components/icons';
import { useLang } from '@/components/lang';
import { inspectionQueue, type CheckState } from '@/lib/machine-insights';
import { STATUS_FR } from '@/lib/machines';

type QueueState = Exclude<CheckState, 'planned'>;
const STATES: QueueState[] = ['overdue', 'soon', 'unplanned'];
const LABELS: Record<QueueState, string> = { overdue: 'fleet.overdue', soon: 'fleet.soon', unplanned: 'fleet.unplanned' };
const FILTERS: Record<QueueState, string> = { overdue: 'check_overdue', soon: 'check_soon', unplanned: 'check_unplanned' };
export default function InspectionQueue({ items, complete, onGap }: { items: any[]; complete: boolean; onGap: (gap: string) => void }) {
  const { t, tr, lang } = useLang();
  const [state, setState] = useState<QueueState>('overdue');
  const queues = useMemo(() => ({ overdue: inspectionQueue(items, 'overdue'), soon: inspectionQueue(items, 'soon'), unplanned: inspectionQueue(items, 'unplanned') }), [items]);
  const rows = queues[state];
  return <section aria-labelledby="inspection-queue-title" className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
    <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-wrap justify-between items-start gap-3"><div><p className="text-[11px] font-bold uppercase tracking-[0.16em] text-brand-700">{t('queue.eyebrow')}</p><h3 id="inspection-queue-title" className="mt-1 text-base font-bold text-slate-900">{t('queue.title')}</h3><p className="mt-1 text-xs text-slate-500">{t('queue.description')}</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-[11px] font-semibold text-slate-600">{t('queue.readonly')}</span></div>
    <div className="p-4 sm:px-5 sm:pt-4"><div className="flex flex-wrap gap-2" aria-label={t('queue.selector')}>
      {STATES.map(key => <button key={key} type="button" disabled={!complete} onClick={() => setState(key)} aria-pressed={state === key} className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 disabled:opacity-50 ${state === key ? 'border-brand-600 bg-brand-700 text-white' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>{t(LABELS[key])} <span className="ml-1 tabular-nums">{complete ? queues[key].length : '—'}</span></button>)}
    </div></div>
    {!complete ? <p className="px-5 pb-5 text-sm text-slate-500">{t('fleet.loading')}</p> : !rows.length ? <div className="px-5 pb-5 text-sm text-slate-500">{t('queue.empty')}</div> : <>
      <ul className="divide-y divide-slate-100">{rows.slice(0, 6).map(m => <li key={m.id} className="flex flex-wrap sm:flex-nowrap items-center gap-3 px-4 sm:px-5 py-3">
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${state === 'overdue' ? 'bg-rose-50 text-rose-700' : state === 'soon' ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-600'}`}><Icon name="clock" className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1"><Link href={`/machines/${m.id}`} className="block truncate text-sm font-bold text-slate-900 hover:text-brand-700 hover:underline">{m.name}</Link><p className="mt-0.5 text-xs text-slate-500">{m.ref} · {m.site_code} · {tr(STATUS_FR[m.status] ?? m.status)}</p></div>
        <div className="text-right"><p className={`text-xs font-bold ${state === 'overdue' ? 'text-rose-700' : 'text-slate-700'}`}>{state === 'unplanned' ? t('queue.noDate') : new Intl.DateTimeFormat(lang === 'fr' ? 'fr-FR' : 'en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${String(m.next_check_at).trim()}T00:00:00Z`))}</p><Link href={`/machines/${m.id}`} className="mt-1 inline-block text-xs font-semibold text-brand-700 hover:underline">{t('queue.open')} →</Link></div>
      </li>)}</ul>
      <div className="flex flex-wrap gap-2 items-center justify-between border-t border-slate-100 bg-slate-50/70 px-4 sm:px-5 py-3"><span className="text-xs text-slate-500">{t('queue.showing', { n: Math.min(6, rows.length), total: rows.length })}</span><button type="button" onClick={() => onGap(FILTERS[state])} className="text-xs font-bold text-brand-700 hover:underline">{t('queue.viewAll')} →</button></div>
    </>}
  </section>;
}
