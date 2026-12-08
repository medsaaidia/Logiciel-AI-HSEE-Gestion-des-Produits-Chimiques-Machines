import { all } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { siteScope } from '@/lib/scope';
import type { LocationRow, Supplier } from '@/lib/types';
import ChemicalsClient from './ChemicalsClient';

/** L'onglet du navigateur nomme l'écran : vingt-deux écrans sous le même titre sont
 * introuvables dès qu'on en a trois d'ouverts, et un signet ne dit rien de son contenu. */
export const metadata = { title: 'Produits chimiques' };

export const dynamic = 'force-dynamic';

export default async function ChemicalsPage() {
  const user = await getSessionUser();
  const ownSite = siteScope(user);   // plant-bound accounts only ever load their own stores
  const locations = all<LocationRow>(
    `SELECT * FROM locations ${ownSite ? 'WHERE site_code = ?' : ''} ORDER BY code`, ...(ownSite ? [ownSite] : [])
  );
  const suppliers = all<Supplier>('SELECT * FROM suppliers ORDER BY name');
  return (
    <ChemicalsClient
      locations={locations}
      suppliers={suppliers}
      role={user?.role ?? 'operator'}
      userName={user?.name ?? ''}
      userId={user?.id ?? 0}
    />
  );
}
