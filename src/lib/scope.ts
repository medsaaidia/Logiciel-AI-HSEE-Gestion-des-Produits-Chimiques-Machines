/*
 * Per-plant data isolation ("cloisonnement plante").
 *
 * Model: a user is bound to one plant via `users.site_code`; `admin` and
 * `country_manager` are country-wide and carry no binding (scope = null = all plants).
 * A bound account may only read and write rows belonging to its own plant — enforced
 * here, in the API routes and in the server-rendered pages, never in the client.
 *
 * Server-only: this module imports the database. Client code uses `siteScope` through
 * the session (`/api/auth/me`) or the `data-site-scope` attribute set by the app layout.
 */
import { AuthError } from './auth';
import { all, get } from './db';
import { canViewCountry, isZoneBound } from './roles';
import { DEFAULT_SITE, isSite } from './sites';
import type { Role } from './types';

/** Minimal shape these helpers need (works for SessionUser and for page-level user objects). */
export type ScopeUser = { id?: number; role: Role; site_code?: string | null; name?: string };

/** True when the account may cross plants (unbound admin / HSEE country manager). Fails closed when unauthenticated. */
export function isCountryScope(user?: ScopeUser | null): boolean {
  return !!user && canViewCountry(user.role) && !isSite(user.site_code);
}

/** The plant the account is locked to, or `null` when unrestricted. Throws 401 if no user is supplied. */
export function siteScope(user?: ScopeUser | null): string | null {
  if (!user) throw new AuthError(401, 'Authentication required');
  if (isCountryScope(user)) return null;
  return isSite(user.site_code) ? user.site_code : DEFAULT_SITE;
}

/**
 * Effective plant for a read: a bound account always gets its own plant (a requested
 * foreign `?site=` is clamped, not an error), a country account gets what it asked for.
 */
export function effSite(user: ScopeUser | null, requested?: string | null): string | null {
  const own = siteScope(user);
  if (own) return own;
  return isSite(requested) ? requested : null;
}

/**
 * Throw 403 when `site` is outside the account's scope.
 *
 * `null` / `undefined` means **no plant was asked for**, and that is not a fault: the read is
 * clamped to the account's own plant by `effSite()` anyway. A plant-bound account that opens
 * `/api/reports/export` without `?site=` therefore gets its own plant's workbook, exactly like
 * `/api/reports/machines` (which never calls anything but `effSite`). An empty string is another
 * matter: `site_code` is `NOT NULL` on every scoped table, so an empty value is a defect and stays
 * a 403.
 */
export function assertSite(user: ScopeUser | null, site: unknown): void {
  const own = siteScope(user);
  if (own === null) return;
  if (site === null || site === undefined) return;   // rien n'a été demandé : le périmètre du compte suffit
  if (!isSite(site)) throw new AuthError(403, `Unknown plant "${String(site ?? '')}"`);
  if (site !== own) throw new AuthError(403, `Out of scope: this account only covers ${own}`);
}

/** ` AND <col> = ?` fragment (+ param) to append to a scoped read; empty when unrestricted. */
export function siteClause(user: ScopeUser | null, col: string): { sql: string; params: any[] } {
  const own = siteScope(user);
  return own ? { sql: ` AND ${col} = ?`, params: [own] } : { sql: '', params: [] };
}

/* ------------------------------------------------------------------- zone rights */
/*
 * A `store_manager` account is the named responsible of one or more storage zones
 * (`locations.manager_user_id`). Inside those zones it enters stock, sets the maximum
 * quantity and creates or edits products; everywhere else — including the rest of its own
 * plant — it is refused. Every other role is unrestricted, so `managedZoneIds()` returns
 * null and the guards below become no-ops.
 */

/** Zones assigned to the account, or null when the role is not zone-bound. */
export function managedZoneIds(user?: ScopeUser | null): number[] | null {
  if (!user || !isZoneBound(user.role)) return null;
  return all<{ id: number }>(
    `SELECT id FROM locations WHERE manager_user_id = ? AND status != 'inactive'`, user.id ?? -1
  ).map(r => r.id);
}

export function isZoneManager(user?: ScopeUser | null): boolean {
  return isZoneBound(user?.role);
}

/** 403 when the account may not act in that storage zone. */
export function assertZone(user: ScopeUser | null, locationId: unknown): void {
  const zones = managedZoneIds(user);
  if (zones === null) return;
  const id = Number(locationId ?? 0);
  if (!id) {
    throw new AuthError(403, 'Zone de stockage requise : vous ne pouvez saisir du stock que dans une zone dont vous êtes responsable.');
  }
  if (!zones.includes(id)) {
    throw new AuthError(403, 'Hors de votre périmètre : vous n’êtes pas responsable de cette zone de stockage.');
  }
}

/** Bare `IN (…)` predicate for a read; empty string when the account is unrestricted. */
export function zoneClause(user: ScopeUser | null, col: string): { where: string; params: any[] } {
  const zones = managedZoneIds(user);
  if (zones === null) return { where: '', params: [] };
  if (!zones.length) return { where: `${col} IS NULL AND 1 = 0`, params: [] };
  return { where: `${col} IN (${zones.map(() => '?').join(',')})`, params: zones };
}

const notFound = () => new AuthError(404, 'Not found');

