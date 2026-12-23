import { NextRequest } from "next/server";
import { bad, ok, secured } from "@/lib/api";
import { EDIT_ROLES } from "@/lib/roles";
import { analyzeWorkbook, applyImportPlan, buildImportTemplate, planImport, IMPORT_FIELDS } from "@/lib/machines-import";
import { isValidSite } from "@/lib/site-settings";
import { siteScope } from "@/lib/scope";

/*
 * Import de l'inventaire existant des équipements, en xlsx.
 *
 * Deux temps, et c'est le second qui compte : `dry_run=1` (le défaut) ne touche pas à la base et rend
 * le plan — colonnes reconnues, colonnes ignorées, ce qui serait créé, ce qui serait complété, et
 * chaque problème avec son numéro de ligne. `dry_run=0` écrit, sous transaction. Importer à l'aveugle
 * un tableur hérité dans un document affiché au poste de travail n'est pas un risque qu'on prend.
 */
const MAX_BYTES = 20 * 1024 * 1024;

/** Un en-tête de classeur, tel que le fichier l'a écrit. */
function flag(v: FormDataEntryValue | null, dflt: string) { return v === null || String(v).trim() === "" ? dflt : String(v).trim(); }

/**
 * `{"B":"name","C":"model"}` ou `B=name;C=model` : les deux se lisent, le second se colle en curl.
 * Une colonne sans en-tête exploitable (le titre du segment, pas le contenu) se dit ici — c'est un ordre
 * de l'opérateur, pas une devinette du serveur, et il est rendu tel quel dans l'aperçu.
 */
function parseColumnsFlag(raw: string): { columns?: Record<string, string>; error?: string } {
  const t = raw.trim();
  if (!t) return {};
  if (t.startsWith("{")) {
    let o: unknown;
    try { o = JSON.parse(t); } catch { return { error: "« colonnes » n'est pas un objet JSON lisible : la forme est {\"B\":\"name\"}." }; }
    if (!o || typeof o !== "object" || Array.isArray(o)) return { error: "« colonnes » attendu : un objet lettre → champ, par exemple {\"B\":\"name\"}." };
    return { columns: o as Record<string, string> };
  }
  const out: Record<string, string> = {};
  for (const part of t.split(/[;\n,]+/)) {
    const p = part.trim();
    if (!p) continue;
    const m = p.split(/[=:]/);
    if (m.length !== 2 || !m[0].trim() || !m[1].trim()) return { error: `« colonnes » incompréhensible : « ${p} ». La forme est B=nom_de_champ, une par point-virgule.` };
    out[m[0].trim()] = m[1].trim();
  }
  return { columns: out };
}

/**
 * POST /api/machines/import — multipart { file, site?, dry_run?, sheet?, header_row?, feuilles?, colonnes?, on_existing?, on_problem? }
 *
 * · `dry_run` : `1` par défaut → plan seul. `0` → écriture.
 * · `feuilles` : `toutes` pour lire le classeur entier (un inventaire d'établissement est en général
 *   découpé par atelier) ; sans ça, la feuille aux en-têtes les plus reconnaissables gagne, seule.
 * · `colonnes` : `{"B":"name"}` — ce que la ligne d'en-têtes du tableur ne dit pas s'attribue à l'ordre,
 *   et l'aperçu rend cet ordre avant d'écrire une seule ligne.
 * · `on_existing` : `update` (défaut, complète la fiche connue) · `skip` · `error`.
 * · `on_problem` : `block` (défaut, la ligne fautive reste dehors) · `loose` (le champ fautif est abandonné).
 */
