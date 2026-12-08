import { getSessionUser } from '@/lib/auth';
import { parkDocuments } from '@/lib/machines-db';
import DocsClient from './DocsClient';

/** L'onglet du navigateur nomme l'écran : vingt-deux écrans sous le même titre sont
 * introuvables dès qu'on en a trois d'ouverts, et un signet ne dit rien de son contenu. */
export const metadata = { title: 'Documents des machines' };

export const dynamic = 'force-dynamic';

/** Les manuels et fiches techniques de tout le parc, sur la page : ce qui nourrit la fiche au poste. */
export default async function MachineDocsPage({ searchParams }: { searchParams: Promise<{ site?: string }> }) {
  const user = await getSessionUser();
  const { site } = await searchParams;
  const { items, summary } = parkDocuments(user, { site: site ?? null });
  return <DocsClient initial={items} summary={summary} />;
}
