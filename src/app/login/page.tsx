'use client';
import '@/lib/sid'; // auto-installs the ?sid= session plumbing
import { fetchOk } from '@/lib/fetcher';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Icon, LeoniLogo } from '@/components/icons';
import { Button, Field, Input, useToast } from '@/components/ui';
import { cn } from '@/lib/utils';

const SHOW_DEMO = process.env.NEXT_PUBLIC_HSEE_SHOW_DEMO === '1';

const DEMO_ACCOUNTS = [
  { role: 'Administrator', name: 'Ahmed Ben Salah', email: 'admin@leoni.tn' },
  { role: 'HSEE Country Manager', name: 'Fatma Belhassine', email: 'country@leoni.tn' },
  { role: 'HSEE Manager — WTNSB', name: 'Rania Khelifi', email: 'hsee@leoni.tn' },
  { role: 'Supervisor', name: 'Mohamed Trabelsi', email: 'supervisor@leoni.tn' },
  { role: 'Operator', name: 'Amel Jemal', email: 'operator@leoni.tn' },
];

export default function LoginPage() {
  const router = useRouter();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    fetchOk('/api/auth/me')
      .then(r => r.ok ? r.json() : { user: null })
      .then(d => { if (d.user) router.replace('/dashboard'); else setChecking(false); })
      .catch(() => setChecking(false));
  }, [router]);

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Login failed');
        setBusy(false);
        return;
      }
      // Verify the session cookie actually stuck (previews embedded in a
      // cross-origin iframe can have cookies blocked by the browser).
      let signedIn = false;
      try {
        const me = await fetchOk('/api/auth/me', { credentials: 'include' });
        signedIn = me.ok && !!(await me.json())?.user;
      } catch { signedIn = false; }
      if (!signedIn) {
        // Cookies are blocked in this context (sandboxed/cross-site frame):
        // only fall back to ?sid= when explicitly opted in via env flags.
        if (
          process.env.NEXT_PUBLIC_HSEE_ALLOW_URL_SID === '1' &&
          typeof data.fallback_token === 'string' &&
          /^[a-f0-9]{64}$/.test(data.fallback_token)
        ) {
          toast.success(`Welcome back, ${data.user.name.split(' ')[0]}!`, 'Preview mode session active');
          router.replace(`/dashboard?sid=${data.fallback_token}`);
          router.refresh();
          return;
        }
        setBusy(false);
        setError('Your browser blocked the session cookie. Use the preview\u2019s \u201cOpen in a new tab\u201d button or allow cookies for this site, then sign in again.');
        return;
      }
      toast.success(`Welcome back, ${data.user.name.split(' ')[0]}!`, `Signed in as ${data.user.role.replace('_', ' ')}`);
      router.replace('/dashboard');
      router.refresh();
    } catch {
      setError('Network error — please try again');
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-[1.05fr_1fr] bg-white">
      {/* Brand panel */}
      <div className="hidden lg:flex flex-col justify-between relative overflow-hidden bg-navy-950 text-white p-10 xl:p-14 no-print">
        <div className="absolute inset-0 opacity-[0.5]" style={{ background: 'radial-gradient(1000px 500px at 15% 10%, rgba(27,103,241,.45), transparent 60%), radial-gradient(800px 600px at 90% 90%, rgba(20,83,222,.35), transparent 55%)' }} />
        <svg className="absolute inset-0 w-full h-full opacity-[0.07]" aria-hidden="true">
          <defs>
            <pattern id="grid" width="42" height="42" patternUnits="userSpaceOnUse">
              <path d="M42 0H0v42" fill="none" stroke="#7dd3fc" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#grid)" />
        </svg>

        <div className="relative">
          <LeoniLogo light />
        </div>

        <div className="relative max-w-xl">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/10 ring-1 ring-white/15 px-3 py-1 text-[11.5px] font-semibold text-blue-200 mb-5">
            <Icon name="shield" className="w-3.5 h-3.5" /> HSEE Chemical Management Platform
          </div>
          <h1 className="text-4xl xl:text-[44px] leading-[1.08] font-extrabold tracking-tight">
            Handle chemicals.<br />Protect people.<br />
            <span className="text-blue-400">Prove compliance.</span>
          </h1>
          <p className="mt-5 text-[15px] leading-relaxed text-slate-300/90 max-w-lg">
            Centralised SDS/MSDS library, GHS/CLP classification, storage monitoring, trilingual workplace
            safety sheets and full audit trails — built for LEONI Tunisia operations.
          </p>
          <div className="mt-8 grid grid-cols-3 gap-3 max-w-lg">
            {[
              { k: 'SDS', v: 'Centralised' },
              { k: 'GHS/CLP', v: 'Classified' },
              { k: 'Audit', v: 'Tracked' },
            ].map(x => (
              <div key={x.k} className="rounded-xl bg-white/[0.07] ring-1 ring-white/10 px-3.5 py-3">
                <div className="text-[11px] font-bold text-blue-300 uppercase tracking-wider">{x.k}</div>
                <div className="text-[13px] font-semibold text-white mt-0.5">{x.v}</div>
              </div>
            ))}
          </div>
        </div>

        <p className="relative text-[11.5px] text-slate-400">© {new Date().getFullYear()} LEONI WTNSB · Ezaarna-Est Kalaâ Kabira · Restricted to authorised personnel</p>
      </div>

      {/* Form panel */}
      <div className="flex flex-col justify-center px-5 sm:px-10 lg:px-14 xl:px-20 py-10">
        <div className="w-full max-w-md mx-auto">
          <div className="lg:hidden mb-8"><LeoniLogo /></div>

          {checking ? (
            <div className="space-y-3 py-4">
              <div className="skeleton h-7 w-52" />
              <div className="skeleton h-4 w-72" />
              <div className="skeleton h-10 w-full" />
              <div className="skeleton h-10 w-full" />
              <div className="skeleton h-11 w-full" />
            </div>
          ) : (
            <>
              <h2 className="text-2xl font-extrabold text-slate-900 tracking-tight">Sign in</h2>
              <p className="text-sm text-slate-500 mt-1.5">Use your LEONI HSEE account to continue.</p>

              <form onSubmit={submit} className="mt-7 space-y-4">
                <Field label="Email address" required>
                  <div className="relative">
                    <Icon name="mail" className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <Input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@leoni.tn" autoComplete="email" required className="pl-9" />
                  </div>
                </Field>
                <Field label="Password" required>
                  <div className="relative">
                    <Icon name="lock" className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <Input type={showPw ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} placeholder="••••••••" autoComplete="current-password" required className="pl-9 pr-10" />
                    <button type="button" onClick={() => setShowPw(v => !v)} tabIndex={-1}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600" aria-label="Toggle password visibility">
                      <Icon name="eye" className="w-4 h-4" />
                    </button>
                  </div>
                </Field>

                {error ? (
                  <div className="flex items-start gap-2.5 rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-[12.5px] text-red-700 animate-fade-in">
                    <Icon name="alert" className="w-4 h-4 mt-0.5 shrink-0" /> {error}
                  </div>
                ) : null}

                <Button type="submit" loading={busy} className="w-full h-11" icon="logout">
                  {busy ? 'Signing in…' : 'Sign in to platform'}
                </Button>
              </form>

              {SHOW_DEMO ? (
                <div className="mt-7">
                  <div className="flex items-center gap-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    <span className="h-px bg-slate-200 grow" /> Demo accounts <span className="h-px bg-slate-200 grow" />
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {DEMO_ACCOUNTS.map(d => (
                      <button key={d.email} type="button"
                        onClick={() => { setEmail(d.email); setError(''); }}
                        className={cn('text-left rounded-lg border border-slate-200 px-3 py-2.5 hover:border-brand-400 hover:bg-brand-50/50 transition group')}>
                        <div className="text-[12px] font-bold text-slate-800 group-hover:text-brand-700">{d.role}</div>
                        <div className="text-[10.5px] text-slate-400 truncate">{d.email}</div>
                      </button>
                    ))}
                  </div>
                  <p className="mt-2.5 text-[11px] text-slate-400">Click a card to fill the email address, then enter the demo password configured for this environment.</p>
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
