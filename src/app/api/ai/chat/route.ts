import { NextRequest } from 'next/server';
import { bad, ok, readJson, secured } from '@/lib/api';
import { ask, aiEnabled, type AiContextKind, type ChatMessage } from '@/lib/ai';

/**
 * POST /api/ai/chat — one grounded question about the screen the operator is looking at.
 *
 * Read-only by construction: `ask()` assembles its dossier through src/lib/scope.ts (so an
 * out-of-scope id is refused before anything is sent) and no write path is reachable from
 * here. Every exchange is written to the audit trail as `ai_query`.
 */
export const POST = secured([], async (req: NextRequest, { user }) => {
  if (!aiEnabled()) return bad('Assistance désactivée sur cette installation (HSEE_AI_PROVIDER=off).', 403);
  const b = await readJson(req);
  const question = String(b.question ?? '').trim();
  const kind = (['general','chemical','inventory','location','alerts','dashboard','compliance','sds'] as const)
    .includes(b.context?.kind) ? b.context.kind as AiContextKind : 'general';
  const id = Number.isFinite(Number(b.context?.id)) ? Number(b.context?.id) : null;
  if (kind !== 'general' && !id && (kind === 'chemical' || kind === 'location'))
    return bad("Contexte d'écran manquant : ouvrez une fiche produit ou une zone, puis reposez la question.");
  if (question.length > 1200) return bad('Question trop longue (1 200 caractères maximum).');

  const history: ChatMessage[] = Array.isArray(b.history)
    ? b.history.slice(-8).filter((m: any) => m && typeof m.content === 'string')
        .map((m: any) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content).slice(0, 1500) }))
    : [];

  const res = await ask({ question: question || 'Fais le point sur cette fiche.', kind, id, history, user: user as any });
  return ok(res);
});
