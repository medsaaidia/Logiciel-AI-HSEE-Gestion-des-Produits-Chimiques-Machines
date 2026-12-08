/*
 * La FDS simplifiée en classeur — le second format du MÊME document, pas une seconde saisie.
 *
 * Le PDF est la page qui s'affiche au poste ; ce classeur est sa relecture texte, pour l'audit, la
 * traduction et le contrôle de ce qui est réellement imprimé. Il n'existe donc pas de générateur de
 * contenu parallèle ici : la page est produite, puis relue, et le classeur reprend les rubriques
 * **telles qu'elles sont sorties du papier**. Deux formats, une seule source — c'est la loi du dépôt,
 * et c'est ce qui rend la comparaison possible : si une phrase disparaît de la page, elle disparaît du
 * classeur.
 *
 * Ce qui ne se relit pas dans le texte (les losanges GHS, les pictogrammes ISO) est dit comme tel, avec
 * sa référence : le classeur ne redessine pas un pictogramme, il renvoie à la page.
 */

import ExcelJS from "exceljs";
import { extractText, getDocumentProxy } from "unpdf";
import { FDS_SECTIONS, fdsOverrideTouched, type FdsOverride, type FdsSectionKey } from "./fds-override";
import { FDS_BANDS, FDS_RUBRICS, buildFdsSimplified } from "./fds-simple";

const BRAND = "FF1451DE";
const AMBER = "FFFFF4E5";
const INK = "FF1E293B";
const MUTED = "FF64748B";

/**
 * Les six bandeaux, dans l'ordre d'impression, tels que la page les titre — c'est-à-dire la table de
 * `fds-simple.ts`, pas une copie : le titre imprimé et la borne de découpage ne peuvent donc pas
 * diverger, ni dans une langue ni dans l'autre.
 */
const BANDS = FDS_BANDS;
/** Les six rubriques du classeur : les bandeaux qui en sont une, hors de la borne « numéros d'urgence ». */
const RUBRICS = FDS_RUBRICS;

/**
 * Une ligne de la page, réduite à ce qui permet de la reconnaître : sans accent, en minuscules,
 * espaces simples. Le titre d'une bande se dessine seul (`band()` fait un `drawText` par ligne), donc
 * l'égalité de la ligne entière est le repère — pas la présence du mot quelque part : « First aid » se
 * lit aussi dans « In case of a work accident : **First aid** room : 31394004 », et chercher le titre
 * n'importe où faisait démarrer la rubrique des secours sur la ligne des numéros.
 */
const lineKey = (t: string) =>
  String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * La page, découpée en rubriques.
 *
 * @param lang la langue du tirage — les bandeaux sont cherchés sous le titre que LA PAGE imprime, avec
 * le titre de l'autre langue en repli : un classeur construit à partir d'une page tirée dans l'autre
 * langue se découpe encore, au lieu de sortir six rubriques vides.
 */
