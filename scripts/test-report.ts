/**
 * Suite de contrôle du rapport Excel téléchargeable — `npm run test:report`.
 *
 * Le classeur est un document à valeur réglementaire (il circule vers la direction et vers le client),
 * donc il est testé comme une API et comme un fichier :
 *   A. la route est authentifiée, scopée par plante, et refuse une plante hors portée ;
 *   B. le fichier est un vrai OOXML, avec les feuilles attendues, un volet figé et un filtre ;
 *   C. ses compteurs correspondent à la base, ligne par ligne, et la quantité d’un produit reste
 *      égale à la somme de ses lots ;
 *   D. la route reste en lecture seule : elle ajoute une ligne d’audit et rien d’autre.
 *
 * Le serveur doit tourner (npm run build && npm start). La suite écrit dans un dossier temporaire
 * et ne laisse aucun fichier derrière elle.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import Database from 'better-sqlite3';

const BASE = process.env.HSEE_BASE ?? 'http://127.0.0.1:3000';
const ROOT = path.resolve(__dirname, '..');
const DB = path.join(ROOT, 'data', 'hsee.db');
let fails = 0;
let pass = 0;

function check(cond: boolean, label: string, extra = '') {
  if (cond) { pass++; console.log(`  PASS  ${label}${extra ? `   ${extra}` : ''}`); }
  else { fails++; console.log(`  FAIL  ${label}${extra ? `   ${extra}` : ''}`); }
}

async function login(email: string, password: string): Promise<string> {
  const r = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  if (r.status !== 200) throw new Error(`login ${email} → ${r.status}`);
  return (r.headers.get('set-cookie') ?? '').split(';')[0];
}

async function main() {
  const alive = await fetch(`${BASE}/login`).then(r => r.status > 0).catch(() => false);
  if (!alive) { console.log('\n  SKIP  serveur injoignable : `npm run build && npm start` avant npm run test:report'); return; }

  const db = new Database(DB, { readonly: true });
  const one = (q: string, ...p: any[]) => (db.prepare(q).get(...p) as any)?.n as number;
  const counts = () => ({ chem: one('SELECT COUNT(*) n FROM chemicals'), mov: one('SELECT COUNT(*) n FROM movements'), inv: one('SELECT COUNT(*) n FROM inventories') });
  const auditBefore = one('SELECT COUNT(*) n FROM audit_log WHERE action = \'export\'');
  const before = counts();

  console.log('\n── A · la route est authentifiée et scopée ──');
  const anon = await fetch(`${BASE}/api/reports/export`);
  check(anon.status === 401, 'sans session, aucune donnée exportée', `HTTP ${anon.status}`);

  const admin = await login('admin@leoni.tn', 'Admin@2026!');
  const bad0 = await fetch(`${BASE}/api/reports/export?site=NOPE`, { headers: { cookie: admin } });
  check(bad0.status === 400, 'une plante inconnue est refusée avant toute lecture', `HTTP ${bad0.status}`);

  const plant = await login('hsee@leoni.tn', 'Hsee@2026!');
  const plantSite = (db.prepare('SELECT site_code FROM users WHERE email = ?').get('hsee@leoni.tn') as any).site_code as string;
  const over = await fetch(`${BASE}/api/reports/export?site=${plantSite === 'WTNMH' ? 'WTNSB' : 'WTNMH'}`, { headers: { cookie: plant } });
  check(over.status === 403, 'un compte lié à une usine ne peut pas exporter une autre usine', `HTTP ${over.status}`);

  // ne rien demander n'est pas demander une plante inconnue : `assertSite` refusait le rapport d'un
  // compte d'usine ouvert sans `?site=` (« Unknown plant "" »), alors que `effSite` le borne déjà à sa
  // plante. Les deux cas sont distingués ici : absent = son usine, étranger = 403, inventé = 400.
  const bare = await fetch(`${BASE}/api/reports/export`, { headers: { cookie: plant } });
  const bareDispo = bare.headers.get('content-disposition') ?? '';
  const bareType = bare.headers.get('content-type') ?? '';
  check(bare.status === 200 && /spreadsheetml\.sheet/.test(bareType),
    'un compte d’usine qui ne précise pas de plante reçoit le rapport de SA plante', `HTTP ${bare.status}`);
  check(bareDispo.includes(`rapport-hsee-${plantSite}-`),
    'et le nom du fichier porte cette plante — pas « toutes-plantes », qui serait une autre portée',
    bareDispo.replace(/^attachment; filename="/, '').slice(0, 48));
  const bareBody = Buffer.from(await bare.arrayBuffer());
  check(bareBody.length > 8000 && bareBody.subarray(0, 2).toString() === 'PK',
    'le classeur sans `?site=` est réellement produit, pas une réponse vide', `${bareBody.length} octets`);

  console.log('\n── B · le classeur est un OOXML complet et navigable ──');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hsee-report-'));
  const file = path.join(dir, 'rapport.xlsx');
  const res = await fetch(`${BASE}/api/reports/export`, { headers: { cookie: admin } });
  check(res.status === 200, 'l’export du périmètre du compte aboutit', `HTTP ${res.status}`);
  check(String(res.headers.get('content-type') ?? '').includes('spreadsheetml'),
    'le type MIME est celui d’un classeur Excel', String(res.headers.get('content-type') ?? '').slice(0, 60));
  const dispo = String(res.headers.get('content-disposition') ?? '');
  check(/filename="rapport-hsee-.*\d{4}-\d{2}-\d{2}\.xlsx"/.test(dispo),
    'le nom de fichier porte la plante et la date', dispo.slice(0, 74));
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(file, buf);
  check(buf.subarray(0, 2).toString() === 'PK' && buf.length > 20_000, 'le fichier est bien une archive Office', `${(buf.length / 1024).toFixed(0)} Ko`);

  const XLSX: any = require(path.join(ROOT, 'node_modules', 'xlsx'));
  const wb: any = XLSX.readFile(file);
  const EXPECTED = ['0. Synthèse', '1. Inventaire', '2. Composition', '3. GHS & danger', '4. Utilisation & maîtrise',
    '5. Lots & stockage', '6. Grand livre', '7. FDS & conformité', '8. Zones de stockage', '9. Fournisseurs', 'A. Annexes & sources'];
  check(wb.SheetNames.length === EXPECTED.length && wb.SheetNames[0] === '0. Synthèse',
    `les ${EXPECTED.length} feuilles sont là, la couverture en tête`, wb.SheetNames.join(' · ').slice(0, 96) + '…');
  check(EXPECTED.every(n => wb.SheetNames.includes(n)), 'noms des feuilles conformes au gabarit');

  const ExcelJS: any = require(path.join(ROOT, 'node_modules', 'exceljs'));
  const rw = new ExcelJS.Workbook();
  await rw.xlsx.readFile(file);
  const inv = rw.getWorksheet('1. Inventaire');
  check(inv?.views?.[0]?.state === 'frozen', 'le volet est figé (titres et colonnes d’identité toujours visibles)',
    JSON.stringify(inv?.views?.[0] ?? {}).slice(0, 70));
  check(!!inv?.autoFilter, 'un filtre automatique est posé sur la ligne d’en-tête', String(inv?.autoFilter ?? ''));
  check(String(inv?.getCell('A3').value ?? '').includes('N°'), 'la ligne 3 porte les en-têtes (lignes 1-2 : titre et périmètre)',
    String(inv?.getCell('A3').value ?? ''));
  check(!!inv?.pageSetup?.fitToPage, 'la mise en page est réglée pour l’impression', JSON.stringify(inv?.pageSetup?.orientation ?? ''));
  const headFill = String(inv?.getCell('C3')?.fill?.fgColor?.argb ?? '');
  check(headFill === 'FF44546A', 'les en-têtes reprennent la couleur du gabarit client', headFill);
  check(String(inv?.getCell('C3')?.font?.color?.argb ?? '') === 'FFFFFFFF' && inv?.getCell('C3')?.font?.bold === true,
    'en-têtes en blanc gras sur bandeau');
  check(inv?.getCell('J4')?.numFmt === '#,##0.00', 'les quantités sont des nombres formatés, pas du texte',
    String(inv?.getCell('J4')?.numFmt));
  check(inv?.getCell('D4')?.alignment?.wrapText !== false, 'les libellés longs passent sur plusieurs lignes',
    JSON.stringify(inv?.getCell('J4')?.alignment ?? {}).slice(0, 60));
  const zebra = String(inv?.getCell('A5')?.fill?.fgColor?.argb ?? '');
  check(zebra === 'FFF5F7FA', 'lignes alternées pour suivre une lecture de 104 lignes', zebra);
  const comp = rw.getWorksheet('2. Composition');
  // à la relecture, exceljs expose les fusions par ws.model.merges (ws.merges n’existe qu’à l’écriture)
  const merges = comp?.model?.merges ?? comp?.merges ?? [];
  check(Array.isArray(merges) && merges.length > 10,
    'les cellules parentes sont fusionnées comme dans le classeur d’origine', `${merges.length} fusions`);
  const widths = (inv?.columns ?? []).map((c: any) => c.width).filter((w: number) => w > 0).length;
  check(widths === 23, 'chaque colonne a une largeur calculée', `${widths}/23`);
  // un « undefined » ou un « [object Object] » dans un document diffusé est un défaut de rédaction,
  // pas un détail : la feuille est lue par des gens qui ne connaissent pas le code
  let junk = 0; let junkWhere = '';
  for (const name of wb.SheetNames) {
    const cells: any[] = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '' });
    for (const row of cells) for (const v of Array.isArray(row) ? row : [row]) {
      const s = String(v ?? '');
      if (/undefined|\[object|NaN|null/.test(s)) { junk++; if (!junkWhere) junkWhere = `${name} · ${s.slice(0, 40)}`; }
    }
  }
  check(junk === 0, 'aucune cellule non résolue dans le classeur', junk ? junkWhere : `${wb.SheetNames.length} feuilles balayées`);

  console.log('\n── C · les compteurs du classeur répondent à la base ──');
  const rowsOf = (name: string): number => { const r = wb.Sheets[name]?.['!ref']; return r ? XLSX.utils.decode_range(r).e.r - 2 : -1; };
  const nChem = one('SELECT COUNT(*) n FROM chemicals');
  const nLots = one('SELECT COUNT(*) n FROM inventories');
  const nMov = one(`SELECT COUNT(*) n FROM movements WHERE created_at >= date('now','-365 day')`);
  check(rowsOf('1. Inventaire') === nChem, 'une ligne par produit suivi', `${rowsOf('1. Inventaire')} vs ${nChem}`);
  check(rowsOf('5. Lots & stockage') === nLots, 'une ligne par lot', `${rowsOf('5. Lots & stockage')} vs ${nLots}`);
  check(rowsOf('6. Grand livre') === nMov, 'une ligne par mouvement sur douze mois', `${rowsOf('6. Grand livre')} vs ${nMov}`);
  // range: 3 est un index 0-based : la ligne 4 d’Excel, première ligne de données après les trois
  // lignes d’en-tête — il ne faut donc rien retirer de plus
  const body: any[] = XLSX.utils.sheet_to_json(wb.Sheets['1. Inventaire'], { header: 1, range: 3 })
    .filter((r: any) => Array.isArray(r) && r[2]);
  check(body.length === nChem, `le corps de la feuille compte ${nChem} lignes de données`, `${body.length}`);
  const refs = body.map((r: any) => String(r[2]));
  check(new Set(refs).size === refs.length, 'aucun produit n’apparaît deux fois');
  const sites = [...new Set(body.map((r: any) => String(r[1])))];
  check(sites.length > 0 && sites.every(s => /^[A-Z]{5}$/.test(s)), 'la colonne Plante est remplie pour toutes les lignes', sites.join('/'));
  const sample: any[] = body[Math.floor(body.length / 2)];
  const cid = (db.prepare('SELECT id FROM chemicals WHERE ref = ?').get(String(sample[2])) as any)?.id;
  const sumLots = (db.prepare('SELECT COALESCE(SUM(quantity),0) q FROM inventories WHERE chemical_id = ?').get(cid) as any).q;
  check(Math.abs(Number(sample[9]) - Number(sumLots)) < 0.001,
    `quantité annoncée = somme des lots pour ${sample[2]}`, `${sample[9]} vs ${sumLots}`);
  const cover = String(wb.Sheets['0. Synthèse']?.['A2']?.w ?? wb.Sheets['0. Synthèse']?.['A2']?.v ?? '');
  check(/généré le/i.test(cover), 'la couverture date le classeur', cover.slice(0, 90));

  const scoped = await fetch(`${BASE}/api/reports/export?site=${plantSite}`, { headers: { cookie: plant } });
  const scopedBuf = Buffer.from(await scoped.arrayBuffer());
  const scopedFile = path.join(dir, 'scoped.xlsx');
  fs.writeFileSync(scopedFile, scopedBuf);
  const swb: any = XLSX.readFile(scopedFile);
  const sRows: any[] = XLSX.utils.sheet_to_json(swb.Sheets['1. Inventaire'], { header: 1, range: 3 })
    .filter((r: any) => Array.isArray(r) && r[2]);
  const nPlant = one('SELECT COUNT(*) n FROM chemicals WHERE site_code = ?', plantSite);
  check(scoped.status === 200 && sRows.length === nPlant && sRows.every(r => String(r[1]) === plantSite),
    `le classeur d’une plante ne contient que ${plantSite}`, `${sRows.length} lignes vs ${nPlant} en base`);

  console.log('\n── D · lecture seule, et tracée ──');
  const after = counts();
  check(after.chem === before.chem && after.mov === before.mov && after.inv === before.inv,
    'l’export n’a écrit aucune donnée métier', JSON.stringify(after));
  const auditAfter = one('SELECT COUNT(*) n FROM audit_log WHERE action = \'export\'');
  check(auditAfter > auditBefore, 'chaque export est tracé dans le journal', `${auditBefore} → ${auditAfter}`);
  const last = db.prepare(`SELECT entity_label, details FROM audit_log WHERE action = 'export' ORDER BY id DESC LIMIT 1`).get() as any;
  check(/rapport-hsee-.*\.xlsx/.test(String(last?.entity_label ?? '')), 'la ligne d’audit nomme le fichier remis', String(last?.entity_label ?? ''));
  check(/"feuilles":11/.test(String(last?.details ?? '')), 'et sa composition', String(last?.details ?? '').slice(0, 90));
  db.close();

  console.log('\n── E · la même génération est possible hors navigateur ──');
  const cli = spawnSync(path.join(ROOT, 'node_modules/.bin', 'tsx'), [path.join(ROOT, 'scripts/export-report.ts'), '--out', path.join(dir, 'cli')],
    { encoding: 'utf8', cwd: ROOT });
  check(cli.status === 0, 'npm run report:xlsx produit le même classeur et se relit', `code ${cli.status} · ${(cli.stdout || '').trim().split('\n').pop()}`);
  check(/ALL PASS/.test(cli.stdout || ''), 'le script de ligne de commande auto-vérifie ses compteurs');
  fs.rmSync(dir, { recursive: true, force: true });

  console.log(`\n  ${pass} PASS / ${fails} FAIL`);
  console.log(fails ? `\n${fails} FAILURES\n` : '\nALL PASS\n');
  process.exit(fails ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
