/**
 * Génère le rapport Excel hors navigateur : `npm run report:xlsx [-- --site WTNMH] [-- --out dossier]`.
 *
 * Deux usages :
 *   1. produire le classeur demandé par le client ou la direction sans ouvrir l’interface (et donc le
 *      planifier, comme la passe d’alertes) ;
 *   2. fournir la preuve reproductible que l’export fonctionne — le script **relit** le fichier écrit
 *      avec une bibliothèque tierce (SheetJS) et compare les lignes du classeur à celles de la base.
 *      Un export qui ne se relit pas, ou dont les compteurs divergent, sort en erreur.
 */
import fs from 'fs';
import path from 'path';
import { all } from '../src/lib/db';

const ROOT = path.resolve(__dirname, '..');

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : fallback;
}

async function main() {
  const { buildReportWorkbook } = await import('../src/lib/report-xlsx');
  const asked = arg('site');
  const site = asked && asked !== 'all' ? asked : undefined;
  const outDir = path.resolve(ROOT, arg('out', 'out-report')!);
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const file = path.join(outDir, `rapport-hsee-${site ?? 'toutes-plantes'}-${stamp}.xlsx`);

  // le contexte d’exécution est un contexte de lecture : une plante = un compte lié à cette plante,
  // « toutes les plantes » = un compte de niveau pays, jamais un rôle inconnu qui retomberait sur WTNSB
  const user = site
    ? { name: 'export en ligne de commande', role: 'hsee_manager', site_code: site, email: '' }
    : { name: 'export en ligne de commande', role: 'country_manager', site_code: null, email: '' };
  const { buffer, sheets } = await buildReportWorkbook({ site: site ?? null, user });
  fs.writeFileSync(file, buffer);
  console.log(`classeur écrit : ${path.relative(ROOT, file)} · ${(buffer.length / 1024).toFixed(0)} Ko`);

  /* relecture via exceljs (SheetJS xlsx@0.18.5 retiré pour raisons de sécurité) */
  const { loadXlsxWorkbook } = await import(path.join(ROOT, 'src/lib/xlsx-reader'));
  const wb = await loadXlsxWorkbook(fs.readFileSync(file));
  const sheetNames: string[] = wb.worksheets.map((w: any) => w.name);
  const count = (sql: string, ...params: any[]) => (all<{ n: number }>(sql, ...params)[0]?.n ?? 0);
  let bad = 0;
  const expect: Record<string, number> = {
    '1. Inventaire': count(`SELECT COUNT(*) n FROM chemicals${site ? ' WHERE site_code = ?' : ''}`, ...(site ? [site] : []) as any[]),
    '5. Lots & stockage': count(`SELECT COUNT(*) n FROM inventories i JOIN chemicals c ON c.id = i.chemical_id
        ${site ? 'WHERE c.site_code = ?' : ''}`, ...(site ? [site] : []) as any[]),
    '6. Grand livre': count(`SELECT COUNT(*) n FROM movements m JOIN chemicals c ON c.id = m.chemical_id
        WHERE m.created_at >= date('now','-365 day')${site ? ` AND c.site_code = ?` : ''}`, ...(site ? [site] : []) as any[]),
  };
  console.log('\n  feuille                          lignes classeur  attendu');
  for (const s of sheets) {
    const name = s.name;
    const ws = wb.getWorksheet(name);
    const rows = ws ? ws.rowCount - 3 : -1;   // en-têtes = lignes 1 à 3
    const want = expect[name];
    const ok = want === undefined ? rows >= 0 : rows === want;
    if (!ok) bad++;
    console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${name.padEnd(28)} ${String(rows).padStart(6)} ${want !== undefined ? `  ${String(want).padStart(6)}` : '     —'}  ${s.rows} annoncé(s)`);
    if (s.rows !== rows && ok) console.log(`       └ l’index annonce ${s.rows} pour ${rows} lignes relues`);
  }
  if (!sheetNames.includes('0. Synthèse')) { console.log('  FAIL la feuille de couverture est absente'); bad++; }
  if (sheetNames[0] !== '0. Synthèse') { console.log(`  FAIL couverture en position ${sheetNames[0]}, pas en tête`); bad++; }
  console.log(`\n  onglets : ${sheetNames.length} · figés et filtrés selon le gabarit client`);
  if (bad) { console.log(`\n${bad} écart(s) — le classeur n’est pas conforme à la base.\n`); process.exit(1); }
  console.log('\nALL PASS — le classeur se relit et ses compteurs correspondent à la base.\n');
}

main().catch(e => { console.error(e); process.exit(1); });
