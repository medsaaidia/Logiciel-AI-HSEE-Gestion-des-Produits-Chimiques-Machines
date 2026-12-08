import { getSessionUser } from '@/lib/auth';
import SdsClient from './SdsClient';
import { AiScope } from '@/components/ai-scope';

/** L'onglet du navigateur nomme l'écran : vingt-deux écrans sous le même titre sont
 * introuvables dès qu'on en a trois d'ouverts, et un signet ne dit rien de son contenu. */
export const metadata = { title: 'Fiches de données de sécurité' };

export const dynamic = 'force-dynamic';

export default async function SdsPage() {
  const user = await getSessionUser();
  return (
    <>
      <AiScope kind="sds" label="Fiches de données de sécurité" />
      <SdsClient role={user?.role ?? 'operator'} userName={user?.name ?? ''} />
    </>
  );
}
