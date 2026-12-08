// Role helpers shared by client AND server code (no server-only imports).
import type { Role } from './types';

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Administrator',
  country_manager: 'HSEE Country Manager',
  hsee_manager: 'HSEE Manager',
  supervisor: 'Supervisor',
  store_manager: 'Responsable de stock (zone)',
  operator: 'Operator',
};

export const ROLE_RANK: Record<Role, number> = {
  operator: 0,
  supervisor: 1,
  store_manager: 1,
  hsee_manager: 2,
  country_manager: 3,
  admin: 4,
};

/** Every role the user-management API will accept */
export const ALL_ROLES: Role[] = ['admin', 'country_manager', 'hsee_manager', 'supervisor', 'store_manager', 'operator'];
/** Roles allowed to create/edit core resources */
export const EDIT_ROLES: Role[] = ['admin', 'country_manager', 'hsee_manager', 'supervisor'];

/**
 * Stock entry, product creation and product editing — the same list plus the zone
 * responsible. Routes that accept this must also call `assertZone`, which is what keeps
 * the right limited to the zones actually assigned to the account; every other route
 * (suppliers, SDS upload, plant settings, Excel import, users) stays out of reach.
 */
export const STOCK_EDIT_ROLES: Role[] = [...EDIT_ROLES, 'store_manager'];

/**
 * Roles whose write access is limited to the storage zones they are named responsible
 * for (see `zoneScope` in scope.ts). They may enter stock, adjust capacities and create
 * or edit products, but only inside their own zones — and only inside their plant.
 */
export const ZONE_BOUND_ROLES: Role[] = ['store_manager'];

/** Roles allowed to delete / manage sensitive records */
export const MANAGE_ROLES: Role[] = ['admin', 'country_manager', 'hsee_manager'];
export const ADMIN_ROLES: Role[] = ['admin'];
/** Roles that get the consolidated country overview + cross-site benchmark on the dashboard */
export const COUNTRY_ROLES: Role[] = ['admin', 'country_manager'];

export function canEdit(role: Role): boolean { return EDIT_ROLES.includes(role); }

/** True when the role may enter stock and create/edit products (zones enforced separately). */
export function canEditStock(role: Role | string): boolean {
  return STOCK_EDIT_ROLES.includes(role as Role);
}
export function canManage(role: Role): boolean { return MANAGE_ROLES.includes(role); }
export function isAdmin(role: Role): boolean { return role === 'admin'; }
export function canViewCountry(role: Role): boolean { return COUNTRY_ROLES.includes(role); }

/** True when this role may only act inside the zones assigned to its account. */
export function isZoneBound(role: Role | string | undefined): boolean {
  return ZONE_BOUND_ROLES.includes(role as Role);
}
