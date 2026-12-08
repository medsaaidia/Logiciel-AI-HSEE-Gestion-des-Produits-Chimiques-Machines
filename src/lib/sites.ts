/* LEONI Tunisia plants (sites) — shared constants + client-side active-site helpers. */

export const SITE_CODES = ['WTNSO', 'WTNST', 'WTNSB', 'WTNMH', 'WTNMN', 'WTNMS', 'WTNZG'] as const;
export type SiteCode = (typeof SITE_CODES)[number];

export const DEFAULT_SITE: SiteCode = 'WTNSB';

export const SITE_META: Record<string, { label: string; note?: string }> = {
  WTNSO: { label: 'WTNSO — LEONI Tunisia' },
  WTNST: { label: 'WTNST — LEONI Tunisia' },
  WTNSB: { label: 'WTNSB — Ezaarna-Est, Kalâa Kebira', note: 'Workbook data loaded' },
  WTNMH: { label: 'WTNMH — LEONI Tunisia' },
  WTNMN: { label: 'WTNMN — LEONI Tunisia' },
  WTNMS: { label: 'WTNMS — LEONI Tunisia' },
  WTNZG: { label: 'WTNZG — LEONI Tunisia' },
};

const STORAGE_KEY = 'hsee_site';
export const SITE_EVENT = 'hsee-site-change';

export function isSite(v: unknown): v is SiteCode {
  return typeof v === 'string' && (SITE_CODES as readonly string[]).includes(v);
}

/**
 * Plant the signed-in account is bound to, as published by <Shell data-site-scope>.
 * `null` = country-wide account (admin / HSEE country manager) that may switch plants.
 * Read from the server-rendered DOM so the very first client render already clamps.
 */
export function boundSite(): string | null {
  if (typeof document === 'undefined') return null;
  const v = document.querySelector('[data-site-scope]')?.getAttribute('data-site-scope');
  return isSite(v) ? v : null;
}

/** Whether a plant is visible to this account at all. */
export function isSiteVisible(code: string): boolean {
  const b = boundSite();
  return !b || b === code;
}

/** Active plant for client views — a bound account is always pinned to its own plant. */
export function readSite(): string {
  if (typeof window === 'undefined') return DEFAULT_SITE;
  const b = boundSite();
  if (b) return b;
  try {
    const s = window.localStorage.getItem(STORAGE_KEY);
    return isSite(s) ? s : DEFAULT_SITE;
  } catch {
    return DEFAULT_SITE;
  }
}

/** Persist the active plant and notify all listening views. */
export function writeSite(code: string): void {
  if (!isSite(code)) return;
  const b = boundSite();
  if (b && b !== code) return;   // plant-bound accounts cannot point their views elsewhere
  try {
    window.localStorage.setItem(STORAGE_KEY, code);
  } catch {
    /* storage unavailable — event still fires */
  }
  window.dispatchEvent(new CustomEvent(SITE_EVENT, { detail: code }));
}

export function onSiteChange(cb: (site: string) => void): () => void {
  const handler = (e: Event) => cb((e as CustomEvent).detail);
  window.addEventListener(SITE_EVENT, handler);
  return () => window.removeEventListener(SITE_EVENT, handler);
}

/** React hook: [site, setSite] — starts at DEFAULT_SITE and syncs after mount (SSR-safe). */

