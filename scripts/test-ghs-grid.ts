import fs from 'node:fs';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { GHS_ART } from '../src/lib/ghs-pictograms';

const PAINT: any = { white: rgb(1, 1, 1), red: rgb(1, 0, 0), black: rgb(0, 0, 0) };
const KEYS = ['flame', 'flame_over_circle', 'gas_cylinder', 'corrosion', 'skull', 'exclamation', 'health', 'environment', 'explosive'] as const;

async function main() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 500]);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const CELL = 150, X0 = 30, Y0 = 460;
  for (let i = 0; i < KEYS.length; i++) {
    const key = KEYS[i];
    const art = GHS_ART[key];
    const cx = X0 + (i % 3) * (CELL + 15);
    const cy = Y0 - Math.floor(i / 3) * (CELL + 5);
    const size = 120;
    const base = size / art.vb;
    for (const p of art.pieces) {
      page.drawSvgPath(p.d, {
        x: cx + (CELL - size) / 2, y: cy - 18, scale: base * (p.k ?? 1),
        color: p.fill ? PAINT[p.fill] : undefined,
        borderColor: p.stroke ? PAINT[p.stroke] : undefined,
        borderWidth: p.stroke ? p.sw : 0,
      });
    }
    page.drawText(key, { x: cx + 8, y: cy - 4, size: 11, font, color: rgb(0.1, 0.1, 0.1) });
  }
  fs.writeFileSync('/home/user/hsee-outputs/ghs-grid.pdf', Buffer.from(await doc.save()));
  console.log('grid written');
}
main().catch(e => { console.error(e); process.exit(1); });
