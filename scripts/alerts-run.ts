/*
 * Headless alert run — the entry point used by the Windows scheduled task
 * (tools/alerts/register-task.ps1) and by anything else that must deliver alerts whether
 * or not a browser is open:
 *
 *   npm run alerts:run
 *
 * It sweeps every plant, queues (and sends, when HSEE_SMTP_URL is set) the French
 * notification mails, then prints one summary line per figure. Exit code 1 only when the
 * sweep itself failed, so the task scheduler can flag a broken run.
 */
import { smtpConfigured, outboxStats, flushOutbox } from '../src/lib/mail';
import { sweep } from '../src/lib/alerts';

async function main() {
  const res = await sweep({ site: null });
  const flush = smtpConfigured() ? await flushOutbox(200) : { sent: 0, failed: 0, skipped: res.mailed.queued };
  const stats = outboxStats(null);
  console.log(`[hsee-alertes] ${new Date().toISOString()}`);
  console.log(`  alertes retenues      : ${res.found} (nouvelles ${res.opened} · résolues ${res.resolved})`);
  console.log(`  notifications envoyées: ${res.notified} à ${res.recipients} destinataire(s)`);
  console.log(`  mails                 : ${res.mailed.sent + flush.sent} envoyé(s) · ${res.mailed.queued} en file · ${res.mailed.failed} échec(s)${smtpConfigured() ? '' : ' (HSEE_SMTP_URL non défini → .eml dans /alerts)'}`);
  if (res.throttled) console.log(`  report de la passe    : ${res.throttled} alerte(s) non encore notifiée(s) (HSEE_ALERT_MAX_PER_RUN) — la prochaine passe les prendra`);
  console.log(`  file d’envoi          : ${stats.queued} en attente · ${stats.sent} envoyés · ${stats.failed} en échec`);
  console.log(`  comptage mensuel      : période ${res.reviewPeriod} · ${res.pendingZones} zone(s) en attente · relance à partir du jour ${res.reviewDay}${res.reviewDue ? ' (EN COURS)' : ''}`);
}

main().then(() => process.exit(0)).catch(e => { console.error('[hsee-alertes] échec:', e); process.exit(1); });
