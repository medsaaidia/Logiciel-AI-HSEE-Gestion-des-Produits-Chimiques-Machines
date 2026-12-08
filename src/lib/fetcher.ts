/* Robust fetch for page loads: a hard timeout so UIs fall back to
   error + retry instead of showing an endless loading skeleton when a
   request hangs (dead server, broken preview proxy, dropped connection). */

export function timeoutSignal(ms = 15000): AbortSignal | undefined {
  try {
    if (typeof AbortSignal !== 'undefined' && typeof (AbortSignal as any).timeout === 'function') {
      return (AbortSignal as any).timeout(ms);
    }
  } catch {
    /* older browsers: no timeout signal */
  }
  return undefined;
}

/** fetch() with a default 15s timeout (respects init.signal if provided). */
export function fetchOk(input: string, init?: RequestInit): Promise<Response> {
  const signal = init?.signal ?? timeoutSignal();
  return fetch(input, signal ? { ...init, signal } : init);
}

/**
 * Relit une liste paginée jusqu'à la dernière page. Une réponse d'API porte un plafond (200 produits,
 * 500 machines) : demander `limit=300` ne fait pas remonter 300 lignes, cela les coupe à 200 sans le
 * dire — un écran qui ne lit qu'une page affiche donc un registre tronqué et une recherche à côté.
 * `pageSize` doit rester <= au plafond de la route appelée.
 */
export async function fetchPages<T = any>(
  path: string, opts: { pageSize?: number; maxPages?: number; signal?: AbortSignal } = {},
): Promise<{ items: T[]; total: number; warning?: string; peek_ref?: string }> {
  const pageSize = Math.max(1, Math.min(500, opts.pageSize ?? 200));
  const maxPages = opts.maxPages ?? 60;
  const items: T[] = [];
  let total = 0, warning: string | undefined, peek_ref: string | undefined, page = 1;
  while (page <= maxPages) {
    const sep = path.includes("?") ? "&" : "?";
    const res = await fetchOk(`${path}${sep}limit=${pageSize}&page=${page}`, opts.signal ? { signal: opts.signal } : undefined);
    if (!res.ok) throw new Error(`chargement refusé (${res.status})`);
    const d = await res.json();
    const batch = (d.items ?? []) as T[];
    items.push(...batch);
    total = d.total ?? items.length;
    warning = d.warning ?? warning; peek_ref = d.peek_ref ?? peek_ref;
    if (batch.length < pageSize || items.length >= total) break;
    page += 1;
  }
  return { items, total, ...(warning ? { warning } : {}), ...(peek_ref ? { peek_ref } : {}) };
}
