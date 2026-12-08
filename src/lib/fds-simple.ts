/*
 * FDS simplifiée — one-page simplified French safety data sheet generator.
 * Layout mirrors the LEONI "New template FDS Simplifiée .pdf": blue bands,
 * icon column, green accents, emergency numbers, [Confidential] footer.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { H_STATEMENTS, PPE_ITEMS } from './i18n';
import { emergencyFor } from './site-settings';
import { EMERGENCY_SITUATIONS, emergencyBySite } from './emergency';
import { GHS_ART } from './ghs-pictograms';
import { PPE_SIGNS, PPE_SIGN_LABELS } from './iso-7010';
import { signsForPpe, ppeSignForItem } from './ppe-signs';
import { FDS_SECTIONS, fdsOverrideLines, fdsOverrideRuns, fdsOverrideText, fdsOverrideTouched, type FdsSectionKey, type FdsOverride } from './fds-override';
import { isFrenchProse } from './sds-headings';


type Color = ReturnType<typeof rgb>;

const BLUE = rgb(0.18, 0.46, 0.72);
const BLUE_LINE = rgb(0.62, 0.73, 0.85);
const GREEN = rgb(0.0, 0.62, 0.28);
const ORANGE = rgb(0.93, 0.49, 0.19);
const RED = rgb(0.82, 0.01, 0.11);
const BLACK = rgb(0.07, 0.07, 0.07);
const WHITE = rgb(1, 1, 1);
const GRAY = rgb(0.45, 0.47, 0.5);

/**
 * Emergency numbers — per-site (`site_settings`), defaulting to the LEONI template values.
 *
 * The same four numbers, in the same order, as the machine sheet posted at the workstation: one source
 * (`emergencyFor`), one list of situations (`EMERGENCY_SITUATIONS`), one label table (`emergency.ts`).
 * `lang` only picks the words around the digits — an English reader gets "In case of fire", never a
 * second copy of the numbers that could drift away from the French sheet.
 */
function emergencyLines(site: string, lang: 'fr' | 'en' = 'fr') {
  const em = emergencyBySite(emergencyFor(site), lang);
  const key = lang === 'en' ? 'en' : 'fr';
  return EMERGENCY_SITUATIONS.map(sit => {
    const runs: { t: string; g?: boolean }[] = [{ t: `${(sit as any)[key] ?? sit.fr} : ` }];
    sit.keys.forEach((k, i) => {
      if (i) runs.push({ t: ' / ' });
      runs.push({ t: `${em[k as keyof typeof em].label} : ` }, { t: em[k as keyof typeof em].value, g: true });
    });
    return runs;
  });
}

const DEFAULT_BULLETS = [
  "Éviter le rejet du produit dans l'environnement.",
  "Ne pas manger, ni boire ni fumer durant l'utilisation.",
  "Ne pas inhaler les éventuels poussières, les particules et les pulvérisations lors de l'utilisation de cette préparation.",
  "Éviter tout contact avec la peau, les yeux et les vêtements.",
  "À conserver exclusivement dans le récipient d'origine.",
  "Tenir éloigné de toute source de chaleur, d'étincelle ou de flamme ouverte.",
];

const SIGN_CAP_FR: Record<string, string> = {
  general: 'EPI obligatoire', read_notice: 'Notice', ears: 'Auditif', eyes: 'Lunettes', feet: 'Chaussures',
  hands: 'Gants', clothing: 'Vêtements', wash_hands: 'Lavage mains', handrail: 'Main courante',
  face_shield: 'Écran facial', head: 'Casque', hivis: 'Visibilité', mask: 'Demi-masque',
  respiratory: 'Respiratoire', harness: 'Harnais', welding: 'Soudure', apron: 'Tablier', walkway: 'Cheminement',
};

const FALLBACK_FIRE = "Utiliser un agent extincteur approprié (poudre sèche, CO2, mousse) pour étouffer l'incendie avoisinant. ARI ; éloigner les bouteilles de la zone de feu.";
const FALLBACK_SPILL = "Éviter que le produit ne soit déversé dans les canalisations ni dans les eaux courantes. Arrêter la fuite si cela ne présente aucun risque, absorber avec un matériau sec inerte et placer dans un conteneur à déchets approprié. Élimination par une entreprise autorisée.";

/* ------------------------------------------------------------- pictograms */
/* Official UN GHS artwork (UNECE originals) — shared with the web UI. */

const PAINT: Record<string, Color> = { white: rgb(1, 1, 1), red: rgb(1, 0, 0), black: rgb(0, 0, 0) };

/** ISO 7010 mandatory-action sign (EPI obligation), vector — same artwork as the web UI. */
const SIGN_PAINT: Record<string, Color> = { blue: rgb(0, 0.325, 0.529), white: rgb(1, 1, 1) };

function drawSign(page: PDFPage, key: string, x: number, y: number, size: number) {
  const art = (PPE_SIGNS as Record<string, { vb: number; pieces: { d: string; fill: 'blue' | 'white' }[] } | undefined>)[key];
  if (!art) return;
  const base = size / art.vb;
  for (const p of art.pieces) page.drawSvgPath(p.d, { x, y, scale: base, color: SIGN_PAINT[p.fill] });
}

