'use client';
import React, {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useId} from 'react';
import { cn } from '@/lib/utils';
import { Icon } from './icons';

/* ================= Buttons ================= */
type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'subtle' | 'success';
type BtnSize = 'sm' | 'md' | 'lg';

const BTN_V: Record<BtnVariant, string> = {
  primary: 'bg-brand-600 text-white hover:bg-brand-700 shadow-sm shadow-brand-600/20 focus-visible:ring-brand-500',
  secondary: 'bg-white text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 focus-visible:ring-slate-400',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:ring-slate-300',
  danger: 'bg-red-600 text-white hover:bg-red-700 shadow-sm shadow-red-600/20 focus-visible:ring-red-500',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm focus-visible:ring-emerald-500',
  subtle: 'bg-slate-100 text-slate-700 hover:bg-slate-200 focus-visible:ring-slate-300',
};
const BTN_S: Record<BtnSize, string> = {
  sm: 'h-8 px-3 text-xs gap-1.5 rounded-md',
  md: 'h-10 px-4 text-sm gap-2 rounded-lg',
  lg: 'h-11 px-5 text-sm gap-2 rounded-lg',
};

export function Button({ variant = 'primary', size = 'md', loading, icon, children, className, ...rest }:
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: BtnSize; loading?: boolean; icon?: string }) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || loading}
      className={cn(
        'inline-flex items-center justify-center font-semibold tracking-[-0.005em] transition-[background-color,box-shadow,transform,border-color] duration-150 select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/45 focus-visible:ring-offset-1 active:translate-y-[0.5px] disabled:opacity-55 disabled:saturate-[.75] disabled:pointer-events-none whitespace-nowrap',
        BTN_V[variant], BTN_S[size], className
      )}
    >
      {loading ? <Spinner className="w-4 h-4" /> : icon ? <Icon name={icon} className={size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4'} /> : null}
      {children}
    </button>
  );
}

export function IconButton({ icon, label, variant = 'ghost', size = 'md', className, ...rest }:
  React.ButtonHTMLAttributes<HTMLButtonElement> & { icon: string; label: string; variant?: BtnVariant; size?: BtnSize }) {
  const s = size === 'sm' ? 'w-8 h-8' : 'w-9 h-9';
  const i = size === 'sm' ? 'w-4 h-4' : 'w-[18px] h-[18px]';
  return (
    <button
      {...rest}
      title={label}
      aria-label={label}
      className={cn('inline-flex items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50 disabled:pointer-events-none', s, BTN_V[variant], className)}
    >
      <Icon name={icon} className={i} />
    </button>
  );
}

export function Spinner({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg className={cn('animate-spin', className)} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3.5" />
      <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
    </svg>
  );
}

/* ================= Card ================= */
export function Card({ children, className, padded = true }: { children: React.ReactNode; className?: string; padded?: boolean }) {
  return <div className={cn('bg-white rounded-2xl border border-slate-200/70 shadow-[0_1px_2px_rgba(15,23,42,.05),0_14px_32px_-20px_rgba(15,23,42,.22)]', padded && 'p-4 sm:p-5', className)}>{children}</div>;
}

export function CardHeader({ title, subtitle, action, className }: { title: React.ReactNode; subtitle?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-start justify-between gap-3 mb-4', className)}>
      <div>
        <h3 className="text-[13.5px] font-bold tracking-[-0.012em] text-slate-900">{title}</h3>
        {subtitle ? <p className="text-[11.5px] leading-snug text-slate-500 mt-1">{subtitle}</p> : null}
      </div>
      {action}
    </div>
  );
}

