'use client';
/*
 * HSEE assistant — one drawer for the whole application.
 *
 * The panel never talks to a model directly: it posts the question plus a screen context
 * (kind + id) to /api/ai/chat, and the server rebuilds the dossier from the database under
 * the caller's own scope. That is what keeps the assistant honest (its numbers come from the
 * platform), safe (an out-of-scope id is refused before anything leaves the process) and
 * auditable (each exchange is written to the audit trail).
 *
 * The « Ouvrir dans Copilot » action hands the same dossier to Microsoft 365 Copilot through
 * the clipboard rather than a prefilled URL: a `?q=` link is executed as a prompt in the
 * user's authenticated Copilot session, which is the attack the Reprompt / SearchLeak
 * advisories describe.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Badge, Button, Spinner, useToast } from './ui';
import { Icon } from './icons';
import { fetchOk } from '@/lib/fetcher';
import { cn } from '@/lib/utils';

import { useLang } from "@/components/lang";
type Msg = { role: 'user' | 'assistant'; content: string; meta?: string; warning?: string };
type Ctx = { kind: string; id: number | null; label?: string };
type Status = {
  enabled: boolean; active: string; label: string; model: string; external: boolean;
  egress: boolean; prefill: boolean; hints?: string; suggestionsByKind?: Record<string, string[]>;
  providers: { id: string; label: string; ready: boolean; note: string; model?: string }[];
};

const LONG = { signal: typeof AbortSignal !== 'undefined' && (AbortSignal as any).timeout ? (AbortSignal as any).timeout(90_000) : undefined };

/**
 * Minimal, safe renderer: no raw HTML from a model output, external URLs stay text, and only
 * relative app links become anchors.
 */
function Rich({ text }: { text: string }) {
  const inline = (s: string, keyBase: string) => {
    const out: React.ReactNode[] = [];
    const re = /(\*\*[^*]+\*\*)|(_[^_]+_)|(\[[^\]]+\]\([^)]+\))/g;
    let last = 0, m: RegExpExecArray | null, i = 0;
    while ((m = re.exec(s))) {
      if (m.index > last) out.push(s.slice(last, m.index));
      const tok = m[0];
      if (tok.startsWith('**')) out.push(<strong key={`${keyBase}-b${i}`}>{tok.slice(2, -2)}</strong>);
      else if (tok.startsWith('_')) out.push(<em key={`${keyBase}-i${i}`}>{tok.slice(1, -1)}</em>);
      else {
        const label = tok.slice(1, tok.indexOf(']'));
        const href = tok.slice(tok.indexOf('(') + 1, -1);
        out.push(href.startsWith('/')
          ? <Link key={`${keyBase}-l${i}`} href={href} className="text-brand-700 font-semibold underline decoration-brand-300">{label}</Link>
          : <span key={`${keyBase}-l${i}`}>{label}</span>);
      }
      last = m.index + tok.length; i++;
    }
    if (last < s.length) out.push(s.slice(last));
    return out;
  };

  return (
    <div className="space-y-1.5 text-[13px] leading-[1.55] text-slate-700">
      {text.split('\n').map((line, n) => {
        if (!line.trim()) return <div key={n} className="h-1" />;
        if (/^#{1,4}\s+/.test(line)) return <p key={n} className="font-bold text-slate-900 text-[13.5px] mt-1">{inline(line.replace(/^#{1,4}\s+/, ''), `h${n}`)}</p>;
        if (/^\s*[-*•]\s+/.test(line)) return <p key={n} className="pl-3.5 -ml-0.5 relative"><span className="absolute left-0 top-[7px] w-1 h-1 rounded-full bg-brand-500" />{inline(line.replace(/^\s*[-*•]\s+/, ''), `u${n}`)}</p>;
        if (/^\s*\d+[.)]\s+/.test(line)) return <p key={n} className="pl-1">{inline(line, `o${n}`)}</p>;
        return <p key={n}>{inline(line, `p${n}`)}</p>;
      })}
    </div>
  );
}

