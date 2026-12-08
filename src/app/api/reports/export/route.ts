import { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { bad, secured } from '@/lib/api';
import { assertSite, effSite } from '@/lib/scope';
import { logAudit } from '@/lib/audit';
import { isSite } from '@/lib/sites';

/**
 * Téléchargement du rapport Excel (classeur complet, 11 feuilles).
 *
 * `?site=WTNMH` restreint le classeur à une plante : le périmètre du compte est appliqué **avant**
 * la requête (`assertSite` refuse une plante hors portée, `effSite` impose celle du compte lié à une
 * usine), de sorte qu'un rapport ne puisse jamais exhumer les données d'une autre plante.
 *
 * Lecture seule : la route n'écrit aucun enregistrement métier — une ligne d'audit signale seulement
 * l'export, avec la portée et la taille du fichier, pour qu'un classeur diffusé soit rattachable à
 * quelqu'un et à une date.
 */
export const GET = secured([], async (req: NextRequest, { user }) => {
  const asked = req.nextUrl.searchParams.get('site');
  if (asked && !isSite(asked)) return bad('Plante inconnue — reprendre le choix dans la liste', 400);
  assertSite(user, asked ?? null);
  const site = effSite(user, asked);

  const { buildReportWorkbook } = await import('@/lib/report-xlsx');
  const { buffer, sheets } = await buildReportWorkbook({
    site: site ?? null,
    user: { name: user.name, email: user.email, role: user.role },
  });

  const stamp = new Date().toISOString().slice(0, 10);
  const file = `rapport-hsee-${site ?? 'toutes-plantes'}-${stamp}.xlsx`;
  logAudit({
    userId: user.id, userName: user.name, action: 'export', entityType: 'report', entityId: null,
    entityLabel: file, details: { site: site ?? 'ALL', feuilles: sheets.length, octets: buffer.length },
  });

  return new NextResponse(buffer as any, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Length': String(buffer.length),
      'Content-Disposition': `attachment; filename="${file}"`,
      'Cache-Control': 'no-store',
      'X-HSEE-Sheets': String(sheets.length),
      'X-HSEE-Rows': String(sheets.reduce((s, x) => s + x.rows, 0)),
    },
  });
});
