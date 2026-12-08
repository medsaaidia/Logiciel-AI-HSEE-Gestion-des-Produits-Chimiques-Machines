'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/components/icons';
import { useLang } from "@/components/lang";
import { GhsPictogram, PpePictogram } from '@/components/glyphs';
import { PPE_SIGN_LABELS } from '@/lib/iso-7010';
import { ppeSignForItem } from '@/lib/ppe-signs';
import { Badge, Button, Checkbox, Field, Input, Modal, Select, Tabs, Textarea, useToast } from '@/components/ui';
import { SITE_CODES } from '@/lib/sites';
import { timeoutSignal } from '@/lib/fetcher';
import { GH_CLASSES, H_STATEMENTS, P_STATEMENTS, PICTOGRAMS, PPE_ITEMS, WASTE_CATEGORIES, GROUP_LABELS, type Lang } from '@/lib/i18n';
import type { ChemicalFull, LocationRow, Supplier } from '@/lib/types';
import { cn } from '@/lib/utils';

export interface ChemicalFormProps {
  open: boolean;
  onClose: () => void;
  onSaved: (chemical: any, mode: 'create' | 'update') => void;
  initial?: ChemicalFull | null;
  locations: LocationRow[];
  suppliers: Supplier[];
  userName: string;
  userId: number;
  canDelete?: boolean;
  onDelete?: () => void;
}

type Draft = Record<string, any>;

function blank(): Draft {
  return {
    ref: '', name_en: '', name_fr: '', name_ar: '', cas_number: '', molecular_formula: '',
    un_number: '', packing_group: '', gh_class: '', signal_word: '', pictograms: [],
    h_statements: [], p_statements: [], physical_state: 'liquid', appearance: '', odor: '',
    hazard_level: 'medium', nfpa_h: 1, nfpa_f: 0, nfpa_r: 0, reactivity_group: 'solvents',
    supplier_id: '', location_id: '', site_code: 'WTNSB', quantity: 0, unit: 'L', min_quantity: 0, capacity: 0,
    temp_min: '', temp_max: '', storage_notes: '', ppe: [], status: 'active', notes: '',
    waste_code: '', waste_category: '',
    first_aid: { en: '', fr: '', ar: '' },
    emergency: { spill: { en: '', fr: '', ar: '' }, fire: { en: '', fr: '', ar: '' } },
    environmental: { en: '', fr: '', ar: '' },
    disposal_method: { en: '', fr: '', ar: '' },
  };
}

const FORM_TABS = [
  { id: 'identity', label: 'Identity' },
  { id: 'classification', label: 'GHS / CLP Classification' },
  { id: 'storage', label: 'Storage & Stock' },
  { id: 'hsee', label: 'HSEE Measures' },
  { id: 'langs', label: 'Trilingual Text' },
];

