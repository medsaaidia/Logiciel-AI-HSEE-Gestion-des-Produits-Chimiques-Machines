'use client';

/**
 * URL-borne session plumbing (?sid=).
 *
 * When the browser refuses to store cookies (sandboxed / cross-site preview
 * iframes) the session token travels in the `sid` query parameter instead.
 * This module keeps that token flowing WITHOUT relying on the Referer header:
 *
 *  1. window.fetch  → appends `sid` to every same-origin request URL
 *                     (API calls, RSC navigations, uploads — all covered).
 *  2. history API   → keeps `sid` in the address bar across client-side
 *                     navigations so later fetches/links can pick it up.
 *  3. anchors       → patches every same-origin <a> (incl. Next <Link>) so
 *                     navigations request `path?sid=…` directly (middleware
 *                     auth case 2 — no Referer needed).
 *
 * `withSid()` is exported for explicit router.push/replace call sites.
 * In cookie-first contexts there is no `sid` in the URL and everything is a
 * no-op, so normal browsing is completely unaffected.
 */

const HEX64 = /^[a-f0-9]{64}$/;

function currentSid(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const s = new URLSearchParams(window.location.search).get('sid');
    return s && HEX64.test(s) ? s : null;
  } catch {
    return null;
  }
}

/** Append the active sid (if any) to a same-origin path/URL. */
export function withSid(href: string): string {
  if (typeof window === 'undefined') return href;
  const sid = currentSid();
  if (!sid) return href;
  try {
    const u = new URL(href, window.location.origin);
    if (u.origin !== window.location.origin) return href;
    if (u.searchParams.get('sid') === sid) return href;
    u.searchParams.set('sid', sid);
    return u.pathname + u.search + u.hash;
  } catch {
    return href;
  }
}

let installed = false;

function install() {
  if (installed || typeof window === 'undefined') return;
  if (process.env.NEXT_PUBLIC_HSEE_ALLOW_URL_SID !== '1') return;
  installed = true;

  /* ---- 1) fetch ------------------------------------------------------- */
  const origFetch = window.fetch.bind(window);
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const sid = currentSid();
    if (sid) {
      try {
        if (typeof input === 'string') {
          input = withSid(input);
        } else if (input instanceof URL) {
          if (input.origin === window.location.origin) input = new URL(withSid(input.toString()));
        } else if (input instanceof Request) {
          const u = new URL(input.url);
          if (u.origin === window.location.origin && u.searchParams.get('sid') !== sid) {
            u.searchParams.set('sid', sid);
            input = new Request(u.toString(), input);
          }
        }
      } catch {
        /* fall through with the original input */
      }
    }
    return origFetch(input as RequestInfo, init);
  }) as typeof window.fetch;

  /* ---- 2) history ------------------------------------------------------ */
  const patchHistory = (method: 'pushState' | 'replaceState') => {
    const orig = history[method].bind(history);
    const wrapped = function (data: unknown, unused: string, url?: string | URL | null) {
      if (url != null && currentSid()) {
        try {
          const abs = new URL(String(url), window.location.origin);
          if (abs.origin === window.location.origin) {
            const sid = currentSid()!;
            if (abs.searchParams.get('sid') !== sid) {
              abs.searchParams.set('sid', sid);
              url = abs.pathname + abs.search + abs.hash;
            }
          }
        } catch {
          /* keep original url */
        }
      }
      return orig(data, unused, url as string | URL | null | undefined);
    };
    (history as unknown as Record<string, unknown>)[method] = wrapped;
  };
  patchHistory('pushState');
  patchHistory('replaceState');

  /* ---- 3) anchors ------------------------------------------------------ */
  const patchAnchors = () => {
    const sid = currentSid();
    if (!sid || !document.body) return;
    document.querySelectorAll<HTMLAnchorElement>('a[href]').forEach(a => {
      const href = a.getAttribute('href') || '';
      if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('javascript:')) return;
      try {
        const u = new URL(href, window.location.origin);
        if (u.origin !== window.location.origin) return;
        if (u.searchParams.get('sid') === sid) return;
        u.searchParams.set('sid', sid);
        a.setAttribute('href', u.pathname + u.search + u.hash);
      } catch {
        /* not a URL — leave it */
      }
    });
  };

  let scheduled = false;
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      patchAnchors();
    });
  };
  patchAnchors();
  if (typeof MutationObserver !== 'undefined' && document.body) {
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  }
  window.addEventListener('load', patchAnchors);
  window.setInterval(patchAnchors, 800);
}

// Auto-install on first import (client only). All callers use fetch inside
// effects, and every module graph is evaluated before the first effect runs.
install();

export { currentSid as _currentSid };
