'use client';
import Link from 'next/link';
import { fetchOk } from '@/lib/fetcher';
import { SITE_CODES, SITE_META, boundSite } from '@/lib/sites';
import { useSite } from '@/lib/use-site';
import { withSid } from '@/lib/sid';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { Avatar, Spinner } from './ui';
import { cn, relativeTime } from '@/lib/utils';
import { ROLE_LABELS } from '@/lib/roles';
import type { SessionUser } from '@/lib/types';
import { useLang } from './lang';
import { UI_LANGS, UI_LANG_META } from '@/lib/ui-lang';

/** Une route -> une clé de libellé. Le titre s'affiche dans la langue du compte, la route non. */
const TITLES: [string, string][] = [
  ['/dashboard', 'title.dashboard'],
  ['/chemicals', 'title.chemicals'],
  ['/inventory', 'title.inventory'],
  ['/locations', 'title.locations'],
  ['/suppliers', 'title.suppliers'],
  ['/machines/documents', 'title.machines_docs'],
  ['/machines/fiches', 'title.machines_fiches'],
  ['/machines/emplacements', 'title.machines_areas'],
  ['/machines', 'title.machines'],
  ['/sds', 'title.sds'],
  ['/ppe-signage', 'title.signage'],
  ['/sites', 'title.sites'],
  ['/compliance', 'title.compliance'],
  ['/compatibility', 'title.compat'],
  ['/reports', 'title.reports'],
  ['/audit', 'title.audit'],
  ['/users', 'title.users'],
];

function titleKey(path: string): string {
  if (path.startsWith('/chemicals/')) return 'title.chemical';
  if (path.startsWith('/machines/')) return 'title.machine';
  const match = TITLES.find(([href]) => path === href || path.startsWith(href + '/'));
  return match ? match[1] : 'title.app';
}

