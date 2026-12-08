'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { withSid } from '@/lib/sid';
import { Icon } from '@/components/icons';
import { useLang } from '@/components/lang';
import { Badge, Button, Modal, useToast } from '@/components/ui';
import { FDS_SECTION_MAX, type FdsSectionKey } from '@/lib/fds-override';
import { cn } from '@/lib/utils';

/*
 * Corriger la FDS simplifiée avant de l'imprimer.
 *
 * La page n'est pas une saisie libre : six rubriques, celles que l'A4 du poste affiche, et rien d'autre.
 * Une rubrique laissée vide garde la phrase dérivée de la FDS du fournisseur ; une rubrique remplacée
 * porte la trace de son auteur en pied de page. C'est un correctif d'affichage au poste, pas un second
 * document : la FDS complète reste dans le dossier et se relit à côté.
 *
 * Ce que l'éditeur n'ouvre pas, et le dit : les pictogrammes GHS, la classification CLP et les numéros
 * d'urgence. Un seul agent ne réécrit pas une dangerosité ni un numéro de secours sur un papier affiché
 * devant l'opérateur — ces corrections se font à la source (fiche du produit, réglages de la plante) et
 * la feuille imprimée les relit à chaque tirage.
 */

interface Rubric {
  key: FdsSectionKey; fr: string; en: string; hint: string; texte: string; corrigee: boolean;
}

