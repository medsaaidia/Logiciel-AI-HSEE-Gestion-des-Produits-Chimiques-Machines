import { NextRequest } from 'next/server';
import { bad, ok, publicRoute } from '@/lib/api';
import { flushOutbox, outboxStats, smtpConfigured } from '@/lib/mail';
import { sweep } from '@/lib/alerts';
import crypto from 'node:crypto';

/**
 * POST /api/alerts/run — unattended entry point for the Windows scheduled task
 * (`tools/alerts/register-task.ps1`). Authenticated by a shared secret instead of a session,
 * because the task runs as the machine account, not as a user:
 *
 *   HSEE_ALERT_TOKEN=<secret>  →  header  x-hsee-token: <secret>
 *
 * It sweeps every plant, flushes the mail queue and answers with counters. No site scope is
 * applied: this is the platform-wide run.
 */
export const POST = publicRoute(async (req: NextRequest) => {
  const expected = String(process.env.HSEE_ALERT_TOKEN ?? '').trim();
  if (!expected) return bad('Notifications par planificateur désactivées : définissez HSEE_ALERT_TOKEN dans .env.local', 403);
  const given = req.headers.get('x-hsee-token') ?? req.nextUrl.searchParams.get('token') ?? '';
  const same = crypto.timingSafeEqual(Buffer.from(String(given).padEnd(64).slice(0, 64)), Buffer.from(expected.padEnd(64).slice(0, 64)));
  if (!same) return bad('Jeton invalide', 401);
  const result = await sweep({ site: null, force: false });
  const flush = await flushOutbox(120);
  return ok({ ...result, flush, stats: outboxStats(null), smtp_configured: smtpConfigured(), ran_at: new Date().toISOString() });
});
