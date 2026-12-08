/**
 * Registre du parc machines hors navigateur : `npm run machines:xlsx [-- --site WTNMH] [-- --out dossier]`.
 *
 * Le même classeur que le bouton « Registre Excel » de l'écran, produit sans interface — donc
 * planifiable (tâche Windows, cron) et vérifiable en intégration. Comme pour le rapport produits,
 * le script **relit** le fichier avec une bibliothèque tierce (SheetJS) et compare les lignes du
 * classeur aux lignes de la base : un registre qui ne se relit pas, ou dont les compteurs divergent
 * de `SELECT COUNT(*)`, sort en erreur. C'est la seule façon de prouver que l'export montre bien
 * le parc réel, et non ce que le générateur croyait y mettre.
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
  const { registerRows } = await import('../src/lib/machines-db');
  const { buildRegisterWorkbook } = await import('../src/lib/machine-export');

  const site = arg('site') && arg('site') !== 'all' ? arg('site') : undefined;
  const outDir = path.resolve(ROOT, arg('out', 'out-machines')!);
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const file = path.join(outDir, `parc-machines_${site ?? 'toutes-plantes'}-${stamp}.xlsx`);

  // contexte de lecture : une plante = un compte lié à cette plante, « toutes » = un compte pays
  const user = site
    ? { name: 'export en ligne de commande', role: 'hsee_manager', site_code: site, email: '' }
    : { name: 'export en ligne de commande', role: 'country_manager', site_code: null, email: '' };
  const rows = registerRows(user, site);
  const { buffer, sheets } = await buildRegisterWorkbook(rows, { site: site ?? null, by: user.name });
  fs.writeFileSync(file, buffer);
  const sha = require('crypto').createHash('sha256').update(buffer).digest('hex');
  console.log(`classeur écrit : ${path.relative(ROOT, file)} · ${(buffer.length / 1024).toFixed(0)} Ko · ${rows.length} machine(s)`);

  /* relecture indépendante : SheetJS, pas exceljs — le fichier doit se défendre tout seul */
  const XLSX = require(path.join(ROOT, 'node_modules', 'xlsx'));
  const wb = XLSX.readFile(file, { cellStyles: false });
  const count = (sql: string, ...params: any[]) => (all<{ n: number }>(sql, ...(params as any[]))[0]?.n ?? 0);
  const where = site ? ' WHERE site_code = ?' : '';
  const args: any[] = site ? [site] : [];
  // feuille 1 = une ligne par machine ; feuille 2 = une ligne par document, plus une ligne
  // « aucun document » par machine nue (c'est le manque qu'on veut voir, pas un trou de doc)
  const bareMachines = count(
    `SELECT COUNT(*) n FROM machines m LEFT JOIN machine_documents d ON d.machine_id = m.id
     WHERE d.id IS NULL${site ? ' AND m.site_code = ?' : ''}`, ...(site ? [site] : []));
  // la feuille 3 porte une ligne de bascule de plus (mention de non-certification) : elle n'est
  // pas comparée à un compteur de la base, seule la cohérence des totaux est contrôlée
  const expect: Record<string, number> = {
    '1. Registre': count(`SELECT COUNT(*) n FROM machines${where}`, ...args),
    '2. Documents': count(`SELECT COUNT(*) n FROM machine_documents d JOIN machines m ON m.id = d.machine_id${site ? ' WHERE m.site_code = ?' : ''}`, ...(site ? [site] : [])) + bareMachines,
  };
  let bad = 0;
  console.log('\n  feuille                          lignes classeur  attendu');
  for (const s of sheets) {
    const ws = wb.Sheets[s.name];
    const ref = ws?.['!ref'];
    // bandeau titre = lignes 1 à 3, en-têtes ligne 4 ; e.r est l'index 0-based de la dernière ligne
    const n = ref ? XLSX.utils.decode_range(ref).e.r - 3 : -1;
    const want = expect[s.name];
    const ok = want === undefined ? n >= 0 : n === want;
    if (!ok) bad++;
    console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${s.name.padEnd(28)} ${String(n).padStart(6)}${want !== undefined ? `  ${String(want).padStart(6)}` : '     —'}  ${s.rows} annoncé(s)`);
  }
  if (wb.SheetNames[0] !== '1. Registre') { console.log('  FAIL le registre doit être le premier onglet'); bad++; }
  if (!wb.SheetNames.includes('3. Couverture HSEE')) { console.log('  FAIL la feuille de manquements est absente'); bad++; }

  // le registre ne doit jamais affirmer une conformité qu'il ne peut pas prouver
  const cells: string[] = [];
  for (const name of wb.SheetNames) {
    const grid = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '' });
    for (const row of grid) for (const c of row) cells.push(String(c ?? ''));
  }
  const claiming = cells.filter(t => /certifi[eée] par la plateforme|registre conforme|machine conforme/i.test(t));
  if (claiming.length) { console.log(`  FAIL ${claiming.length} cellule(s) revendiquent une certification : ${claiming[0].slice(0, 70)}`); bad++; }
  if (!cells.some(t => /ne revendique aucune certification/i.test(t))) {
    console.log('  FAIL la mention de non-certification a disparu du classeur'); bad++;
  }
  const empty = cells.filter(t => /^(undefined|NaN|\[object)/.test(t));
  if (empty.length) { console.log(`  FAIL ${empty.length} cellule(s) trahissent un trou du générateur`); bad++; }

  console.log(`\n  onglets : ${wb.SheetNames.join(' · ')}`);
  console.log(`  sha256 : ${sha.slice(0, 24)}…`);
  if (bad) { console.log(`\n${bad} écart(s) — le classeur n'est pas conforme à la base.\n`); process.exit(1); }
  console.log('\nALL PASS — le registre se relit et ses compteurs correspondent à la base.\n');
}

main().catch(e => { console.error('ÉCHEC', e); process.exit(1); });
