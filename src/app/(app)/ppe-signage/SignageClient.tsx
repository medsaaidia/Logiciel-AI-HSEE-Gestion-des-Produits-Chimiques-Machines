'use client';
/*
 * Printable EPI signage sheet: the ISO 7010 mandatory-action ("obligation") signs
 * used across the platform, with the standard reference, the safety phrase in the
 * three site languages and the register PPE items each sign stands for.
 * Print it to post the signage at the chemical stores / mixing stations.
 */
import { useState } from 'react';
import { PPE_SIGNS, PPE_SIGN_LABELS, type PpeSignKey } from '@/lib/iso-7010';
import { PPE_SIGN_ITEMS, PPE_SIGN_ORDER } from '@/lib/ppe-signs';
import { PPE_ITEMS } from '@/lib/i18n';
import { DangerPictogram, PpePictogram } from '@/components/glyphs';
import { RISK_WARN_SIGNS, WARN_SIGN_LABELS, WARN_SIGNS, type WarnSignKey } from '@/lib/iso-7010-warn';
import { RISK_FAMILIES } from '@/lib/machines';
import { Badge, Button, Card, CardHeader } from '@/components/ui';
import { cn } from '@/lib/utils';
import { useLang } from "@/components/lang";

type Cap = 'fr' | 'en' | 'ar';
const CAPS: { id: Cap; label: string }[] = [
  { id: 'fr', label: 'Français' }, { id: 'en', label: 'English' }, { id: 'ar', label: 'العربية' },
];

