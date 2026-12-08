import { notFound } from 'next/navigation';
import { getSessionUser } from '@/lib/auth';
import { siteScope } from '@/lib/scope';
import { all } from '@/lib/db';
import { getFiche, getMachine, listDocuments, listFiches } from '@/lib/machines-db';
import type { LocationRow } from '@/lib/types';
import MachineDetailClient from './MachineDetailClient';

/** L'onglet du navigateur nomme l'écran : vingt-deux écrans sous le même titre sont
 * introuvables dès qu'on en a trois d'ouverts, et un signet ne dit rien de son contenu. */
export const metadata = { title: 'Dossier machine' };

export const dynamic = 'force-dynamic';

/**
 * Fiche d'une machine : registre, liasse documentaire et fiche de sécurité au poste (brouillon
 * généré, à valider). Le dossier expose aussi l'historique des checklists déjà validées —
 * il se lit via `GET /api/machines/[id]`, la plateforme n'en génère plus (2026-11-25).
 */
export default async function MachineDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getSessionUser();
  let machine: any;
  try {
    machine = getMachine(user, Number(id));
  } catch {
    notFound();
  }
  const ownSite = siteScope(user);
  const locations = all<LocationRow>(
    `SELECT * FROM locations ${ownSite ? 'WHERE site_code = ?' : ''} ORDER BY code`, ...(ownSite ? [ownSite] : [])
  );
  const documents = listDocuments(user, machine.id);
  // une seule lecture de la fiche courante ; la checklist n'est plus un document généré, le dossier
  // ne la recharge donc plus à chaque ouverture (2026-11-25)
  const fiches = listFiches(user, machine.id);
  const latestFiche = fiches[0]?.id ? getFiche(user, fiches[0].id) : null;
  return (
    <MachineDetailClient
      machine={machine} documents={documents}
      fiches={fiches.map(f => ({ ...f, machine: undefined }))}
      latestFiche={latestFiche}
      locations={locations} role={user?.role ?? 'operator'} userName={user?.name ?? ''}
    />
  );
}
