/*
 * Lecture de la plaque signalétique et du dossier d'une machine, dans le manuel du fabricant.
 *
 * Le manuel est la seule source que l'établissement a fournie pour décrire une machine ; le remplir
 * à la main case par case est ce que personne ne fait, et un formulaire vide produit une fiche au
 * poste constellée de « à compléter ». Ce module **propose** donc des valeurs, il n'en écrit aucune :
 * chaque proposition porte la page et la ligne où le texte a été trouvé, et c'est l'agent qui valide,
 * ligne par ligne, dans le formulaire.
 *
 * Deux règles tiennent ici, et elles ne sont pas négociables :
 *  · une valeur n'est proposée que si le libellé qui la précède existe dans le manuel — jamais de
 *    déduction, jamais de moyenne, jamais de « typiquement 400 V pour une presse » ;
 *  · ce qui n'est pas trouvé reste vide. Une case vide dans le formulaire veut dire « à relever » ;
 *    une case préremplie à tort part au mur devant l'opérateur.
 *
 * Les langues de plaque sont mélangées dans les manuels réellement reçus (français, anglais, allemand
 * d'un même fabricant) : les motifs les couvrent les trois, en ignorant les accents.
 */

import { readManual, type ManualReading } from "./machine-gen";
import { oneLine, PLATE_FIELDS, PLATE_KEYS, SAFETY_FUNCTIONS } from "./machines";

/** Une proposition, avec sa preuve. `champ` est une clé du dossier machine (`machines` ou `PLATE_KEYS`). */
export interface NameplateHit {
  field: string;
  label: string;
  value: string;
  page: number;
  /** la ligne du manuel telle qu'elle a été lue — c'est elle qui permet de contrôler la proposition */
  quote: string;
  /** `plaque` = donnée recopiée d'une plaque ou d'un tableau ; `contexte` = phrase de prose, à relire */
  confidence: "plaque" | "contexte";
}

export interface NameplateReading {
  /** clé → valeur nette, prête à remplir le formulaire (une ligne, bornée) */
  proposals: Record<string, string>;
  hits: NameplateHit[];
  /** clés de fonctions de sécurité repérées dans le texte (`SAFETY_FUNCTIONS`) */
  safety_functions: string[];
  /** vocabulaire `hazard_sources` : energies à condamner citées par le manuel */
  hazard_sources: string[];
  /** familles candidates, à défaut de meilleure information ; la décision reste humaine */
  family_votes: { family: string; why: string }[];
  year_installed: number | null;
  chars: number;
  pages: number;
  scanned: boolean;
  warnings: string[];
}

const norm = (t: unknown) =>
  String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

/** Ce qui tient lieu de « pas de valeur » sur une plaque : rien n’est proposé plutôt que du vent. */
const NULLISH = /^[\s\-–—.,:;]*(n\/?a|none|not applicable|non applicable|n\.? ?a\.?|inconnu|a definir|à définir|tbd|tba|—|-)[\s\-–—.,:;]*$/i;

/** Un libellé de plaque, suivi de ses deux-points, puis la valeur. */
type Pattern = {
  field: string;
  /** motifs de libellé, ancrés en début de ligne ; le premier qui gagne donne la proposition */
  labels: RegExp[];
  /** la valeur doit en plus satisfaire ce test (un voltage doit contenir un V, une pression un bar…) */
  requires?: RegExp;
  /** test de *forme*, exigé seulement quand la ligne n'a ni séparateur ni ancrage : « TYPE F4-400 »
   *  se lit, « Le type de protection est IP54 » non. Une ligne libellée n'a pas à y satisfaire. */
  shape?: RegExp;
  /** longueur max héritée de PLATE_FIELDS si omise */
  max?: number;
  confidence?: "plaque" | "contexte";
};

/**
 * Les plaques n'écrivent pas « Modèle : F4-400 » mais « TYPE F4-400 ». Pour que ces trois champs
 * soient lus sans séparateur sans que la prose du manuel ne se prenne pour une plaque, leur valeur
 * doit avoir une forme : un code, pas une phrase. C'est le même contrat que le test d'unité des
 * grandeurs électriques — ce qui ne le remplit pas n'est pas proposé.
 */
