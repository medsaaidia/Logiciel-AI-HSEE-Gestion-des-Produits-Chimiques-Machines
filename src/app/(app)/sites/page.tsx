import { getSessionUser } from '@/lib/auth';
import SitesClient from './SitesClient';

/** L'onglet du navigateur nomme l'écran : vingt-deux écrans sous le même titre sont
 * introuvables dès qu'on en a trois d'ouverts, et un signet ne dit rien de son contenu. */
export const metadata = { title: 'Sites' };

export const dynamic = 'force-dynamic';

export default async function SitesPage() {
  const user = await getSessionUser();
  return <SitesClient role={user?.role ?? 'operator'} />;
}
