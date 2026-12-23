import { NextRequest } from 'next/server';
import { isSite, DEFAULT_SITE } from '@/lib/sites';
import { all, get, run } from '@/lib/db';
import { EDIT_ROLES, STOCK_EDIT_ROLES } from '@/lib/auth';
import { logAudit, diff } from '@/lib/audit';
import { bad, ok, readJson, secured } from '@/lib/api';
import { assertZone, isZoneManager, siteScope, zoneClause, assertSite } from '@/lib/scope';
import { onWrite } from '@/lib/alerts';
import type { Chemical } from '@/lib/types';

const SORTS: Record<string, string> = {
  ref: 'c.ref', name: 'c.name_en', hazard: `CASE c.hazard_level WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END`,
  quantity: 'c.quantity', updated: 'c.updated_at', cas: 'c.cas_number',
};

export const GET = secured([], async (req: NextRequest, { user }) => {
  const p = req.nextUrl.searchParams;
  const q = (p.get('q') ?? '').trim();
  const hazard = p.get('hazard');
  const status = p.get('status');
  const location = p.get('location');
  const supplier = p.get('supplier');
  const group = p.get('group');
  const sds = p.get('sds'); // current | expiring | expired | missing
  const sort = SORTS[p.get('sort') ?? 'ref'] ?? 'c.ref';
  const dir = (p.get('dir') ?? 'asc').toLowerCase() === 'desc' ? 'DESC' : 'ASC';
  const rawPage = Number(p.get('page'));
  const page = Math.max(1, Number.isFinite(rawPage) && rawPage > 0 ? Math.trunc(rawPage) : 1);
  const rawLimit = Number(p.get('limit'));
  const limit = Math.min(200, Math.max(1, Number.isFinite(rawLimit) && rawLimit > 0 ? Math.trunc(rawLimit) : 50));

  const where: string[] = [];
  const args: any[] = [];
  // per-plant isolation: a plant-bound account never sees another plant's register
  { const own_ = siteScope(user); if (own_) { where.push('c.site_code = ?'); args.push(own_); } }
  { const z = zoneClause(user, 'c.location_id'); if (z.where) { where.push(z.where); args.push(...z.params); } }
  if (q) {
    where.push('(c.name_en LIKE ? OR c.name_fr LIKE ? OR c.name_ar LIKE ? OR c.cas_number LIKE ? OR c.ref LIKE ? OR c.gh_class LIKE ?)');
    const like = `%${q}%`;
    args.push(like, like, like, like, like, like);
  }
  if (hazard) { where.push('c.hazard_level = ?'); args.push(hazard); }
  if (status) { where.push('c.status = ?'); args.push(status); }
  if (location) { where.push('c.location_id = ?'); args.push(Number(location)); }
  if (supplier) { where.push('c.supplier_id = ?'); args.push(Number(supplier)); }
  if (group) { where.push('c.reactivity_group = ?'); args.push(group); }

  // SDS status filtering via latest current document (falling back to latest id)
  const latestSdsSub = `(SELECT s.expiry_date FROM sds_documents s WHERE s.chemical_id = c.id ORDER BY CASE WHEN s.status = 'current' THEN 0 ELSE 1 END, s.id DESC LIMIT 1)`;
  if (sds) {
    if (sds === 'missing') where.push(`NOT EXISTS (SELECT 1 FROM sds_documents s WHERE s.chemical_id = c.id)`);
    if (sds === 'current') where.push(`(${latestSdsSub} IS NOT NULL AND date(${latestSdsSub}) > date('now','+60 days'))`);
    if (sds === 'expiring') where.push(`(${latestSdsSub} IS NOT NULL AND date(${latestSdsSub}) >= date('now') AND date(${latestSdsSub}) <= date('now','+60 days'))`);
    if (sds === 'expired') where.push(`(${latestSdsSub} IS NOT NULL AND date(${latestSdsSub}) < date('now'))`);
  }

  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = get<{ n: number }>(`SELECT COUNT(*) as n FROM chemicals c ${whereSql}`, ...args)?.n ?? 0;
  const items = all<Chemical & { location_code?: string; supplier_name?: string; sds_expiry?: string }>(
    `SELECT c.*, l.code as location_code, l.name as location_name, s.name as supplier_name,
            ${latestSdsSub} as sds_expiry,
            (SELECT p.file_path FROM chemical_photos p WHERE p.chemical_id = c.id) as photo_version
     FROM chemicals c
     LEFT JOIN locations l ON l.id = c.location_id
     LEFT JOIN suppliers s ON s.id = c.supplier_id
     ${whereSql}
     ORDER BY ${sort} ${dir}
     LIMIT ? OFFSET ?`,
    ...args, limit, (page - 1) * limit
  );
  return ok({ items, total, page, limit });
});

