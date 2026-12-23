'use client';
import { useCallback, useEffect, useState } from 'react';
import { fetchOk } from '@/lib/fetcher';
import { Badge, Button, Card, ErrorState, Field, Input, Skeleton, useToast } from '@/components/ui';
import { canManage } from '@/lib/roles';
import { cn, formatDate } from '@/lib/utils';

import { useLang } from "@/components/lang";
interface Emergency {
  fire_number: string;
  civil_number: string;
  injury_number: string;
  hsee_number: string;
}

interface SiteRow {
  code: string;
  label: string;
  note: string;
  emergency: Emergency;
  updated_at: string | null;
  is_default: boolean;
}

const FIELDS: { key: keyof Emergency; label: string; hint: string }[] = [
  { key: 'fire_number', label: 'Fire / SOS', hint: 'FDS line 1' },
  { key: 'civil_number', label: 'Protection civile', hint: 'FDS line 1' },
  { key: 'injury_number', label: 'Infirmerie', hint: 'worksite accidents' },
  { key: 'hsee_number', label: 'HSEE info', hint: 'Health, Safety, Environment & Energy' },
];

export default function SitesClient({ role }: { role: string }) {
  const { tr } = useLang();
  const toast = useToast();
  const editable = canManage(role as any);

  const [items, setItems] = useState<SiteRow[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Emergency>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    fetchOk('/api/sites')
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('Failed to load sites'))))
      .then(d => {
        const list: SiteRow[] = d.items ?? [];
        setItems(list);
        const dr: Record<string, Emergency> = {};
        for (const s of list) dr[s.code] = { ...s.emergency };
        setDrafts(dr);
      })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);

  const setNum = (code: string, key: keyof Emergency, v: string) =>
    setDrafts(d => ({ ...d, [code]: { ...d[code], [key]: v } }));

  const isDirty = (row: SiteRow) =>
    JSON.stringify(drafts[row.code] ?? {}) !== JSON.stringify(row.emergency);

  const save = async (row: SiteRow) => {
    const draft = drafts[row.code];
    if (!draft) return;
    for (const f of FIELDS) {
      const v = (draft[f.key] ?? '').trim();
      if (!/^[0-9+()\-/\s]{3,24}$/.test(v)) {
        toast.warning('Invalid emergency number', `${row.code} · ${f.label}: digits, +, -, (, ), / only (3–24 chars)`);
        return;
      }
    }
    setBusy(row.code);
    try {
      const res = await fetchOk(`/api/sites/${row.code}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setItems(list => list.map(s => (s.code === row.code ? { ...s, emergency: data.emergency, updated_at: data.updated_at, is_default: false } : s)));
      toast.success(`${row.code} emergency numbers saved`, 'Used by the FDS simplifiée PDF');
    } catch (e: any) {
      toast.error('Save failed', e.message);
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">Sites &amp; emergency numbers</h2>
          <p className="text-[13px] text-slate-500 mt-0.5">
            Per-plant emergency contacts printed on the one-page <b>{tr("FDS simplifiée")}</b>.
            {!editable && ' Read-only for your role.'}
          </p>
        </div>
        <Badge color="brand" className="self-center">7 plants</Badge>
      </div>

      <Card>
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : loading ? (
          <div className="space-y-3">
            {[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-24 rounded-xl" />)}
          </div>
        ) : (
          <div className="space-y-3">
            {items.map(row => {
              const draft = drafts[row.code] ?? row.emergency;
              const dirty = isDirty(row);
              return (
                <div key={row.code} className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="font-extrabold text-slate-800">{row.label}</span>
                      {row.note ? <Badge color="slate">{row.note}</Badge> : null}
                      {row.is_default ? <Badge color="slate">template defaults</Badge> : null}
                      {row.updated_at ? (
                        <span className="text-[11px] text-slate-400">updated {formatDate(row.updated_at)}</span>
                      ) : null}
                    </div>
                    {editable ? (
                      <Button size="sm" variant={dirty ? 'primary' : 'secondary'} onClick={() => save(row)} disabled={busy === row.code || !dirty}>
                        {busy === row.code ? 'Saving…' : dirty ? 'Save numbers' : 'Saved'}
                      </Button>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    {FIELDS.map(f => (
                      <Field key={f.key} label={f.label}>
                        <Input
                          value={draft[f.key] ?? ''}
                          onChange={e => setNum(row.code, f.key, e.target.value)}
                          disabled={!editable}
                          inputMode="tel"
                          placeholder="—"
                          className={cn('font-mono text-[13px]', dirty && 'border-brand-400')}
                        />
                      </Field>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card className="bg-slate-50">
        <div className="text-[13px] text-slate-600 space-y-1">
          <p><b>Excel data import</b> — each site uploads its own workbook from the <a className="text-brand-700 font-semibold underline" href="/chemicals">Chemicals</a> page (<i>Import Excel</i>, top right): the file is parsed with the LEONI <i>green chemical data collection</i> template mapping and upserted into the <b>currently selected site</b> (matches update, new rows insert, nothing is deleted).</p>
          <p className="text-slate-500">Numbers accept digits, <code>+ - ( ) /</code> · defaults are the LEONI template values (31394005 / 198 / 31394004 / 31394052).</p>
        </div>
      </Card>
    </div>
  );
}
