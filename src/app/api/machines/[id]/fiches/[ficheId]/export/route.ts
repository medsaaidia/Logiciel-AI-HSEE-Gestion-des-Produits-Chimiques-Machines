import { printWorkbookPdf } from '@/lib/xlsx-print-pdf';
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { bad, secured } from "@/lib/api";
import { logAudit } from "@/lib/audit";
import { uploadFile } from "@/lib/db";
import { getFiche } from "@/lib/machines-db";
import { buildPostePdf, buildPosteWorkbook } from "@/lib/machine-export";
import { SITE_META } from "@/lib/sites";
import { findLeoniLogo } from "@/lib/leoni-mark";

/**
 * GET /api/machines/[id]/fiches/[ficheId]/export?fmt=pdf|xlsx[&gabarit=poste]
 *
 * Un seul gabarit depuis le 23.11.2023 : la page A4 au gabarit de l'annexe sécurité, en page imprimée
 * (`fmt=pdf`) ou en grille de classeur (`fmt=xlsx`) — les mêmes données, deux usages. Le gabarit « fiche »
 * (l'analyse complète) et la checklist sont sortis du catalogue des documents générés : `gabarit=fiche`
 * répond 410 avec le motif et le lien qui le remplace, au lieu d'un 404 muet. `gabarit` est accepté mais
 * inutile, et son défaut est `poste` : les liens déjà écrits dans les procédures continuent d'imprimer la
 * page du poste.
 * (« Fiche sécurité au Poste de travail », IT TN 3501) pensée pour être imprimée et affichée devant
 * l'opérateur : une case par danger, les EPI en pictogrammes ISO 7010, les numéros d'urgence DE LA
 * PLANTE, et la photo jointe au dossier.
 *
 * Les deux formats partent de la fiche enregistrée. Excel comporte une synthèse sélective non
 * exhaustive à revoir avant affichage et un second onglet de détail ; cette présentation ne valide
 * ni ne modifie l'évaluation de risques enregistrée. Le PDF conserve son gabarit détaillé.
 */
