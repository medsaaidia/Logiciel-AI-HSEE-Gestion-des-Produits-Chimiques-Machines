import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

/**
 * Both seed entry points *replace* the database: they delete `data/hsee.db*` and every stored SDS
 * upload, then write their own rows. For building the demo from scratch that is the right thing;
 * for somebody who read “run `npm run seed` to refresh the workbook” it is how a plant loses its
 * inventory, its FDS files and its audit trail in one command.
 *
 * The refusal is therefore the default, and `--force` (or `HSEE_SEED_FORCE=1`, for a job that
 * really means a rebuild) is the only way past it. Refreshing a live plant without losing anything
 * is a different operation: the /chemicals screen, « Import Excel » button — an upsert that never deletes.
 */
export function refuseDestructiveSeed(label = 'npm run seed'): void {
  const dataDir = path.join(process.cwd(), 'data');
  const dbPath = path.join(dataDir, 'hsee.db');
  if (process.argv.includes('--force') || process.env.HSEE_SEED_FORCE === '1') return;
  if (!fs.existsSync(dbPath)) return;

  let chemicals = 0, movements = 0, audit = 0, uploads = 0;
  try {
    const db = new Database(dbPath, { readonly: true });
    const n = (q: string) => { try { return (db.prepare(q).get() as any)?.n ?? 0; } catch { return 0; } };
    chemicals = n('SELECT COUNT(*) n FROM chemicals');
    movements = n('SELECT COUNT(*) n FROM movements');
    audit = n('SELECT COUNT(*) n FROM audit_log');
    db.close();
    uploads = fs.existsSync(path.join(dataDir, 'uploads'))
      ? fs.readdirSync(path.join(dataDir, 'uploads')).filter(f => !f.startsWith('.')).length : 0;
  } catch { return; }              // unreadable, locked or empty: nothing to protect

  if (!chemicals && !movements && !audit && !uploads) return;
  console.error(`
  ${label} remplace la base de données : il supprime data/hsee.db (et data/uploads) puis réécrit
  son propre jeu de lignes. Ce qui est en place aujourd'hui serait perdu :
     ${chemicals} produit(s) · ${movements} mouvement(s) de stock · ${audit} ligne(s) d’audit · ${uploads} fichier(s) de FDS

  - pour rafraîchir les produits d’une plante sans rien perdre : écran /chemicals → « Import Excel »
    (upsert, aucune suppression) ;
  - pour reconstruire la base de démonstration en assumant la perte : ${label} -- --force
`);
  process.exit(1);
}
