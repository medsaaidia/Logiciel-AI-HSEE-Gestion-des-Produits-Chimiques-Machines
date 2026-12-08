/*
 * Safety-relevant integrity test — `npm run test:safety`.
 *
 * The platform is a source of safety information (a workplace safety sheet, a PPE list, a
 * storage-capacity remark, an alert telling somebody to reorder). This suite therefore checks the
 * things a functional-safety review would ask about, on the paths that carry the numbers:
 *
 *   A · durability configuration of the database is pinned by the application, not inherited;
 *   B · a stock write is atomic — concurrent operators cannot lose an update;
 *   C · an ambiguous request is refused instead of guessed (the `adjust` mode);
 *   D · a control that is supposed to fire on real data actually fires (no tautology);
 *   E · the invariants hold statically across the write paths.
 *
 *   npm run build && npm start     then:     npm run test:safety
 *
 * Everything it writes, it undoes; the test movements and audit rows are deleted at the end.
 */
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { getDb } from '../src/lib/db';
import { capacityAlerts, currentAlerts } from '../src/lib/alerts';

const BASE = process.env.HSEE_BASE ?? 'http://127.0.0.1:3000';
const DB = process.env.HSEE_DB ?? path.join(process.cwd(), 'data', 'hsee.db');
const MARK = 'test-securite';

let fails = 0;
/** lots créés par la suite : leur mouvement de trésorerie part avec eux */
const createdLots: number[] = [];
/** le solde du lot pilote, tel qu trouvé : la suite doit le laisser tel quel */
let restore: { id: number; qty: number } | null = null;
function check(cond: boolean, label: string, extra = '') {
  console.log(`  ${cond ? 'PASS ' : 'FAIL '} ${label}${extra ? `   ${extra}` : ''}`);
  if (!cond) fails++;
}

async function login(email: string, password: string): Promise<string> {
  const r = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  if (r.status !== 200) throw new Error(`login ${email} → ${r.status}`);
  return (r.headers.get('set-cookie') ?? '').split(';')[0];
}
async function api(cookie: string, p: string, init: RequestInit & { json?: any } = {}) {
  const body = init.json !== undefined ? JSON.stringify(init.json) : undefined;
  // `connection: close` : cette suite fait des pauses longues entre deux requêtes (un `tsc` complet
  // tourne au milieu), et le serveur referme un keep-alive inactif au bout de cinq secondes. Sans
  // cette en-tête, la requête suivante part sur une socket déjà morte et échoue en `other side closed`
  // — un échec de transport, pas un écart métier, et rien n'apparaît dans le journal du serveur.
  const r = await fetch(`${BASE}${p}`, {
    ...init, body,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}),
      connection: 'close', ...(init.headers ?? {}),
    },
    redirect: 'manual',
  });
  const text = await r.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* html */ }
  return { status: r.status, json, text };
}