function drawPictogram(page: PDFPage, name: string, x: number, y: number, size: number) {
  const art = (GHS_ART as Record<string, { vb: number; pieces: { d: string; fill?: 'white' | 'red' | 'black'; stroke?: 'black'; sw?: number; k?: number }[] } | undefined>)[name];
  if (!art) return;
  const base = size / art.vb;
  for (const p of art.pieces) {
    page.drawSvgPath(p.d, {
      x, y, scale: base * (p.k ?? 1),
      color: p.fill ? PAINT[p.fill] : undefined,
      borderColor: p.stroke ? PAINT[p.stroke] : undefined,
      borderWidth: p.stroke ? p.sw : 0,
    });
  }
}

/* ---------------------------------------------------------------- helpers */

/** Keep text encodable by StandardFonts (WinAnsi). */
function san(s: string): string {
  const map: Record<string, string> = { '≥': '>=', '≤': '<=', '➢': '»', '→': '->', '⇒': '=>', '⚠': '!', '⚠️': '!', '﻿': '' };
  let out = '';
  for (const ch of String(s ?? '')) {
    if (map[ch] !== undefined) { out += map[ch]; continue; }
    const cp = ch.codePointAt(0)!;
    const ok =
      cp < 128 ||
      (cp >= 0xa0 && cp <= 0xff) ||
      [0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2026, 0x2022, 0x20ac, 0x2122].includes(cp);
    out += ok ? ch : '';
  }
  return out;
}

type Runs = { t: string; b?: boolean; g?: boolean }[];

function wrapRuns(runs: Runs, fontR: PDFFont, fontB: PDFFont, size: number, width: number): Runs[] {
  const lines: Runs[] = [];
  let cur: Runs = [];
  let curW = 0;
  const wordRun = (word: string, r: Runs[number]) => {
    const f = r.b ? fontB : fontR;
    const w = f.widthOfTextAtSize(word, size);
    if (curW + w > width && cur.length) { lines.push(cur); cur = []; curW = 0; }
    const last = cur[cur.length - 1];
    if (last && !!last.b === !!r.b && !!last.g === !!r.g) { last.t += (cur.length || lines.length ? ' ' : '') + word; }
    else cur.push({ ...r, t: word });
    curW += (curW ? size * 0.28 : 0) + w;
  };
  for (const r of runs) {
    const words = san(r.t).split(/\s+/).filter(Boolean);
    for (const w of words) wordRun(w, r);
    // preserve explicit breaks between runs of different style at start of line
  }
  if (cur.length) lines.push(cur);
  return lines.length ? lines : [[]];
}

function drawRunsLine(page: PDFPage, line: Runs, x: number, y: number, size: number, fontR: PDFFont, fontB: PDFFont, color: Color, green?: Color) {
  let cx = x;
  for (let i = 0; i < line.length; i++) {
    const r = line[i];
    const f = r.b ? fontB : fontR;
    page.drawText(r.t, { x: cx, y, size, font: f, color: r.g && green ? green : color });
    cx += f.widthOfTextAtSize(r.t, size);
    const nxt = line[i + 1];
    if (nxt && !/\s$/.test(r.t) && !/^\s/.test(nxt.t)) cx += size * 0.25;
  }
}

function drawParagraph(
  page: PDFPage, runs: Runs, x: number, y: number, size: number, width: number,
  maxLines: number, lh: number, fontR: PDFFont, fontB: PDFFont, color: Color
): number {
  let lines = wrapRuns(runs, fontR, fontB, size, width);
  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines);
    const last = lines[lines.length - 1];
    if (last.length) last[last.length - 1] = { ...last[last.length - 1], t: last[last.length - 1].t.replace(/\.*$/, '') + '…' };
  }
  for (const ln of lines) { drawRunsLine(page, ln, x, y, size, fontR, fontB, color, GREEN); y -= lh; }
  return y;
}

function bulletParagraph(
  page: PDFPage, items: string[], x: number, y: number, size: number, width: number,
  maxLines: number, lh: number, fontR: PDFFont, fontB: PDFFont, color: Color
): number {
  let budget = maxLines;
  for (const item of items) {
    if (budget <= 0) break;
    const lines = wrapRuns([{ t: item }], fontR, fontB, size, width - 10);
    const use = Math.min(lines.length, budget);
    for (let i = 0; i < use; i++) {
      const prefix = i === 0 ? '• ' : '  ';
      page.drawText(prefix, { x, y, size, font: fontB, color });
      drawRunsLine(page, lines[i], x + 10, y, size, fontR, fontB, color, GREEN);
      y -= lh;
      budget--;
    }
  }
  return y;
}

/**
 * Les six bandeaux de la page, avec le titre **réellement imprimé**. Le classeur (`fds-xlsx.ts`) se
 * découpe sur cette même table : un libellé changé ici change la borne de découpage, et les deux
 * formats restent donc calés l'un sur l'autre — en français comme en anglais. Le titre de la bande
 * « dispersion » est plus long que le nom de la rubrique dans l'éditeur (`FDS_SECTIONS`) : c'est
 * voulu, l'éditeur nomme la saisie, la page reprend la légende de l'annexe.
 */