export function splitFdsPage(text: string, lang: "fr" | "en" = "fr"): {
  head: string; foot: string; bands: Partial<Record<FdsSectionKey, string>>;
} {
  const lines = String(text ?? "").split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter((l) => l.length > 0);
  const keys = lines.map(lineKey);
  const order: ("fr" | "en")[] = lang === "en" ? ["en", "fr"] : ["fr", "en"];
  const titleOf = (b: { fr: string; en: string }, l: "fr" | "en") => lineKey(l === "en" ? b.en : b.fr);
  // sept bandeaux portés, six rubriques découpées : « Emergency numbers » borne la rubrique dispersion
  // sans devenir une ligne du classeur (les numéros ne se recopient pas — SEC-28)
  const hits = BANDS.map((bd) => ({
    key: bd.key, rubrique: bd.rubrique,
    at: order.flatMap((l) => {
      const k = titleOf(bd, l);
      return keys.map((kk, i) => (kk === k ? i : -1)).filter((i) => i >= 0);
    }),
  }));
  const at: { key: FdsSectionKey | "urgence"; rubrique: boolean; i: number }[] = [];
  let cursor = 0;
  for (const t of hits) {
    const i = t.at.filter((x) => x >= cursor).sort((x, y) => x - y)[0];
    if (i === undefined) continue;
    at.push({ key: t.key, rubrique: t.rubrique, i });
    cursor = i + 1;
  }
  const bands: Partial<Record<FdsSectionKey, string>> = {};
  // le pied de page (confidentialité, crédit, date) n'est pas une rubrique : sinon la dernière rubrique
  // change de texte selon la langue d'impression et la comparaison des deux formats n'a plus de sens
  const footAt = lines.findIndex((l) => /leoni hsee platform|\[confidential\]/i.test(l));
  if (at.length >= 2) {
    for (let k = 0; k < at.length; k++) {
      if (!at[k].rubrique) continue;
      const next = k + 1 < at.length ? at[k + 1].i : lines.length;
      const stop = footAt > at[k].i ? Math.min(next, footAt) : next;
      bands[at[k].key as FdsSectionKey] = lines.slice(at[k].i + 1, stop).join(" ").replace(/^\s*:\s*/, "").trim();
    }
    return {
      head: lines.slice(0, at[0].i).join(" "),
      bands,
      foot: footAt >= 0 ? lines.slice(footAt).join(" ") : lines.slice(at[at.length - 1].i + 1).join(" "),
    };
  }
  // repli : si aucune ligne ne porte un titre seul (mise en page changée, titre collé à un contenu),
  // on découpe à la recherche de sous-chaîne — moins fin, mais le classeur ne se remplit pas de vides
  const flat = lines.join(" ");
  const up = flat.toUpperCase();
  const found = BANDS.map((bd) => {
    for (const l of order) {
      const title = l === "en" ? bd.en : bd.fr;
      const i = up.indexOf(title.toUpperCase());
      if (i >= 0) return { key: bd.key, rubrique: bd.rubrique, title, i };
    }
    return null;
  }).filter((x): x is { key: FdsSectionKey | "urgence"; rubrique: boolean; title: string; i: number } => !!x)
    .sort((x, y) => x.i - y.i);
  for (let k = 0; k < found.length; k++) {
    if (!found[k].rubrique) continue;
    const start = found[k].i + found[k].title.length;
    const stop = k + 1 < found.length ? found[k + 1].i : flat.length;
    bands[found[k].key as FdsSectionKey] = flat.slice(start, stop).replace(/^\s*:\s*/, "").trim();
  }
  const first = found.length ? found[0].i : flat.length;
  const last = found.length ? found[found.length - 1].i + found[found.length - 1].title.length : 0;
  return { head: flat.slice(0, first).trim(), bands, foot: flat.slice(last).trim() };
}

export interface FdsWorkbookInput {
  chem: any;
  lang?: "fr" | "en";
  override?: FdsOverride | null;
}

/**
 * Le classeur. Il rend aussi les octets de la page : un appelant qui veut les deux formats n'a pas à
 * générer deux fois, et les deux fichiers sortent donc exactement du même état de la base.
 */
