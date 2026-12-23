import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/auth';
import { all, get } from '@/lib/db';
import { effSite } from '@/lib/scope';
import { alertState, currentAlerts, recipientsFor, reviewPeriod, reviewDueToday, reviewDueDay } from '@/lib/alerts';
import { listMail, outboxStats, smtpConfigured } from '@/lib/mail';
import AlertsClient from './AlertsClient';
import { AiScope } from '@/components/ai-scope';

/** L'onglet du navigateur nomme l'écran : vingt-deux écrans sous le même titre sont
 * introuvables dès qu'on en a trois d'ouverts, et un signet ne dit rien de son contenu. */
export const metadata = { title: 'Alertes' };

export const dynamic = 'force-dynamic';

export default async function AlertsPage() {
  const user = await getSessionUser();
  if (!user) redirect('/login');
  const site = effSite(user, null);
  const alerts = currentAlerts(site).map(a => ({
    kind: a.kind, severity: a.severity, title: a.title, detail: a.detail, href: a.href, site: a.site,
    recipients: recipientsFor(a).map(r => ({ name: r.name || r.email, email: r.email, role: r.role })),
  }));
  const pendingZones = get<{ n: number }>(
    `SELECT COUNT(*) n FROM locations l
     WHERE l.status = 'active' ${site ? 'AND l.site_code = ?' : ''}
       AND NOT EXISTS (SELECT 1 FROM stock_reviews r WHERE r.location_id = l.id AND r.period = ? AND r.status = 'done')`,
    ...(site ? [site] : []), reviewPeriod())?.n ?? 0;
  const hseePlants = new Set((all<{ site_code: string }>(
    `SELECT DISTINCT site_code FROM users WHERE active = 1 AND email != '' AND role = 'hsee_manager' AND site_code IS NOT NULL`) ?? []).map(r => r.site_code));
  const seenPlants = new Set(alerts.map(a => a.site));
  const noContact = [...seenPlants].filter(s => !hseePlants.has(s)).sort();
  const unmanaged = get<{ n: number }>(
    `SELECT COUNT(*) n FROM locations WHERE status = 'active' AND manager_user_id IS NULL ${site ? 'AND site_code = ?' : ''}`,
    ...(site ? [site] : []))?.n ?? 0;
  return (
    <>
    <AiScope kind="alerts" label="Alertes & notifications" />
    <AlertsClient
      role={user?.role ?? 'operator'}
      alerts={alerts}
      state={alertState(site)}
      mail={listMail({ site, limit: 60 })}
      stats={outboxStats(site)}
      noContact={noContact}
      smtp={smtpConfigured()}
      review={{ period: reviewPeriod(), dueToday: reviewDueToday(), dueDay: reviewDueDay(), pendingZones, unmanaged }}
    />
    </>
  );
}
