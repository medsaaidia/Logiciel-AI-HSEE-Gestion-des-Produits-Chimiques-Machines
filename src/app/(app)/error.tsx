'use client';
import { useEffect } from 'react';
import { Button, Card } from '@/components/ui';
import { Icon } from '@/components/icons';
import { useLang } from '@/components/lang';

/**
 * Filet de sécurité d'un écran. Sans lui, une page qui lève au rendu renvoie une réponse 500 nue : c'est
 * ce que « /sds » et « /compliance » faisaient pour *tous* les comptes, découvert seulement à la revue
 * du 2026-11-28 parce qu'aucun contrôle ne parcourait les pages — d'où ce fichier et `npm run test:pages`.
 *
 * Le fichier est posé sur le groupe `(app)` : il couvre donc les vingt-deux écrans de travail d'un seul
 * geste, et rend l'application utilisable ailleurs plutôt que plantée. Le `digest` est affiché parce que
 * c'est ce que l'administrateur retrouve dans les journaux du serveur — un écran qui dit « une erreur est
 * survenue » sans référence oblige l'utilisateur à décrire ce qu'il a fait.
 */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { tr } = useLang();
  useEffect(() => { console.error("[hsee] écran en panne :", error); }, [error]);
  const message = String(error?.message || "").slice(0, 240);
  return (
    <Card className="max-w-2xl mx-auto my-8">
      <div className="flex items-start gap-3.5">
        <span className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 ring-1 ring-amber-200 flex items-center justify-center shrink-0">
          <Icon name="alert" className="w-5 h-5" />
        </span>
        <div className="min-w-0">
          <h2 className="text-[15px] font-bold text-slate-900">{tr("Cet écran n'a pas pu s'afficher")}</h2>
          <p className="text-[12.5px] text-slate-600 mt-1.5 leading-relaxed">
            {tr("Les données déjà enregistrées sont intactes — le problème vient de l'affichage, pas de la base. Vous pouvez réessayer, ou continuer depuis le tableau de bord.")}
          </p>
          <dl className="mt-3.5 rounded-xl bg-slate-50 ring-1 ring-slate-200/70 p-3 text-[11.5px] font-mono space-y-1">
            {message ? (
              <div><dt className="inline text-slate-400">{tr("Message signalé par la page")} · </dt><dd className="inline text-slate-700 break-words">{message}</dd></div>
            ) : null}
            {error?.digest ? (
              <div><dt className="inline text-slate-400">{tr("Référence")} · </dt><dd className="inline text-slate-700">{error.digest}</dd></div>
            ) : null}
          </dl>
          <div className="flex flex-wrap items-center gap-2 mt-4">
            <Button size="sm" icon="refresh" onClick={reset}>{tr("Réessayer")}</Button>
            <a href="/dashboard">
              <Button size="sm" variant="secondary" icon="dashboard">{tr("Retour au tableau de bord")}</Button>
            </a>
          </div>
        </div>
      </div>
    </Card>
  );
}
