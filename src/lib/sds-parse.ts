/*
 * SDS/MSDS parser: turns the text of a safety data sheet (PDF, or pasted text)
 * into a pre-filled chemical form draft + ingredient rows.
 *
 * Design rules, learned from real supplier sheets failing here:
 *
 *  1. NOTHING IS DISCARDED. A code the platform dictionary does not know (new CLP
 *     ATP, a national code, a supplier typo like "H273") is still kept on the
 *     draft and reported as "unresolved", because dropping it also drops the
 *     hazard: it would no longer contribute to pictograms, signal word, severity
 *     or the label. Unknown codes are classified by their number family.
 *  2. ANY LAYOUT, ANY LANGUAGE. Section anchors come from `sds-headings` (9
 *     languages, REACH Annex II + 1991/1999 + ANSI wordings, plus content
 *     signatures when the heading itself is unreadable), and label fields accept
 *     FR/EN/DE/ES/IT wording ("point d'éclair", "Flammpunkt", "flash point").
 *  3. LAYOUT BEFORE TEXT. Table rows (section 3 CAS/concentration, section 9
 *     properties) are read from the PDF's column geometry when available;
 *     joining text alone destroys them.
 *  4. EVERY VALUE IS A PROPOSAL. Anything guessed, missing or low-confidence
 *     comes back in `warnings` (blocks the operator) or `notes` (informational)
 *     for review on the form before saving.
 */
import { alignSections, isFrenchProse, looksLikeSectionTitle, normLine, rowsWithCas } from './sds-headings';
import type { SdsAlignment } from './sds-headings';
import { extractSdsLayout, looksScanned } from './sds-layout';
import type { SdsLayout, SdsLine } from './sds-layout';
import {
  CLP_ALL, clpText, isKnownCode,
  pictogramsForCodes, severityForCodes, signalForCodes, classForCodes,
} from './clp-phrases';
import { translateText } from './sds-translate';

export interface ParsedIngredient {
  name: string;
  cas: string;
  min_pct: string;
  max_pct: string;
}

export interface SdsParseResult {
  draft: Record<string, any>;
  ingredients: ParsedIngredient[];
  warnings: string[];
  /** informational: kept-but-unmapped codes, trade-name policy, translation state */
  notes: string[];
  meta: {
    chars: number;
    pages: number;
    sections: number[];
    /** 1..16 anchors the parser could place, including content-inferred ones */
    placed: number[];
    missing: number[];
    inferred: number[];
    coverage: number;
    language: string;
    scanned: boolean;
    unresolved_h: string[];
    unresolved_p: string[];
    translation: { lang: 'fr' | 'ar'; covered: number; total: number } | null;
  };
}

/* ------------------------------------------------------------------ PDF text */

/** Plain text of a PDF (kept for the paste-text path and older callers). */
export async function extractPdfText(buf: Buffer): Promise<string> {
  const layout = await extractSdsLayout(buf);
  return layout.text;
}

