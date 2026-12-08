import { all } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { siteScope } from '@/lib/scope';
import { listMachines } from '@/lib/machines-db';
import type { LocationRow } from '@/lib/types';
import MachinesClient from './MachinesClient';

/** L'onglet du navigateur nomme l'écran : vingt-deux écrans sous le même titre sont
 * introuvables dès qu'on en a trois d'ouverts, et un signet ne dit rien de son contenu. */
export const metadata = { title: 'Registre du parc machines' };

export const dynamic = 'force-dynamic';

/** Module 1 — le parc machines. Le registre se charge côté serveur pour que la première image
 *  soit déjà le registre ; les filtres et l'enregistrement se passent ensuite en client. */
export default async function MachinesPage() {
  const user = await getSessionUser();
  const ownSite = siteScope(user);
  const locations = all<LocationRow>(
    `SELECT * FROM locations ${ownSite ? 'WHERE site_code = ?' : ''} ORDER BY code`, ...(ownSite ? [ownSite] : [])
  );
  const { items, total } = listMachines(user, {});
  return (
    <MachinesClient
      initial={items}
      total={total}
      locations={locations}
      role={user?.role ?? 'operator'}
      userName={user?.name ?? ''}
    />
  );
}
