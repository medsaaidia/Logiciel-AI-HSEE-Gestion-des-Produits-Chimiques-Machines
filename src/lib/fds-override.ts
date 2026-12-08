/*
 * La FDS simplifiée se relit et se corrige avant d'être imprimée.
 *
 * Le document est dérivé de la fiche de données de sécurité du fournisseur et des champs du
 * produit : c'est ce qui garantit qu'aucune consigne n'est inventée. Mais une fiche de poste se
 * lit devant un produit *particulier*, et l'agent HSEE sait parfois mieux que la FDS générique
 * quelle phrase compte (un EPI imposé par le process, un extincteur qui n'existe pas dans cet
 * atelier). Cette table est donc un correctif *par produit et par rubrique* — jamais un second
 * document : la FDS complète reste la source, la rubrique non corrigée reste dérivée, et les
 * numéros d'urgence ne sont pas éditables ici (ils viennent des réglages de la plante, et la
 * page au poste machine lit les mêmes).
 *
 * Le correctif est tracé (auteur, date, rubriques touchées) et cette trace est rappelée en pied de
 * la page imprimée : qui lit l'A4 doit savoir si ce qu'il lit vient du fabricant ou d'un agent.
 */

export type FdsSectionKey = "identification" | "manipulation" | "protection" | "incendie" | "dispersion" | "secours";

/** Les six rubriques que l'opérateur lit, dans l'ordre où la page les imprime. */
export const FDS_SECTIONS: { key: FdsSectionKey; fr: string; en: string; hint: string }[] = [
  { key: "identification", fr: "Identification des dangers", en: "Hazard identification", hint: "une ligne par mention de danger" },
  { key: "manipulation", fr: "Manipulation et stockage", en: "Handling and storage", hint: "une ligne par consigne" },
  { key: "protection", fr: "Mesures de protection", en: "Protective measures", hint: "EPI et protections, une ligne chacun" },
  { key: "incendie", fr: "Mesures de lutte contre incendie", en: "Firefighting measures", hint: "agents extincteurs et précautions" },
  { key: "dispersion", fr: "Dispersion accidentelle", en: "Accidental release", hint: "conduite à tenir en cas de fuite" },
  { key: "secours", fr: "Premiers secours", en: "First aid", hint: "un paragraphe par exposition (yeux, peau, inhalation…)" },
];
export const FDS_SECTION_KEYS = FDS_SECTIONS.map(s => s.key) as FdsSectionKey[];

export interface FdsOverride {
  /** Texte de remplacement par rubrique ; absent = la rubrique reste dérivée de la FDS du fournisseur. */
  sections: Partial<Record<FdsSectionKey, string>>;
  by?: string;
  at?: string;
}

export const FDS_SECTION_MAX = 900;

/** Une ligne vide ne remplace pas une rubrique : elle l'annule. Tout le reste est normalisé. */
export function cleanFdsOverride(input: unknown): FdsOverride {
  const src = (input && typeof input === "object" ? (input as any) : {});
  const raw = src.sections ?? src;
  const sections: Partial<Record<FdsSectionKey, string>> = {};
  for (const k of FDS_SECTION_KEYS) {
    const v = raw?.[k];
    if (v === undefined || v === null) continue;
    const text = String(v).replace(/\r/g, "").split("\n").map(l => l.replace(/\s+/g, " ").trim()).filter(Boolean)
      .join("\n").slice(0, FDS_SECTION_MAX);
    if (text) sections[k] = text;
  }
  return { sections };
}

export function fdsOverrideTouched(ovr: FdsOverride): FdsSectionKey[] {
  return FDS_SECTION_KEYS.filter(k => (ovr.sections[k] ?? "").length > 0);
}

export function hasFdsOverride(ovr: FdsOverride | undefined | null): boolean {
  return !!ovr && fdsOverrideTouched(ovr).length > 0;
}

export function fdsOverrideText(ovr: FdsOverride | undefined | null, key: FdsSectionKey): string {
  return String(ovr?.sections?.[key] ?? "").trim();
}

/**
 * Le texte d'une rubrique corrigée devient ce que la page imprime : une ligne = un paragraphe, et
 * un libellé suivi de « : » (en capitales, comme sur le reste de la fiche) est posé en vert gras,
 * exactement comme les rubriques dérivées. Une ligne commencée par « - » devient une puce.
 */
export function fdsOverrideRuns(text: string): { t: string; b?: boolean; g?: boolean }[][] {
  return text.split("\n").map(l => l.trim()).filter(Boolean).map(line => {
    const bullet = /^[-•*]\s+/.test(line);
    const body = bullet ? line.replace(/^[-•*]\s+/, "") : line;
    // le libellé qui précède le deux-points devient l'amorce verte et grasse : c'est ainsi que l'A4 du
    // poste imprime « Inhalation : … », « Contact peau : … ». Majuscules et minuscules accentées admises —
    // les rubriques de premiers secours de l'annexe sont rédigées en casse de phrase, pas en capitales.
    const m = body.match(/^([\p{L}\p{N} ()/ '-]{3,60}:\s)(.*)$/u);
    const runs: { t: string; b?: boolean; g?: boolean }[] = [];
    if (bullet) runs.push({ t: "» ", b: true });
    if (m && m[2]) runs.push({ t: m[1], b: true, g: true }, { t: m[2] });
    else runs.push({ t: body });
    return runs;
  });
}

/** Les lignes d'une rubrique corrigée, en puces simples (pour « Manipulation et stockage »). */
export function fdsOverrideLines(text: string): string[] {
  return text.split("\n").map(l => l.replace(/^[-•*]\s+/, "").trim()).filter(Boolean);
}
