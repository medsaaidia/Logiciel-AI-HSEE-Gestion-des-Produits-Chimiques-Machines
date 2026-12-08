// Chemical compatibility (segregation) guidance — based on standard
// laboratory/plant incompatibility groups (adapted from NFPA / CHRIS guidance).

export const REACTIVITY_GROUPS = [
  'acids', 'bases', 'oxidizers', 'flammables', 'solvents',
  'water_reactive', 'gases', 'oils', 'adhesives', 'salts',
] as const;
export type GroupKey = (typeof REACTIVITY_GROUPS)[number];

export type Severity = 'compatible' | 'caution' | 'isolate' | 'incompatible';

/** Ordered pairs: [groupA, groupB, severity, note] */
const PAIRS: [string, string, Severity, string][] = [
  ['acids', 'bases', 'incompatible', 'Violent neutralisation reaction — heat and spattering. Store on separate shelving units at least 3 m apart.'],
  ['acids', 'oxidizers', 'isolate', 'Oxidizing acids (HNO₃, H₂O₂) with other acids must be segregated to avoid violent reactions.'],
  ['acids', 'flammables', 'incompatible', 'Strong acids can ignite flammable liquids; keep in separate cabinets.'],
  ['acids', 'solvents', 'incompatible', 'Acids must never share a cabinet with organic solvents.'],
  ['acids', 'water_reactive', 'incompatible', 'Acids diluted with water release heat — keep water-reactives away from aqueous acids.'],
  ['acids', 'oils', 'caution', 'Separate shelf recommended; mineral oils are generally stable but avoid contact.'],
  ['acids', 'adhesives', 'caution', 'Acid vapours may cure or degrade adhesives — separate storage preferred.'],
  ['bases', 'oxidizers', 'caution', 'Alkalis with oxidizers can form shock-sensitive mixtures — isolate.'],
  ['bases', 'flammables', 'incompatible', 'Bases with flammable solvents — segregate in dedicated cabinets.'],
  ['bases', 'solvents', 'incompatible', 'Alkalis must be separated from organic solvents.'],
  ['bases', 'water_reactive', 'incompatible', 'Keep away from water-reactive solids.'],
  ['oxidizers', 'flammables', 'incompatible', 'CRITICAL: oxidizers + flammables = fire/explosion risk. Separate room or cabinet.'],
  ['oxidizers', 'solvents', 'incompatible', 'CRITICAL: never store oxidizers with organic solvents.'],
  ['oxidizers', 'oils', 'incompatible', 'Oxidizers with oils/greases present a serious fire risk.'],
  ['oxidizers', 'water_reactive', 'incompatible', 'Violent reaction risk — strict segregation required.'],
  ['oxidizers', 'adhesives', 'caution', 'Separate storage — many adhesives are organic and combustible.'],
  ['flammables', 'solvents', 'compatible', 'Both flammable liquids may share a certified flammable-storage cabinet.'],
  ['flammables', 'gases', 'caution', 'Keep flammable liquids away from ignition sources at cylinder bay.'],
  ['flammables', 'oils', 'caution', 'Mineral oils are combustible — store separately from flash-point liquids.'],
  ['flammables', 'adhesives', 'compatible', 'Generally co-located in the flammables cabinet.'],
  ['solvents', 'oils', 'caution', 'Separate shelving; oils are combustible but low volatility.'],
  ['solvents', 'adhesives', 'compatible', 'Adhesive station may sit inside the flammables cabinet.'],
  ['solvents', 'gases', 'caution', 'Keep solvent vapours away from cylinder relief devices.'],
  ['water_reactive', 'gases', 'caution', 'Keep dry area around water-reactives clear of any water source.'],
  ['gases', 'oils', 'caution', 'Never allow oil/grease on oxygen-compatible fittings; general cylinders OK.'],
  ['salts', 'acids', 'caution', 'Most salts compatible; isolate cyanide/permanganate-type salts from acids.'],
  ['salts', 'bases', 'compatible', 'Generally compatible when dry.'],
  ['salts', 'oxidizers', 'caution', 'Perchlorates & permanganates are oxidizers — classify as oxidizers.'],
  ['salts', 'solvents', 'compatible', 'Generally compatible when dry.'],
  ['salts', 'salts', 'compatible', 'Compatible — group by hazard class on shared shelving.'],
  ['salts', 'water_reactive', 'caution', 'Aqueous salt solutions incompatible with water-reactives.'],
  ['oils', 'adhesives', 'compatible', 'Generally compatible.'],
  ['adhesives', 'gases', 'caution', 'Store adhesives away from cylinder discharge paths.'],
  ['gases', 'gases', 'compatible', 'Cylinders of different classes permitted with correct segregation of oxidizing vs flammable gases.'],
];

const KEY = (a: string, b: string) => [a, b].sort().join('||');
const MATRIX = new Map<string, { severity: Severity; note: string }>();
for (const [a, b, sev, note] of PAIRS) MATRIX.set(KEY(a, b), { severity: sev, note });

export function compatibilityOf(groupA: string, groupB: string): { severity: Severity; note: string } {
  if (groupA === groupB) {
    // Same group: oxidizers with flammable-class members already handled; default compatible
    if (groupA === 'oxidizers') return { severity: 'compatible', note: 'Same compatibility group — maintain primary/secondary containment.' };
    return { severity: 'compatible', note: 'Same compatibility group — compatible.' };
  }
  return MATRIX.get(KEY(groupA, groupB)) ?? { severity: 'compatible', note: 'No specific incompatibility recorded — apply standard storage rules.' };
}

export function incompatibleGroups(group: string): { group: string; severity: Severity; note: string }[] {
  return REACTIVITY_GROUPS
    .filter(g => g !== group)
    .map(g => ({ group: g, ...compatibilityOf(group, g) }))
    .filter(x => x.severity === 'incompatible' || x.severity === 'isolate');
}

export { GROUP_LABELS } from './i18n';

export const SEVERITY_RANK: Record<Severity, number> = { compatible: 0, caution: 1, isolate: 2, incompatible: 3 };

export const SEVERITY_STYLE: Record<Severity, string> = {
  compatible: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  caution: 'bg-amber-50 text-amber-700 border-amber-200',
  isolate: 'bg-orange-50 text-orange-700 border-orange-200',
  incompatible: 'bg-red-50 text-red-700 border-red-300',
};

export const SEVERITY_LABEL: Record<Severity, string> = {
  compatible: 'Compatible',
  caution: 'Caution',
  isolate: 'Isolate',
  incompatible: 'Incompatible',
};
