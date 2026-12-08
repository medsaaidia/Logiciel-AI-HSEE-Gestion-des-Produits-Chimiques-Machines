import { NextRequest } from 'next/server';
import { ok, secured } from '@/lib/api';
import { flushOutbox, outboxStats, smtpConfigured } from '@/lib/mail';

/** POST /api/alerts/flush — hand everything still queued to the relay (no-op without one). */
export const POST = secured([], async (_req: NextRequest, { user }) => {
  const res = await flushOutbox(80);
  return ok({ ...res, stats: outboxStats(null), smtp_configured: smtpConfigured() });
});
