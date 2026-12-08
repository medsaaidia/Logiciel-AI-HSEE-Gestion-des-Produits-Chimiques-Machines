'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLang } from '@/components/lang';
import { fetchOk } from '@/lib/fetcher';
import { SITE_CODES } from '@/lib/sites';
import { useSite } from '@/lib/use-site';
import Link from 'next/link';
import { Icon } from '@/components/icons';
import {
  Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Field, Input, Modal,
  SearchInput, Select, StatusPill, Textarea, useToast,
} from '@/components/ui';
import { canEdit, canEditStock, canManage } from '@/lib/roles';
import { AiAsk } from '@/components/ai-ask';
import { cn } from '@/lib/utils';
import type { LocationRow } from '@/lib/types';

const BLANK = {
  code: '', site_code: 'WTNSB', name: '', building: '', zone: '', category: 'storage', capacity_units: 10,
  ventilation: 'Mechanical', fire_extinguisher: 'CO2 + Foam', spill_kit: true, secondary_containment: true,
  temp_min: 10, temp_max: 30, responsible: '', status: 'active', notes: '', manager_user_id: '',
};

/*
 * Each storage zone has one named responsible account (`manager_user_id`). That account
 * enters stock, sets the maximum quantity, creates or edits the products stored there, and
 * records the monthly count — inside its own zones only. Naming someone is an HSEE action;
 * the count itself is the responsible's.
 */
type Person = { id: number; name: string; email: string; role: string; site_code?: string; reachable?: boolean };
const ROLE_SHORT: Record<string, string> = { admin: 'Admin', country_manager: 'HSEE pays', hsee_manager: 'HSEE plante', supervisor: 'Superviseur', store_manager: 'Resp. stock', operator: 'Opérateur' };
type ReviewInfo = { period: string; status: string; updated_by?: string; updated_at?: string; items_checked?: number };

