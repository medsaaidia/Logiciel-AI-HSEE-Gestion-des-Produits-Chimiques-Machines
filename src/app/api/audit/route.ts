import { NextRequest } from 'next/server';
import { all, get } from '@/lib/db';
import { ok, secured } from '@/lib/api';
import { auditScope } from '@/lib/scope';

export const GET = secured([], async (req: NextRequest, { user: actor }) => {
  const p = req.nextUrl.searchParams;
  const q = (p.get('q') ?? '').trim();
  const action = p.get('action');
  const entity = p.get('entity');
  const user = p.get('user');
  const where: string[] = []; const args: any[] = [];
  if (q) { where.push('(user_name LIKE ? OR entity_label LIKE ? OR action LIKE ? OR details LIKE ?)'); const like = `%${q}%`; args.push(like, like, like, like); }
  if (action) { where.push('action = ?'); args.push(action); }
  if (entity) { where.push('entity_type = ?'); args.push(entity); }
  if (user) { where.push('user_name = ?'); args.push(user); }
  const scope = auditScope(actor);
  const whereSql = (where.length ? 'WHERE ' + where.join(' AND ') : 'WHERE 1=1') + scope.sql;
  const scopeArgs = scope.params;
  const total = get<{ n: number }>(`SELECT COUNT(*) n FROM audit_log a ${whereSql}`, ...args, ...scopeArgs)?.n ?? 0;
  const rawLimit = Number(p.get('limit'));
  const limit = Math.min(300, Math.max(1, Number.isFinite(rawLimit) && rawLimit > 0 ? Math.trunc(rawLimit) : 100));
  // sans décalage, un journal de 6 822 lignes restait borné à ses 300 plus récentes : les faits plus
  // anciens — ceux qu'on vient justement chercher en revue — étaient inaccessibles depuis l'écran
  const rawPage = Number(p.get('page'));
  const page = Math.max(1, Number.isFinite(rawPage) && rawPage > 0 ? Math.trunc(rawPage) : 1);
  const items = all(`SELECT a.* FROM audit_log a ${whereSql} ORDER BY a.id DESC LIMIT ? OFFSET ?`,
    ...args, ...scopeArgs, limit, (page - 1) * limit);
  const facets = {
    actions: all<{ action: string; n: number }>(`SELECT action, COUNT(*) n FROM audit_log a ${whereSql} GROUP BY action ORDER BY n DESC`, ...args, ...scopeArgs),
    entities: all<{ entity_type: string; n: number }>(`SELECT entity_type, COUNT(*) n FROM audit_log a ${whereSql} GROUP BY entity_type ORDER BY n DESC`, ...args, ...scopeArgs),
    users: all<{ user_name: string; n: number }>(`SELECT user_name, COUNT(*) n FROM audit_log a ${whereSql} GROUP BY user_name ORDER BY n DESC`, ...args, ...scopeArgs),
  };
  return ok({ items, total, page, limit, facets });
});
