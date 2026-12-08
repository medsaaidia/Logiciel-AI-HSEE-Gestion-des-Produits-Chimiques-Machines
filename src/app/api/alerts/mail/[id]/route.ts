import { NextRequest } from 'next/server';
import { bad, ok, readJson, secured } from '@/lib/api';
import { deliver, emlDocument, markSent } from '@/lib/mail';
import { getMail } from '@/lib/mail';
import { STOCK_EDIT_ROLES } from '@/lib/roles'; // l'écran ne montre déjà ces boutons qu'à ce niveau de droit

/**
 * GET  /api/alerts/mail/[id]      → the message as a downloadable .eml (outbox mode: open it
 *                                   in Outlook and send it yourself, nothing is lost)
 * POST /api/alerts/mail/[id]      → { action: 'retry' | 'sent' }
 */
export const GET = secured([], async (_req: NextRequest, { params }) => {
  const { id } = await params;
  const row = getMail(Number(id));
  if (!row) return bad('Message introuvable', 404);
  return new Response(emlDocument(row), {
    headers: {
      'Content-Type': 'message/rfc822; charset=utf-8',
      'Content-Disposition': `attachment; filename="hsee-alerte-${id}.eml"`,
    },
  });
});

export const POST = secured(STOCK_EDIT_ROLES, async (req: NextRequest, { params }) => {
  const { id } = await params;
  const b = await readJson(req);
  const row = getMail(Number(id));
  if (!row) return bad('Message introuvable', 404);
  if (b.action === 'sent') return ok({ id: row.id, status: markSent(row.id) ? 'sent' : 'failed' });
  const ok2 = await deliver(row.id);
  return ok({ id: row.id, status: ok2 ? 'sent' : 'not sent (relay non configuré ou erreur)' });
});
