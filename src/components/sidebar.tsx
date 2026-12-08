'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { Icon, LeoniLogo } from './icons';
import { Avatar, Badge } from './ui';
import { cn } from '@/lib/utils';
import { useLang } from './lang';
import type { SessionUser } from '@/lib/types';
import { ROLE_LABELS } from '@/lib/roles';

interface NavItem { href: string; label: string; icon: string }
interface NavGroup { title: string; items: NavItem[] }

/**
 * La colonne de navigation, dans la langue du compte. Les clés sont traduites à l'appel — la structure,
 * elle, ne dépend pas de la langue : un compte anglais et un compte français voient les mêmes écrans,
 * dans le même ordre.
 */
export function buildNav(role: string, t: (key: string) => string): NavGroup[] {
  /*
   * Deux familles, deux colonnes de même poids. L'ancienne navigation rangeait les machines sous un
   * titre de groupe avec une seule ligne, pendant que l'inventaire chimique en comptait cinq : le parc
   * disparaissait du menu alors qu'il imprime ses propres A4. Les groupes sont donc écrits en miroir —
   * registre, documents, fiches au poste, référentiel d'un côté ; registre, stock, zones, FDS de
   * l'autre — et ce qui sert aux deux (conformité, signalétique, alertes) reste dans un bloc commun.
   */
  const groups: NavGroup[] = [
    { title: t('nav.overview'), items: [{ href: '/dashboard', label: t('nav.dashboard'), icon: 'dashboard' }] },
    {
      // La « fiche sécurité au poste » n'a plus d'entrée côté chimie : elle est faite par le
      // module machines (l'A4 de l'annexe 5). Le poste n'a que faire de deux fiches concurrentes.
      title: t('nav.chemicals'), items: [
        { href: '/chemicals', label: t('nav.products'), icon: 'flask' },
        { href: '/inventory', label: t('nav.inventory'), icon: 'box' },
        { href: '/locations', label: t('nav.locations'), icon: 'pin' },
        { href: '/sds', label: t('nav.sds'), icon: 'book' },
      ]
    },
    {
      title: t('nav.machines'), items: [
        { href: '/machines', label: t('nav.machines_reg'), icon: 'settings' },
        { href: '/machines/documents', label: t('nav.machines_docs'), icon: 'book' },
        { href: '/machines/fiches', label: t('nav.machines_fiches'), icon: 'file' },
        { href: '/machines/emplacements', label: t('nav.machines_areas'), icon: 'pin' },
      ]
    },
    {
      title: t('nav.safety'), items: [
        { href: '/compliance', label: t('nav.compliance'), icon: 'shield' },
        { href: '/compatibility', label: t('nav.compat'), icon: 'layers' },
        { href: '/ppe-signage', label: t('nav.signage'), icon: 'shield' },
        { href: '/suppliers', label: t('nav.suppliers'), icon: 'truck' },
        { href: '/sites', label: t('nav.sites'), icon: 'building' },
      ]
    },
    { title: t('nav.insights'), items: [
      { href: '/alerts', label: t('nav.alerts'), icon: 'mail' },
      { href: '/reports', label: t('nav.reports'), icon: 'chart' },
      { href: '/audit', label: t('nav.audit'), icon: 'history' },
    ] },
  ];
  if (role === 'admin') {
    groups.push({ title: t('nav.admin'), items: [{ href: '/users', label: t('nav.users'), icon: 'users' }] });
  }
  return groups;
}

export function Sidebar({ user, open, onClose }: { user: SessionUser; open: boolean; onClose: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const { t, lang } = useLang();
  const nav = buildNav(user.role, t);
  void lang; // la langue est lue ici : le menu se rend dans celle du compte

  const logout = async () => {
    setBusy(true);
    try { await fetch('/api/auth/logout', { method: 'POST' }); } catch {}
    router.replace('/login');
    router.refresh();
  };

  return (
    <>
      {/* mobile backdrop */}
      <div className={cn('fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-[1px] lg:hidden no-print transition-opacity', open ? 'opacity-100' : 'opacity-0 pointer-events-none')} onClick={onClose} />
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 w-[264px] bg-navy-950 text-slate-300 flex flex-col no-print transition-transform duration-200 ease-out lg:translate-x-0',
          open ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-white/10 shrink-0">
          <Link href="/dashboard" onClick={onClose}><LeoniLogo light /></Link>
          <button className="lg:hidden p-1.5 rounded-lg hover:bg-white/10 text-slate-400" onClick={onClose} aria-label="Close menu">
            <Icon name="x" className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5 fade-mask">
          {groups(nav, pathname, onClose)}
        </nav>

        <div className="border-t border-white/10 p-3 shrink-0">
          <div className="flex items-center gap-2.5 px-1.5 py-1.5">
            <Avatar name={user.name} className="!w-9 !h-9" />
            <div className="min-w-0 grow">
              <div className="text-[13px] font-bold text-white truncate">{user.name}</div>
              <div className="text-[10.5px] text-slate-400 truncate">{user.department || t(`role.${user.role}`)}</div>
            </div>
            <button onClick={logout} disabled={busy} title={t('top.logout')}
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors disabled:opacity-50">
              <Icon name="logout" className="w-4.5 h-4.5 w-[18px] h-[18px]" />
            </button>
          </div>
          <div className="mt-2 px-1.5">
            <Badge color="brand" className="!bg-white/10 !text-blue-200 !ring-white/10 w-full justify-center py-1">{t(`role.${user.role}`)}</Badge>
          </div>
        </div>
      </aside>
    </>
  );
}

function groups(nav: NavGroup[], pathname: string, close: () => void) {
  return nav.map(g => (
    <div key={g.title}>
      <div className="px-3 mb-1.5 text-[10px] font-bold uppercase tracking-[0.13em] text-slate-500">{g.title}</div>
      <ul className="space-y-0.5">
        {g.items.map(item => {
          const active = pathname === item.href || pathname.startsWith(item.href + '/') ||
            (item.href === '/chemicals' && pathname.startsWith('/chemicals'));
          return (
            <li key={item.href}>
              <Link href={item.href} onClick={close}
                className={cn(
                  'group flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13.2px] font-semibold transition-all relative',
                  active ? 'bg-brand-600 text-white shadow-sm shadow-brand-900/40' : 'text-slate-400 hover:text-white hover:bg-white/[0.07]'
                )}>
                <Icon name={item.icon} className={cn('w-[18px] h-[18px] shrink-0 transition-colors', active ? 'text-white' : 'text-slate-500 group-hover:text-slate-300')} />
                <span className="truncate">{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  ));
}
