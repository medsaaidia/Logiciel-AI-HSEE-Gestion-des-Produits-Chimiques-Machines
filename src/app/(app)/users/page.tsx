import { getSessionUser } from '@/lib/auth';
import UsersClient from './UsersClient';

/** L'onglet du navigateur nomme l'écran : vingt-deux écrans sous le même titre sont
 * introuvables dès qu'on en a trois d'ouverts, et un signet ne dit rien de son contenu. */
export const metadata = { title: 'Comptes et rôles' };

export const dynamic = 'force-dynamic';

export default async function UsersPage() {
  const user = await getSessionUser();
  return <UsersClient role={user?.role ?? 'operator'} currentUserId={user?.id ?? 0} />;
}
