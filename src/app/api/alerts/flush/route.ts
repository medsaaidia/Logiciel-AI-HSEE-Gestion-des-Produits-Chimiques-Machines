import { NextRequest } from 'next/server';
import { ok, secured } from '@/lib/api';
import { flushOutbox, outboxStats, smtpConfigured } from '@/lib/mail';
import { STOCK_EDIT_ROLES } from '@/lib/roles';
import { effSite } from '@/lib/scope';

/** POST /api/alerts/flush — hand everything still queued for the caller's scope to the relay. */
export const POST = secured(STOCK_EDIT_ROLES, async (_req: NextRequest, { user }) => {
  const site = effSite(user, null);
  const res = await flushOutbox(80, site);
  return ok({ ...res, stats: outboxStats(site), smtp_configured: smtpConfigured() });
});