export function ChemicalForm({ open, onClose, onSaved, initial, locations, suppliers, userName, userId }: ChemicalFormProps) {
  const { tr, t } = useLang();
  const toast = useToast();
  const [draft, setDraft] = useState<Draft>(blank());
  const [tab, setTab] = useState('identity');
  const [lang, setLang] = useState<Lang>('en');
  const [busy, setBusy] = useState(false);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const photoInput = useRef<HTMLInputElement | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const sdsInputRef = useRef<HTMLInputElement | null>(null);
  const [parsingSds, setParsingSds] = useState(false);
  const [sdsFile, setSdsFile] = useState<File | null>(null);
  const [sdsFileName, setSdsFileName] = useState('');
  const [sdsWarnings, setSdsWarnings] = useState<string[]>([]);
  const [sdsNotes, setSdsNotes] = useState<string[]>([]);
  const [sdsMeta, setSdsMeta] = useState<any>(null);
  const [showPaste, setShowPaste] = useState(false);
  const [pasted, setPasted] = useState('');
  const [sdsIngredients, setSdsIngredients] = useState<any[]>([]);

  useEffect(() => {
    if (!open) return;
    setTab('identity');
    setErrors({}); setPhotoFile(null);
    setParsingSds(false); setSdsFile(null); setSdsFileName('');
    setSdsWarnings([]); setSdsIngredients([]); setSdsNotes([]); setSdsMeta(null); setShowPaste(false);
    if (initial) {
      setDraft({
        ...blank(),
        ...initial,
        supplier_id: initial.supplier_id ?? '',
        location_id: initial.location_id ?? '',
        site_code: (initial as any).site_code ?? 'WTNSB',
        temp_min: initial.temp_min ?? '',
        temp_max: initial.temp_max ?? '',
      });
    } else setDraft(blank());
  }, [open, initial]);

  const set = (k: string, v: any) => setDraft(d => ({ ...d, [k]: v }));
  const toggleIn = (k: string, v: string) =>
    setDraft(d => ({ ...d, [k]: Array.isArray(d[k]) && d[k].includes(v) ? d[k].filter((x: string) => x !== v) : [...(Array.isArray(d[k]) ? d[k] : []), v] }));

  const importSds = async (file?: File | null) => {
    if (!file) return;
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    const isText = /\.(txt|md|csv|text)$/i.test(file.name) || file.type.startsWith('text/');
    if (!isPdf && !isText) { toast.error('Import FDS', 'PDF, TXT ou CSV — ou collez le texte de la FDS.'); return; }
    setParsingSds(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/sds/parse', { method: 'POST', body: fd, signal: timeoutSignal(120000) });
      const data = await res.json().catch(() => ({} as any));
      if (!res.ok) throw new Error((data as any).error ?? 'Could not read this PDF');
      setDraft(d => ({ ...d, ...((data as any).draft ?? {}) }));
      setSdsIngredients((data as any).ingredients ?? []);
      setSdsWarnings((data as any).warnings ?? []);
      setSdsNotes((data as any).notes ?? []);
      setSdsMeta((data as any).meta ?? null);
      setSdsFile(file);
      setSdsFileName(file.name);
      toast.success('FDS lue — formulaire pré-rempli',
        `${Object.keys((data as any).draft ?? {}).length} champs extraits de ${file.name} · ${(data as any)?.meta?.coverage ?? 0}/16 sections · à contrôler avant l’enregistrement`);
      setTab('identity');
    } catch (e: any) {
      toast.error('SDS import failed', e?.message ?? 'Unknown error');
    } finally {
      setParsingSds(false);
      if (sdsInputRef.current) sdsInputRef.current.value = '';
    }
  };

  const importSdsText = async () => {
    if (pasted.trim().length < 60) { toast.error('Import FDS', 'Collez au moins quelques lignes du texte de la FDS.'); return; }
    setParsingSds(true);
    try {
      const fd = new FormData();
      fd.append('text', pasted);
      const res = await fetch('/api/sds/parse', { method: 'POST', body: fd, signal: timeoutSignal(120000) });
      const data: any = await res.json().catch(() => ({} as any));
      if (!res.ok) throw new Error(data?.error ?? 'Lecture impossible');
      setDraft(d => ({ ...d, ...(data.draft ?? {}) }));
      setSdsIngredients(data.ingredients ?? []);
      setSdsWarnings(data.warnings ?? []);
      setSdsNotes(data.notes ?? []);
      setSdsMeta(data.meta ?? null);
      setSdsFileName(data.meta?.fileName ?? 'texte collé');
      toast.success('Texte analysé', `${data.meta?.coverage ?? 0}/16 sections reconnues · langue ${String(data.meta?.language ?? '?').toUpperCase()}`);
      setShowPaste(false);
      setTab('identity');
    } catch (e: any) {
      toast.error('Analyse du texte', e?.message ?? 'Erreur inconnue');
    } finally {
      setParsingSds(false);
    }
  };

  const validate = (): boolean => {
    const e: Record<string, string> = {};
    if (!draft.name_en.trim()) e.name_en = 'English product name is required';
    if (draft.cas_number && !/^\d{2,7}-\d{2}-\d$/.test(draft.cas_number.trim()) && draft.cas_number.trim() !== 'mixture')
      e.cas_number = 'CAS format should be like 67-63-0 (or "mixture")';
    if (draft.quantity !== '' && Number(draft.quantity) < 0) e.quantity = 'Cannot be negative';
    if (draft.min_quantity !== '' && Number(draft.min_quantity) < 0) e.min_quantity = 'Cannot be negative';
    setErrors(e);
    if (Object.keys(e).length) {
      const first = Object.keys(e)[0];
      setTab(first === 'name_en' || first === 'cas_number' ? 'identity' : 'storage');
      return false;
    }
    return true;
  };

  const save = async () => {
    if (!validate()) return;
    setBusy(true);
    const payload: Draft = { ...draft, created_by: userName, created_by_id: userId };
    if (!initial && sdsIngredients.length) payload.ingredients = sdsIngredients;
    delete (payload as any).id;
    delete (payload as any).created_at;
    delete (payload as any).updated_at;
    delete (payload as any).location_code;
    delete (payload as any).location_name;
    delete (payload as any).supplier_name;
    delete (payload as any).sds_expiry;
    try {
      const res = await fetch(initial ? `/api/chemicals/${initial.id}` : '/api/chemicals', {
        method: initial ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Save failed');
      toast.success(initial ? `${data.item.ref} updated` : `${data.item.ref} created`, data.item.name_en);
      if (data?.warning) toast.warning('Quantité de stock', data.warning);
      if (!initial && sdsFile && data.item?.id) {
        try {
          const fd = new FormData();
          fd.append('file', sdsFile);
          fd.append('chemical_id', String(data.item.id));
          const up = await fetch('/api/sds', { method: 'POST', body: fd, signal: timeoutSignal(60000) });
          if (up.ok) toast.success('SDS document attached', sdsFileName);
          else toast.warning('Chemical created — SDS attach failed', 'Upload it from the SDS page');
        } catch {
          toast.warning('Chemical created — SDS attach failed', 'Upload it from the SDS page');
        }
      }
      if (photoFile && data.item?.id) {
        try {
          const fd=new FormData(); fd.append('file',photoFile);
          const up=await fetch(`/api/chemicals/${data.item.id}/photo`,{method:'POST',body:fd});
          const result=await up.json().catch(()=>({}));
          if(!up.ok) throw new Error(result.error || t('photos.saved_warning'));
          data.item.photo_version=result.photo_version;
        } catch(e:any) {toast.warning(t('photos.saved_warning'),String(e?.message??''));}
      }
      onSaved(data.item, initial ? 'update' : 'create');
      onClose();
    } catch (err: any) {
      toast.error('Could not save chemical', err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={initial ? `Edit ${initial.ref}` : 'Register new chemical'}
      subtitle={initial ? initial.name_en : 'Add a product to the chemical register with full HSEE data'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={save} loading={busy} icon="check">{initial ? 'Save changes' : 'Create chemical'}</Button>
        </>
      }
    >
      <Tabs tabs={FORM_TABS} active={tab} onChange={setTab} className="-mx-1 mb-4" />

      {!initial ? (
        <div className="mb-4 rounded-xl border-2 border-dashed border-brand-300 bg-brand-50/50 px-4 py-3 animate-fade-in">
          <div className="flex flex-wrap items-center gap-3">
            <span className="w-9 h-9 rounded-lg bg-white border border-brand-200 flex items-center justify-center shrink-0">
              <Icon name="upload" className="w-4 h-4 text-brand-600" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-extrabold text-slate-800">Import from SDS / MSDS</p>
              <p className="text-[11.5px] text-slate-500">Upload the supplier safety data sheet (PDF) — we extract the product identity, GHS classification, hazards, PPE, measures and composition into this form for your review.</p>
            </div>
            <div className="flex items-center gap-2">
              <input ref={sdsInputRef} type="file" accept="application/pdf,.pdf,text/plain,.txt,.md,.csv" className="hidden"
                     onChange={e => importSds(e.target.files?.[0])} />
              <Button variant="secondary" size="sm" icon="upload" disabled={parsingSds || busy}
                      onClick={() => sdsInputRef.current?.click()}>
                {parsingSds ? 'Lecture…' : sdsFileName ? 'Changer de fichier' : 'Choisir la FDS (PDF, TXT)'}
              </Button>
              <Button variant="ghost" size="sm" icon="file" disabled={parsingSds || busy}
                      onClick={() => setShowPaste(v => !v)}>
                {showPaste ? 'Annuler' : 'Coller le texte (FDS scannée)'}
              </Button>
            </div>
          </div>
          {parsingSds ? (
            <div className="mt-2.5 flex items-center gap-2 text-[12px] font-bold text-brand-700">
              <span className="w-3.5 h-3.5 border-2 border-brand-500 border-t-transparent rounded-full animate-spin inline-block shrink-0" />
              Reading the PDF and mapping it to the 16 SDS sections…
            </div>
          ) : null}
          {!parsingSds && sdsFileName ? (
            <div className="mt-2.5 space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5 text-[12px] font-bold text-emerald-700">
                <Icon name="check" className="w-4 h-4" />
                Data extracted from <span className="font-mono text-slate-600">{sdsFileName}</span>
                {sdsIngredients.length ? <span className="font-normal text-slate-500">· {sdsIngredients.length} ingredient(s) found</span> : null}
              </div>
              {sdsMeta ? (
                <div className="flex flex-wrap items-center gap-1 text-[10.5px] font-bold">
                  <span className={`px-1.5 py-0.5 rounded ${Number(sdsMeta.coverage) >= 12 ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                    {sdsMeta.coverage}/16 sections
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">langue {String(sdsMeta.language ?? '?').toUpperCase()}</span>
                  {sdsMeta.pages ? <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">{sdsMeta.pages} p.</span> : null}
                  {sdsMeta.scanned ? <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700">scan sans couche texte</span> : null}
                  {sdsMeta.translation?.total ? (
                    <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-700">
                      FR auto {sdsMeta.translation.covered}/{sdsMeta.translation.total} phrases
                    </span>
                  ) : null}
                  {sdsMeta.unresolved_h?.length ? (
                    <span className="px-1.5 py-0.5 rounded bg-violet-50 text-violet-700" title={tr("conservés, texte à saisir")}>
                      {sdsMeta.unresolved_h.length} code(s) hors dictionnaire
                    </span>
                  ) : null}
                  {sdsMeta.inferred?.length ? (
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                      §{sdsMeta.inferred.join('/')} reconstituées
                    </span>
                  ) : null}
                </div>
              ) : null}
              {sdsWarnings.length ? (
                <ul className="text-[11.5px] text-amber-700 list-disc pl-4 space-y-0.5">
                  {sdsWarnings.slice(0, 6).map((w, i) => <li key={i}>{w}</li>)}
                </ul>
              ) : null}
              {sdsNotes.length ? (
                <ul className="text-[11px] text-slate-500 list-disc pl-4 space-y-0.5">
                  {sdsNotes.slice(0, 6).map((w, i) => <li key={i}>{w}</li>)}
                </ul>
              ) : null}
            </div>
          ) : null}
          {showPaste ? (
            <div className="mt-2.5">
              <textarea value={pasted} onChange={e => setPasted(e.target.value)} rows={5}
                        className="w-full text-[12px] font-mono border border-slate-300 rounded-lg p-2"
                        placeholder={tr("Collez ici le texte de la FDS (sortie d’OCR, copie du visualiseur PDF, ou .txt). Les 16 sections seront reconnues avec les mêmes règles que le PDF.")} />
              <div className="mt-1.5 flex items-center gap-2">
                <Button size="sm" icon="check" disabled={parsingSds || busy} onClick={importSdsText}>
                  {parsingSds ? 'Analyse…' : 'Analyser le texte'}
                </Button>
                <p className="text-[11px] text-slate-500">FDS scannée ? Un OCR local suffit (ex. <span className="font-mono">tesseract scan.pdf out.txt</span>), puis importez le .txt ou collez-le ici.</p>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
        <span className="rounded-lg bg-white p-2 text-brand-600 border border-slate-200"><Icon name="camera" className="w-5 h-5" /></span>
        <div className="flex-1 min-w-0"><p className="text-xs font-bold text-slate-800">{t('photos.title_product')}</p><p className="text-xs text-slate-500 truncate">{photoFile ? `${t('photos.selected')} : ${photoFile.name}` : t('photos.help')}</p></div>
        <input ref={photoInput} type="file" accept="image/jpeg,image/png,.jpg,.jpeg,.png" className="hidden" onChange={e=>setPhotoFile(e.target.files?.[0] ?? null)} />
        <Button size="sm" variant="secondary" icon="camera" disabled={busy} onClick={()=>photoInput.current?.click()}>{t('photos.choose_file')}</Button>
        {photoFile && <Button size="sm" variant="ghost" onClick={()=>{setPhotoFile(null);if(photoInput.current) photoInput.current.value='';}}>{t('photos.discard_file')}</Button>}
      </div>

      {tab === 'identity' ? (
        <div className="grid sm:grid-cols-2 gap-4 animate-fade-in">
          <Field label="Internal reference" hint="auto if empty">
            <Input value={draft.ref} onChange={e => set('ref', e.target.value)} placeholder="CHEM-0026" disabled={!!initial} />
          </Field>
          <Field label="Status">
            <Select value={draft.status} onChange={e => set('status', e.target.value)}>
              <option value="active">Active</option>
              <option value="restricted">Restricted (permits required)</option>
              <option value="discontinued">Discontinued</option>
            </Select>
          </Field>
          <Field label="Product name (English)" required error={errors.name_en}>
            <Input value={draft.name_en} onChange={e => set('name_en', e.target.value)} placeholder="Isopropyl alcohol 99.9%" />
          </Field>
          <Field label={tr("Nom du produit (Français)")}>
            <Input value={draft.name_fr} onChange={e => set('name_fr', e.target.value)} placeholder="Alcool isopropylique 99,9%" />
          </Field>
          <Field label="اسم المنتج (العربية)">
            <Input value={draft.name_ar} onChange={e => set('name_ar', e.target.value)} placeholder="كحول إيزوبروبيلي ٩٩٫٩٪" dir="rtl" className="text-right" />
          </Field>
          <Field label="CAS number" error={errors.cas_number}>
            <Input value={draft.cas_number} onChange={e => set('cas_number', e.target.value)} placeholder="67-63-0" />
          </Field>
          <Field label="Molecular formula">
            <Input value={draft.molecular_formula} onChange={e => set('molecular_formula', e.target.value)} placeholder="C3H8O" />
          </Field>
          <Field label="UN number (transport)">
            <Input value={draft.un_number} onChange={e => set('un_number', e.target.value)} placeholder="UN1219" />
          </Field>
          <Field label="Packing group">
            <Select value={draft.packing_group} onChange={e => set('packing_group', e.target.value)}>
              <option value="">—</option><option>PG I</option><option>PG II</option><option>PG III</option>
            </Select>
          </Field>
          <Field label="Physical state">
            <Select value={draft.physical_state} onChange={e => set('physical_state', e.target.value)}>
              <option value="liquid">Liquid</option><option value="solid">Solid</option><option value="paste">Pâte / Paste</option>
              <option value="gas">Gas</option><option value="aerosol">Aerosol</option>
            </Select>
          </Field>
          <Field label="Appearance"><Input value={draft.appearance} onChange={e => set('appearance', e.target.value)} placeholder="Clear colourless liquid" /></Field>
          <Field label="Odour"><Input value={draft.odor} onChange={e => set('odor', e.target.value)} placeholder="Characteristic alcoholic odour" /></Field>
          <Field label="General notes" className="sm:col-span-2">
            <Textarea value={draft.notes} onChange={e => set('notes', e.target.value)} placeholder="Process usage, restrictions, substitution notes…" />
          </Field>
        </div>
      ) : null}

      {tab === 'classification' ? (
        <div className="space-y-5 animate-fade-in">
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="GHS / CLP classification">
              <Select value={draft.gh_class} onChange={e => set('gh_class', e.target.value)}>
                <option value="">— select —</option>
                {Object.keys(GH_CLASSES).map(k => <option key={k} value={k}>{k}</option>)}
              </Select>
            </Field>
            <Field label="Signal word">
              <Select value={draft.signal_word} onChange={e => set('signal_word', e.target.value)}>
                <option value="">—</option><option value="Danger">Danger</option><option value="Warning">Warning</option>
              </Select>
            </Field>
            <Field label="Hazard level (platform)">
              <Select value={draft.hazard_level} onChange={e => set('hazard_level', e.target.value)}>
                <option value="low">Low</option><option value="medium">Medium</option>
                <option value="high">High</option><option value="critical">Critical</option>
              </Select>
            </Field>
            <Field label="Compatibility group">
              <Select value={draft.reactivity_group} onChange={e => set('reactivity_group', e.target.value)}>
                {Object.keys(GROUP_LABELS).map(k => <option key={k} value={k}>{GROUP_LABELS[k].en}</option>)}
              </Select>
            </Field>
          </div>

          <div>
            <div className="text-xs font-semibold text-slate-700 mb-2">GHS pictograms</div>
            <div className="flex flex-wrap gap-2.5">
              {Object.keys(PICTOGRAMS).map(p => {
                const on = draft.pictograms.includes(p);
                return (
                  <button key={p} type="button" onClick={() => toggleIn('pictograms', p)}
                    className={cn('rounded-lg p-1.5 ring-1 transition-all', on ? 'ring-brand-500 bg-brand-50 shadow-sm' : 'ring-slate-200 hover:ring-slate-300 bg-white')}
                    title={PICTOGRAMS[p].label.en}>
                    <GhsPictogram name={p} className={cn('w-10 h-10 transition-opacity', !on && 'opacity-30 grayscale')} />
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-slate-700">Hazard statements (H)</span>
              <span className="text-[11px] text-slate-400">{draft.h_statements.length} selected</span>
            </div>
            <div className="rounded-lg border border-slate-200 max-h-44 overflow-y-auto divide-y divide-slate-100">
              {Object.keys(H_STATEMENTS).map(h => (
                <label key={h} className="flex items-start gap-2.5 px-3 py-1.5 hover:bg-slate-50 cursor-pointer">
                  <input type="checkbox" checked={draft.h_statements.includes(h)} onChange={() => toggleIn('h_statements', h)}
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500" />
                  <span className="text-[12.5px] text-slate-700"><b className="text-slate-900 font-mono text-[11.5px]">{h}</b> — {H_STATEMENTS[h].en}</span>
                </label>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-slate-700">Precautionary statements (P)</span>
              <span className="text-[11px] text-slate-400">{draft.p_statements.length} selected</span>
            </div>
            <div className="rounded-lg border border-slate-200 max-h-44 overflow-y-auto divide-y divide-slate-100">
              {Object.keys(P_STATEMENTS).map(p => (
                <label key={p} className="flex items-start gap-2.5 px-3 py-1.5 hover:bg-slate-50 cursor-pointer">
                  <input type="checkbox" checked={draft.p_statements.includes(p)} onChange={() => toggleIn('p_statements', p)}
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500" />
                  <span className="text-[12.5px] text-slate-700"><b className="text-slate-900 font-mono text-[11.5px]">{p}</b> — {P_STATEMENTS[p].en}</span>
                </label>
              ))}
            </div>
          </div>

          <div>
            <div className="text-xs font-semibold text-slate-700 mb-2">NFPA 704 ratings (0–4)</div>
            <div className="grid grid-cols-3 gap-3 max-w-md">
              {(['nfpa_h', 'nfpa_f', 'nfpa_r'] as const).map((k, i) => (
                <Field key={k} label={['Health', 'Flammability', 'Reactivity'][i]}>
                  <Select value={draft[k]} onChange={e => set(k, Number(e.target.value))}>
                    {[0, 1, 2, 3, 4].map(n => <option key={n} value={n}>{n}</option>)}
                  </Select>
                </Field>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {tab === 'storage' ? (
        <div className="grid sm:grid-cols-2 gap-4 animate-fade-in">
          <Field label="Storage location">
            <Select value={draft.location_id} onChange={e => set('location_id', e.target.value)}>
              <option value="">— unassigned —</option>
              {locations.map(l => <option key={l.id} value={l.id}>{l.code} — {l.name} ({l.status})</option>)}
            </Select>
          </Field>
          <Field label="Supplier">
            <Select value={draft.supplier_id} onChange={e => set('supplier_id', e.target.value)}>
              <option value="">— none —</option>
              {suppliers.map(s => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
            </Select>
          </Field>
          <Field label="Plant / site" hint="LEONI Tunisia">
            <Select value={draft.site_code || 'WTNSB'} onChange={e => set('site_code', e.target.value)}>
              {SITE_CODES.map(c => <option key={c} value={c}>{c}{c === 'WTNSB' ? ' — Ezaarna-Est, Kalâa Kebira' : ''}</option>)}
            </Select>
          </Field>
          <Field label="Current quantity" error={errors.quantity}>
            <div className="flex gap-2">
              <Input type="number" min={0} step="any" value={draft.quantity} onChange={e => set('quantity', e.target.value)} />
              <Select value={draft.unit} onChange={e => set('unit', e.target.value)} className="w-28">
                {['L', 'kg', 'g', 'units', 'cyl', 'boxes'].map(u => <option key={u}>{u}</option>)}
              </Select>
            </div>
          </Field>
          <Field label="Minimum quantity (reorder point)" error={errors.min_quantity}>
            <Input type="number" min={0} step="any" value={draft.min_quantity} onChange={e => set('min_quantity', e.target.value)} />
          </Field>
          <Field label="Capacity of store (max)" hint={`unit: ${draft.unit}`}>
            <Input type="number" min={0} step="any" value={draft.capacity} onChange={e => set('capacity', e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Temp min (°C)"><Input type="number" value={draft.temp_min} onChange={e => set('temp_min', e.target.value)} placeholder="10" /></Field>
            <Field label="Temp max (°C)"><Input type="number" value={draft.temp_max} onChange={e => set('temp_max', e.target.value)} placeholder="30" /></Field>
          </div>
          <Field label="Storage conditions / notes" className="sm:col-span-2">
            <Textarea value={draft.storage_notes} onChange={e => set('storage_notes', e.target.value)}
              placeholder="Keep away from heat · original container · bunded shelf · segregate from oxidizers…" />
          </Field>
        </div>
      ) : null}

      {tab === 'hsee' ? (
        <div className="space-y-5 animate-fade-in">
          <div>
            <div className="text-xs font-semibold text-slate-700 mb-2">Personal protective equipment (PPE)</div>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
              {Object.keys(PPE_ITEMS).map(p => {
                const on = draft.ppe.includes(p);
                const sign = ppeSignForItem(p);
                return (
                  <button key={p} type="button" aria-pressed={on} onClick={() => toggleIn('ppe', p)}
                    title={`${PPE_SIGN_LABELS[sign].iso} — ${PPE_SIGN_LABELS[sign].fr}`}
                    className={cn('flex items-center gap-2.5 rounded-lg border p-2 text-left transition-all',
                      on ? 'border-brand-400 bg-brand-50 ring-1 ring-brand-200' : 'border-slate-200 bg-white hover:border-slate-300')}>
                    <PpePictogram sign={sign} className={cn('w-9 h-9 shrink-0 transition-opacity', !on && 'opacity-35')} />
                    <span className="text-[11.5px] leading-tight text-slate-700">{PPE_ITEMS[p].en}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Waste category">
              <Select value={draft.waste_category} onChange={e => set('waste_category', e.target.value)}>
                <option value="">— select —</option>
                {Object.keys(WASTE_CATEGORIES).map(k => (
                  <option key={k} value={k}>{k.replace(/_/g, ' ')}</option>
                ))}
              </Select>
            </Field>
            <Field label="Waste container code" hint="internal drum label">
              <Input value={draft.waste_code} onChange={e => set('waste_code', e.target.value)} placeholder="SOLV-01 / 60 L blue drum" />
            </Field>
          </div>
          <p className="text-[11.5px] text-slate-500 -mt-1">
            Waste category drives the hazardous-waste segregation rules in the WST accumulation area. Disposal instructions per language are set in the <b>Trilingual Text</b> tab.
          </p>
        </div>
      ) : null}

      {tab === 'langs' ? (
        <div className="animate-fade-in">
          <div className="flex items-center justify-between mb-3 gap-3">
            <p className="text-[12px] text-slate-500">Workplace content shown in operator safety sheets (EN / FR / AR).</p>
            <div className="flex rounded-lg bg-slate-100 p-0.5 shrink-0">
              {(['en', 'fr', 'ar'] as Lang[]).map(l => (
                <button key={l} onClick={() => setLang(l)}
                  className={cn('px-3 py-1.5 text-xs font-bold rounded-md transition', lang === l ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-500 hover:text-slate-800')}>
                  {{ en: 'English', fr: 'Français', ar: 'العربية' }[l]}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-4" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
            <Field label={lang === 'ar' ? 'الإسعافات الأولية' : lang === 'fr' ? 'Premiers secours' : 'First-aid measures'}>
              <Textarea dir={lang} rows={3} value={draft.first_aid[lang]} onChange={e => set('first_aid', { ...draft.first_aid, [lang]: e.target.value })}
                placeholder={lang === 'ar' ? 'عند الاستنشاق: انقل المصاب إلى هواء نقي…' : 'Inhalation: move victim to fresh air…'} />
            </Field>
            <Field label={lang === 'ar' ? 'إجراءات التسرب' : lang === 'fr' ? 'Mesures en cas de déversement' : 'Spill response'}>
              <Textarea dir={lang} rows={3} value={draft.emergency.spill[lang]} onChange={e => set('emergency', { ...draft.emergency, spill: { ...draft.emergency.spill, [lang]: e.target.value } })}
                placeholder="Isolate area, stop leak safely, absorb with inert material…" />
            </Field>
            <Field label={lang === 'ar' ? 'إجراءات الحريق' : lang === 'fr' ? 'Mesures en cas d’incendie' : 'Fire-fighting measures'}>
              <Textarea dir={lang} rows={3} value={draft.emergency.fire[lang]} onChange={e => set('emergency', { ...draft.emergency, fire: { ...draft.emergency.fire, [lang]: e.target.value } })}
                placeholder="Water spray, dry chemical, foam, CO2… wear SCBA" />
            </Field>
            <Field label={lang === 'ar' ? 'الجوانب البيئية' : lang === 'fr' ? 'Aspects environnementaux' : 'Environmental aspects'}>
              <Textarea dir={lang} rows={2} value={draft.environmental[lang]} onChange={e => set('environmental', { ...draft.environmental, [lang]: e.target.value })}
                placeholder="Avoid release to drains and soil…" />
            </Field>
            <Field label={lang === 'ar' ? 'طريقة التخلص' : lang === 'fr' ? 'Mode d’élimination' : 'Disposal method'}>
              <Textarea dir={lang} rows={2} value={draft.disposal_method[lang]} onChange={e => set('disposal_method', { ...draft.disposal_method, [lang]: e.target.value })}
                placeholder="Licensed hazardous waste contractor…" />
            </Field>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