export default function AiDrawer() {
  const { tr } = useLang();
  const toast = useToast();
  const [status, setStatus] = useState<Status | null>(null);
  const [open, setOpen] = useState(false);
  const [ctx, setCtx] = useState<Ctx>({ kind: 'general', id: null, label: '' });
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [showConfig, setShowConfig] = useState(false);
  const scroller = useRef<HTMLDivElement | null>(null);
  const input = useRef<HTMLTextAreaElement | null>(null);
  const askedFor = useRef('');

  useEffect(() => {
    let cancelled = false;
    fetchOk('/api/ai/status').then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (cancelled || !d) return;
        setStatus(d as Status);
        // Contextual buttons on the screens can mount before or after this fetch, so the state
        // is both announced and parked on the window: a disabled assistance hides everywhere,
        // including on a client-side navigation that never remounts the drawer.
        (window as any).__hseeAi = d;
        window.dispatchEvent(new CustomEvent('hsee-ai-state', { detail: d }));
      })
      .catch(() => { /* the launcher simply stays hidden */ });
    return () => { cancelled = true; };
  }, []);

  const readScope = useCallback((): Ctx => {
    try {
      const raw = document.querySelector('[data-ai-context]')?.getAttribute('data-ai-context');
      if (!raw) return { kind: 'general', id: null, label: '' };
      const j = JSON.parse(raw);
      return { kind: String(j.kind ?? 'general'), id: Number.isFinite(Number(j.id)) ? Number(j.id) : null, label: String(j.label ?? '') };
    } catch { return { kind: 'general', id: null, label: '' }; }
  }, []);

  const send = useCallback(async (text: string, at: Ctx) => {
    const question = text.trim();
    if (!question || busy) return;
    setBusy(true);
    setMsgs(m => [...m, { role: 'user', content: question }]);
    setQ('');
    try {
      const res = await fetchOk('/api/ai/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, ...LONG,
        body: JSON.stringify({ question, context: { kind: at.kind, id: at.id }, history: msgs.slice(-6) }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d?.error ?? `Assistant indisponible (HTTP ${res.status})`);
      setMsgs(m => [...m, {
        role: 'assistant', content: d.answer ?? 'Réponse vide.',
        meta: `${d.label}${d.model && d.model !== 'règles de la plateforme' ? ` · ${d.model}` : ''} · ${(d.latencyMs / 1000).toFixed(1)} s${d.external ? '' : ' · local'}`,
        warning: d.warning,
      }]);
    } catch (e: any) {
      setMsgs(m => [...m, { role: 'assistant', content: `Ne peut pas répondre : ${e?.message ?? 'erreur inconnue'}.`, warning: "Vérifiez la connexion du service configuré, ou laissez l’assistant en mode local." }]);
    } finally { setBusy(false); }
  }, [busy, msgs]);

  // a contextual button on any screen opens the drawer on that object
  useEffect(() => {
    const onAsk = (ev: Event) => {
      const detail = (ev as CustomEvent).detail as Partial<Ctx> & { question?: string } | undefined;
      const next: Ctx = { kind: detail?.kind ?? 'general', id: detail?.id ?? null, label: detail?.label ?? '' };
      setCtx(next); setOpen(true);
      const pre = (detail?.question ?? '').trim();
      if (pre) {
        const key = `${next.kind}:${next.id ?? 0}:${pre}`;
        if (askedFor.current !== key) { askedFor.current = key; setTimeout(() => send(pre, next), 60); }
      }
      setTimeout(() => input.current?.focus(), 220);
    };
    window.addEventListener('hsee-ai-ask', onAsk as EventListener);
    return () => window.removeEventListener('hsee-ai-ask', onAsk as EventListener);
  }, [send]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'a' || e.key === 'A')) {
        e.preventDefault();
        setOpen(v => { const n = !v; if (n) setCtx(readScope()); return n; });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [readScope]);

  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [msgs, busy, open]);

  const openNow = () => { setCtx(readScope()); setOpen(true); setTimeout(() => input.current?.focus(), 200); };

  const askAboutScreen = () => {
    const at = readScope();
    setCtx(at);
    void send(at.kind === 'chemical' ? 'Fais le point sur cette fiche : dangers, stockage, lots et conformité.'
      : at.kind === 'location' ? 'Fais le point sur cette zone : conformité, capacité, responsable et comptage du mois.'
      : 'Fais le point sur cet écran.', at);
  };

  const toCopilot = async () => {
    try {
      const res = await fetchOk('/api/ai/dossier', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, ...LONG,
        body: JSON.stringify({ context: { kind: ctx.kind, id: ctx.id }, question: q || msgs.filter(m => m.role === 'user').slice(-1)[0]?.content || '' }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d?.error ?? 'Dossier indisponible');
      let copied = false;
      try { await navigator.clipboard.writeText(d.text); copied = true; } catch { /* clipboard blocked: the text is shown anyway */ }
      window.open(d.url, '_blank', 'noopener,noreferrer');
      toast.success('Dossier Copilot prêt',
        copied
          ? `${d.chars} caractères copiés dans le presse-papiers — collez-les dans la conversation Copilot (${d.prefill ? 'question déjà préremplie' : 'aucune saisie automatique'}).`
          : 'Copie impossible depuis ce navigateur : sélectionnez le texte affiché dans le panneau.');
      if (!copied) setMsgs(m => [...m, { role: 'assistant', content: d.text, meta: 'dossier de contexte à coller dans Microsoft 365 Copilot' }]);
    } catch (e: any) { toast.error('Copilot', e?.message ?? 'Erreur'); }
  };

  if (status && !status.enabled) return null;
  const suggestions = (status?.suggestionsByKind?.[ctx.kind] ?? status?.suggestionsByKind?.general ?? []) as string[];
  const active = status?.providers?.find(p => p.id === status.active);

  return (
    <>
      {!open ? (
        <button
          onClick={openNow}
          title="Assistant HSEE (Ctrl+Maj+A)"
          className="no-print fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-full bg-slate-900 text-white pl-3.5 pr-4 py-2.5 text-[13px] font-bold shadow-lg shadow-slate-900/20 hover:bg-slate-800 active:scale-[.98] transition"
        >
          <Icon name="sparkle" className="w-4 h-4" />
          Assistant HSEE
          {status?.external ? null : <span className="w-1.5 h-1.5 rounded-full bg-amber-400" title="mode local" />}
        </button>
      ) : (
        <aside className="no-print fixed inset-y-0 right-0 z-50 w-[min(600px,100vw)] bg-white shadow-2xl border-l border-slate-200 flex flex-col animate-slide-in-right">
          <header className="px-4 py-3 border-b border-slate-100 flex items-start justify-between gap-3 bg-slate-50/70">
            <div className="min-w-0">
              <h2 className="text-[14.5px] font-extrabold text-slate-900 flex items-center gap-2">
                <Icon name="sparkle" className="w-4 h-4 text-brand-600" /> Assistant HSEE
              </h2>
              <p className="text-[11.5px] text-slate-500 mt-0.5 truncate">
                {ctx.kind !== 'general' ? `Contexte : ${ctx.label || ctx.kind}${ctx.id ? ` #${ctx.id}` : ''} · ` : ''}
                {status ? `${status.label}${status.model && status.model !== 'règles de la plateforme' ? ` · ${status.model}` : ''}` : 'chargement du service…'}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Badge color={status?.external ? 'green' : 'slate'} dot>{status?.external ? 'service externe' : 'hors ligne'}</Badge>
              <button onClick={() => setOpen(false)} className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100" title={tr("Fermer (Échap)")}><Icon name="x" className="w-4 h-4" /></button>
            </div>
          </header>

          <div ref={scroller} className="grow overflow-y-auto px-4 py-3.5 space-y-3">
            {msgs.length === 0 && (
              <div className="space-y-3">
                <p className="text-[13px] text-slate-600">
                  L’assistant répond à partir des données de la plateforme — fiches produits, FDS, lots, zones,
                  quantités max, alertes et comptages — pour votre périmètre uniquement. Il est en
                  <strong>{tr("Mode lecture seule")}</strong>{tr(" : il n'écrit rien, il vous indique l’écran où saisir.")}
                </p>
                {status?.hints ? <p className="text-[12px] text-slate-500 bg-slate-50 rounded-lg p-2.5 border border-slate-100">{status.hints}</p> : null}
                <div className="space-y-1.5">
                  <p className="text-[11px] uppercase tracking-wide font-bold text-slate-400">Suggestions</p>
                  {suggestions.map(s => (
                    <button key={s} onClick={() => void send(s, readScope())}
                      className="w-full text-left text-[12.5px] rounded-lg border border-slate-200 px-3 py-2 hover:border-brand-300 hover:bg-brand-50/60 text-slate-700">
                      {s}
                    </button>
                  ))}
                  {ctx.kind !== 'general' ? (
                    <button onClick={askAboutScreen} className="w-full text-left text-[12.5px] rounded-lg border border-brand-200 bg-brand-50/60 px-3 py-2 text-brand-800 font-semibold">
                      Faire le point sur cet écran
                    </button>
                  ) : null}
                </div>
              </div>
            )}

            {msgs.map((m, i) => (
              <div key={i} className={cn('rounded-xl px-3.5 py-2.5', m.role === 'user' ? 'bg-brand-50 border border-brand-100' : 'bg-white border border-slate-200')}>
                {m.role === 'user'
                  ? <p className="text-[13px] text-slate-800 whitespace-pre-wrap">{m.content}</p>
                  : <Rich text={m.content} />}
                {m.meta ? <p className="text-[10.5px] text-slate-400 mt-1.5">{m.meta}</p> : null}
                {m.warning ? <p className="text-[11.5px] text-amber-700 mt-1 flex gap-1.5"><Icon name="alert" className="w-3.5 h-3.5 shrink-0 mt-px" />{m.warning}</p> : null}
              </div>
            ))}
            {busy ? (
              <div className="flex items-center gap-2 text-[12.5px] text-slate-500"><Spinner className="w-4 h-4" /> L'assistant rédige…</div>
            ) : null}
          </div>

          <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50/60 space-y-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              <Button size="sm" variant="ghost" icon="clipboard" onClick={toCopilot} title={tr("Prépare le dossier de contexte et ouvre Microsoft 365 Copilot")}>{tr("Ouvrir dans Copilot")}</Button>
              {ctx.kind !== 'general' && msgs.length > 0 ? (
                <Button size="sm" variant="ghost" icon="refresh" onClick={askAboutScreen}>{tr("Actualiser le point")}</Button>
              ) : null}
              <Button size="sm" variant="ghost" icon="settings" onClick={() => setShowConfig(v => !v)}>Moteurs</Button>
              {msgs.length ? <Button size="sm" variant="ghost" onClick={() => setMsgs([])}>Nouvelle conversation</Button> : null}
            </div>

            {showConfig && status ? (
              <div className="text-[11.5px] bg-white border border-slate-200 rounded-lg p-2.5 space-y-1.5">
                {status.providers.map(p => (
                  <div key={p.id} className="flex items-start gap-2">
                    <span className={cn('mt-1 w-1.5 h-1.5 rounded-full shrink-0', p.ready ? 'bg-emerald-500' : 'bg-slate-300')} />
                    <div className="min-w-0">
                      <span className={cn('font-semibold', status.active === p.id ? 'text-brand-700' : 'text-slate-700')}>
                        {p.label}{status.active === p.id ? ' — actif' : ''}
                      </span>
                      <div className="text-slate-500">{p.note}</div>
                    </div>
                  </div>
                ))}
                <div className="text-slate-500 pt-1 border-t border-slate-100">
                  Sortie des noms : {status.egress ? 'autorisée (HSEE_AI_EGRESS=1)' : 'retirée avant appel'} · préremplissage du lien Copilot : {status.prefill ? 'activé' : 'désactivé (recommandé)'}
                </div>
              </div>
            ) : null}

            <div className="flex items-end gap-2">
              <textarea
                ref={input} value={q} onChange={e => setQ(e.target.value)}
                rows={2} placeholder={tr("Posez une question sur ce produit, cette zone, les alertes…")}
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(q, ctx.kind === 'general' ? readScope() : ctx); } }}
                className="grow resize-none rounded-lg border border-slate-200 px-3 py-2 text-[13px] outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
              />
              <Button icon="check" disabled={busy || !q.trim()} onClick={() => void send(q, ctx.kind === 'general' ? readScope() : ctx)}>Envoyer</Button>
            </div>
            <p className="text-[10.5px] text-slate-400">
              Les réponses commentent les données de la plateforme ; la source réglementaire reste la FDS du fournisseur.
            </p>
          </div>
        </aside>
      )}
    </>
  );
}
