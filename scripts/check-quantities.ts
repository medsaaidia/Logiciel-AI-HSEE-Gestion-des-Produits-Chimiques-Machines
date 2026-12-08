/*
 * Integrity check for the two books that must never disagree.
 *
 *   npm run check:quantities          # état des lieux, code de sortie 1 en cas d'écart
 *   npm run check:quantities -- --fix # aligne la fiche produit sur la somme de ses lots
 *
 * `chemicals.quantity` is declared on the product sheet, `inventories.quantity` is what a zone
 * actually holds. Since the stock write paths derive the former from the latter, an honest audit
 * must be able to prove the rule holds on rows written by older versions of the application, or
 * by a script that bypassed the API. A drift here is not cosmetic: the low-stock alert, the zone
 * capacity control and the storage remark of the FDS simplifiée all read one of the two.
 */
import { all, get, run, tx } from '../src/lib/db';

const FIX = process.argv.includes('--fix');
const rows = all<any>(`
  SELECT c.id, c.ref, c.name_en, c.quantity AS declared,
         (SELECT COALESCE(SUM(i.quantity), 0) FROM inventories i WHERE i.chemical_id = c.id) AS lots,
         (SELECT COUNT(*) FROM inventories i WHERE i.chemical_id = c.id) AS n_lots
    FROM chemicals c
   WHERE c.status != 'archived'
   ORDER BY c.ref`);

const drift = rows.filter(r => r.n_lots > 0 && Number(r.declared) !== Number(r.lots));
const noLots = rows.filter(r => !r.n_lots && Number(r.declared) !== 0);

console.log(`produits suivis        : ${rows.length}`);
console.log(`avec lots en stock     : ${rows.filter(r => r.n_lots > 0).length}`);
console.log(`écart total ≠ lots     : ${drift.length}`);
console.log(`quantité déclarée sans lot : ${noLots.length} (valeur saisie sur la fiche, non vérifiable par le stock)`);

for (const r of drift.slice(0, 25)) {
  console.log(`  · ${r.ref} ${(r.name_en ?? '').slice(0, 34).padEnd(34)} fiche=${r.declared} lots=${r.lots} écart=${Number(r.declared) - Number(r.lots)}`);
}
if (drift.length > 25) console.log(`  … ${drift.length - 25} autre(s)`);

if (FIX && drift.length) {
  tx(() => {
    for (const r of drift) {
      run(`UPDATE chemicals SET quantity = (SELECT COALESCE(SUM(quantity), 0) FROM inventories WHERE chemical_id = ?) WHERE id = ?`, r.id, r.id);
    }
  });
  const left = all<any>(`SELECT COUNT(*) n FROM (
      SELECT c.id FROM chemicals c WHERE c.status != 'archived' AND EXISTS (SELECT 1 FROM inventories i WHERE i.chemical_id = c.id)
        AND c.quantity != (SELECT COALESCE(SUM(i.quantity),0) FROM inventories i WHERE i.chemical_id = c.id))`).reduce((a: number, r: any) => a + r.n, 0);
  console.log(`corrigés : ${drift.length} · écart restant : ${left}`);
} else if (drift.length) {
  console.log('\nRelancer avec --fix pour aligner les fiches sur la somme de leurs lots.');
}

// le grand livre doit expliquer le stock : chaque lot a un solde cohérent avec ses mouvements
const ledger = all<any>(`
  SELECT i.id, i.batch_no, i.quantity AS solde,
         (SELECT COALESCE(SUM(m.quantity), 0) FROM movements m WHERE m.inventory_id = i.id) AS grand_livre
    FROM inventories i ORDER BY i.id`);
const unexplained = ledger.filter(r => Number(r.solde) !== Number(r.grand_livre));
console.log(`lots dont le solde ne correspond pas à la somme des mouvements : ${unexplained.length}`);
console.log(`  (normal pour les reprises d’un classeur Excel ou du jeu de démonstration, où le solde est un inventaire de départ ;`);
console.log(`   un lot créé par l’API doit toujours être expliqué — c’est vérifié par npm run test:safety)`);

const dup = all<any>(`SELECT inventory_id, created_at, COUNT(*) n FROM movements GROUP BY inventory_id, created_at HAVING n > 1`);
console.log(`mouvements identiques (même lot, même horodatage) : ${dup.length}`);

process.exit(drift.length && !FIX ? 1 : 0);
