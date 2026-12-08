'use client';
/*
 * Alert notification screen: what the platform considers worth announcing, who would be
 * mailed about each item, and the mail queue itself. With no relay configured
 * (`HSEE_SMTP_URL` empty) every message stays here as a queued `.eml` that opens in Outlook
 * and can be sent by hand — nothing is silently dropped, and « Marquer envoyé » keeps the
 * dedupe so the same open alert is not announced twice in one day.
 */
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Badge, Button, Card, EmptyState, useToast } from '@/components/ui';
import { fetchOk } from '@/lib/fetcher';
import { AiAsk } from '@/components/ai-ask';
import { canEditStock } from '@/lib/roles';

import { useLang } from "@/components/lang";
type Recipient = { name: string; email: string; role: string };
type AlertRow = { kind: string; severity: string; title: string; detail: string; href: string; site: string; recipients: Recipient[] };
type MailRow = {
  id: number; to_addr: string; to_name: string | null; subject: string; kind: string | null; site: string | null;
  severity: string | null; recipient_role: string | null; status: string; attempts: number; error: string | null;
  transport: string | null; created_at: string; sent_at: string | null;
};

const KIND_FR: Record<string, string> = {
  sds_expired: 'FDS périmée', sds_expiring: 'FDS à renouveler', low_stock: 'Stock bas',
  inventory_expired: 'Lot périmé', capacity_exceeded: 'Quantité max dépassée',
  location: 'Conformité du stockage', stock_review_due: 'Comptage mensuel de stock',
};
const SEV_FR: Record<string, 'red' | 'amber' | 'slate'> = { critical: 'red', high: 'amber', medium: 'slate' };
const ROLE_FR: Record<string, string> = {
  country_manager: 'HSEE pays', hsee_manager: 'HSEE plante', store_manager: 'Responsable de zone',
  admin: 'Administrateur', cc: 'Copie',
};
const STATUS_FR: Record<string, string> = {
  queued: 'En file', sent: 'Envoyé', failed: 'Échec', skipped: 'Non envoyé (relay hors service)', duplicate: 'Déjà envoyé',
};

