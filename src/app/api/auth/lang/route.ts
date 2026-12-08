import { NextRequest } from 'next/server';
import { bad, ok, readJson, secured } from '@/lib/api';
import { get, run } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { DEFAULT_LANG, UI_LANGS as LANGS, isLang, type UiLang as Lang } from '@/lib/ui-lang';

/**
 * GET /api/auth/lang — la langue du compte, telle qu'elle est en base.
 *
 * L'écran n'en a pas besoin au premier rendu (la session la porte déjà), mais le sélecteur s'en sert
 * pour vérifier qu'il n'affiche pas une préférence que le serveur n'aurait pas enregistrée.
 */
export const GET = secured([], async (_req: NextRequest, { user }) =>
  ok({ lang: isLang((user as any)?.lang) ? (user as any).lang : DEFAULT_LANG, langs: LANGS }),
);

/**
 * POST /api/auth/lang — « ce compte lit l'application dans cette langue ».
 *
 * Écrire en base et non dans `localStorage`, c'est le choix assumé : un opérateur change de poste,
 * un shared-account change d'ordinateur, et la fiche imprimée doit suivre la même langue que l'écran
 * qui l'a déclenchée. Seul le titulaire change la sienne ; un administrateur qui gère les comptes
 * passe par la fiche utilisateur.
 */
export const POST = secured([], async (req: NextRequest, { user }) => {
  const body = await readJson(req);
  const asked = (body as any)?.lang;
  if (!isLang(asked)) {
    return bad(`Langue non prise en charge : « ${String(asked ?? '')} ». Choix possibles : ${LANGS.join(', ')}.`, 400);
  }
  const lang = asked as Lang;
  const id = Number((user as any)?.id);
  if (!id) return bad('Session illisible : aucun compte rattaché à cette requête.', 401);
  const before = get<{ lang: string }>('SELECT lang FROM users WHERE id = ?', id);
  if (!before) return bad('Compte introuvable en base.', 404);
  run("UPDATE users SET lang = ?, updated_at = datetime('now') WHERE id = ?", lang, id);
  logAudit({
    userId: id, userName: (user as any)?.name, action: 'update', entityType: 'user', entityId: id,
    entityLabel: String((user as any)?.name ?? (user as any)?.email ?? id),
    details: { champ: 'langue', avant: before.lang ?? DEFAULT_LANG, apres: lang },
  });
  // le premier rendu qui suit vient du serveur : la réponse porte la valeur relue, pas celle demandée
  const after = get<{ lang: string }>('SELECT lang FROM users WHERE id = ?', id);
  return ok({ lang: isLang(after?.lang) ? after!.lang : lang, langs: LANGS, changed: (before.lang ?? DEFAULT_LANG) !== lang });
});
