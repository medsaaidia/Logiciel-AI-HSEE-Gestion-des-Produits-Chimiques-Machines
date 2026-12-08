import { getSessionUser } from '@/lib/auth';
import SignageClient from './SignageClient';

/** L'onglet du navigateur nomme l'écran : vingt-deux écrans sous le même titre sont
 * introuvables dès qu'on en a trois d'ouverts, et un signet ne dit rien de son contenu. */
export const metadata = { title: 'EPI et signalétique' };

export const dynamic = 'force-dynamic';

/** Printable ISO 7010 mandatory-action (EPI) signage sheet — read-only, all roles. */
export default async function PpeSignagePage() {
  const user = await getSessionUser();
  return <SignageClient userName={user?.name ?? ''} />;
}