export const POST = secured(STOCK_EDIT_ROLES, async (req: NextRequest, { user }) => {
  const body = await readJson(req);
  if (!body.name_en?.trim()) return bad('Product name is required');
  const ref = body.ref?.trim() || nextRef();
  if (get('SELECT id FROM chemicals WHERE ref = ?', ref)) return bad('Reference already exists');

  const fields = [
    'ref','name_en','name_fr','name_ar','cas_number','molecular_formula','un_number','packing_group',
    'gh_class','signal_word','physical_state','appearance','odor','hazard_level','reactivity_group',
    'unit','storage_notes','waste_code','waste_category','status','notes','site_code'
  ];
  const vals: any = { ref, created_by: user.name };
  for (const f of fields) if (body[f] !== undefined) vals[f] = body[f];
  vals.site_code = isSite(vals.site_code) ? vals.site_code : (siteScope(user) ?? DEFAULT_SITE);
  assertSite(user, vals.site_code);   // a plant-bound account can only create in its own plant
  // a zone responsible may only create inside a zone it is named for — read the zone from
  // the raw body here, `location_id` is only normalised a few lines below
  if (isZoneManager(user)) {
    const locId = Number(body.location_id ?? 0);
    if (!locId) return bad('Rattachez le produit à une zone de stockage : votre périmètre est celui des zones dont vous êtes responsable.');
    try { assertZone(user, locId); } catch (e: any) { return bad(e.message, e.status ?? 403); }
    vals.site_code = get<any>('SELECT site_code FROM locations WHERE id = ?', locId)?.site_code ?? vals.site_code;
  }
  for (const f of ['nfpa_h','nfpa_f','nfpa_r']) vals[f] = Number(body[f] ?? 0);
  for (const f of ['supplier_id','location_id']) vals[f] = body[f] ? Number(body[f]) : null;
  if (vals.location_id) {
    const loc = get<{ site_code: string }>('SELECT site_code FROM locations WHERE id = ?', vals.location_id);
    if (!loc) return bad('Zone de stockage introuvable', 404);
    if (loc.site_code !== vals.site_code) return bad('La zone de stockage doit appartenir au même site que le produit.', 403);
  }
  for (const f of ['quantity','min_quantity','capacity','temp_min','temp_max']) vals[f] = body[f] === '' || body[f] === undefined ? null : Number(body[f]);
  for (const f of ['pictograms','h_statements','p_statements','ppe']) vals[f] = JSON.stringify(body[f] ?? []);
  for (const f of ['first_aid','emergency','environmental','disposal_method']) vals[f] = JSON.stringify(body[f] ?? {});

  const cols = Object.keys(vals);
  const res = run(`INSERT INTO chemicals (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, ...cols.map(c => vals[c]));
  const created = get<Chemical>('SELECT * FROM chemicals WHERE id = ?', res.lastInsertRowid)!;

  // composition rows (e.g. parsed from an uploaded SDS/MSDS document)
  const ingredients = Array.isArray(body.ingredients) ? body.ingredients : [];
  let ingCount = 0;
  for (let i = 0; i < ingredients.length; i++) {
    const ig = ingredients[i] ?? {};
    const igName = String(ig.name ?? '').trim();
    if (!igName) continue;
    run(
      'INSERT INTO ingredients (chemical_id,name,cas,min_pct,max_pct,sort) VALUES (?,?,?,?,?,?)',
      created.id, igName, String(ig.cas ?? '').trim(), String(ig.min_pct ?? ''), String(ig.max_pct ?? ''), i
    );
    ingCount++;
  }
  logAudit({
    userId: user.id, userName: user.name,
    action: 'create', entityType: 'chemical', entityId: created.id, entityLabel: `${created.ref} — ${created.name_en}`,
    details: { ref: created.ref, ...(ingCount ? { ingredients: ingCount } : {}) },
  });
  await onWrite({ site: created.site_code, userId: user.id ?? null });   // stock / capacity alerts, by e-mail
  return ok({ item: created, ingredients: ingCount }, { status: 201 });
});

function nextRef(): string {
  const row = get<{ m: number }>(
    "SELECT COALESCE(MAX(CAST(SUBSTR(ref, 6) AS INTEGER)), 0) as m FROM chemicals WHERE ref GLOB 'CHEM-[0-9]*'"
  );
  let n = (row?.m ?? 0) + 1;
  while (get('SELECT id FROM chemicals WHERE ref = ?', `CHEM-${String(n).padStart(4, '0')}`)) n++;
  return `CHEM-${String(n).padStart(4, '0')}`;
}