/* ================= Badge / pills ================= */
export function Badge({ children, color = 'slate', className, dot }: { children: React.ReactNode; color?: string; className?: string; dot?: boolean }) {
  const map: Record<string, string> = {
    slate: 'bg-slate-100 text-slate-700 ring-slate-200',
    red: 'bg-red-50 text-red-700 ring-red-200',
    orange: 'bg-orange-50 text-orange-700 ring-orange-200',
    amber: 'bg-amber-50 text-amber-800 ring-amber-200',
    green: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    blue: 'bg-blue-50 text-blue-700 ring-blue-200',
    brand: 'bg-brand-50 text-brand-700 ring-brand-200',
    purple: 'bg-purple-50 text-purple-700 ring-purple-200',
    cyan: 'bg-cyan-50 text-cyan-700 ring-cyan-200',
  };
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold leading-[1.35] tracking-[-0.006em] ring-1 ring-inset whitespace-nowrap', map[color] ?? map.slate, className)}>
      {dot ? <span className="w-1.5 h-1.5 rounded-full bg-current opacity-70" /> : null}
      {children}
    </span>
  );
}

export function StatusPill({ status, className }: { status: string; className?: string }) {
  const color =
    ['active', 'ok', 'current', 'compliant', 'healthy'].includes(status) ? 'green' :
    ['low', 'expiring', 'warning', 'restricted', 'probation'].includes(status) ? 'amber' :
    ['expired', 'critical', 'blocked', 'non_compliant', 'out'].includes(status) ? 'red' :
    ['quarantine'].includes(status) ? 'purple' :
    ['waste'].includes(status) ? 'cyan' : 'slate';
  return <Badge color={color} className={className} dot>{String(status).replace(/_/g, ' ')}</Badge>;
}

export function HazardBadge({ level }: { level: string }) {
  const map: Record<string, { c: string; i: string }> = {
    critical: { c: 'bg-red-600 text-white ring-red-700', i: 'alert' },
    high: { c: 'bg-orange-100 text-orange-800 ring-orange-300', i: 'flame' },
    medium: { c: 'bg-amber-100 text-amber-800 ring-amber-300', i: 'alert' },
    low: { c: 'bg-emerald-100 text-emerald-800 ring-emerald-300', i: 'check' },
  };
  const m = map[level] ?? map.medium;
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-bold ring-1 ring-inset uppercase tracking-wide', m.c)}>
      <Icon name={m.i} className="w-3 h-3" /> {level}
    </span>
  );
}

/* ================= Form controls ================= */
export function Field({ label, required, hint, error, children, className }: { label: string; required?: boolean; hint?: string; error?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn('block', className)}>
      <span className="block text-xs font-semibold text-slate-700 mb-1.5">
        {label} {required ? <span className="text-red-500">*</span> : null}
        {hint ? <span className="font-normal text-slate-400 ml-1">{hint}</span> : null}
      </span>
      {children}
      {error ? <span className="block text-[11px] text-red-600 mt-1">{error}</span> : null}
    </label>
  );
}

const CTRL = 'w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 placeholder:text-slate-400 shadow-sm transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500';

export function Input({ className, ...rest }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...rest} className={cn(CTRL, className)} />;
}

export function Textarea({ className, rows = 3, ...rest }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea rows={rows} {...rest} className={cn(CTRL, 'h-auto py-2 leading-relaxed', className)} />;
}

export function Select({ className, children, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...rest} className={cn(CTRL, 'appearance-none bg-no-repeat pr-8 cursor-pointer', className)}
      style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 20 20'%3E%3Cpath stroke='%2364748b' stroke-linecap='round' stroke-linejoin='round' stroke-width='1.5' d='m6 8 4 4 4-4'/%3E%3C/svg%3E\")", backgroundPosition: 'right 0.5rem center', backgroundSize: '1.4em 1.4em' }}>
      {children}
    </select>
  );
}

export function SearchInput({ value, onChange, placeholder = 'Search…', className, delay = 300 }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string; delay?: number }) {
  const timer = useRef<any>(null);
  const [local, setLocal] = useState(value);
  useEffect(() => setLocal(value), [value]);
  return (
    <div className={cn('relative', className)}>
      <Icon name="search" className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
      <input
        value={local}
        placeholder={placeholder}
        onChange={e => {
          const v = e.target.value;
          setLocal(v);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => onChange(v), delay);
        }}
        className={cn(CTRL, 'pl-9')}
      />
      {local ? (
        <button type="button" onClick={() => { setLocal(''); onChange(''); }} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600" aria-label="Clear search">
          <Icon name="x" className="w-4 h-4" />
        </button>
      ) : null}
    </div>
  );
}

