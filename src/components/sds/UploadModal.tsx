'use client';
import { useState } from 'react';
import { useLang } from '@/components/lang';
import { Icon } from '@/components/icons';
import { Button, Field, Input, Modal, Select, useToast } from '@/components/ui';

/** Shared SDS upload modal (used by the SDS library and chemical detail). */
export function SdsUploadModal({ open, onClose, chemicalId, chemicalName, onUploaded }: {
  open: boolean;
  onClose: () => void;
  chemicalId: number;
  chemicalName?: string;
  onUploaded?: (doc: any) => void;
}) {
  const { tr } = useLang();
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [version, setVersion] = useState('1.0');
  const [language, setLanguage] = useState('en');
  const [issueDate, setIssueDate] = useState('');
  const [issuer, setIssuer] = useState('');
  const [expiry, setExpiry] = useState('');
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);

  const reset = () => { setFile(null); setTitle(''); setVersion('1.0'); setIssuer(''); setBusy(false); };

  const submit = async () => {
    if (!file) { toast.warning('Choose a PDF file first'); return; }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('chemical_id', String(chemicalId));
      fd.append('title', title || `${chemicalName ?? 'Chemical'} — Safety Data Sheet`);
      fd.append('version', version);
      fd.append('language', language);
      fd.append('issuer', issuer);
      fd.append('expiry_date', expiry);
      if (issueDate) fd.append('issue_date', issueDate);
      const res = await fetch('/api/sds', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Upload failed');
      toast.warning('FDS enregistrée — vérification requise', (data.sync?.warnings || []).join(' '));
      onUploaded?.(data.item);
      reset();
      onClose();
    } catch (e: any) {
      toast.error('Upload failed', e.message);
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={() => { if (!busy) { reset(); onClose(); } }} title="Upload SDS / MSDS"
      subtitle={chemicalName ? `For ${chemicalName}` : 'Official supplier safety data sheet (PDF)'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={submit} loading={busy} icon="upload" disabled={!file}>Upload document</Button>
        </>
      }>
      <div className="space-y-4">
        <div
          onDragOver={e => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={e => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f) setFile(f); }}
          onClick={() => document.getElementById('sds-file-input')?.click()}
          className={cnDrop(drag)}
        >
          <input id="sds-file-input" type="file" accept="application/pdf,.pdf" className="hidden"
            onChange={e => { const f = e.target.files?.[0]; if (f) setFile(f); }} />
          <div className={drag ? 'text-brand-600' : 'text-slate-400'}>
            <Icon name="upload" className="w-8 h-8 mx-auto" />
          </div>
          {file ? (
            <>
              <p className="text-[13px] font-bold text-slate-800 mt-2">{file.name}</p>
              <p className="text-[11.5px] text-slate-500">{(file.size / 1024).toFixed(0)} KB — click to replace</p>
            </>
          ) : (
            <>
              <p className="text-[13px] font-semibold text-slate-700 mt-2">{tr("Déposez ici le FDS officiel (PDF)")}</p>
              <p className="text-[11.5px] text-slate-500">or click to browse · max 20 MB</p>
            </>
          )}
        </div>

        <p className="text-xs text-amber-700">La première synchronisation remplace les champs détectés du produit ; les anciennes valeurs sont conservées dans le journal. Les modifications manuelles ultérieures et les corrections de la fiche sont préservées. Vérifiez les résultats et les EPI dans la rubrique 8.</p>
        <Field label="Date de la FDS" hint="La FDS déposée devient la source courante ; indiquez sa date de révision si elle est connue"><Input type="date" value={issueDate} onChange={e => setIssueDate(e.target.value)} /></Field>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Document title" className="sm:col-span-2">
            <Input value={title} onChange={e => setTitle(e.target.value)} placeholder={chemicalName ? `${chemicalName} — Safety Data Sheet` : 'SDS title'} />
          </Field>
          <Field label="Version"><Input value={version} onChange={e => setVersion(e.target.value)} placeholder="1.0" /></Field>
          <Field label="Language">
            <Select value={language} onChange={e => setLanguage(e.target.value)}>
              <option value="en">English</option><option value="fr">Français</option>
              <option value="ar">العربية</option><option value="multi">Multilingual</option>
            </Select>
          </Field>
          <Field label="Issued by"><Input value={issuer} onChange={e => setIssuer(e.target.value)} placeholder="Supplier / LEONI HSEE" /></Field>
          <Field label="Valid until" hint="drives expiry alerts">
            <Input type="date" value={expiry} onChange={e => setExpiry(e.target.value)} />
          </Field>
        </div>
      </div>
    </Modal>
  );
}

function cnDrop(drag: boolean) {
  return [
    'rounded-xl border-2 border-dashed p-6 text-center cursor-pointer transition-all',
    drag ? 'border-brand-500 bg-brand-50 scale-[1.01]' : 'border-slate-300 hover:border-brand-400 hover:bg-slate-50',
  ].join(' ');
}
