/*
 * Shared ExcelJS workbook reader/writer helpers.
 *
 * Replaces SheetJS (`xlsx@0.18.5`, which has known prototype-pollution and ReDoS advisories)
 * across runtime imports and verification scripts. Supports `.xlsx` (OOXML zip) only; legacy
 * binary `.xls` (OLE2) files are explicitly rejected with an actionable message.
 */
import ExcelJS from 'exceljs';

export interface SheetRows {
  name: string;
  rows: any[][];
}

export function isXlsxZip(buf: Buffer): boolean {
  return buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05 || buf[2] === 0x07);
}

export function isOleXls(buf: Buffer): boolean {
  return buf.length >= 4 && buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0;
}

/** 0-based column index -> Excel column letters (0 -> 'A', 26 -> 'AA'). */
export function encodeCol(col: number): string {
  let n = col + 1;
  let out = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out || 'A';
}

function unwrapCellValue(v: any): any {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map((p: any) => String(p?.text ?? '')).join('');
    if ('result' in v) return unwrapCellValue(v.result);
    if ('text' in v) return v.text;
    if ('error' in v) return '';
    return '';
  }
  return v;
}

function formatDateIso(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function worksheetToAoa(
  ws: ExcelJS.Worksheet,
  opts: { defval?: any; blankrows?: boolean; raw?: boolean } = {}
): any[][] {
  const defval = opts.defval === undefined ? null : opts.defval;
  const blankrows = opts.blankrows !== false;
  const raw = opts.raw !== false;
  const out: any[][] = [];

  for (let r = 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const len = Math.max(row.cellCount, row.actualCellCount);
    const vals: any[] = [];
    let hasValue = false;
    for (let c = 1; c <= len; c++) {
      const cell = row.getCell(c);
      // Skip duplicate merged slave references unless master? Keep ExcelJS value (same behavior as SheetJS only on master).
      let v = unwrapCellValue(cell.value);
      if (v === null || v === undefined || v === '') {
        vals.push(defval);
      } else {
        hasValue = true;
        if (!raw) {
          if (v instanceof Date) v = formatDateIso(v);
          else v = String(v);
        }
        vals.push(v);
      }
    }
    if (!blankrows && !hasValue) continue;
    if (blankrows || hasValue) out.push(vals);
  }
  return out;
}

export async function loadXlsxWorkbook(buf: Buffer): Promise<ExcelJS.Workbook> {
  if (isOleXls(buf)) {
    throw new Error('Legacy .xls (OLE2) files are no longer supported — please re-save the workbook as .xlsx.');
  }
  if (!isXlsxZip(buf)) {
    throw new Error('Not a valid .xlsx Excel workbook.');
  }
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as any);
  return wb;
}

export async function readWorkbookSheets(
  buf: Buffer,
  opts: { defval?: any; blankrows?: boolean; raw?: boolean } = {}
): Promise<SheetRows[]> {
  const wb = await loadXlsxWorkbook(buf);
  return wb.worksheets.map(ws => ({ name: ws.name, rows: worksheetToAoa(ws, opts) }));
}

export async function buildAoaXlsxBuffer(sheets: { name: string; rows: any[][] }[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name);
    for (const row of s.rows) ws.addRow(row);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
