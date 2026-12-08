'use client';
import Link from 'next/link';
import { useLang } from '@/components/lang';
import { fetchOk } from '@/lib/fetcher';
import { useSite } from '@/lib/use-site';
import { Fragment, useCallback, useEffect, useState } from 'react';
import { Icon } from '@/components/icons';
import {
  Badge, Card, CardHeader, ErrorState, Skeleton, StatusPill, Tabs, useToast,
} from '@/components/ui';
import { ScoreMeter } from '@/components/charts';
import { cn, toCsv, downloadText } from '@/lib/utils';

interface Check { key: string; label: string; passed: boolean; detail: string }
interface LocComp {
  location: any;
  checks: Check[];
  score: number;
  status: string;
  chemicals: number;
}
interface ChemComp {
  chemical: any;
  checks: Check[];
  score: number;
  status: string;
}

export default function ComplianceClient() {
  const { tr } = useLang();
  const toast = useToast();
  const [tab, setTab] = useState('storage');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<number | null>(null);
  const [site] = useSite();

  const load = useCallback(() => {
    setLoading(true); setError('');
    fetchOk(`/api/compliance?site=${site}`)
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('Failed to load compliance data'))))
      .then(d => setData(d))
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [site]);
  useEffect(load, [load]);

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!data && loading) return <ComplianceSkeleton />;
  if (!data) return null;

  const s = data.summary;
  const exportReport = () => {
    if (tab === 'storage') {
      const rows = (data.locations as LocComp[]).flatMap(l => l.checks.map(c => [l.location.code, l.location.name, l.score, l.status, c.label, c.passed ? 'PASS' : 'FAIL', c.detail]));
      downloadText(`storage-compliance-${new Date().toISOString().slice(0, 10)}.csv`,
        toCsv(['Location code', 'Location', 'Score %', 'Status', 'Check', 'Result', 'Detail'], rows));
    } else {
      const rows = (data.chemicals as ChemComp[]).flatMap(c => c.checks.map(x => [c.chemical.ref, c.chemical.name_en, c.score, c.status, x.label, x.passed ? 'PASS' : 'FAIL', x.detail]));
      downloadText(`regulatory-compliance-${new Date().toISOString().slice(0, 10)}.csv`,
        toCsv(['Ref', 'Chemical', 'Score %', 'Status', 'Check', 'Result', 'Detail'], rows));
    }
    toast.success('Compliance report exported');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">Compliance & storage monitoring</h2>
          <p className="text-[13px] text-slate-500 mt-0.5">
            Live evaluation of storage rules, SDS coverage, classification completeness and safety equipment.
          </p>
        </div>
        <button onClick={exportReport} className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-white ring-1 ring-inset ring-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50">
          <Icon name="download" className="w-4 h-4" /> Export report
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Card className="!p-3.5"><div className={cn('text-2xl font-extrabold tabular', s.avgLocation >= 90 ? 'text-emerald-600' : s.avgLocation >= 70 ? 'text-amber-600' : 'text-red-600')}>{s.avgLocation}%</div><div className="text-[11.5px] font-semibold text-slate-500 mt-1">Avg. storage score</div></Card>
        <Card className="!p-3.5"><div className={cn('text-2xl font-extrabold tabular', s.avgChemical >= 90 ? 'text-emerald-600' : s.avgChemical >= 70 ? 'text-amber-600' : 'text-red-600')}>{s.avgChemical}%</div><div className="text-[11.5px] font-semibold text-slate-500 mt-1">Avg. chemical score</div></Card>
        <Card className="!p-3.5"><div className="text-2xl font-extrabold tabular text-red-600">{s.failingLocations}</div><div className="text-[11.5px] font-semibold text-slate-500 mt-1">Locations failing</div></Card>
        <Card className="!p-3.5"><div className="text-2xl font-extrabold tabular text-amber-600">{s.failingChemicals}</div><div className="text-[11.5px] font-semibold text-slate-500 mt-1">{tr("Produits à corriger")}</div></Card>
        <Card className="!p-3.5"><div className="text-2xl font-extrabold tabular text-slate-900">{s.failedChecks}</div><div className="text-[11.5px] font-semibold text-slate-500 mt-1">Failed checks (total)</div></Card>
      </div>

      <Tabs active={tab} onChange={setTab} tabs={[
        { id: 'storage', label: 'Storage areas', count: data.locations.length },
        { id: 'register', label: 'Regulatory register', count: data.chemicals.length },
      ]} />

      {tab === 'storage' ? (
        <div className="grid lg:grid-cols-2 gap-4 items-start">
          {(data.locations as LocComp[]).map(l => (
            <Card key={l.location.id} className="!p-0 overflow-hidden">
              <div className="p-4 sm:p-5 pb-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-black text-[12.5px] text-brand-700 bg-brand-50 px-1.5 py-0.5 rounded">{l.location.code}</span>
                      <StatusPill status={l.status === 'compliant' ? 'compliant' : l.status === 'warning' ? 'warning' : 'non_compliant'} />
                    </div>
                    <h3 className="font-bold text-slate-900 mt-1.5">{l.location.name}</h3>
                    <p className="text-[11.5px] text-slate-400 mt-0.5">{l.chemicals} chemical(s) assigned · {l.location.building}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <div className={cn('text-xl font-extrabold tabular', l.score >= 90 ? 'text-emerald-600' : l.score >= 70 ? 'text-amber-600' : 'text-red-600')}>{l.score}%</div>
                  </div>
                </div>
                <ScoreMeter value={l.score} className="mt-3" />
              </div>
              <ul className="divide-y divide-slate-100 border-t border-slate-100">
                {l.checks.map(c => (
                  <li key={c.key} className="flex items-start gap-2.5 px-5 py-2.5">
                    <span className={cn('w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5', c.passed ? 'bg-emerald-100 text-emerald-600' : 'bg-red-100 text-red-600')}>
                      <Icon name={c.passed ? 'check' : 'x'} className="w-3 h-3" strokeWidth={3} />
                    </span>
                    <div className="min-w-0">
                      <p className={cn('text-[12.5px] font-semibold', c.passed ? 'text-slate-700' : 'text-red-700')}>{c.label}</p>
                      <p className="text-[11.5px] text-slate-500 leading-snug">{c.detail}</p>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="px-5 py-2.5 bg-slate-50 border-t border-slate-100 flex justify-between items-center">
                <span className="text-[11.5px] text-slate-500">{l.checks.filter(c => c.passed).length}/{l.checks.length} checks passed</span>
                <Link href="/chemicals" className="text-[11.5px] font-bold text-brand-700 hover:underline">View chemicals →</Link>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <Card padded={false} className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="text-left font-bold px-5 py-2.5">Chemical</th>
                  <th scope="col" className="text-left font-bold px-3 py-2.5 hidden md:table-cell">Classification</th>
                  <th scope="col" className="text-left font-bold px-3 py-2.5">Score</th>
                  <th scope="col" className="text-left font-bold px-3 py-2.5">Status</th>
                  <th scope="col" className="text-left font-bold px-3 py-2.5">Open checks</th>
                  <th scope="col" className="px-5 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data.chemicals as ChemComp[]).map(c => {
                  const failed = c.checks.filter(x => !x.passed);
                  const open = expanded === c.chemical.id;
                  return (
                    <Fragment key={c.chemical.id}>
                      <tr className={cn('hover:bg-slate-50 cursor-pointer', open && 'bg-brand-50/50')} onClick={() => setExpanded(open ? null : c.chemical.id)} tabIndex={0} role="link" onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}>
                        <td className="px-5 py-3">
                          <Link href={`/chemicals/${c.chemical.id}`} onClick={e => e.stopPropagation()} className="font-bold text-slate-900 hover:text-brand-700">{c.chemical.name_en}</Link>
                          <div className="text-[11.5px] text-slate-400 font-mono">{c.chemical.ref}</div>
                        </td>
                        <td className="px-3 py-3 hidden md:table-cell text-slate-600 text-[12.5px] max-w-[220px] truncate">{c.chemical.gh_class || '—'}{c.chemical.signal_word ? ` · ${c.chemical.signal_word}` : ''}</td>
                        <td className="px-3 py-3"><span className={cn('font-extrabold tabular', c.score >= 90 ? 'text-emerald-600' : c.score >= 70 ? 'text-amber-600' : 'text-red-600')}>{c.score}%</span></td>
                        <td className="px-3 py-3"><StatusPill status={c.status} /></td>
                        <td className="px-3 py-3">
                          {failed.length ? (
                            <div className="flex flex-wrap gap-1 max-w-[260px]">
                              {failed.map(f => <Badge key={f.key} color="red">{f.label.split(' ').slice(0, 3).join(' ')}</Badge>)}
                            </div>
                          ) : <Badge color="green">all clear</Badge>}
                        </td>
                        <td className="px-5 py-3 text-right">
                          <Icon name="chevronDown" className={cn('w-4 h-4 text-slate-400 transition-transform', open && 'rotate-180')} />
                        </td>
                      </tr>
                      {open ? (
                        <tr className="bg-slate-50/70">
                          <td colSpan={6} className="px-5 py-3">
                            <ul className="grid sm:grid-cols-2 gap-2">
                              {c.checks.map(x => (
                                <li key={x.key} className="flex items-start gap-2 bg-white ring-1 ring-slate-200 rounded-lg px-3 py-2">
                                  <span className={cn('w-4.5 h-4.5 w-4 h-4 rounded-full flex items-center justify-center shrink-0 mt-0.5', x.passed ? 'bg-emerald-100 text-emerald-600' : 'bg-red-100 text-red-600')}>
                                    <Icon name={x.passed ? 'check' : 'x'} className="w-2.5 h-2.5" strokeWidth={4} />
                                  </span>
                                  <span>
                                    <span className="block text-[12px] font-semibold text-slate-700">{x.label}</span>
                                    <span className="block text-[11px] text-slate-500">{x.detail}</span>
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

function ComplianceSkeleton() {
  return (
    <div className="space-y-4">
      <div className="space-y-2"><div className="skeleton h-6 w-72" /><div className="skeleton h-4 w-96" /></div>
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {Array.from({ length: 5 }).map((_, i) => <div key={i} className="bg-white rounded-xl border border-slate-200 p-4"><div className="skeleton h-7 w-14" /><div className="skeleton h-3.5 w-24 mt-2" /></div>)}
      </div>
      <div className="grid lg:grid-cols-2 gap-4">
        {Array.from({ length: 4 }).map((_, i) => <div key={i} className="bg-white rounded-xl border border-slate-200 p-5 space-y-3"><div className="skeleton h-4 w-40" /><div className="skeleton h-3 w-full" /><div className="skeleton h-3 w-5/6" /><div className="skeleton h-3 w-2/3" /></div>)}
      </div>
    </div>
  );
}
