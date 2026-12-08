/*
 * Renders the FDS simplifiée of selected chemical ids to data/exports so the
 * language check (scripts/qa/check-fds-lang.py) can read the printed text back.
 *   npx tsx scripts/qa/render-fds-rows.ts 1 15 16 17 43 48
 */
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { buildFdsSimplified } from '../../src/lib/fds-simple';

const ids = process.argv.slice(2).map(Number);
const root = path.join(__dirname, '..', '..');
const db = new Database(path.join(root, 'data', 'hsee.db'), { readonly: true });
const out = path.join(root, 'data', 'exports');
fs.mkdirSync(out, { recursive: true });
(async () => {
  for (const id of ids) {
    const row: any = db.prepare('select * from chemicals where id = ?').get(id);
    if (!row) { console.log(`skip ${id}: not found`); continue; }
    const bytes = await buildFdsSimplified(row);
    const file = path.join(out, `fds-lang-${id}.pdf`);
    fs.writeFileSync(file, Buffer.from(bytes));
    console.log(`wrote ${path.relative(root, file)}  (${row.ref} · ${row.name_en})`);
  }
})();