export default function LocationsClient({ role, userName, userId }: { role: string; userName: string; userId: number }) {
  const { tr } = useLang();
  const toast = useToast();
  const editable = canEdit(role as any);
  const canCount = canEditStock(role as any);
  const manageable = canManage(role as any);
  const [people, setPeople] = useState<Person[]>([]);
  const [reviews, setReviews] = useState<Record<number, ReviewInfo | null>>({});
  const [reviewBusy, setReviewBusy] = useState('');
  const [period, setPeriod] = useState('');

  const [items, setItems] = useState<(LocationRow & { chem_count: number; inv_count: number;
    manager_name?: string | null; manager_email?: string | null; review_status?: string | null })[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [site] = useSite();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<(LocationRow & any) | null>(null);
  const [draft, setDraft] = useState<any>(BLANK);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<LocationRow | null>(null);
  const [delBusy, setDelBusy] = useState(false);

  const load = useCallback(() => {
    setLoading(true); setError('');
    fetchOk('/api/locations')
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('Failed to load locations'))))
      .then(d => setItems(d.items ?? []))
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);

  // who can be named responsible of a zone (HSEE + supervisors of the visible plants)
  useEffect(() => {
    fetchOk('/api/locations/managers').then(r => (r.ok ? r.json() : { items: [] }))
      .then(d => setPeople(d.items ?? [])).catch(() => setPeople([]));
  }, []);

  const filtered = useMemo(() => items.filter(l => {
    if (l.site_code !== site) return false;
    if (category && l.category !== category) return false;
    if (!q.trim()) return true;
    const s = q.toLowerCase();
    return `${l.code} ${l.name} ${l.building} ${l.zone} ${l.responsible}`.toLowerCase().includes(s);
  }), [items, q, category, site]);

  /** the monthly count the zone responsible owes the platform (see /alerts for the reminder) */
  const markCount = async (l: any) => {
    setReviewBusy(String(l.id));
    try {
      const res = await fetchOk(`/api/locations/${l.id}/review`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: l.review_status === 'done' ? 'pending' : 'done', period }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d?.error ?? 'Comptage impossible');
      toast.success(l.review_status === 'done' ? 'Comptage rouvert' : 'Comptage enregistré',
        `${l.code} · ${d.items_checked ?? 0} lot(s) · ${d.period}`);
      load();
    } catch (e: any) { toast.error('Comptage', e?.message ?? 'Erreur'); }
    finally { setReviewBusy(''); }
  };

  const openCreate = () => { setEditing(null); setDraft(BLANK); setFormOpen(true); };
  const openEdit = (l: any) => { setEditing(l); setDraft({ ...BLANK, ...l, spill_kit: !!l.spill_kit, secondary_containment: !!l.secondary_containment }); setFormOpen(true); };

  const save = async () => {
    if (!draft.name.trim()) { toast.warning('Location name is required'); return; }
    setBusy(true);
    try {
      const res = await fetch(editing ? `/api/locations/${editing.id}` : '/api/locations', {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...draft, created_by: userName, created_by_id: userId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success(editing ? 'Location updated' : 'Location created', `${draft.code || data.item.code} — ${draft.name}`);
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
      const res = await fetch(`/api/locations/${deleting.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success('Location deleted', deleting.code);
      setItems(prev => prev.filter(l => l.id !== deleting.id));
      setDeleting(null);
    } catch (e: any) {
      toast.error('Cannot delete location', e.message);
      setDeleting(null);
    } finally { setDelBusy(false); }
  };

  const set = (k: string, v: any) => setDraft((d: any) => ({ ...d, [k]: v }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">Storage locations</h2>
          <p className="text-[13px] text-slate-500 mt-0.5">{loading ? 'Loading…' : `${filtered.length} storage areas — active plant ${site}`}</p>
        </div>
        {editable ? <Button icon="plus" onClick={openCreate}>New location</Button> : null}
      </div>

      <Card padded={false} className="p-3 sm:p-4">
        <div className="flex flex-wrap gap-2.5 items-center">
          <SearchInput value={q} onChange={setQ} placeholder="Search code, building, responsible…" className="w-full sm:w-72" />
          <Select value={category} onChange={e => setCategory(e.target.value)} className="w-auto min-w-[150px]">
            <option value="">{tr("Toutes les catégories")}</option>
            <option value="storage">Storage</option>
            <option value="production">Production</option>
            <option value="laboratory">Laboratory</option>
            <option value="waste">Waste</option>
          </Select>
          <span className="ml-auto text-[12px] text-slate-500 font-medium">{filtered.length} shown</span>
        </div>
      </Card>

      {loading ? (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
              <div className="skeleton h-5 w-32" /><div className="skeleton h-4 w-48" />
              <div className="skeleton h-4 w-full" /><div className="skeleton h-8 w-full" />
            </div>
          ))}
        </div>
      ) : error ? <ErrorState message={error} onRetry={load} /> : !filtered.length ? (
        <Card><EmptyState icon="pin" title={items.length ? 'No locations match your search' : 'No storage locations yet'}
          description={items.length ? 'Try different keywords or clear the filters.' : 'Create the first storage area to start assigning chemicals.'}
          action={editable && !items.length ? <Button icon="plus" onClick={openCreate}>New location</Button> : <Button variant="secondary" size="sm" onClick={() => { setQ(''); setCategory(''); }}>{tr("Effacer les filtres")}</Button>} /></Card>
      ) : (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map(l => {
            const util = l.capacity_units > 0 ? Math.round((l.inv_count / l.capacity_units) * 100) : 0;
            return (
              <Card key={l.id} className="flex flex-col !p-0 overflow-hidden group hover:shadow-pop hover:border-brand-300/70 transition-all">
                <div className="p-4 sm:p-5 grow">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-black text-[13px] text-brand-700 bg-brand-50 px-1.5 py-0.5 rounded">{l.code}</span>
                        <Badge color={l.category === 'waste' ? 'cyan' : l.category === 'production' ? 'purple' : l.category === 'laboratory' ? 'blue' : 'slate'}>{l.category}</Badge>
                      </div>
                      <h3 className="font-bold text-slate-900 mt-1.5 leading-snug">{l.name}</h3>
                      <p className="text-[12px] text-slate-500 mt-0.5">{l.building}{l.zone ? ` · Zone ${l.zone}` : ''}</p>
                    </div>
                    <StatusPill status={l.status} />
                  </div>

                  <div className="mt-3.5">
                    <div className="flex justify-between text-[11.5px] mb-1">
                      <span className="font-bold text-slate-500 uppercase tracking-wide">Capacity used</span>
                      <span className={cn('font-extrabold tabular', util > 90 ? 'text-red-600' : util > 75 ? 'text-amber-600' : 'text-slate-700')}>{l.inv_count}/{l.capacity_units} slots · {util}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div className={cn('h-full rounded-full transition-all', util > 90 ? 'bg-red-500' : util > 75 ? 'bg-amber-500' : 'bg-emerald-500')} style={{ width: `${Math.min(100, util)}%` }} />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5 mt-3.5 text-[10.5px]">
                    <Badge color="slate"><Icon name="wind" className="w-3 h-3" />{l.ventilation}</Badge>
                    <Badge color={l.fire_extinguisher ? 'green' : 'red'}><Icon name="flame" className="w-3 h-3" />{l.fire_extinguisher || 'No extinguisher'}</Badge>
                    <Badge color={l.spill_kit ? 'green' : 'red'}>Spill kit: {l.spill_kit ? 'Yes' : 'No'}</Badge>
                    <Badge color={l.secondary_containment ? 'green' : 'red'}>Bunding: {l.secondary_containment ? 'Yes' : 'No'}</Badge>
                  </div>

                  <div className="flex items-center justify-between mt-3.5 pt-3 border-t border-slate-100 text-[12px]">
                    <span className="text-slate-500 min-w-0">
                      <Icon name="users" className="w-3.5 h-3.5 inline -mt-0.5 mr-1" />
                      {l.manager_name
                        ? <span className="font-semibold text-slate-700">{l.manager_name}</span>
                        : <span className="text-amber-700 font-semibold">{tr("aucun responsable nommé")}</span>}
                      {l.responsible ? <span className="text-slate-400"> · {l.responsible}</span> : null}
                    </span>
                    <span className="text-slate-500 tabular shrink-0 ml-2">{l.temp_min}–{l.temp_max} °C</span>
                  </div>

                  {canCount ? (
                    <div className="flex items-center justify-between gap-2 mt-2.5 text-[12px]">
                      <span className={cn('font-semibold', l.review_status === 'done' ? 'text-emerald-700' : 'text-slate-500')}>
                        <Icon name={l.review_status === 'done' ? 'check' : 'clock'} className="w-3.5 h-3.5 inline -mt-0.5 mr-1" />
                        Comptage {period || 'du mois'} : {l.review_status === 'done' ? 'enregistré' : 'en attente'}
                      </span>
                      <button
                        disabled={!!reviewBusy}
                        onClick={() => markCount(l)}
                        className="shrink-0 rounded-md border border-slate-200 px-2 py-1 text-[11.5px] font-bold text-brand-700 hover:bg-brand-50 disabled:opacity-50"
                      >
                        {reviewBusy === String(l.id) ? '…' : l.review_status === 'done' ? 'Rouvrir' : 'Valider le comptage'}
                      </button>
                    </div>
                  ) : null}
                </div>

                <div className="px-5 py-2.5 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Link href={`/chemicals?location=${l.id}`} className="text-[12px] font-bold text-brand-700 hover:underline">
                      {l.chem_count} chemical{l.chem_count === 1 ? '' : 's'} assigned →
                    </Link>
                    <AiAsk kind="location" id={l.id} variant="ghost" label={`${l.code} — ${l.name}`}
                      question={`Fais le point sur la zone ${l.code} : conformité, capacité, responsable et comptage du mois.`}>IA</AiAsk>
                  </div>
                  {editable ? (
                    <div className="flex gap-1 opacity-70 group-hover:opacity-100">
                      <button onClick={() => openEdit(l)} className="p-1.5 rounded-md text-slate-500 hover:text-brand-700 hover:bg-brand-50" title="Edit"><Icon name="edit" className="w-4 h-4" /></button>
                      {manageable ? <button onClick={() => setDeleting(l)} className="p-1.5 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50" title="Delete"><Icon name="trash" className="w-4 h-4" /></button> : null}
                    </div>
                  ) : <span className="text-[11px] text-slate-400">read-only</span>}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal open={formOpen} onClose={() => setFormOpen(false)} size="lg"
        title={editing ? `Edit ${editing.code}` : 'New storage location'}
        subtitle="Physical area, safety equipment and operating conditions"
        footer={<><Button variant="secondary" onClick={() => setFormOpen(false)} disabled={busy}>Cancel</Button>
          <Button onClick={save} loading={busy} icon="check">{editing ? 'Save changes' : 'Create location'}</Button></>}>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Location code" hint="e.g. SOLV-B2"><Input value={draft.code} onChange={e => set('code', e.target.value.toUpperCase())} placeholder="SOLV-B2" /></Field>
          <Field label="Name" required><Input value={draft.name} onChange={e => set('name', e.target.value)} placeholder="Organic Solvents Store" /></Field>
          <Field label="Building"><Input value={draft.building} onChange={e => set('building', e.target.value)} placeholder="Building B" /></Field>
          <Field label="Zone"><Input value={draft.zone} onChange={e => set('zone', e.target.value)} placeholder="B2 — ground floor" /></Field>
          <Field label="Plant / site" hint="LEONI Tunisia">
            <Select value={draft.site_code || 'WTNSB'} onChange={e => set('site_code', e.target.value)}>
              {SITE_CODES.map(c => <option key={c} value={c}>{c}</option>)}
            </Select>
          </Field>
          <Field label="Category">
            <Select value={draft.category} onChange={e => set('category', e.target.value)}>
              <option value="storage">Storage</option><option value="production">Production</option>
              <option value="laboratory">Laboratory</option><option value="waste">Waste</option>
            </Select>
          </Field>
          <Field label="Status">
            <Select value={draft.status} onChange={e => set('status', e.target.value)}>
              <option value="active">Active</option><option value="restricted">Restricted</option><option value="maintenance">Maintenance</option>
            </Select>
          </Field>
          <Field label="Storage slots (capacity)"><Input type="number" min={1} value={draft.capacity_units} onChange={e => set('capacity_units', e.target.value)} /></Field>
          <Field label="Responsible person"><Input value={draft.responsible} onChange={e => set('responsible', e.target.value)} placeholder="Mohamed Trabelsi" /></Field>
          <Field label={tr("Compte responsable de la zone")} hint="Saisie du stock, quantité max, création/modification de produits — dans cette zone uniquement.">
            <Select value={draft.manager_user_id ?? ''} onChange={e => set('manager_user_id', e.target.value ? Number(e.target.value) : '')}>
              <option value="">{tr("— aucun compte nommé —")}</option>
              {people.map(u => (
                <option key={u.id} value={u.id}>{u.name} · {ROLE_SHORT[u.role] ?? u.role}{u.site_code ? ` · ${u.site_code}` : ''}</option>
              ))}
            </Select>
          </Field>
          <Field label="Ventilation">
            <Select value={draft.ventilation} onChange={e => set('ventilation', e.target.value)}>
              <option>Mechanical</option><option>Natural</option><option>Extract hood</option><option>Air-conditioned</option><option>None</option>
            </Select>
          </Field>
          <Field label="Fire extinguisher">
            <Select value={draft.fire_extinguisher} onChange={e => set('fire_extinguisher', e.target.value)}>
              <option>CO2 + Foam</option><option>CO2</option><option>Dry powder</option><option>Foam</option><option value="">None</option>
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Temp min (°C)"><Input type="number" value={draft.temp_min} onChange={e => set('temp_min', e.target.value)} /></Field>
            <Field label="Temp max (°C)"><Input type="number" value={draft.temp_max} onChange={e => set('temp_max', e.target.value)} /></Field>
          </div>
          <div className="flex flex-col gap-2.5 sm:col-span-2 rounded-lg bg-slate-50 ring-1 ring-slate-200 p-3.5">
            <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input type="checkbox" checked={draft.spill_kit} onChange={e => set('spill_kit', e.target.checked)} className="w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500" />
              Spill kit available
            </label>
            <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input type="checkbox" checked={draft.secondary_containment} onChange={e => set('secondary_containment', e.target.checked)} className="w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500" />
              Secondary containment (bunding / drip trays)
            </label>
          </div>
          <Field label="Notes" className="sm:col-span-2">
            <Textarea value={draft.notes} onChange={e => set('notes', e.target.value)} placeholder="Access restrictions, inspection schedule…" />
          </Field>
        </div>
      </Modal>

      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} onConfirm={doDelete} busy={delBusy}
        title="Delete location?"
        message={<>Location <b>{deleting?.code}</b> will be removed. Chemicals must be reassigned first — the API will refuse if any are still assigned.</>} />
    </div>
  );
}