const SHAPE = {
  /** « F4-400 », « HB-250/2 » : un identifiant, sans mot vide. */
  code: /^[A-ZÀ-Ÿ0-9][A-Za-z0-9À-ÿ.()/_-]*(?:\s*[-–—/]\s*[A-Za-z0-9À-ÿ.()/_-]+)*(?:\s+[0-9][A-Za-z0-9.()/_-]*)?$/,
  /** « 2019-0431 », « HT-2019-0431 » : chiffres et tirets, deux mots au plus. */
  numero: /^[A-Z0-9][A-Z0-9._/-]{1,29}$/,
  /** « HYDROTEST GmbH », « WEICON GmbH & Co. KG » : des mots capitales, pas de verbe. */
  raison: /^[A-ZÀ-Ÿ][A-Za-zÀ-ÿ.()&'-]{1,24}(?:\s+[A-ZÀ-Ÿ0-9&][A-Za-zÀ-ÿ.()&'-]{0,24}){0,4}$/,
};

const UNIT = {
  volt: /\b\d[\d\s.,]*\s?(kv|mv|vac|vdc|v)\b/i,
  press: /\b\d[\d\s.,]*\s?(bar|mpa|kpa|psi|pa)\b/i,
  power: /\b\d[\d\s.,]*\s?(kw|mw|w|ps|chevaux)\b/i,
  sound: /\b\d{2}[\d\s.,]*\s?db(\(a\)|\(c\)|a)?\b/i,
  mass: /\b\d[\d\s.,]*\s?(kg|tonnes?|t)\b/i,
  year: /\b(19|20)\d{2}\b/,
};

const PATTERNS: Pattern[] = [
  {
    field: "manufacturer", confidence: "plaque",
    labels: [
      /^(fabricant|constructeur|fabrique par|make\(r\)?|manufacturer|hersteller|fabrikant|fabricante)\s*[:\-]\s*(.+)$/i,
    ],
    shape: SHAPE.raison,
  },
  {
    field: "model", confidence: "plaque",
    labels: [
      /^(modele|type de machine|type|modell|geraetetyp|appareil|equipment type|model(?: name)?|machine type)\s*[:\-]\s*(.+)$/i,
    ],
    shape: SHAPE.code,
  },
  {
    field: "serial_number", confidence: "plaque",
    labels: [
      /^(no?\.? de serie|numero de serie|serial(?: number| no\.?|s\/n)?|s\/n|seriennummer|geraetenr\.?|n\.? de fabricacion|n[°o]\.? usine|numero d.usine|factory(?: no|number)?|werks?nummer|fabrieksnummer)\s*[:\-]\s*(.+)$/i,
      /^n(?:r|o|[°o])\.?\s*[:\-]\s*(.+)$/i,
    ],
    shape: SHAPE.numero,
  },
  {
    field: "year_installed", confidence: "plaque",
    labels: [
      /^(annee de (?:premiere |1re )?installation|annee de mise en service|mise en service|year installed|year of installation|commissioning year)\s*[:\-]\s*(.+)$/i,
    ],
    requires: UNIT.year,
  },
  {
    field: "rated_voltage", confidence: "plaque",
    labels: [
      /^(tension(?: d.?alimentation(?: nominale)?| nominale| d.?entree)?|supply voltage|rated voltage|voltage|nennspannung|spannung|alimentation)\s*[:\-]\s*(.+)$/i,
      /^u(?:e|n)?\s*[:\-]\s*(.+)$/i,
    ],
    requires: UNIT.volt,
  },
  {
    field: "rated_pressure", confidence: "plaque",
    labels: [
      /^(pression de service|pression nominale|pression max(?:imale)?|pression|service pressure|working pressure|rated pressure|betriebsdruck|max\.? druck|pressure)\s*[:\-]\s*(.+)$/i,
    ],
    requires: UNIT.press,
  },
  {
    field: "rated_power", confidence: "plaque",
    labels: [
      /^(puissance (?:installee|moteur|nominale|totale|absorbee)?|installed power|rated (?:power|motor output)|motor power|motorleistung|power|gesamtleistung|antriebsleistung|leistung)\s*[:\-]\s*(.+)$/i,
      /^p[emau]?\s*[:\-]\s*(.+)$/i,
    ],
    requires: UNIT.power,
  },
  {
    field: "noise_level", confidence: "plaque",
    labels: [
      /^(niveau de (?:pression )?acoustique|niveau sonore|pression acoustique|sound (?:pressure|power)(?: level)?|noise level|noise emission|geraeusch(?:pegel)?|schalldruckpegel| Schalldruckpegel)\s*[:\-]\s*(.+)$/i,
      /^l[pwa]a?(?: \(a\))?\s*[:\-]\s*(.+)$/i,
    ],
    requires: UNIT.sound,
  },
  {
    field: "machine_mass", confidence: "plaque",
    labels: [
      /^(masse(?: (?:nette|totale|de la machine))?|machine mass|net weight|leergewicht|gesamtgewicht|weight|poids (?:net|total)?|masse|gewicht|masa)\s*[:\-]\s*(.+)$/i,
      /^m\s*[:\-]\s*(.+)$/i,
    ],
    requires: UNIT.mass,
  },
  {
    field: "required_quals", confidence: "contexte",
    labels: [
      /^(habilitations?|qualifications?|personnel habilite|personnel requis|autorise a|required training|qualification|personalqualifikation|fachkraft|eingewiesenes personal)\s*[:\-]\s*(.+)$/i,
    ],
  },
  {
    field: "purge_note", confidence: "contexte",
    labels: [
      /^(consignation|condamnation|consignation et condamnation|lockout|lockout\/tagout|purge|depressurisation|mise a zero|energieentkopplung|restdruck|zero energy)\s*[:\-]\s*(.+)$/i,
    ],
  },
];