/**
 * L'ordre d'impression complet. `urgence` borne la rubrique « dispersion » sans être une rubrique :
 * ses quatre lignes sont les numéros de la plante, lus à l'impression dans `site_settings`, et le
 * classeur ne les recopie pas dans une cellule — une seconde liste de contacts à mettre à jour, c'est
 * précisément ce que SEC-28 interdit.
 */
export interface FdsBand { key: FdsSectionKey | 'urgence'; rubrique: boolean; fr: string; en: string }
/** Une bande qui est une rubrique — les six que l'éditeur corrige et que le classeur aligne. */
export interface FdsRubricBand extends FdsBand { key: FdsSectionKey; rubrique: true }

export const FDS_BANDS: FdsBand[] = [
  { key: 'identification', rubrique: true, fr: 'Identification des dangers', en: 'Hazard identification' },
  { key: 'manipulation', rubrique: true, fr: 'Manipulation et stockage', en: 'Handling and storage' },
  { key: 'protection', rubrique: true, fr: 'Mesures de protection', en: 'Protective measures' },
  { key: 'incendie', rubrique: true, fr: 'Mesures de lutte contre incendie', en: 'Firefighting measures' },
  { key: 'dispersion', rubrique: true, fr: 'Mesures à prendre en cas de dispersion accidentelle', en: 'Measures in case of accidental release' },
  { key: 'urgence', rubrique: false, fr: 'Numéros importants', en: 'Emergency numbers' },
  { key: 'secours', rubrique: true, fr: 'Premiers secours', en: 'First aid' },
];

/** Les six rubriques, dans l'ordre d'impression. */
export const FDS_RUBRICS: FdsRubricBand[] = FDS_BANDS.filter((b): b is FdsRubricBand => b.rubrique);

/** Le titre imprimé d'une bande, dans la langue du tirage. */
export function bandTitle(lang: 'fr' | 'en', key: FdsSectionKey | 'urgence'): string {
  const b = FDS_BANDS.find((x) => x.key === key);
  return (lang === 'en' ? b?.en : b?.fr) ?? String(key);
}

function band(page: PDFPage, label: string, x: number, y: number, w: number, font: PDFFont, h = 14.5) {
  page.drawRectangle({ x, y: y - h, width: w, height: h, color: BLUE });
  const tw = font.widthOfTextAtSize(san(label), 9.5);
  page.drawText(san(label), { x: x + (w - tw) / 2, y: y - h + 4.2, size: 9.5, font, color: WHITE });
  return y - h;
}

async function drawIcon(doc: PDFDocument, page: PDFPage, name: string, cx: number, cy: number, maxW: number, maxH: number) {
  let png: Buffer;
  try { png = fs.readFileSync(path.join(process.cwd(), 'data', 'fds-icons', `${name}.png`)); } catch { return; }
  const img = await doc.embedPng(png);
  const k = Math.min(maxW / img.width, maxH / img.height);
  const w = img.width * k, h = img.height * k;
  page.drawImage(img, { x: cx - w / 2, y: cy - h / 2, width: w, height: h });
}

export const STATE_FR: Record<string, string> = {
  liquid: 'liquide', 'liquefied gas': 'gaz liquéfié', liquefied: 'gaz liquéfié', gas: 'gaz', gaseous: 'gaz',
  solid: 'solide', aerosol: 'aérosol', powder: 'poudre', granules: 'granulés', granulate: 'granulés',
  paste: 'pâte', gel: 'gel', vapour: 'vapeur', vapor: 'vapeur', dust: 'poussière', pellets: 'billes',
  'viscous liquid': 'liquide visqueux', 'oily liquid': 'liquide huileux', emulsion: 'émulsion',
  dispersion: 'dispersion', solution: 'solution', suspension: 'suspension', cream: 'crème', wax: 'cire',
  flakes: 'flocons', fibres: 'fibres', 'volatile liquid': 'liquide volatil', gaz: 'gaz', solide: 'solide',
};

/** Odour words as suppliers write them, in French as the FDS simplifiée prints them. */
/**
 * Ce qui décrit l'« état » et non la couleur : ces mots sont ôtés de la case couleur de la fiche,
 * dans les deux langues, parce que le registre ne tient qu'une ligne « aspect » pour les deux.
 */
