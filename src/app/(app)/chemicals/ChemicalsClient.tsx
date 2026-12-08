'use client';
import Link from 'next/link';
import { useLang } from '@/components/lang';
import { fetchOk, fetchPages, timeoutSignal } from '@/lib/fetcher';
import { useSite } from '@/lib/use-site';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/components/icons';
import { GhsPictogram } from '@/components/glyphs';
import { PhotoFrame, ViewToggle } from '@/components/photo-gallery';
import { ChemicalForm } from '@/components/chemicals/ChemicalForm';
import {
  Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, HazardBadge, Input,
  Pagination, SearchInput, Select, Skeleton, StatusPill, TableSkeleton, useToast,
} from '@/components/ui';
import { canEdit, canEditStock, canManage } from '@/lib/roles';
import { cn, daysUntil, downloadText, formatDate, formatQty, parseJson, relativeTime, toCsv } from '@/lib/utils';
import type { Chemical, LocationRow, Supplier } from '@/lib/types';

interface Props {
  locations: LocationRow[];
  suppliers: Supplier[];
  role: string;
  userName: string;
  userId: number;
}

type Filters = { q: string; hazard: string; status: string; location: string; sds: string; group: string };

const EMPTY: Filters = { q: '', hazard: '', status: '', location: '', sds: '', group: '' };
const PAGE_SIZE = 10;