/** Fonctions de sécurité : le manuel les nomme rarement en un libellé, mais il les décrit. */
const FUNCTION_CUES: { key: string; re: RegExp }[] = [
  { key: "e-stop", re: /(arret d.urgence|emergency[- ]?stop|notaus|e[- ]?stop|coup de poing|pilz)/i },
  { key: "interlock", re: /(verrouillage (?:de la |du |des )?(?:porte|carter|protection|protecteur)|interlock|schutzturverriegelung|porte verrouillee)/i },
  { key: "light_curtain", re: /(rideau (lumineux|de securite|immaternel)|light[- ]?(curtain|grid)|lichtschranke|barre immaterielle)/i },
  { key: "mat", re: /(tapis de securite|safety mat|security mat|beruehrungsmatte)/i },
  { key: "two_hand", re: /(bimanuelle|two[- ]?hand|zweihandschaltung|commande a deux mains)/i },
  { key: "speed_limit", re: /(limitation de vitesse|limiteur de vitesse|speed limit(er)?|drehzahlbegrenzer)/i },
  { key: "pressure_relief", re: /(soupape|limiteur de pression|relief valve|ueberströmventil|überströmventil)/i },
  { key: "guard", re: /(protection fixe|cart?er de protection|guard(ing)?|schutzaun|ecran de protection)/i },
];