export default function SignageClient({ userName }: { userName: string }) {
  const { lang, tr } = useLang();
  const [cap, setCap] = useState<Cap>(lang === 'en' ? 'en' : 'fr');
  const [onlyPpe, setOnlyPpe] = useState(false);

  const all = PPE_SIGN_ORDER.filter(k => k in PPE_SIGNS) as PpeSignKey[];
  const withItems = all.filter(k => (PPE_SIGN_ITEMS[k]?.length ?? 0) > 0);
  const keys = onlyPpe ? withItems : all;

  return (
    <div className="space-y-4">
      <Card padded={false} className="overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 bg-gradient-to-r from-navy-950 to-brand-800 text-white flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-[17px] font-extrabold tracking-tight">
              {tr("Signalétique EPI — pictogrammes d'obligation")}
            </h2>
            <p className="text-[12px] text-blue-100/80 mt-0.5">
              {tr("ISO 7010 · disque bleu, symbole blanc — les mêmes signes à l'écran, sur la fiche de poste et dans la FDS simplifiée")}
            </p>
          </div>
          <div className="flex items-center gap-2 no-print">
            <div className="inline-flex rounded-lg bg-white/10 p-0.5 ring-1 ring-white/15">
              {CAPS.map(c => (
                <button key={c.id} onClick={() => setCap(c.id)}
                  className={cn('px-2.5 py-1 rounded-md text-[11.5px] font-semibold transition-colors',
                    cap === c.id ? 'bg-white text-navy-900' : 'text-blue-100 hover:text-white')}>
                  {c.label}
                </button>
              ))}
            </div>
            <Button variant="secondary" size="sm" icon="printer" onClick={() => window.print()}>Imprimer</Button>
          </div>
        </div>

        <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/60">
          <label className="inline-flex items-center gap-2 text-[12px] text-slate-600 no-print cursor-pointer">
            <input type="checkbox" checked={onlyPpe} onChange={e => setOnlyPpe(e.target.checked)} className="accent-brand-600" />
            EPI du registre uniquement ({withItems.length}/{all.length} signes)
          </label>
          <div className="hidden print:flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
            <Badge color="slate">LEONI Tunisia — HSEE</Badge>
            <span>{userName ? tr("Édité par {name}", { name: userName }) : ''}</span>
            <span>{new Date().toLocaleDateString(cap === 'ar' ? 'ar-TN' : cap === 'en' ? 'en-GB' : 'fr-FR')}</span>
          </div>
        </div>

        <ul className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3 p-5">
          {keys.map(k => {
            const lab = PPE_SIGN_LABELS[k];
            const items = PPE_SIGN_ITEMS[k] ?? [];
            return (
              <li key={k} className="rounded-xl border border-slate-200 bg-white p-3 flex flex-col items-center text-center">
                <PpePictogram sign={k} className="w-[86px] h-[86px]" />
                <div className="mt-2 text-[11.5px] font-bold text-slate-800 leading-snug" dir={cap === 'ar' ? 'rtl' : undefined}>
                  {lab[cap]}
                </div>
                <div className="mt-1 text-[9.5px] font-semibold uppercase tracking-wider text-slate-400">
                  {`ISO 7010 · ${lab.iso}`}
                </div>
                <div className={cn('mt-1.5 text-[10px] leading-snug', items.length ? 'text-slate-500' : 'text-slate-400 italic')}>
                  {items.length
                    ? items.map(i => (cap === 'fr' ? PPE_ITEMS[i]?.fr : PPE_ITEMS[i]?.en) ?? i).join(' · ')
                    : tr("Signalétique de zone")}
                </div>
              </li>
            );
          })}
        </ul>
      </Card>

      <Card padded={false} className="overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 bg-gradient-to-r from-amber-500 to-amber-600 text-white flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-[17px] font-extrabold tracking-tight">
              {tr("Signalétique d'attention — pictogrammes de danger")}
            </h2>
            <p className="text-[12px] text-amber-50/90 mt-0.5">
              {tr("ISO 7010 · triangle jaune, contour noir, symbole noir — les signes que la fiche au poste pose dans la grille « Risque / danger »")}
            </p>
          </div>
          <div className="text-[11.5px] text-amber-50/90 no-print">
            {tr("Base")} · {(Object.keys(WARN_SIGN_LABELS) as WarnSignKey[]).length} {tr("signes")}
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3 p-4">
          {(Object.keys(WARN_SIGN_LABELS) as WarnSignKey[]).map(k => {
            const l = WARN_SIGN_LABELS[k];
            const families = RISK_FAMILIES.filter(r => ((RISK_WARN_SIGNS as Record<string, string[]>)[r.key] ?? []).includes(k));
            return (
              <div key={k} className="rounded-lg border border-slate-200 p-2.5 bg-white flex flex-col items-center gap-1 text-center break-inside-avoid">
                <DangerPictogram sign={k} className="w-14 h-14" />
                <span className="font-mono text-[10px] font-bold text-slate-500">{l.iso}</span>
                <span className="text-[11px] font-semibold text-slate-800 leading-tight">{cap === "en" ? l.en : l.fr}</span>
                <span className="text-[9.5px] text-slate-400 leading-tight">
                  {families.length
                    ? families.map(r => r.fr).join(" · ")
                    : tr("aucun risque du registre ne pointe ce signe")}
                </span>
                <span className="text-[8.5px] text-slate-300">{l.lic}</span>
              </div>
            );
          })}
        </div>
        <p className="px-5 pb-4 text-[11.5px] text-slate-500">
          {tr("Un risque du registre qu'aucun signe ISO 7010 ne décrit — le bruit et les vibrations, la manutention manuelle — reste sans pictogramme sur la fiche : la plateforme n'en choisit pas un au hasard, et la case porte le texte du danger.")}
        </p>
      </Card>

      <Card>
        <CardHeader title={tr("Règles d'emploi du symbole")} subtitle="ISO 7010 / ISO 3864-1" />
        <ul className="text-[12.5px] text-slate-600 space-y-1.5 list-disc pl-5">
          <li>
            {tr("Disque bleu")} <span className="font-mono">#005387</span>{tr(", symbole blanc, sans contour : le pictogramme d'obligation se lit « l'action représentée est obligatoire ».")}
          </li>
          <li>
            {tr("Triangle jaune")} <span className="font-mono">#F9A800</span>{tr(", contour noir, symbole noir : le pictogramme d'attention se lit « un danger est présent ici » — il ne remplace pas le texte de la case, il le rend reconnaissable de trois mètres.")}
          </li>
          <li>
            {tr("Le panneau complet ajoute le texte de sécurité dans la langue du site ; le pictogramme seul ne suffit pas quand la référence normative de l'EPI (EN 166, EN 374, EN 140…) doit être précisée.")}
          </li>
          <li>
            {tr("Diamètre minimal conseillé : 100 mm en atelier, 200 mm en zone de circulation — le signe doit rester lisible depuis le point de décision, avant l'entrée dans la zone.")}
          </li>
          <li>
            {tr("Écran et PDF partagent le même tracé vectoriel (fichiers du jeu ISO 7010, Wikimedia Commons) : aucune image bitmap, aucune différence de rendu entre la fiche imprimée et la FDS simplifiée.")}
          </li>
        </ul>
      </Card>
    </div>
  );
}
