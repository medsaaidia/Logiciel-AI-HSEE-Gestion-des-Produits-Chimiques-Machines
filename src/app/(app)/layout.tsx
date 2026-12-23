import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { getSessionUser } from '@/lib/auth';
import { Shell } from '@/components/shell';

export const metadata: Metadata = {
  // le gabarit est repris ici plutôt que laissé à la racine : un écran du groupe sans titre à lui
  // (signalétique de compatibilité, redirection « /safety-sheets ») porte le nom de la plateforme, pas
  // « LEONI HSEE Platform · HSEE »
  title: { default: 'LEONI HSEE', template: '%s · HSEE' },
};

import AlertPump from '@/components/alert-pump';
import AiDrawer from '@/components/ai-drawer';
import { canEditStock } from '@/lib/roles';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect('/login');
  return <Shell user={user}>{children}      {canEditStock(user.role) && <AlertPump />}
      <AiDrawer />
      </Shell>;
}