export function FdsOverrideEditor({ chemicalId, open, onClose, editable, label }: {
  chemicalId: number; open: boolean; onClose: () => void; editable: boolean;
  /** « FDS 1.5 · révisée le … » — la référence du document dont le texte dérive, rappelée dans le bandeau */
  label?: string;
}) {
  const { tr } = useLang();
  const router = useRouter();
  const toast = useToast();
  const [rubrics, setRubrics] = useState<Rubric[] | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [stamp, setStamp] = useState<{ by: string; at: string }>({ by: '', at: '' });
  const [busy, setBusy] = useState<'' | 'save' | 'reset'>('');
  const [shown, setShown] = useState(false);   // l'aperçu imprimé, dans un second volet

  async function load() {
    const j = await fetch(withSid(`/api/chemicals/${chemicalId}/fds-override`))
      .then(r => r.json()).catch(() => ({}));
    const it: any = j?.item ?? {};
    const rs: Rubric[] = Array.isArray(it.rubriques) ? it.rubriques : [];
    setRubrics(rs);
    setDraft(Object.fromEntries(rs.map(r => [r.key, r.texte])));
    setStamp({ by: String(it.edited_by ?? ''), at: String(it.edited_at ?? '') });
  }

  useEffect(() => {
    if (!open) return;
    let dead = false;
    setRubrics(null); setShown(false);
    load().catch(() => { if (!dead) setRubrics([]); });
    return () => { dead = true; };
    /* le correctif ne s'ouvre qu'après un clic : `load` lit l'état enregistré à cet instant */
  }, [open, chemicalId]);

  const dirty = !!rubrics?.some(r => (draft[r.key] ?? '') !== r.texte);

  async function save() {
    setBusy('save');
    try {
      const res = await fetch(withSid(`/api/chemicals/${chemicalId}/fds-override`), {
        method: 'PATCH', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sections: draft }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(String(j?.error ?? j?.message ?? `HTTP ${res.status}`).slice(0, 220));
      setStamp({ by: String(j?.item?.edited_by ?? ''), at: String(j?.item?.edited_at ?? '') });
      await load();
      router.refresh();
      toast.success(tr("FDS simplifiée corrigée — la page imprimée porte la correction, la FDS du fournisseur reste dans le dossier."));
    } catch (e: any) {
      toast.error(String(e?.message ?? e));
    } finally { setBusy(''); }
  }

  async function reset() {
    setBusy('reset');
    try {
      const res = await fetch(withSid(`/api/chemicals/${chemicalId}/fds-override`), { method: 'DELETE' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await load();
      router.refresh();
      toast.success(tr("Correctif retiré — la fiche imprimée redevient celle que la FDS du fournisseur autorise."));
    } catch (e: any) {
      toast.error(String(e?.message ?? e));
    } finally { setBusy(''); }
  }

  return (
    <Modal open={open} onClose={onClose} size="xl"
      title={tr("Corriger la FDS simplifiée avant impression")}
      subtitle={tr("Six rubriques, celles que la page au poste affiche. Ne corrigez que la phrase qui ne convient pas à ce poste — une rubrique laissée vide garde le texte de la FDS du fournisseur.")}
      footer={
        <div className="flex w-full flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" icon="printer" onClick={() => setShown(s => !s)}>
            {shown ? tr("Fermer l’aperçu") : tr("Voir ce qui s’imprime")}
          </Button>
          <a href={withSid(`/api/chemicals/${chemicalId}/fds?fmt=xlsx`)} rel="noreferrer" className="ml-auto">
            <Button variant="secondary" size="sm" icon="download">{tr("Ouvrir en classeur")}</Button>
          </a>
          <a href={withSid(`/api/chemicals/${chemicalId}/fds`)} target="_blank" rel="noreferrer">
            <Button variant="secondary" size="sm" icon="download">{tr("Ouvrir la fiche imprimée")}</Button>
          </a>
          {editable ? (
            <Button size="sm" icon="check" disabled={!dirty || busy === 'save'} onClick={save}>
              {busy === 'save' ? tr("Enregistrement…") : tr("Enregistrer la correction")}
            </Button>
          ) : null}
          {editable && stamp.at ? (
            <Button variant="danger" size="sm" disabled={busy === 'reset'} onClick={reset}>
              {busy === 'reset' ? tr("Retrait…") : tr("Retirer le correctif")}
            </Button>
          ) : null}
        </div>
      }>
      {!rubrics ? (
        <div className="py-10 text-center text-[13px] text-slate-500">{tr("Chargement des rubriques…")}</div>
      ) : (
        <div className="space-y-3.5">
          {stamp.at ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 px-3.5 py-2.5 text-[12px] font-semibold text-amber-800 ring-1 ring-amber-100">
              <Icon name="check" className="h-4 w-4 shrink-0" />
              <span>{tr("Corrigée par")} {stamp.by || '—'} · {stamp.at}</span>
              <Badge color="amber">{rubrics.filter(r => r.corrigee).length} {tr("rubrique(s) corrigée(s)")}</Badge>
              <span className="ml-auto font-normal text-amber-700/80">{tr("la FDS du fournisseur reste inchangée dans le dossier")}</span>
            </div>
          ) : (
            <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-[12px] text-slate-600 ring-1 ring-slate-200/70">
              {tr("Aucune correction enregistrée — la fiche s’imprime telle que la FDS du fournisseur l’autorise.")}
              {label ? ` (${label})` : ''}
            </div>
          )}

          {rubrics.map(r => {
            const v = draft[r.key] ?? '';
            const n = v.length;
            const over = n > FDS_SECTION_MAX;
            const changed = v.trim() !== r.texte.trim();
            return (
              <div key={r.key} className={cn('rounded-xl border px-3.5 py-3',
                changed ? 'border-amber-200 bg-amber-50/40' : 'border-slate-200 bg-white')}>
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="text-[12.5px] font-bold text-slate-800">{tr(r.fr)}</span>
                  <span className="text-[11px] text-slate-400">{tr(r.hint)}</span>
                  {r.corrigee ? <Badge color="amber">{tr("corrigée")}</Badge> : null}
                  {changed && !r.corrigee ? <Badge color="slate">{tr("à enregistrer")}</Badge> : null}
                  <span className={cn('ml-auto text-[11px] tabular-nums', over ? 'font-bold text-red-600' : 'text-slate-400')}>
                    {n} / {FDS_SECTION_MAX}
                  </span>
                </div>
                <textarea
                  value={v} disabled={!editable} rows={v ? 4 : 3}
                  onChange={e => setDraft(d => ({ ...d, [r.key]: e.target.value.slice(0, FDS_SECTION_MAX + 120) }))}
                  placeholder={r.texte || tr("Rien à signaler")}
                  className={cn('mt-2 w-full resize-y rounded-lg border px-2.5 py-2 text-[12.5px] leading-relaxed outline-none',
                    'focus:ring-2 focus:ring-brand-500/25 disabled:bg-slate-50 disabled:text-slate-600',
                    over ? 'border-red-300' : 'border-slate-200')}
                />
                {over ? (
                  <p className="mt-1 text-[11px] font-semibold text-red-600">
                    {tr("Trop long pour la page —")} {FDS_SECTION_MAX} {tr("caractères par rubrique, la page A4 est mesurée.")}
                  </p>
                ) : null}
              </div>
            );
          })}

          {shown ? (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
              <div className="flex items-center gap-2 border-b border-slate-200 bg-white px-3 py-2 text-[11.5px] text-slate-500">
                <Icon name="printer" className="h-3.5 w-3.5" />
                {tr("Aperçu de la page imprimée — les rubriques telles qu’enregistrées, telles qu’elles sortiront.")}
              </div>
              {/* l'aperçu relit la fiche déjà enregistrée : ce que l'on voit est ce que l'on imprime,
                  pas une seconde mise en page qui pourrait contredire le document */}
              <iframe title="FDS" src={withSid(`/api/chemicals/${chemicalId}/fds`)} className="h-[460px] w-full bg-white" />
            </div>
          ) : null}

          {!editable ? (
            <p className="text-[11.5px] text-slate-500">
              {tr("Lecture seule — la correction est réservée au superviseur, au responsable HSEE de site et au pays.")}
            </p>
          ) : null}
        </div>
      )}
    </Modal>
  );
}
