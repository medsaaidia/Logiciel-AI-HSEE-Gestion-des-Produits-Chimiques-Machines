import { getSessionUser } from '@/lib/auth';
import DashboardClient from './DashboardClient';
import { AiScope } from '@/components/ai-scope';

/** L'onglet du navigateur nomme l'écran : vingt-deux écrans sous le même titre sont
 * introuvables dès qu'on en a trois d'ouverts, et un signet ne dit rien de son contenu. */
export const metadata = { title: 'Tableau de bord' };

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const user = await getSessionUser();
  return (
    <>
      <AiScope kind="dashboard" label="Tableau de bord HSEE" />
      <DashboardClient role={user?.role ?? 'operator'} />
    </>
  );
}
