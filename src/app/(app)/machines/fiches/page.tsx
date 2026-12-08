import { getSessionUser } from '@/lib/auth';
import { parkFiches } from '@/lib/machines-db';
import FichesClient from './FichesClient';

/** L'onglet du navigateur nomme l'écran : vingt-deux écrans sous le même titre sont
 * introuvables dès qu'on en a trois d'ouverts, et un signet ne dit rien de son contenu. */
export const metadata = { title: 'Fiches au poste' };

export const dynamic = 'force-dynamic';

/**
 * Les fiches de sécurité au poste, vues d'ensemble. La première image vient du serveur — la page est
 * déjà la liste à l'ouverture — et le bouton « recharger » relit par l'API, pour que ce qui s'affiche
 * soit ce qui est en base et non ce qui a été imprimé la dernière fois.
 */
export default async function MachineFichesPage({ searchParams }: { searchParams: Promise<{ site?: string }> }) {
  const user = await getSessionUser();
  const { site } = await searchParams;
  const { items, summary } = parkFiches(user, site ?? null);
  return <FichesClient initial={items} summary={summary} />;
}
