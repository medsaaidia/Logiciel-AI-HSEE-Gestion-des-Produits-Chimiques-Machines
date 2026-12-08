'use client';
import Link from 'next/link';
import { useLang } from '@/components/lang';
import { fetchOk } from '@/lib/fetcher';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Icon } from '@/components/icons';
import { SdsUploadModal } from '@/components/sds/UploadModal';
import {
  Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Field, Input, Modal,
  SearchInput, Select, StatusPill, TableSkeleton, Tabs, useToast,
} from '@/components/ui';
import { canEdit, canManage } from '@/lib/roles';
import { bytesLabel, cn, daysUntil, formatDate, relativeTime, sdsStatus } from '@/lib/utils';

export default function SdsClient({ role, userName }: { role: string; userName: string }) {
  const { tr } = useLang();
  const toast = useToast();
  const editable = canEdit(role as any);
  const manageable = canManage(role as any);

  const [tab, setTab] = useState('docs');
  const [items, setItems] = useState<any[]>([]);
  const [uncovered, setUncovered] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [lang, setLang] = useState('');

  const [uploadFor, setUploadFor] = useState<any | null>(null);
  const [editing, setEditing] = useState<any | null>(null);
  const [replacement, setReplacement] = useState<File | null>(null);
  const [edraft, setEdraft] = useState<any>({});
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<any | null>(null);
  const [delBusy, setDelBusy] = useState(false);

  const load = useCallback(() => {
    setLoading(true); setError('');
    fetchOk('/api/sds')
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('Failed to load SDS library'))))
      .then(d => { setItems(d.items ?? []); setUncovered(d.uncovered ?? []); })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);

  const filtered = useMemo(() => items.filter(d => {
    if (status && d.effective_status !== status) return false;
    if (lang && d.language !== lang) return false;
    if (!q.trim()) return true;
    const t = q.toLowerCase();
    return `${d.title} ${d.chemical_name} ${d.chemical_ref} ${d.cas_number} ${d.issuer} ${d.file_name}`.toLowerCase().includes(t);
  }), [items, q, status, lang]);

  const stats = useMemo(() => ({
    total: items.length,
    current: items.filter(i => i.effective_status === 'current').length,
    expiring: items.filter(i => i.effective_status === 'expiring').length,
    expired: items.filter(i => i.effective_status === 'expired').length,
    uncovered: uncovered.length,
  }), [items, uncovered]);

  const openEdit = (d: any) => {
    setReplacement(null);
    setEditing(d);
    setEdraft({ title: d.title, version: d.version, language: d.language, issuer: d.issuer, issue_date: d.issue_date, expiry_date: d.expiry_date, status: d.status });
  };

  const saveEdit = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      const form = new FormData();
      Object.entries(edraft).forEach(([k,v]) => form.append(k, String(v ?? '')));
      if (replacement) form.append('file', replacement);
      const res = await fetch(`/api/sds/${editing.id}`, { method: 'PUT', body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.warning('FDS actualisée — vérification requise', (data.sync?.warnings || []).join(' '));
      setEditing(null);
      load();
    } catch (e: any) { toast.error('Update failed', e.message); } finally { setBusy(false); }
  };

  const doDelete = async () => {
    if (!deleting) return;
    setDelBusy(true);
    try {
      const res = await fetch(`/api/sds/${deleting.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success('SDS removed', deleting.file_name);
      setItems(prev => prev.filter(i => i.id !== deleting.id));
      setDeleting(null);
      setTimeout(load, 200);
    } catch (e: any) { toast.error('Delete failed', e.message); setDeleting(null); }
    finally { setDelBusy(false); }
  };

  const startUpload = (chem?: any) => setUploadFor(chem ?? { id: 0 });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">SDS / MSDS library</h2>
          <p className="text-[13px] text-slate-500 mt-0.5">
            {loading ? 'Loading documents…' : `${stats.total} documents · ${stats.current} current · ${stats.expiring} expiring · ${stats.expired} expired`}
          </p>
        </div>
        {editable ? (
          <div className="flex gap-2">
            <Button variant="secondary" icon="plus" onClick={() => setTab('coverage')}>Check coverage</Button>
            <Button icon="upload" onClick={() => startUpload()}>Upload SDS</Button>
          </div>
        ) : null}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Stat label="Documents" value={stats.total} tone="brand" />
        <Stat label="Current (>60d)" value={stats.current} tone="green" />
        <Stat label="Expiring ≤60d" value={stats.expiring} tone="amber" />
        <Stat label="Expired" value={stats.expired} tone="red" />
        <Stat label="Chemicals without SDS" value={stats.uncovered} tone={stats.uncovered ? 'red' : 'green'} />
      </div>

      <Tabs active={tab} onChange={setTab} tabs={[
        { id: 'docs', label: 'Documents', count: items.length },
        { id: 'coverage', label: 'Coverage gaps', count: uncovered.length },
      ]} />

      {tab === 'docs' ? (
        <>
          <Card padded={false} className="p-3 sm:p-4">
            <div className="flex flex-wrap gap-2.5 items-center">
              <SearchInput value={q} onChange={setQ} placeholder="Search title, product, CAS, issuer…" className="w-full sm:w-72" />
              <Select value={status} onChange={e => setStatus(e.target.value)} className="w-auto min-w-[140px]">
                <option value="">Any validity</option>
                <option value="current">Current</option>
                <option value="expiring">Expiring ≤60d</option>
                <option value="expired">Expired</option>
              </Select>
              <Select value={lang} onChange={e => setLang(e.target.value)} className="w-auto min-w-[120px]">
                <option value="">Any language</option>
                <option value="en">English</option>
                <option value="fr">Français</option>
                <option value="ar">العربية</option>
                <option value="multi">Multilingual</option>
              </Select>
              <span className="ml-auto text-[12px] text-slate-500 font-medium">{filtered.length} shown</span>
            </div>
          </Card>

          <Card padded={false} className="overflow-hidden">
            {loading ? <div className="p-5"><TableSkeleton rows={8} cols={6} /></div>
              : error ? <ErrorState message={error} onRetry={load} />
              : !filtered.length ? (
                <EmptyState icon="book" title={items.length ? 'No documents match' : 'The SDS library is empty'}
                  description={items.length ? 'Adjust the search or filters.' : 'Upload official supplier safety data sheets to centralise them.'}
                  action={editable ? <Button icon="upload" onClick={() => startUpload()}>Upload SDS</Button> : undefined} />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-[13px]">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500">
                      <tr>
                        <th scope="col" className="text-left font-bold px-5 py-2.5">Document</th>
                        <th scope="col" className="text-left font-bold px-3 py-2.5">Chemical</th>
                        <th scope="col" className="text-left font-bold px-3 py-2.5 hidden md:table-cell">Issuer</th>
                        <th scope="col" className="text-left font-bold px-3 py-2.5">Validity</th>
                        <th scope="col" className="text-left font-bold px-3 py-2.5 hidden lg:table-cell">Uploaded</th>
                        <th scope="col" className="px-5 py-2.5 text-right font-bold">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filtered.map(d => {
                        const dd = daysUntil(d.expiry_date);
                        return (
                          <tr key={d.id} className="group hover:bg-brand-50/40">
                            <td className="px-5 py-3">
                              <div className="flex items-center gap-3">
                                <span className="w-9 h-11 rounded-md bg-red-50 text-red-600 flex items-center justify-center text-[9.5px] font-black shrink-0 ring-1 ring-red-100">PDF</span>
                                <div className="min-w-0">
                                  <div className="font-bold text-slate-900 truncate max-w-[280px]">{d.title}</div>
                                  <div className="text-[11.5px] text-slate-400 truncate">v{d.version} · {d.language.toUpperCase()} · {bytesLabel(d.size)} · {d.file_name}</div>
                                </div>
                              </div>
                            </td>
                            <td className="px-3 py-3">
                              <Link href={`/chemicals/${d.chemical_id}`} className="font-semibold text-slate-800 hover:text-brand-700">{d.chemical_name}</Link>
                              <div className="text-[11.5px] text-slate-400 font-mono">{d.chemical_ref}{d.cas_number ? ` · ${d.cas_number}` : ''}</div>
                            </td>
                            <td className="px-3 py-3 hidden md:table-cell text-slate-600 text-[12.5px] max-w-[160px] truncate">{d.issuer || '—'}</td>
                            <td className="px-3 py-3">
                              <StatusPill status={d.effective_status} />
                              <div className={cn('text-[11px] mt-0.5 tabular', (dd ?? 0) < 0 ? 'text-red-600 font-semibold' : (dd ?? 999) <= 60 ? 'text-amber-600 font-semibold' : 'text-slate-400')}>
                                {d.expiry_date ? `${formatDate(d.expiry_date)}${dd !== null ? ` (${dd}d)` : ''}` : 'no expiry'}
                              </div>
                            </td>
                            <td className="px-3 py-3 hidden lg:table-cell">
                              <div className="text-[12.5px] text-slate-600">{d.uploaded_by || '—'}</div>
                              <div className="text-[11px] text-slate-400">{relativeTime(d.created_at)}</div>
                            </td>
                            <td className="px-5 py-3">
                              <div className="flex items-center justify-end gap-1.5 opacity-70 group-hover:opacity-100 transition-opacity">
                                <a href={`/api/sds/${d.id}?download=1`} target="_blank" rel="noreferrer"
                                  className="px-2 py-1.5 rounded-md text-[11.5px] font-bold text-brand-700 hover:bg-brand-50 inline-flex items-center gap-1"
                                  onClick={() => toast.info('Opening document', d.file_name)}>
                                  <Icon name="external" className="w-3.5 h-3.5" /> Open
                                </a>
                                {editable ? <button onClick={() => openEdit(d)} className="p-1.5 rounded-md text-slate-500 hover:text-brand-700 hover:bg-brand-50" title="Edit metadata"><Icon name="edit" className="w-4 h-4" /></button> : null}
                                {manageable ? <button onClick={() => setDeleting(d)} className="p-1.5 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50" title="Delete"><Icon name="trash" className="w-4 h-4" /></button> : null}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
          </Card>
        </>
      ) : (
        <Card padded={false} className="overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100">
            <h3 className="text-sm font-bold text-slate-900">Chemicals without any SDS document</h3>
            <p className="text-xs text-slate-500 mt-0.5">Regulatory requirement — every classified chemical must have a supplier SDS on file (OSHA 1910.1200 / CLP Art. 31).</p>
          </div>
          {loading ? <div className="p-5"><TableSkeleton rows={5} cols={4} /></div>
            : !uncovered.length ? (
              <EmptyState icon="check" title="Full SDS coverage 🎉" description="Every registered chemical has at least one SDS document on file."
                action={<Button variant="secondary" size="sm" onClick={() => setTab('docs')}>{tr("Retour aux documents")}</Button>} />
            ) : (
              <ul className="divide-y divide-slate-100">
                {uncovered.map(c => (
                  <li key={c.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                    <span className="w-8 h-8 rounded-lg bg-red-50 text-red-600 flex items-center justify-center shrink-0"><Icon name="alert" className="w-4 h-4" /></span>
                    <div className="grow min-w-0">
                      <Link href={`/chemicals/${c.id}`} className="font-bold text-slate-900 hover:text-brand-700">{c.name_en}</Link>
                      <div className="text-[11.5px] text-slate-400 font-mono">{c.ref}{c.cas_number ? ` · CAS ${c.cas_number}` : ''}</div>
                    </div>
                    <Badge color="red">SDS missing</Badge>
                    {editable ? <Button size="sm" icon="upload" onClick={() => startUpload(c)}>Upload SDS</Button> : null}
                  </li>
                ))}
              </ul>
            )}
        </Card>
      )}

      {/* upload modal — supports "pick chemical" mode when no id given */}
      {uploadFor ? (
        <PickChemicalModal
          open={uploadFor.id === 0}
          onClose={() => setUploadFor(null)}
          onPick={(c: any) => setUploadFor(c)}
        />
      ) : null}
      {uploadFor && uploadFor.id ? (
        <SdsUploadModal
          open
          onClose={() => setUploadFor(null)}
          chemicalId={uploadFor.id}
          chemicalName={uploadFor.name_en ?? uploadFor.chemical_name}
          onUploaded={() => load()}
        />
      ) : null}

      {/* edit metadata */}
      <Modal open={!!editing} onClose={() => setEditing(null)} size="md" title="Edit SDS metadata"
        subtitle={editing?.file_name}
        footer={<><Button variant="secondary" onClick={() => setEditing(null)} disabled={busy}>Cancel</Button>
          <Button onClick={saveEdit} loading={busy} icon="check">Save</Button></>}>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Remplacer le PDF (facultatif)" className="sm:col-span-2" hint="Le produit sera réanalysé selon la FDS courante."><Input type="file" accept="application/pdf,.pdf" onChange={e => setReplacement(e.target.files?.[0] ?? null)} /></Field>
          <Field label="Title" className="sm:col-span-2"><Input value={edraft.title ?? ''} onChange={e => setEdraft((d: any) => ({ ...d, title: e.target.value }))} /></Field>
          <Field label="Version"><Input value={edraft.version ?? ''} onChange={e => setEdraft((d: any) => ({ ...d, version: e.target.value }))} /></Field>
          <Field label="Language">
            <Select value={edraft.language ?? 'en'} onChange={e => setEdraft((d: any) => ({ ...d, language: e.target.value }))}>
              <option value="en">English</option><option value="fr">Français</option><option value="ar">العربية</option><option value="multi">Multilingual</option>
            </Select>
          </Field>
          <Field label="Issued by"><Input value={edraft.issuer ?? ''} onChange={e => setEdraft((d: any) => ({ ...d, issuer: e.target.value }))} /></Field>
          <Field label="Status">
            <Select value={edraft.status ?? 'current'} onChange={e => setEdraft((d: any) => ({ ...d, status: e.target.value }))}>
              <option value="current">Current</option><option value="draft">Draft</option><option value="expired">Expired</option>
            </Select>
          </Field>
          <Field label="Issue date"><Input type="date" value={edraft.issue_date ?? ''} onChange={e => setEdraft((d: any) => ({ ...d, issue_date: e.target.value }))} /></Field>
          <Field label="Expiry date" hint="drives alerts"><Input type="date" value={edraft.expiry_date ?? ''} onChange={e => setEdraft((d: any) => ({ ...d, expiry_date: e.target.value }))} /></Field>
        </div>
      </Modal>

      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} onConfirm={doDelete} busy={delBusy}
        title="Delete SDS document?"
        message={<>The document <b>{deleting?.file_name}</b> will be permanently removed from storage. This is recorded in the audit trail.</>} />
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone: 'brand' | 'green' | 'amber' | 'red' }) {
  const t = { brand: 'text-brand-600 ring-brand-100', green: 'text-emerald-600 ring-emerald-100', amber: 'text-amber-600 ring-amber-100', red: 'text-red-600 ring-red-100' }[tone];
  return (
    <div className="bg-white rounded-xl border border-slate-200/80 shadow-card p-3.5">
      <div className={cn('text-2xl font-extrabold tabular leading-none', t.split(' ')[0])}>{value}</div>
      <div className="text-[11.5px] font-semibold text-slate-500 mt-1.5">{label}</div>
    </div>
  );
}

/** Modal used by "Upload SDS" without a preselected chemical */
function PickChemicalModal({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (c: any) => void }) {
  const { tr } = useLang();
  const [items, setItems] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!open) return;
    fetchOk('/api/chemicals?limit=300')
      .then(r => r.json())
      .then(d => setItems(d.items ?? []))
      .finally(() => setLoading(false));
  }, [open]);
  const filtered = items.filter(c => !q || `${c.ref} ${c.name_en} ${c.cas_number}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Modal open={open} onClose={onClose} title="Which chemical is this SDS for?" subtitle="Search and pick the product"
      footer={<Button variant="secondary" onClick={onClose}>Cancel</Button>}>
      <SearchInput value={q} onChange={setQ} placeholder="Search product or CAS…" className="mb-3" />
      <div className="max-h-[340px] overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
        {loading ? <div className="p-4"><div className="skeleton h-4 w-full mb-2" /><div className="skeleton h-4 w-3/4 mb-2" /><div className="skeleton h-4 w-5/6" /></div>
          : !filtered.length ? <div className="px-4 py-6 text-center text-xs text-slate-500">{tr("Aucun produit trouvé.")}</div>
          : filtered.map(c => (
            <button key={c.id} onClick={() => onPick(c)} className="w-full text-left px-4 py-2.5 hover:bg-brand-50 flex items-center justify-between gap-3">
              <span>
                <span className="block text-[13px] font-semibold text-slate-800">{c.name_en}</span>
                <span className="block text-[11px] text-slate-400 font-mono">{c.ref}{c.cas_number ? ` · ${c.cas_number}` : ''}</span>
              </span>
              {c.sds_expiry ? <StatusPill status={sdsStatus(c.sds_expiry)} /> : <Badge color="red">no SDS</Badge>}
            </button>
          ))}
      </div>
    </Modal>
  );
}
