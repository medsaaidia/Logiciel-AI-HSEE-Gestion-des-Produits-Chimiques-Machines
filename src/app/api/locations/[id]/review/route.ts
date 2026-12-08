import { NextRequest } from 'next/server';
import { all, get, run } from '@/lib/db';
import { bad, ok, readJson, secured, type Ctx } from '@/lib/api';
import { assertZone, own } from '@/lib/scope';
import { onWrite, reviewPeriod } from '@/lib/alerts';
import { logAudit } from '@/lib/audit';

/**
 * Monthly stock count of one storage zone.
 *
 * GET  → the last twelve periods with who counted what (also drives the /locations chip)
 * POST → record the count for the current (or given) period; `status: 'pending'` reopens it.
 *
 * A zone responsible may only mark **its own** zones (assertZone); HSEE roles may mark any
 * zone of their plant.
 */
export async function GET(req: NextRequest, ctx: Ctx) {
  const handler = secured([], async (_r: NextRequest, { params, user }: Ctx) => {
    const { id } = await params;
    own.location(user, Number(id));
    const rows = all<any>(
      `SELECT r.*, u.name AS user_name FROM stock_reviews r LEFT JOIN users u ON u.name = r.updated_by
       WHERE r.location_id = ? ORDER BY r.period DESC LIMIT 12`, Number(id));
    return ok({ period: reviewPeriod(), items: rows, due_day: Number(process.env.HSEE_STOCK_REVIEW_DAY ?? 24) });
  });
  return handler(req, ctx as any);
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const handler = secured([], async (r: NextRequest, { params, user }: Ctx) => {
    const { id } = await params;
    const loc = own.location(user, Number(id));
    assertZone(user, loc.id);   // no-op for HSEE roles, strict for the zone responsible
    const b = await readJson(r);
    const period = String(b.period ?? reviewPeriod()).slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(period)) return bad('Période invalide (format AAAA-MM)');
    const status = b.status === 'pending' ? 'pending' : 'done';
    const items = Number.isFinite(Number(b.items_checked)) ? Number(b.items_checked)
      : get<{ n: number }>(`SELECT COUNT(*) n FROM inventories WHERE location_id = ? AND status != 'waste'`, loc.id)?.n ?? 0;
    run(
      `INSERT INTO stock_reviews (location_id, period, status, items_checked, note, updated_by, updated_at)
       VALUES (?,?,?,?,?,?, datetime('now'))
       ON CONFLICT(location_id, period) DO UPDATE SET
         status=excluded.status, items_checked=excluded.items_checked, note=excluded.note,
         updated_by=excluded.updated_by, updated_at=datetime('now')`,
      loc.id, period, status, items, String(b.note ?? '').slice(0, 500), user.name ?? 'api');
    logAudit({
      userId: user.id ?? null, userName: user.name ?? 'api', action: status === 'done' ? 'update' : 'reopen',
      entityType: 'location', entityId: loc.id, entityLabel: `${loc.code} — comptage ${period}`,
      details: { items, note: b.note ? String(b.note).slice(0, 120) : undefined },
    });
    await onWrite({ site: loc.site_code, userId: user.id ?? null });
    return ok({ location_id: loc.id, period, status, items_checked: items });
  });
  return handler(req, ctx as any);
}
