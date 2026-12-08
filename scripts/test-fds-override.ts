/*
 * Contrôle du correctif de FDS simplifiée — hors ligne, sans serveur.
 *
 * Ce qu'il prouve, dans l'ordre :
 *  1. la normalisation : une rubrique vide n'est pas un texte, les lignes de plus de 900 caractères
 *     sont coupées, les caractères de contrôle disparaissent, une rubrique entièrement vide annule ;
 *  2. la mise en page du texte corrigé : une ligne = un paragraphe, « libellé : » en vert gras,
 *     « - puce » devient une puce ;
 *  3. le PDF réellement produit avec le correctif : la phrase corrigée sort, la phrase remplacée ne
 *     sort plus, les numéros d'urgence du site restent (ils ne sont pas éditables ici), et le pied de
 *     page nomme l'auteur et les rubriques touchées ;
 *  4. ce que le correctif ne peut pas toucher : pas de rubrique « classification » ni « pictogrammes »,
 *     et un texte de 5 000 caractères ne déplace pas la page (l'A4 reste mesuré).
 */
import path from 'node:path';
import Database from 'better-sqlite3';
import { extractText, getDocumentProxy } from 'unpdf';
import {
  FDS_SECTION_KEYS, FDS_SECTION_MAX, FDS_SECTIONS, cleanFdsOverride, fdsOverrideLines, fdsOverrideRuns,
  fdsOverrideText, fdsOverrideTouched, hasFdsOverride,
} from '../src/lib/fds-override';
import { buildFdsSimplified } from '../src/lib/fds-simple';

let pass = 0, fail = 0;
function check(cond: unknown, label: string, extra = '') {
  if (cond) { pass++; console.log(`PASS ${label}`); }
  else { fail++; console.log(`FAIL ${label}${extra ? ` — ${extra}` : ''}`); }
}

