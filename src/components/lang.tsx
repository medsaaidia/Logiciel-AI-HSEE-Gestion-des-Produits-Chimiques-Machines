'use client';
/*
 * La langue du compte, partagée à tout l'écran.
 *
 * Le fournisseur reçoit la valeur **de la session** au premier rendu : c'est le serveur qui connaît la
 * préférence enregistrée en base, donc la toute première image de l'application est déjà dans la bonne
 * langue — pas de texte qui bascule après coup quand le navigateur lit son `localStorage`. Le clic sur
 * le sélecteur est optimiste (l'écran suit immédiatement), puis l'écriture est vérifiée : si le serveur
 * refuse, l'interface revient à la langue du compte au lieu de garder une langue fantôme.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { fetchOk } from '@/lib/fetcher';
import { DEFAULT_LANG, isLang, screenLabel, UI_LANG_META, t as translate, type UiLang } from '@/lib/ui-lang';

interface LangCtx {
  lang: UiLang;
  t: (key: string, vars?: Record<string, string | number>) => string;
  /** Un libellé écrit dans son français d'origine, rendu dans la langue du compte. */
  tr: (fr: string, vars?: Record<string, string | number>) => string;
  setLang: (next: UiLang) => Promise<void>;
  saving: boolean;
}

const Ctx = createContext<LangCtx | null>(null);

export function LangProvider({ initial, children }: { initial?: string | null; children: React.ReactNode }) {
  const server = isLang(initial) ? (initial as UiLang) : DEFAULT_LANG;
  const [lang, setLangState] = useState<UiLang>(server);
  const [saving, setSaving] = useState(false);
  const router = useRouter();
  const known = useRef(server);

  // après un rafraîchissement serveur, la valeur de la session fait foi : elle peut différer de
  // l'optimiste si l'écriture a échoué, ou si l'utilisateur a changé de langue sur un autre poste
  useEffect(() => {
    if (server !== known.current) { known.current = server; setLangState(server); }
  }, [server]);

  useEffect(() => { document.documentElement.lang = UI_LANG_META[lang].html; }, [lang]);

/**
   * Un libellé d'écran écrit dans son français d'origine, rendu dans la langue du compte. Voir
   * `SCREEN_EN` dans `src/lib/ui-lang.ts` : une chaîne absente de la table reste en français, et le
   * test §J de `npm run test:machines` le refuse.
   */
  const tr = useCallback((fr: string, vars?: Record<string, string | number>) => screenLabel(lang, fr, vars), [lang]);
  const setLang = useCallback(async (next: UiLang) => {
    if (!isLang(next)) return;
    const previous = lang;
    setLangState(next);
    setSaving(true);
    try {
      const res = await fetchOk('/api/auth/lang', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lang: next }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { setLangState(previous); return; }
      const saved = isLang(body.lang) ? (body.lang as UiLang) : next;
      known.current = saved;
      setLangState(saved);
      router.refresh();  // les libellés rendus côté serveur (titres, en-têtes) suivent la base
    } catch {
      setLangState(previous);  // pas de réponse du serveur : on n'affiche pas une langue non enregistrée
    } finally {
      setSaving(false);
    }
  }, [lang, router]);

  const value = useMemo<LangCtx>(() => ({
    lang,
    setLang,
    saving,
    t: (key, vars) => translate(lang, key, vars),
    tr,
  }), [lang, setLang, saving, tr]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Un libellé seul, quand un composant n'a besoin que de ça (pied de page, légende). */
export function Translated({ k, vars, text }: { k: string; vars?: Record<string, string | number>; text?: string }) {
  const { t } = useLang();
  const value = t(k, vars);
  return <>{value === k && text ? text : value}</>;
}

/** `t()` déjà branché sur la langue du compte. Sans fournisseur, on rend le français par défaut. */
export function useLang(): LangCtx {
  const c = useContext(Ctx);
  if (c) return c;
  return { lang: DEFAULT_LANG, setLang: async () => {}, saving: false, t: (key, vars) => translate(DEFAULT_LANG, key, vars), tr: fr => screenLabel(DEFAULT_LANG, fr) };
}
