import { DEFAULT_SITE, isSite } from './sites';

/**
 * Which plant an account is bound to. Country-wide roles (admin, country manager) carry no
 * binding and may be pointed at any plant; every other role belongs to exactly one, and a
 * request that names an unknown plant lands on the default instead of silently becoming
 * country-wide. Lives outside the API route because Next only allows HTTP-method exports in
 * route files — both /api/users and /api/users/[id] need it.
 */
export function plantOf(role: string, requested: unknown): string | null {
  if (role === 'admin' || role === 'country_manager') return isSite(requested) ? requested : null;
  return isSite(requested) ? requested : DEFAULT_SITE;
}
