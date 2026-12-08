/*
 * Lecture / écriture du correctif de FDS simplifiée. Un module à part : `fds-override.ts` reste pur
 * (le générateur de PDF l'appelle sans base de données), et c'est ici que le correctif touche SQLite.
 */

import { get, run } from "./db";
import { cleanFdsOverride, fdsOverrideTouched, type FdsOverride } from "./fds-override";

export function readFdsOverride(chemicalId: number): FdsOverride | null {
  const row = get<{ payload: string; edited_by: string; edited_at: string }>(
    `SELECT payload, edited_by, edited_at FROM fds_overrides WHERE chemical_id = ?`, chemicalId);
  if (!row) return null;
  let raw: unknown = {};
  try { raw = JSON.parse(String(row.payload ?? "{}")); } catch { raw = {}; }
  const ovr = cleanFdsOverride(raw);
  if (!fdsOverrideTouched(ovr).length) return null;
  return { ...ovr, by: row.edited_by || undefined, at: row.edited_at || undefined };
}

/** Enregistrer le correctif. Des rubriques toutes vides l'annulent : la fiche revient à la FDS. */
export function writeFdsOverride(chemicalId: number, user: any, input: unknown) {
  const ovr = cleanFdsOverride(input);
  const touched = fdsOverrideTouched(ovr);
  if (!touched.length) {
    run(`DELETE FROM fds_overrides WHERE chemical_id = ?`, chemicalId);
    return { rubriques: [], edited_by: user?.name ?? "", edited_at: "" };
  }
  run(
    `INSERT INTO fds_overrides (chemical_id, payload, edited_by, edited_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(chemical_id) DO UPDATE SET payload = excluded.payload, edited_by = excluded.edited_by,
       edited_at = excluded.edited_at`,
    chemicalId, JSON.stringify(ovr.sections), user?.name ?? ""
  );
  const at = String(get<{ edited_at: string }>(`SELECT edited_at FROM fds_overrides WHERE chemical_id = ?`, chemicalId)?.edited_at ?? "");
  return { rubriques: touched, edited_by: user?.name ?? "", edited_at: at };
}

export function clearFdsOverride(chemicalId: number) {
  run(`DELETE FROM fds_overrides WHERE chemical_id = ?`, chemicalId);
  return { rubriques: [] };
}
