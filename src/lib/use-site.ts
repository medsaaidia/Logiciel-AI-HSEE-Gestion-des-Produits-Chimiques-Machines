'use client';
/* Hydrated active site hook (SSR-safe): returns DEFAULT, then syncs from localStorage. */
import { useEffect, useState } from 'react';
import { DEFAULT_SITE, readSite, writeSite, onSiteChange } from './sites';

export function useSite(): [string, (site: string) => void] {
  const [site, setSite] = useState<string>(DEFAULT_SITE);
  useEffect(() => {
    setSite(readSite());
    return onSiteChange(s => setSite(s));
  }, []);
  const set = (s: string) => writeSite(s);
  return [site, set];
}
