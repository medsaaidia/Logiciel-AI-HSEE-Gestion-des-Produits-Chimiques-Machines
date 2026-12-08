/*
 * One document per product — repair for the seeded demo data.
 *
 *   npm run check:sds-files            état des lieux, code de sortie 1 si des documents sont partagés
 *   npm run check:sds-files -- --fix   génère un PDF par produit et recâble les lignes
 *
 * Why this exists: the satellite plants of the benchmark demo were seeded by *reusing* the file
 * path of a WTNSB document. Ninety-six `sds_documents` rows ended up pointing at thirty-four
 * files, so opening the « document officiel » of a WTNMH drum could show the safety sheet of a
 * WTNSB product with another name, another classification and another first-aid section. A shared
 * attachment is not a cosmetic duplicate: it is a document that will be believed.
 *
 * The repair generates, for each affected product, a real PDF from the platform's own writer
 * (`src/lib/pdf.ts`) carrying that product's identity, and repoints the row at it. Nothing is
 * deleted; the WTNSB owner of a file keeps its original document.
 */
import fs from 'node:fs';
import path from 'node:path';
import { all, get, run, tx } from '../src/lib/db';
import { buildSdsPdf } from '../src/lib/pdf';

const DRY = process.argv.includes('--dry') || !process.argv.includes('--fix');
const UPLOADS = path.join(process.cwd(), 'data', 'uploads');

type Row = { id: number; chemical_id: number; file_path: string; title: string; issuer: string; size: number };
const rows = all<Row>(`SELECT s.id, s.chemical_id, s.file_path, s.title, s.issuer, s.size
                         FROM sds_documents s ORDER BY s.id`);

const byPath = new Map<string, Row[]>();
for (const r of rows) {
  const key = String(r.file_path ?? '');
  if (!key) continue;
  if (!byPath.has(key)) byPath.set(key, []);
  byPath.get(key)!.push(r);
}

const shared = [...byPath.entries()].filter(([, list]) => new Set(list.map(r => r.chemical_id)).size > 1);
// un document est « absent » quand son nom ne correspond à aucun fichier de data/uploads —
// c'est le nom qui est stocké en base, jamais le chemin absolu de la machine qui l'a écrit.
const resolve = (v: unknown) => path.join(UPLOADS, path.basename(String(v).replace(/\\/g, '/')));
const missing = rows.filter(r => r.file_path && !fs.existsSync(resolve(r.file_path)));
console.log(`lignes de documents   : ${rows.length}`);
console.log(`fichiers distincts    : ${byPath.size}`);
console.log(`fichiers partagés     : ${shared.length} → ${shared.reduce((a, [, l]) => a + (l.length - 1), 0)} ligne(s) à dériver`);
console.log(`fichiers absents      : ${missing.length}`);
for (const [p, list] of shared.slice(0, 5)) {
  console.log(`  · ${path.basename(p)} ← produits ${[...new Set(list.map(r => r.chemical_id))].join(', ')}`);
}

// portabilité : un chemin absolu casse la lecture dès que le projet change de machine
const absolute = rows.filter(r => path.isAbsolute(String(r.file_path ?? '')) || /^[a-zA-Z]:[\\/]/.test(String(r.file_path ?? '')));
console.log(`chemins absolus (non portables) : ${absolute.length}`);

const toFix = shared.flatMap(([, list]) => list.slice(1));   // le premier produit garde le fichier
if (!toFix.length && !missing.length && !absolute.length) { console.log('\nRien à réparer : un document par produit, et des chemins portables.'); process.exit(0); }
const repairs = toFix.length + missing.length + absolute.length;
if (DRY) {
  console.log(`\n${repairs} correction(s) disponibles (${toFix.length} document(s) à dériver, ${missing.length} fichier(s) absent(s), ${absolute.length} chemin(s) non portables).`);
  console.log('Relancer avec -- --fix : les chemins sont ramenés au nom de fichier et tout document manquant est régénéré.');
  process.exit(repairs ? 1 : 0);
}

async function repair() {
  fs.mkdirSync(UPLOADS, { recursive: true });
  let done = 0;
for (const row of [...toFix, ...missing]) {
  const c = get<any>('SELECT * FROM chemicals WHERE id = ?', row.chemical_id);
  if (!c) continue;
  const parse = (v: any, d: any) => { try { const x = JSON.parse(v ?? 'null'); return x ?? d; } catch { return d; } };
  const bytes = await buildSdsPdf({
    site: c.site_code ?? undefined,   // l’en-tête et les numéros d’urgence de LA plante, pas de WTNSB
    ref: c.ref, name: c.name_en || c.name_fr || c.ref, cas: c.cas_number || '', formula: c.molecular_formula || '',
    ghClass: c.gh_class || '', signal: c.signal_word || '—', hazard: parse(c.h_statements, []),
    issuer: `${c.site_code ?? '—'} — fiche générée par la plateforme à partir de la fiche produit, à remplacer par le PDF du fournisseur`,
    issueDate: new Date().toISOString().slice(0, 10),   // la plateforme a généré cette fiche aujourd’hui
  });
  const fileName = `${c.site_code ?? 'SITE'}-${String(c.ref).replace(/[^\w-]/g, '')}-${c.id}-sds-en.pdf`;
  const dest = path.join(UPLOADS, fileName);
  fs.writeFileSync(dest, Buffer.from(bytes));
  tx(() => {
    run(`UPDATE sds_documents SET file_name = ?, file_path = ?, size = ?, mime_type = 'application/pdf' WHERE id = ?`,
      fileName, fileName, bytes.length, row.id);          // le nom, pas le chemin : portable
  });
  done++;
}
  let normalized = 0;
  for (const r of all<{ id: number; file_path: string }>(`SELECT id, file_path FROM sds_documents
      WHERE file_path IS NOT NULL AND file_path <> '' AND (file_path LIKE '/%' OR file_path LIKE '%\\\\%' OR file_path LIKE '%..%')`)) {
    const base = path.basename(String(r.file_path).replace(/\\/g, '/'));
    tx(() => run('UPDATE sds_documents SET file_path = ? WHERE id = ?', base, r.id));
    normalized++;
  }
  console.log(`\ndocuments régénérés : ${done} · chemins ramenés au nom de fichier : ${normalized}`);
  const after = all<{ n: number }>(`SELECT COUNT(*) n FROM (SELECT file_path FROM sds_documents GROUP BY file_path
      HAVING COUNT(DISTINCT chemical_id) > 1)`)[0].n;
  const stillMissing = all<any>('SELECT file_path FROM sds_documents').filter(r => r.file_path && !fs.existsSync(resolve(r.file_path))).length;
  console.log(`partages restants : ${after} · fichiers absents restants : ${stillMissing}`);
  // ne reste-t-il que des noms de fichiers résolus dans data/uploads ?
  const rows2 = all<{ file_path: string }>('SELECT file_path FROM sds_documents WHERE file_path IS NOT NULL AND file_path <> \'\'');
  const stillAbs = rows2.filter(r => path.isAbsolute(String(r.file_path)) || String(r.file_path).includes('..') || /[\\/]/.test(String(r.file_path))).length;
  console.log(`chemins non portables restants : ${stillAbs}`);
  process.exit(after || stillMissing || stillAbs ? 1 : 0);
}

repair().catch(e => { console.error(e); process.exit(1); });