export default function ChemicalsClient({ locations, suppliers, role, userName, userId }: Props) {
  const { tr, t } = useLang();
  const toast = useToast();
  const search = useSearchParams();
  const [items, setItems] = useState<Chemical[]>([]);
  const [site] = useSite();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' }>({ key: 'ref', dir: 'asc' });
  const [page, setPage] = useState(1);
  const [view,setView]=useState<'list'|'gallery'>('list');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Chemical | null>(null);
  const [deleting, setDeleting] = useState<Chemical | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const editable = canEditStock(role as any);   // a zone responsible may enter stock and edit products
  const manageable = canManage(role as any);

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    // fetchPages relit toutes les pages : un plafond de 200 par réponse couperait le catalogue en
    // silence dès qu'un site dépasse ce nombre de produits
    fetchPages('/api/chemicals', { pageSize: 200 })
      .then(d => setItems(d.items))
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  // deep-link ?new=1 opens the create modal; other params pre-fill filters
  useEffect(() => {
    if (search.get('new') === '1' && editable) {
      setEditing(null);
      setFormOpen(true);
    }
    const preset: Partial<Filters> = {};
    const loc = search.get('location');
    const haz = search.get('hazard');
    const st = search.get('status');
    const sds = search.get('sds');
    if (loc) preset.location = loc;
    if (haz) preset.hazard = haz;
    if (st) preset.status = st;
    if (sds) preset.sds = sds;
    if (Object.keys(preset).length) setFilters(f => ({ ...f, ...preset }));
  }, [search, editable]);

  const filtered = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    let out = items.filter(c => {
      if ((c as any).site_code !== site) return false;
      if (q) {
        const hay = `${c.name_en} ${c.name_fr} ${c.name_ar} ${c.cas_number} ${c.ref} ${c.gh_class}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (filters.hazard && c.hazard_level !== filters.hazard) return false;
      if (filters.status && c.status !== filters.status) return false;
      if (filters.location && String(c.location_id) !== filters.location) return false;
      if (filters.group && c.reactivity_group !== filters.group) return false;
      if (filters.sds) {
        const exp = (c as any).sds_expiry as string | undefined;
        const d = daysUntil(exp);
        if (filters.sds === 'missing' && exp) return false;
        if (filters.sds === 'current' && !(d !== null && d > 60)) return false;
        if (filters.sds === 'expiring' && !(d !== null && d >= 0 && d <= 60)) return false;
        if (filters.sds === 'expired' && !(d !== null && d < 0)) return false;
      }
      return true;
    });
    const dir = sort.dir === 'asc' ? 1 : -1;
    const hazardRank = { critical: 0, high: 1, medium: 2, low: 3 } as Record<string, number>;
    out = [...out].sort((a, b) => {
      const k = sort.key;
      if (k === 'hazard') return (hazardRank[a.hazard_level] - hazardRank[b.hazard_level]) * dir;
      if (k === 'quantity') return (a.quantity - b.quantity) * dir;
      const av = String((a as any)[k] ?? '').toLowerCase();
      const bv = String((b as any)[k] ?? '').toLowerCase();
      return av.localeCompare(bv) * dir;
    });
    return out;
  }, [items, filters, sort, site]);

  useEffect(() => setPage(1), [filters, sort, site]);

  const stats = useMemo(() => ({
    total: items.length,
    high: items.filter(c => c.hazard_level === 'high' || c.hazard_level === 'critical').length,
    noSds: items.filter(c => !(c as any).sds_expiry || daysUntil((c as any).sds_expiry)! < 0).length,
    active: items.filter(c => c.status === 'active').length,
  }), [items]);

  const confirmDelete = async () => {
    if (!deleting) return;
    const snapshot = items;
    setDeleteBusy(true);
    setItems(prev => prev.filter(c => c.id !== deleting.id)); // optimistic
    try {
      const res = await fetch(`/api/chemicals/${deleting.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Delete failed');
      toast.success(`${deleting.ref} deleted`, deleting.name_en);
      setDeleting(null);
    } catch (e: any) {
      setItems(snapshot); // rollback
      toast.error('Delete failed', e.message);
      setDeleting(null);
    } finally {
      setDeleteBusy(false);
    }
  };

  const onSaved = (item: Chemical, mode: 'create' | 'update') => {
    setItems(prev => {
      const exists = prev.some(c => c.id === item.id);
      if (mode === 'create') return [item, ...prev];
      return prev.map(c => (c.id === item.id ? { ...c, ...item } : c));
    });
    // refresh enrichment fields (location_code, supplier_name, sds_expiry)
    setTimeout(load, 350);
  };

  const exportCsv = () => {
    const headers = ['Ref', 'Name (EN)', 'Nom (FR)', 'الاسم (AR)', 'CAS', 'Formula', 'GHS class', 'Signal', 'Hazard',
      'Compat. group', 'Status', 'Location', 'Qty', 'Unit', 'Min', 'Supplier', 'SDS expiry', 'H-statements', 'PPE'];
    const rows = filtered.map(c => [
      c.ref, c.name_en, c.name_fr, c.name_ar, c.cas_number, c.molecular_formula, c.gh_class, c.signal_word,
      c.hazard_level, c.reactivity_group, c.status, (c as any).location_code ?? '', c.quantity, c.unit,
      c.min_quantity, (c as any).supplier_name ?? '', (c as any).sds_expiry ?? '',
      parseJson<string[]>(c.h_statements, []).join(' '), parseJson<string[]>(c.ppe, []).join(' '),
    ]);
    downloadText(`leoni-chemicals-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(headers, rows));
    toast.info('CSV exported', `${filtered.length} rows`);
  };

  /* ---------- Excel import (uploads into the ACTIVE site) ---------- */
  const importInputRef = useRef<HTMLInputElement>(null);
  const [importBusy, setImportBusy] = useState(false);

  const runImport = async (file: File) => {
    if (!editable) return;
    setImportBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('site', site);
      const res = await fetchOk('/api/import/excel', { method: 'POST', body: fd, signal: timeoutSignal(120000) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      const conflicts: string[] = data.conflicts ?? [];
      toast.success(
        `Excel import — ${data.inserted} new, ${data.updated} updated`,
        `${site} · ${data.rows} rows · ${data.ingredients} composition rows${data.suppliers_created ? ` · ${data.suppliers_created} suppliers` : ''}`
      );
      if (conflicts.length) {
        toast.warning(`${conflicts.length} reference(s) already used by another site`, conflicts.slice(0, 3).join(' · '));
      }
      load();
    } catch (e: any) {
      toast.error('Import failed', e.message);
    } finally {
      setImportBusy(false);
    }
  };

  const hasFilters = JSON.stringify(filters) !== JSON.stringify(EMPTY);
  const pageItems = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const th = (key: string, label: string, cls = '') => (
    <th scope="col" aria-sort={sort.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={cn('px-3 py-2.5 font-bold text-left whitespace-nowrap group', cls)}>
      {/* un en-tête qui trie est un bouton : à la souris seule, le clavier restait outside du geste */}
      <button type="button" onClick={() => setSort(s => ({ key, dir: s.key === key && s.dir === 'asc' ? 'desc' : 'asc' }))}
        className="inline-flex items-center gap-1 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500">
        {label}
        <span className={cn('transition-opacity', sort.key === key ? 'opacity-100 text-brand-600' : 'opacity-0 group-hover:opacity-40')}>
          <Icon name="chevronDown" className={cn('w-3 h-3 transition-transform', sort.key === key && sort.dir === 'desc' && 'rotate-180')} />
        </span>
      </button>
    </th>
  );

  return (
    <div className="space-y-4">
      {/* header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">Chemical register</h2>
          <p className="text-[13px] text-slate-500 mt-0.5">
            {loading ? 'Loading chemicals…' : `${stats.total} products · ${stats.high} high-hazard · ${stats.noSds} SDS expired/missing`}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" icon="download" onClick={exportCsv} disabled={loading || !filtered.length}>Export CSV</Button>
          {editable ? (
            <Button variant="secondary" icon="upload" onClick={() => importInputRef.current?.click()} disabled={loading || importBusy}
              title={`Upload a LEONI green chemical data collection workbook into ${site}`}>
              {importBusy ? 'Importing…' : 'Import Excel'}
            </Button>
          ) : null}
          {editable ? <Button icon="plus" onClick={() => { setEditing(null); setFormOpen(true); }}>New chemical</Button> : null}
          <input ref={importInputRef} type="file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
            className="hidden" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) runImport(f); }} />
        </div>
      </div>

      {/* filters */}
      <Card padded={false} className="p-3 sm:p-4">
        <div className="flex flex-wrap gap-2.5 items-center">
          <SearchInput value={filters.q} onChange={v => setFilters(f => ({ ...f, q: v }))}
            placeholder="Search name, CAS, reference…" className="w-full sm:w-72" />
          <Select value={filters.hazard} onChange={e => setFilters(f => ({ ...f, hazard: e.target.value }))} className="!w-auto min-w-[130px]">
            <option value="">{tr("Tous les dangers")}</option>
            <option value="critical">Critical</option><option value="high">High</option>
            <option value="medium">Medium</option><option value="low">Low</option>
          </Select>
          <Select value={filters.sds} onChange={e => setFilters(f => ({ ...f, sds: e.target.value }))} className="!w-auto min-w-[140px]">
            <option value="">SDS: any</option>
            <option value="current">SDS current</option>
            <option value="expiring">SDS expiring ≤60d</option>
            <option value="expired">SDS expired</option>
            <option value="missing">SDS missing</option>
          </Select>
          <Select value={filters.location} onChange={e => setFilters(f => ({ ...f, location: e.target.value }))} className="!w-auto min-w-[150px]">
            <option value="">{tr("Tous les emplacements")}</option>
            {locations.map(l => <option key={l.id} value={l.id}>{l.code}</option>)}
          </Select>
          <Select value={filters.group} onChange={e => setFilters(f => ({ ...f, group: e.target.value }))} className="!w-auto min-w-[150px]">
            <option value="">{tr("Tous les groupes de compatibilité")}</option>
            <option value="acids">Acids</option><option value="bases">Bases</option><option value="oxidizers">Oxidizers</option>
            <option value="flammables">Flammables</option><option value="solvents">Solvents</option>
            <option value="gases">Gases</option><option value="oils">Oils</option><option value="adhesives">Adhesives</option>
            <option value="salts">Salts</option><option value="water_reactive">Water-reactive</option>
          </Select>
          <Select value={filters.status} onChange={e => setFilters(f => ({ ...f, status: e.target.value }))} className="!w-auto min-w-[130px]">
            <option value="">Any status</option>
            <option value="active">Active</option><option value="restricted">Restricted</option><option value="discontinued">Discontinued</option>
          </Select>
          {hasFilters ? (
            <Button variant="ghost" size="sm" icon="x" onClick={() => setFilters(EMPTY)}>Clear</Button>
          ) : null}
          {view==='gallery' && <Select value={sort.key} onChange={e=>setSort({key:e.target.value,dir:'asc'})} aria-label={t('fleet.sortLabel')} className="!w-40"><option value="ref">{t('fleet.sortRef')}</option><option value="name_en">{t('fleet.sortName')}</option><option value="hazard">{t('photos.sort_hazard')}</option></Select>}
          <ViewToggle view={view} onChange={v=>{setView(v);setPage(1);}} />
          <span className="ml-auto text-[12px] text-slate-500 font-medium tabular">
            {loading ? '…' : `${filtered.length} result${filtered.length === 1 ? '' : 's'}`}
          </span>
        </div>
      </Card>

      {/* table */}
      <Card padded={false} className="overflow-hidden">
        {loading ? (
          <div className="p-5"><TableSkeleton rows={8} cols={6} /></div>
        ) : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : !items.length ? (
          <EmptyState icon="flask" title="No chemicals registered yet"
            description="Seed data has not loaded, or the register is empty. Create the first chemical to get started."
            action={editable ? <Button icon="plus" onClick={() => { setEditing(null); setFormOpen(true); }}>Register chemical</Button> : undefined} />
        ) : !filtered.length ? (
          <EmptyState icon="search" title="No chemicals match your filters"
            description="Try adjusting the search text or clearing one of the filters."
            action={<Button variant="secondary" size="sm" onClick={() => setFilters(EMPTY)}>{tr("Effacer les filtres")}</Button>} />
        ) : (
          <>
            {view==='gallery' ? <div className="p-4 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
              {pageItems.map(c=>{const pictos=parseJson<string[]>(c.pictograms,[]); const exp=(c as any).sds_expiry as string|undefined; const d=daysUntil(exp); const sdsSt=!exp?'missing':d!<0?'expired':d!<=60?'expiring':'current';
                return <article key={c.id} className="group overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm hover:shadow-lg hover:border-brand-200 transition-all">
                  <Link href={`/chemicals/${c.id}`} className="block"><PhotoFrame src={c.photo_version?`/api/chemicals/${c.id}/photo?v=${encodeURIComponent(c.photo_version)}`:null} alt={c.name_fr || c.name_en} kind="chemical" className="h-44"/>
                    <div className="p-4"><div className="flex items-start justify-between gap-2"><span className="font-mono text-[11px] font-bold text-brand-700">{c.ref}</span><HazardBadge level={c.hazard_level}/></div>
                      <h3 className="font-extrabold text-slate-900 mt-2 leading-snug line-clamp-2 min-h-[2.5rem] group-hover:text-brand-700">{c.name_fr || c.name_en}</h3>
                      <p className="text-xs text-slate-500 mt-1">{c.cas_number ? `CAS ${c.cas_number}` : 'CAS —'}</p>
                      <div className="flex items-center gap-1 min-h-[30px] mt-3">{pictos.slice(0,4).map(x=><GhsPictogram key={x} name={x} className="w-7 h-7" />)}</div>
                      <div className="border-t border-slate-100 pt-3 mt-2 flex items-center justify-between gap-2"><div className="text-xs text-slate-500"><span className="font-bold text-slate-800">{formatQty(c.quantity)} {c.unit}</span><span> · {(c as any).location_code || '—'}</span></div><StatusPill status={sdsSt}/></div>
                      <div className="text-xs font-bold text-brand-700 flex items-center gap-1 mt-3">{t('photos.open')} <Icon name="arrowRight" className="w-3.5 h-3.5" /></div>
                    </div></Link></article>;
              })}
            </div> : <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500">
                  <tr>
                    {th('ref', 'Chemical', 'px-4 sm:px-5')}
                    <th scope="col" className="px-3 py-2.5 font-bold text-left whitespace-nowrap hidden md:table-cell">GHS</th>
                    {th('hazard', 'Hazard')}
                    <th scope="col" className="px-3 py-2.5 font-bold text-left whitespace-nowrap hidden lg:table-cell">Location</th>
                    {th('quantity', 'Stock', 'hidden sm:table-cell')}
                    <th scope="col" className="px-3 py-2.5 font-bold text-left whitespace-nowrap">SDS</th>
                    <th scope="col" className="px-4 sm:px-5 py-2.5 font-bold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pageItems.map(c => {
                    const pictos = parseJson<string[]>(c.pictograms, []);
                    const exp = (c as any).sds_expiry as string | undefined;
                    const d = daysUntil(exp);
                    const sdsSt = !exp ? 'missing' : d! < 0 ? 'expired' : d! <= 60 ? 'expiring' : 'current';
                    const low = c.min_quantity > 0 && c.quantity <= c.min_quantity;
                    return (
                      <tr key={c.id} className="group hover:bg-brand-50/40 transition-colors">
                        <td className="px-4 sm:px-5 py-3">
                          <Link href={`/chemicals/${c.id}`} className="block min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-slate-900 group-hover:text-brand-700 truncate max-w-[220px]">{c.name_en}</span>
                              {c.status !== 'active' ? <Badge color="slate">{c.status}</Badge> : null}
                            </div>
                            <div className="text-[11.5px] text-slate-400 flex gap-2 mt-0.5">
                              <span className="font-mono">{c.ref}</span>
                              {c.cas_number ? <span>· CAS {c.cas_number}</span> : null}
                            </div>
                          </Link>
                        </td>
                        <td className="px-3 py-3 hidden md:table-cell">
                          <div className="flex items-center gap-1">
                            {pictos.slice(0, 4).map(p => <GhsPictogram key={p} name={p} className="w-7 h-7" />)}
                            {!pictos.length ? <span className="text-[11px] text-slate-400">—</span> : null}
                          </div>
                        </td>
                        <td className="px-3 py-3"><HazardBadge level={c.hazard_level} /></td>
                        <td className="px-3 py-3 hidden lg:table-cell">
                          <Badge color="slate">{(c as any).location_code ?? '—'}</Badge>
                        </td>
                        <td className="px-3 py-3 hidden sm:table-cell">
                          <span className={cn('font-bold tabular', low ? 'text-amber-600' : 'text-slate-800')}>
                            {formatQty(c.quantity)} <span className="font-medium text-slate-400">{c.unit}</span>
                          </span>
                          {low ? <div className="text-[10.5px] font-bold text-amber-600 uppercase">below min {formatQty(c.min_quantity)}</div> : null}
                        </td>
                        <td className="px-3 py-3">
                          <StatusPill status={sdsSt} />
                          {exp ? <div className="text-[10.5px] text-slate-400 mt-0.5 tabular">{formatDate(exp)}</div> : null}
                        </td>
                        <td className="px-4 sm:px-5 py-3">
                          <div className="flex items-center justify-end gap-1 opacity-60 group-hover:opacity-100 transition-opacity">
                            <Link href={`/chemicals/${c.id}`} className="p-1.5 rounded-md text-slate-500 hover:text-brand-700 hover:bg-brand-50" title="View">
                              <Icon name="eye" className="w-4 h-4" />
                            </Link>
                            {editable ? (
                              <button onClick={() => { setEditing(c); setFormOpen(true); }}
                                className="p-1.5 rounded-md text-slate-500 hover:text-brand-700 hover:bg-brand-50" title="Edit">
                                <Icon name="edit" className="w-4 h-4" />
                              </button>
                            ) : null}
                            {manageable ? (
                              <button onClick={() => setDeleting(c)} className="p-1.5 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50" title="Delete">
                                <Icon name="trash" className="w-4 h-4" />
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>}
            <div className="px-4 sm:px-5 pb-4">
              <Pagination page={page} total={filtered.length} limit={PAGE_SIZE} onPage={setPage} />
            </div>
          </>
        )}
      </Card>

      <ChemicalForm
        open={formOpen}
        onClose={() => { setFormOpen(false); setEditing(null); }}
        onSaved={onSaved}
        initial={editing as any}
        locations={locations}
        suppliers={suppliers}
        userName={userName}
        userId={userId}
      />

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={confirmDelete}
        busy={deleteBusy}
        title="Delete chemical?"
        message={deleting ? (
          <>
            Permanently remove <b>{deleting.ref} — {deleting.name_en}</b> including its SDS documents, inventory lines and history.
            This action is recorded in the audit trail.
          </>
        ) : null}
      />
    </div>
  );
}
