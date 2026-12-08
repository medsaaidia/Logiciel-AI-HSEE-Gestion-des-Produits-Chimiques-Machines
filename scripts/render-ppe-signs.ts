/* Visual + parser verification for the ISO 7010 PPE sign artwork (src/lib/iso-7010.ts).
 * 1) every emitted `d` must parse through pdf-lib's svgPathToOperators (the PDF renderer);
 * 2) renders all signs into one PDF using ONLY the non-zero fill rule, exactly like
 *    drawPictogram() does in the FDS simplifiée generator — so any hole/winding problem
 *    shows up here.
 *   npx tsx scripts/render-ppe-signs.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument, rgb } from 'pdf-lib';
import { PPE_SIGNS, PPE_SIGN_PAINT } from '../src/lib/iso-7010';

// pdf-lib exposes the SVG path compiler internally — used here only as a parser probe
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { svgPathToOperators } = require(path.join(process.cwd(), 'node_modules/pdf-lib/cjs/api/svgPath.js'));

async function main() {
  const keys = Object.keys(PPE_SIGNS) as (keyof typeof PPE_SIGNS)[];
  let ok = 0, bad = 0, subpaths = 0;
  for (const k of keys) {
    for (const p of PPE_SIGNS[k].pieces) {
      subpaths += (p.d.match(/M/g) || []).length;
      try { svgPathToOperators(p.d); ok++; }
      catch (e) { bad++; console.log(`PARSE FAIL ${k}: ${(e as Error).message}`); }
    }
  }
  console.log(`svgPathToOperators: ${ok} paths OK, ${bad} failed · ${subpaths} subpaths total`);

  const doc = await PDFDocument.create();
  const size = 150, gap = 18, perRow = 4;
  const rows = Math.ceil(keys.length / perRow);
  const page = doc.addPage([perRow * (size + gap) + gap, rows * (size + gap) + gap]);
  const paint: Record<string, ReturnType<typeof rgb>> = { blue: rgb(0, 0.325, 0.529), white: rgb(1, 1, 1) };
  for (const [i, k] of keys.entries()) {
    const art = PPE_SIGNS[k];
    const col = i % perRow, row = Math.floor(i / perRow);
    const x = gap + col * (size + gap);
    const y = page.getHeight() - gap - size - row * (size + gap);
    page.drawRectangle({ x: x - 6, y: y - 6, width: size + 12, height: size + 12, color: rgb(0.93, 0.94, 0.96) });
    for (const p of art.pieces) {
      page.drawSvgPath(p.d, { x, y, scale: size / art.vb, color: paint[p.fill] ?? paint.blue });
    }
    console.log(`${k}: ${art.pieces.length} pieces (${art.pieces.map(p => p.fill + (p.rule ? '/evenodd' : '')).join(' ')})`);
  }
  const out = '/home/user/iso7010/ppe-signs.pdf';
  fs.writeFileSync(out, await doc.save());
  console.log('wrote', out, '· blue disc =', PPE_SIGN_PAINT.blue);
}

main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
