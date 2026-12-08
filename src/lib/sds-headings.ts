/*
 * SDS section recognition, independent of language and of regulation vintage.
 *
 * Real supplier sheets differ in three ways that break a naive heading search:
 *   • the language (a Tunisian plant gets FR from Brenntag, EN from a UK trader,
 *     DE from a German producer, IT/ES/PL/TR from the rest of the group);
 *   • the layout vintage — REACH Annex II has 16 numbered sections, the pre-2004
 *     91/155/EEC sheets and the ANSI Z400.1 sheets number and word them
 *     differently, and some producers print "SECTION 3" while others print only
 *     "3." or nothing at all;
 *   • the heading may not be a single line (the number sits in its own table cell).
 *
 * So a section is identified by *name* against an alternation of the legal titles
 * in 9 languages, the printed number is used only as a bonus cue, and the
 * sections are then validated as an increasing chain (dynamic programming) so a
 * table of contents, a repeated page header or a stray "2." in body text cannot
 * win. Sections whose heading was still missed are recovered from the *content*
 * signatures of the six sections the register actually consumes.
 */
import type { SdsLayout, SdsLine } from './sds-layout';
import { headingScore } from './sds-layout';

export type SdsLang = 'en' | 'fr' | 'de' | 'es' | 'it' | 'nl' | 'pl' | 'tr' | 'ar' | 'other';

/** FR / EN titles shown in the upload report. */
export const SDS_TITLES: { n: number; fr: string; en: string }[] = [
  { n: 1, fr: 'Identification de la substance/du mélange et de la société/l’entreprise', en: 'Identification of the substance/mixture and of the company/undertaking' },
  { n: 2, fr: 'Identification des dangers', en: 'Hazards identification' },
  { n: 3, fr: 'Composition/informations sur les composants', en: 'Composition/information on ingredients' },
  { n: 4, fr: 'Mesures de premiers secours', en: 'First-aid measures' },
  { n: 5, fr: 'Mesures de lutte contre l’incendie', en: 'Fire-fighting measures' },
  { n: 6, fr: 'Mesures en cas de dispersion accidentelle', en: 'Accidental release measures' },
  { n: 7, fr: 'Manipulation et stockage', en: 'Handling and storage' },
  { n: 8, fr: 'Contrôles de l’exposition/protections individuelles', en: 'Exposure controls/personal protection' },
  { n: 9, fr: 'Propriétés physiques et chimiques', en: 'Physical and chemical properties' },
  { n: 10, fr: 'Stabilité et réactivité', en: 'Stability and reactivity' },
  { n: 11, fr: 'Informations toxicologiques', en: 'Toxicological information' },
  { n: 12, fr: 'Informations écologiques', en: 'Ecological information' },
  { n: 13, fr: 'Informations relatives à l’élimination', en: 'Disposal considerations' },
  { n: 14, fr: 'Informations relatives au transport', en: 'Transport information' },
  { n: 15, fr: 'Informations réglementaires', en: 'Regulatory information' },
  { n: 16, fr: 'Autres informations', en: 'Other information' },
];

/**
 * One alternation per language, using the *legal* wording of REACH Annex II
 * (Reg. 2020/878), of the superseded 1991/1999 layouts and of ANSI Z400.1 —
 * variants are ORed because SDS producers abbreviate titles.
 */
