import { all, get, run, tx } from './db';
import { AuthError } from './auth';
import { MANAGE_ROLES } from './roles';
import { logAudit } from './audit';
import { effSite, siteScope } from './scope';
import { AREA_KIND_FR, SHARED_SITE, type AreaKind, type MachineArea } from './machine-areas-labels';

// les types et les libellés vivent dans ./machine-areas-labels (importables côté client) ; ce module
// reste la seule partie qui touche la base
export * from './machine-areas-labels';

type AreaRow = MachineArea & { machine_count?: number };

const norm = (v: unknown) => String(v ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const role = (user: any) => String(user?.role ?? '');
const isManager = (user: any) => (MANAGE_ROLES as readonly string[]).includes(role(user));

/** Le périmètre de lecture : un compte planté ne voit que ses sous-sites, plus les zones communes. */
export function listAreas(user: any, f: { kind?: AreaKind | ''; site?: string | null; includeInactive?: boolean } = {}) {
  const site = effSite(user, f.site ?? null);
  const where: string[] = [];
  const params: any[] = [];
  where.push(site ? `(a.site_code = ? OR (a.kind = 'zone' AND a.site_code = ?))` : '1 = 1');
  if (site) params.push(site, SHARED_SITE);
  if (f.kind) { where.push('a.kind = ?'); params.push(f.kind === 'zone' ? 'zone' : 'subsite'); }
  if (!f.includeInactive) where.push('a.active = 1');
  const rows = all<AreaRow & { machine_count: number }>(
    `SELECT a.*, (SELECT COUNT(*) FROM machines m WHERE m.subsite_id = a.id OR m.zone_id = a.id) AS machine_count
     FROM machine_areas a WHERE ${where.join(' AND ')}
     ORDER BY a.kind DESC, a.site_code, a.name`,
    ...params,
  );
  return { items: rows, site };
}

export function areaById(id: number | null | undefined): AreaRow | undefined {
  if (!id) return undefined;
  return get<AreaRow & { machine_count: number }>(
    `SELECT a.*, (SELECT COUNT(*) FROM machines m WHERE m.subsite_id = a.id OR m.zone_id = a.id) AS machine_count
     FROM machine_areas a WHERE a.id = ?`, Number(id),
  );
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

/** Ce que la base accepte comme nom d'emplacement : 2 à 60 caractères, sans point-virgule. */
export function normalizeAreaName(v: unknown) {
  const s = String(v ?? '').replace(/\s+/g, ' ').replace(/[;]/g, ',').trim();
  if (s.length < 2) return { error: 'un nom d’emplacement fait au moins deux caractères' };
  if (s.length > 60) return { error: `un nom d’emplacement fait au plus 60 caractères (${s.length} reçus)` };
  return { value: s };
}

export function normalizeAreaCode(v: unknown, name: string, site: string) {
  const raw = String(v ?? '').trim().toUpperCase().replace(/\s+/g, '-');
  const base = raw || `${site === SHARED_SITE ? 'ZONE' : site}-${name.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
  return base.slice(0, 32);
}

/**
 * Création. Une zone commune est un objet partagé : elle se crée à un niveau pays/admin, pas depuis
 * une plante qui imposerait son vocabulaire aux autres. Un sous-site se crée pour SA plante.
 */
export function createArea(user: any, body: any) {
  const kind: AreaKind = String(body.kind ?? '') === 'zone' ? 'zone' : 'subsite';
  const { error, value } = normalizeAreaName(body.name);
  if (error) throw new AuthError(400, error);
  const mine = siteScope(user);
  const site = kind === 'zone' ? SHARED_SITE : String(body.site_code ?? '').trim().toUpperCase() || mine || '';
  if (kind === 'zone' && !isManager(user)) {
    throw new AuthError(403, 'une zone de process est commune à toutes les plantes : elle se crée avec un compte pays ou administrateur, pas depuis une seule plante');
  }
  if (kind === 'subsite' && (!site || (mine && site !== mine))) {
    throw new AuthError(403, mine ? `un compte de la plante ${mine} ne classe que ses propres sous-sites` : 'le sous-site doit porter le code d’une plante');
  }
  const clash = get<{ id: number }>(
    `SELECT id FROM machine_areas WHERE kind = ? AND site_code = ? AND lower(name) = lower(?)`, kind, site, value!);
  if (clash) {
    throw new AuthError(409, `${AREA_KIND_FR[kind].one} « ${value} » existe déjà${kind === 'subsite' ? ` pour la plante ${site}` : ''} — modifiez-le plutôt que d'en créer un second`);
  }
  const code = normalizeAreaCode(body.code, value!, site);
  const id = tx(() => Number(run(
    `INSERT INTO machine_areas (kind, site_code, name, code, notes, active) VALUES (?,?,?,?,?,1)`,
    kind, site, value!, code, String(body.notes ?? '').trim(),
  ).lastInsertRowid));
  logAudit({
    userId: user?.id ?? null, userName: user?.name, action: 'create', entityType: 'machine_area', entityId: id,
    entityLabel: `${AREA_KIND_FR[kind].one} — ${value}${kind === 'subsite' ? ` (${site})` : ''}`,
    details: { kind, site_code: site, code },
  });
  return { id, kind, site_code: site, name: value, code };
}

/** Renommer, documenter, activer/désactiver. Le code interne ne change pas : il est cité dans les exports. */
export function updateArea(user: any, id: number, body: any) {
  const row = areaById(Number(id));
  if (!row) throw new AuthError(404, 'emplacement inconnu');
  if (row.kind === 'zone' && !isManager(user)) {
    throw new AuthError(403, 'une zone de process est commune à toutes les plantes : elle se modifie avec un compte pays ou administrateur');
  }
  if (row.kind === 'subsite' && siteScope(user) && row.site_code !== siteScope(user)) {
    throw new AuthError(403, `le sous-site ${row.name} appartient à la plante ${row.site_code}`);
  }
  const sets: string[] = [];
  const params: any[] = [];
  if (body.name !== undefined) {
    const { error, value } = normalizeAreaName(body.name);
    if (error) throw new AuthError(400, error);
    const clash = get<{ id: number }>(`SELECT id FROM machine_areas WHERE kind = ? AND site_code = ? AND lower(name) = lower(?) AND id <> ?`,
      row.kind, row.site_code, value!, row.id);
    if (clash) throw new AuthError(409, `« ${value} » existe déjà au même niveau`);
    sets.push('name = ?'); params.push(value);
  }
  if (body.notes !== undefined) { sets.push('notes = ?'); params.push(String(body.notes ?? '').trim().slice(0, 300)); }
  if (body.active !== undefined) {
    const on = body.active === true || body.active === 1 || body.active === '1' || body.active === 'true';
    if (!on && (row.machine_count ?? 0) > 0) {
      // désactivable : la machine reste classée, elle n'est juste plus proposée à la saisie
      logAudit({
        userId: user?.id ?? null, userName: user?.name, action: 'update', entityType: 'machine_area', entityId: row.id,
        entityLabel: `${AREA_KIND_FR[row.kind].one} — ${row.name}`, details: { deactivate_with_machines: row.machine_count },
      });
    }
    sets.push('active = ?'); params.push(on ? 1 : 0);
  }
  if (!sets.length) return { ok: true, changed: 0 };
  sets.push(`updated_at = datetime('now')`);
  run(`UPDATE machine_areas SET ${sets.join(', ')} WHERE id = ?`, ...params, row.id);
  logAudit({
    userId: user?.id ?? null, userName: user?.name, action: 'update', entityType: 'machine_area', entityId: row.id,
    entityLabel: `${AREA_KIND_FR[row.kind].one} — ${body.name ?? row.name}`, details: { fields: sets.slice(0, -1).map(s => s.split(' ')[0]) },
  });
  return { ok: true, changed: 1, item: areaById(row.id) };
}

/** Suppression : seulement si l'emplacement est vide de machines. Sinon, désactivation. */
export function deleteArea(user: any, id: number) {
  const row = areaById(Number(id));
  if (!row) throw new AuthError(404, 'emplacement inconnu');
  if (row.kind === 'zone' && !isManager(user)) throw new AuthError(403, 'une zone de process se retire au niveau pays ou administrateur');
  if (row.kind === 'subsite' && siteScope(user) && row.site_code !== siteScope(user)) throw new AuthError(403, `le sous-site ${row.name} appartient à la plante ${row.site_code}`);
  if ((row.machine_count ?? 0) > 0) {
    throw new AuthError(409, `${row.machine_count} machine(s) sont rattachées à « ${row.name} » : reclassez-les ou désactivez l'emplacement, une suppression effacerait le classement de l'historique`);
  }
  run(`DELETE FROM machine_areas WHERE id = ?`, row.id);
  logAudit({
    userId: user?.id ?? null, userName: user?.name, action: 'delete', entityType: 'machine_area', entityId: row.id,
    entityLabel: `${AREA_KIND_FR[row.kind].one} — ${row.name}`, details: { site_code: row.site_code, code: row.code },
  });
  return { ok: true };
}

/**
 * Résolution d'un nom saisi dans un classeur d'inventaire : par identifiant, par code, par nom
 * exact, puis en insensible à la casse et aux accents. Renvoie `null` sur un inconnu — l'importateur
 * doit refuser la ligne et nommer les choix existants, jamais deviner un emplacement.
 */
export function resolveArea(kind: AreaKind, needle: unknown, site: string | null): AreaRow | null {
  const raw = String(needle ?? '').trim();
  if (!raw) return null;
  if (/^\d+$/.test(raw)) {
    const byId = get<AreaRow>(
      `SELECT * FROM machine_areas WHERE id = ? AND kind = ? AND (site_code = ? OR site_code = ?)`,
      Number(raw), kind, site ?? SHARED_SITE, SHARED_SITE,
    );
    if (byId) return byId;
  }
  const direct = get<AreaRow>(
    `SELECT * FROM machine_areas WHERE kind = ? AND (site_code = ? OR site_code = ?) AND (code = ? OR lower(name) = lower(?))`,
    kind, site ?? SHARED_SITE, SHARED_SITE, raw.toUpperCase(), raw,
  );
  if (direct) return direct;
  const rows = all<AreaRow>(`SELECT * FROM machine_areas WHERE kind = ? AND (site_code = ? OR site_code = ?)`, kind, site ?? SHARED_SITE, SHARED_SITE);
  const key = norm(raw);
  return rows.find(r => norm(r.name) === key || norm(r.code) === key) ?? null;
}

/** Les choix proposés à l'écran et à l'import, en une phrase : « Hall 1, Hall 2 ». */
export function areaNames(kind: AreaKind, site: string | null, limit = 8) {
  return all<{ name: string }>(
    `SELECT name FROM machine_areas WHERE kind = ? AND (site_code = ? OR site_code = ?) AND active = 1 ORDER BY name LIMIT ?`,
    kind, site ?? SHARED_SITE, SHARED_SITE, limit,
  ).map(r => r.name);
}

/**
 * Contrôle d'un rattachement passé à `validateMachine` / à l'import : l'id existe, c'est bien du
 * bon niveau, et le sous-site est de la plante de la machine. Un id inconnu est refusé (400) et non
 * ignoré : une machine silencieusement non classée ne se retrouve plus dans le registre.
 */
export function checkAreaRef(kind: AreaKind, id: unknown, site: string) {
  if (id === null || id === undefined || id === '') return { ok: true as const, value: null };
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) return { ok: false as const, error: `identifiant de ${AREA_KIND_FR[kind].one.toLowerCase()} invalide : ${String(id)}` };
  const row = get<AreaRow>(`SELECT * FROM machine_areas WHERE id = ?`, n);
  if (!row) return { ok: false as const, error: `${AREA_KIND_FR[kind].one} #${n} introuvable dans le référentiel` };
  // le texte reste grammatical quel que soit le sens de l'erreur : « un zone » n'existe pas
  if (row.kind !== kind) return { ok: false as const, error: `« ${row.name} » ne convient pas : ce champ attend le type ${AREA_KIND_FR[kind].one.toLowerCase()}, l’entrée du référentiel est de type ${AREA_KIND_FR[row.kind as AreaKind].one.toLowerCase()}` };
  if (kind === 'subsite' && row.site_code !== site) {
    return { ok: false as const, error: `le sous-site « ${row.name} » appartient à la plante ${row.site_code}, pas à ${site}` };
  }
  if (row.site_code !== SHARED_SITE && row.site_code !== site) {
    return { ok: false as const, error: `« ${row.name} » appartient à la plante ${row.site_code}, pas à ${site}` };
  }
  if (!row.active) return { ok: false as const, error: `l’emplacement « ${row.name} » est désactivé : réactivez-le ou choisissez-en un autre` };
  return { ok: true as const, value: n, row };
}