export function Topbar({ user, onMenu }: { user: SessionUser; onMenu: () => void }) {
  const { t, lang, setLang, saving } = useLang();
  const pathname = usePathname();
  const router = useRouter();
  const [alerts, setAlerts] = useState<any[]>([]);
  const [bellOpen, setBellOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [q, setQ] = useState('');
  const [site, setSite] = useSite();
  // Plant-bound account → the selector is a read-only chip. `user.site_code` is known while
  // rendering on the server, so the locked state is in the very first paint (no flash).
  const bound = user?.site_code ?? boundSite();
  const [siteOpen, setSiteOpen] = useState(false);
  const [results, setResults] = useState<any[] | null>(null);
  const [searching, setSearching] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  const bellRef = useRef<HTMLDivElement>(null);
  const siteRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // load alerts once
  useEffect(() => {
    fetchOk('/api/dashboard')
      .then(r => r.ok ? r.json() : null)
      .then(d => d?.alerts && setAlerts(d.alerts))
      .catch(() => {});
  }, []);

  // close popovers on route change
  useEffect(() => { setBellOpen(false); setMenuOpen(false); setSiteOpen(false); setResults(null); setQ(''); }, [pathname]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as any)) setResults(null);
      if (bellRef.current && !bellRef.current.contains(e.target as any)) setBellOpen(false);
        if (siteRef.current && !siteRef.current.contains(e.target as any)) setSiteOpen(false);
      if (menuRef.current && !menuRef.current.contains(e.target as any)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  // debounced chemical search
  const timer = useRef<any>(null);
  const onSearch = (v: string) => {
    setQ(v);
    clearTimeout(timer.current);
    if (v.trim().length < 2) { setResults(null); return; }
    setSearching(true);
    timer.current = setTimeout(async () => {
      try {
        const r = await fetchOk(`/api/chemicals?q=${encodeURIComponent(v)}&limit=6`);
        const d = await r.json();
        setResults(d.items ?? []);
      } catch { setResults([]); } finally { setSearching(false); }
    }, 280);
  };

  const critical = alerts.filter(a => a.severity === 'critical').length;

  return (
    <header className="sticky top-0 z-30 h-16 bg-white/85 backdrop-blur border-b border-slate-200 flex items-center gap-2 sm:gap-3 px-3 sm:px-5 no-print">
      <button onClick={onMenu} className="lg:hidden p-2 -ml-1 rounded-lg text-slate-600 hover:bg-slate-100" aria-label={t('top.menu')}>
        <Icon name="menu" className="w-5 h-5" />
      </button>

      <div className="hidden sm:flex items-baseline gap-2 min-w-0 mr-auto">
        <h1 className="text-[15px] font-extrabold text-slate-900 truncate">{t(titleKey(pathname))}</h1>
        <span className="text-[11px] text-slate-400 font-medium hidden md:inline">LEONI Tunisia · HSEE</span>
      </div>

      {/* quick search */}
      <div ref={searchRef} className="relative grow sm:grow-0 sm:w-72 max-w-md sm:mr-auto sm:mx-auto">
        <Icon name="search" className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          value={q}
          onChange={e => onSearch(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && q.trim()) router.push(withSid(`/chemicals?q=${encodeURIComponent(q.trim())}`));
            if (e.key === 'Escape') setResults(null);
          }}
          placeholder={t('top.search')}
          className="w-full h-9.5 h-[38px] rounded-lg border border-slate-200 bg-slate-50/70 pl-9 pr-3 text-[13px] placeholder:text-slate-400 focus:bg-white focus:border-brand-500 focus:ring-2 focus:ring-brand-500/15 outline-none transition"
        />
        {results !== null && q.trim().length >= 2 ? (
          <div className="absolute top-full mt-1.5 left-0 right-0 bg-white border border-slate-200 rounded-xl shadow-pop overflow-hidden z-40 animate-fade-in">
            {searching && !results.length ? (
              <div className="flex items-center justify-center py-5"><Spinner className="w-5 h-5 text-brand-600" /></div>
            ) : results.length ? (
              <>
                {results.map((c: any) => (
                  <Link key={c.id} href={`/chemicals/${c.id}`} className="flex items-center gap-2.5 px-3.5 py-2.5 hover:bg-slate-50 border-b border-slate-100 last:border-0">
                    <span className="w-8 h-8 rounded-lg bg-brand-50 text-brand-600 flex items-center justify-center shrink-0">
                      <Icon name="flask" className="w-4 h-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[13px] font-semibold text-slate-800 truncate">{c.name_en}</span>
                      <span className="block text-[11px] text-slate-400">{c.ref}{c.cas_number ? ` · CAS ${c.cas_number}` : ''}</span>
                    </span>
                  </Link>
                ))}
                <button onClick={() => router.push(withSid(`/chemicals?q=${encodeURIComponent(q.trim())}`))}
                  className="w-full text-left px-3.5 py-2.5 text-[12.5px] font-semibold text-brand-700 hover:bg-brand-50">
                  {t('top.search_all')} “{q.trim()}” →
                </button>
              </>
            ) : (
              <div className="px-3.5 py-4 text-center text-xs text-slate-500">{t('top.search_none')} “{q}”</div>
            )}
          </div>
        ) : null}
      </div>

      {/* active plant selector */}
      <div ref={siteRef} className="relative shrink-0">
        <button
          onClick={() => { if (!bound) setSiteOpen(v => !v); }}
          className={cn('flex items-center gap-1.5 h-9 px-2.5 rounded-lg border text-[12px] font-extrabold tracking-wide transition-colors',
            bound ? 'border-slate-200 bg-slate-50 text-slate-600 cursor-default' : 'border-slate-200 bg-white hover:border-brand-300 text-slate-700')}
          title={bound ? `${t('top.plant')} ${bound}` : t('top.all_plants')}
          aria-haspopup={bound ? undefined : 'menu'} aria-expanded={siteOpen}
        >
          <Icon name="building" className="w-4 h-4 text-brand-600" />
          {site}
          {bound
            ? <Icon name="lock" className="w-3 h-3 text-slate-400" />
            : <Icon name="chevronDown" className={cn('w-3.5 h-3.5 text-slate-400 transition-transform', siteOpen && 'rotate-180')} />}
        </button>
        {siteOpen && !bound ? (
          <div className="absolute right-0 mt-2 w-72 rounded-xl border border-slate-200 bg-white shadow-xl z-50 overflow-hidden animate-fade-in">
            <div className="px-3.5 py-2.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-100">{t('top.plant')} — LEONI Tunisia</div>
            {SITE_CODES.map(c => (
              <button key={c} onClick={() => { setSite(c); setSiteOpen(false); }}
                className={cn('w-full text-left px-3.5 py-2.5 flex items-center gap-2.5 hover:bg-slate-50 transition border-b border-slate-50 last:border-0', c === site && 'bg-brand-50/60')}>
                <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', c === site ? 'bg-brand-600' : 'bg-slate-300')} />
                <span className="flex-1">
                  <span className="block text-[12.5px] font-bold text-slate-800">{c}</span>
                  <span className="block text-[10.5px] text-slate-400">{SITE_META[c]?.note ?? 'No data yet'}</span>
                </span>
                {c === site ? <Icon name="check" className="w-4 h-4 text-brand-600" /> : null}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {/* la langue du compte : deux segments, un clic, écrit en base */}
      <div className="flex items-center h-9 rounded-lg border border-slate-200 bg-white overflow-hidden shrink-0" role="group" aria-label={t('top.language')}>
        {UI_LANGS.map(code => (
          <button key={code} onClick={() => void setLang(code)} disabled={saving}
            aria-pressed={lang === code}
            title={`${UI_LANG_META[code].label} — ${t('top.lang_note')}`}
            className={cn('h-full px-2 text-[11px] font-extrabold tracking-wide transition-colors disabled:opacity-60',
              lang === code ? 'bg-brand-600 text-white' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-700')}>
            {UI_LANG_META[code].short}
          </button>
        ))}
      </div>

      {/* alerts */}
      <div ref={bellRef} className="relative shrink-0">
        <button onClick={() => setBellOpen(v => !v)}
          className="relative p-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors"
          aria-label={`${t('top.alerts')} (${alerts.length})`}>
          <Icon name="bell" className="w-5 h-5" />
          {alerts.length ? (
            <span className={cn('absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center text-white ring-2 ring-white',
              critical ? 'bg-red-500' : 'bg-amber-500')}>
              {alerts.length > 9 ? '9+' : alerts.length}
            </span>
          ) : null}
        </button>
        {bellOpen ? (
          <div className="absolute right-0 top-full mt-1.5 w-[340px] max-w-[calc(100vw-1.5rem)] bg-white border border-slate-200 rounded-xl shadow-pop overflow-hidden z-40 animate-fade-in">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
              <span className="text-[13px] font-bold text-slate-900">{t('top.alerts')}</span>
              <span className="text-[11px] font-semibold text-slate-400">{alerts.length}</span>
            </div>
            <div className="max-h-[320px] overflow-y-auto">
              {alerts.length ? alerts.slice(0, 8).map((a, i) => (
                <Link key={i} href={a.href} className="flex gap-3 px-4 py-3 hover:bg-slate-50 border-b border-slate-100 last:border-0">
                  <span className={cn('w-8 h-8 rounded-lg flex items-center justify-center shrink-0',
                    a.severity === 'critical' ? 'bg-red-50 text-red-600' : a.severity === 'high' ? 'bg-orange-50 text-orange-600' : 'bg-amber-50 text-amber-600')}>
                    <Icon name="alert" className="w-4 h-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[12.5px] font-semibold text-slate-800 leading-snug">{a.title}</span>
                    <span className="block text-[11px] text-slate-500 mt-0.5">{a.detail}</span>
                  </span>
                </Link>
              )) : (
                <div className="px-4 py-6 text-center">
                  <div className="w-10 h-10 mx-auto rounded-full bg-emerald-50 text-emerald-500 flex items-center justify-center mb-2"><Icon name="check" className="w-5 h-5" /></div>
                  <p className="text-xs font-semibold text-slate-700">{t('top.no_alert')}</p>
                </div>
              )}
            </div>
            <Link href="/dashboard" className="block px-4 py-2.5 text-center text-[12.5px] font-bold text-brand-700 hover:bg-brand-50 border-t border-slate-100">
              View dashboard overview
            </Link>
          </div>
        ) : null}
      </div>

      {/* user menu */}
      <div ref={menuRef} className="relative shrink-0">
        <button onClick={() => setMenuOpen(v => !v)} className="flex items-center gap-2 p-1 pr-1.5 rounded-lg hover:bg-slate-100 transition-colors" aria-label={t('top.account')}>
          <Avatar name={user.name} />
          <Icon name="chevronDown" className="w-3.5 h-3.5 text-slate-400 hidden sm:block" />
        </button>
        {menuOpen ? (
          <div className="absolute right-0 top-full mt-1.5 w-56 bg-white border border-slate-200 rounded-xl shadow-pop overflow-hidden z-40 animate-fade-in">
            <div className="px-4 py-3.5 border-b border-slate-100 bg-slate-50/60">
              <div className="text-[13px] font-bold text-slate-900 truncate">{user.name}</div>
              <div className="text-[11px] text-slate-500 truncate">{user.email}</div>
              <div className="text-[10.5px] font-semibold text-brand-700 mt-1">{t(`role.${user.role}`) || ROLE_LABELS[user.role]}{user.department ? ` · ${user.department}` : ''}</div>
            </div>
            <Link href="/audit" className="flex items-center gap-2.5 px-4 py-2.5 text-[13px] text-slate-700 hover:bg-slate-50">
              <Icon name="history" className="w-4 h-4 text-slate-400" /> {t('nav.audit')}
            </Link>
            <button
              onClick={async () => { await fetch('/api/auth/logout', { method: 'POST' }); router.replace('/login'); router.refresh(); }}
              className="w-full flex items-center gap-2.5 px-4 py-2.5 text-[13px] text-red-600 hover:bg-red-50 border-t border-slate-100">
              <Icon name="logout" className="w-4 h-4" /> {t('top.logout')}
            </button>
          </div>
        ) : null}
      </div>
    </header>
  );
}
