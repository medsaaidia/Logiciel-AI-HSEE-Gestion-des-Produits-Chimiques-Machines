/* Idempotent role/account sync for an existing database.
 * Creates any demo account from scripts/seed-data.ts that is missing (never touches
 * existing users or passwords) — handy after the HSEE Country Manager role was added.
 *
 *   npx tsx scripts/seed-roles.ts
 */
import bcrypt from 'bcryptjs';

async function main() {
  const { get, run } = await import('../src/lib/db');
  const { USERS } = await import('./seed-data');
  let created = 0;
  // per-plant binding: every role except the country-wide ones is pinned to the main plant
  const siteOf = (role: string) => (role === 'admin' || role === 'country_manager' ? null : 'WTNSB');
  for (const u of USERS) {
    if (get('SELECT id FROM users WHERE email = ?', u.email.toLowerCase())) {
      console.log(`— ${u.email} already exists (${get<any>('SELECT role FROM users WHERE email = ?', u.email)!.role})`);
      continue;
    }
    const hash = await bcrypt.hash(u.password, 10);
    run('INSERT INTO users (name,email,password_hash,role,site_code,department,phone,active) VALUES (?,?,?,?,?,?,?,1)',
      u.name, u.email.toLowerCase(), hash, u.role, siteOf(u.role), u.department, u.phone);
    console.log(`✓ created ${u.email} — ${u.role}`);
    created++;
  }
  const bound = run(`UPDATE users SET site_code = 'WTNSB'
    WHERE site_code IS NULL AND role NOT IN ('admin','country_manager') AND email LIKE '%@leoni.%'`);
  if (bound.changes) console.log(`· pinned ${bound.changes} unbound plant account(s) to WTNSB`);
  // the storage zones get their named responsible: that account may enter stock, set the
  // maximum quantity and create or edit products inside its own zones, nothing else.
  const { run: runSql } = await import('../src/lib/db');
  const stock = get<any>('SELECT id, name FROM users WHERE email = ?', 'stock@leoni.tn');
  if (stock) {
    const bound = runSql(
      `UPDATE locations SET manager_user_id = ?
       WHERE site_code = 'WTNSB' AND code IN ('LOC-01','LOC-02') AND (manager_user_id IS NULL OR manager_user_id = ?)`,
      stock.id, stock.id);
    console.log(`✓ ${stock.name} named responsible of ${bound.changes} WTNSB zone(s)`);
  }
  const roles = (await import('../src/lib/db')).all<{ role: string; n: number }>('SELECT role, COUNT(*) n FROM users GROUP BY role');
  console.log(`accounts by role: ${roles.map(r => `${r.role}×${r.n}`).join(', ')} · ${created} created`);
}

main().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
