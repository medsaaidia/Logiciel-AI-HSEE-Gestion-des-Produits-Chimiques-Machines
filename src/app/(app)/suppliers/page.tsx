import { getSessionUser } from '@/lib/auth';
import SuppliersClient from './SuppliersClient';

/** L'onglet du navigateur nomme l'écran : vingt-deux écrans sous le même titre sont
 * introuvables dès qu'on en a trois d'ouverts, et un signet ne dit rien de son contenu. */
export const metadata = { title: 'Fournisseurs' };

export const dynamic = 'force-dynamic';

export default async function SuppliersPage() {
  const user = await getSessionUser();
  return <SuppliersClient role={user?.role ?? 'operator'} userName={user?.name ?? ''} userId={user?.id ?? 0} />;
}