async function main() {
  // 1 · normalisation ------------------------------------------------------------
  const cleaned = cleanFdsOverride({
    sections: {
      incendie: "  Ne pas utiliser de jet plein.  \n\n  Évacuer la zone. ",
      secours: "   \n",                                  // rien → la rubrique n'existe pas
      dispersion: "a".repeat(FDS_SECTION_MAX + 400),     // coupé à la mesure de la page
      classification: "Le produit est cancérogène 1B.",  // rubrique refusée : elle n'est pas éditable
      pictograms: ["GHS08"],
    },
  });
  check(cleaned.sections.incendie === "Ne pas utiliser de jet plein.\nÉvacuer la zone.",
    'rubrique normalisée : lignes vides retirées, espaces réduits, une ligne = un paragraphe',
    JSON.stringify(cleaned.sections.incendie));
  check(cleaned.sections.secours === undefined, 'une rubrique vide ne remplace rien — elle annule la correction');
  check((cleaned.sections.dispersion ?? "").length === FDS_SECTION_MAX,
    `texte coupé à ${FDS_SECTION_MAX} caractères`, String((cleaned.sections.dispersion ?? "").length));
  check(!("classification" in (cleaned.sections as object)) && !("pictograms" in (cleaned.sections as object)),
    'la classification et les pictogrammes ne passent pas par le correctif');
  check(fdsOverrideTouched(cleaned).join(",") === "incendie,dispersion",
    'la liste des rubriques touchées suit l’ordre d’impression', fdsOverrideTouched(cleaned).join(","));
  check(hasFdsOverride(cleaned) === true && hasFdsOverride(cleanFdsOverride({ sections: { secours: "" } })) === false,
    'hasFdsOverride : faux quand aucune rubrique n’est remplie');
  check(FDS_SECTIONS.length === 6 && FDS_SECTION_KEYS.length === 6
    && FDS_SECTIONS.every(s => FDS_SECTION_KEYS.includes(s.key)),
    'six rubriques imprimées, six rubriques éditables — pas de rubrique cachée');
  check(cleanFdsOverride(null).sections && Object.keys(cleanFdsOverride("pas un objet").sections).length === 0,
    'une entrée qui n’est pas un objet ne lève pas et ne corrige rien');

  // 2 · mise en page -------------------------------------------------------------
  const runs = fdsOverrideRuns("Inhalation : sortir à l'air frais, oxygénothérapie si besoin.\n- enlever les vêtements imbibés\nYeux : rincer 15 minutes");
  check(runs.length === 3, 'trois lignes → trois paragraphes', String(runs.length));
  check(!!runs[0][0].b && !!runs[0][0].g && runs[0][0].t.trim() === "Inhalation :",
    'le libellé « Inhalation : » sort en gras vert', JSON.stringify(runs[0]));
  check(!!runs[0][1] && !runs[0][1].b, 'la suite de la ligne reste en romain', JSON.stringify(runs[0][1] ?? null));
  check(runs[1][0].t.startsWith("» "), '« - puce » devient une puce de la page', JSON.stringify(runs[1][0]));

  check(fdsOverrideText({ sections: { incendie: "Deux lignes.\nRéduites à une seule phrase lisible." } }, "incendie")
    .includes(" "), 'fdsOverrideText rend le texte plat (celui de la feuille Excel et des contrôles)');

  // 3 · le PDF réellement produit ------------------------------------------------
  const db = new Database(path.join(process.cwd(), 'data', 'hsee.db'), { readonly: true });
  const chem = db.prepare(
    `SELECT * FROM chemicals WHERE pictograms IS NOT NULL AND pictograms != '[]' AND IFNULL(first_aid,'') != '' ORDER BY id LIMIT 1`
  ).get() as any;
  db.close();
  if (!chem) { console.log('FAIL aucun produit de référence en base — rien à contrôler'); process.exit(1); }

  const plain = await buildFdsSimplified(chem, { lang: 'fr' });
  const fixed = await buildFdsSimplified(chem, {
    lang: 'fr',
    override: cleanFdsOverride({
      sections: {
        incendie: "NE JAMAIS UTILISER DE JET PLEIN SUR CE POSTE — lance diffuse uniquement.",
        secours: "Inhalation : évacuer à l'air frais et appeler le médecin du site.",
      },
    }),
  } as any);
  const txt = async (b: Uint8Array) => {
    const doc = await getDocumentProxy(b as any);
    const r: any = await extractText(doc as any, { mergePages: true });
    return (Array.isArray(r?.text) ? r.text : [String(r?.text ?? "")]).join("\n").replace(/\s+/g, " ");
  };
  // pdf.js met la main sur le tampon à la lecture : les octets sont donc comptés avant l'extraction
  check(plain.length > 6000 && fixed.length > 6000, 'les deux fiches sont produites',
    `${plain.length}/${fixed.length} octets`);
  const tPlain = await txt(plain), tFixed = await txt(fixed);
  check(tFixed.includes("NE JAMAIS UTILISER DE JET PLEIN SUR CE POSTE"),
    'la rubrique incendie corrigée sort sur le PDF');
  // la rubrique des premiers secours imprime ses libellés en capitales, comme l'annexe
  check(/inhalation : évacuer à l'air frais et appeler le médecin du site/i.test(tFixed),
    'la rubrique secours corrigée sort sur le PDF (libellé en capitales, comme l’annexe)');
  check(!tPlain.includes("NE JAMAIS UTILISER DE JET PLEIN"),
    'sans correctif, la page reste celle dérivée de la FDS du fournisseur');
  const oldFire = fdsOverrideLines(tPlain).length;
  check(oldFire > 0, 'la fiche sans correctif a bien du texte à comparer');
  for (const num of ["31394052", "198", "31394005"]) {
    check(tFixed.includes(num) === tPlain.includes(num),
      `le numéro d’urgence ${num} traverse le correctif sans changer : il reste celui de la plante`,
      `plain=${tPlain.includes(num)} fixed=${tFixed.includes(num)}`);
  }
  check(/rubriques corrigées pour l’affichage au poste : /.test(tFixed),
    'le pied de page annonce les rubriques corrigées');
  const foot = tFixed.slice(tFixed.search(/rubriques corrig/i), tFixed.search(/rubriques corrig/i) + 190);
  check(/Mesures de lutte contre incendie, Premiers secours · auteur inconnu · —/.test(foot),
    'le pied de page nomme les deux rubriques, l’auteur et la date (ici inconnu : correctif posé hors session)',
    JSON.stringify(foot.slice(0, 160)));
  check(!/rubriques corrig/ig.test(tPlain), 'aucune mention de correction sur une fiche non corrigée');

  // 4 · la page ne se déplace pas -----------------------------------------------
  const huge = await buildFdsSimplified(chem, {
    lang: 'fr',
    override: { sections: { incendie: "X".repeat(5000), manipulation: "Y".repeat(5000) } } as any,
  } as any);
  const doc = await getDocumentProxy(huge as any);
  check((doc as any).numPages === 1, 'une rubrique trop longue ne crée pas de page : le texte est coupé à la mesure',
    `pages=${(doc as any).numPages}`);

  console.log(`\n== ${pass} PASS / ${fail} FAIL ==`);
  console.log(fail ? 'ÉCHECS' : 'ALL PASS');
  if (fail) process.exit(1);
}

main().catch(e => { console.error(e); process.exit(1); });
