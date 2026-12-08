'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLang } from '@/components/lang';
import { fetchOk } from '@/lib/fetcher';
import { Icon } from '@/components/icons';
import {
  Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Field, Input, Modal,
  RatingStars, SearchInput, Select, StatusPill, TableSkeleton, Textarea, useToast,
} from '@/components/ui';
import { canEdit, canManage } from '@/lib/roles';
import { downloadText, toCsv } from '@/lib/utils';
import type { Supplier } from '@/lib/types';

const BLANK = { code: '', name: '', contact: '', email: '', phone: '', address: '', country: '', website: '', certification: '', rating: 3, status: 'active', notes: '' };

type Row = Supplier & { chem_count: number };

export default function SuppliersClient({ role, userName, userId }: { role: string; userName: string; userId: number }) {
  const { tr } = useLang();
  const toast = useToast();
  const editable = canEdit(role as any);
  const manageable = canManage(role as any);

  const [items, setItems] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);
  const [draft, setDraft] = useState<any>(BLANK);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const [delBusy, setDelBusy] = useState(false);

  const load = useCallback(() => {
    setLoading(true); setError('');
    fetchOk('/api/suppliers')
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('Failed to load suppliers'))))
      .then(d => setItems(d.items ?? []))
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);

  const filtered = useMemo(() => items.filter(s => {
    if (status && s.status !== status) return false;
    if (!q.trim()) return true;
    const t = q.toLowerCase();
    return `${s.code} ${s.name} ${s.contact} ${s.country} ${s.certification}`.toLowerCase().includes(t);
  }), [items, q, status]);

  const set = (k: string, v: any) => setDraft((d: any) => ({ ...d, [k]: v }));

  const openCreate = () => { setEditing(null); setDraft(BLANK); setFormOpen(true); };
  const openEdit = (s: Row) => { setEditing(s); setDraft({ ...BLANK, ...s }); setFormOpen(true); };

  const save = async () => {
    if (!draft.name.trim()) { toast.warning('Supplier name is required'); return; }
    setBusy(true);
    try {
      const res = await fetch(editing ? `/api/suppliers/${editing.id}` : '/api/suppliers', {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...draft, created_by: userName, created_by_id: userId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success(editing ? 'Supplier updated' : 'Supplier created', draft.name);
      setFormOpen(false);
      load();
    } catch (e: any) {
      toast.error('Save failed', e.message);
    } finally { setBusy(false); }
  };

  const doDelete = async () => {
    if (!deleting) return;
    setDelBusy(true);
    try {
      const res = await fetch(`/api/suppliers/${deleting.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success('Supplier deleted', deleting.name);
      setItems(prev => prev.filter(s => s.id !== deleting.id));
      setDeleting(null);
    } catch (e: any) {
      toast.error('Cannot delete supplier', e.message);
      setDeleting(null);
    } finally { setDelBusy(false); }
  };

  const exportCsv = () => {
    const headers = ['Code', 'Name', 'Contact', 'Email', 'Phone', 'Country', 'Certification', 'Rating', 'Status', 'Chemicals'];
    downloadText(`leoni-suppliers-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(headers, filtered.map(s => [s.code, s.name, s.contact, s.email, s.phone, s.country, s.certification, s.rating, s.status, s.chem_count])));
    toast.info('CSV exported', `${filtered.length} suppliers`);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">Suppliers</h2>
          <p className="text-[13px] text-slate-500 mt-0.5">{loading ? 'Loading…' : `${items.length} approved chemical suppliers & distributors`}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" icon="download" onClick={exportCsv} disabled={loading || !filtered.length}>Export CSV</Button>
          {editable ? <Button icon="plus" onClick={openCreate}>New supplier</Button> : null}
        </div>
      </div>

      <Card padded={false} className="p-3 sm:p-4">
        <div className="flex flex-wrap gap-2.5 items-center">
          <SearchInput value={q} onChange={setQ} placeholder="Search name, country, certification…" className="w-full sm:w-72" />
          <Select value={status} onChange={e => setStatus(e.target.value)} className="w-auto min-w-[140px]">
            <option value="">Any status</option>
            <option value="active">Active</option>
            <option value="probation">Probation</option>
            <option value="blocked">Blocked</option>
          </Select>
          <span className="ml-auto text-[12px] text-slate-500 font-medium">{filtered.length} shown</span>
        </div>
      </Card>

      <Card padded={false} className="overflow-hidden">
        {loading ? <div className="p-5"><TableSkeleton rows={7} cols={6} /></div>
          : error ? <ErrorState message={error} onRetry={load} />
          : !filtered.length ? (
            <EmptyState icon="truck" title={items.length ? 'No suppliers match' : 'No suppliers yet'}
              description={items.length ? 'Adjust the search or filters.' : 'Add the approved vendors supplying your chemicals.'}
              action={editable && !items.length ? <Button icon="plus" onClick={openCreate}>{tr("Ajouter un fournisseur")}</Button> : <Button variant="secondary" size="sm" onClick={() => { setQ(''); setStatus(''); }}>{tr("Effacer les filtres")}</Button>} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th scope="col" className="text-left font-bold px-5 py-2.5">Supplier</th>
                    <th scope="col" className="text-left font-bold px-3 py-2.5 hidden md:table-cell">Contact</th>
                    <th scope="col" className="text-left font-bold px-3 py-2.5 hidden lg:table-cell">Certification</th>
                    <th scope="col" className="text-left font-bold px-3 py-2.5">Rating</th>
                    <th scope="col" className="text-left font-bold px-3 py-2.5">Status</th>
                    <th scope="col" className="text-left font-bold px-3 py-2.5 hidden sm:table-cell">Chemicals</th>
                    <th scope="col" className="px-5 py-2.5 text-right font-bold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map(s => (
                    <tr key={s.id} className="group hover:bg-brand-50/40">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <span className="w-9 h-9 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center font-black text-[12px] shrink-0">
                            {s.name.split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate">{s.name}</div>
                            <div className="text-[11.5px] text-slate-400 font-mono">{s.code} · {s.country || '—'}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 hidden md:table-cell">
                        <div className="text-[12.5px] text-slate-700">{s.contact || '—'}</div>
                        <div className="text-[11.5px] text-slate-400">{s.email || s.phone || ''}</div>
                      </td>
                      <td className="px-3 py-3 hidden lg:table-cell">
                        <div className="flex flex-wrap gap-1">
                          {s.certification ? s.certification.split(',').map((c, i) => <Badge key={i} color="blue">{c.trim()}</Badge>) : <span className="text-slate-400">—</span>}
                        </div>
                      </td>
                      <td className="px-3 py-3"><RatingStars value={s.rating} /></td>
                      <td className="px-3 py-3"><StatusPill status={s.status} /></td>
                      <td className="px-3 py-3 hidden sm:table-cell">
                        <Badge color="brand">{s.chem_count}</Badge>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center justify-end gap-1 opacity-60 group-hover:opacity-100 transition-opacity">
                          {editable ? <button onClick={() => openEdit(s)} className="p-1.5 rounded-md text-slate-500 hover:text-brand-700 hover:bg-brand-50" title="Edit"><Icon name="edit" className="w-4 h-4" /></button> : null}
                          {manageable ? <button onClick={() => setDeleting(s)} className="p-1.5 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50" title="Delete"><Icon name="trash" className="w-4 h-4" /></button> : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </Card>

      <Modal open={formOpen} onClose={() => setFormOpen(false)} size="lg"
        title={editing ? `Edit ${editing.name}` : 'New supplier'}
        subtitle="Approved vendor master data"
        footer={<><Button variant="secondary" onClick={() => setFormOpen(false)} disabled={busy}>Cancel</Button>
          <Button onClick={save} loading={busy} icon="check">{editing ? 'Save changes' : 'Create supplier'}</Button></>}>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Supplier code"><Input value={draft.code} onChange={e => set('code', e.target.value.toUpperCase())} placeholder="SUP-010" /></Field>
          <Field label="Company name" required><Input value={draft.name} onChange={e => set('name', e.target.value)} placeholder="Merck Sigma" /></Field>
          <Field label="Contact person"><Input value={draft.contact} onChange={e => set('contact', e.target.value)} placeholder="Sonia Haddad" /></Field>
          <Field label="Country"><Input value={draft.country} onChange={e => set('country', e.target.value)} placeholder="Germany / Tunisia" /></Field>
          <Field label="Email"><Input type="email" value={draft.email} onChange={e => set('email', e.target.value)} placeholder="orders@vendor.com" /></Field>
          <Field label="Phone"><Input value={draft.phone} onChange={e => set('phone', e.target.value)} placeholder="+49 …" /></Field>
          <Field label="Address" className="sm:col-span-2"><Input value={draft.address} onChange={e => set('address', e.target.value)} placeholder="Street, city, country" /></Field>
          <Field label="Website"><Input value={draft.website} onChange={e => set('website', e.target.value)} placeholder="https://…" /></Field>
          <Field label="Certifications" hint="comma separated"><Input value={draft.certification} onChange={e => set('certification', e.target.value)} placeholder="ISO 9001, ISO 14001" /></Field>
          <Field label="Status">
            <Select value={draft.status} onChange={e => set('status', e.target.value)}>
              <option value="active">Active</option><option value="probation">Probation</option><option value="blocked">Blocked</option>
            </Select>
          </Field>
          <Field label="Supplier rating">
            <div className="h-10 flex items-center gap-2">
              <RatingStars value={draft.rating} onChange={v => set('rating', v)} size="w-6 h-6" />
              <span className="text-sm font-bold text-slate-700">{draft.rating}/5</span>
            </div>
          </Field>
          <Field label="Notes" className="sm:col-span-2">
            <Textarea value={draft.notes} onChange={e => set('notes', e.target.value)} placeholder="Lead times, audit results, restrictions…" />
          </Field>
        </div>
      </Modal>

      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} onConfirm={doDelete} busy={delBusy}
        title="Delete supplier?"
        message={<>Supplier <b>{deleting?.name}</b> will be removed. Linked chemicals must be reassigned first.</>} />
    </div>
  );
}
