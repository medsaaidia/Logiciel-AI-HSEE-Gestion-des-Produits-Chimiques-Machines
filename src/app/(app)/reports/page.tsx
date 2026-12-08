import ReportsClient from './ReportsClient';

/** L'onglet du navigateur nomme l'écran : vingt-deux écrans sous le même titre sont
 * introuvables dès qu'on en a trois d'ouverts, et un signet ne dit rien de son contenu. */
export const metadata = { title: 'Rapports' };

export const dynamic = 'force-dynamic';

export default function ReportsPage() {
  return <ReportsClient />;
}
