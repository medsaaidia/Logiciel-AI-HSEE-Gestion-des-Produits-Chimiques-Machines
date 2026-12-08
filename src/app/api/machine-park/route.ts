import { NextRequest } from 'next/server';
import { bad, ok, secured } from '@/lib/api';
import { parkDocuments, parkFiches } from '@/lib/machines-db';

/**
 * GET /api/machine-park?vue=fiches|documents&site=&type=&sans_manuel=1
 *
 * Les deux vues d'ensemble du parc, sur le même périmètre que le registre : `fiches` répond l'état de
 * la fiche au poste de chaque machine, `documents` répond les manuels et fiches techniques joints. Aucune
 * écriture ici — un écran qui ne fait que montrer ne doit rien pouvoir changer.
 */
export const GET = secured([], async (req: NextRequest, { user }) => {
  const p = req.nextUrl.searchParams;
  const vue = (p.get('vue') ?? 'fiches').toLowerCase();
  const site = p.get('site');
  if (vue === 'fiches') return ok(parkFiches(user, site));
  if (vue === 'documents') return ok(parkDocuments(user, { site, kind: p.get('type'), onlyNoManual: p.get('sans_manuel') === '1' }));
  return bad('Vue attendue : fiches ou documents.', 400);
});
