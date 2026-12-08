/*
 * La partie « Présentation » du référentiel d'emplacements du parc, sans accès à la base.
 *
 * Les libellés et les types vivent ici parce que les écrans clients en ont besoin, et qu'un module
 * qui ouvre SQLite (`./machine-areas`, `./auth`, `./db`) ne peut pas être importé depuis un
 * composant client — Next refuse la compilation, et c'est tant mieux : cela oblige à séparer ce qui
 * se rend de ce qui se lit en base.
 */
export type AreaKind = 'subsite' | 'zone';

/** Les zones partagées portent ce marqueur de plante — jamais une plante imaginaire « GLOBAL ». */
export const SHARED_SITE = '*';

export const AREA_KIND_FR: Record<AreaKind, { label: string; one: string; who: string }> = {
  subsite: { label: 'Sous-sites', one: 'Sous-site', who: 'propre à la plante' },
  zone: { label: 'Zones de process', one: 'Zone de process', who: 'commune à toutes les plantes' },
};

export const AREA_KIND_EN: Record<AreaKind, { label: string; one: string; who: string }> = {
  subsite: { label: 'Sub-sites', one: 'Sub-site', who: 'specific to the plant' },
  zone: { label: 'Process zones', one: 'Process zone', who: 'shared by every plant' },
};

export interface MachineArea {
  id: number; kind: AreaKind; site_code: string; name: string; code: string;
  notes: string; active: number; machine_count?: number; updated_at?: string;
}

/** Un libellé court et sans ambiguïté pour les listes, les exports et la page au poste. */
export function areaLabel(row?: { name?: string; site_code?: string } | null) {
  if (!row?.name) return '';
  return row.site_code && row.site_code !== SHARED_SITE ? `${row.name} (${row.site_code})` : String(row.name);
}

/** Une machine classée se lit « Hall 1 · Montage » ; non classée, le texte le dit. */
export function areaPairLabel(sub?: { name: string } | null, zone?: { name: string } | null) {
  const parts = [sub?.name, zone?.name].filter(Boolean).map(String);
  return parts.length ? parts.join(' · ') : 'non classée';
}

/** Le libellé de classement d'une ligne de registre, avec le drapeau « il manque un maillon ». */
export function classifyLabel(m: any, byId: Map<number, MachineArea>) {
  const sub = byId.get(Number(m.subsite_id))?.name ?? (m.subsite_name || '');
  const zone = byId.get(Number(m.zone_id))?.name ?? (m.zone_name || '');
  if (!sub && !zone) return { text: 'non classée', missing: true };
  return { text: [sub, zone].filter(Boolean).join(' · '), missing: !sub || !zone };
}