const TITLES: { n: number; alts: Record<SdsLang, string> }[] = [
  { n: 1, alts: {
    fr: 'identification de la substance|identification du produit|identification de la preparation|designation du produit|produit',
    en: 'identification of the (substance|product|chemical|mixture)|product and company identification|product identifier|chemical product and company',
    de: 'bezeichnung|firmenbezeichnung|angaben zum produkt|produktidentifikation',
    es: 'identificacion del (producto|la sustancia|la mezcla)|identificacion de la sustancia',
    it: 'identificazione della (sostanza|miscela|preparazione)|identificazione del prodotto',
    nl: 'identificatie van de (stof|het mengsel)|identificatie van het produkt|productidentificatie',
    pl: 'identyfikacja substancji|identyfikacja mieszaniny|identyfikacja produktu',
    tr: 'madde karisimin ve sirketin kimligi|urun ve sirket kimligi|tanitim',
    ar: 'تحديد المادة|تحديد المنتج|هوية المادة|التعريف',
    other: '' } },
  { n: 2, alts: {
    fr: 'identification des dangers|elements d etiquetage|classification|dangers',
    en: 'hazards? identification|label elements|classification|potential hazards|other hazards|alert elements',
    de: 'kennzeichnung|mogliche gefahren|gefahreninformation|gefahreneinstufung|gefahren',
    es: 'identificacion de los (peligros|productos quimicos)|informacion sobre los peligros',
    it: 'identificazione dei (pericoli|rischi)|elementi di etichettatura',
    nl: 'mogelijke gevaren|mogelijke risico|identificatie van de gevaren|gefahren',
    pl: 'identyfikacja zagrozen|elementy etykiety|zagrozenia',
    tr: 'zararlarin tanitimi|tehlikelerin tanimlanmasi|işaretler',
    ar: 'تحديد الأخطار|بيانات بطاقة التحذير|البيانات التحذيرية',
    other: '' } },
  { n: 3, alts: {
    fr: 'composition',
    en: 'composition|information on ingredients|information on components|ingredients',
    de: 'zusammensetzung|bestandteil|ingredien',
    es: 'composicion|informacion sobre los (componentes|ingredientes)',
    it: 'composizione|informazioni sugli (ingredienti|componenti)',
    nl: 'samenstelling|informatie over de (bestanddelen|componenten)',
    pl: 'sklad|informacja o skladnikach',
    tr: 'bilesimi|icerik hakkinda bilgi',
    ar: 'التركيب|التركيب / معلومات عن المكونات',
    other: '' } },
  { n: 4, alts: {
    fr: 'premiers secours|secourisme',
    en: 'first[ -]?aid',
    de: 'erste hilfe|erste hilfe|ersthilfe',
    es: 'primeros auxilios',
    it: 'primo soccorso',
    nl: 'eerste[ -]hulp',
    pl: 'pierwszej pomocy',
    tr: 'ilk yardim',
    ar: 'الإسعافات الأولية',
    other: '' } },
  { n: 5, alts: {
    fr: 'lutte contre l.incendie|mesures d extinction|incendie',
    en: 'fire[ -]?fighting|fire fighting measures',
    de: 'brandbekampfung|loschma|brand|feuer',
    es: 'lucha contra (el )?incendio|medidas contra incendios',
    it: 'mezzi di (estinzione|lotta contro gli incendi)|lotta contro l.incendio',
    nl: 'brandbestrijding|maatregelen bij brand',
    pl: 'gaszenie pozaru|postepowanie w razie pozaru',
    tr: 'yanginla mucadele',
    ar: 'مكافحة الحريق|مكافحة الحرائق',
    other: '' } },
  { n: 6, alts: {
    fr: 'dispersion accidentelle|fuite accidentelle|lutte contre les pollutions|accidentelle',
    en: 'accidental release|spill(age)? (control|clean)|release measures',
    de: 'unbeabsichtigt|freisetzung|umweltgef',
    es: 'derrames|vertido|liberacion accidental|medidas que deben tomarse',
    it: 'fuoriuscita accidentale|dispersione accidentale|precauzioni personali',
    nl: 'accidentele looslozing|vrijkomen',
    pl: 'niezamierzonego uwolnienia|postepowanie w przypadku',
    tr: 'kaza sonucu yayilma|tedbirler',
    ar: 'التسرب العرضي|الانبعاث العرضي|التسربات',
    other: '' } },
  { n: 7, alts: {
    fr: 'manipulation et stockage|pr.cautions d emploi|stockage',
    en: 'handling and storage|handling|storage',
    de: 'handhabung|lagerung',
    es: 'manipulacion y almacenamiento|manipulacion|almacenamiento',
    it: 'manipolazione e immagazzinamento|precauzioni|stoccaggio',
    nl: 'hantering en opslag|opslag',
    pl: 'magazynowanie|postepowanie z substancjami',
    tr: 'ellegme ve depolama|tasima|depolama',
    ar: 'المناولة والتخزين|التداول والتخزين|التخزين',
    other: '' } },
  { n: 8, alts: {
    fr: 'controles? de.l.exposition|protections individuelles|equipements de protection|mesures de protection',
    en: 'exposure control|personal protection|protective measures|occupational exposure',
    de: 'personliche|schutzausrust|schutzmassnahme|arbeitshygiene|begrenzung und uberwachung|exposition',
    es: 'controles de la exposicion|proteccion individual|medidas de control',
    it: 'controlli dell.esposizione|protezione individuale|misure di protezione',
    nl: 'blootstellingscontroles|persoonlijke bescherming|maatregelen',
    pl: 'kontrola narazenia|srodki ochrony indywidualnej',
    tr: 'maruz kalma kontrolleri|kisisel koruyucu donanim',
    ar: 'مراقبة التعرض|الوقاية الشخصية|معدات الوقاية الشخصية',
    other: '' } },
  { n: 9, alts: {
    fr: 'proprietes physiques|physico[ -]?chimiques',
    en: 'physical and chemical|physical[ /]chemical|physical properties',
    de: 'physikalische|eigenschaften|zubereitungsdaten|prufung|stoffdaten',
    es: 'propiedades fisicas y quimicas|datos fisicos',
    it: 'proprieta fisiche e chimiche|caratteristiche',
    nl: 'fysische en chemische|fysische eigenschappen',
    pl: 'wlaściwości fizyczne i chemiczne',
    tr: 'fiziksel ve kimyasal|fiziksel.kimyasal',
    ar: 'الخصائص الفيزيائية',
    other: '' } },
  { n: 10, alts: {
    fr: 'stabilite et reactivite|reactivite',
    en: 'stability and reactivity|stability|reactivity|hazardous reactions',
    de: 'stabilitat|reaktivitat',
    es: 'estabilidad y reactividad',
    it: 'stabilita e reattivita',
    nl: 'stabiliteit en reactiviteit',
    pl: 'stabilnosc i reaktywnosc',
    tr: 'kararlilik ve reaktivite',
    ar: 'الثبات والنشاط|الثبات والتفاعلية',
    other: '' } },
  { n: 11, alts: {
    fr: 'toxicologiques|toxicologie|effets toxiques',
    en: 'toxicolog|toxicological information|health[ -]effect',
    de: 'toxikolog',
    es: 'informacion toxicologica|toxicologia',
    it: 'informazioni tossicologiche|tossicologia',
    nl: 'toxicologische|toxikologie',
    pl: 'informacje toksykologiczne',
    tr: 'toksikolojik',
    ar: 'المعلومات السمية|السمية',
    other: '' } },
  { n: 12, alts: {
    fr: 'ecologiques|ecologie|effets sur.l.environnement',
    en: 'ecological|ecotoxicolog|environmental (effects|hazard)',
    de: 'okologische|angaben zur okologie|okotoxikologie',
    es: 'informacion ecologica|ecologia',
    it: 'informazioni ecologiche|ecologia',
    nl: 'ecologische|ecologie',
    pl: 'informacje ekologiczne',
    tr: 'ekolojik',
    ar: 'المعلومات البيئية|البيئة',
    other: '' } },
  { n: 13, alts: {
    fr: 'elimination|dechets|traitement des dechets',
    en: 'disposal|discard|waste treatment|disposal considerations',
    de: 'entsorgung|abfall',
    es: 'eliminacion|consideraciones relativas|tratamiento de residuos',
    it: 'smaltimento|considerazioni sullo smaltimento',
    nl: 'verwijdering|aanwijzingen voor',
    pl: 'utylizacja|postanowienia dotyczace',
    tr: 'bertaraf',
    ar: 'التخلص|اعتبارات التخلص|النفايات',
    other: '' } },
  { n: 14, alts: {
    fr: 'transport|transport routier|adr',
    en: 'transport',
    de: 'transport|beforderungs',
    es: 'transporte|informacion relativa al transporte',
    it: 'trasporto|informazioni sul trasporto',
    nl: 'transport|vervoer',
    pl: 'transport',
    tr: 'tasimacilik|ulasim',
    ar: 'النقل|معلومات النقل',
    other: '' } },
  { n: 15, alts: {
    fr: 'reglementaire|reglementation|dispositions',
    en: 'regulatory|other regulations|safety, health and environmental',
    de: 'rechtsvorschrift|vorschrift|regulatorisch|rechtsgebiet',
    es: 'reglamentacion|informacion reglamentaria|normativa',
    it: 'normativa|informazioni sulla regolamentazione|regolamentazione',
    nl: 'regelgeving|wetgeving',
    pl: 'przepisy prawne|informacje dotyczace przepisow',
    tr: 'mevzuat|duzenlemeler',
    ar: 'الأنظمة|المعلومات الرقابية|التشريعات',
    other: '' } },
  { n: 16, alts: {
    fr: 'autres informations|informations supplementaires|abreviations',
    en: 'other information|additional information|abbreviations|revision',
    de: 'sonstige|weitere angaben',
    es: 'otras informaciones|otra informacion',
    it: 'altre informazioni',
    nl: 'overige (gegevens|informatie)|andere gegevens',
    pl: 'inne informacje',
    tr: 'diger bilgiler|other information',
    ar: 'معلومات أخرى|بيانات أخرى',
    other: '' } },
];