export const GET = secured([], async (req: NextRequest, { params, user }) => {
  const { id, ficheId } = await params;
  const fmt = (req.nextUrl.searchParams.get("fmt") ?? "pdf").toLowerCase();
  const gabarit = (req.nextUrl.searchParams.get("gabarit") ?? "poste").toLowerCase();
  /*
   * La langue des libellés imprimés : celle demandée, sinon celle du compte qui imprime. Un A4 affiché
   * au poste porte donc la langue de l'écran d'où il est sorti sans que chaque lien ait à la colporter ;
   * le contenu, lui, reste celui qui a été validé. `fiche` (l'analyse complète) n'est pas traduite :
   * seuls les libellés du gabarit « au poste » suivent la langue, et c'est dit ici plutôt que laissé
   * deviner.
   */
  const asked = req.nextUrl.searchParams.get("lang");
  const lang = asked === "fr" || asked === "en" ? asked : ((user as any)?.lang === "en" ? "en" : "fr");
  if (fmt !== "pdf" && fmt !== "xlsx") return bad("Format attendu : pdf ou xlsx.");
  if (gabarit === "fiche") {
    // l'analyse complète ne s'imprime plus : le document du poste est la page A4. Réponse motivée, pas
    // un 400 sec — une procédure d'atelier qui pointe encore ici doit savoir quoi appeler à la place
    return bad("La fiche d'analyse n'est plus générée. Le document affiché au poste est la page A4 : "
      + "?gabarit=poste (fmt=pdf) ou sa grille en classeur (fmt=xlsx).", 410);
  }
  if (gabarit !== "poste") return bad("Gabarit attendu : poste (page A4 affichée au poste de travail).");
  const fiche = getFiche(user, Number(ficheId));
  if (fiche.machine_id !== Number(id)) return bad("Cette fiche n'appartient pas à cette machine.", 404);
  const meta = {
    machine: fiche.machine,
    // la signature de la bande de tête : le service émetteur et la plante, lus au registre
    site: SITE_META[String(fiche.machine?.site_code ?? "")]?.label ?? String(fiche.machine?.site_code ?? ""),
    source: `${fiche.source_title ?? "manuel du fournisseur"} (${fiche.source_file ?? "fichier absent"})`,
    generatedAt: String(fiche.created_at ?? "").slice(0, 16).replace("T", " "),
    by: String(fiche.created_by ?? "—"),
    classification: fiche.poste?.classification,
    sheet: "IT TN 3501 · Annexe 5",
  };
  const slug = String(fiche.machine.ref ?? `machine-${id}`).replace(/[^\w.-]+/g, "_");
  const nom = gabarit === "poste" ? "fiche-au-poste" : "fiche-securite";
  const quoi = gabarit === "poste" ? "fiche au poste (annexe)" : "fiche de sécurité";

  /* la photo du poste : seule la pièce jointe « photo » du dossier est utilisée, et seulement si elle
   * est encore sur disque et dans un format que pdf-lib sait embarquer (PNG/JPEG). Un webp est dit,
   * pas ignoré — l'écart doit être visible sur la page, pas consigné dans un journal. */
  let photo: { bytes: Uint8Array; type: "jpg" | "png"; caption?: string } | undefined;
  let photoNote: string | undefined;
  if (gabarit === "poste") {
    const att = fiche.poste?.photo;
    if (att?.file_path || att?.file_name) {
      const found = uploadFile(att.file_path ?? att.file_name);
      const ext = found ? path.extname(found).toLowerCase() : "";
      if (!found) photoNote = "photo jointe au dossier mais absente du disque — la réjoindre";
      else if (ext === ".png" || ext === ".jpg" || ext === ".jpeg") {
        photo = {
          bytes: new Uint8Array(fs.readFileSync(found)), type: ext === ".png" ? "png" : "jpg",
          // la légende que la page imprime sous l'image : « d'où vient ce cliché », sans recopier le dossier
          caption: String(att.title ?? "").trim(),
        };
      } else photoNote = `photo au format ${ext.replace(".", "") || "inconnu"} — seules les images PNG et JPEG s'impriment ici`;
    }
  }
  // le logotype déposé par la plante (assets/leoni-logo.png|jpg) : la marque officielle, sinon le tracé
  const mark = gabarit === "poste" ? findLeoniLogo() : null;
  const logo = mark ? { bytes: new Uint8Array(mark.bytes), type: mark.type === "png" ? ("png" as const) : ("jpg" as const) } : undefined;
  // un seul gabarit subsiste : la page au poste, en page A4 ou en grille de classeur. La langue des
  // libellés s'applique à ce document, qui est celui qui s'affiche devant l'opérateur
  const input = { fiche, meta, photo, photoNote, logo, lang };
  const build = { pdf: buildPostePdf, xlsx: buildPosteWorkbook };

  if (fmt === "xlsx") {
    const { buffer, sheets } = await build.xlsx(input);
    logAudit({
      userId: user.id, userName: user.name, action: "export", entityType: "machine_fiche", entityId: fiche.id,
      entityLabel: `${fiche.machine.ref} — ${quoi} v${fiche.version} (xlsx)`,
      details: { format: "xlsx", gabarit, bytes: buffer.length, feuilles: sheets.map(s => `${s.name}:${s.rows}`) },
    });
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${nom}_${slug}_v${fiche.version}.xlsx"`,
        "X-HSEE-Sheets": String(sheets.length), "Cache-Control": "no-store",
      },
    });
  }
  let pdf: Uint8Array;
  try { pdf = await printWorkbookPdf((await build.xlsx(input)).buffer); }
  catch(e:any) { return bad(String(e?.message || e), 503); }
  logAudit({
    userId: user.id, userName: user.name, action: "export", entityType: "machine_fiche", entityId: fiche.id,
    entityLabel: `${fiche.machine.ref} — ${quoi} v${fiche.version} (pdf)`,
    details: { format: "pdf", gabarit, bytes: pdf.length, pages: 1 },
  });
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${req.nextUrl.searchParams.get("download") === "1" ? "attachment" : "inline"}; filename="${nom}_${slug}_v${fiche.version}.pdf"`,
      "X-HSEE-Pages": "1",
      "Cache-Control": "no-store",
    },
  });
});
