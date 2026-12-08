import { NextRequest } from "next/server";
import { bad, secured } from "@/lib/api";
import { isSite } from "@/lib/sites";
import { effSite } from "@/lib/scope";
import { logAudit } from "@/lib/audit";
import { registerRows } from "@/lib/machines-db";
import { buildRegisterWorkbook } from "@/lib/machine-export";

/**
 * GET /api/reports/machines — le registre du parc machines en classeur Excel (feuille 1 : le
 * registre lui-même, feuille 2 : les documents rattachés, feuille 3 : ce qui reste à faire).
 * C'est la même lecture que l'écran : le périmètre est celui du compte, un compte pays qui demande
 * une plante obtient cette plante, un compte planté reste sur la sienne.
 */
export const GET = secured([], async (req: NextRequest, { user }) => {
  const asked = req.nextUrl.searchParams.get("site");
  if (asked && !isSite(asked)) return bad(`Plante inconnue : « ${asked} ».`);
  const site = effSite(user, asked);
  const { buffer, sheets, dataRows } = await buildRegisterWorkbook(registerRows(user, site), { site, by: user?.name ?? "—" });
  logAudit({
    userId: user.id, userName: user.name, action: "export", entityType: "report", entityId: null,
    entityLabel: `registre du parc machines — ${site ?? "toutes les plantes"}`,
    details: { format: "xlsx", bytes: buffer.length, feuilles: sheets.map(s => `${s.name}:${s.rows}`) },
  });
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="parc-machines_${site ?? "toutes-plantes"}_${stamp}.xlsx"`,
      "X-HSEE-Sheets": String(sheets.length),
      // « Rows » = les machines du registre (feuille 1) ; « Data-Rows » = toutes lignes de données confondues
      "X-HSEE-Rows": String(sheets[0]?.rows ?? 0),
      // « Data-Rows » = toutes les lignes écrites, notes de bas de feuille comprises
      "X-HSEE-Data-Rows": String(dataRows ?? 0),
      "Cache-Control": "no-store",
    },
  });
});