export function Checkbox({ label, checked, onChange }: { label?: React.ReactNode; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="inline-flex items-center gap-2 cursor-pointer text-sm text-slate-700 select-none">
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)}
        className="w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500 cursor-pointer" />
      {label}
    </label>
  );
}

/* ================= Modal ================= */
export function Modal({ open, onClose, title, subtitle, children, footer, size = 'md' }: {
  open: boolean; onClose: () => void; title: React.ReactNode; subtitle?: React.ReactNode;
  children: React.ReactNode; footer?: React.ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  // un dialogue qui ne prend pas le focus laisse le clavier derrière le voile : on l'y met, on le
  // retient (Tab ne sort plus), et on le rend au bouton qui a ouvert la fenêtre
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const back = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key !== 'Tab' || !panel.current) return;
      const focusables = Array.from(panel.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )).filter(el => el.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0], last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    const raf = requestAnimationFrame(() => {
      const target = panel.current?.querySelector<HTMLElement>('[data-autofocus]')
        ?? panel.current?.querySelector<HTMLElement>('input:not([type=hidden]), textarea, select')
        ?? panel.current;
      target?.focus?.();
    });
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      back?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;
  const width = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' }[size];
  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-6 animate-fade-in no-print" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-[2px]" onClick={onClose} />
      <div ref={panel} tabIndex={-1} className={cn('relative bg-white rounded-2xl shadow-pop ring-1 ring-slate-900/5 w-full animate-slide-up max-h-[92vh] flex flex-col outline-none', width)}>
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-100 shrink-0">
          <div>
            <h2 id={titleId} className="text-[15.5px] font-bold tracking-[-0.012em] text-slate-900">{title}</h2>
            {subtitle ? <p className="text-[11.5px] leading-snug text-slate-500 mt-1 max-w-prose">{subtitle}</p> : null}
          </div>
          <IconButton icon="x" label="Close" onClick={onClose} className="-mr-1.5 -mt-1" />
        </div>
        <div className="px-5 py-4 overflow-y-auto grow">{children}</div>
        {footer ? <div className="px-5 py-3.5 border-t border-slate-100 flex items-center justify-end gap-2.5 bg-slate-50/70 rounded-b-2xl shrink-0">{footer}</div> : null}
      </div>
    </div>
  );
}

/* ================= Confirm ================= */
export function ConfirmDialog({ open, onClose, onConfirm, title, message, confirmLabel = 'Delete', danger = true, busy }: {
  open: boolean; onClose: () => void; onConfirm: () => void; title: string; message: React.ReactNode; confirmLabel?: string; danger?: boolean; busy?: boolean;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} loading={busy}>{confirmLabel}</Button>
        </>
      }>
      <div className="flex gap-3.5">
        <div className={cn('w-10 h-10 rounded-full flex items-center justify-center shrink-0', danger ? 'bg-red-100 text-red-600' : 'bg-amber-100 text-amber-600')}>
          <Icon name="alert" className="w-5 h-5" />
        </div>
        <div className="text-sm text-slate-600 leading-relaxed pt-1.5">{message}</div>
      </div>
    </Modal>
  );
}

/* ================= Loading / empty ================= */
export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton', className)} style={{ height: '1rem' }} />;
}

