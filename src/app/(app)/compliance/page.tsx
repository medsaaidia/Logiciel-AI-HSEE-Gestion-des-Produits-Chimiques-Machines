import ComplianceClient from './ComplianceClient';
import { AiScope } from '@/components/ai-scope';

/** L'onglet du navigateur nomme l'écran : vingt-deux écrans sous le même titre sont
 * introuvables dès qu'on en a trois d'ouverts, et un signet ne dit rien de son contenu. */
export const metadata = { title: 'Conformité des stockages' };

export const dynamic = 'force-dynamic';

export default function CompliancePage() {
  return (
    <>
      <AiScope kind="compliance" label="Conformité des stockages" />
      <ComplianceClient />
    </>
  );
}