export default function AlertsClient({ role, alerts, mail, stats, smtp, review, noContact = [] }: {
  role: string;
  alerts: AlertRow[];
  noContact?: string[];
  state: any[];
  mail: MailRow[];
  stats: { queued: number; sent: number; failed: number; total: number };
  smtp: boolean;
  review: { period: string; dueToday: boolean; dueDay: number; pendingZones: number; unmanaged: number };
}) {
  const { tr } = useLang();
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const editable = canEditStock(role as any);

  const run = async (what: 'sweep' | 'flush') => {
    setBusy(what);
    try {
      const res = await fetchOk(`/api/alerts/${what}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const d = await res.json();
      if (what === 'sweep') {
        toast.success(tr("Alertes analysées"),
          tr("{found} alerte(s) · {notified} notification(s) · {mailed} mail(s) envoyé(s)", { found: d.found, notified: d.notified, mailed: d.mailed?.sent ?? 0 }) +
          (d.mailed?.queued ? tr(" · {n} en file", { n: d.mailed.queued }) : ''));
      } else {
        toast.success(tr("File d’envoi vidée"), tr("{sent} envoyé(s) · {failed} en échec", { sent: d.sent, failed: d.failed }) + (d.skipped ? tr(" · {n} sans relay", { n: d.skipped }) : ''));
      }
      router.refresh();
    } catch (e: any) {
      toast.error(tr("Envoi impossible"), e?.message ?? tr("Erreur inconnue"));
    } finally { setBusy(''); }
  };

  const act = async (id: number, action: 'retry' | 'sent') => {
    setBusy(`${id}:${action}`);
    try {
      await fetchOk(`/api/alerts/mail/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) });
      toast.success(action === 'sent' ? 'Marqué comme envoyé' : 'Renvoi tenté');
      router.refresh();
    } catch (e: any) { toast.error('Action impossible', e?.message ?? ''); }
    finally { setBusy(''); }
  };

  return (
    <div className="space-y-4">
      <Card className="!p-0 overflow-hidden">
        <div className="p-4 flex flex-wrap items-center gap-3 justify-between">
          <div className="max-w-2xl">
            <h2 className="text-[17px] font-extrabold text-slate-900">{tr("Alertes & notifications par e-mail")}</h2>
            <p className="text-[12.5px] text-slate-500 mt-0.5">
              {tr("Chaque alerte part au")} <strong>{tr("HSEE pays")}</strong> {tr("et au")} <strong>{tr("HSEE manager de la plante")}</strong> ;
              {tr("; les sujets stock (stock bas, lot périmé, quantité max dépassée, comptage mensuel) partent aussi au")} <strong>{tr("responsable de la zone")}</strong>{tr(". Transport :")}{' '}
              {smtp
                ? <span className="font-semibold text-emerald-700">{tr("relais SMTP configuré (HSEE_SMTP_URL)")}</span>
                : <span className="font-semibold text-amber-700">{tr("aucun relais configuré — les messages restent en file ci-dessous, téléchargeables en .eml")}</span>}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => run('flush')}>{tr("Vider la file")}</Button>
            <Button size="sm" disabled={!!busy} onClick={() => run('sweep')}>{busy === 'sweep' ? 'Analyse…' : 'Analyser et notifier'}</Button>
            <AiAsk kind="alerts" question="Quelles sont les alertes critiques à traiter en premier, et qui les reçoit ?" />
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 border-t border-slate-100 divide-x divide-slate-100 text-center">
          {([['En file', stats.queued, 'text-amber-700'], ['Envoyés', stats.sent, 'text-emerald-700'],
             ['En échec', stats.failed, 'text-red-700'], ['Total', stats.total, 'text-slate-700']] as const).map(([label, n, cls]) => (
            <div key={label} className="p-3">
              <div className={`text-[20px] font-extrabold ${cls}`}>{n}</div>
              <div className="text-[11.5px] uppercase tracking-wide text-slate-500">{tr(label)}</div>
            </div>
          ))}
        </div>
      </Card>

      <Card className="!p-0 overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center gap-2 justify-between">
          <h3 className="font-bold text-slate-900">{tr("Alertes ouvertes ({n})", { n: alerts.length })}</h3>
          <div className="text-[12px] text-slate-500">
            {tr("Comptage mensuel")} <strong>{review.period}</strong> :{' '}
            {review.pendingZones === 0
              ? <span className="text-emerald-700 font-semibold">{tr("fait partout")}</span>
              : <span className={review.dueToday ? 'text-red-700 font-semibold' : 'text-slate-600'}>
                  {tr("{n} zone(s) en attente", { n: review.pendingZones })}{review.dueToday ? tr(" — relance en cours") : tr(" — relance à partir du jour {d}", { d: review.dueDay })}
                </span>}
            {review.unmanaged > 0 && <> · <span className="text-amber-700 font-semibold">{tr("{n} zone(s) sans responsable nommé", { n: review.unmanaged })}</span></>}
            {noContact.length > 0 && <> · <span className="text-red-700 font-semibold">{tr("aucun HSEE manager nommé pour {l}", { l: noContact.join(", ") })}</span></>}
          </div>
        </div>
        {alerts.length === 0 ? (
          <EmptyState title={tr("Aucune alerte")} description={tr("Rien à signaler pour votre périmètre.")} />
        ) : (
          <ul className="divide-y divide-slate-100">
            {alerts.map((a, i) => (
              <li key={`${a.kind}-${i}`} className="p-4 flex flex-col sm:flex-row gap-3 sm:items-start justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <Badge color={SEV_FR[a.severity] ?? 'slate'}>{(KIND_FR[a.kind] ?? a.kind).toUpperCase()}</Badge>
                    <span className="text-[11.5px] font-mono text-slate-400">{a.site}</span>
                    <Link href={a.href} className="text-[13px] font-bold text-brand-700 hover:underline">{a.title}</Link>
                  </div>
                  <p className="text-[12.5px] text-slate-600">{a.detail}</p>
                </div>
                <div className="shrink-0 text-[11.5px] text-slate-500 sm:text-right">
                  <div className="font-semibold text-slate-600 mb-0.5">Destinataires ({a.recipients.length})</div>
                  {a.recipients.map(r => (
                    <div key={r.email}>{r.name || r.email} <span className="text-slate-400">· {tr(ROLE_FR[r.role] ?? r.role)}</span></div>
                  ))}
                  {a.recipients.length === 0 && <div className="text-amber-700">{tr("aucun destinataire joignable — vérifier les comptes")}</div>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="!p-0 overflow-hidden">
        <div className="p-4 border-b border-slate-100">
          <h3 className="font-bold text-slate-900">{tr("File d’envoi ({n} derniers)", { n: mail.length })}</h3>
          <p className="text-[12px] text-slate-500 mt-0.5">
            {tr("Le .eml s’ouvre dans Outlook/Thunderbird et part par votre messagerie ; « Marquer envoyé » clôt la notification du jour.")}
          </p>
        </div>
        {mail.length === 0 ? <EmptyState title={tr("Aucun message")} description={tr("Les notifications apparaîtront ici.")} /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead className="bg-slate-50 text-slate-500">
                <tr>{['Destinataire', 'Sujet', 'Statut', 'Créé', 'Actions'].map(h => <th scope="col" key={h} className="text-left font-semibold px-3 py-2 whitespace-nowrap">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {mail.map(m => (
                  <tr key={m.id} className="align-top">
                    <td className="px-3 py-2 whitespace-nowrap">
                      <div className="font-semibold text-slate-800">{m.to_name || m.to_addr}</div>
                      <div className="text-slate-500">{m.to_addr}</div>
                      <div className="text-[11px] text-slate-400">{tr(ROLE_FR[m.recipient_role ?? ''] ?? m.recipient_role)}</div>
                    </td>
                    <td className="px-3 py-2">
                      <div className="text-slate-800">{m.subject}</div>
                      {m.error ? <div className="text-[11.5px] text-red-600">{m.error}</div> : null}
                      {m.transport ? <div className="text-[11px] text-slate-400">via {m.transport} · {m.attempts} tentative(s)</div> : null}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <Badge color={m.status === 'sent' ? 'green' : m.status === 'failed' ? 'red' : m.status === 'queued' ? 'amber' : 'slate'}>
                        {tr(STATUS_FR[m.status] ?? m.status)}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-slate-500 whitespace-nowrap">{m.created_at?.slice(0, 16)}</td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1.5">
                        <a href={`/api/alerts/mail/${m.id}`}><Button size="sm" variant="ghost" icon="download">.eml</Button></a>
                        {editable && m.status !== 'sent' ? (
                          <>
                            <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => act(m.id, 'retry')}>Renvoyer</Button>
                            <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => act(m.id, 'sent')}>{tr("Marquer envoyé")}</Button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
