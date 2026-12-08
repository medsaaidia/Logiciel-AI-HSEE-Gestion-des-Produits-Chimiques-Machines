/*
 * Bridge between this app's PPE/EPI catalogue (`PPE_ITEMS` in `lib/i18n.ts`) and the
 * ISO 7010 mandatory-action ("obligation") signs that must be shown for it.
 *
 * Pure data + tiny helpers, so one mapping drives every surface: chemical detail,
 * workplace safety sheet, the PPE picker in the chemical form, the FDS simplifiée PDF
 * and the printable signage sheet.
 */
import type { PpeSignKey } from './iso-7010';

/** Each register PPE item is represented by the standard sign that orders it. */
export const PPE_ITEM_SIGN: Record<string, PpeSignKey> = {
  goggles: 'eyes',                      // M004 — wear eye protection
  face_shield: 'face_shield',            // M013 — wear a face shield
  nitrile_gloves: 'hands',               // M009 — wear protective gloves
  neoprene_gloves: 'hands',
  butyl_gloves: 'hands',
  viton_gloves: 'hands',
  pvc_gloves: 'hands',
  latex_gloves: 'hands',
  gloves_general: 'hands',
  cryo_gloves: 'hands',
  chemical_apron: 'apron',               // M026 — use protective apron
  lab_coat: 'clothing',
  coverall: 'clothing',
  hearing_protection: 'ears',
  welding_shield: 'welding',
  respiratory_general: 'respiratory',                  // M010 — wear protective clothing
  half_mask: 'respiratory',              // M017 — wear respiratory protection
  full_mask: 'respiratory',
  dust_mask: 'mask',                     // M016 — wear a mask
  safety_shoes: 'feet',                  // M008 — wear safety footwear
};

/** Head-to-toe posting order, used whenever a strip of signs is rendered. */
export const PPE_SIGN_ORDER: PpeSignKey[] = [
  'eyes', 'face_shield', 'welding', 'ears', 'respiratory', 'mask',
  'hands', 'apron', 'clothing', 'hivis', 'feet', 'head',
  'harness', 'handrail', 'walkway', 'wash_hands', 'read_notice', 'general',
];

/** Sign for a single register item; unknown/free-text items fall back to the general sign. */
export function ppeSignForItem(item: string): PpeSignKey {
  return PPE_ITEM_SIGN[item] ?? 'general';
}

/** Unique signs for a chemical's PPE list, de-duplicated and in posting order. */
export function signsForPpe(items: string[] | null | undefined): PpeSignKey[] {
  const set = new Set((items ?? []).map(ppeSignForItem));
  return PPE_SIGN_ORDER.filter(k => set.has(k));
}

/** Which register items a sign stands for (legend on the printable signage sheet). */
export const PPE_SIGN_ITEMS: Partial<Record<PpeSignKey, string[]>> = (() => {
  const out: Partial<Record<PpeSignKey, string[]>> = {};
  for (const [item, sign] of Object.entries(PPE_ITEM_SIGN)) (out[sign] ||= []).push(item);
  return out;
})();
