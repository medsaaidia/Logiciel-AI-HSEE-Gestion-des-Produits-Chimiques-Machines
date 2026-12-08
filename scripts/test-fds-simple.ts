/* Offline generator test: builds "FDS simplifiée" PDFs for sample chemicals. */
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { buildFdsSimplified } from '../src/lib/fds-simple';

async function main() {
  const db = new Database(path.join(process.cwd(), 'data', 'hsee.db'), { readonly: true });
  const withPictos = db.prepare(
    `SELECT * FROM chemicals WHERE pictograms IS NOT NULL AND pictograms != '[]' AND pictograms != '' ORDER BY id LIMIT 2`
  ).all() as any[];
  const noPictos = db.prepare(
    `SELECT * FROM chemicals WHERE pictograms IS NULL OR pictograms = '[]' OR pictograms = '' ORDER BY id LIMIT 1`
  ).all() as any[];
  const rows = [...withPictos, ...noPictos];
  const outDir = '/home/user/hsee-outputs';
  fs.mkdirSync(outDir, { recursive: true });
  for (const chem of rows) {
    const bytes = await buildFdsSimplified(chem);
    const out = path.join(outDir, `fds-${String(chem.ref).replace(/[^\w.-]+/g, '_')}.pdf`);
    fs.writeFileSync(out, Buffer.from(bytes));
    let h: string[] = [];
    let p: string[] = [];
    try { h = JSON.parse(chem.h_statements || '[]'); } catch {}
    try { p = JSON.parse(chem.pictograms || '[]'); } catch {}
    console.log(`${chem.ref} | ${chem.name_en} | ${bytes.length}B | picto=[${p.join(',')}] H=[${h.join(',')}] state=${chem.physical_state} -> ${out}`);
  }
  db.close();
  console.log(rows.length ? 'GENERATED OK' : 'NO ROWS');
}

main().catch((e) => { console.error(e); process.exit(1); });
