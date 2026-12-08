'use client';
import Link from 'next/link';
import { useLang } from '@/components/lang';
import { fetchOk, fetchPages, timeoutSignal } from '@/lib/fetcher';
import { useSite } from '@/lib/use-site';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Icon } from '@/components/icons';
import {
  Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Field, Input, Modal,
  Pagination, SearchInput, Select, StatusPill, TableSkeleton, Tabs, Textarea, useToast,
} from '@/components/ui';
import { canEdit, canEditStock, canManage } from '@/lib/roles';
import { AiAsk } from '@/components/ai-ask';
import { cn, daysUntil, downloadText, formatDate, formatQty, relativeTime, toCsv } from '@/lib/utils';
import type { LocationRow } from '@/lib/types';

interface StockRow {
  id: number; chemical_id: number; chemical_name: string; chemical_ref: string; hazard_level: string;
  location_id: number; location_code: string; location_name: string; site_code?: string;
  batch_no: string; quantity: number; unit: string; min_level: number;
  expiry_date: string | null; status: string; notes: string; updated_at: string; updated_by: string;
}

const PAGE = 12;

function effectiveStatus(r: StockRow): string {
  if (r.status === 'waste' || r.status === 'quarantine') return r.status;
  if (r.expiry_date && daysUntil(r.expiry_date)! < 0) return 'expired';
  if (r.min_level > 0 && r.quantity <= r.min_level) return 'low';
  return 'ok';
}