export const POST = secured(EDIT_ROLES, async (req: NextRequest, { user }) => {
  const form = await req.formData().catch(() => null);
  if (!form) return bad("Formulaire multipart attendu.");
  const file = form.get("file");
  if (!(file instanceof File)) return bad('Champ « file » manquant : le tableur de l\'inventaire.');
  if (file.size > MAX_BYTES) return bad(`Fichier trop lourd (${(file.size / 1024 / 1024).toFixed(1)} Mo) — plafond ${MAX_BYTES / 1024 / 1024} Mo.`);
  // une seule lecture du fichier : le même tampon sert à flairer le format et à être analysé
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.length < 8) return bad("Fichier vide.");
  const head = bytes.subarray(0, 8);
  const isOle = head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0;
  if (isOle) {
    return bad("Les anciens fichiers .xls (OLE2) ne sont plus acceptés : réenregistrez le classeur au format .xlsx.");
  }
  const isZip = head[0] === 0x50 && head[1] === 0x4b && (head[2] === 0x03 || head[2] === 0x05 || head[2] === 0x07);
  if (!isZip) {
    return bad("Ce n'est pas un classeur Excel .xlsx (un .csv n'est pas lu ici : "
      + "les accents et les points-virgules des listes s'y perdent).");
  }
  const asked = flag(form.get("site"), "").toUpperCase();
  const scoped = siteScope(user);
  if (!scoped && asked && !isValidSite(asked)) return bad(`Plante inconnue : « ${asked} ».`);
  const site = scoped ?? (asked || "");
  if (!site) return bad("Précisez la plante de destination (un compte national n'en porte aucune par défaut).");

  const dryRun = flag(form.get("dry_run"), "1") !== "0";
  const sheet = flag(form.get("sheet"), "") || undefined;
  const headerRow = Number(flag(form.get("header_row"), "0")) || undefined;
  // « toutes les feuilles » : un inventaire d'établissement tient rarement dans un seul feuillet
  const allSheets = ["1", "true", "toutes", "all", "*"].includes(flag(form.get("feuilles"), "").toLowerCase());
  const { columns, error: columnsError } = parseColumnsFlag(flag(form.get("colonnes"), ""));
  if (columnsError) return bad(columnsError);
  const onExisting = flag(form.get("on_existing"), "update");
  const onProblem = flag(form.get("on_problem"), "block");
  if (!["update", "skip", "error"].includes(onExisting)) return bad("« on_existing » attendu : update, skip ou error.");
  if (!["block", "loose"].includes(onProblem)) return bad("« on_problem » attendu : block ou loose.");

  let analysis;
  try {
    analysis = await analyzeWorkbook(bytes, { sheet, headerRow, allSheets, columns });
  } catch (e: any) {
    return bad(String(e?.message ?? e).slice(0, 400), 400);
  }
  let plan;
  try {
    plan = planImport(analysis, { site, by: (user as any)?.name ?? "système", fileName: file.name,
      onExisting: onExisting as any, onProblem: onProblem as any });
  } catch (e: any) {
    return bad(String(e?.message ?? e).slice(0, 400), 400);
  }

  if (dryRun) {
    return ok({
      item: {
        dry_run: true, file: file.name, sheet: analysis.sheet, sheets: analysis.sheets,
        // `feuille_unique` est ce que l'écran renverra au deuxième appel : « Coupe · MEB · RBA » n'est
        // pas un nom de feuille, et renvoyer `sheet` tel quel ferait échouer l'import confirmée
        feuille_unique: analysis.per_sheet && analysis.per_sheet.length > 1 ? null : analysis.sheet,
        all_sheets: Boolean(analysis.per_sheet && analysis.per_sheet.length > 1),
        per_sheet: analysis.per_sheet, skipped_sheets: analysis.skipped_sheets,
        overridden: analysis.overridden, ignored_overrides: analysis.ignored_overrides,
        named_by_order: plan.named_by_order,
        champs: IMPORT_FIELDS.map(f => ({ key: f.key, fr: f.fr })),
        header_row: analysis.headerRow, header_labels: analysis.header_labels,
        mapping: analysis.mapping, mapped: IMPORT_FIELDS.filter((f, i) => analysis.mapping.includes(f.key))
          .map(f => ({ key: f.key, fr: f.fr })),
        mapped_columns: analysis.mapping.filter(Boolean).length,
        unmapped: analysis.unmapped,
        rows_read: analysis.rows.length,
        // une colonne du gabarit absente du tableur n'est pas une faute du tableur — mais elle dit ce qui
        // restera à classer à la main, et 731 machines « production » ne se découvrent pas ligne à ligne
        colonnes_absentes: IMPORT_FIELDS.filter(f => f.kind === "family" && !analysis.mapping.includes(f.key))
          .map(f => ({ key: f.key, fr: f.fr })),
        non_classees: !analysis.mapping.includes("subsite") && !analysis.mapping.includes("zone"),
        create: plan.create, update: plan.update, skip: plan.skip, blocked: plan.blocked,
        problems: plan.problems.slice(0, 200),
        apercu: plan.rows.slice(0, 25).map(r => ({
          ligne: r.line, feuille: r.sheet, action: r.action, ref: r.ref, nom: r.label,
          warnings: r.warnings.length ? r.warnings : r.problems.map(p => p.message),
        })),
        tronque: plan.rows.length > 25 || plan.problems.length > 200,
      },
    });
  }

  try {
    const summary = applyImportPlan(analysis, plan, {
      site, by: (user as any)?.name ?? "système", fileName: file.name,
      onExisting: onExisting as any, onProblem: onProblem as any,
    });
    return ok({ item: summary });
  } catch (e: any) {
    const status = typeof e?.status === "number" && e.status >= 400 && e.status < 500 ? e.status : 400;
    return bad(String(e?.message ?? e).slice(0, 400), status);
  }
});

/**
 * GET /api/machines/import?fmt=xlsx — le gabarit que l'import relit sans surprise.
 *
 * Même chemin que le POST, verbe différent : le bouton « Gabarit de la plateforme » de l'écran d'import
 * pointe ici, et un deuxième chemin à maintenir serait un deuxième endroit où le gabarit peut mentir.
 *
 * Ce n'est pas un modèle vide : la feuille « Mode d'emploi » dit ce que l'import fait et ne fait pas
 * (il ne supprime rien, il n'écrase pas une case laissée vide), et la feuille « Vocabulaires » porte
 * les familles, états, criticités, fonctions de sécurité et sous-sites que le serveur accepte — copier
 * depuis cette feuille évite les accents mal recopiés qui font une machine « non classée ».
 */
export const GET = secured([], async (req: NextRequest) => {
  const fmt = (req.nextUrl.searchParams.get("fmt") ?? "xlsx").toLowerCase();
  if (fmt !== "xlsx") return bad("Format attendu : xlsx.");
  const buf = await buildImportTemplate();
  return new Response(new Uint8Array(buf), {
    status: 200,
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="gabarit-import-parc-machines.xlsx"`,
      "content-length": String(buf.length),
    },
  });
});
