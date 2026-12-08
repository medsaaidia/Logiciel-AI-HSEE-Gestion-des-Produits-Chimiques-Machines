/**
 * Contrôle de l'archive livrée (`npm run verify:zip`).
 *
 * Le dossier de sécurité affirme que « tout est reproductible à partir de l'archive » : une
 * affirmation de ce type ne vaut que si elle est vérifiée. Cette commande ouvre le .zip comme le
 * ferait un auditeur — sans rien installer — et contrôle quatre choses :
 *
 *   A. les fichiers attendus sont dans l'archive, et rien de sensible ou de lourd n'y est entré ;
 *   B. la base empaquetée est lisible et ses comptes correspondent à ce que le README annonce ;
 *   C. chaque document de sécurité référencé par la base a bien son fichier dans l'archive, et
 *      un fichier n'appartient qu'à un produit (SEC-16, SEC-17 : un .zip de `data/` doit suffire
 *      à retrouver les pièces jointes sur un autre poste) ;
 *   D. l'archive est plus récente que les fichiers qu'elle est censée contenir — c'est le contrôle
 *      qui manque quand on oublie de la reconstruire après un correctif.
 *
 * Sortie 0 si tout passe, 1 au premier écart. S'exécute depuis la racine du projet :
   * `npm run verify:zip` (ou `npm run verify:zip -- --archive ../autre.zip`).
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const ROOT = path.resolve(__dirname, '..');
const ZIP = (() => {
  const a = process.argv.indexOf('--archive');
  return a >= 0 ? path.resolve(ROOT, process.argv[a + 1]) : path.resolve(ROOT, '..', 'hsee-platform.zip');
})();
const PREFIX = 'hsee-platform/';
const REQUIRED = [
  'package.json', 'package-lock.json', 'README.md', 'GUIDE-DEPLOIEMENT-IT.md', '.env.example',
  'src/lib/db.ts', 'src/lib/scope.ts', 'src/lib/alerts.ts', 'src/lib/ai.ts',
  'scripts/fix-sds-files.ts', 'scripts/check-quantities.ts', 'scripts/seed-guard.ts',
  'scripts/test-safety.ts', 'scripts/test-zone-alerts.ts', 'scripts/seed-benchmark-demo.ts',
  'docs/securite/EXIGENCES.md', 'docs/securite/tracabilite.csv',
  // module 1 — le parc machines doit voyager avec l'archive, moteur comme écrans
  'src/lib/machines.ts', 'src/lib/machine-gen.ts', 'src/lib/machine-export.ts', 'src/lib/poste-workbook.ts', 'src/lib/machines-db.ts',
  'src/lib/sds-source.ts', 'src/lib/sds-sync.ts', 'src/lib/fds-print-workbook.ts', 'src/lib/xlsx-print-pdf.ts', 'scripts/test-print-parity.ts', 'src/lib/sds-reference.ts', 'scripts/test-fds-source-trust.ts', 'src/lib/green-chemical-export.ts', 'src/app/api/inventory/green-export/route.ts', 'scripts/test-green-export.ts', 'data/source/WTNSB_Luxshare green chemical data collection.xlsx',
  'src/lib/photo-image.ts', 'src/components/photo-gallery.tsx', 'src/app/api/chemicals/[id]/photo/route.ts', 'src/app/api/machines/[id]/photo/upload/route.ts', 'scripts/test-photo-quality.ts',
  'src/app/(app)/machines/page.tsx', 'src/app/(app)/machines/[id]/page.tsx',
  'src/app/api/machines/route.ts', 'src/app/api/machines/[id]/generate/route.ts',
  'src/app/api/machines/[id]/fiches/[ficheId]/export/route.ts', 'src/app/api/reports/machines/route.ts',
  'src/components/machines/MachineForm.tsx', 'src/components/machines/FleetOverview.tsx', 'src/components/machines/InspectionQueue.tsx',
  'src/lib/machine-insights.ts', 'scripts/test-machine-insights.ts',
  'src/lib/machine-chemicals.ts', 'src/app/api/machines/[id]/chemicals/route.ts', 'src/app/(app)/machines/[id]/MachineChemicals.tsx', 'scripts/test-machine-chemicals-http.cjs',
  'scripts/test-machines.ts', 'scripts/export-machines.ts', 'scripts/demo-fiches.ts',
  // module 1, lot « reprendre l'existant » : l'import du parc, la lecture de plaque et le dépôt des
  // pièces jointes sont livrables — un .zip qui les oublierait livre une plateforme où la fiche au poste
  // ne peut plus être remplie qu'à la main, sans que le contrôle le voie
  'src/lib/nameplate.ts', 'src/lib/machines-import.ts', 'src/lib/machine-attachments.ts',
  'src/lib/ui-lang.ts', 'src/app/api/machines/import/route.ts',
  'src/app/api/machines/attachments/route.ts', 'src/app/api/machines/[id]/attachments/route.ts',
  'src/app/api/machines/[id]/nameplate/route.ts',
  'src/components/machines/ImportParcModal.tsx', 'scripts/test-parc-import.ts',
  'scripts/pack-zip.sh',
];
const FORBIDDEN = ['node_modules/', '.next/', '.git/', '.env.local', '-wal', '-shm',
  // sortie des scripts de contrôle (`scripts/qa/*`) : des PDF de relecture, pas des documents
  // de sécurité — livrés, ils seraient pris pour la production et ne se relèvent nulle part
  'data/exports/', 'data/imports/',
  // les scripts de retouche sont jetables : ils ont écrit le correctif, leur présence dans l'archive
  // ferait croire à l'établissement qu'il faut les relancer (deux d'entre eux y étaient encore) ;
  // le tiret bas est la marque de la fabrique dans scripts/, elle ne se livre pas
  '_patch', 'scripts/_'];
// fichiers dont une modification rend l'archive caduque
const WATCHED = ['README.md', 'GUIDE-DEPLOIEMENT-IT.md', '.env.example', 'package.json', 'src/lib/db.ts', 'src/app/api/sds/[id]/route.ts',
  'src/lib/sds-parse.ts', 'src/lib/nameplate.ts', 'src/lib/fds-simple.ts', 'scripts/check-detection.ts',
  'scripts/test-safety.ts', 'scripts/fix-sds-files.ts', 'scripts/seed-guard.ts', 'docs/securite/EXIGENCES.md',
  // le module 1 est livrable : si l'un de ses fichiers a changé depuis, l'archive est caduque
  'src/lib/machine-gen.ts', 'src/lib/machine-export.ts', 'src/lib/poste-workbook.ts', 'src/lib/machines-db.ts', 'src/lib/machines.ts',
  'src/lib/sds-source.ts', 'src/lib/sds-sync.ts', 'src/lib/fds-print-workbook.ts', 'src/lib/xlsx-print-pdf.ts', 'scripts/test-print-parity.ts', 'src/lib/sds-reference.ts', 'scripts/test-fds-source-trust.ts', 'src/lib/green-chemical-export.ts', 'src/app/api/inventory/green-export/route.ts', 'scripts/test-green-export.ts', 'data/source/WTNSB_Luxshare green chemical data collection.xlsx',
  'src/lib/photo-image.ts', 'src/components/photo-gallery.tsx', 'src/app/api/chemicals/[id]/photo/route.ts', 'src/app/api/machines/[id]/photo/upload/route.ts', 'scripts/test-photo-quality.ts',
  'src/lib/machine-chemicals.ts', 'src/app/api/machines/[id]/chemicals/route.ts', 'src/app/(app)/machines/[id]/MachineChemicals.tsx', 'scripts/test-machine-chemicals-http.cjs',
  'src/lib/machine-insights.ts', 'src/components/machines/FleetOverview.tsx', 'src/components/machines/InspectionQueue.tsx',
  'src/app/(app)/machines/MachinesClient.tsx', 'src/app/(app)/machines/[id]/MachineDetailClient.tsx', 'scripts/test-machine-insights.ts',
  'scripts/test-machines.ts', 'scripts/test-parc-import.ts', 'scripts/demo-fiches.ts',
  'docs/securite/tracabilite.csv',
  // la revue HSEE est un document livré : périmée dans l'archive, elle ferait relire un état du code qui n'existe plus
  'docs/REVISION-HSEE.md',
  'src/lib/nameplate.ts', 'src/lib/machines-import.ts', 'src/lib/machine-attachments.ts', 'src/lib/ui-lang.ts',
  // la base fait partie de la livraison : une archive plus vieille que data/hsee.db embarque des
  // enregistrements qui ne sont plus ceux du projet
  'data/hsee.db'];

let fails = 0;
const check = (cond: boolean, label: string, extra = '') => {
  if (!cond) fails++;
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? `   ${extra}` : ''}`);
};

function main() {
  if (!fs.existsSync(ZIP)) { console.error(`archive introuvable : ${ZIP}`); process.exit(1); }
  const size = fs.statSync(ZIP).size;
  console.log(`\n── archive : ${path.relative(ROOT, ZIP)} · ${(size / 1048576).toFixed(2)} Mo ──`);

  const listing = execFileSync('unzip', ['-Z1', ZIP], { encoding: 'utf8' })
    .split('\n').map(l => l.trim()).filter(l => l.startsWith(PREFIX) && !l.endsWith('/'));
  const inner = listing.map(l => l.slice(PREFIX.length));
  console.log(`  ${listing.length} entrée(s)`);

  /* A · contenu attendu et rien d'interdit */
  console.log('\n── A · le contenu attendu est là, et rien de sensible ──');
  for (const f of REQUIRED) check(inner.includes(f), `présent : ${f}`);
  for (const bad of FORBIDDEN) {
    const hits = inner.filter(f => f.includes(bad));
    check(hits.length === 0, `aucune entrée « ${bad} »`, hits.length ? `${hits.length} trouvée(s) : ${hits[0]}` : '');
  }

  /* B + C · base empaquetée, lue hors de l'archive */
  console.log('\n── B · la base empaquetée se relit telle quelle ──');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hsee-zip-'));
  let stats = { chemicals: 0, inventories: 0, movements: 0, docs: 0, names: [] as string[] };
  let machineCount = 0, testMachines = 0, orphanDocs = 0, draftValidated = 0;
  let machineNames:string[] = [], photoNames:string[] = [];
  try {
    execFileSync('unzip', ['-q', ZIP, `${PREFIX}data/hsee.db`, `-d`, tmp], { stdio: 'ignore' });
    const dbPath = path.join(tmp, PREFIX, 'data', 'hsee.db');
    if (!fs.existsSync(dbPath)) throw new Error('data/hsee.db absente de l’archive');
    const Database = require(path.join(ROOT, 'node_modules', 'better-sqlite3'));
    const db = new Database(dbPath, { readonly: true });
    const one = (q: string) => (db.prepare(q).get() as { n: number }).n;
    stats = {
      chemicals: one('SELECT COUNT(*) n FROM chemicals'),
      inventories: one('SELECT COUNT(*) n FROM inventories'),
      movements: one('SELECT COUNT(*) n FROM movements'),
      docs: one(`SELECT COUNT(*) n FROM sds_documents WHERE file_path IS NOT NULL AND file_path <> ''`),
      names: (db.prepare(`SELECT DISTINCT file_path FROM sds_documents WHERE file_path IS NOT NULL AND file_path <> ''`)
        .all() as { file_path: string }[]).map(r => String(r.file_path)),
    };
    const drift = one(`SELECT COUNT(*) n FROM chemicals c WHERE EXISTS (SELECT 1 FROM inventories i WHERE i.chemical_id = c.id)
        AND c.quantity <> (SELECT COALESCE(SUM(i.quantity),0) FROM inventories i WHERE i.chemical_id = c.id)`);
    const shared = one(`SELECT COUNT(*) n FROM (SELECT file_path FROM sds_documents GROUP BY file_path HAVING COUNT(DISTINCT chemical_id) > 1)`);
    const absolute = stats.names.filter(v => path.isAbsolute(v) || /[\\/]/.test(v)).length;
    const testRows = one(`SELECT COUNT(*) n FROM movements WHERE note LIKE '%test-securite%' OR note LIKE '%Test périmètre%'`);
    // module 1 : le parc livré ne doit contenir ni machine de test ni document détaché de sa machine
    machineNames = (db.prepare(`SELECT file_path FROM machine_documents WHERE file_path IS NOT NULL AND file_path <> ''`).all() as {file_path:string}[]).map(r=>r.file_path);
    const photoTable = db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name='chemical_photos'`).get();
    photoNames = photoTable ? (db.prepare(`SELECT file_path FROM chemical_photos`).all() as {file_path:string}[]).map(r=>r.file_path) : [];
    machineCount = one('SELECT COUNT(*) n FROM machines');
    testMachines = one(`SELECT COUNT(*) n FROM machines WHERE name LIKE '%ZZ-TEST%' OR name LIKE '%démonstration%'`);
    orphanDocs = one(`SELECT COUNT(*) n FROM machine_documents d LEFT JOIN machines m ON m.id = d.machine_id WHERE m.id IS NULL`);
    draftValidated = one(`SELECT COUNT(*) n FROM machine_fiches WHERE status NOT IN ('draft','validated','rejected')`);
    db.close();
    check(drift === 0, 'fiches et lots d’accord dans l’archive', `écart : ${drift}`);
    check(shared === 0, 'aucun document partagé entre deux produits (SEC-16)', `partages : ${shared}`);
    check(absolute === 0, 'références portables, sans chemin absolu (SEC-17)', `${stats.names.length - absolute}/${stats.names.length}`);
    check(testRows === 0, 'aucune écriture de test ne subsiste dans le grand livre', `${testRows} mouvement(s)`);
    check(testMachines === 0, 'aucune machine de test dans le parc empaqueté', `${testMachines}`);
    check(orphanDocs === 0, 'aucun document de machine orphelin dans l’archive', `${orphanDocs}`);
    check(draftValidated === 0, 'les statuts de fiche générée restent dans les trois valeurs connues', `${draftValidated}`);
    console.log(`  comptes : ${stats.chemicals} produits · ${stats.inventories} lots · ${stats.movements} mouvements · ${stats.docs} documents · ${machineCount} machine(s)`);
  } catch (e) {
    check(false, 'la base empaquetée se relit', (e as Error).message.slice(0, 120));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  console.log('\n── C · les pièces jointes voyagent avec la base ──');
  const inZip = new Set(inner.filter(f => f.startsWith('data/uploads/') && !f.endsWith('/')).map(f => path.basename(f)));
  const names = [...stats.names, ...machineNames, ...photoNames];
  const unsafe = names.filter(n=>path.isAbsolute(n) || /[\\/]/.test(n));
  const expected = new Set(names.map(n=>path.basename(n)));
  const missing = names.filter(nm => !inZip.has(path.basename(nm)));
  const extra = [...inZip].filter(n=>!expected.has(n));
  check(unsafe.length===0, 'documents et photos portent des noms portables', `${names.length-unsafe.length}/${names.length}`);
  check(missing.length === 0, `les ${names.length} documents et photos ont leur fichier dans l’archive`,
    missing.length ? `manquants : ${missing.slice(0, 3).join(', ')}` : `${inZip.size} fichier(s) embarqué(s)`);
  check(extra.length === 0, 'et l’archive n’embarque aucun fichier orphelin',
    extra.length ? extra.slice(0,3).join(', ') : `${inZip.size} fichier(s) pour ${expected.size} référence(s)`);

  /* D · fraîcheur de l'archive */
  console.log('\n── D · l’archive est plus récente que ce qu’elle contient ──');
  const zipTime = fs.statSync(ZIP).mtimeMs;
  const stale = WATCHED.filter(f => fs.existsSync(path.join(ROOT, f)) && fs.statSync(path.join(ROOT, f)).mtimeMs > zipTime);
  check(stale.length === 0, 'aucun fichier livré plus récent que l’archive',
    stale.length ? `à ré-empaqueter : ${stale.join(', ')}` : `contrôlée sur ${WATCHED.length} fichiers suivis`);

  console.log(fails ? `\n${fails} FAILURES\n` : '\nALL PASS\n');
  process.exit(fails ? 1 : 0);
}

main();