function layoutFromText(raw: string): SdsLayout {
  const text = raw.replace(/\u00ad/g, '').replace(/-\n(?=[a-z])/g, '').replace(/\r/g, '');
  const parts = text.split(/\r?\n/);
  const lines: SdsLine[] = parts
    .map((l, i) => ({ text: l.replace(/\s+/g, ' ').trim(), cells: [], page: 1, y: -i, size: 10, bold: /^[A-Z0-9 .,;:'\-/()&]+$/.test(l.trim()) && l.trim().length < 70, pageStart: false }))
    .filter((l) => l.text);
  return { lines, text: lines.map((l) => l.text).join('\n'), pages: 1, chars: text.length, imageOnlyPages: [], medianSize: 10 };
}

/* ---------------------------------------------------------------- small utils */

const PCT = (s: string) => s.replace(',', '.');

function labeled(text: string, labels: RegExp): string | null {
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(labels);
    if (m && m[1] !== undefined) {
      const v = m[1].trim().split(/\s+\|\s+/)[0].trim();
      // « Flash point / boiling point: Refer to product-specific information » ne dit rien du point
      // d'éclair : la capture commence au libellé du critère voisin. Une valeur qui débute sur un
      // libellé de propriété connu est une fuite de colonne, pas une mesure — on la refuse.
      const tete = v.replace(/^[\s\-–/,;·\u00a0]+/, "");
      if (!tete || new RegExp(`^(?:${PHYS_STOP_LABELS.source})\\b`, "i").test(tete)) continue;
      return v;
    }
  }
  return null;
}

/** Label → value with the colon optional: property tables render "Appearance  liquid". */
function labeledLoose(text: string, words: string[], max = 120): string | null {
  const re = new RegExp(`(?:${words.join('|')})\\s*[:\\-–]?\\s+(.{2,})$`, 'i');
  for (const line of text.split(/\r?\n/)) {
    const m = line.trim().match(re);
    if (m && m[1] && !/^(?:see |refer|n\/a|not avail|entfall)/i.test(m[1].trim())) return clean(m[1], max);
  }
  return null;
}

/** Le morceau d'un bloc qui commence à `label` et s'arrête au libellé suivant (« Incompatible
 * materials: », « Disposal: ») : les FDS écrivent souvent un rubric entier sur une seule ligne, et le
 * morceau qui intéresse la case visée est celui-là, pas la ligne. */
function segmentDepuis(bloc: string, label: RegExp, max = 600): string {
  const m = bloc.match(new RegExp(`(?:${label.source})\\s*[:\\-–]?\\s*([\\s\\S]*)`, "i"));
  if (!m) return "";
  let v = m[1] ?? "";
  const suite = v.search(/(?:[.;:]\s+|\n+|\s{2,})(?:[A-ZÀ-Þ][^\n:;]{1,38})\s*:/);
  if (suite > 20) v = v.slice(0, suite);
  return clean(v.replace(/\s+/g, " ").replace(/[;,\s]+$/, "."), max);
}

function clean(v: string | null, max = 120): string {
  if (!v) return '';
  return v.replace(/\s+/g, ' ').replace(/^[•\-–\s]+/, '').slice(0, max).trim();
}

/**
 * Les libellés du bloc « propriétés physiques et chimiques ». Une FDS les écrit dans la langue du
 * fournisseur ; ils servent à la fois à trouver la valeur et à la bornes (une valeur s'arrête au
 * libellé suivant, jamais plus loin).
 */
const PHYS = {
  aspect: /appearance|erscheinungsbild|physical\s+(?:form|state)|aspect(?:\s*[/·]\s*(?:couleur|colou?r))?|zustandsform|aspekt|aspetto|uiterlijk|wygl[ąa]d|المظهر/i,
  couleur: /couleur|colou?r|farbe|kleur|colore|culoare|barwa|renk|اللون/i,
  odeur: /(?<!seuil\s)(?<!threshold\s)(?<!schwellen)odou?r|odeur|geruch|odore|zapach|koku|الرائحة/i,
};
/** Les couleurs qu'une FDS employée en Tunisie rencontre vraiment (les deux langues de la fiche). */
const COLOUR_WORDS = /\b(?:incolore|colorless|colourless|transparent|opaque|blanc[he]?|white|noir[re]?|black|brun[es]?|marron|brown|beige|gris[ese]?|gray|grey|jaune|yellow|orang[ée]|orange|rouge|red|ver(?:t|e)|green|bleu(?:e)?|blue|violet(?:te)?|pourpre|purple|ambr[ée]|amber|cuivr[ée]|dor[ée]|argent[ée]|ivoire|laiteux|cr[èe]me|p[âa]le|clair|fonc[ée]|verd[âa]tre|rouge[âa]tre|jaun[âa]tre|bleut[ée]|ros[ée]|noisette)\b/i;
/** Les libellés du paragraphe 9, tels qu'ils bornent une valeur dans la même ligne. */
const PHYS_STOP_LABELS = /appearance|physical\s+(?:form|state)|aspect|couleur|colou?r|farbe|kleur|odou?r|odeur|geruch|zapach|seuil|threshold|flash\s+point|point\s+d.?clair|boiling|bullition|densit|viscosit|solubilit|partition|evapora|vapou?r\s+(?:density|pressure)|melt(?:ing)?\s+point|congelation|auto[- ]?flamm|explosi|oxidiz|flammabil|other\s+information|pH(?!\w)/i;

/**
 * Un libellé est reconnu en début de ligne, après un séparateur, ou quand il commence une majuscule
 * collée au mot précédent (« liquidColourBrown » : les colonnes d'un tableau PDF ressortent recollées).
 * Le reste du mot ne compte pas : c'est ce qui évite de découper « in|colore ».
 */
function labelAt(line: string, i: number): boolean {
  const before = i <= 0 ? undefined : line[i - 1];
  if (before === undefined || /[\s:;,.(«"'\/[{\-–—·|]/.test(before)) return true;
  return /[A-ZÀ-Ÿ]/.test(line[i]) && /[a-zà-ÿ0-9]/.test(before);
}

/**
 * Un libellé ne vaut que s'il est écrit comme un mot, et non comme un morceau d'un autre : « Colour :
 * colourless » contient « color » deux fois, mais le second est la valeur. Exiger que la suite ne
 * commence pas par une minuscule laisse passer les deux, et garde « liquidColourColourless » lisible.
 */
function isLabelHere(line: string, i: number, len: number): boolean {
  if (!labelAt(line, i)) return false;
  return !/[a-zà-ÿ]/.test(line[i + len] ?? "");
}
/** Un renvoi à ailleurs n'est pas une mesure : « See product label », « Refer to GHS… », « non déterminé ». */
const junkish = (v: string) => EMPTYISH.test(v)
  || /^(?:see\b|refer to|as per|consult|à (?:voir|compl[ée]ter|d[ée]finer)|voir\b|product label|label\b|entf[äa]llt|n\.? ?a\.?)/i.test(String(v ?? '').trim());

/** Une ligne de tableau n'est pas une valeur : « Couleur » seul, ou qui finit par un deux-points. */
const looksLikeLabel = (v: string) => {
  const t = String(v ?? '').trim();
  if (!t) return true;
  // « Couleur : » : le libellé a avalé sa valeur, la case du tableau est restée vide
  if (/^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ .()/·-]{0,34}[:–-]$/.test(t)) return true;
  const nu = t.replace(/[:;.\s]+$/g, '').toLowerCase();
  return /^(?:couleur|colou?r|farbe|kleur|colore|culoare|aspect|appearance|erscheinungsbild|uiterlijk|odou?r|odeur|geruch|seuil|threshold|p[hH]|viscosit[ée]|solubility|density|densit[ée]|flash point|point d.?clair|other information)$/.test(nu);
};

/** « Aucune », « Néant », « Non déterminé » : le fournisseur n'a rien mesuré. Ce n'est pas une valeur. */
const EMPTYISH = /^(?:aucune?|aucun|n[ée]ant|sans\s+objet|non\s+applicable|non\s+renseign[ée]|non\s+d[ée]termin[ée]|ind[ée]termin[ée]|not\s+(?:determined|available|applicable|measured|reported)|no\s+data|none|kein(?:e?r)?|nicht\s+bestimmt|nessun[ao]?|non\s+disponibile|geen\s+gegevens|brak\s+danych|no\s+se\s+ha\s+determinado|لا\s+يوجد|غير\s+محدد)[.\s]*$/i;
/** Une odeur absente est une information : elle se note « inodore », pas « aucune ». */
const ODEUR_ABSENTE = /^(?:aucune?|aucun|sans\s+odeur|neutre|(?:no|odourless|odorless)|no\s+(?:n?odou?r)|kein(?:er)?\s+geruch|geruchlos|odore\s+assente|geen\s+geur|bez\s+zapachu|لا\s+رائحة)[.\s]*$/i;
const ODEUR_ABSENTE_FR = /^(?:aucune?|aucun|sans\s+odeur|neutre)[.\s]*$/i;

/**
 * La valeur d'un libellé du bloc des propriétés physiques. Trois rendus sont couverts : « Odeur :
 * éthérée », « Odour characteristic » (tableau sans ponctuation), et les colonnes que l'extraction a
 * recollées (« AppearanceClear liquidColourBrownOdourPetroleum »). Une valeur s'arrête au libellé
 * suivant ; un libellé vide reste vide — rien n'est emprunté à la ligne d'à côté sauf si cette ligne
 * est la valeur du tableau.
 */
function propValue(text: string, label: RegExp, max = 120): string | null {
  const lignes = text.split(/\r?\n/);
  for (let i = 0; i < lignes.length; i++) {
    const line = lignes[i];
    const trouve = [...line.matchAll(new RegExp(label.source, "gi"))]
      .find(x => isLabelHere(line, x.index, x[0].length));
    if (!trouve) continue;
    const apres = trouve.index + trouve[0].length;
    // la ligne est bornée au libellé suivant avant d'être nettoyée : « Appearance/odour : … » est un
    // libellé composé, et couper après le nettoyage laissait un « / » pour toute valeur
    const borne = [...line.matchAll(new RegExp(PHYS_STOP_LABELS.source, "gi"))]
      .filter(x => x.index > apres && isLabelHere(line, x.index, x[0].length))
      .map(x => x.index)
      .reduce((a, b) => Math.min(a, b), Infinity);
    let v = line.slice(apres, Number.isFinite(borne) ? borne : undefined);
    v = v.replace(/^\s*[:\-–/,;·\u00a0]+/, "").replace(/\s+/g, " ").replace(/[:;,\s\u00a0]+$/, "").trim();
    if (!/[\p{L}\p{N}]{2}/u.test(v) || looksLikeLabel(v) || junkish(v)) {
      // tableau à deux colonnes : la valeur est tombée sur la ligne suivante — mais une ligne qui
      // commence par son propre libellé est la ligne d'après, pas la valeur de celle-ci
      const suite = (lignes[i + 1] ?? "").trim();
      if (!suite || /^[^:;\n]{1,44}\s*[:;]\s/.test(suite) || looksLikeLabel(suite) || junkish(suite)) continue;
      v = suite.replace(/^\s*[:\-–/,;·\u00a0]+/, "").replace(/\s+/g, " ").replace(/[:;,\s\u00a0]+$/, "").trim();
      if (!/[\p{L}\p{N}]{2}/u.test(v) || looksLikeLabel(v) || junkish(v)) continue;
    }
    return clean(v, max);
  }
  return null;
}

/* ---------------- le libellé officiel, quand le code manque ---------------- */

const normPhrase = (t: string) => String(t ?? '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/\((?:[^)]*)\)/g, ' ')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Index inverse du dictionnaire CLP : la phrase officielle, telle quelle, → son code. */
const PHRASE_TO_CODE: Map<string, string> = (() => {
  const m = new Map<string, string>();
  for (const [code, e] of Object.entries(CLP_ALL)) {
    for (const t of [e.en, e.fr]) {
      const k = normPhrase(t);
      if (k.length >= 20 && !m.has(k)) m.set(k, code);
    }
  }
  return m;
})();

/**
 * Les énoncés que le fournisseur écrit sans code — c'est fréquent sur les FDS qui ne montrent que la
 * rubrique 2.1, ou sur un texte recopié d'étiquette. Un libellé officiel du CLP est une preuve, pas
 * une déduction : « Provoque une sévère irritation des yeux » est H319 et rien d'autre. Les phrases
 * de moins de vingt signes sont ignorées, elles ne sont pas univoques.
 */
function codesFromPhrases(text: string, kind: 'H' | 'P'): string[] {
  const out: string[] = [];
  for (const brut of text.split(/\r?\n/)) {
    const ligne = brut.replace(/^\s*(?:[HP]\s*[-–]?\s*\d{3}[A-Z]?|EUH\s*[-–]?\s*\d{3}[A-Z]?|[+,;])\s*/gi, '');
    for (const seg of ligne.split(/(?<=[.;])\s+|\s{3,}|\t|:/)) {
      const code = PHRASE_TO_CODE.get(normPhrase(seg));
      if (code && code.startsWith(kind) && !out.includes(code)) out.push(code);
    }
  }
  return out;
}

/**
 * Tous les codes de danger (H, EUH) et de prudence (P) du texte, dans l'ordre du document.
 *
 * Une FDS écrit un code de bien des façons, et chacune a déjà coûté un produit mal classé :
 *   H300 · H 300 · H-300 · « Code H300 » · « H225, 315, 336 » (la lettre n'est dite qu'une fois) ·
 *   « P301+P310+P330 » (les conseils se groupent) · « P » puis « 370+372 » sur la ligne suivante
 *   (tableau à deux colonnes que l'extraction a rendu case par case) · « ClassificationH225H315 »
 *   (colonnes recollées sans espace). Les groupes sont éclatés, ce qui est la façon dont le registre
 *   les stocke, et EUH garde sa forme longue sans espace.
 *
 * Rien n'est déduit : un nombre seul n'est jamais un code. La continuation d'une liste ne reprend la
 * lettre que si un code explicite la précède sur la même ligne — c'est ce qui distingue « H225, 315 »
 * d'une phrase qui contient « 315 » pour une toute autre raison. Les plages sont celles du CLP
 * (H200-H420, P101-P503) : c'est elles qui empêchent les instructions d'emballage ADR « P002, P012 »
 * de la section 14 de passer pour des conseils de prudence.
 */
const H_RANGE = '[2-4]';
const P_RANGE = '[1-5]';
/** Contexte qui autorise un code collé au mot précédent (« ClassificationH225H315 »). */
const CODE_CONTEXT = /(?:hazard|danger|classif|statement|mention|prudence|precaution|gefahren|sicherheits|conseil|énonc|enonc|clp|ghs|einstufung|label|etikett|Kennzeichnung|pictogram)/i;
const CODE_TAIL = /[,;/+]|\s+(?:et|and)\s+/;

/** La suite d'une liste de codes : « H225, 315, 336 » ou « P303+361+353 ». `base` replace l'offset
 * de la zone explorée dans le texte d'origine, pour que l'ordre documentaire reste le bon. */
function scanChain(zone: string, from: number, letter: string, base: number, out: { i: number; code: string }[]) {
  const bare = new RegExp(`(?:${CODE_TAIL.source})\\s*(?:${letter}\\s*[-–—:/.]?\\s*)?(\\d{3})(?:\\s*([A-Z])(?![a-z]))?(?![\\d])`, 'y');
  let i = from;
  for (let garde = 0; garde < 24; garde++) {
    bare.lastIndex = i;
    const m = bare.exec(zone);
    if (!m) break;
    out.push({ i: base + i, code: `${letter}${m[1]}${(m[2] ?? '').replace(/\s/g, '')}` });
    i = bare.lastIndex;
  }
}

function collectCodes(text: string, kind: 'H' | 'P'): string[] {
  const out: { i: number; code: string }[] = [];
  const digit = kind === 'H' ? H_RANGE : P_RANGE;
  const explicit = new RegExp(`(EUH|[${kind}])\\s*[-–—:/.]?\\s*(${digit}\\d{2})(?:\\s*([A-Z])(?![a-z]))?(?![\\d])`, 'g');
  const lines = text.split(/\r?\n/);
  let offset = 0;
  lines.forEach((line, idx) => {
    const loose = CODE_CONTEXT.test(line);
    explicit.lastIndex = 0;
    let m: RegExpExecArray | null;
    const vus = new Set<string>();
    while ((m = explicit.exec(line))) {
      const letter = m[1] === 'EUH' ? 'EUH' : m[1];
      let code = letter === 'EUH' ? `EUH${m[2]}` : `${letter}${m[2]}${(m[3] ?? '')}`;
      const before = line.slice(Math.max(0, m.index - 2), m.index);
      const prev = line[m.index - 1] ?? '';
      // « pH 7,10 » n'est pas un code ; « HP225 » n'en est qu'un ; un code collé à un mot ne vaut
      // que si la ligne parle bien de classification.
      if (prev && /[0-9A-Za-z]/.test(prev)) {
        if (/p$/i.test(prev) && letter === 'H') continue;
        if (/[HP]$/i.test(before) && (prev.toUpperCase() === 'H' || prev.toUpperCase() === 'P') && prev.toUpperCase() !== letter) continue;
        if (!loose) continue;
      }
      if (vus.has(code)) continue;
      vus.add(code);
      out.push({ i: offset + m.index, code });
      if (letter !== 'EUH') {
        scanChain(line, explicit.lastIndex, letter, offset, out);
        const dernier = out[out.length - 1];
        if (dernier && dernier.i > offset + m.index) explicit.lastIndex = dernier.i + 1 - offset;
      }
    }
    // une case d'étiquette réduite à sa lettre : « H » seul, la valeur est sur la ligne d'après
    const seule = /^\s*(?:code\s*)?(EUH|[HP])\s*(?:code|n[°o.]?|no\.?)?\s*[:.]?\s*$/i.exec(line.trim());
    if (seule && offset + line.length < text.length) {
      const suite = lines[idx + 1] ?? '';
      const liste = new RegExp(`^\\s*(?:${seule[1].toUpperCase()}\\s*[-–—:/.]?\\s*)?(${digit}\\d{2})(?:\\s*([A-Z])(?![a-z]))?(?![\\d])`, 'i').exec(suite);
      if (liste) {
        const letter = seule[1].toUpperCase();
        const base = offset + line.length + 1;
        out.push({ i: base + liste.index, code: `${letter}${liste[1]}${(liste[2] ?? '').replace(/\s/g, '')}` });
        scanChain(suite, liste[0].length, letter, base, out);
      }
    }
    offset += line.length + 1;
  });
  // la forme ancienne, sans espace ni séparateur, reste la référence : rien ne doit la remplacer
  for (const m of text.matchAll(new RegExp(`\\b${kind}${digit}\\d{2}(?:[A-Z](?![a-z]))?\\b`, 'g'))) {
    out.push({ i: m.index, code: m[0] });
  }
  for (const m of text.matchAll(/\bEUH\s*[-–]?\s*(\d{3})\s*([A-Z])?\b/g)) out.push({ i: m.index, code: `EUH${m[1]}${m[2] ?? ''}` });

  const vus = new Set<string>();
  return out
    .sort((a, b) => a.i - b.i)
    .map(x => x.code.replace(/\s/g, ''))
    .filter(c => (vus.has(c) ? false : (vus.add(c), true)));
}

/** Fallback for codes the dictionary has no entry for, by number family. */
function familyOf(code: string): { pictograms: string[]; severity: 'critical' | 'high' | 'medium' | 'low'; signal: 'danger' | 'warning' } {
  const n = Number((code.match(/\d{3}/) ?? ['000'])[0]);
  if (/^EUH/.test(code)) return { pictograms: ['exclamation'], severity: 'medium', signal: 'warning' };
  if (n < 210) return { pictograms: ['explosive'], severity: 'critical', signal: 'danger' };
  if (n < 230) return { pictograms: ['flame'], severity: 'high', signal: 'danger' };
  if (n < 260) return { pictograms: ['flame'], severity: 'high', signal: 'danger' };
  if (n < 280) return { pictograms: ['flame_over_circle'], severity: 'high', signal: 'danger' };
  if (n < 300) return { pictograms: ['gas_cylinder', 'corrosion'], severity: 'medium', signal: 'warning' };
  if (n < 310) return { pictograms: ['skull'], severity: 'critical', signal: 'danger' };
  if (n < 320) return { pictograms: ['corrosion', 'exclamation'], severity: 'high', signal: 'danger' };
  if (n < 340) return { pictograms: ['exclamation', 'health'], severity: 'medium', signal: 'warning' };
  if (n < 374) return { pictograms: ['health'], severity: 'high', signal: 'danger' };
  if (n < 420) return { pictograms: ['environment'], severity: 'medium', signal: 'warning' };
  return { pictograms: ['exclamation'], severity: 'low', signal: 'warning' };
}

/** Union of pictograms, signal word and severity across *all* codes. */
function assess(codes: string[]) {
  const known = codes.filter(isKnownCode);
  const unknown = codes.filter((c) => !isKnownCode(c));
  const pictos = new Set(pictogramsForCodes(known));
  for (const c of unknown) for (const p of familyOf(c).pictograms) pictos.add(p);
  let signal = signalForCodes(known);
  if (!signal && unknown.length) signal = unknown.some((c) => familyOf(c).signal === 'danger') ? 'Danger' : 'Warning';
  let sev = severityForCodes(known);
  for (const c of unknown) {
    const r = { critical: 3, high: 2, medium: 1, low: 0 } as const;
    const f = familyOf(c).severity;
    if (!sev || r[f] > r[sev as keyof typeof r]) sev = f;
  }
  return { pictos: [...pictos], signal, sev: sev || '', unknown };
}

/**
 * CLP class name → the register's own `GH_CLASSES` vocabulary (12 keys).
 * Anything the register cannot store comes back as '' and is reported to the
 * operator instead of being written as a value the form cannot select.
 */
function mapClass(clpClass: string): string {
  const c = normLine(clpClass);
  if (!c) return '';
  if (/acute/.test(c)) return 'Acute toxicity';
  if (/skin corrosion|serious eye|serous? eye/.test(c)) return 'Skin corrosion';
  if (/oxid/.test(c)) return 'Oxidizing liquids';
  if (/flammab.*(liquid|aerosol|gas)|desensitized|self[ -]?heating|pyrophor|emission.*flammab|contact with water/.test(c)) return 'Flammable liquids';
  if (/flammab.*solid|self[ -]?reactive|organic peroxid|explos/.test(c)) return 'Flammable solids';
  if (/corrosive to metal/.test(c)) return 'Corrosive to metals';
  if (/pressur|cylinder|refrigerat/.test(c)) return 'Gases under pressure';
  if (/stot|specific target organ/.test(c)) return 'STOT';
  if (/carcin|mutagen|reprod|respiratory sens|aspiration/.test(c)) return 'Health hazard';
  if (/sensuat|sensit|irrit/.test(c)) return 'Irritant';
  if (/aquatic|environment|ozone/.test(c)) return 'Hazardous to the environment';
  if (/not classified|non class/.test(c)) return 'Not classified';
  return '';
}

/** Classes the register has no slot for — surfaced as a note, never guessed. */
function needsManualClass(clpClass: string): boolean {
  const c = normLine(clpClass);
  return !!c && mapClass(c) === '';
}

const SEVERE = new Set(['H304', 'H314', 'H318', 'H340', 'H350', 'H360', 'H370', 'H371', 'H372', 'H373', 'H400', 'H410', 'H270', 'H271']);
const FATAL = new Set(['H300', 'H310', 'H330']);

function hazardLevelFor(h: string[]): 'critical' | 'high' | 'medium' | 'low' {
  const known = h.filter(isKnownCode);
  const sev = severityForCodes(known);
  if (sev) return sev as 'critical' | 'high' | 'medium' | 'low';
  if (h.some((c) => FATAL.has(c))) return 'critical';
  if (h.some((c) => SEVERE.has(c))) return 'high';
  if (h.some((c) => /^H[23]/.test(c))) return 'medium';
  if (h.length) return 'low';
  return 'medium';
}

function nfpaFor(h: string[]): { h: number; f: number; r: number } {
  const set = new Set(h);
  const has = (...c: string[]) => c.some((x) => set.has(x));
  let nh = 1, nf = 0, nr = 0;
  if (has('H222', 'H224')) nf = 3;
  else if (has('H225')) nf = 3;
  else if (has('H226', 'H227', 'H229')) nf = 2;
  else if (has('H228', 'H221', 'H220')) nf = 3;
  if (has('H270', 'H271', 'H272', 'H273', 'H274', 'H275')) { nr = 2; nf = Math.max(nf, 1); }
  if (has('H314', 'H318', 'H290')) nh = 3;
  else if (has('H300', 'H301', 'H310', 'H311', 'H330', 'H331', 'H334', 'H335', 'H336', 'H370', 'H372')) nh = Math.max(nh, 3);
  else if (has('H302', 'H312', 'H332', 'H315', 'H319', 'H371', 'H373')) nh = Math.max(nh, 2);
  if (has('H200', 'H201', 'H202', 'H203', 'H205', 'H240', 'H241')) { nh = Math.max(nh, 3); nr = 3; }
  if (has('H350', 'H350i', 'H340', 'H360', 'H372')) nr = Math.max(nr, 3);
  if (has('H400', 'H410', 'H411')) nr = Math.max(nr, 1);
  void hazardLevelFor;
  return { h: nh, f: nf, r: nr };
}

function groupFor(h: string[], name: string, formula: string): string {
  const set = new Set(h);
  const has = (...c: string[]) => c.some((x) => set.has(x));
  if (has('H270', 'H271', 'H272', 'H273', 'EUH014')) return 'oxidizers';
  if (has('H260', 'H261')) return 'water_reactive';
  if (has('H280', 'H281', 'H282', 'H283', 'H284', 'H229')) return 'gases';
  if (has('H220', 'H221', 'H222', 'H223', 'H224', 'H225', 'H226', 'H227', 'H228')) return 'flammables';
  if (has('H314', 'H318', 'H290') && /\bacids?\b|acide|s[aä]ure/i.test(name)) return 'acids';
  if (has('H314', 'H318', 'H290') && /^(H|H2|H3)2?SO4|HCl|HNO3|H3PO4|H[0-9]*F\b/i.test(formula)) return 'acids';
  if (has('H314', 'H318', 'H290') && /\b(base|alkali|hydroxide|soude|potasse|caustic)\b/i.test(name)) return 'bases';
  if (has('H314', 'H318') && /hydroxide|soude|potasse|caustic|naoh|koh/i.test(name + formula)) return 'bases';
  if (/\b(bleach|chlorin|hypochlorit|peroxid|peroxy|persulfat)\b/i.test(name)) return 'oxidizers';
  if (/\b(isocyanat|polyurethane|resine)\b/i.test(name)) return 'adhesives';
  if (/\b(solvent|ac[ée]tone|tolu[èe]ne|xyl[èe]ne|isopropanol|alcool|ethanol|white spirit)\b/i.test(name)) return 'flammables';
  return '';
}

function physicalStateFor(text: string): string | null {
  if (/\baerosol|spray|a[ée]rosol|sprüh|spr[üu]hnebel\b/i.test(text)) return 'aerosol';
  if (/\bgas(?:eous)?\b|compressed gas|gaz compress[ée]|druckgas|gasf[öo]rmig\b/i.test(text)) return 'gas';
  if (/\bsolid|powder|crystal|granul|flake|pellet|prill|solide|poudre|fest|stoff\b|granulat|polvere|bloco\b/i.test(text)) return 'solid';
  if (/\bliquid|viscous|paste|solution|liquide|fl[üu]ssig|liquido|vloeibaar\b/i.test(text)) return 'liquid';
  return null;
}

const PPE_PATTERNS: [RegExp, string][] = [
  [/nitrile|nbr\b/i, 'nitrile_gloves'],
  [/neopr|chloroprene/i, 'neoprene_gloves'],
  [/butyl\b/i, 'butyl_gloves'],
  [/viton|fluoroelastomer|fkm\b/i, 'viton_gloves'],
  [/pvc\b|polyvinyl/i, 'pvc_gloves'],
  [/latex|natural rubber/i, 'latex_gloves'],
  [/glove|gants?|handschuh|guanto|wanten|rękawic|قفاز/i, 'gloves_general'],
  [/goggle|spectacles|schutzbrille|augenschutz|occhiali|bril|lunettes|نظارات|eye protection|eye[ -]shield/i, 'goggles'],
  [/face shield|facial|visier|gesichtsschild|gesichtsschutz|visiera|écran facial|visor|واقي الوجه/i, 'face_shield'],
  [/apron|tablier|schurze|grembiule|schort|مريلة/i, 'chemical_apron'],
  [/coverall|overall|combinaison|schutzanzug|schutzkleidung|tuta|بدلة/i, 'coverall'],
  [/lab[ -]?coat|blouse|kittel|camice/i, 'lab_coat'],
  [/half[ -]?mask|half[ -]?face|halbmaske|semimaschera|demi[- ]masque/i, 'half_mask'],
  [/full[ -]?mask|full[ -]?face|vollmaske|maschera piena|masque integral/i, 'full_mask'],
  [/breathing apparatus|isoliergerät|adduction d.air|scba|atemschutz|respirat|appareil respiratoire/i, 'respiratory_general'],
  [/dust mask|particulate|p2\b|p3\b|ffp2|ffp3|poussiere|staubmaske/i, 'dust_mask'],
  [/safety shoes|boots|stiefel|sicherheitsschuh|schutzstiefel|chaussures|scarpe|schoenen|حذاء|foot protection/i, 'safety_shoes'],
  [/hearing|ear plug|gehoerschutz|bouchons|oreilles|واذن/i, 'hearing_protection'],
  [/cryogenic|cold (?:insulat|resistant)|flussigstickstoff/i, 'cryo_gloves'],
  [/welding|schwei/i, 'welding_shield'],
];

/**
 * PPE required, read from sections 7-8 and from the P280 wording. Multi-language:
 * a German sheet says "Schutzhandschuhe/Augenschutz", a French one "lunettes de
 * sécurité", and the register stores platform keys either way.
 */
function ppeFor(text: string): string[] {
  const t = text.replace(/\s+/g, ' ');
  const out: string[] = [];
  for (const [re, key] of PPE_PATTERNS) {
    if (re.test(t) && !out.includes(key)) out.push(key);
  }
  if (out.length === 0 && /gloves|handschuhe|guanti|قفاز/i.test(t)) out.push('gloves_general');
  if (out.some(k => ['nitrile_gloves','neoprene_gloves','butyl_gloves','viton_gloves','pvc_gloves','latex_gloves','cryo_gloves'].includes(k))) {
    const i = out.indexOf('gloves_general'); if (i >= 0) out.splice(i, 1);
  }
  return out.slice(0, 12);
}


/**
 * The P-codes found on the sheet, expanded to their phrase text: P280 is written
 * "Wear protective gloves/protective clothing/eye protection/face protection", and
 * that slash list is exactly the PPE the supplier requires — so PPE detection runs
 * on real wording in the sheet language, not on the bare code.
 */
function pStatementsAsText(codes: string[]): string {
  const t: string[] = [];
  for (const c of codes) {
    if (!/^P2/.test(c)) continue;
    for (const lang of ['en', 'fr', 'de'] as const) {
      const v = clpText(c, lang as 'en' | 'fr');
      if (v) { t.push(v); break; }
    }
  }
  return t.join('\n');
}

/* ------------------------------------------------------------- main parsing */

/** Parse a PDF buffer: layout-aware, tolerant of any language and layout. */
export async function parseSdsPdf(buf: Buffer, opts: { section8Only?: boolean } = {}): Promise<SdsParseResult> {
  const layout = await extractSdsLayout(buf);
  return buildResult(layout, buf.length, opts.section8Only);
}

/** Parse pasted / OCR / extracted text (no geometry available). */
export function parseSdsText(raw: string): SdsParseResult {
  return buildResult(layoutFromText(raw), raw.length);
}

function buildResult(layout: SdsLayout, bytes: number, section8Only = false): SdsParseResult {
  const warnings: string[] = [];
  const notes: string[] = [];
  const align: SdsAlignment = alignSections(layout);
  const { bodies } = align;
  const s = (n: number) => bodies[n] ?? '';
  const anyOf = (...ns: number[]) => ns.map((n) => s(n)).filter(Boolean).join('\n');
  const flat = layout.text;

  const draft: Record<string, any> = {};

  /* --- is the document readable at all? ---------------------------------- */
  const scanned = looksScanned(layout);
  if (scanned) {
    warnings.push(
      `Aucun texte sélectionnable dans ce PDF (${layout.pages} page${layout.pages > 1 ? 's' : ''}) ` +
      '— c’est une numérisation. Passez-le par un OCR, ou utilisez « Coller le texte » : la FDS sera analysée avec les mêmes règles.',
    );
  }

  /* --- identity ----------------------------------------------------------- */
  const NAME_RE = /(?:product(?:'s)? name|trade ?name|name of (?:the )?(?:substance|product|preparation)|material identifier|product identifier|nom (?:du produit|de la substance|commercial)|designat(?:ion|ed) du produit|bezeichnung des stoffs|produktbezeichnung|nombre comercial|denominazione commerciale|productnaam|nazwa produktu|urun adi|اسم المنتج)\s*[:\-–]\s*(.+)/i;
  let name = clean(labeled(anyOf(1) || flat, NAME_RE), 160);
  if (!name) {
    name = clean(labeled(anyOf(1) || flat, /^\s*(?:product|material|substance|article|preparation|produkt|artikel|nom commercial|denominaci[oó]n)\s*[:\-–]\s*(.+)/i), 160);
  }
  if (!name) {
    // biggest font on page 1, ignoring header/footer bands and section titles
    const hero = layout.lines
      .filter((l) => l.page <= 1 && l.text.length >= 3 && l.text.length <= 90
        && !/sds|msds|safety data|fiche de donnees|datenblatt|page \d|\d{4}-\d{2}-\d{2}/i.test(l.text)
        && !looksLikeSectionTitle(l.text)
        && !/^\d{1,2}[.)]/.test(l.text)
        && !/^(?:cas|ec|n[°o]|no\.)\b/i.test(l.text))
      .sort((a, b) => b.size - a.size)[0];
    if (hero) name = clean(hero.text, 160);
  }
  if (!name) {
    for (const l of layout.lines.filter((x) => x.page === 1).slice(0, 40)) {
      if (/^(?:\d{1,2}[.)]|cas\b|formula|intended|supplier|emergency|issue|revision|page|sds|safety data|fiche|datenblatt|identification)/i.test(l.text)) continue;
      if (looksLikeSectionTitle(l.text)) continue;
      if (l.text.length >= 3 && l.text.length <= 90) { name = clean(l.text, 160); break; }
    }
  }
  if (name) draft.name_en = name.replace(/\s*\|\s*internal ref.*$/i, '');
  else warnings.push('Nom du produit non trouvé — à saisir à la main.');

  const casRaw = labeled(anyOf(1, 3) || flat, /(?:cas(?:\s*(?:number|no\.?|#|eines Stoffes))?|num[ée]ro cas|n° cas|cas[ -]nr|nr\.? cas)\s*[:\-#]\s*(.+)/i);
  let cas = '';
  if (casRaw) {
    const m = casRaw.match(/\b\d{2,7}-\d{2}-\d\b/);
    if (m) cas = m[0];
    else if (/mixture|gemisch|m[ée]lange|not applicable|n\.?a\.?|entf[äa]llt/i.test(casRaw)) cas = 'mixture';
  }
  const ingredients = extractIngredients(layout, s(3) || flat);
  if (!cas) {
    if (ingredients.length === 1) cas = ingredients[0].cas;
    else if (ingredients.length > 1) cas = 'mixture';
  }
  if (cas) draft.cas_number = cas;
  else warnings.push('Numéro CAS non trouvé — à saisir (ou « mixture »).');

  const formula = clean(labeled(anyOf(1, 3) || flat, /(?:molecular formula|formule (?:mol[ée]culaire|brute)|molek[üu]lformel|formul[ae] molecolare|formula molecular|moleculaire formule)\s*[:\-–]\s*(.+)/i), 40);
  if (formula && /^[A-Za-z0-9]/.test(formula) && !/^(?:—|-|n\/?a)$/i.test(formula)) draft.molecular_formula = formula.replace(/\s*\(.*\)$/, '');

  const intended = clean(labeled(anyOf(1) || flat, /(?:intended use|recommended use|use of the (?:substance|material)|utilisation (?:pr[ée]vue|recommand[ée]e)|verwendung|impiego|uso previsto|verwendungszweck|gebruik)\s*[:\-–]\s*(.+)/i), 300);
  if (intended) draft.notes = intended;

  const supplier = clean(labeled(anyOf(1) || flat, /(?:supplier(?:\s*\/\s*issuer)?|manufacturer|company(?:\s*(?:name|\/\s*undertaking))?|lieferant|hersteller|fournisseur|fabricante|produttore)\s*[:\-–]\s*(.+)/i), 160)
    .split(/\s+[—–]\s+/)[0].trim().slice(0, 120);
  if (supplier) notes.push(`Fournisseur cité dans la FDS : « ${supplier} » — vérifiez l'affectation ci-dessous.`);

  /* --- classification: nothing is dropped -------------------------------- */
  const codeScope = section8Only ? s(2) : (s(2) || anyOf(2, 15) || flat);
  const hAll = collectCodes(codeScope, 'H');
  if (!section8Only) for (const c of collectCodes(flat, 'H')) if (!hAll.includes(c)) hAll.push(c);
  const pPortee = anyOf(2, 7, 8);
  const pAll = collectCodes(section8Only ? s(2) : pPortee, 'P').filter(c => !c.startsWith('EUH'));
  // les conseils de prudence se lisent aussi ailleurs (§2.2, étiquette, §7-8) : la recherche large ne
  // vaut que si la section concernée n'en a rien rendu, sinon elle emprunterait des codes au transport
  if (!section8Only && !pAll.length) for (const c of collectCodes(flat, 'P')) if (!pAll.includes(c)) pAll.push(c);
  // un code peut manquer alors que la phrase, elle, est là : le libellé officiel est une preuve
  const phrH = section8Only ? [] : codesFromPhrases(codeScope || flat, 'H').filter(c => !hAll.includes(c));
  const phrP = codesFromPhrases(section8Only ? s(2) : (pPortee || flat), 'P').filter(c => !pAll.includes(c));
  if (phrH.length) {
    hAll.push(...phrH);
    notes.push(`${phrH.length} énoncé(s) de danger reconnus à leur libellé officiel alors que la FDS ne porte pas le code : ${phrH.join(', ')} — à confirmer sur l'étiquette du fût.`);
  }
  if (phrP.length) pAll.push(...phrP);

  const a = assess(section8Only ? hAll.filter(c => !c.startsWith('EUH')) : hAll);
  if (hAll.length) draft.h_statements = hAll;
  if (pAll.length) draft.p_statements = pAll;
  const CODE_CAP = 24;
  if (hAll.length > CODE_CAP) {
    notes.push(`${hAll.length} énoncés de danger dans ce document : la fiche imprimée n'en tient que ${CODE_CAP}, les plus sévères sont en tête — la liste complète reste dans le registre et dans le document source.`);
  }
  if (pAll.length > CODE_CAP) {
    notes.push(`${pAll.length} conseils de prudence dans ce document : seuls les ${CODE_CAP} premiers sont repris sur la fiche imprimée.`);
  }
  if (a.unknown.length) {
    notes.push(
      `${a.unknown.length} code(s) hors dictionnaire conservés tels quels : ${a.unknown.slice(0, 8).join(', ')} ` +
      `— phrase à saisir ou à valider sur l’onglet trilingue.`,
    );
  }
  if (!hAll.length && !scanned) warnings.push('Aucun énoncé de danger (H…) trouvé dans la section 2 — classification à vérifier à la main.');

  const ghFromCodes = classForCodes(hAll.filter(isKnownCode));
  const directClass = labeled(codeScope, /(?:classification|einstufung|clasificaci[óo]n|classificazione|classificatie|klasyfikacja)\s*[:\-–]\s*(.+)/i);
  draft.gh_class = mapClass(ghFromCodes) || (directClass ? mapClass(directClass) : '') || '';
  if (!draft.gh_class && (directClass || needsManualClass(ghFromCodes))) {
    notes.push(`Classification lue dans la FDS (« ${clean(directClass || ghFromCodes, 70)} ») sans équivalent direct dans la liste du registre — à choisir à la main.`);
  }

  // la mention imprimée par le fournisseur passe avant celle que les codes impliqueront : les
  // exceptions de catégorie existent, et c'est l'étiquette qui engage l'établissement
  const signalRaw = (labeled(codeScope, /(?:signal word|gefahrenhinweis|mot d.?alerte|(?:mention\s+d.)?avertissement|se[ñn]al de (?:advertencia|peligro)|istituzioni|avvertenza|signaalwoord|ostrzeżenie)\s*[:\-–]?\s*(.*)/i) ?? '').trim();
  const sw = signalRaw.toLowerCase();
  const swDanger = /^(?:danger|gefahr|peligro|pericolo|gevaar|zagrożenie|perigo|hvar|خطر)\b/i.test(sw);
  const swWarning = /^(?:warning|attention|achtun|advertencia|avvertenza|waarschuwing|ostrzeżenie|precau[çc][ãa]o|obere?gtighed|تحذير)\b/i.test(sw);
  draft.signal_word = swDanger ? 'Danger'
    : swWarning ? 'Warning'
      : section8Only ? '' : a.signal === 'Danger' ? 'Danger' : a.signal === 'Warning' ? 'Warning' : '';
  if (signalRaw && !swDanger && !swWarning && !/^(?:—|-|n\/?a|none|aucun)/i.test(signalRaw) && a.signal) {
    notes.push(`Mention d'avertissement lue dans la FDS (« ${clean(signalRaw, 40)} ») hors des deux mentions du CLP — c'est celle que les énoncés impliquent qui est retenue.`);
  }

  if (a.pictos.length) draft.pictograms = a.pictos;
  if (a.sev) draft.hazard_level = a.sev;
  const nf = nfpaFor(hAll);
  draft.nfpa_h = nf.h; draft.nfpa_f = nf.f; draft.nfpa_r = nf.r;
  const group = groupFor(hAll, draft.name_en ?? '', draft.molecular_formula ?? '');
  if (group) draft.reactivity_group = group;

  /* --- properties -------------------------------------------------------- */
  const junkValue = junkish;
  const props = anyOf(9) || flat;
  // « Aspect : liquide » et « Couleur : brun » sont deux cases du même paragraphe 9, mais le registre
  // n'a qu'une ligne « aspect » — et c'est elle que la fiche imprimée découpe pour sa case couleur.
  // Les deux sont donc lus séparément, puis recollés dans l'ordre « couleur, état » que la fiche attend.
  const aspectVu = propValue(props, PHYS.aspect, 120);
  const couleurVue = propValue(props, PHYS.couleur, 60);
  const odeurVue = propValue(props, PHYS.odeur, 120);
  const couleur = couleurVue && !junkValue(couleurVue) && !PHYS.aspect.test(couleurVue)  ? couleurVue : '';
  const aspect = aspectVu && !junkValue(aspectVu) ? aspectVu : '';
  // le fournisseur qui écrit « Aspect / Couleur : liquide incolore » ne donne pas deux valeurs :
  // la couleur est déjà dans l'aspect, et la répéter tromperait la fiche imprimée
  const dite = !!aspect && !!couleur && aspect.toLowerCase().includes(couleur.toLowerCase());
  const apparu = dite ? aspect : [couleur, aspect].filter(Boolean).join(', ')
    || (aspectVu ?? '') || (couleurVue ?? '');
  if (apparu && !junkValue(apparu)) draft.appearance = apparu;
  const odeurNette = odeurVue && ODEUR_ABSENTE.test(odeurVue)
    ? (ODEUR_ABSENTE_FR.test(odeurVue) ? 'Inodore' : 'Odourless')
    : odeurVue;
  if (odeurNette && !junkValue(odeurNette)) draft.odor = odeurNette;
  const state = physicalStateFor([apparu, props].join(' '));
  if (state) draft.physical_state = state;
  if (couleurVue && junkValue(couleurVue)) notes.push(`« ${clean(couleurVue, 30)} » annoncé comme couleur dans la FDS : rien à porter sur la fiche tant que le fournisseur n'a pas mesuré.`);

  const ph = props.match(/\bp[hH]\s*[:=]?\s*(\d{1,2}(?:[.,]\d{1,2})?)\b/)?.[1];
  if (ph) notes.push(`pH lu dans la FDS : ${ph} — le registre n’a pas encore de champ pour ce paramètre.`);
  const flash = labeled(props, /(?:flash point|point d.eclair|flammpunkt|punto de inflamaci[oó]n|punto di infiammabilit[aà]|vlampunt|punkt zapłonu)\s*[:\-–]?\s*(.+)/i);
  if (flash) notes.push(`Point d'éclair lu dans la FDS : ${clean(flash, 40)} — à reporter si vous suivez ce critère.`);

  /* --- rangement et déchet : deux cases du registre que toute FDS remplit ─ */
  // Le registre a une plage de température et un code déchet ; la fiche de poste et le tableau
  // mensuel les impriment ; l'import ne les lisait jamais, et les deux cases restaient vides à vie.
  // La consigne de température se reconnaît à sa ligne, pas à sa rubrique : les FDS françaises non
  // accentuées (numérisées, recopiées) égarent l'alignement de section, et le « 10–30 °C » est alors
  // perdu. Les lignes qui parlent de stockage, de conservation ou de gel sont donc prises dans tout le
  // document, puis la rubrique 7 sert de filet pour les consignes écrites sans ce mot.
  const motsConsigne = /(?:storage|stockage|conservation|lagerung|aufbewahrung|almacenamiento|conservazione|opslag|przechowywanie|temp[ée]rature|temperature|freeze|frost|gel\b)/i;
  const lignesConsigne = flat.split(/\r?\n/).filter(l => motsConsigne.test(l));
  const zoneConsigne = [lignesConsigne.join("\n"), s(7)].filter(Boolean).join("\n").slice(0, 4000);
  const N = "([+-]?\\d{1,3}(?:[.,]\\d{1,2})?)";
  const U = "\\s*°?\\s*([CF])?";
  const SEP = "(?:\\s*(?:a\\s+|\\b(?:à|to|and|et|bis|und)\\b\\s*|jusqu.?\\s*[àa]\\s+)|\\s*[-–—]\\s*)";
  const versC = (v: string, u: string) => {
    const n = Number(String(v).replace(",", "."));
    if (!Number.isFinite(n)) return null;
    return String(u).toLowerCase() === "f" ? Math.round((((n - 32) * 5) / 9) * 10) / 10 : Math.round(n * 10) / 10;
  };
  const plage = zoneConsigne.match(new RegExp(`${N}${U}${SEP}${N}\\s*°?\\s*([CF])\\b`, "i"));
  let luF = false;
  if (plage) {
    const unite = (plage[2] ?? plage[4]) as string;
    const bas = versC(plage[1], unite);
    const haut = versC(plage[3], plage[4]);
    luF = /f/i.test(unite) || /f/i.test(plage[4]);
    if (bas !== null && haut !== null && haut > bas && haut - bas < 400) {
      draft.temp_min = bas;
      draft.temp_max = haut;
    }
  }
  if (draft.temp_min === undefined || draft.temp_max === undefined) {
    const seule = draft.temp_max === undefined
      ? zoneConsigne.match(new RegExp(`(?:max(?:imum)?(?:\\s+temperature)?|ne pas d[ée]passer|do not (?:exceed|store above)|nicht [üu]ber|below|under|au[- ]?dessus de|inf[ée]rieure?[àa]|maximale)\\s*[:\-–]?\\s*\\+?${N}\\s*°?\\s*([CF])\\b`, "i"))
      : null;
    const basse = draft.temp_min === undefined
      ? zoneConsigne.match(new RegExp(`(?:min(?:imum)?(?:\\s+temperature)?|not below|do not store below|ne pas descendre en[- ]dessous de|minimale)\\s*[:\-–]?\\s*\\+?${N}\\s*°?\\s*([CF])\\b`, "i"))
      : null;
    if (seule) { draft.temp_max = versC(seule[1], seule[2]); luF = luF || /f/i.test(seule[2]); }
    if (basse) { draft.temp_min = versC(basse[1], basse[2]); luF = luF || /f/i.test(basse[2]); }
  }
  // « protéger du gel » est une exigence chiffrable : 0 °C, pas une supposition sur le produit
  if (draft.temp_min === undefined && /(?:prot[ée]ger du gel|[àa] l.?abri du gel|keep (?:container )?from freezing|do not freeze|protect from freezing|vor Frost sch[üu]tzen|no exponer a heladas)/i.test(zoneConsigne)) {
    draft.temp_min = 0;
    notes.push("Température minimale lue dans la consigne « protéger du gel » de la FDS : 0 °C porté comme borne basse.");
  }
  if (draft.temp_min !== undefined && draft.temp_max !== undefined && Number(draft.temp_max) <= Number(draft.temp_min)) {
    delete draft.temp_min;
    delete draft.temp_max;
    warnings.push("Plage de température de lecture douteuse dans la FDS (borne haute inférieure ou égale à la borne basse) : rien n'a été porté, à vérifier sur le document.");
  } else if (luF && (draft.temp_min !== undefined || draft.temp_max !== undefined)) {
    notes.push(`Plage de stockage lue en degrés Fahrenheit et convertie en Celsius (${draft.temp_min ?? "—"} à ${draft.temp_max ?? "—"} °C) — le registre se remplit en Celsius.`);
  }

  const dechet = s(13) || flat;
  const codeDechet = dechet.match(/(?:e\.?w\.?c\.?|d[ée]chets?|abfallschl[üu]ssel|c[óo]digo de residuo|codice rifiuto|afvalcode|kod odpadow|waste (?:code|classification))\D{0,28}?((?:\d{2}\s*){2}\d{2}\s*\*?)/i)?.[1];
  if (codeDechet) draft.waste_code = codeDechet.replace(/\s+/g, " ").replace(/\s*\*\s*$/, "*").trim();

  const transport = anyOf(14) || flat;
  const un = transport.match(/\bUN\s?(\d{4})\b/)?.[1];
  if (un) draft.un_number = `UN${un}`;
  const pg = transport.match(/(?:packing group|groupe d.?emballage|verpackungsgruppe|grupo de embalaje|gruppo di imballaggio|verpakkingsgroep|grupa pakowania)\s*[:\s]*\b(I{1,3}|[1-3])\b/i)
    ?? transport.match(/\bPG\s(I{1,3})\b/);
  if (pg) {
    const map: Record<string, string> = { '1': 'PG I', '2': 'PG II', '3': 'PG III' };
    const v = pg[1].toUpperCase();
    draft.packing_group = map[v] ?? `PG ${v}`;
  }

  /* --- measures, with the offline CLP sentence library ------------------- */
  const cap = (t: string, n: number) => clean(t.replace(/\n{2,}/g, '\n'), n) || '';
  const trStat = { covered: 0, total: 0 };
  const tr = (t: string, n: number) => {
    const src = cap(t, n);
    if (!src) return { en: '', fr: '', ar: '' };
    // Decided block by block: a sheet with French headings can carry English section
    // text (and the reverse), so the document language is not the criterion.
    if (isFrenchProse(src)) {
      const counted = translateText(src, 'fr');
      trStat.covered += counted.total; trStat.total += counted.total;
      return { en: align.lang === 'fr' ? '' : src, fr: src, ar: '' };
    }
    const res = translateText(src, 'fr');
    trStat.covered += res.covered; trStat.total += res.total;
    // Never copy the source language into the French slot. If not one sentence is a
    // known CLP phrase the field stays empty (the FDS simplifiée then prints its own
    // French wording instead of a patchwork, and « Compléter FR » fills it for real);
    // a partially covered block is stored for review, since the renderer filters it.
    return { en: src, fr: res.covered > 0 ? res.text : '', ar: '' };
  };
  if (s(4)) draft.first_aid = tr(s(4), 1500);
  if (s(5) || s(6)) draft.emergency = { spill: tr(s(6), 1500), fire: tr(s(5), 1500) };
  if (s(12)) draft.environmental = tr(s(12), 1500);
  if (s(13)) draft.disposal_method = tr(s(13), 1500);
  // beaucoup de FDS écrivent la rubrique 7 en un seul bloc : « Manipulation : … Rangement : …
  // Matériaux incompatibles : … ». Recopier le bloc entier faisait entrer les consignes de
  // manipulation et d'incompatibilité dans la case « rangement » du registre. On garde le segment
  // qui parle de rangement — et le bloc entier quand la FDS ne nomme pas ce libellé.
  const rangement = segmentDepuis(s(7) ?? "",
    /storage\s+(?:conditions?|requirements?)|conditions?\s+de\s+(?:stockage|conservation)|rangement|lager(?:ung|bedingungen)|aufbewahrungsbedingungen|condiciones?\s+de\s+almacenamiento|almacenamiento|condizioni\s+di\s+(?:stoccaggio|conservazione)|opslag|voorwaarden\s+voor\s+opslag|warunki\s+(?:przechowywania|magazynowania)/i);
  if (rangement) draft.storage_notes = rangement;
  else if (s(7)) draft.storage_notes = cap(s(7), 600);
  if (trStat.total) {
    notes.push(
      `Traduction FR automatique : ${trStat.covered}/${trStat.total} phrases reconnues dans la bibliothèque de phrases normalisées` +
      (trStat.covered < trStat.total ? ' ; le reste est conservé dans la langue source et signalé à traduire (bouton « Compléter FR/AR »).' : '.'),
    );
  }

  /* --- PPE (and the ISO 7010 obligation signs it implies) --------------- */
  const ppe = ppeFor(section8Only ? anyOf(8) : `${anyOf(8)} ${s(7)} ${pStatementsAsText(pAll)}`);
  if (ppe.length) draft.ppe = ppe;

  /* --- report ------------------------------------------------------------ */
  const placed = align.sections.map((x) => x.n).sort((x, y) => x - y);
  const missing = Array.from({ length: 16 }, (_, i) => i + 1).filter((n) => !placed.includes(n));
  const inferred = align.sections.filter((x) => x.inferred).map((x) => x.n);
  if (align.found.length < 8 && !scanned) {
    warnings.push(
      `${align.found.length}/16 titres de section reconnus (langue détectée : ${align.lang.toUpperCase()})` +
      (missing.length ? ` — sans titre : ${missing.join(', ')}` : '') +
      '. Les champs manquants ont été cherchés dans tout le document : vérifiez chaque valeur.',
    );
  } else if (missing.length) {
    notes.push(
      `Sections sans titre reconnu : ${missing.join(', ')}` +
      (inferred.length ? ` — §${inferred.join('/')} reconstituées par signature de contenu.` : '.'),
    );
  }
  if (align.found.length < 16 && !scanned && !missing.length && !inferred.length) {
    notes.push(`Feuille sans numérotation explicite : ${align.found.length} titres reconnus sur 16, le reste mappé par contenu.`);
  }

  // the product identifier is deliberately not translated (CLP art. 1.1.2)
  if (draft.name_en && !draft.name_fr) {
    notes.push('Dénomination commerciale conservée à l’identique en FR/AR (article 1.1 du CLP : l’identificateur du produit ne se traduit pas). Saisissez le nom générique si vous en avez un.');
  }

  const fillable = ['name_en', 'cas_number', 'gh_class', 'signal_word', 'h_statements'];
  const gaps = fillable.filter((k) => draft[k] === undefined || (Array.isArray(draft[k]) && !draft[k].length) || draft[k] === '');
  if (gaps.length) warnings.push(`Non renseigné automatiquement : ${gaps.join(', ')} — à contrôler avant l’enregistrement.`);

  return {
    draft,
    ingredients,
    warnings,
    notes,
    meta: {
      chars: layout.chars,
      pages: layout.pages,
      sections: placed,
      placed,
      missing,
      inferred,
      coverage: placed.length,
      language: align.lang,
      scanned,
      unresolved_h: a.unknown,
      unresolved_p: pAll.filter((c) => !isKnownCode(c)),
      translation: trStat.total ? { lang: 'fr', covered: trStat.covered, total: trStat.total } : null,
    },
  };
}

/* ------------------------------------------------------------- ingredients */

function extractIngredients(layout: SdsLayout, s3: string): ParsedIngredient[] {
  const inThree = layout.lines.filter((l) => /\d{2,7}-\d{2}-\d/.test(l.text) && (!s3 || s3.includes(l.text.slice(0, 60))));
  let rows = rowsWithCas(inThree);
  if (rows.length < 2) rows = rowsWithCas(layout.lines.filter((l) => /\d{2,7}-\d{2}-\d/.test(l.text)));
  const out = rows
    .filter((r) => r.cas && r.name)
    .slice(0, 30)
    .map((r) => ({ name: clean(r.name, 160), cas: r.cas, min_pct: (r.min || '').replace(',', '.'), max_pct: (r.max || '').replace(',', '.') }));
  if (out.length) return out;
  return legacyIngredients(s3 || layout.text);
}

function legacyIngredients(text: string): ParsedIngredient[] {
  const CAS_RE = /\b(\d{2,7}-\d{2}-\d)\b/;
  const out: ParsedIngredient[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(CAS_RE);
    if (!m) continue;
    const cas = m[1];
    if (seen.has(cas)) continue;
    let name = lines[i].slice(0, m.index).replace(/[|•\-–:;,]+$/, '').trim();
    if (name.length < 3) name = (lines[i - 1] ?? '').replace(/[|•\-–:;]+$/, '').trim();
    if (!name || name.length < 3 || name.length > 160 || /^\W+$/.test(name)) continue;
    if (/formula|molecular weight|trade secret|proprietary/i.test(name) && !/acid|chloride|hydroxide/i.test(name)) continue;
    const range = lines[i].match(/(\d{1,3}(?:[.,]\d+)?)\s*[-–]\s*(\d{1,3}(?:[.,]\d+)?)\s*%/);
    const single = lines[i].match(/(\d{1,3}(?:[.,]\d+)?)\s*%/);
    seen.add(cas);
    out.push({
      name: name.replace(/\bCAS\b.*$/i, '').trim(),
      cas,
      min_pct: range ? range[1].replace(',', '.') : single ? single[1].replace(',', '.') : '',
      max_pct: range ? range[2].replace(',', '.') : single ? single[1].replace(',', '.') : '',
    });
    if (out.length >= 30) break;
  }
  return out;
}