/** Energies que le manuel dit devoir condamner — le vocabulaire du formulaire, pas un inventaire libre. */
const ENERGY_CUES: { label: string; re: RegExp }[] = [
  { label: "électrique BT", re: /(400\s?v|basse tension|\bbt\b|niederspannung|low voltage)/i },
  { label: "électrique HT", re: /(haute tension|\bht\b|high voltage|mittelspannung)/i },
  { label: "hydraulique sous pression", re: /(hydraulique|hydro|oil pressure|olhydraulik|vérin|cylindre de presse)/i },
  { label: "pneumatique sous pression", re: /(pneumatique|air comprimé|compressed air|druckluft|pneumatic)/i },
  { label: "gravité (masse suspendue)", re: /(chute de la partie|masse suspendue|counterweight|balance|gravit|chute de charge)/i },
  { label: "vapeur / pression de service", re: /(vapeur(?!\s+d['’]?huile)|steam|dampf)/i },
  { label: "thermique (surface chaude)", re: /(surface chaude|brûlure|hot surface|heisse oberfl|chaud)/i },
  { label: "chimique (lubrifiant, solvant)", re: /(lubrifiant|huile de coupe|solvant|solvent|cutting fluid|trennmittel|nettoyant)/i },
  { label: "cinématique (organes en rotation)", re: /(organes en rotation|courroie|cardan|rotatif|pinch|ejection|einzug)/i },
  { label: "rayonnement (laser, UV)", re: /(laser|\buv\b|rayonnement|radiation)/i },
];

/** Les énergies que le module sait reconnaître, dans l'ordre : l'import Excel s'en sert de référentiel. */
export const ENERGY_LABELS: string[] = ENERGY_CUES.map(e => e.label);

/** Idem pour les fonctions de sécurité, côté formulaire et côté import. */
export const FUNCTION_KEYS_BY_TEXT: { key: string; re: RegExp }[] = FUNCTION_CUES;

const FAMILY_CUES: { family: string; why: string; re: RegExp }[] = [
  { family: "presses", why: "le manuel décrit une presse", re: /(presse|hydraulic press|pressen|presse)/i },
  { family: "conveyor", why: "convoyeur / transport", re: /(convoyeur|conveyor|forderband|transporteur|rollenbahn)/i },
  { family: "levage", why: "appareil de levage", re: /(pont roulant|palan|levage|hoist|crane|kran|chariot élévateur|forklift|stapler)/i },
  { family: "compressor", why: "compresseur", re: /(compresseur|compressor|kompressor)/i },
  { family: "transformator", why: "transformateur / poste électrique", re: /(transformateur|transformer|transformator|poste HT)/i },
  { family: "welding", why: "poste de soudage", re: /(soudage|soudeur|welding|schweissen|schweiss)/i },
  { family: "moulage", why: "moule / injection", re: /(moule|injection|molding|spritzguss)/i },
  { family: "cutting", why: "découpe / cisaille", re: /(decoupe|cisaille|guillotine|cutting|schere|stanze)/i },
  { family: "assembly", why: "assemblage / sertissage", re: /(assemblage|sertissage|assembly|montag|crimp)/i },
  { family: "surface", why: "traitement de surface / bain", re: /(traitement de surface|bain|plating|beschichtung|galva)/i },
  { family: "utilities", why: "utilités (froid, air, vapeur)", re: /(refroidissement|utilit|chilled water|kaltwasser)/i },
  { family: "lab", why: "poste de laboratoire", re: /(laboratoire|labo|labor)/i },
];

/** Le maximum hérité du formulaire, pour ne pas avoir deux listes de longueurs à tenir à jour. */
function maxOf(field: string): number {
  if (field === "manufacturer" || field === "model" || field === "serial_number") return 120;
  return PLATE_FIELDS.find((f) => f.key === field)?.max ?? 160;
}
function labelOf(field: string): string {
  if (field === "manufacturer") return "Constructeur / fabricant";
  if (field === "model") return "Modèle / type";
  if (field === "serial_number") return "N° de série";
  if (field === "year_installed") return "Année de 1re installation";
  return PLATE_FIELDS.find((f) => f.key === field)?.fr ?? field;
}

/**
 * Plier les accents signe pour signe, sans jamais changer la longueur de la chaine. Deux motifs :
 *  - une plaque rend « Modèle », « Modele » ou « MODÈLE » selon le pilote qui a produit le PDF, et
 *    les libelles des motifs ci-dessus sont ecrits sans accents : sans pliage, la moitie des cases ne
 *    matchait rien (defaut vu a la recette) ;
 *  - le pliage etant bijectif caractere a caractere, une longueur mesuree sur la copie pliee designe la
 *    meme place dans la ligne d'origine : la valeur, elle, se relit dans l'originale, accents compris.
 */
const FOLD: Record<string, string> = {};
for (const pair of [["à", "a"], ["á", "a"], ["â", "a"], ["ã", "a"], ["ä", "a"], ["å", "a"],
  ["è", "e"], ["é", "e"], ["ê", "e"], ["ë", "e"], ["ì", "i"], ["í", "i"], ["î", "i"],
  ["ï", "i"], ["ò", "o"], ["ó", "o"], ["ô", "o"], ["õ", "o"], ["ö", "o"],
  ["ù", "u"], ["ú", "u"], ["û", "u"], ["ü", "u"], ["ý", "y"], ["ÿ", "y"],
  ["ç", "c"], ["ñ", "n"], ["µ", "u"], ["ž", "z"],
  ["°", "o"], ["ª", "a"], ["º", "o"]]) {
  FOLD[pair[0]] = pair[1];
  FOLD[pair[0].toUpperCase()] = pair[1].toUpperCase();
}
const fold = (t: string) => String(t ?? "").replace(/[^\x00-\x7f]/g, ch => FOLD[ch] ?? ch);

/** La valeur après le libellé, nettoyée des colonnes de tableau et des points de conduite. */
function afterLabel(line: string, re: RegExp): string {
  const orig = String(line ?? "").trim().replace(/\u00a0/g, " ");
  const m = fold(orig).match(re);
  if (!m) return "";
  // la capture court jusqu'en fin de ligne : sa longueur, reportee sur l'originale, rend la valeur entiere
  const cap = String(m[m.length - 1] ?? "");
  let v = cap.length ? orig.slice(orig.length - cap.length).trim() : "";
  // un tableau PDF recopié garde ses tabulations et multiplie les points de conduite
  v = v.replace(/\.{2,}\s*$/g, "").replace(/[_·]{2,}\s*$/g, "").replace(/\s{2,}/g, " ").trim();
  if (!v || NULLISH.test(v) || /^[\-.—\s]+$/.test(v)) return "";
  return v;
}

/**
 * Le manuel, lu. Les propositions sont triées par confiance : plaque d'abord (recopiée, contrôlable),
 * prose ensuite (à relire). Une case déjà renseignée par l'agent n'est jamais écrasée — c'est le
 * formulaire qui décide, ce module ne fait que proposer.
 */
export function readNameplate(manual: ManualReading, opts: { maxPages?: number } = {}): NameplateReading {
  const out: NameplateReading = {
    proposals: {}, hits: [], safety_functions: [], hazard_sources: [], family_votes: [],
    year_installed: null, chars: manual.chars ?? 0, pages: manual.pages ?? 0,
    scanned: !!manual.scanned, warnings: [],
  };
  const lines = (manual.lines ?? []).map((l) => ({ page: Number(l.page) || 1, text: String(l.text ?? "") }));
  if (out.scanned || lines.length === 0) {
    out.warnings.push(
      out.scanned
        ? "manuel sans couche texte (pages scannées image) : rien à lire automatiquement — saisir le dossier à la main ou joindre le manuel d’origine"
        : "aucun texte lisible dans ce document : rien à extraire",
    );
    return out;
  }

  // 1 · les libellés de plaque : première occurrence gagnante (la plaque est en tête de manuel)
  // les cases du dossier qui n'ont pas de motif dédié : le motif se déduit de leur libellé français,
  // pour qu'un manuel qui écrit « Particularités de consignation : … » soit lu lui aussi
  const handled = new Set([...PATTERNS.map(x => x.field), "poste_description", "products_handled"]);
  const extra: Pattern[] = PLATE_KEYS.filter(k => !handled.has(k)).map(k => {
    const words = norm(PLATE_FIELDS.find(f => f.key === k)?.fr ?? k).split(" ").filter(Boolean).slice(0, 3);
    const stem = words.join("[\\s\\-]+");
    return {
      field: k, confidence: "contexte" as const,
      labels: [new RegExp(`^(?:${stem}|${k.replace(/_/g, "[\\s\\-]+")})\\s*[:\\-]\\s*(.+)$`, "i")],
    };
  });
  const wanted: Pattern[] = [...PATTERNS, ...extra];
  const taken = new Set<string>();
  // Trois lectures, de la plus sûre à la plus tolérante. La première est celle de la notice : un libellé
  // suivi de ses deux-points. La deuxième est celle du tableau à deux colonnes et de la plaque gravée :
  // la ligne ne porte que le libellé, la valeur est dans la cellule du dessous. La troisième lâche
  // l'ancrage en début de ligne et le séparateur (« Table 2 — Power 11 kW », « Ue 400 V~ »), et n'est
  // ouverte qu'aux champs dont la valeur porte une unité : sans test d'unité, la moindre phrase
  // ressemblerait à une plaque.
  const STRICT_TAIL = "\\s*[:\\-]\\s*(.+)$";
  const LOOSE_TAIL = "\\s*[:\\-–]?\\s*(.+)$";
  const looseOf = (re: RegExp) => new RegExp(
    re.source.replace(/^\^/, "(?:^|(?<=[\\s•·|;([{]))").split(STRICT_TAIL).join(LOOSE_TAIL),
    "i",
  );
  const headOnly = (re: RegExp) => new RegExp(
    re.source.endsWith(STRICT_TAIL)
      ? re.source.slice(0, -STRICT_TAIL.length) + "\\s*[.:]?\\s*$"
      : re.source,
    "i",
  );
  for (const pat of wanted) {
    if (taken.has(pat.field)) continue;
    const avecTest = !!(pat.requires || pat.shape);
    for (let mode = 0; mode < 3 && !taken.has(pat.field); mode++) {
      if (mode === 2 && !avecTest) continue;
      for (let li = 0; li < lines.length && !taken.has(pat.field); li++) {
        const l = lines[li];
        const clean = norm(l.text).length ? l.text : "";
        if (!clean) continue;
        for (const re0 of pat.labels) {
          let txt = l.text;
          let re = re0;
          if (mode === 1) {
            if (!headOnly(re0).test(fold(l.text))) continue;
            txt = (lines[li + 1]?.text ?? "").trim();
            if (!txt || (!avecTest && (txt.length > 60 || /\.\s/.test(txt)))) continue;
            if (txt.length > 160 || /^\d{1,2}[.)]\s/.test(txt)) continue;
            re = /^\s*[:\-–]?\s*(.+)$/i;
          } else if (mode === 2) {
            re = looseOf(re0);
          }
          const v = afterLabel(txt, re);
          if (!v) continue;
          if (pat.requires && !pat.requires.test(v)) continue;
          if (mode > 0 && pat.shape && !pat.shape.test(v)) continue;
          // Column headings in parts tables are not a manufacturer's name.
          if (pat.field === "manufacturer" && /\b(reference|description|piece|pieces|qte|quantite|part|number)\b/i.test(fold(v))) continue;
          const { value, truncated } = oneLine(v, maxOf(pat.field));
          if (!value) continue;
          if (pat.field === "year_installed") {
            const y = Number(String(value).match(/(19|20)\d{2}/)?.[0] ?? 0);
            if (!y || y < 1900 || y > new Date().getFullYear() + 1) continue;
            out.proposals.year_installed = String(y);
            out.year_installed = y;
          } else {
            out.proposals[pat.field] = value;
          }
          out.hits.push({
            field: pat.field, label: labelOf(pat.field), value: out.proposals[pat.field] ?? value,
            page: l.page, quote: (mode === 1 ? `${clean} → ${txt}` : clean).slice(0, 220),
            confidence: pat.confidence === "contexte" || mode === 2 ? "contexte" : "plaque",
          });
          if (truncated) {
            out.warnings.push(`${labelOf(pat.field)} : ligne du manuel plus longue qu'une case de la fiche (${l.page}ᵉ page) — proposition bornée, le texte intégral reste lisible dans le manuel`);
          }
          taken.add(pat.field);
          break;
        }
      }
    }
  }


  // 2 · description du poste : la phrase que le fabricant consacre à la fonction de la machine
  if (!out.proposals.poste_description) {
    // le libellé est suivi de ses deux-points puis de la phrase : sans groupe capturant, `afterLabel`
    // renvoyait le libellé lui-même et la description restait vide (défaut vu à la recette)
    const HEAD = /(?:fonction de la machine|description (?:of the )?machine|machine description|description (?:du|de) poste|poste de travail|verwendungszweck|bestimmungsgemaesse verwendung|utilisation prevue|intended use|process description)\s*[:\-]\s*(.+)/i;
    for (let i = 0; i < lines.length; i++) {
      if (!HEAD.test(fold(lines[i].text))) continue;
      const same = afterLabel(lines[i].text, HEAD);
      const body = same || (lines[i + 1] && !HEAD.test(lines[i + 1].text) ? lines[i + 1].text : "");
      // la phrase est prise entiere : la seule borne qui s'applique est celle de la case, et c'est elle
      // qui est annoncee. Born ici a 300 caracteres, un manuel bavard etait coupe sans un mot (la case,
      // elle, en tient 400) — deux plafonds silencieux au lieu d'un seul qui se dit.
      const sentence = body.replace(/^[.:]\s*/, "").match(/^[^.!?]{20,}/)?.[0] ?? "";
      const { value, truncated } = oneLine(sentence, maxOf("poste_description"));
      // une phrase plus longue que la case est annoncee au moment ou elle est proposee, dans les memes
      // mots que pour les autres cases : la coupure ne se decouvre pas a l'impression de la page
      if (truncated) {
        out.warnings.push(`${labelOf("poste_description")} : phrase du manuel plus longue qu'une case de la fiche (${lines[i].page}ᵉ page) — proposition bornée, le texte intégral reste lisible dans le manuel`);
      }
      if (value.length > 24) {
        out.proposals.poste_description = value;
        out.hits.push({
          field: "poste_description", label: labelOf("poste_description"), value, page: lines[i].page,
          quote: `${lines[i].text} ${body}`.slice(0, 220), confidence: "contexte",
        });
        break;
      }
    }
  }

  // 3 · produits manipulés : ce que le manuel donne comme consommable du poste
  const PROD = /(?<![\p{L}\p{N}])(huile de coupe|lubrifiant|solvent|solvant|nettoyant|detergent|cleaner|trennmittel|antioxydant|desinfectant|colle|adhesif|adhesive|peinture|paint|resine|resin|acetone|alcool|alcohol)(?![\p{L}\p{N}])/giu;
  const found = new Map<string, { page: number; quote: string }>();
  for (const l of lines) {
    // A comparison ("un filtre comme ceux qui servent en peinture") is not a product at the station.
    if (/(tels? que ceux|comme ceux|par exemple|such as those)/i.test(fold(l.text))) continue;
    // A bare chemical term is not a declared product: require an explicit product-list cue.
    if (!/\b(produits? (?:manipules?|utilises?|employes?|chimiques?)|matieres? (?:manipulees?|utilisees?)|substances? (?:manipulees?|utilisees?)|consommables?|products? (?:handled|used)|materials? (?:handled|used))\b/i.test(fold(l.text))) continue;
    for (const m of l.text.matchAll(PROD)) {
      const k = norm(m[0]);
      if (k && !found.has(k)) found.set(k, { page: l.page, quote: l.text.trim().slice(0, 200) });
    }
  }
  if (found.size) {
    const names = [...found.keys()].slice(0, 6).map(s => s.charAt(0).toUpperCase() + s.slice(1));
    out.proposals.products_handled = oneLine(names.join(", "), maxOf("products_handled")).value;
    const first = found.get(norm(names[0]))!;
    out.hits.push({
      field: "products_handled", label: labelOf("products_handled"), value: out.proposals.products_handled,
      page: first.page, quote: first.quote, confidence: "contexte",
    });
    out.warnings.push("produits manipulés repérés dans le manuel : rapprochez-les de l'inventaire chimique (les FDS correspondantes porteront la case « risque chimique » de la fiche au poste)");
  }

  // 4 · fonctions de sécurité, energies a condamner, famille candidate — par indexation du texte
  const joined = lines.map(l => l.text).join("\n");
  const lowJoined = norm(joined);
  for (const f of FUNCTION_CUES) {
    const declared = SAFETY_FUNCTIONS.find(s => s.key === f.key);
    if (!declared) continue;
    if (f.re.test(joined) || f.re.test(lowJoined)) {
      const hit = lines.find(l => f.re.test(l.text) || f.re.test(norm(l.text)));
      out.safety_functions.push(declared.key);
      out.hits.push({
        field: `safety_function:${declared.key}`, label: `Fonction de sécurité — ${declared.fr}`,
        value: declared.fr, page: hit?.page ?? 1, quote: (hit?.text ?? "").slice(0, 200), confidence: "contexte",
      });
    }
  }
  for (const e of ENERGY_CUES) {
    if (!e.re.test(joined)) continue;
    const hit = lines.find(l => e.re.test(l.text));
    out.hazard_sources.push(e.label);
    out.hits.push({
      field: `hazard_source:${e.label}`, label: `Énergie à condamner — ${e.label}`,
      value: e.label, page: hit?.page ?? 1, quote: (hit?.text ?? "").slice(0, 200), confidence: "contexte",
    });
  }
  for (const fam of FAMILY_CUES) {
    if (fam.re.test(joined)) out.family_votes.push({ family: fam.family, why: fam.why });
  }

  // 5 · ce qui manque : dit, pas comble
  const missing = PLATE_KEYS.filter(k => !out.proposals[k]);
  if (Object.keys(out.proposals).length < 3) {
    out.warnings.push("peu de données retrouvées dans ce manuel : le formulaire reste à compléter à partir de la plaque signalétique de la machine");
  }
  if (missing.length) {
    out.warnings.push(`${missing.length} case(s) du dossier non trouvée(s) dans le manuel : ${missing.map(k => labelOf(k)).join(", ")}`);
  }
  return out;
}

/** Un fichier de manuel, lu puis parcouru. Les PDF sans couche texte repartent avec l’avertissement dit. */
export async function readNameplateFromFile(buffer: Buffer, mime: string, opts: { maxPages?: number } = {}): Promise<NameplateReading> {
  const manual = await readManual(buffer, mime);
  return readNameplate(manual, opts);
}
