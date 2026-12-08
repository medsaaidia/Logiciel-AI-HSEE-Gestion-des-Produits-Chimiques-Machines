'use client';
import '@/lib/sid'; // auto-installs the ?sid= session plumbing
import { useState } from 'react';
import { usePathname } from 'next/navigation';
import { LangProvider } from './lang';
import { Sidebar } from './sidebar';
import { Topbar } from './topbar';
import type { SessionUser } from '@/lib/types';
import { Translated } from './lang';

export function Shell({ user, children }: { user: SessionUser; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  return (
    // Published for the client helpers (sites.ts boundSite()): a plant-bound account cannot
    // point its views at another plant, and the value is present in the very first render.
    <div className="min-h-screen" data-site-scope={(user as any).site_code ?? undefined}>
      <LangProvider initial={(user as any).lang}>
      <Sidebar user={user} open={open} onClose={() => setOpen(false)} />
      <div className="lg:pl-[264px] flex flex-col min-h-screen">
        <Topbar user={user} onMenu={() => setOpen(true)} />
        <main key={pathname} className="grow p-4 sm:p-5 lg:p-6 max-w-[1500px] w-full mx-auto animate-fade-in">
          {children}
        </main>
        <footer className="no-print px-6 py-3.5 text-[11px] text-slate-400 border-t border-slate-200/70 flex flex-wrap gap-x-4 gap-y-1 justify-between max-w-[1500px] w-full mx-auto">
          <span>© {new Date().getFullYear()} LEONI Tunisia —{' '}
            <Translated text="Plateforme HSEE de gestion produits chimiques et équipements" k="footer.rights" /></span>
          {/* La mention d’auteur est une signature, pas un libellé : elle se lit de la même façon en
              français et en anglais, et n’entre donc pas dans la table de traduction (une paire
              identique y serait refusée comme orpheline). */}
          <span>By <b className="font-semibold text-slate-500">Mohamed Saaidia</b></span>
          <span><Translated text="GHS/CLP · OSHA 29 CFR 1910.1200 · LR99-11 (Tunisia) · Demo seed data" k="footer.note" /></span>
        </footer>
      </div>
      </LangProvider>
    </div>
  );
}
