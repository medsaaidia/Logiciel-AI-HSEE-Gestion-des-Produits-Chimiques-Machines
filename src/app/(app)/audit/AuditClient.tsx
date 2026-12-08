'use client';
import { useCallback, useEffect, useState } from 'react';
import { useLang } from '@/components/lang';
import { fetchOk } from '@/lib/fetcher';
import { Icon } from '@/components/icons';
import {
  Badge, Card, EmptyState, ErrorState, Pagination, SearchInput, Select, TableSkeleton, useToast,
} from '@/components/ui';
import { cn, formatDateTime, relativeTime } from '@/lib/utils';

const PAGE = 50;

export default function AuditClient() {
  const { tr } = useLang();
  const toast = useToast();
  const [items, setItems] = useState<any[]>([]);
  const [facets, setFacets] = useState<any>({ actions: [], entities: [], users: [] });
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [action, setAction] = useState('');
  const [entity, setEntity] = useState('');
  const [user, setUser] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<number | null>(null);

  const load = useCallback(() => {
    setLoading(true); setError('');
    const p = new URLSearchParams();
    if (q.trim()) p.set('q', q.trim());
    if (action) p.set('action', action);
    if (entity) p.set('entity', entity);
    if (user) p.set('user', user);
    p.set('limit', String(PAGE));
    p.set('page', String(page));          // paginer sur tout le journal, pas sur la fenêtre reçue
    fetchOk(`/api/audit?${p}`)
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('Failed to load audit trail'))))
      .then(d => { setItems(d.items ?? []); setTotal(d.total ?? 0); setFacets(d.facets ?? facets); })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, action, entity, user, page]);

  useEffect(() => {
    const t = setTimeout(load, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  const pageItems = items;                    // la page demandée est déjà celle qui est reçue

  const actionColor = (a: string) =>
    a.includes('delete') ? 'red' :
    a === 'create' || a === 'upload' || a === 'generate' ? 'green' :
    a.includes('login') ? 'blue' :
    a.includes('movement') ? 'purple' :
    a === 'download' ? 'cyan' : 'slate';

  const actionIcon = (a: string) =>
    a.includes('delete') ? 'trash' : a === 'create' ? 'plus' : a === 'upload' ? 'upload' :
    a === 'generate' ? 'file' : a.includes('login') ? 'lock' : a === 'download' ? 'download' :
    a.includes('movement') ? 'refresh' : 'edit';

  const tryCopy = (text: string) => {
    navigator.clipboard?.writeText(text).then(
      () => toast.success('Copied to clipboard'),
      () => toast.error('Copy not permitted by the browser')
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">Audit trail</h2>
          <p className="text-[13px] text-slate-500 mt-0.5">
            Immutable record of every create, update, delete, upload and stock movement — {total} entries.
          </p>
        </div>
        <Badge color="slate" className="!text-[11.5px] !py-1 !px-3"><Icon name="lock" className="w-3.5 h-3.5" /> append-only</Badge>
      </div>

      <Card padded={false} className="p-3 sm:p-4">
        <div className="flex flex-wrap gap-2.5 items-center">
          <SearchInput value={q} onChange={v => { setQ(v); setPage(1); }} placeholder="Search user, entity, details…" className="w-full sm:w-72" />
          <Select value={action} onChange={e => { setAction(e.target.value); setPage(1); }} className="w-auto min-w-[140px]">
            <option value="">{tr("Toutes les actions")}</option>
            {facets.actions.map((f: any) => <option key={f.action} value={f.action}>{f.action} ({f.n})</option>)}
          </Select>
          <Select value={entity} onChange={e => { setEntity(e.target.value); setPage(1); }} className="w-auto min-w-[140px]">
            <option value="">{tr("Tous les objets")}</option>
            {facets.entities.map((f: any) => <option key={f.entity_type} value={f.entity_type}>{f.entity_type} ({f.n})</option>)}
          </Select>
          <Select value={user} onChange={e => { setUser(e.target.value); setPage(1); }} className="w-auto min-w-[150px]">
            <option value="">All users</option>
            {facets.users.map((f: any) => <option key={f.user_name} value={f.user_name}>{f.user_name} ({f.n})</option>)}
          </Select>
          {(q || action || entity || user) ? (
            <button onClick={() => { setQ(''); setAction(''); setEntity(''); setUser(''); setPage(1); }}
              className="text-xs font-bold text-brand-700 hover:underline">Clear</button>
          ) : null}
          <span className="ml-auto text-[12px] text-slate-500 font-medium">{total} matching{total > items.length ? ` · ${items.length} sur cette page` : ''}</span>
        </div>
      </Card>

      <Card padded={false} className="overflow-hidden">
        {loading ? <div className="p-5"><TableSkeleton rows={10} cols={5} /></div>
          : error ? <ErrorState message={error} onRetry={load} />
          : !items.length ? <EmptyState icon="history" title="No audit entries match" description="Adjust the filters to see recorded activity." />
          : (
            <>
              <ul className="divide-y divide-slate-100">
                {pageItems.map(a => {
                  let detail: any = {};
                  try { detail = JSON.parse(a.details || '{}'); } catch {}
                  const changes = detail?.changes ?? null;
                  const isOpen = open === a.id;
                  return (
                    <li key={a.id}>
                      <button onClick={() => setOpen(isOpen ? null : a.id)}
                        className="w-full text-left flex items-start gap-3 px-4 sm:px-5 py-3 hover:bg-slate-50 transition-colors">
                        <span className={cn('w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5',
                          actionColor(a.action) === 'red' ? 'bg-red-50 text-red-600' :
                          actionColor(a.action) === 'green' ? 'bg-emerald-50 text-emerald-600' :
                          actionColor(a.action) === 'blue' ? 'bg-blue-50 text-blue-600' :
                          actionColor(a.action) === 'purple' ? 'bg-purple-50 text-purple-600' :
                          actionColor(a.action) === 'cyan' ? 'bg-cyan-50 text-cyan-600' : 'bg-slate-100 text-slate-500')}>
                          <Icon name={actionIcon(a.action)} className="w-4 h-4" />
                        </span>
                        <span className="min-w-0 grow">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <b className="text-[13px] text-slate-900">{a.user_name}</b>
                            <span className="text-[13px] text-slate-600">{a.action}</span>
                            <span className="text-[13px] font-semibold text-slate-800">{a.entity_label || `#${a.entity_id}`}</span>
                            <Badge color="slate">{a.entity_type}</Badge>
                          </span>
                          <span className="block text-[11.5px] text-slate-400 mt-0.5">
                            {formatDateTime(a.created_at)} · {relativeTime(a.created_at)} · entry #{a.id}
                          </span>
                        </span>
                        <Icon name="chevronDown" className={cn('w-4 h-4 text-slate-400 shrink-0 mt-1.5 transition-transform', isOpen && 'rotate-180')} />
                      </button>
                      {isOpen ? (
                        <div className="px-4 sm:px-5 pb-4 -mt-1 animate-fade-in">
                          <div className="rounded-lg bg-slate-900 text-slate-200 p-3.5 text-[12px] font-mono overflow-x-auto">
                            {changes ? (
                              <table className="w-full">
                                <thead>
                                  <tr className="text-slate-500 text-[10.5px] uppercase tracking-wide">
                                    <th scope="col" className="text-left font-bold pb-1.5">{tr("Champ")}</th>
                                    <th scope="col" className="text-left font-bold pb-1.5">{tr("De")}</th>
                                    <th scope="col" className="text-left font-bold pb-1.5">{tr("Vers")}</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {Object.entries(changes).map(([k, v]: any) => (
                                    <tr key={k} className="border-t border-slate-800">
                                      <td className="py-1.5 pr-3 text-blue-300 whitespace-nowrap align-top">{k}</td>
                                      <td className="py-1.5 pr-3 text-red-300/90 break-all align-top max-w-[280px]">{stringify(v.from)}</td>
                                      <td className="py-1.5 text-emerald-300/90 break-all align-top max-w-[280px]">{stringify(v.to)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            ) : (
                              <pre className="whitespace-pre-wrap">{JSON.stringify(detail, null, 2)}</pre>
                            )}
                          </div>
                          <div className="flex justify-end gap-2 mt-2">
                            <button onClick={() => tryCopy(JSON.stringify(detail, null, 2))}
                              className="text-[11.5px] font-bold text-brand-700 hover:underline">{tr("Copier le détail")}</button>
                          </div>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              <div className="px-5 pb-4"><Pagination page={page} total={total} limit={PAGE} onPage={setPage} /></div>
            </>
          )}
      </Card>
    </div>
  );
}

function stringify(v: any): string {
  if (v === null || v === undefined) return '∅';
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return s.length > 200 ? s.slice(0, 200) + '…' : s;
}