export const PHYS_STATE_WORDS = /\b(?:liquid|solid|gas|gaseous|aerosol|spray|powder|granules?|pellets?|flakes?|paste|pasteux|pasty|viscous|visqueux|liquefied|solution|dispersion|en (?:solution|dispersion)|à l'état [a-zéè]+|liquide|solide|gaz(?:eux)?|aérosol|poudre|granul[ée]s?|pellets?|flakes?|prills?|as supplied|au moment de la livraison)\b/gi;

export const ODOR_FR: Record<string, string> = {
  characteristic: 'caractéristique', 'typical odor': 'typique', typical: 'typique', odourless: 'sans odeur',
  odorless: 'sans odeur', 'no odour': 'sans odeur', 'none reported': 'non renseignée', none: 'absente',
  mild: 'légère', slight: 'légère', strong: 'forte', pungent: 'piquante', irritating: 'irritante',
  'solvent-like': 'de solvant', solvent: 'de solvant', amine: 'aminée', 'amine-like': 'aminée',
  petroleum: 'pétrolée', hydrocarbon: 'd’hydrocarbure', 'petroleum-like': 'pétrolée', Ethanol: 'éthylique',
  alcoholic: 'alcoolo-éthylique', aromatic: 'aromatique', sweet: 'sucrée', acrid: 'âcre', acetic: 'acétique',
  'faint odor': 'à peine perceptible', faint: 'à peine perceptible', 'pungent odor': 'piquante',
  // une FDS française écrit la valeur en français : elle traverse le dictionnaire au lieu de tomber
  // à « — », qui ferait croire à une case non renseignée
  inodore: 'inodore', 'sans odeur': 'sans odeur',
  forte: 'forte', faible: 'faible', légère: 'légère', petrolee: 'pétrolée', 'pétrolée': 'pétrolée',
  essence: 'd’essence', solvant: 'de solvant', acre: 'âcre', âcre: 'âcre', piquante: 'piquante',
  irritante: 'irritante', aromatique: 'aromatique', sucree: 'sucrée', sucrée: 'sucrée',
  aminee: 'aminée', aminée: 'aminée', typique: 'typique', 'à peine perceptible': 'à peine perceptible',
};

export const COLOUR_FR: Record<string, string> = {
  colourless: 'incolore', colorless: 'incolore', incolore: 'incolore', white: 'blanc', yellow: 'jaune',
  'pale yellow': 'jaune pâle', amber: 'ambre', brown: 'brun', black: 'noir', red: 'rouge', blue: 'bleu',
  green: 'vert', grey: 'gris', gray: 'gris', beige: 'beige', 'light yellow': 'jaune clair',
  'dark brown': 'brun foncé', 'milky': 'lait', transparent: 'transparent', opaque: 'opaque',
  // idem : les couleurs françaises ne sont pas des valeurs inconnues
  brun: 'brun', ambre: 'ambré', noire: 'noir', noir: 'noir', blanche: 'blanc', blanc: 'blanc',
  grise: 'gris', gris: 'gris', jaune: 'jaune', rouge: 'rouge', verte: 'vert', vert: 'vert',
  bleue: 'bleu', bleu: 'bleu', ambrée: 'ambré', ambré: 'ambré', orangée: 'orangé', orangé: 'orangé',
  violette: 'violet', violet: 'violet', pâle: 'pâle', foncée: 'foncé', foncé: 'foncé',
  claire: 'clair', clair: 'clair', laiteuse: 'laiteux', laiteux: 'laiteux', verdâtre: 'verdâtre',
  rougeâtre: 'rougeâtre', jaunâtre: 'jaunâtre', bleuté: 'bleuté', rosé: 'rosé', doré: 'doré',
  argenté: 'argenté', cuivré: 'cuivré', nacré: 'nacré', ivoire: 'ivoire', 'brun à noir': 'brun à noir',
  'jaune pâle': 'jaune pâle', 'vert pâle': 'vert pâle', 'bleu clair': 'bleu clair', 'ambre foncé': 'ambre foncé',
};

/**
 * Is this prose French? Cheap function-word test — deliberately biased towards
 * false negatives: a block we are not sure about is dropped and the section falls back
 * to the French wording this module authors, so the printed sheet stays monolingual.
 */
/**
 * The sheet is French; an English SDS must not leak into it. Cleaning removes the
 * furniture an import drags along (page footers, regulation banners, section numbers),
 * then the block is kept only if it really is French — otherwise the renderer falls
 * back to its own French wording and the translate route fills the field properly.
 */
export function frBlock(raw: string): string {
  let t = san(String(raw ?? ''))
    .replace(/\bPage:?\s*\d+\s*[\/]\s*\d+/gi, ' ')
    .replace(/\bSafety Data Sheet\b[^\n]*/gi, ' ')
    .replace(/\bFiche de données de sécurité\s+acc\.[^\n]*/gi, ' ')
    .replace(/\bUnited States:\s*[a-z]{2}\b/gi, ' ')
    .replace(/\bacc\. to 29 CFR[^\n]*/gi, ' ')
    .replace(/\b\d{1,2}\.\d\s+(?:[A-ZÀ-Ÿ][\wÀ-ÿ'’\-/(),.&+-]*?)(?=\s\d{1,2}\.\d\s|\s[A-ZÀ-Ÿ][a-z]+\s)/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  t = t.replace(/^\s*(?:\d{1,2}[.)]?\s*)+/, '');
  if (t.replace(/[^a-zà-ÿ]/gi, '').length < 12) return '';
  return isFrenchProse(t) ? t : '';
}

/** Value cell of the physical-properties row: translated when we know the word. */
export function valueFr(raw: string, dict: Record<string, string>, strip?: RegExp): string {
  let t = san(String(raw ?? '')).replace(/\((?:as supplied|au moment de la livraison)\)/i, '').replace(/\s+/g, ' ').trim();
  if (strip) t = t.replace(strip, '').replace(/^[,;\s]+|[,;.\s]+$/g, '').trim();
  if (!t || /^(?:—|-|n\/?a|not reported|non renseignée?)$/i.test(t)) return '—';
  const key = t.toLowerCase().replace(/\.$/, '');
  if (dict[key]) return dict[key];
  const hit = Object.keys(dict)
    .filter(k => k && new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(t))
    .sort((a, b) => b.length - a.length)[0];
  if (hit) return dict[hit];
  return isFrenchProse(t) ? t.charAt(0).toLowerCase() + t.slice(1) : '—';
}

/**
 * La valeur telle que la fiche du produit la porte — ce qui se lit sur une page anglaise. Les
 * dictionnaires `*_FR` normalisent en français ; le contenu d'une FDS reste écrit par le
 * fournisseur et n'est pas retraduit par la plateforme, seul le libellé qui le précède suit la
 * langue du tirage.
 */
export function valueRaw(raw: string, strip?: RegExp): string {
  let t = san(String(raw ?? '')).replace(/\((?:as supplied|au moment de la livraison)\)/i, '').replace(/\s+/g, ' ').trim();
  if (strip) t = t.replace(strip, '').replace(/^[,;\s]+|[,;.\s]+$/g, '').trim();
  if (!t || /^(?:—|-|n\/?a|not reported|non renseign[eé]e?)$/i.test(t)) return '—';
  return t;
}

function firstAidSegments(fr: string): Runs[] {
  const text = san(fr || '');
  if (!text) return [];
  const re = /(Yeux|Eyes|Peau|Skin|Inhalation|Ingestion|Voies respiratoires|Respiratory\s*tracts?)\s*[:：]/gi;
  const labels: { label: string; start: number; bodyStart: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) labels.push({ label: m[1].toUpperCase() + ' :', start: m.index, bodyStart: m.index + m[0].length });
  if (!labels.length) return [[{ t: text }]];
  const segs: Runs[] = [];
  if (labels[0].start > 0 && text.slice(0, labels[0].start).trim()) segs.push([{ t: text.slice(0, labels[0].start).trim() }]);
  labels.forEach((l, i) => {
    const end = i + 1 < labels.length ? labels[i + 1].start : text.length;
    const body = text.slice(l.bodyStart, end).replace(/^\s*;?\s*/, '').trim();
    segs.push([{ t: l.label + ' ' + body }]);
  });
  return segs;
}

/* ------------------------------------------------------------ main builder */

/** `lang` : 'en' pour une installation anglophone — les numéros restent ceux de la plante. */
export async function buildFdsSimplified(
  chem: any,
  opts: { lang?: 'fr' | 'en'; override?: FdsOverride } = {},
): Promise<Uint8Array> {
  const lang = opts.lang === 'en' ? 'en' : 'fr';
  // le correctif n'est jamais une seconde source : il remplace LE TEXTE d'une rubrique, et rien
  // d'autre sur la page — pictogrammes GHS, numéros d'urgence et en-tête restent dérivés de la base
  const ovr = opts.override ?? { sections: {} };
  const ovrOn = (k: FdsSectionKey) => fdsOverrideText(ovr, k).length > 0;
  const doc = await PDFDocument.create();
  doc.setTitle(`FDS simplifiée — ${chem.ref} ${chem.name_en}`);
  doc.setAuthor('LEONI HSEE Platform');
  doc.setCreator('LEONI HSEE Platform');
  const page = doc.addPage([595.28, 841.89]);
  const W = 595.28, H = 841.89;

  const T = await doc.embedFont(StandardFonts.TimesRoman);
  const TB = await doc.embedFont(StandardFonts.TimesRomanBold);
  const HB = await doc.embedFont(StandardFonts.HelveticaBold);
  const HR = await doc.embedFont(StandardFonts.Helvetica);

  const BODY = 9, LH = 10.8;
  const M = 14;                       // frame inset
  const X = M + 8;                    // content left
  const W_IN = W - 2 * X;             // content width
  const ICON_W = 88;
  const TX = X + ICON_W + 6;          // text column x
  const TW = W - X - TX;              // text column width

  const dateStr = new Date().toLocaleDateString('fr-FR').replaceAll('/', '.'); // DD.MM.YYYY

  /* frame */
  page.drawRectangle({ x: M, y: M, width: W - 2 * M, height: H - 2 * M, borderColor: BLUE, borderWidth: 3.5 });

  let y = H - M - 21;

  /* header band */
  page.drawRectangle({ x: X, y, width: W_IN, height: 21, color: BLUE });
  const ht = lang === 'en' ? 'SIMPLIFIED SDS' : 'FDS SIMPLIFIEE';
  page.drawText(ht, { x: X + (W_IN - HB.widthOfTextAtSize(ht, 10.5)) / 2, y: y + 6.5, size: 10.5, font: HB, color: WHITE });
  const hdr = `Date: ${dateStr} / Service HSEE`;
  page.drawText(hdr, { x: X + W_IN - 8 - HB.widthOfTextAtSize(hdr, 8.5), y: y + 7, size: 8.5, font: HB, color: WHITE });
  y -= 21 + 4;

  /* title box */
  const TITLE_H = 30;
  y -= TITLE_H;
  page.drawRectangle({ x: X, y, width: W_IN, height: TITLE_H, borderColor: BLUE_LINE, borderWidth: 0.8 });
  let title = san(chem.name_fr || chem.name_en || chem.ref || '—');
  let titleSize = 16;
  while (titleSize > 10 && TB.widthOfTextAtSize(title, titleSize) > W_IN - 20) titleSize -= 0.5;
  if (TB.widthOfTextAtSize(title, titleSize) > W_IN - 20) title = title.slice(0, 60) + '…';
  page.drawText(title, { x: X + (W_IN - TB.widthOfTextAtSize(title, titleSize)) / 2, y: y + TITLE_H / 2 - titleSize / 2.6, size: titleSize, font: TB, color: BLACK });
  y -= 4;

  if (chem.sds_sync_warning) {
    const note = san('Données à vérifier : consulter la FDS fournisseur et ses consignes à jour.');
    page.drawText(note, { x: X + 2, y: y - 7, size: 7, font: HB, color: RED });
    y -= 12;
  }

  /* physical properties row */
  const PHYS_H = 15;
  y -= PHYS_H;
  page.drawRectangle({ x: X, y, width: W_IN, height: PHYS_H, borderColor: BLUE_LINE, borderWidth: 0.8 });
  const physCells = [
    [lang === 'en' ? 'Physical state : ' : 'Etat Physique : ',
      lang === 'en' ? valueRaw(chem.physical_state) : valueFr(STATE_FR[chem.physical_state] ?? chem.physical_state, STATE_FR)],
    [lang === 'en' ? 'Colour : ' : 'Couleur : ',
      lang === 'en' ? valueRaw(chem.appearance, PHYS_STATE_WORDS)
        : valueFr(chem.appearance, COLOUR_FR, PHYS_STATE_WORDS)],
    [lang === 'en' ? 'Odour : ' : 'Odeur : ',
      lang === 'en' ? valueRaw(chem.odor, /\bodou?r(?:e)?\b/gi) : valueFr(chem.odor, ODOR_FR, /\bodou?r(?:e)?\b/gi)],
  ];
  physCells.forEach((cell, i) => {
    const cellW = W_IN / 3;
    const cx = X + i * cellW;
    const a = cell[0], b = cell[1];
    const wa = TB.widthOfTextAtSize(a, 8.5), wb = T.widthOfTextAtSize(b, 8.5);
    let sx = cx + (cellW - wa - wb) / 2;
    page.drawText(a, { x: sx, y: y + 4.5, size: 8.5, font: TB, color: BLACK });
    page.drawText(b, { x: sx + wa, y: y + 4.5, size: 8.5, font: T, color: BLACK });
  });
  y -= 4;

  /* ---------------- section 1: Identification des dangers ---------------- */
  y = band(page, bandTitle(lang, 'identification'), X, y, W_IN, HB);
  y -= 9;
  const pictos: string[] = (() => { try { return JSON.parse(chem.pictograms || '[]'); } catch { return []; } })();
  const hCodes: string[] = (() => { try { return JSON.parse(chem.h_statements || '[]'); } catch { return []; } })();
  const H_LINES = 6;
  const psize = pictos.length > 1 ? 34 : 42;
  const iconTop = y - 4;
  let iconsBottom = y;
  if (pictos.length) {
    let top = iconTop;
    for (const pn of pictos.slice(0, 3)) {
      drawPictogram(page, pn, X + ICON_W / 2 - psize / 2, top, psize);
      top -= psize + 4;
    }
    iconsBottom = top + 4;
  }
  let tx = y;
  if (hCodes.length || ovrOn('identification')) {
    // une rubrique corrigée se substitue aux mentions dérivées ; les pictogrammes, eux, restent
    // ceux de la classification déclarée — un agent ne redessine pas un Losange
    const runsList: Runs[] = ovrOn('identification')
      ? fdsOverrideRuns(fdsOverrideText(ovr, 'identification')).slice(0, H_LINES)
      : hCodes.slice(0, H_LINES).map(code => {
      const fr = H_STATEMENTS[code]?.fr ?? '';
      // never fall back to the English wording: this sheet is read by operators in French
      return [{ t: `${code} - `, b: true }, { t: fr || 'mention non renseignée en français — à saisir sur la fiche' }];
    });
    let ly = y;
    let remaining = H_LINES;
    for (const runs of runsList) {
      if (remaining <= 0) break;
      const before = ly;
      ly = drawParagraph(page, runs, TX, ly, BODY, TW, remaining, LH, T, TB, BLACK);
      remaining -= Math.max(1, Math.round((before - ly) / LH));
    }
    tx = Math.min(tx, ly);
  } else {
    drawParagraph(page, [{ t: 'Aucune classification GHS déclarée — voir la fiche de données de sécurité complète.' }], TX, y, BODY, TW, 3, LH, T, TB, GRAY);
    tx = y - LH;
  }
  y = Math.min(tx, iconsBottom) - 6;

  /* ---------------- section 2: Manipulation et stockage ---------------- */
  y = band(page, bandTitle(lang, 'manipulation'), X, y, W_IN, HB);
  y -= 9;
  const signTop = y - 4;
  const s = 32, gap = 5;
  const sx0 = X + (ICON_W - (2 * s + gap)) / 2;
  await drawIcon(doc, page, 'sign_no_food', sx0 + s / 2, signTop - s / 2, s + 6, s + 6);
  await drawIcon(doc, page, 'sign_no_smoke', sx0 + s + gap + s / 2, signTop - s / 2, s + 6, s + 6);
  await drawIcon(doc, page, 'sign_no_flame', sx0 + s / 2, signTop - s - gap - s / 2, s + 6, s + 6);
  drawSign(page, 'wash_hands', sx0 + s + gap, signTop - s - gap, s + 4);   // ISO 7010 M011, vector
  const storage = frBlock(chem.storage_notes || '');
  const bullets = ovrOn('manipulation')
    ? fdsOverrideLines(fdsOverrideText(ovr, 'manipulation'))
    : [...DEFAULT_BULLETS];
  if (!ovrOn('manipulation') && storage.length >= 20) bullets.push(`Remarque : ${storage}`);
  const manipBottom = bulletParagraph(page, bullets, TX, y, BODY, TW, 9, LH, T, TB, BLACK);
  y = Math.min(manipBottom, y - (2 * s + gap) - 6) - 6;

  /* ---------------- section 3: Mesures de protection ---------------- */
  y = band(page, bandTitle(lang, 'protection'), X, y, W_IN, HB);
  y -= 9;
  const protTop = y;
  const ppe: string[] = (() => { try { return JSON.parse(chem.ppe || '[]'); } catch { return []; } })();
  // Labels identify the actual registered PPE, not the ISO pictogram number.
  const protSigns = signsForPpe(ppe).slice(0, 4);
  if (!protSigns.length) protSigns.push('read_notice');
  const short: Record<string, string> = {
    goggles:'Lunettes', face_shield:'Écran facial', nitrile_gloves:'Gants nitrile', neoprene_gloves:'Gants néoprène',
    butyl_gloves:'Gants butyle', viton_gloves:'Gants Viton', pvc_gloves:'Gants PVC', latex_gloves:'Gants latex',
    gloves_general:'Gants', cryo_gloves:'Gants cryo', half_mask:'Demi-masque', full_mask:'Masque complet',
    respiratory_general:'Respiratoire', dust_mask:'Anti-poussières', chemical_apron:'Tablier',
    lab_coat:'Blouse', coverall:'Combinaison', safety_shoes:'Chaussures', hearing_protection:'Anti-bruit', welding_shield:'Soudage',
  };
  const SS = 30, SG = 6;
  const s0 = X + (ICON_W - (2 * SS + SG)) / 2;
  protSigns.forEach((k, i) => {
    const cx = s0 + (i % 2) * (SS + SG) + SS / 2;
    const cy = protTop - 4 - Math.floor(i / 2) * 59;
    drawSign(page, k, cx - SS / 2, cy, SS);
    const labels = ppe.filter(item => ppeSignForItem(item) === k).map(item => short[item] || item);
    const caps = (k === 'read_notice' ? ['Voir FDS'] : labels).map(san);
    let lines: string[] = [];
    for (const word of caps) {
      const last = lines[lines.length - 1];
      if (last && TB.widthOfTextAtSize(last + '/' + word, 5.4) <= SS + SG) lines[lines.length - 1] += '/' + word;
      else lines.push(word);
    }
    if (lines.length > 3) lines = [...lines.slice(0, 2), 'Voir texte'];
    lines.forEach((line, n) => {
      let cs = 5.4;
      while (cs > 4.4 && TB.widthOfTextAtSize(line, cs) > SS + SG) cs -= 0.2;
      page.drawText(line, { x: cx - TB.widthOfTextAtSize(line, cs) / 2, y: cy - SS - 7 - n * 6, size: cs, font: TB, color: BLACK });
    });
  });
  const names: Record<string, string> = { nitrile_gloves:'Gants nitrile', neoprene_gloves:'Gants néoprène', butyl_gloves:'Gants butyle', viton_gloves:'Gants Viton', pvc_gloves:'Gants PVC', latex_gloves:'Gants latex', cryo_gloves:'Gants cryogéniques', goggles:'Lunettes de protection', face_shield:'Écran facial', half_mask:'Demi-masque', full_mask:'Masque complet', respiratory_general:'Protection respiratoire', dust_mask:'Masque anti-poussières', chemical_apron:'Tablier', lab_coat:'Blouse', coverall:'Combinaison', safety_shoes:'Chaussures de sécurité', gloves_general:'Gants de protection' };
  const labels = ppe.map(item => names[item] || short[item] || PPE_ITEMS[item]?.fr || item);
  let py2 = y;
  const paras: Runs[] = [
    [{ t: 'EPI ENREGISTRÉS : ', b: true, g: true }, { t: labels.length ? labels.join(' ; ') + '.' : 'Non identifiés : consulter la rubrique 8 de la FDS fournisseur.' }],
    ...(ovrOn('protection') ? fdsOverrideRuns(fdsOverrideText(ovr, 'protection')) : [[{ t: 'À VÉRIFIER : ', b: true, g: true }, { t: 'Consulter la rubrique 8 de la FDS pour les conditions d’utilisation, les caractéristiques et la compatibilité des EPI.' }]]),
  ];
  for (const p of paras) py2 = drawParagraph(page, p, TX, py2, BODY, TW, 6, LH, T, TB, BLACK);
  y = Math.min(py2, protTop - (protSigns.length > 2 ? 110 : 56)) - 6;

  /* ---------------- section 4: Lutte contre incendie ---------------- */
  y = band(page, bandTitle(lang, 'incendie'), X, y, W_IN, HB);
  y -= 9;
  await drawIcon(doc, page, 'sign_extinguisher', X + ICON_W / 2, y - 14, 56, 30);
  const fireFr = ovrOn('incendie') ? fdsOverrideText(ovr, 'incendie').replace(/\n/g, ' ')
    : frBlock((() => { try { return JSON.parse(chem.emergency || '{}').fire?.fr || ''; } catch { return ''; } })());
  y = drawParagraph(page, [{ t: fireFr || FALLBACK_FIRE }], TX, y, BODY, TW, 3, LH, T, TB, BLACK) - 6;

  /* ---------------- section 5: Dispersion accidentelle ---------------- */
  y = band(page, bandTitle(lang, 'dispersion'), X, y, W_IN, HB);
  y -= 9;
  const spillFr = ovrOn('dispersion') ? fdsOverrideText(ovr, 'dispersion').replace(/\n/g, ' ')
    : frBlock((() => { try { return JSON.parse(chem.emergency || '{}').spill?.fr || ''; } catch { return ''; } })());
  y = drawParagraph(page, [{ t: '» ', b: true }, { t: spillFr || FALLBACK_SPILL }], X + 6, y, BODY, W_IN - 12, 5, LH, T, TB, BLACK) - 6;

  /* ---------------- section 6: Numéros importants ---------------- */
  y = band(page, bandTitle(lang, 'urgence'), X, y, W_IN, HB);
  y -= 9;
  await drawIcon(doc, page, 'sign_phone', X + ICON_W / 2, y - 13, 78, 30);
  let ny = y;
  for (const line of emergencyLines(chem.site_code, lang)) {
    drawRunsLine(page, line as Runs, TX, ny, BODY, T, TB, BLACK, GREEN);
    ny -= LH + 1.5;
  }
  y = Math.min(ny, y - 32) - 5;

  /* ---------------- section 7: Premiers secours ---------------- */
  y = band(page, bandTitle(lang, 'secours'), X, y, W_IN, HB);
  y -= 9;
  await drawIcon(doc, page, 'sign_firstaid', X + ICON_W / 2, y - 26, 52, 52);
  const faFr = ovrOn('secours') ? fdsOverrideText(ovr, 'secours')
    : frBlock((() => { try { return JSON.parse(chem.first_aid || '{}').fr || ''; } catch { return ''; } })());
  const segs = firstAidSegments(faFr);
  let fy = y;
  if (!segs.length) {
    fy = drawParagraph(page, [{ t: 'CONDUITE À TENIR : ', b: true, g: true }, { t: 'En cas de malaise, sortir à l’air frais et appeler un médecin. Montrer cette fiche et la FDS complète.' }], TX, fy, BODY, TW, 5, LH, T, TB, BLACK);
  } else if (segs.length === 1 && !faFr.match(/[:：]/)) {
    fy = drawParagraph(page, [{ t: 'CONDUITE À TENIR : ', b: true, g: true }, ...segs[0]], TX, fy, BODY, TW, 6, LH, T, TB, BLACK);
  } else {
    let budget = 7;
    for (const seg of segs) {
      if (budget <= 0) break;
      // split "LABEL : body" into green label + rest
      const m = seg[0]?.t.match(/^([A-ZÉÈÀÇ\s]+:\s)/);
      const runs: Runs = m
        ? [{ t: m[1], b: true, g: true }, { t: seg[0].t.slice(m[1].length) }]
        : seg;
      const before = fy;
      fy = drawParagraph(page, runs, TX, fy, BODY, TW, budget, LH, T, TB, BLACK);
      budget -= Math.max(1, Math.round((before - fy) / LH));
    }
  }
  y = Math.min(fy, y - 56) - 6;

  /* La trace de correction, posée au-dessus du pied de page. Une page affichée devant un produit est
   * une consigne : qui la lit doit pouvoir distinguer ce qui vient du fabricant de ce qu'un agent de
   * l'établissement a écrit — et savoir quelles rubriques ont été touchées, sans avoir à rouvrir la base. */
  const touched = fdsOverrideTouched(ovr);
  if (touched.length) {
    const names = touched.map(k => FDS_SECTIONS.find(x => x.key === k)?.[lang === 'en' ? 'en' : 'fr'] ?? k).join(', ');
    const who = ovr.by || (lang === 'en' ? 'unknown' : 'auteur inconnu');
    const when = String(ovr.at ?? '').slice(0, 10) || '—';
    page.drawText(san(`${lang === 'en' ? 'rubrics corrected on the workstation copy' : 'rubriques corrigées pour l\u2019affichage au poste'} : ${names} · ${who} · ${when}`),
      { x: X, y: M + 17, size: 6.4, font: HR, color: GRAY });
  }

  /* footer */
  page.drawText('[Confidential]', { x: X, y: M + 7, size: 8, font: T, color: ORANGE });
  const credit = `LEONI HSEE Platform — ${lang === 'en' ? 'generated on' : 'générée le'} ${dateStr}`;
  page.drawText(credit, { x: W - X - HR.widthOfTextAtSize(credit, 6.5), y: M + 7.5, size: 6.5, font: HR, color: GRAY });

  if (y < M + 20) {
    // content exceeded the frame — draw a marker in dev; layout caps are designed to avoid this
    page.drawText('(contenu volumineux — voir FDS complète)', { x: X, y: M + 20, size: 7, font: T, color: GRAY });
  }

  return doc.save();
}
