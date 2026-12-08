'use client';
import { Card } from '@/components/ui';
import { useLang } from '@/components/lang';

/**
 * Une adresse qui ne désigne aucun écran. La nommer plutôt que laisser Next rendre son 404 par défaut
 * évite deux choses : un collaborateur qui tape « /chemical » ou qui suit un signet périmé (la fiche
 * sécurité au poste a changé d'adresse le 2026-11-25) voit où reprendre, et l'application ne renvoie
 * jamais une page sans explication sur un poste d'atelier.
 */
export default function NotFound() {
  // la page 404 suit la langue du compte, comme le filet d'erreur : un écran rangé ailleurs ne doit
  // pas se lire en français chez un compte anglais
  const { tr } = useLang();
  return (
    <Card className="max-w-2xl mx-auto my-8">
      <h2 className="text-[15px] font-bold text-slate-900">{tr("Cette page n'existe pas")}</h2>
      <p className="text-[12.5px] text-slate-600 mt-1.5 leading-relaxed">
        {tr("L'adresse est peut-être ancienne, ou l'écran a été rangé ailleurs. Reprenez depuis le tableau de bord — tout ce qui a déjà été enregistré est resté en place.")}
      </p>
      <div className="flex flex-wrap gap-2 mt-4">
        <a href="/dashboard" className="text-[12.5px] font-bold text-brand-700 hover:underline">{tr("Tableau de bord")}</a>
        <a href="/chemicals" className="text-[12.5px] font-bold text-brand-700 hover:underline">{tr("Produits chimiques")}</a>
        <a href="/machines" className="text-[12.5px] font-bold text-brand-700 hover:underline">{tr("Registre du parc")}</a>
      </div>
    </Card>
  );
}
