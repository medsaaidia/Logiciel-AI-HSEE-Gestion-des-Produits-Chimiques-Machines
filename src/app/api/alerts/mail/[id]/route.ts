import { NextRequest } from 'next/server';
import { bad, ok, readJson, secured } from '@/lib/api';
import { deliver, emlDocument, getMail, markSent } from '@/lib/mail';
import { STOCK_EDIT_ROLES } from '@/lib/roles'; // l'écran ne montre déjà ces boutons qu'à ce niveau de droit
import { assertSite } from '@/lib/scope';

/**
 * GET  /api/alerts/mail/[id]      → the message as a downloadable .eml (outbox mode: open it
 *                                   in Outlook and send it yourself, nothing is lost)
 * POST /api/alerts/mail/[id]      → { action: 'retry' | 'sent' }
 */
export const GET = secured([], async (_req: NextRequest, { params, user }) => {
  const { id } = await params;
  const num = Number(id);
  if (!Number.isInteger(num) || num <= 0) return bad('Identifiant invalide', 400);
  const row = getMail(num);
  if (!row) return bad('Message introuvable', 404);
  if (row.site) assertSite(user, row.site);
  else if (user.role !== 'admin' && user.role !== 'country_manager') return bad('Out of scope', 403);
  return new Response(emlDocument(row), {
    headers: {
      'Content-Type': 'message/rfc822; charset=utf-8',
      'Content-Disposition': `attachment; filename="hsee-alerte-${row.id}.eml"`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
});

export const POST = secured(STOCK_EDIT_ROLES, async (req: NextRequest, { params, user }) => {
  const { id } = await params;
  const num = Number(id);
  if (!Number.isInteger(num) || num <= 0) return bad('Identifiant invalide', 400);
  const b = await readJson(req);
  const row = getMail(num);
  if (!row) return bad('Message introuvable', 404);
  if (row.site) assertSite(user, row.site);
  else if (user.role !== 'admin' && user.role !== 'country_manager') return bad('Out of scope', 403);
  if (b.action === 'sent') return ok({ id: row.id, status: markSent(row.id, user.name) ? 'sent' : 'failed' });
  const ok2 = await deliver(row.id);
  return ok({ id: row.id, status: ok2 ? 'sent' : 'not sent (relay non configuré ou erreur)' });
});
