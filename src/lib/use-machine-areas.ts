'use client';
/*
 * Le référentiel d'emplacements du parc, en une source pour trois écrans (filtres du registre,
 * formulaire d'enregistrement, carte d'administration). Il est rechargé quand une écriture a lieu :
 * un sous-site ajouté doit être proposé immédiatement, sinon la machine qui attendait ce hall est
 * enregistrée « non classée » et on ne la retrouve plus dans le classement.
 */
import { useCallback, useEffect, useState } from 'react';
import { fetchOk } from '@/lib/fetcher';

import { classifyLabel, type MachineArea } from './machine-areas-labels';

export type { MachineArea };

export interface AreasState {
  areas: MachineArea[];
  subsites: MachineArea[];
  zones: MachineArea[];
  loading: boolean;
  error: string;
  reload: () => void;
}

let cache: { at: number; data: MachineArea[] } | null = null;
const TTL = 20_000;   // 20 s : assez court pour voir sa propre écriture, assez long pour trois écrans

export function useMachineAreas(site?: string | null, includeInactive = false): AreasState {
  const [areas, setAreas] = useState<MachineArea[]>(cache?.data ?? []);
  const [loading, setLoading] = useState(!cache);
  const [error, setError] = useState('');

  const load = useCallback((force = false) => {
    if (!force && cache && Date.now() - cache.at < TTL) { setAreas(cache.data); setLoading(false); return; }
    setLoading(true); setError('');
    const p = new URLSearchParams({ tous: includeInactive ? '1' : '0' });
    if (site) p.set('site', site);
    fetchOk(`/api/machine-areas?${p}`)
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`référentiel illisible (${r.status})`))))
      .then(d => {
        const items: MachineArea[] = d.items ?? [];
        cache = { at: Date.now(), data: items };
        setAreas(items);
      })
      .catch(e => setError(String(e?.message ?? e)))
      .finally(() => setLoading(false));
  }, [site, includeInactive]);

  useEffect(() => { load(); }, [load]);
  return {
    areas,
    subsites: areas.filter(a => a.kind === 'subsite'),
    zones: areas.filter(a => a.kind === 'zone'),
    loading, error,
    reload: () => load(true),
  };
}

/** Un id -> libellé, pour que le tableau affiche « Hall 1 » et pas « 3 ». */
export function areaMap(areas: MachineArea[]) {
  const m = new Map<number, MachineArea>();
  for (const a of areas) m.set(a.id, a);
  return m;
}

export { classifyLabel };