export default function InventoryClient({ locations, role, userName, userId }: { locations: LocationRow[]; role: string; userName: string; userId: number }) {
  const { tr } = useLang();
  const toast = useToast();
  const search = useSearchParams();
  const editable = canEditStock(role as any);
   // a zone responsible may enter stock and edit products
  const manageable = canManage(role as any);

  const [tab, setTab] = useState('stock');
  const [rows, setRows] = useState<StockRow[]>([]);
  const [movements, setMovements] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [site] = useSite();
  const [loc, setLoc] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);

  const [createOpen, setCreateOpen] = useState(false);
  const [chemOptions, setChemOptions] = useState<any[] | null>(null);
  const [draft, setDraft] = useState<any>({ chemical_id: '', location_id: '', batch_no: '', quantity: '', unit: 'L', min_level: '', expiry_date: '', notes: '' });
  const [busy, setBusy] = useState(false);

  const [adjustRow, setAdjustRow] = useState<StockRow | null>(null);
  const [adj, setAdj] = useState({ type: 'issue', quantity: '', note: '' });
  const [editRow, setEditRow] = useState<StockRow | null>(null);
  const [editDraft, setEditDraft] = useState<any>({});
  const [deleting, setDeleting] = useState<StockRow | null>(null);
  const [delBusy, setDelBusy] = useState(false);

  const load = useCallback(() => {
    setLoading(true); setError('');
    Promise.all([
      fetchOk('/api/inventory').then(r => r.json()),
      fetchOk('/api/movements').then(r => r.json()),
    ])
      .then(([a, b]) => { setRows(a.items ?? []); setMovements(b.items ?? []); })
      .catch(e => setError(e.message || 'Failed to load inventory'))
      .finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);

  // deep-links from the dashboard
  useEffect(() => {
    const s = search.get('status');
    if (s) { setStatus(s); setTab('stock'); }
    if (search.get('tab') === 'movements') setTab('movements');
  }, [search]);

  const filtered = useMemo(() => rows.filter(r => {
    if ((r as any).site_code !== site) return false;
    if (loc && String(r.location_id) !== loc) return false;
    if (status && effectiveStatus(r) !== status) return false;
    if (!q.trim()) return true;
    const t = q.toLowerCase();
    return `${r.chemical_name} ${r.chemical_ref} ${r.batch_no} ${r.location_code}`.toLowerCase().includes(t);
  }), [rows, q, loc, status, site]);

  useEffect(() => setPage(1), [q, loc, status, tab]);

  const stats = useMemo(() => {
    const live = rows.filter(r => r.status !== 'waste');
    return {
      lines: rows.length,
      low: rows.filter(r => effectiveStatus(r) === 'low').length,
      expired: rows.filter(r => effectiveStatus(r) === 'expired').length,
      waste: rows.filter(r => r.status === 'waste').length,
      quarantine: rows.filter(r => r.status === 'quarantine').length,
      totalValue: live.reduce((s, r) => s + r.quantity, 0),
    };
  }, [rows]);

  const loadChemicals = () => {
    if (chemOptions) return;
    // idem : la liste déroulante des produits ne doit pas s'arrêter au plafond d'une seule réponse
    fetchPages('/api/chemicals', { pageSize: 200 })
      .then(d => setChemOptions(d.items))
      .catch(() => toast.error('Could not load chemicals'));
  };

  const set = (k: string, v: any) => setDraft((d: any) => ({ ...d, [k]: v }));

  const createLine = async () => {
    if (!draft.chemical_id || !draft.location_id) { toast.warning('Chemical and location are required'); return; }
    setBusy(true);
    try {
      const res = await fetch('/api/inventory', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success('Stock line created', `Batch ${draft.batch_no || '—'}`);
      setCreateOpen(false);
      setDraft({ chemical_id: '', location_id: '', batch_no: '', quantity: '', unit: 'L', min_level: '', expiry_date: '', notes: '' });
      load();
    } catch (e: any) { toast.error('Create failed', e.message); } finally { setBusy(false); }
  };

  const applyAdjust = async () => {
    if (!adjustRow) return;
    const n = Number(adj.quantity);
    if (!Number.isFinite(n) || n < 0) { toast.warning('Enter a valid quantity'); return; }
    const isSet = adj.type === 'adjust';
    if (!isSet && n <= 0) { toast.warning('Quantity must be > 0'); return; }
    setBusy(true);
    // optimistic
    const snapshot = rows;
    setRows(prev => prev.map(r => r.id === adjustRow.id
      ? { ...r, quantity: isSet ? n : adj.type === 'receive' ? r.quantity + n : r.quantity - n, updated_at: new Date().toISOString(), updated_by: userName }
      : r));
    try {
      const res = await fetch(`/api/inventory/${adjustRow.id}/movements`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: adj.type, quantity: n, note: adj.note, mode: isSet ? 'set' : undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success('Movement recorded', `${adj.type} ${n} ${adjustRow.unit}`);
      setAdjustRow(null);
      setAdj({ type: 'issue', quantity: '', note: '' });
      setTimeout(load, 250);
    } catch (e: any) {
      setRows(snapshot);
      toast.error('Movement failed', e.message);
      setAdjustRow(null);
    } finally { setBusy(false); }
  };

  const saveEdit = async () => {
    if (!editRow) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/inventory/${editRow.id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editDraft),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success('Stock line updated');
      setEditRow(null);
      load();
    } catch (e: any) { toast.error('Update failed', e.message); } finally { setBusy(false); }
  };

  const doDelete = async () => {
    if (!deleting) return;
    setDelBusy(true);
    const snapshot = rows;
    setRows(prev => prev.filter(r => r.id !== deleting.id));
    try {
      const res = await fetch(`/api/inventory/${deleting.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success('Stock line deleted', deleting.chemical_ref);
      setDeleting(null);
    } catch (e: any) {
      setRows(snapshot);
      toast.error('Delete failed', e.message);
      setDeleting(null);
    } finally { setDelBusy(false); }
  };

  const pageItems = filtered.slice((page - 1) * PAGE, page * PAGE);
  const locById = (id: number) => locations.find(l => l.id === id);

  const [luxBusy, setLuxBusy] = useState(false);
  const exportLux = async () => {
    setLuxBusy(true);
    try {
      const r = await fetchOk(`/api/inventory/green-export?site=${encodeURIComponent(site)}`, { signal: timeoutSignal(180000) });
      if (!r.ok) { const body = await r.json().catch(() => ({})); throw new Error(body.error || `Erreur serveur (${r.status})`); }
      const blob = await r.blob(); const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url;
      a.download = `${site}_green_chemical_inventory.xlsx`; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e: any) { toast.error('Export Luxshare impossible', e.message); }
    finally { setLuxBusy(false); }
  };

  const exportCsv = () => {
    downloadText(`leoni-stock-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(
      ['Chemical', 'Ref', 'Location', 'Batch', 'Qty', 'Unit', 'Min', 'Expiry', 'Status', 'Updated by'],
      filtered.map(r => [r.chemical_name, r.chemical_ref, r.location_code, r.batch_no, r.quantity, r.unit, r.min_level, r.expiry_date ?? '', effectiveStatus(r), r.updated_by])
    ));
    toast.info('CSV exported', `${filtered.length} lines`);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">Stock & movements</h2>
            <AiAsk kind="inventory" question="Quels lots sont sous le seuil d’alerte ou proches de la péremption ?" />
          </div>
          <p className="text-[13px] text-slate-500 mt-0.5">
            {loading ? 'Loading…' : `${stats.lines} stock lines · ${stats.low} low · ${stats.expired} expired · ${stats.waste} waste drums`}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" icon="download" loading={luxBusy} onClick={exportLux}>Export Excel Luxshare — {site}</Button>
          <Button variant="secondary" icon="download" onClick={exportCsv} disabled={loading || !filtered.length}>Export CSV</Button>
          {editable ? (
            <Button icon="plus" onClick={() => { loadChemicals(); setCreateOpen(true); }}>New stock line</Button>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <MiniStat label="Stock lines" value={stats.lines} tone="brand" icon="box" />
        <MiniStat label="Low stock" value={stats.low} tone={stats.low ? 'amber' : 'green'} icon="alert" />
        <MiniStat label="Expired batches" value={stats.expired} tone={stats.expired ? 'red' : 'green'} icon="clock" />
        <MiniStat label="Waste staged" value={stats.waste} tone="cyan" icon="trashWaste" />
        <MiniStat label="Quarantined" value={stats.quarantine} tone={stats.quarantine ? 'red' : 'green'} icon="shield" />
      </div>

      <Tabs active={tab} onChange={setTab} tabs={[
        { id: 'stock', label: 'Stock lines', count: rows.length },
        { id: 'movements', label: 'Movement history', count: movements.length },
      ]} />

      {tab === 'stock' ? (
        <>
          <Card padded={false} className="p-3 sm:p-4">
            <div className="flex flex-wrap gap-2.5 items-center">
              <SearchInput value={q} onChange={setQ} placeholder="Search chemical, batch…" className="w-full sm:w-72" />
              <Select value={loc} onChange={e => setLoc(e.target.value)} className="w-auto min-w-[150px]">
                <option value="">{tr("Tous les emplacements")}</option>
                {locations.map(l => <option key={l.id} value={l.id}>{l.code}</option>)}
              </Select>
              <Select value={status} onChange={e => setStatus(e.target.value)} className="w-auto min-w-[140px]">
                <option value="">Any status</option>
                <option value="ok">OK</option>
                <option value="low">Low stock</option>
                <option value="expired">Expired</option>
                <option value="waste">Waste</option>
                <option value="quarantine">Quarantine</option>
              </Select>
              {(q || loc || status) ? <Button variant="ghost" size="sm" icon="x" onClick={() => { setQ(''); setLoc(''); setStatus(''); }}>Clear</Button> : null}
              <span className="ml-auto text-[12px] text-slate-500 font-medium">{filtered.length} lines</span>
            </div>
          </Card>

          <Card padded={false} className="overflow-hidden">
            {loading ? <div className="p-5"><TableSkeleton rows={8} cols={6} /></div>
              : error ? <ErrorState message={error} onRetry={load} />
              : !filtered.length ? (
                <EmptyState icon="box" title={rows.length ? 'No stock lines match' : 'No inventory yet'}
                  description={rows.length ? 'Adjust filters to see more.' : 'Record the first received batch to activate inventory tracking.'}
                  action={editable && !rows.length ? <Button icon="plus" onClick={() => { loadChemicals(); setCreateOpen(true); }}>New stock line</Button>
                    : <Button variant="secondary" size="sm" onClick={() => { setQ(''); setLoc(''); setStatus(''); }}>{tr("Effacer les filtres")}</Button>} />
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-[13px]">
                      <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500">
                        <tr>
                          <th scope="col" className="text-left font-bold px-5 py-2.5">Chemical / Batch</th>
                          <th scope="col" className="text-left font-bold px-3 py-2.5">Location</th>
                          <th scope="col" className="text-left font-bold px-3 py-2.5">Quantity</th>
                          <th scope="col" className="text-left font-bold px-3 py-2.5 hidden md:table-cell">Expiry</th>
                          <th scope="col" className="text-left font-bold px-3 py-2.5">Status</th>
                          <th scope="col" className="px-5 py-2.5 text-right font-bold">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {pageItems.map(r => {
                          const st = effectiveStatus(r);
                          const pct = r.min_level > 0 ? Math.min(100, (r.quantity / (r.min_level * 2 || 1)) * 100) : 60;
                          return (
                            <tr key={r.id} className="group hover:bg-brand-50/40">
                              <td className="px-5 py-3">
                                <Link href={`/chemicals/${r.chemical_id}`} className="font-bold text-slate-900 hover:text-brand-700">{r.chemical_name}</Link>
                                <div className="text-[11.5px] text-slate-400 font-mono">{r.chemical_ref}{r.batch_no ? ` · batch ${r.batch_no}` : ''}</div>
                              </td>
                              <td className="px-3 py-3"><Badge color="slate">{r.location_code}</Badge></td>
                              <td className="px-3 py-3">
                                <div className="flex items-baseline gap-1.5">
                                  <span className={cn('font-extrabold tabular', st === 'low' ? 'text-amber-600' : 'text-slate-900')}>{formatQty(r.quantity)}</span>
                                  <span className="text-[11.5px] text-slate-400">{r.unit}</span>
                                  {r.min_level > 0 ? <span className="text-[10.5px] text-slate-400">/ min {formatQty(r.min_level)}</span> : null}
                                </div>
                                <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden mt-1 w-28">
                                  <div className={cn('h-full rounded-full', st === 'low' ? 'bg-amber-500' : 'bg-brand-500')} style={{ width: `${pct}%` }} />
                                </div>
                              </td>
                              <td className="px-3 py-3 hidden md:table-cell tabular text-slate-600">{r.expiry_date ? formatDate(r.expiry_date) : '—'}</td>
                              <td className="px-3 py-3"><StatusPill status={st} /></td>
                              <td className="px-5 py-3">
                                <div className="flex items-center justify-end gap-1 opacity-60 group-hover:opacity-100 transition-opacity">
                                  {editable ? (
                                    <button onClick={() => { setAdjustRow(r); setAdj({ type: 'issue', quantity: '', note: '' }); }}
                                      className="px-2 py-1.5 rounded-md text-[11.5px] font-bold text-brand-700 hover:bg-brand-50" title="Record movement">
                                      <Icon name="refresh" className="w-4 h-4" />
                                    </button>
                                  ) : null}
                                  {editable ? (
                                    <button onClick={() => { setEditRow(r); setEditDraft({ batch_no: r.batch_no, min_level: r.min_level, expiry_date: r.expiry_date ?? '', status: r.status, location_id: r.location_id, notes: r.notes }); }}
                                      className="p-1.5 rounded-md text-slate-500 hover:text-brand-700 hover:bg-brand-50" title="Edit line"><Icon name="edit" className="w-4 h-4" /></button>
                                  ) : null}
                                  {manageable ? (
                                    <button onClick={() => setDeleting(r)} className="p-1.5 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50" title="Delete"><Icon name="trash" className="w-4 h-4" /></button>
                                  ) : null}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="px-5 pb-4"><Pagination page={page} total={filtered.length} limit={PAGE} onPage={setPage} /></div>
                </>
              )}
          </Card>
        </>
      ) : (
        <Card padded={false} className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="text-left font-bold px-5 py-2.5">Type</th>
                  <th scope="col" className="text-left font-bold px-3 py-2.5">Chemical</th>
                  <th scope="col" className="text-left font-bold px-3 py-2.5">Δ Qty</th>
                  <th scope="col" className="text-left font-bold px-3 py-2.5 hidden md:table-cell">Location</th>
                  <th scope="col" className="text-left font-bold px-3 py-2.5">Note</th>
                  <th scope="col" className="text-left font-bold px-3 py-2.5 hidden sm:table-cell">By</th>
                  <th scope="col" className="text-left font-bold px-5 py-2.5 hidden md:table-cell">When</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? <tr><td colSpan={7} className="p-5"><TableSkeleton rows={6} cols={5} /></td></tr>
                  : !movements.length ? <tr><td colSpan={7}><EmptyState icon="refresh" title="No movements recorded" description="Receiving, issuing and adjusting stock creates an auditable movement trail." /></td></tr>
                  : movements.map(m => (
                    <tr key={m.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-2.5">
                        <Badge color={m.type === 'receive' ? 'green' : m.type === 'issue' ? 'blue' : m.type === 'dispose' ? 'red' : m.type === 'transfer' ? 'purple' : 'amber'}>{m.type}</Badge>
                      </td>
                      <td className="px-3 py-2.5">
                        <Link href={`/chemicals/${m.chemical_id}`} className="font-semibold text-slate-800 hover:text-brand-700">{m.chemical_name}</Link>
                        <div className="text-[11px] text-slate-400 font-mono">{m.chemical_ref}</div>
                      </td>
                      <td className={cn('px-3 py-2.5 font-extrabold tabular', m.quantity >= 0 ? 'text-emerald-700' : 'text-red-600')}>
                        {m.quantity >= 0 ? '+' : ''}{formatQty(m.quantity)} <span className="font-medium text-slate-400">{m.unit}</span>
                      </td>
                      <td className="px-3 py-2.5 hidden md:table-cell"><Badge color="slate">{m.location_code ?? '—'}</Badge></td>
                      <td className="px-3 py-2.5 text-slate-600 text-[12.5px] max-w-[260px] truncate">{m.note || '—'}</td>
                      <td className="px-3 py-2.5 text-slate-500 hidden sm:table-cell">{m.user_name}</td>
                      <td className="px-5 py-2.5 text-slate-400 text-[12px] hidden md:table-cell whitespace-nowrap">{relativeTime(m.created_at)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* create stock line */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="New stock line" subtitle="Record a received batch at a storage location"
        footer={<><Button variant="secondary" onClick={() => setCreateOpen(false)} disabled={busy}>Cancel</Button>
          <Button onClick={createLine} loading={busy} icon="check">Create line</Button></>}>
        {!chemOptions ? (
          <div className="space-y-3 py-2"><div className="skeleton h-10 w-full" /><div className="skeleton h-10 w-full" /><div className="skeleton h-10 w-1/2" /></div>
        ) : (
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Chemical" required className="sm:col-span-2">
              <Select value={draft.chemical_id} onChange={e => {
                const c = chemOptions.find(x => x.id === Number(e.target.value));
                set('chemical_id', e.target.value);
                if (c) set('unit', c.unit);
              }}>
                <option value="">— select product —</option>
                {chemOptions.map(c => <option key={c.id} value={c.id}>{c.ref} — {c.name_en}</option>)}
              </Select>
            </Field>
            <Field label="Location" required>
              <Select value={draft.location_id} onChange={e => set('location_id', e.target.value)}>
                <option value="">— select —</option>
                {locations.map(l => <option key={l.id} value={l.id}>{l.code} — {l.name}</option>)}
              </Select>
            </Field>
            <Field label="Batch / lot number"><Input value={draft.batch_no} onChange={e => set('batch_no', e.target.value)} placeholder="L-2026-001" /></Field>
            <Field label="Quantity" required>
              <div className="flex gap-2">
                <Input type="number" min={0} step="any" value={draft.quantity} onChange={e => set('quantity', e.target.value)} placeholder="0" />
                <Select value={draft.unit} onChange={e => set('unit', e.target.value)} className="w-28">
                  {['L', 'kg', 'g', 'units', 'cyl', 'boxes'].map(u => <option key={u}>{u}</option>)}
                </Select>
              </div>
            </Field>
            <Field label="Minimum level"><Input type="number" min={0} step="any" value={draft.min_level} onChange={e => set('min_level', e.target.value)} placeholder="10" /></Field>
            <Field label="Expiry date"><Input type="date" value={draft.expiry_date} onChange={e => set('expiry_date', e.target.value)} /></Field>
            <Field label="Notes" className="sm:col-span-2"><Textarea value={draft.notes} onChange={e => set('notes', e.target.value)} placeholder="PO number, condition on arrival…" /></Field>
          </div>
        )}
      </Modal>

      {/* movement modal */}
      <Modal open={!!adjustRow} onClose={() => setAdjustRow(null)} size="sm"
        title="Record movement" subtitle={adjustRow ? `${adjustRow.chemical_name} · ${adjustRow.location_code} · on hand ${formatQty(adjustRow.quantity)} ${adjustRow.unit}` : ''}
        footer={<><Button variant="secondary" onClick={() => setAdjustRow(null)} disabled={busy}>Cancel</Button>
          <Button onClick={applyAdjust} loading={busy} icon="check">Record</Button></>}>
        <div className="space-y-4">
          <Field label="Movement type">
            <Select value={adj.type} onChange={e => setAdj(a => ({ ...a, type: e.target.value }))}>
              <option value="receive">Receive (+)</option>
              <option value="issue">Issue / consume (−)</option>
              <option value="adjust">{tr("Ajuster à une valeur absolue")}</option>
              <option value="dispose">Dispose / waste out (−)</option>
            </Select>
          </Field>
          <Field label={`Quantity ${adj.type === 'adjust' ? '(new total)' : ''}`} required>
            <Input type="number" min={0} step="any" value={adj.quantity} onChange={e => setAdj(a => ({ ...a, quantity: e.target.value }))}
              placeholder={adj.type === 'adjust' ? String(adjustRow?.quantity ?? '') : '0'} />
          </Field>
          <Field label="Note" hint="goes to audit trail">
            <Input value={adj.note} onChange={e => setAdj(a => ({ ...a, note: e.target.value }))} placeholder={adj.type === 'issue' ? 'Issued to line L3' : adj.type === 'dispose' ? 'Transferred to WST-W1 drum' : 'Delivery note 4500…'} />
          </Field>
        </div>
      </Modal>

      {/* edit line */}
      <Modal open={!!editRow} onClose={() => setEditRow(null)} size="md" title="Edit stock line"
        subtitle={editRow ? `${editRow.chemical_ref} · ${editRow.location_code}` : ''}
        footer={<><Button variant="secondary" onClick={() => setEditRow(null)} disabled={busy}>Cancel</Button>
          <Button onClick={saveEdit} loading={busy} icon="check">Save</Button></>}>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Batch number"><Input value={editDraft.batch_no ?? ''} onChange={e => setEditDraft((d: any) => ({ ...d, batch_no: e.target.value }))} /></Field>
          <Field label="Location">
            <Select value={editDraft.location_id ?? ''} onChange={e => setEditDraft((d: any) => ({ ...d, location_id: Number(e.target.value) }))}>
              {locations.map(l => <option key={l.id} value={l.id}>{l.code}</option>)}
            </Select>
          </Field>
          <Field label="Minimum level"><Input type="number" min={0} step="any" value={editDraft.min_level ?? 0} onChange={e => setEditDraft((d: any) => ({ ...d, min_level: e.target.value }))} /></Field>
          <Field label="Expiry date"><Input type="date" value={editDraft.expiry_date ?? ''} onChange={e => setEditDraft((d: any) => ({ ...d, expiry_date: e.target.value }))} /></Field>
          <Field label="Status">
            <Select value={editDraft.status ?? 'ok'} onChange={e => setEditDraft((d: any) => ({ ...d, status: e.target.value }))}>
              <option value="ok">OK</option><option value="quarantine">Quarantine</option><option value="waste">Waste (staged)</option>
            </Select>
          </Field>
          <Field label="Notes" className="sm:col-span-2"><Textarea value={editDraft.notes ?? ''} onChange={e => setEditDraft((d: any) => ({ ...d, notes: e.target.value }))} /></Field>
        </div>
      </Modal>

      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} onConfirm={doDelete} busy={delBusy}
        title="Delete stock line?"
        message={<>Remove batch <b>{deleting?.batch_no || '#' + deleting?.id}</b> of {deleting?.chemical_ref}? The quantity will be deducted from the chemical total and the action audited.</>} />
    </div>
  );
}

function MiniStat({ label, value, tone, icon }: { label: string; value: number; tone: 'brand' | 'amber' | 'red' | 'green' | 'cyan'; icon: string }) {
  const tones = {
    brand: 'bg-brand-50 text-brand-600', amber: 'bg-amber-50 text-amber-600',
    red: 'bg-red-50 text-red-600', green: 'bg-emerald-50 text-emerald-600', cyan: 'bg-cyan-50 text-cyan-600',
  }[tone];
  return (
    <div className="bg-white rounded-xl border border-slate-200/80 shadow-card p-3.5 flex items-center gap-3">
      <span className={cn('w-9 h-9 rounded-lg flex items-center justify-center shrink-0', tones)}><Icon name={icon} className="w-[18px] h-[18px]" /></span>
      <div className="min-w-0">
        <div className="text-xl font-extrabold text-slate-900 leading-none tabular">{value}</div>
        <div className="text-[11.5px] font-semibold text-slate-500 mt-0.5 truncate">{label}</div>
      </div>
    </div>
  );
}