export async function buildFdsWorkbook(input: FdsWorkbookInput): Promise<{
  buffer: Buffer; pdf: Uint8Array; sheets: { name: string; rows: number }[];
  rubriques: { key: FdsSectionKey; fr: string; en: string; texte: string; corrigee: boolean }[];
}> {
  const lang = input.lang === "en" ? "en" : "fr";
  const ovr = input.override ?? { sections: {} };
  const touched = fdsOverrideTouched(ovr);
  const en = lang === "en";

  const built = await buildFdsSimplified(input.chem, { lang, override: input.override ?? undefined });
  // pdf.js reprend le tampon à son compte (transfert) : la page est donc copiée AVANT la lecture, sinon
  // l'appelant qui veut renvoyer les deux formats ne reçoit qu'un PDF de zéro octet
  const pdf = Uint8Array.from(built);
  const doc0 = await getDocumentProxy(built as any);
  const r: any = await extractText(doc0 as any, { mergePages: true });
  const pageText = String(Array.isArray(r?.text) ? r.text.join("\n") : r?.text ?? "");
  const { head, bands, foot } = splitFdsPage(pageText, lang);

  const wb = new ExcelJS.Workbook();
  wb.creator = "LEONI HSEE Platform";
  wb.title = `FDS simplifiée — ${input.chem?.ref ?? ""}`;
  wb.description = en
    ? "Text companion of the printed one-page simplified SDS — same content, read back from the page."
    : "Relecture texte de la FDS simplifiée imprimée — même contenu, relu sur la page.";

  const ws = wb.addWorksheet(en ? "1. Simplified SDS" : "1. FDS simplifiée");
  ws.columns = [
    { header: en ? "Section" : "Rubrique", key: "a", width: 34 },
    { header: en ? "As printed on the A4" : "Tel qu'imprimé sur l’A4", key: "b", width: 108 },
    { header: en ? "Source" : "Origine", key: "c", width: 26 },
  ];
  const title = (row: number, text: string, size = 13) => {
    ws.mergeCells(`A${row}:C${row}`);
    const c = ws.getCell(`A${row}`);
    c.value = text;
    c.font = { bold: true, size, color: { argb: size > 12 ? BRAND : INK } };
    c.alignment = { wrapText: true, vertical: "middle" };
  };
  title(1, `LEONI · ${en ? "Simplified SDS" : "FDS SIMPLIFIÉE"} — ${String(input.chem?.ref ?? "")} ${input.chem?.name_fr || input.chem?.name_en || ""}`.trim());
  ws.getRow(1).height = 30;
  ws.getCell("A1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
  title(2, `${en ? "HSEE service" : "Service HSEE"}${input.chem?.site_code ? ` · ${input.chem.site_code}` : ""} · ${head.slice(0, 220) || (en ? "generated page" : "page générée")}`, 9);
  ws.getRow(2).height = 26;

  let r0 = 4;
  const headRow = ws.getRow(r0++);
  headRow.values = [en ? "Section" : "Rubrique", en ? "As printed on the A4" : "Tel qu’imprimé sur l’A4", en ? "Source" : "Origine"];
  headRow.eachCell(c => {
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BRAND } };
    c.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    c.alignment = { vertical: "middle" };
  });

  const touchedLabels = touched.map(k => FDS_SECTIONS.find(s => s.key === k)?.fr ?? k);
  for (const s of RUBRICS) {
    const label = en ? s.en : s.fr;
    const texte = bands[s.key] ?? (en ? "(not printed on this page)" : "(non imprimé sur la page)");
    const fixed = touched.includes(s.key);
    const row = ws.getRow(r0++);
    row.values = [label, texte, fixed
      ? (en ? `HSEE correction — ${ovr.by ?? "agent"} · ${String(ovr.at ?? "").slice(0, 10)}` : `correction HSEE — ${ovr.by ?? "agent"} · ${String(ovr.at ?? "").slice(0, 10)}`)
      : (en ? "supplier SDS, read at printing" : "FDS du fournisseur, relue à l’impression")];
    row.height = Math.min(120, 15 + Math.ceil(texte.length / 100) * 13);
    row.eachCell(c => { c.alignment = { wrapText: true, vertical: "top" }; c.font = { size: 10, color: { argb: INK } }; });
    row.getCell(1).font = { bold: true, size: 10, color: { argb: INK } };
    if (fixed) row.eachCell(c => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: AMBER } }; });
  }

  // ce que le texte ne porte pas : les losanges et les pictogrammes. Le classeur les nomme, il ne les
  // redessine pas — un pictogramme recopié à la main dans un tableur est déjà une erreur.
  let icons: string[] = [];
  try { icons = JSON.parse(String(input.chem?.pictograms ?? "[]")); } catch { icons = []; }
  const info: [string, string][] = [
    [en ? "GHS pictograms (on the page)" : "Pictogrammes GHS (sur la page)", icons.length ? icons.join(" · ") : (en ? "none declared" : "aucun déclaré")],
    [en ? "Signal word" : "Mention d’avertissement", String(input.chem?.signal_word ?? input.chem?.gh_signal ?? "") || "—"],
    [en ? "Hazard statements" : "Mentions de danger", String(input.chem?.h_statements ?? "").replace(/[[\]"]/g, "") || "—"],
    [en ? "Precautionary statements" : "Conseils de prudence", String(input.chem?.p_statements ?? "").replace(/[[\]"]/g, "") || "—"],
    [en ? "Sections corrected for display" : "Rubriques corrigées pour l’affichage", touchedLabels.length ? touchedLabels.join(", ") : (en ? "none" : "aucune")],
    [en ? "Page footer" : "Pied de la page", foot.slice(-240) || "—"],
  ];
  r0++;
  title(r0++, en ? "What the page carries besides text" : "Ce que la page porte en plus du texte", 10);
  for (const [k, v] of info) {
    const row = ws.getRow(r0++);
    row.values = [k, v, ""];
    row.height = Math.min(60, 14 + Math.ceil(String(v).length / 100) * 13);
    row.eachCell(c => { c.alignment = { wrapText: true, vertical: "top" }; c.font = { size: 9.5, color: { argb: MUTED } }; });
    row.getCell(1).font = { bold: true, size: 9.5, color: { argb: INK } };
  }
  r0++;
  title(r0++, en
    ? "This workbook is read back from the printed page — it is not a second entry. Editing happens on the product sheet; printing stays the reference. The supplier SDS remains the source."
    : "Ce classeur est relu sur la page imprimée : ce n’est pas une seconde saisie. On corrige sur la fiche du produit, l’impression reste la référence, et la FDS complète du fournisseur reste la source.", 9);
  ws.getRow(r0 - 1).height = 30;
  ws.views = [{ state: "frozen", ySplit: 4 }];

  const buffer = Buffer.from(await wb.xlsx.writeBuffer());
  return {
    buffer, pdf,
    sheets: [{ name: ws.name, rows: r0 - 1 }],
    rubriques: RUBRICS.map(s => ({
      key: s.key, fr: s.fr, en: s.en, texte: bands[s.key] ?? "", corrigee: touched.includes(s.key),
    })),
  };
}