async function main() {
  const alive = await fetch(`${BASE}/login`).then(r => r.status > 0).catch(() => false);
  if (!alive) { console.log('\n  SKIP  serveur injoignable : `npm run build && npm start` avant npm run test:safety'); return; }
  const db = new Database(DB);
  const readQty = (id: number) => (db.prepare('SELECT quantity FROM inventories WHERE id = ?').get(id) as any).quantity as number;
  const sumLots = (chemId: number) => (db.prepare('SELECT COALESCE(SUM(quantity),0) q FROM inventories WHERE chemical_id = ?').get(chemId) as any).q as number;
  const chemQty = (chemId: number) => (db.prepare('SELECT quantity FROM chemicals WHERE id = ?').get(chemId) as any).quantity as number;
  const mvCount = (invId: number) => (db.prepare('SELECT COUNT(*) n FROM movements WHERE inventory_id = ? AND note = ?').get(invId, MARK) as any).n as number;
  const mvSum = (invId: number) => (db.prepare('SELECT COALESCE(SUM(quantity),0) q FROM movements WHERE inventory_id = ? AND note = ?').get(invId, MARK) as any).q as number;

  /* ── A · durability is configured by the application ───────────────────────────── */
  console.log('\n── A · configuration de durabilité (même module que le serveur) ──');
  const app = getDb();
  const pragma = (p: string) => app.pragma(p, { simple: true }) as number | string;
  check(pragma('journal_mode') === 'wal', 'journal_mode WAL (lecture non bloquante pendant une écriture)', String(pragma('journal_mode')));
  check(Number(pragma('synchronous')) === 2, 'synchronous = FULL : un commit survit à une coupure de courant', String(pragma('synchronous')));
  check(Number(pragma('busy_timeout')) >= 5000, 'busy_timeout : un second rédacteur attend au lieu de voir une erreur', `${pragma('busy_timeout')} ms`);
  check(Number(pragma('foreign_keys')) === 1, 'foreign_keys ON : pas de lot orphelin possible');
  const src = fs.readFileSync('src/lib/db.ts', 'utf8');
  check(/HSEE_DB_SYNCHRONOUS/.test(src), 'le niveau de durabilité est un choix écrit, documenté, réversible', 'NORMAL sur demande du site');

  /* ── B · a stock write is atomic ────────────────────────────────────────────────── */
  console.log('\n── B · atomicité des écritures de stock ──');
  const ck = await login('admin@leoni.tn', 'Admin@2026!');
  const line = db.prepare(`SELECT i.id, i.quantity, i.chemical_id, i.unit, c.capacity, c.min_quantity
      FROM inventories i JOIN chemicals c ON c.id = i.chemical_id
     WHERE i.status != 'waste' AND i.quantity >= 12 ORDER BY i.id LIMIT 1`).get() as any;
  check(!!line, 'lot pilote trouvé pour la concurrence', line ? `lot ${line.id} · ${line.quantity} ${line.unit}` : 'aucun');
  if (!line) { report(db); return; }
  const start = Number(line.quantity);
  restore = { id: Number(line.id), qty: start };

  const t0 = Date.now();
  const race = await Promise.all(Array.from({ length: 8 }, () =>
    api(ck, `/api/inventory/${line.id}/movements`, { method: 'POST', json: { type: 'issue', quantity: 1, note: MARK } })));
  const oks = race.filter(r => r.status === 200).length;
  check(oks === 8, 'les 8 retraits parallèles sont acceptés', `${oks}/8 · ${Date.now() - t0} ms`);
  const after = Number(readQty(line.id));
  check(after === start - 8, 'aucune écriture perdue : 8 retraits de 1 = −8', `${start} → ${after}`);
  check(mvCount(line.id) === 8, 'le grand livre compte les 8 mouvements', `${mvCount(line.id)}`);
  check(mvSum(line.id) === -8, 'la somme des mouvements égale la variation du solde', `${mvSum(line.id)}`);
  check(chemQty(line.chemical_id) === sumLots(line.chemical_id), 'la fiche produit EST la somme de ses lots', `${chemQty(line.chemical_id)} = ${sumLots(line.chemical_id)}`);

  // une saisie absolue (l’écran Stock du responsable) doit dériver le total de la même façon
  const set = await api(ck, `/api/inventory/${line.id}`, { method: 'PUT', json: { quantity: start, adjust_note: MARK } });
  check(set.status === 200 && Number(readQty(line.id)) === start, 'saisie absolue du responsable rétablie', `${readQty(line.id)}`);
  check(chemQty(line.chemical_id) === sumLots(line.chemical_id), 'total produit recalculé après la saisie', `${chemQty(line.chemical_id)}`);

  // suppression d’un lot créé par l’API : le total suit, sans pince silencieuse
  const created = await api(ck, '/api/inventory', { method: 'POST', json: { chemical_id: line.chemical_id, location_id: (db.prepare('SELECT location_id FROM inventories WHERE id = ?').get(line.id) as any).location_id, quantity: 5, unit: line.unit, batch_no: `${MARK}-lot`, note: MARK } });
  const newId = created.json?.item?.id as number | undefined;
  if (newId) createdLots.push(newId);
  check(created.status === 201 && !!newId, 'création d’un lot acceptée', `HTTP ${created.status}`);
  const lotRow = db.prepare('SELECT COUNT(*) n FROM movements WHERE inventory_id = ? AND type = ?').get(newId ?? 0, 'receive') as any;
  check(lotRow?.n === 1, 'le lot créé porte bien son mouvement d’entrée (rien d’à moitié écrit)', `${lotRow?.n} mouvement`);
  check(chemQty(line.chemical_id) === sumLots(line.chemical_id), 'total produit après création du lot', `${chemQty(line.chemical_id)}`);
  const beforeDelete = sumLots(line.chemical_id);
  const del = await api(ck, `/api/inventory/${newId}`, { method: 'DELETE' });
  check(del.status === 200 && sumLots(line.chemical_id) === beforeDelete - 5, 'suppression du lot : le total se recalcule', `${beforeDelete} → ${sumLots(line.chemical_id)}`);
  check(chemQty(line.chemical_id) === sumLots(line.chemical_id), 'aucun résidu : fiche et lots d’accord après suppression');

  /* ── C · an ambiguous request is refused, not guessed ───────────────────────────── */
  console.log('\n── C · sémantique explicite et refus propres ──');
  const noMode = await api(ck, `/api/inventory/${line.id}/movements`, { method: 'POST', json: { type: 'adjust', quantity: 3, note: MARK } });
  check(noMode.status === 400 && /mode/.test(noMode.json?.error ?? ''), 'un ajustement sans mode est refusé', `HTTP ${noMode.status} · ${(noMode.json?.error ?? '').slice(0, 60)}`);
  check(Number(readQty(line.id)) === start, 'le refus n’a rien changé au solde', `${readQty(line.id)}`);
  const negSet = await api(ck, `/api/inventory/${line.id}/movements`, { method: 'POST', json: { type: 'adjust', mode: 'set', quantity: -1, note: MARK } });
  check(negSet.status === 400, 'quantité finale négative refusée', `HTTP ${negSet.status}`);
  const zeroDelta = await api(ck, `/api/inventory/${line.id}/movements`, { method: 'POST', json: { type: 'adjust', mode: 'delta', quantity: 0, note: MARK } });
  check(zeroDelta.status === 400, 'écart signé nul refusé', `HTTP ${zeroDelta.status}`);
  const setAbs = await api(ck, `/api/inventory/${line.id}/movements`, { method: 'POST', json: { type: 'adjust', mode: 'set', quantity: 7, note: MARK } });
  check(setAbs.status === 200 && Number(readQty(line.id)) === 7, 'mode « set » : la quantité demandée est celle du casier', `${readQty(line.id)}`);
  const delta = await api(ck, `/api/inventory/${line.id}/movements`, { method: 'POST', json: { type: 'adjust', mode: 'delta', quantity: -2, note: MARK } });
  check(delta.status === 200 && Number(readQty(line.id)) === 5, 'mode « delta » : écart signé appliqué', `${readQty(line.id)}`);
  const over = await api(ck, `/api/inventory/${line.id}/movements`, { method: 'POST', json: { type: 'issue', quantity: 9999, note: MARK } });
  check(over.status === 409 || over.status === 400, 'retrait supérieur au stock refusé', `HTTP ${over.status}`);
  check(Number(readQty(line.id)) === 5 && /Insufficient/.test(over.json?.error ?? ''), 'et rien n’est écrit : ni mouvement, ni solde', `solde ${readQty(line.id)} · ${(over.json?.error ?? '').slice(0, 40)}`);

  /* ── D · a control that must fire does fire ─────────────────────────────────────── */
  console.log('\n── D · les contrôles réagissent aux données réelles ──');
  const capped = db.prepare(`SELECT c.id, c.capacity, c.ref FROM chemicals c JOIN inventories i ON i.chemical_id = c.id
      WHERE c.capacity > 0 AND i.status != 'waste' GROUP BY c.id HAVING SUM(i.quantity) > 0 LIMIT 1`).get() as any;
  if (capped) {
    const lots = db.prepare('SELECT id, quantity FROM inventories WHERE chemical_id = ?').all(capped.id) as any[];
    const first = lots[0];
    const target = Number(capped.capacity) + 5;
    const bump = await api(ck, `/api/inventory/${first.id}`, { method: 'PUT', json: { quantity: Number(first.quantity) + target, adjust_note: MARK } });
    const fired = capacityAlerts(null).some(a => a.chemical_id === capped.id);
    check(bump.status === 200 && fired, 'dépasser la quantité max de stockage déclenche bien l’alerte produit', `${target} > ${capped.capacity}`);
    await api(ck, `/api/inventory/${first.id}`, { method: 'PUT', json: { quantity: first.quantity, adjust_note: MARK } });
    const quiet = capacityAlerts(null).some(a => a.chemical_id === capped.id);
    check(!quiet, 'et se calme dès que le stock revient sous la limite');
  } else {
    console.log('  SKIP  aucun produit avec capacité déclarée et lots');
  }
  const low = db.prepare(`SELECT i.id AS inv, i.chemical_id, i.quantity, i.min_level FROM inventories i WHERE i.min_level > 0 AND i.status != 'waste' LIMIT 1`).get() as any;
  if (low) {
    const drop = await api(ck, `/api/inventory/${low.inv}/movements`, { method: 'POST', json: { type: 'issue', quantity: Number(low.quantity), note: MARK } });
    const alert = currentAlerts(null).some(a => a.kind === 'low_stock' && a.chemical_id === low.chemical_id);
    check(drop.status === 200 && alert, 'vider un lot sous son seuil déclenche l’alerte de stock bas', `seuil ${low.min_level}`);
    await api(ck, `/api/inventory/${low.inv}`, { method: 'PUT', json: { quantity: low.quantity, adjust_note: MARK } });
  } else {
    console.log('  SKIP  aucun lot avec seuil');
  }
  const drift = db.prepare(`SELECT COUNT(*) n FROM chemicals c WHERE c.status != 'archived'
      AND EXISTS (SELECT 1 FROM inventories i WHERE i.chemical_id = c.id)
      AND c.quantity != (SELECT COALESCE(SUM(i.quantity),0) FROM inventories i WHERE i.chemical_id = c.id)`).get() as any;
  check(drift.n === 0, 'aucun écart entre les fiches et les lots après toutes ces écritures', `${drift.n} écart(s)`);
  const rc = spawnSync('node_modules/.bin/tsx', ['scripts/check-quantities.ts'], { encoding: 'utf8' });
  check(rc.status === 0, 'npm run check:quantities sort en succès sur une base cohérente', `code ${rc.status}`);

  /* ── E · the guards are in the code, not only in the data ───────────────────────── */
  console.log('\n── E · garde-fous dans le code ──');
  const mv = fs.readFileSync('src/app/api/inventory/[id]/movements/route.ts', 'utf8');
  const inv = fs.readFileSync('src/app/api/inventory/[id]/route.ts', 'utf8');
  const lst = fs.readFileSync('src/app/api/inventory/route.ts', 'utf8');
  for (const [name, body] of [['mouvements', mv], ['saisie modifiée', inv], ['création de lot', lst]] as [string, string][]) {
    check(/tx[<(].*=>\s*\{/.test(body) || /tx\(/.test(body), `${name} : l’écriture est dans une unité de travail`);
    check(/syncChemicalQuantity/.test(body), `${name} : le total produit est dérivé, pas incrémenté à la main`);
  }
  check(/assertZone\(user, existing\.location_id\)/.test(inv), 'la permission est re-vérifiée sur la ligne effectivement écrite');
  const allSrc = spawnSync('grep', ['-rn', 'MAX(0, quantity', 'src/'], { encoding: 'utf8' });
  check(allSrc.stdout.trim() === '', 'plus aucune pince silencieuse sur une quantité', allSrc.stdout.slice(0, 80));
  check(!/quantity: capacity/.test(fs.readFileSync('src/lib/excel-import.ts', 'utf8')),
    'l’import Excel n’écrit plus la capacité dans la quantité courante');
  // les scripts de contrôle ne sont pas dans le tsconfig du projet : sans porte dédiée, un import
  // oublié ou un type cassé ne se découvre qu’à l’exécution — pour un seed, c’est trop tard
  const proj = path.resolve(__dirname, '..');   // `root` n’est déclaré qu’à la section F
  const tsc = spawnSync(path.join(proj, 'node_modules/.bin/tsc'), ['-p', 'tsconfig.scripts.json'],
    { encoding: 'utf8', cwd: proj });
  const tscErrors = (tsc.stdout || '').split('\n').filter(l => l.includes('error TS')).length;
  const scriptCount = fs.readdirSync(path.join(proj, 'scripts')).filter(f => f.endsWith('.ts')).length;
  check(tsc.status === 0, `npm run typecheck:scripts passe sur les ${scriptCount} scripts du projet`,
    tscErrors ? `${tscErrors} erreur(s) : ${(tsc.stdout || '').split('\n')[0].slice(0, 90)}` : '0 erreur');
  const sdsSeeds = ['scripts/seed.ts', 'scripts/seed-drive.ts', 'scripts/seed-benchmark-demo.ts', 'scripts/fix-sds-files.ts'];
  const withSite = sdsSeeds.filter(f => /buildSdsPdf\(\{[\s\S]{0,240}?\bsite:/.test(fs.readFileSync(f, 'utf8')));
  check(withSite.length === sdsSeeds.length,
    'tout document généré déclare la plante dont il porte les numéros d’urgence',
    `${withSite.length}/${sdsSeeds.length} — sans cela, la fiche d’une autre usine affichait WTNSB`);
  {
    // la fiche ne peut plus contredire les lots : le champ quantité est dérivé, et le refus est dit
    const made = await api(ck, '/api/chemicals', { method: 'POST', json: { ref: `${MARK}-CHEM`, name_en: 'Safety test product', unit: 'L', quantity: 40, status: 'active' } });
    const cid = made.json?.item?.id as number | undefined;
    check(made.status === 201 && Number(made.json?.item?.quantity) === 40, 'sans lot, la quantité saisie sur la fiche est bien la valeur', `${made.json?.item?.quantity}`);
    const locId = (db.prepare('SELECT id FROM locations WHERE site_code = ? ORDER BY id LIMIT 1').get('WTNSB') as any).id;
    const lot = await api(ck, '/api/inventory', { method: 'POST', json: { chemical_id: cid, location_id: locId, quantity: 6, unit: 'L', batch_no: `${MARK}-lot2`, note: MARK } });
    check(lot.status === 201 && Number(chemQty(cid!)) === 6, 'le premier lot devient la quantité du produit (40 → 6)', `${chemQty(cid!)}`);
    const fight = await api(ck, `/api/chemicals/${cid}`, { method: 'PUT', json: { quantity: 99 } });
    check(fight.status === 200 && /lot/i.test(fight.json?.warning ?? '') && Number(chemQty(cid!)) === 6,
      'retaper la quantité sur la fiche est refusé avec le motif, valeur inchangée', `${chemQty(cid!)} · ${(fight.json?.warning ?? '').slice(0, 44)}`);
    const kill = await api(ck, `/api/inventory/${lot.json?.item?.id}`, { method: 'DELETE' });
    check(kill.status === 200 && Number(chemQty(cid!)) === 0, 'dernier lot retiré : quantité déclarée à 0', `${chemQty(cid!)}`);
    if (cid) await api(ck, `/api/chemicals/${cid}`, { method: 'DELETE' });
    check(((db.prepare('SELECT COUNT(*) n FROM chemicals WHERE ref = ?').get(`${MARK}-CHEM`) as any).n) === 0, 'produit de test supprimé de la base');
  }

  /* ── F · a documented command must not quietly destroy the records ──────────────── */
  console.log('\n── F · le seed ne détruit plus une base peuplée en silence ──');
  const tmp = path.join(process.cwd(), '.tmp-safety-seed');
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp + '/data', { recursive: true });
  fs.cpSync(path.join(process.cwd(), 'data', 'hsee.db'), tmp + '/data/hsee.db');
  const live = (dir: string) => {
    const d = new Database(path.join(dir, 'data', 'hsee.db'), { readonly: true });
    const n = (q: string) => { try { return (d.prepare(q).get() as any).n as number; } catch { return -1; } };
    const out = { chem: n('SELECT COUNT(*) n FROM chemicals'), audit: n('SELECT COUNT(*) n FROM audit_log') };
    d.close(); return out;
  };
  const snapshotBefore = live(tmp);
  const root = process.cwd();
  const refused = spawnSync(path.join(root, 'node_modules/.bin/tsx'), [path.join(root, 'scripts/seed-drive.ts')], { encoding: 'utf8', cwd: tmp });
  check(refused.status === 1, 'npm run seed sur une base peuplée se refuse (code 1)', `code ${refused.status}`);
  check(/remplace la base de données/.test(refused.stderr + refused.stdout), 'le motif est écrit en français', '');
  check(/--force/.test(refused.stderr + refused.stdout), 'la façon de l’assumer explicitement est indiquée', '');
  const snapshotAfter = live(tmp);
  check(snapshotAfter.chem === snapshotBefore.chem && snapshotAfter.audit === snapshotBefore.audit,
    'et la base de la copie est restée intacte', `${snapshotBefore.chem} produits · ${snapshotBefore.audit} audits`);
  for (const f of ['scripts/seed-drive.ts', 'scripts/seed.ts']) {
    const body = fs.readFileSync(f, 'utf8');
    check(body.indexOf('refuseDestructiveSeed(') >= 0 && body.indexOf('refuseDestructiveSeed(') < body.indexOf('wipe();'),
      `${f.split('/').pop()} : le garde s’exécute avant la destruction`);
  }
  fs.rmSync(tmp, { recursive: true, force: true });

  /* ── G · un document de sécurité appartient à un produit, jamais à plusieurs ───── */
  console.log('\n── G · les documents joints ne sont pas partagés entre produits ──');
  const shared = (db.prepare(`SELECT COUNT(*) n FROM (SELECT file_path FROM sds_documents
      WHERE file_path IS NOT NULL AND file_path <> '' GROUP BY file_path HAVING COUNT(DISTINCT chemical_id) > 1)`).get() as any).n;
  check(shared === 0, 'aucun fichier de FDS référencé par deux produits différents', `${shared} partage(s)`);
  const refRows = db.prepare(`SELECT id, file_path FROM sds_documents WHERE file_path IS NOT NULL AND file_path <> ''`).all() as any[];
  // le nom est stocké en base, le dossier est celui de l’application : c’est ainsi qu’on résout
  const uploads = path.join(root, 'data', 'uploads');
  const where = (v: unknown) => path.join(uploads, path.basename(String(v).replace(/\\/g, '/')));
  const gone = refRows.filter(r => !fs.existsSync(where(r.file_path))).length;
  check(gone === 0, 'tout document référencé existe sur le disque', `${refRows.length} lignes · ${gone} introuvable(s)`);
  const portable = refRows.filter(r => !/[\\/]/.test(String(r.file_path)) && !path.isAbsolute(String(r.file_path))).length;
  check(portable === refRows.length,
    'les references stockées sont des noms de fichiers, pas des chemins absolus',
    `${portable}/${refRows.length} — la base reste lisible apres un changement de machine ou de disque`);
  const routeSrc = fs.readFileSync('src/app/api/sds/[id]/route.ts', 'utf8');
  check(/uploadFile\(doc\.file_path\)/.test(routeSrc) && !/readFileSync\(doc\.file_path\)/.test(routeSrc),
    'la lecture d’un document passe par data/uploads, jamais par le champ de la base',
    'un chemin falsifié ne peut donc lire ni supprimer un fichier hors du dossier des pièces jointes');
  check(!/file_path,\s*dest|file_path,\s*path\.join/.test(fs.readFileSync('scripts/seed-drive.ts', 'utf8')) &&
        !/dest,\s*'application\/pdf'/.test(fs.readFileSync('scripts/seed-drive.ts', 'utf8')),
    'les seeds écrivent un nom de fichier dans file_path');
  check(!/src\?\.file_path/.test(fs.readFileSync('scripts/seed-benchmark-demo.ts', 'utf8')),
    'le seed des plantes satellites ne recopie plus un chemin de document');
  const rc2 = spawnSync(path.join(root, 'node_modules/.bin/tsx'), [path.join(root, 'scripts/fix-sds-files.ts')], { encoding: 'utf8', cwd: root });
  check(rc2.status === 0, 'npm run check:sds-files valide l’état des documents',
    `code ${rc2.status} · ${(rc2.stdout || '').trim().split('\n').pop()}`);
  if (alive) {
    // la trace de cette vérification est retirée : un jeu de tests ne doit pas laisser de
    // téléchargement fictif dans un journal d'audit destiné à être probant
    const auditTop = (db.prepare('SELECT COALESCE(MAX(id),0) m FROM audit_log').get() as any).m as number;
    const co = await login('admin@leoni.tn', 'Admin@2026!');
    const one = refRows[0];
    const dl = await api(co, `/api/sds/${one.id}?download=1`);
    check(dl.status === 200 && dl.text.startsWith('%PDF'),
      'le produit télécharge bien son propre document', `HTTP ${dl.status} · ${dl.text.slice(0, 5)}`);
    const cleaned = db.prepare(`DELETE FROM audit_log WHERE id > ? AND action = 'download' AND entity_type = 'sds'`).run(auditTop).changes;
    console.log(`  (trace d’audit du test de téléchargement retirée : ${cleaned} ligne(s))`);
  }

  report(db);
}

function report(db: Database.Database) {
  // laisse la base dans l'état où elle était : les écritures du test sont effacées
  const marked = db.prepare(`SELECT id FROM inventories WHERE notes = ? OR batch_no = ?`).all(MARK, `${MARK}-lot`) as any[];
  void marked;
  // le mouvement d’entrée est écrit « Received batch <lot> » : la note porte la marque sans en être
  // l’exacte valeur, donc la suppression doit se faire par motif — sinon la suite laisserait des
  // écritures fictives dans le grand livre à chaque exécution
  const moved = db.prepare(`DELETE FROM movements WHERE note = ? OR note LIKE ?`).run(MARK, `%${MARK}%`).changes;
  const left = (db.prepare(`SELECT COUNT(*) n FROM movements WHERE note = ? OR note LIKE ?`).get(MARK, `%${MARK}%`) as any).n as number;
  check(left === 0, 'la suite ne laisse aucune écriture fictive dans le grand livre', `${left} mouvement(s) résiduel(aux)`);
  const audits = db.prepare(`DELETE FROM audit_log WHERE entity_label LIKE ? OR json_extract(details, '$.note') = ? OR details LIKE ?`).run(`%${MARK}%`, MARK, `%${MARK}%`).changes;
  const review = db.prepare('DELETE FROM stock_reviews WHERE note LIKE ?').run(`%${MARK}%`).changes;
  if (restore) db.prepare('UPDATE inventories SET quantity = ? WHERE id = ?').run(restore.qty, restore.id);
  db.prepare(`UPDATE chemicals SET quantity = (SELECT COALESCE(SUM(i.quantity),0) FROM inventories i WHERE i.chemical_id = chemicals.id)
              WHERE EXISTS (SELECT 1 FROM inventories i WHERE i.chemical_id = chemicals.id)`).run();
  const orphans = (db.prepare('SELECT COUNT(*) n FROM movements m WHERE m.inventory_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM inventories i WHERE i.id = m.inventory_id)').get() as any).n;
  console.log(`  lots de test : ${createdLots.length} supprimé(s) · mouvements orphelins restants : ${orphans}`);
  console.log(`\n  nettoyage : ${moved} mouvement(s) de test, ${audits} ligne(s) d’audit, ${review} comptage(s) retiré(s) · totaux recalculés`);
  console.log(fails ? `\n${fails} FAILURES\n` : '\nALL PASS\n');
  process.exit(fails ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
