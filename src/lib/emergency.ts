/*
 * Emergency-contact wording, in one place.
 *
 * The numbers themselves are **per-site data** (`site_settings`, edited on /sites, seeded
 * from the LEONI chemical workbook); this module only owns the labels and the sentence, so
 * a screen, a print or a PDF can render them in the sheet language without importing the
 * database. Values here are the fallback used when a site has no saved row yet.
 */
export interface EmergencyNumbers {
  fire_number: string;
  civil_number: string;
  injury_number: string;
  hsee_number: string;
}

export type EmergencyLang = 'en' | 'fr' | 'ar';

/** LEONI Tunisia workbook defaults (WTNSB — Ezaarna-Est, Kalâa Kebira). */
export const DEFAULT_EMERGENCY: EmergencyNumbers = {
  fire_number: '31394005',
  civil_number: '198',
  injury_number: '31394004',
  hsee_number: '31394052',
};

export const EMERGENCY_FIELDS: (keyof EmergencyNumbers)[] = [
  'fire_number', 'civil_number', 'injury_number', 'hsee_number',
];

const LABELS: Record<keyof EmergencyNumbers, Record<EmergencyLang, string>> = {
  hsee_number: { en: 'HSEE duty', fr: 'Astreinte HSEE', ar: 'مسؤول HSEE' },
  fire_number: { en: 'Fire / SOS', fr: 'Incendie / SOS', ar: 'الحريق / النجدة' },
  civil_number: { en: 'Civil protection', fr: 'Protection civile', ar: 'الحماية المدنية' },
  injury_number: { en: 'First aid room', fr: 'Infirmerie', ar: 'التمريض' },
};

/** Labelled list, in display order — used by the sheet's "Contacts d’urgence" block. */
export function emergencyPairs(n: Partial<EmergencyNumbers>, lang: EmergencyLang = 'fr') {
  const src = { ...DEFAULT_EMERGENCY, ...clean(n) };
  return (['hsee_number', 'fire_number', 'civil_number', 'injury_number'] as const)
    .map(key => ({ key, label: LABELS[key][lang], value: src[key] }));
}

/** One-line sentence, e.g. for the red contact strip under first-aid instructions. */
export function formatEmergency(n: Partial<EmergencyNumbers>, lang: EmergencyLang = 'fr'): string {
  return emergencyPairs(n, lang).map(p => `${p.label} : ${p.value}`).join(' · ');
}

/**
 * The four numbers, keyed — the ONE place that decides which number answers which situation.
 *
 * `src/lib/fds-simple.ts` (the workplace sheet of a chemical) and `src/lib/machine-gen.ts` (the
 * safety sheet at a machine) both build their contact block from this map, so the two documents
 * printed on the same plant cannot drift apart: same four numbers, same order, same wording. A
 * label here never names a plant or a building — it used to read "HSEE LTN5", which printed an
 * LTN5 contact on the sheets of every other plant.
 */
export function emergencyBySite(n: Partial<EmergencyNumbers>, lang: EmergencyLang = 'fr') {
  const out: Record<string, { label: string; value: string }> = {};
  for (const q of emergencyPairs(n, lang)) out[q.key] = { label: q.label, value: q.value };
  return out;
}

/** The three situations a plant prints on its sheets, in the order BOTH documents must follow. */
export const EMERGENCY_SITUATIONS = [
  { fr: "En cas d’incendie", en: "In case of fire", keys: ['fire_number', 'civil_number'] },
  { fr: "En cas d’accident de travail", en: "In case of a work accident", keys: ['injury_number'] },
  { fr: "Pour toute information sur la manipulation", en: "For handling information", keys: ['hsee_number'] },
] as const;

/** Numbers as the user typed them; blank/None values fall back to the defaults. */
function clean(n: Partial<EmergencyNumbers>): EmergencyNumbers {
  const out = { ...DEFAULT_EMERGENCY };
  for (const f of EMERGENCY_FIELDS) {
    const v = String(n?.[f] ?? '').trim();
    if (v) out[f] = v;
  }
  return out;
}
