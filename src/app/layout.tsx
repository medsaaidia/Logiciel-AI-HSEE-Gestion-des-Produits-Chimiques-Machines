import './globals.css';
import { getSessionUser } from '@/lib/auth';
import { pickLang, UI_LANG_META } from '@/lib/ui-lang';
import { ToastProvider } from '@/components/ui';

export const metadata = {
  // le gabarit donne à chaque écran son propre onglet ; la racine ne garde son titre complet que là où
  // aucun `metadata` de page n'a été posé (connexion, redirection d'accueil)
  title: { default: 'LEONI HSEE — Chemical Management Platform', template: '%s · HSEE' },
  description:
    'Full-stack HSEE chemical management platform for LEONI Tunisia: chemicals, SDS/MSDS, GHS classification, storage compliance, safety sheets and audit trails.',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0b1a2e',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // la langue du compte se lit dès le premier octet du document : un lecteur d'écran, une recherche
  // ou un correcteur orthographique ne doivent pas attendre l'hydratation pour savoir en quelle
  // langue est l'application. Sans session (écran de connexion), c'est le français, langue de départ.
  const user = await getSessionUser().catch(() => null);
  const lang = UI_LANG_META[pickLang(user?.lang)].html;
  return (
    <html lang={lang}>
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
