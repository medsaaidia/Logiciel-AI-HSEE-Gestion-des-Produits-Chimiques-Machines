import { NextRequest } from 'next/server';
import { ok, secured } from '@/lib/api';
import { effSite } from '@/lib/scope';
import { currentAlerts, recipientsFor, sweep, alertState } from '@/lib/alerts';

/**
 * POST /api/alerts/sweep — recompute alerts for the caller's plant, open/close alert_state
 * rows and queue (or send) the French notification mails. Fired by the on-page tick, by the
 * /alerts page button and by the Windows task; a save also calls it through `onWrite()`.
 *
 * Deliberately no `userId` here: an analysis run is not somebody's action, it is the schedule
 * speaking, so the whole routing list is mailed — including the zone responsible, who must
 * receive the stock subjects in real time (the request that comes from a save keeps the
 * no-self-mail rule inside `onWrite()`, and `queueMail` still dedupes per day and recipient).
 */
export const POST = secured([], async (_req: NextRequest, { user }) => {
  const result = await sweep({ site: effSite(user, null) });
  return ok(result);
});

/** GET /api/alerts/sweep — the live alert list with who would be mailed about each one. */
export const GET = secured([], async (_req: NextRequest, { user }) => {
  const site = effSite(user, null);
  const alerts = currentAlerts(site).map(a => ({
    kind: a.kind, severity: a.severity, title: a.title, detail: a.detail, href: a.href, site: a.site,
    recipients: recipientsFor(a).map(r => ({ name: r.name || r.email, email: r.email, role: r.role })),
  }));
  const open = alertState?.() ?? [];
  return ok({ alerts, state: open, review: { dueDay: process.env.HSEE_STOCK_REVIEW_DAY ?? '24' } });
});