const PCTN = (s: string) => (s || '').replace(',', '.');

/* ───────────────────────────────────────────────────────── normalisation */

/** lower-case, no accents, no punctuation, single spaces — matchers use this. */
export function normLine(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’‘`]/g, "'")
    .replace(/[/|&–—-]+/g, ' ')
    .replace(/[^a-z0-9\u0600-\u06ff ]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const ALT: { n: number; re: Record<string, RegExp> }[] = TITLES.map((t) => {
  const re: Record<string, RegExp> = {};
  for (const [lang, alts] of Object.entries(t.alts)) {
    const cleaned = alts
      .split('|')
      .map((a) => normLine(a).replace(/[.*+?^${}()$[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'))
      .filter(Boolean);
    if (cleaned.length) re[lang] = new RegExp(`(?:${cleaned.join('|')})`, 'i');
  }
  return { n: t.n, re };
});

const NUM_RE = /^\s*(?:section|abschnitt|kapitel|partie|paragraf|rubrique|parte|deel|sezion|b.l.m|пункт)?\s*(\d{1,2})\s*[.)\s:]/i;
const NUMBER_ONLY = /^\s*(\d{1,2})\s*[.)]?\s*$/;

/** True when a line reads as a numbered/clause title of any language (used to
 *  reject heading lines when guessing the product name from typography). */
export function looksLikeSectionTitle(text: string): boolean {
  const t = normLine(text);
  if (!t || t.length > 120) return false;
  return ALT.some((a) => Object.values(a.re).some((re) => re.test(t)));
}

/** Which language are the headings in? Uses alias hits across all 16 sections. */
export function detectLanguage(lines: SdsLine[]): { lang: SdsLang; hits: Record<string, number> } {
  const hits: Record<string, number> = {};
  for (const l of lines) {
    const t = normLine(l.text);
    if (t.length > 120) continue;
    for (const a of ALT) {
      for (const [lang, re] of Object.entries(a.re)) {
        if (re.test(t)) hits[lang] = (hits[lang] ?? 0) + 1;
      }
    }
  }
  const order = (Object.entries(hits).sort((x, y) => y[1] - x[1])[0]?.[0] ?? 'other') as SdsLang;
  return { lang: order, hits };
}

export interface SdsSection {
  n: number;
  /** index in `layout.lines` of the heading line, -1 when the section was inferred */
  at: number;
  page: number;
  score: number;
  inferred: boolean;
}
export interface SdsAlignment {
  sections: SdsSection[];
  found: number[];
  lang: SdsLang;
  /** body text per section, heading excluded */
  bodies: Record<number, string>;
  scanned: boolean;
  coverage: number;
}

/**
 * Content signatures for the six sections the register consumes. Used when the
 * heading itself is unreadable: a run of lines carrying these terms is enough to
 * place the section, and the result is marked `inferred`.
 */
const BODY_SIG: Record<number, RegExp> = {
  2: /\bh[234]\d\d\b|\bsignal word\b|mot d.alerte|gefahrenhinweis|pictogram|mention de danger|dangerousness determination|classification code/i,
  3: /\b\d{2,7}-\d{2}-\d\b|\bcas\b|\bec number\b|\bweight[ %]|\bgewicht|\bconcentration/i,
  4: /\bfirst[ -]?aid|premiers secours|erste[ -]hilfe|in case of (swallowing|inhalation|eye contact)|after (swallowing|inhalation)|Verschlucken|yeux: rincer|rinse (eyes|mouth)/i,
  8: /\b(gloves|googles?|goggle|respirat|protective|schutzhandschuhe|dpi|epi)\b|\blimite? valeur|grenzwert|tlv|oel|pel\b|vg80|aigis/i,
  9: /\b(ph|flash point|point d.eclair|flammpunkt|boiling (point|range)|density|masse volumique|dichte|solubility|loeslichkeit|vapor pressure|viscosité)\b/i,
  14: /\b(un ?\d{4}|adr|r?id|imdg|iata|dot|packing group|verpackungsgruppe|transport (mode|class)|no.?\s?de l.?ONU)\b/i,
};

/** Align heading candidates into an increasing chain of the 16 canonical slots. */
export function alignSections(layout: SdsLayout): SdsAlignment {
  const { lines, medianSize } = layout;
  const lang = detectLanguage(lines).lang;

  interface Cand { i: number; n: number; score: number }
  const cands: Cand[] = [];
  lines.forEach((line, i) => {
    const t = normLine(line.text);
    if (!t || t.length > 140) return;
    const mNum = t.match(NUM_RE) ? Number(t.match(NUM_RE)![1]) : null;
    const onlyNum = t.match(NUMBER_ONLY) ? Number(t.match(NUMBER_ONLY)![1]) : null;
    const printed = mNum ?? onlyNum;
    for (const a of ALT) {
      let alias = 0;
      const rePrimary = a.re[lang] ?? a.re.en;
      if (rePrimary?.test(t)) alias += 2;
      if (alias < 2) for (const re of Object.values(a.re)) if (re.test(t)) { alias += 1; break; }
      const numberOk = printed === a.n;
      if (!alias && !numberOk) continue;
      // number + no recognisable title: accept only a short, title-shaped line
      // ("1 IDENTIFICATION" from an abbreviated sheet) so body prose starting with
      // a figure cannot win an anchor.
      const titleLike = line.text.trim().length <= 70 && !/[.!?]\s*$/.test(line.text.trim())
        && (line.text === line.text.toUpperCase() || /^[^a-z]{0,4}[A-Z0-9]/.test(line.text.trim()));
      if (numberOk && !alias && !(titleLike || onlyNum === a.n)) continue;
      let sc = headingScore(line, medianSize, alias);
      if (numberOk) sc += 4;
      if (!alias && numberOk && onlyNum === a.n) sc += 1;    // number cell alone on a line
      if (sc > 0) cands.push({ i, n: a.n, score: sc });
    }
  });

  // DP: strictly increasing canonical numbers, small penalty for skipped numbers
  cands.sort((a, b) => a.i - b.i || a.n - b.n);
  const best: { score: number; prev: number }[] = [];
  cands.forEach((c, k) => {
    let bs = c.score, bp = -1;
    for (let j = 0; j < k; j++) {
      if (cands[j].i >= c.i || cands[j].n >= c.n) continue;
      const gap = c.n - cands[j].n - 1;
      const v = best[j].score + c.score - gap * 0.6;
      if (v > bs) { bs = v; bp = j; }
    }
    best.push({ score: bs, prev: bp });
  });
  let end = -1, top = 0;
  best.forEach((b, k) => { if (b.score > top) { top = b.score; end = k; } });

  const chain: Cand[] = [];
  for (let k = end; k >= 0; k = best[k].prev) chain.unshift(cands[k]);
  const chosen = new Map<number, Cand>();
  for (const c of chain) if (!chosen.has(c.n) || chosen.get(c.n)!.score < c.score) chosen.set(c.n, c);

  // A heading chain that stops before 16 usually lost only the *number*; extend by
  // content signature for the six sections the register needs.
  const used = new Set<number>();
  chosen.forEach((c) => { for (let i = c.i; i < lines.length; i++) { used.add(i); if (chosenValueAfter(chosen, i)) break; } });
  const sections: SdsSection[] = [];
  for (const [n, c] of [...chosen.entries()].sort((a, b) => a[1].i - b[1].i)) {
    sections.push({ n, at: c.i, page: lines[c.i].page, score: Math.round(c.score * 10) / 10, inferred: false });
  }
  const present = new Set(sections.map((s) => s.n));
  for (const [nStr, sig] of Object.entries(BODY_SIG)) {
    const n = Number(nStr);
    if (present.has(n)) continue;
    let run = -1, runLen = 0, bestRun = 0, bestAt = -1;
    for (let i = 0; i < lines.length; i++) {
      const hit = sig.test(lines[i].text) && !chosen.has(lines[i].page * 100 + i);
      if (hit) { if (run < 0) run = i; runLen++; if (runLen > bestRun) { bestRun = runLen; bestAt = run; } }
      else { run = -1; runLen = 0; }
    }
    if (bestAt >= 0 && bestRun >= 1 && (n !== 3 || bestRun >= 1)) {
      sections.push({ n, at: bestAt, page: lines[bestAt].page, score: bestRun, inferred: true });
      present.add(n);
    }
  }
  sections.sort((a, b) => a.at - b.at);

  // slice bodies between consecutive anchors
  const bodies: Record<number, string> = {};
  sections.forEach((s, k) => {
    const from = s.inferred ? s.at : s.at + 1;
    const to = k + 1 < sections.length ? sections[k + 1].at : lines.length;
    bodies[s.n] = lines.slice(Math.max(0, from), Math.max(from, to)).map((l) => l.text).join('\n');
  });

  const found = sections.filter((s) => !s.inferred).map((s) => s.n).sort((a, b) => a - b);
  return {
    sections, found, lang, bodies,
    scanned: layout.chars / Math.max(1, layout.pages) < 120,
    coverage: sections.length,
  };
}

function chosenValueAfter(chosen: Map<number, { i: number }>, lineIdx: number): boolean {
  for (const c of chosen.values()) if (c.i === lineIdx) return true;
  return false;
}

/** Cell-level view of the section-3 table, for ingredient rows. */
export function rowsWithCas(lines: SdsLine[]): { name: string; cas: string; min: string; max: string }[] {
  const CAS = /\b(\d{2,7}-\d{2}-\d)\b/;
  const out: { name: string; cas: string; min: string; max: string }[] = [];
  const seen = new Set<string>();
  const push = (name: string, cas: string, min: string, max: string) => {
    if (!cas || seen.has(cas)) return;
    name = name.replace(/\b(CAS|EC|No\.?|n°)\b.*$/i, '').replace(/[|;:]+$/, '').replace(/\s+/g, ' ').trim();
    if (name.length < 3 || name.length > 160 || /^\W+$/.test(name)) return;
    if (/^(mixture|gemisch|melange|not applicable|see above|s\.o|n.a)$/i.test(name)) return;
    seen.add(cas);
    out.push({ name, cas, min, max });
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const cells = l.cells.length ? l.cells : l.text.split(/\s*\|\s*/);
    const m = l.text.match(CAS);
    if (!m) continue;
    let nums: [string, string] | null = null;
    let pct = [...l.text.matchAll(/(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:%|prozent|pour ?cent|wt\s*%)/gi)];
    if (pct.length) {
      nums = [pct[0][1], pct.length > 1 ? pct[pct.length - 1][1] : pct[0][1]];
      const range = l.text.match(/(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:[-–~]|bis|a|to)\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*%/i);
      if (range) nums = [range[1], range[2]];
    } else {
      // table whose % lives in the header only: a cell reading "60 - 75" is the range
      for (const c of cells) {
        const r = c.trim().match(/^(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:[-–~]|bis|a|to)\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*%?$/);
        if (r) { nums = [r[1], r[2]]; break; }
        const one = c.trim().match(/^>?\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*%?$/);
        if (one) { nums = [one[1], one[1]]; break; }
      }
    }
    const min = nums ? PCTN(nums[0]) : '';
    const max = nums ? PCTN(nums[1]) : '';
    if (cells.length >= 2) {
      const ci = cells.findIndex((c) => CAS.test(c));
      const name = cells.slice(0, Math.max(1, ci)).join(' ').trim() || (lines[i - 1]?.text ?? '');
      push(name, m[1], min, max);
    } else {
      const before = l.text.slice(0, m.index).trim().replace(/[|•\-–:;,]+$/, '');
      const name = before.length >= 3 ? before : (lines[i - 1]?.text.match(CAS) ? '' : (lines[i - 1]?.text ?? ''));
      push(name, m[1], min, max);
    }
  }
  return out.slice(0, 40);
}

/* --------------------------------------------------------------- prose language */
/*
 * Does this paragraph read as French? The SDS heading vocabulary above only recognises
 * section titles, so free prose (first-aid, spill, fire measures) needs its own cheap
 * test: function words and accents versus English markers. Biased towards false
 * negatives on purpose — a block we are unsure about is dropped from the French side and
 * replaced by the platform's own French wording, which keeps printed sheets monolingual.
 */
const FR_PROSE = /\b(?:le|la|les|des|du|de|et|à|au|aux|avec|pour|sur|dans|ne|pas|est|sont|en cas|éviter|évitez|porter|laver|nettoyer|rincer|utiliser|conserver|tenir|appeler|éliminer|si|après|avant|pendant|plusieurs|minutes|personne|produit|contenant|vêtements|gants|lunettes|masque|yeux|peau|inhalation|ingestion|immédiatement|agent extincteur|zone|récipient|source|chaleur|protection|obligatoire|recommandé|conduite|à tenir|transporter|l'air)\b/gi;
const EN_PROSE = /\b(?:the|and|of|to|in|is|are|for|with|on|or|by|do not|must|only|avoid|wear|wash|use|collect|remove|prevent|rinse|when|if|suitable|unsuitable|extinguishing|personal precautions|protective equipment|emergency procedures|spill|skin|eyes|inha|swallow|container|area|store|keep away|hazard|classif|section|safety data sheet|advice|fresh air|immediately)\b/gi;

export function isFrenchProse(text: string): boolean {
  const t = String(text ?? '');
  const fr = (t.match(FR_PROSE) ?? []).length + (t.match(/[éèêàçûôî]/g) ?? []).length;
  const en = (t.match(EN_PROSE) ?? []).length;
  if (en > fr) return false;
  return fr >= 2 || (fr >= 1 && en === 0 && /[éèêàçûôî]/.test(t));
}
