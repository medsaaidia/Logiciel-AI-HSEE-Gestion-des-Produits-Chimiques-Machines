/*
 * Layout-aware PDF text reconstruction for SDS parsing.
 *
 * `extractText()` (plain text join) is enough for a well-formed sheet, but it is
 * what made real supplier SDSs fail here: multi-column tables lose their row
 * structure (the CAS number of the next row lands on the previous line), and a
 * heading printed as "3" in one cell and "COMPOSITION" in the next comes back as
 * two unrelated lines. This module rebuilds *lines* from the text items' page
 * coordinates instead:
 *
 *   • items are bucketed by baseline (y) with a tolerance, then sorted by x;
 *   • a horizontal gap wider than ~1.6× the space width becomes a " | " cell
 *     separator, which is what makes section-3 ingredient rows parseable;
 *   • each line keeps its font size and the bold-ness of its fonts, which is how
 *     heading candidates are recognised when the document prints no section
 *     numbers at all (a 1-2 pt jump is the only cue in many Swiss/German sheets);
 *   • a page with no text items but images is reported as a scan, so the caller
 *     can say "this PDF has no text layer" instead of "only 1/16 sections found".
 *
 * Everything degrades to the plain-text path if a PDF confuses pdf.js — parsing
 * must never fail because the nicer extractor did.
 */

export interface SdsLine {
  text: string;
  /** table cells, when the line came from a column grid (≥ 2 cells) */
  cells: string[];
  page: number;
  y: number;
  /** font size in pt (max over the line) */
  size: number;
  bold: boolean;
  /** true when the line begins a new page (page headers repeat, so this matters) */
  pageStart: boolean;
}

export interface SdsLayout {
  lines: SdsLine[];
  text: string;
  pages: number;
  chars: number;
  /** pages that hold no extractable text but do hold images → scanned */
  imageOnlyPages: number[];
  medianSize: number;
}

interface Item {
  str: string;
  transform: number[];
  width: number;
  height: number;
  fontName?: string;
  hasEOL?: boolean;
}

const CELL_GAP = 1.6;      // × the space glyph width
const LINE_TOL = 2.6;      // pt: items this close in y share a line

export async function extractSdsLayout(buf: Buffer): Promise<SdsLayout> {
  const { getDocumentProxy, extractText } = await import('unpdf');
  const empty: SdsLayout = { lines: [], text: '', pages: 0, chars: 0, imageOnlyPages: [], medianSize: 10 };

  let doc: any;
  try {
    doc = await getDocumentProxy(new Uint8Array(buf));
  } catch {
    const { text } = await extractText(await importThen(buf), { mergePages: true });
    return { ...empty, text: String(text ?? ''), chars: String(text ?? '').length };
  }

  const lines: SdsLine[] = [];
  const imageOnlyPages: number[] = [];
  const sizes: number[] = [];
  const pages: number = doc.numPages ?? 0;

  for (let p = 1; p <= pages; p++) {
    let items: Item[] = [];
    try {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      items = (tc.items ?? []) as Item[];
    } catch {
      items = [];
    }
    const painted = items.filter((it) => (it.str ?? '').trim() !== '');
    if (!painted.length) {
      imageOnlyPages.push(p);
      continue;
    }
    // bucket by baseline
    const rows: { y: number; items: Item[] }[] = [];
    for (const it of painted.sort((a, b) => a.transform[5] - b.transform[5] || a.transform[4] - b.transform[4])) {
      const y = it.transform[5];
      const x = it.transform[4];
      let row = rows.find((r) => Math.abs(r.y - y) <= LINE_TOL);
      if (!row) {
        row = { y, items: [] };
        rows.push(row);
      }
      row.items.push(it);
      row.y = (row.y * (row.items.length - 1) + y) / row.items.length;
    }
    for (const row of rows.sort((a, b) => b.y - a.y)) {
      const its = row.items.slice().sort((a, b) => a.transform[4] - b.transform[4]);
      const cells: string[] = [];
      let cur = '';
      let size = 0;
      let bold = false;
      let prevEnd = 0;
      let spaceW = 0;
      for (const it of its) {
        const s = (it.str ?? '').replace(/\u00ad/g, '');
        size = Math.max(size, Math.abs(it.height) || Math.abs(it.transform[3]) || 0);
        if (/bold|black|heavy|semibold|medium/i.test(it.fontName ?? '')) bold = true;
        spaceW = spaceW || Math.max(1.2, size * 0.28);
        const x = it.transform[4];
        if (cur && x - prevEnd > spaceW * CELL_GAP) {
          cells.push(cur);
          cur = '';
        } else if (cur && !/ $/.test(cur) && !/^\s/.test(s) && s.trim()) {
          cur += ' ';
        }
        cur += s;
        prevEnd = x + (it.width || 0);
      }
      if (cur) cells.push(cur);
      const text = cells.join(' ').replace(/\s+/g, ' ').trim();
      if (!text) continue;
      if (size) sizes.push(size);
      lines.push({
        text,
        cells: cells.length > 1 ? cells.map((c) => c.trim()) : [],
        page: p,
        y: row.y,
        size: size || 10,
        bold,
        pageStart: row === rows[0],
      });
    }
  }

  if (!lines.length) {
    // fall back to the crude extractor; keeps working for unusual encodings
    const { text } = await extractText(doc, { mergePages: true });
    const t = String(text ?? '');
    return {
      lines: t.split(/\r?\n/).filter((l: string) => l.trim()).map((l: string, i: number) => ({
        text: l.trim(), cells: [], page: 1, y: -i, size: 10, bold: false, pageStart: false,
      })),
      text: t, pages, chars: t.length, imageOnlyPages, medianSize: 10,
    };
  }

  sizes.sort((a, b) => a - b);
  const medianSize = sizes[Math.floor(sizes.length / 2)] || 10;
  return { lines, text: lines.map((l) => l.text).join('\n'), pages, chars: lines.reduce((n, l) => n + l.text.length, 0), imageOnlyPages, medianSize };
}

async function importThen(buf: Buffer) {
  const { getDocumentProxy } = await import('unpdf');
  return getDocumentProxy(new Uint8Array(buf));
}

/**
 * A scan has no usable text layer. Two signatures: every page is image-only, or
 * the character count per page is far below what any real typeset page holds
 * (< 120 ch/page means the "text" is a header/footer strip).
 */
export function looksScanned(l: SdsLayout): boolean {
  if (!l.pages) return l.chars < 40;
  if (l.imageOnlyPages.length === l.pages) return true;
  return l.chars / l.pages < 120;
}

/** Heading candidate flags for the section aligner. */
export function headingScore(line: SdsLine, medianSize: number, aliasHit: number): number {
  let s = 0;
  if (aliasHit > 0) s += aliasHit * 3;
  if (line.size >= medianSize + 0.8) s += 2;
  if (line.size >= medianSize + 2.5) s += 1;
  if (line.bold) s += 1;
  const up = line.text.replace(/[^A-Za-zÀ-ÿ]/g, '');
  if (up.length > 3 && up === up.toUpperCase()) s += 1;
  if (line.text.length > 110) s -= 3;
  if (/[.;]$/.test(line.text) && !/^\d/.test(line.text)) s -= 2;
  if (/\.{3}\s*\d*$/.test(line.text) || /…\s*\d*$/.test(line.text)) s -= 4;   // table of contents
  if (/\s\d{1,3}\s*$/.test(line.text) && line.text.length < 60) s -= 1;      // "… 12" page ref
  return s;
}
