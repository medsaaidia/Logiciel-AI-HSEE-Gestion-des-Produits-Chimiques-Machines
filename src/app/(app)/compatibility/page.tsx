'use client';
import Link from 'next/link';
import { fetchOk } from '@/lib/fetcher';
import { useEffect, useMemo, useState } from 'react';
import { Icon } from '@/components/icons';
import { Badge, Card, CardHeader, EmptyState, ErrorState, Skeleton } from '@/components/ui';
import { GROUP_LABELS, REACTIVITY_GROUPS, compatibilityOf, SEVERITY_LABEL, SEVERITY_RANK, SEVERITY_STYLE, type Severity } from '@/lib/compat';
import { cn } from '@/lib/utils';

export default function CompatibilityClient() {
  const [chemicals, setChemicals] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pair, setPair] = useState<[string, string] | null>(null);

  useEffect(() => {
    fetchOk('/api/chemicals?limit=300')
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('Failed to load chemicals'))))
      .then(d => setChemicals(d.items ?? []))
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const groups = useMemo(() => REACTIVITY_GROUPS.map(g => ({
    key: g,
    label: GROUP_LABELS[g]?.en ?? g,
    chemicals: chemicals.filter(c => c.reactivity_group === g),
  })), [chemicals]);

  const criticalPairs = useMemo(() => {
    const out: { a: string; b: string; sev: Severity; note: string }[] = [];
    for (let i = 0; i < REACTIVITY_GROUPS.length; i++) {
      for (let j = i + 1; j < REACTIVITY_GROUPS.length; j++) {
        const c = compatibilityOf(REACTIVITY_GROUPS[i], REACTIVITY_GROUPS[j]);
        if (c.severity === 'incompatible' || c.severity === 'isolate') {
          out.push({ a: REACTIVITY_GROUPS[i], b: REACTIVITY_GROUPS[j], sev: c.severity, note: c.note });
        }
      }
    }
    return out.sort((a, b) => SEVERITY_RANK[b.sev] - SEVERITY_RANK[a.sev]);
  }, []);

  if (error) return <ErrorState message={error} onRetry={() => location.reload()} />;

  const sel = pair ? { c: compatibilityOf(pair[0], pair[1]), a: pair[0], b: pair[1] } : null;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">Chemical compatibility matrix</h2>
        <p className="text-[13px] text-slate-500 mt-0.5">
          Segregation guidance adapted from NFPA 704 / CHRIS rules — click any cell to see the recommendation.
        </p>
      </div>

      {/* legend */}
      <div className="flex flex-wrap gap-2">
        {(Object.keys(SEVERITY_LABEL) as Severity[]).map(k => (
          <span key={k} className={cn('inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11.5px] font-bold ring-1 border', SEVERITY_STYLE[k])}>
            {SEVERITY_LABEL[k]}
          </span>
        ))}
      </div>

      <div className="grid xl:grid-cols-3 gap-4 items-start">
        {/* matrix */}
        <Card className="xl:col-span-2 overflow-x-auto" padded>
          <CardHeader title="Segregation matrix" subtitle="Rows vs columns — same-group cells are inherently compatible" />
          {loading ? (
            <Skeleton className="!h-72 w-full" />
          ) : (
            <table className="w-full text-[11.5px] border-separate border-spacing-0 min-w-[640px]">
              <thead>
                <tr>
                  <th scope="col" className="p-1.5" />
                  {groups.map(g => (
                    <th scope="col" key={g.key} className="p-1.5 text-[10.5px] font-bold text-slate-600 align-bottom">
                      <div className="h-24 flex items-end justify-center">
                        <span className="rotate-180 [writing-mode:vertical-rl] whitespace-nowrap tracking-wide">{g.label}</span>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {groups.map(r => (
                  <tr key={r.key}>
                    <th scope="row" className="p-1.5 text-left text-[11px] font-bold text-slate-700 pr-2 whitespace-nowrap">{r.label}</th>
                    {groups.map(c => {
                      const res = r.key === c.key ? { severity: 'compatible' as Severity, note: 'Same group' } : compatibilityOf(r.key, c.key);
                      const active = pair && ((pair[0] === r.key && pair[1] === c.key) || (pair[1] === r.key && pair[0] === c.key));
                      return (
                        <td key={c.key} className="p-0.5">
                          <button
                            onClick={() => r.key !== c.key && setPair([r.key, c.key])}
                            disabled={r.key === c.key}
                            title={`${r.label} × ${c.label}: ${SEVERITY_LABEL[res.severity]}`}
                            className={cn(
                              'w-full h-10 rounded-md ring-1 flex items-center justify-center transition-all font-black text-[10px] uppercase',
                              SEVERITY_STYLE[res.severity],
                              r.key === c.key && 'opacity-40 cursor-default',
                              active && 'ring-2 ring-brand-500 scale-105 shadow-md',
                              r.key !== c.key && 'hover:scale-105 hover:shadow-sm'
                            )}>
                            {r.key === c.key ? '—' : SEVERITY_LABEL[res.severity].slice(0, 1)}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="text-[11px] text-slate-400 mt-3">I = Incompatible · S = Isolate · C = Caution · — = same group</p>
        </Card>

        {/* detail panel */}
        <div className="space-y-4">
          <Card className={cn(sel && 'ring-2 ring-brand-400')}>
            <CardHeader title="Selected pairing" subtitle={sel ? `${GROUP_LABELS[sel.a]?.en} × ${GROUP_LABELS[sel.b]?.en}` : 'Click a matrix cell…'} />
            {sel ? (
              <>
                <span className={cn('inline-flex rounded-lg px-3 py-1.5 text-[12.5px] font-extrabold ring-1 border', SEVERITY_STYLE[sel.c.severity])}>
                  {SEVERITY_LABEL[sel.c.severity]}
                </span>
                <p className="text-[13px] text-slate-700 leading-relaxed mt-3">{sel.c.note}</p>
                <div className="grid grid-cols-2 gap-3 mt-4">
                  {[sel.a, sel.b].map(g => (
                    <div key={g} className="rounded-lg bg-slate-50 ring-1 ring-slate-200 p-3">
                      <div className="text-[11.5px] font-bold text-slate-800">{GROUP_LABELS[g]?.en}</div>
                      <div className="text-[11px] text-slate-500 mt-1">
                        {(groups.find(x => x.key === g)?.chemicals ?? []).length} chemicals
                      </div>
                      <div className="text-[10.5px] text-slate-400 mt-1 leading-snug line-clamp-2">
                        {(groups.find(x => x.key === g)?.chemicals ?? []).slice(0, 3).map((c: any) => c.name_en).join(', ') || '—'}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="py-6 text-center">
                <div className="w-12 h-12 mx-auto rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mb-2.5">
                  <Icon name="layers" className="w-6 h-6" />
                </div>
                <p className="text-xs text-slate-500">Select two groups in the matrix to view the segregation rule and both groups' chemicals.</p>
              </div>
            )}
          </Card>

          <Card padded={false} className="overflow-hidden">
            <div className="px-5 pt-4"><CardHeader title="Critical segregation rules" subtitle={`${criticalPairs.length} restricted pairings`} /></div>
            <ul className="divide-y divide-slate-100 max-h-[320px] overflow-y-auto">
              {criticalPairs.map((p, i) => (
                <li key={i}>
                  <button onClick={() => setPair([p.a, p.b])} className="w-full text-left px-5 py-2.5 hover:bg-slate-50 flex items-center gap-2">
                    <span className={cn('text-[10.5px] font-black uppercase rounded px-1.5 py-0.5 ring-1 border', SEVERITY_STYLE[p.sev])}>{p.sev === 'incompatible' ? 'NO' : 'ISO'}</span>
                    <span className="text-[12.5px] font-semibold text-slate-700">{GROUP_LABELS[p.a]?.en} × {GROUP_LABELS[p.b]?.en}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>

      {/* chemicals by group */}
      <Card>
        <CardHeader title="Chemicals grouped by compatibility class" subtitle="Plan shelf allocation and cabinet assignment" />
        {loading ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
            {Array.from({ length: 10 }).map((_, i) => <Skeleton key={i} className="!h-28 w-full" />)}
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
            {groups.map(g => (
              <div key={g.key} className="rounded-lg ring-1 ring-slate-200 p-3 bg-slate-50/60">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-bold text-slate-800">{g.label}</span>
                  <Badge color={g.key === 'oxidizers' || g.key === 'acids' ? 'red' : g.key === 'flammables' || g.key === 'solvents' ? 'orange' : 'slate'}>{g.chemicals.length}</Badge>
                </div>
                <ul className="mt-2 space-y-1">
                  {g.chemicals.slice(0, 5).map((c: any) => (
                    <li key={c.id}>
                      <Link href={`/chemicals/${c.id}`} className="text-[11.5px] text-slate-600 hover:text-brand-700 truncate block">{c.name_en}</Link>
                    </li>
                  ))}
                  {g.chemicals.length > 5 ? <li className="text-[10.5px] text-slate-400">+{g.chemicals.length - 5} more…</li> : null}
                  {!g.chemicals.length ? <li className="text-[10.5px] text-slate-400">none</li> : null}
                </ul>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
