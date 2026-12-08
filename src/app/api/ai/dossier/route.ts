import { NextRequest } from 'next/server';
import { bad, ok, readJson, secured } from '@/lib/api';
import { aiEnabled, copilotDossier, type AiContextKind } from '@/lib/ai';

/**
 * POST /api/ai/dossier — the same context the in-app assistant uses, as plain text to paste
 * into Microsoft 365 Copilot, plus the link to open it.
 *
 * Deliberately NOT a `?q=` deep link by default: a URL query executed as a prompt in the
 * user's authenticated Copilot session is the Reprompt / Copilot SearchLeak class of issues,
 * so the platform copies the dossier and lets the operator paste it. HSEE_AI_DEEPLINK_PREFILL=1
 * switches the prefill on for sites that accept that trade-off (the text is sanitised either way).
 */
export const POST = secured([], async (req: NextRequest, { user }) => {
  if (!aiEnabled()) return bad('Assistance désactivée sur cette installation (HSEE_AI_PROVIDER=off).', 403);
  const b = await readJson(req);
  const kind = (['general','chemical','inventory','location','alerts','dashboard','compliance','sds'] as const)
    .includes(b.context?.kind) ? b.context.kind as AiContextKind : 'general';
  const id = Number.isFinite(Number(b.context?.id)) ? Number(b.context?.id) : null;
  const d = copilotDossier({ kind, id, question: String(b.question ?? '').slice(0, 1200), user: user as any });
  return ok(d);
});
