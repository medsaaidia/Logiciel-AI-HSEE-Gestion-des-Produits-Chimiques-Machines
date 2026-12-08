import fs from 'node:fs';
import { PDFDocument, rgb } from 'pdf-lib';
import { GHS_ART } from '../src/lib/ghs-pictograms';
const PAINT: any = { white: rgb(1, 1, 1), red: rgb(1, 0, 0), black: rgb(0, 0, 0) };
async function main() {
  const key = process.argv[2] as any;
  const art = GHS_ART[key as keyof typeof GHS_ART];
  const doc = await PDFDocument.create();
  const page = doc.addPage([300, 300]);
  const size = 280, base = size / art.vb;
  for (const p of art.pieces) {
    page.drawSvgPath(p.d, { x: 10, y: 290, scale: base * (p.k ?? 1),
      color: p.fill ? PAINT[p.fill] : undefined,
      borderColor: p.stroke ? PAINT[p.stroke] : undefined,
      borderWidth: p.stroke ? p.sw : 0 });
  }
  fs.writeFileSync(`/home/user/hsee-outputs/mine-${key}.pdf`, Buffer.from(await doc.save()));
}
main().catch(e => { console.error(e); process.exit(1); });