export function TableSkeleton({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="space-y-3 p-1">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex gap-4 items-center">
          <div className="skeleton h-4 w-4 rounded" />
          {Array.from({ length: cols }).map((__, j) => (
            <div key={j} className="skeleton h-4" style={{ width: `${[18, 26, 14, 20, 12][j % 5]}%` }} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ icon = 'flask', title, description, action, compact }: { icon?: string; title: string; description?: React.ReactNode; action?: React.ReactNode; compact?: boolean }) {
  return (
    <div className={cn('flex flex-col items-center justify-center text-center', compact ? 'py-8 px-4' : 'py-14 px-6')}>
      <div className="w-14 h-14 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mb-3.5 ring-1 ring-slate-200">
        <Icon name={icon} className="w-7 h-7" />
      </div>
      <h3 className="text-sm font-bold text-slate-800">{title}</h3>
      {description ? <p className="text-xs text-slate-500 mt-1 max-w-sm leading-relaxed">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-center">
      <div className="w-12 h-12 rounded-full bg-red-50 text-red-500 flex items-center justify-center mb-3">
        <Icon name="alert" className="w-6 h-6" />
      </div>
      <p className="text-sm font-semibold text-slate-800">Something went wrong</p>
      <p className="text-xs text-slate-500 mt-1 max-w-sm">{message}</p>
      {onRetry ? <Button variant="secondary" size="sm" icon="refresh" className="mt-4" onClick={onRetry}>Retry</Button> : null}
    </div>
  );
}

/* ================= Pagination ================= */
export function Pagination({ page, total, limit, onPage, className }: { page: number; total: number; limit: number; onPage: (p: number) => void; className?: string }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages <= 1) return null;
  return (
    <div className={cn('flex items-center justify-between gap-3 px-1 pt-3 text-xs text-slate-500', className)}>
      <span>Page <b className="text-slate-700">{page}</b> of <b className="text-slate-700">{pages}</b> · {total} records</span>
      <div className="flex gap-1.5">
        <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)} icon="chevronLeft">Prev</Button>
        <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next <Icon name="chevronRight" className="w-3.5 h-3.5" /></Button>
      </div>
    </div>
  );
}

/* ================= Tabs ================= */
export function Tabs({ tabs, active, onChange, className }: { tabs: { id: string; label: React.ReactNode; count?: number }[]; active: string; onChange: (id: string) => void; className?: string }) {
  return (
    <div className={cn('flex gap-1 border-b border-slate-200 overflow-x-auto', className)}>
      {tabs.map(t => (
        <button key={t.id} onClick={() => onChange(t.id)}
          className={cn('relative px-3.5 py-2.5 text-[13px] font-semibold whitespace-nowrap transition-colors -mb-px border-b-2',
            active === t.id ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300')}>
          {t.label}
          {t.count !== undefined ? <span className={cn('ml-1.5 text-[10.5px] px-1.5 py-0.5 rounded-full font-bold', active === t.id ? 'bg-brand-100 text-brand-700' : 'bg-slate-100 text-slate-500')}>{t.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

/* ================= Toasts ================= */
type ToastKind = 'success' | 'error' | 'info' | 'warning';
interface ToastItem { id: number; kind: ToastKind; message: string; detail?: string }
interface ToastApi { push: (kind: ToastKind, message: string, detail?: string) => void; success: (m: string, d?: string) => void; error: (m: string, d?: string) => void; info: (m: string, d?: string) => void; warning: (m: string, d?: string) => void }

const ToastCtx = createContext<ToastApi | null>(null);
export function useToast(): ToastApi {
  const ctx = useContext(ToastCtx);
  if (!ctx) throw new Error('useToast outside provider');
  return ctx;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(1);
  const push = useCallback((kind: ToastKind, message: string, detail?: string) => {
    const id = seq.current++;
    setItems(prev => [...prev.slice(-4), { id, kind, message, detail }]);
    setTimeout(() => setItems(prev => prev.filter(t => t.id !== id)), kind === 'error' ? 6000 : 4000);
  }, []);
  const api = useMemo<ToastApi>(() => ({
    push,
    success: (m, d) => push('success', m, d),
    error: (m, d) => push('error', m, d),
    info: (m, d) => push('info', m, d),
    warning: (m, d) => push('warning', m, d),
  }), [push]);

  const ICONS: Record<ToastKind, { i: string; c: string }> = {
    success: { i: 'check', c: 'text-emerald-600 bg-emerald-50' },
    error: { i: 'alert', c: 'text-red-600 bg-red-50' },
    warning: { i: 'alert', c: 'text-amber-600 bg-amber-50' },
    info: { i: 'info', c: 'text-blue-600 bg-blue-50' },
  };

  return (
    <ToastCtx.Provider value={api}>
      {children}
      <div className="fixed top-4 right-4 z-[100] flex flex-col gap-2 pointer-events-none no-print" role="status" aria-live="polite" aria-atomic="false">
        {items.map(t => (
          <div key={t.id} className="pointer-events-auto w-[330px] max-w-[calc(100vw-2rem)] bg-white border border-slate-200 shadow-pop rounded-xl p-3.5 flex gap-3 animate-slide-in-right">
            <div className={cn('w-8 h-8 rounded-lg flex items-center justify-center shrink-0', ICONS[t.kind].c)}>
              <Icon name={ICONS[t.kind].i} className="w-4.5 h-4.5 w-[18px] h-[18px]" />
            </div>
            <div className="min-w-0 grow">
              <p className="text-[13px] font-semibold text-slate-800 leading-snug">{t.message}</p>
              {t.detail ? <p className="text-[11.5px] text-slate-500 mt-0.5 leading-snug">{t.detail}</p> : null}
            </div>
            <button onClick={() => setItems(prev => prev.filter(x => x.id !== t.id))} className="text-slate-400 hover:text-slate-600 self-start" aria-label="Dismiss">
              <Icon name="x" className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ================= Misc ================= */
export function Avatar({ name, className }: { name: string; className?: string }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map(s => s[0]?.toUpperCase()).join('') || '?';
  const hue = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  return (
    <span className={cn('inline-flex items-center justify-center rounded-full font-bold text-white text-xs shrink-0', className)}
      style={{ width: 34, height: 34, background: `linear-gradient(135deg, hsl(${hue} 65% 42%), hsl(${(hue + 40) % 360} 70% 32%))` }}>
      {initials}
    </span>
  );
}

export function ProgressBar({ value, className, tone }: { value: number; className?: string; tone?: 'green' | 'amber' | 'red' | 'brand' }) {
  const t = tone ?? (value >= 90 ? 'green' : value >= 70 ? 'amber' : 'red');
  const bg = { green: 'bg-emerald-500', amber: 'bg-amber-500', red: 'bg-red-500', brand: 'bg-brand-600' }[t];
  return (
    <div className={cn('h-2 rounded-full bg-slate-100 overflow-hidden', className)}>
      <div className={cn('h-full rounded-full transition-all duration-700', bg)} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  );
}

export function RatingStars({ value, onChange, size = 'w-4 h-4' }: { value: number; onChange?: (v: number) => void; size?: string }) {
  return (
    <span className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5].map(n => (
        <button key={n} type="button" disabled={!onChange} onClick={() => onChange?.(n)}
          className={cn(n <= value ? 'text-amber-400' : 'text-slate-300', onChange && 'hover:scale-110 transition-transform')}
          aria-label={`${n} stars`}>
          <svg viewBox="0 0 20 20" fill="currentColor" className={size}><path d="M9.05 2.9c.3-.9 1.6-.9 1.9 0l1 3.3a1 1 0 0 0 .9.7h3.4c.97 0 1.37 1.24.59 1.81l-2.8 2a1 1 0 0 0-.35 1.12l1 3.3c.3.92-.75 1.68-1.54 1.12l-2.8-2.03a1 1 0 0 0-1.18 0l-2.8 2.03c-.78.56-1.83-.2-1.54-1.12l1-3.3a1 1 0 0 0-.35-1.12l-2.8-2c-.78-.57-.38-1.81.6-1.81h3.4a1 1 0 0 0 .9-.7z" /></svg>
        </button>
      ))}
    </span>
  );
}

/** Small inline code-like tag */
export function CodeTag({ children }: { children: React.ReactNode }) {
  return <code className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[11px] font-mono ring-1 ring-slate-200">{children}</code>;
}
