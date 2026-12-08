/** Read-only operational indicators. Missing/invalid dates are never treated as completed checks. */
export type CheckState = 'overdue' | 'soon' | 'planned' | 'unplanned';
export function localDate(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function checkState(value: unknown, today = localDate()): CheckState {
  const text = String(value ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return 'unplanned';
  const date = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) return 'unplanned';
  const end = new Date(`${today}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 30);
  if (text < today) return 'overdue';
  if (text <= end.toISOString().slice(0, 10)) return 'soon';
  return 'planned';
}
export type InsightMachine = { status?: string; family?: string; manual_count?: number; fiche_count?: number; fiche_status?: string; subsite_id?: number | null; zone_id?: number | null; location_id?: number | null; position?: string | null; next_check_at?: string | null; criticality?: string };
export function matchesMachineGap(m: InsightMachine, gap: string, today = localDate()): boolean {
  switch (gap) {
    case 'no_manual': return !m.manual_count;
    case 'no_fiche': return !m.fiche_count;
    case 'no_position': return !m.location_id && !String(m.position ?? '').trim();
    case 'unclassified': return !m.subsite_id || !m.zone_id;
    case 'check_due': return checkState(m.next_check_at, today) !== 'planned';
    case 'fiche_draft': return m.fiche_status === 'draft';
    case 'check_overdue': return checkState(m.next_check_at, today) === 'overdue';
    case 'check_soon': return checkState(m.next_check_at, today) === 'soon';
    case 'check_unplanned': return checkState(m.next_check_at, today) === 'unplanned';
    case 'fiche_review': return m.fiche_status === 'draft' || m.fiche_status === 'rejected';
    case 'critical': return m.criticality === 'safety_critical';
    default: return true;
  }
}
export function machineInsights(items: InsightMachine[], today = localDate()) {
  const count = (gap: string) => items.filter(m => matchesMachineGap(m, gap, today)).length;
  const statuses = new Map<string, number>();
  const families = new Map<string, number>();
  for (const m of items) {
    statuses.set(m.status || 'unknown', (statuses.get(m.status || 'unknown') || 0) + 1);
    families.set(m.family || 'unknown', (families.get(m.family || 'unknown') || 0) + 1);
  }
  return { total: items.length, noManual: count('no_manual'), noFiche: count('no_fiche'), review: count('fiche_review'), unclassified: count('unclassified'), overdue: count('check_overdue'), soon: count('check_soon'), unplanned: count('check_unplanned'), critical: count('critical'), statuses: [...statuses.entries()].sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0])), families: [...families.entries()].sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0])) };
}

/** Sort without inventing missing dates; ties remain deterministic by reference and ID. */
export type SortableMachine = InsightMachine & { id?: number; ref?: string; name?: string };
export type MachineOrder = 'ref' | 'name' | 'next_check';
export function compareMachines(a: SortableMachine, b: SortableMachine, order: MachineOrder, today = localDate()): number {
  const ref = () => String(a.ref ?? '').localeCompare(String(b.ref ?? ''), 'fr', { numeric: true }) || (Number(a.id) || 0) - (Number(b.id) || 0);
  if (order === 'name') return String(a.name ?? '').localeCompare(String(b.name ?? ''), 'fr', { sensitivity: 'base', numeric: true }) || ref();
  if (order === 'next_check') {
    const ad = checkState(a.next_check_at, today) === 'unplanned' ? '' : String(a.next_check_at).trim();
    const bd = checkState(b.next_check_at, today) === 'unplanned' ? '' : String(b.next_check_at).trim();
    if (!ad || !bd) return (ad ? -1 : bd ? 1 : 0) || ref();
    return ad.localeCompare(bd) || ref();
  }
  return ref();
}
export function inspectionQueue<T extends SortableMachine>(items: T[], state: Exclude<CheckState, 'planned'>, today = localDate()): T[] {
  return items.filter(m => checkState(m.next_check_at, today) === state).sort((a, b) => compareMachines(a, b, 'next_check', today));
}

/** Spreadsheet-safe CSV. Quote every cell; neutralize spreadsheet formulas even after whitespace. */
export function csvCell(value: unknown): string {
  let text = String(value ?? '');
  if (/^[\s\x00-\x1f]*[=+\-@]/u.test(text) || /^[\t\r\n]/u.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}
export function spreadsheetCsv(rows: unknown[][]): string {
  return '\uFEFF' + rows.map(row => row.map(csvCell).join(';')).join('\r\n') + '\r\n';
}