function owned<T = any>(user: ScopeUser | null, sql: string, ...params: any[]): T {
  const row = get<T>(sql, ...params);
  if (!row) throw notFound();
  assertSite(user, (row as any).site_code);
  return row;
}

/** Row-level guards used by `/api/.../[id]` routes: 404 when absent, 403 when in another plant. */
export const own = {
  chemical: (user: any, id: number) => owned<{ id: number; site_code: string; ref: string; name_en: string }>(
    user, `SELECT id, site_code, ref, name_en FROM chemicals WHERE id = ?`, id),
  location: (user: any, id: number) => owned<{ id: number; site_code: string; code: string; name: string }>(
    user, `SELECT id, site_code, code, name FROM locations WHERE id = ?`, id),
  inventory: (user: any, id: number) => owned<{ id: number; site_code: string; chemical_id: number }>(
    user, `SELECT i.id, i.chemical_id, c.site_code FROM inventories i JOIN chemicals c ON c.id = i.chemical_id WHERE i.id = ?`, id),
  movement: (user: any, id: number) => owned<{ id: number; site_code: string }>(
    user, `SELECT m.id, c.site_code FROM movements m JOIN chemicals c ON c.id = m.chemical_id WHERE m.id = ?`, id),
  sds: (user: any, id: number) => owned<{ id: number; site_code: string; chemical_id: number }>(
    user, `SELECT s.id, s.chemical_id, c.site_code FROM sds_documents s JOIN chemicals c ON c.id = s.chemical_id WHERE s.id = ?`, id),
  sheet: (user: any, id: number) => owned<{ id: number; site_code: string; chemical_id: number }>(
    user, `SELECT ss.id, ss.chemical_id, c.site_code FROM safety_sheets ss JOIN chemicals c ON c.id = ss.chemical_id WHERE ss.id = ?`, id),
  /* Module 1 — le parc machines suit le même périmètre plante que les produits : une machine
     appartient à une plante, ses documents et ses générations la suivent par cascade. */
  machine: (user: any, id: number) => owned<{ id: number; site_code: string; ref: string; name: string; family: string }>(
    user, `SELECT id, site_code, ref, name, family FROM machines WHERE id = ?`, id),
  machineDoc: (user: any, id: number) => owned<{ id: number; site_code: string; machine_id: number; title: string }>(
    user, `SELECT d.id, d.machine_id, d.title, m.site_code FROM machine_documents d JOIN machines m ON m.id = d.machine_id WHERE d.id = ?`, id),
  machineFiche: (user: any, id: number) => owned<{ id: number; site_code: string; machine_id: number; status: string }>(
    user, `SELECT f.id, f.machine_id, f.status, m.site_code FROM machine_fiches f JOIN machines m ON m.id = f.machine_id WHERE f.id = ?`, id),
  machineChecklist: (user: any, id: number) => owned<{ id: number; site_code: string; machine_id: number; status: string }>(
    user, `SELECT c.id, c.machine_id, c.status, m.site_code FROM machine_checklists c JOIN machines m ON m.id = c.machine_id WHERE c.id = ?`, id),
};

/**
 * Audit-log predicate for a scoped account: rows about its own chemicals/locations,
 * plus everything the account itself did. Returns a fragment to `AND` onto the WHERE.
 */
export function auditScope(user: ScopeUser | null): { sql: string; params: any[] } {
  const ownSite = siteScope(user);
  if (!ownSite || !user) return { sql: '', params: [] };
  return {
    sql: ` AND (a.user_id = ?
           OR (a.entity_type = 'chemical'         AND a.entity_id IN (SELECT id FROM chemicals WHERE site_code = ?))
           OR (a.entity_type = 'location'         AND a.entity_id IN (SELECT id FROM locations WHERE site_code = ?))
           OR (a.entity_type = 'inventory'        AND a.entity_id IN (SELECT i.id FROM inventories i JOIN chemicals c ON c.id = i.chemical_id WHERE c.site_code = ?))
           OR (a.entity_type = 'sds'              AND a.entity_id IN (SELECT s.id FROM sds_documents s JOIN chemicals c ON c.id = s.chemical_id WHERE c.site_code = ?))
           OR (a.entity_type = 'machine'          AND a.entity_id IN (SELECT id FROM machines WHERE site_code = ?))
           OR (a.entity_type = 'machine_document' AND a.entity_id IN (SELECT d.id FROM machine_documents d JOIN machines m ON m.id = d.machine_id WHERE m.site_code = ?))
           OR (a.entity_type = 'machine_fiche'    AND a.entity_id IN (SELECT f.id FROM machine_fiches f JOIN machines m ON m.id = f.machine_id WHERE m.site_code = ?))
           OR (a.entity_type = 'machine_area'     AND a.entity_id IN (SELECT id FROM machine_areas WHERE site_code = ?))
           OR (a.entity_type = 'site_settings'    AND a.entity_label LIKE ?)
           OR (a.entity_type = 'supplier'         AND a.entity_id IN (SELECT DISTINCT supplier_id FROM chemicals WHERE site_code = ? AND supplier_id IS NOT NULL)))`,
    params: [user.id ?? -1, ownSite, ownSite, ownSite, ownSite, ownSite, ownSite, ownSite, ownSite, `${ownSite} %`, ownSite],
  };
}
