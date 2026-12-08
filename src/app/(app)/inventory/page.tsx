import { all } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { AiScope } from '@/components/ai-scope';
import { siteScope } from '@/lib/scope';
import type { LocationRow } from '@/lib/types';
import InventoryClient from './InventoryClient';

/** L'onglet du navigateur nomme l'écran : vingt-deux écrans sous le même titre sont
 * introuvables dès qu'on en a trois d'ouverts, et un signet ne dit rien de son contenu. */
export const metadata = { title: 'Stock par emplacement' };

export const dynamic = 'force-dynamic';

export default async function InventoryPage() {
  const user = await getSessionUser();
  const ownSite = siteScope(user);
  const locations = all<LocationRow>(
    `SELECT * FROM locations ${ownSite ? 'WHERE site_code = ?' : ''} ORDER BY code`, ...(ownSite ? [ownSite] : [])
  );
  return (
    <>
      <AiScope kind="inventory" label="Stock &amp; mouvements" />
      <InventoryClient locations={locations} role={user?.role ?? 'operator'} userName={user?.name ?? ''} userId={user?.id ?? 0} />
    </>
  );
}
