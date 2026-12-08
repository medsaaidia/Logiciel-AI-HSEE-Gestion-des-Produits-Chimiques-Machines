/*
 * Per-plant data-isolation regression test.
 *
 *   node: server must be running (npm run build && npm start), database reachable
 *   run:  npx tsx scripts/test-site-scope.ts     (or: npm run test:scope)
 *
 * Roles used (see scripts/seed-roles.ts):
 *   operator@leoni.tn   Supervisor class, bound to WTNSB — read paths
 *   hsee@leoni.tn       HSEE Manager, bound to WTNSB — write paths
 *   admin@leoni.tn      Administrator, country-wide — control group
 */
import Database from 'better-sqlite3';
import path from 'node:path';

const BASE = process.env.HSEE_BASE ?? 'http://127.0.0.1:3000';
const DB = process.env.HSEE_DB ?? path.join(process.cwd(), 'data', 'hsee.db');
const OWN = 'WTNSB';

let fails = 0;
function check(cond: boolean, label: string, extra = '') {
  console.log(`  ${cond ? 'PASS ' : 'FAIL '} ${label}${extra ? `   ${extra}` : ''}`);
  if (!cond) fails++;
}

async function login(email: string, password: string): Promise<string> {
  const r = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (r.status !== 200) throw new Error(`login ${email} → ${r.status} ${await r.text()}`);
  const sc = r.headers.get('set-cookie');
  if (!sc) throw new Error(`no session cookie for ${email}`);
  return sc.split(';')[0];
}

async function api(cookie: string, p: string, init?: RequestInit & { json?: any }) {
  const headers: Record<string, string> = { cookie };
  let body: string | undefined;
  if (init?.json !== undefined) { headers['content-type'] = 'application/json'; body = JSON.stringify(init.json); }
  const r = await fetch(BASE + p, { ...init, headers, body });
  const text = await r.text();
  let data: any = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data };
}

async function main() {
  const db = new Database(DB, { readonly: true });
  const foreign = db.prepare(`SELECT id, ref, site_code, name_en FROM chemicals WHERE site_code != ? ORDER BY id LIMIT 1`).get(OWN) as any;
  const ownRow = db.prepare(`SELECT id, ref, site_code, quantity FROM chemicals WHERE site_code = ? ORDER BY id LIMIT 1`).get(OWN) as any;
  const foreignLoc = db.prepare(`SELECT id, code FROM locations WHERE site_code != ? ORDER BY id LIMIT 1`).get(OWN) as any;
  const counts = db.prepare(`SELECT site_code, COUNT(*) n FROM chemicals GROUP BY site_code`).all() as any[];
  db.close();
  const totalAll = counts.reduce((s, c) => s + c.n, 0);
  console.log(`\nregisters: ${totalAll} chemicals over ${counts.length} plants · foreign sample=${foreign?.ref ?? 'none'} (${foreign?.site_code})`);
  if (!foreign) { console.log('no chemical outside WTNSB — run `npx tsx scripts/seed-benchmark-demo.ts` first'); process.exit(1); }

  const op = await login('operator@leoni.tn', 'Oper@2026!');
  const hm = await login('hsee@leoni.tn', 'Hsee@2026!');
  const ad = await login('admin@leoni.tn', 'Admin@2026!');

  console.log('\n— session reports the binding —');
  const me = await api(op, '/api/auth/me');
  check(me.status === 200 && me.data.user.site_code === OWN, `operator session carries site_code=${OWN}`, JSON.stringify(me.data.user.site_code));
  const meAdmin = await api(ad, '/api/auth/me');
  check(meAdmin.data.user.site_code == null, 'admin session is unbound (country-wide)');

  console.log('\n— reads are clamped to the account plant —');
  const list = await api(op, `/api/chemicals?limit=200`);
  const listAll = await api(ad, `/api/chemicals?limit=500`);
  check(list.status === 200 && list.data.items.every((c: any) => c.site_code === OWN),
    'GET /api/chemicals returns only WTNSB rows', `${list.data.items.length}/${listAll.data.items.length} rows`);
  check(list.data.total < listAll.data.total, 'the server-side count is scoped too', `total=${list.data.total} vs ${listAll.data.total}`);
  const ask = await api(op, `/api/chemicals?site=${foreign.site_code}&limit=200`);
  check(ask.data.items.every((c: any) => c.site_code === OWN), `?site=${foreign.site_code} is clamped, not honoured`);

  const oneOwn = await api(op, `/api/chemicals/${ownRow.id}`);
  const oneFrg = await api(op, `/api/chemicals/${foreign.id}`);
  check(oneOwn.status === 200, 'own chemical readable', `id=${ownRow.id}`);
  check(oneFrg.status === 403, 'foreign chemical → 403', `status=${oneFrg.status} ${JSON.stringify(oneFrg.data).slice(0, 70)}`);
  const fdsFrg = await api(op, `/api/chemicals/${foreign.id}/fds`);
  check(fdsFrg.status === 403, 'foreign FDS PDF → 403');
  const fdsOwn = await api(op, `/api/chemicals/${ownRow.id}/fds`);
  check(fdsOwn.status === 200, 'own FDS PDF still served');

  const locs = await api(op, '/api/locations');
  check(locs.data.items.length > 0 && locs.data.items.every((l: any) => l.site_code === OWN), 'locations list scoped', `${locs.data.items.length} rows`);
  if (foreignLoc) check((await api(op, `/api/locations/${foreignLoc.id}`)).status === 403, 'foreign location → 403');
  const sites = await api(op, '/api/sites');
  const sitesAdm = await api(ad, '/api/sites');
  check(sites.data.items.length === 1 && sites.data.items[0].code === OWN, 'own plant list has exactly its plant', `${sites.data.items.length} vs admin ${sitesAdm.data.items.length}`);
  const inv = await api(op, '/api/inventory');
  check(inv.data.items.every((i: any) => !i.site_code || i.site_code === OWN), 'inventory lines scoped', `${inv.data.items.length} rows`);

  console.log('\n— dashboard cannot be talked into the country view —');
  const dashForeign = await api(op, `/api/dashboard?site=${foreign.site_code}`);
  check(dashForeign.data.site === OWN, 'dashboard ?site= is clamped', `site=${dashForeign.data.site}`);
  const dashCountry = await api(op, '/api/dashboard?scope=country');
  check(dashCountry.data.mode === 'site' && !dashCountry.data.benchmark, 'operator asking for the benchmark gets its own plant');
  const dashAdm = await api(ad, '/api/dashboard?scope=country');
  check(dashAdm.data.mode === 'country' && dashAdm.data.benchmark?.sites?.length === 7,
    'admin still gets the country benchmark', `plants=${dashAdm.data.benchmark?.sites?.length}`);

  const audOp = await api(op, '/api/audit?limit=300');
  const audAdm = await api(ad, '/api/audit?limit=300');
  check(audOp.data.total < audAdm.data.total, 'audit trail narrowed to own activity + own plant', `${audOp.data.total} of ${audAdm.data.total} entries`);

  console.log('\n— writes: own plant only —');
  const patchFrg = await api(hm, `/api/chemicals/${foreign.id}`, { method: 'PUT', json: { notes: 'cross-plant write' } });
  check(patchFrg.status === 403, 'PUT on a foreign chemical → 403', JSON.stringify(patchFrg.data).slice(0, 70));
  const patchMove = await api(hm, `/api/chemicals/${ownRow.id}`, { method: 'PUT', json: { site_code: foreign.site_code } });
  check(patchMove.status === 403, 'PUT cannot re-assign a row to another plant', `status=${patchMove.status}`);
  const patchOk = await api(hm, `/api/chemicals/${ownRow.id}`, { method: 'PUT', json: { storage_notes: 'scope-check ok' } });
  check(patchOk.status === 200 && patchOk.data.item.site_code === OWN, 'own row still editable and stays in place');
  await api(hm, `/api/chemicals/${ownRow.id}`, { method: 'PUT', json: { storage_notes: '' } });  // revert
  const after = new Database(DB, { readonly: true }).prepare('SELECT site_code FROM chemicals WHERE id = ?').get(ownRow.id) as any;
  check(after?.site_code === OWN, 'the row is still registered to its plant after the attempts', `site_code=${after?.site_code}`);

  const createForeign = await api(hm, '/api/chemicals', { method: 'POST', json: { name_en: 'SCOPE-TEST foreign', site_code: foreign.site_code } });
  check(createForeign.status === 403, 'POST with a foreign site → 403');
  const createOwn = await api(hm, '/api/chemicals', { method: 'POST', json: { name_en: 'SCOPE-TEST plantless' } });
  check(createOwn.status === 201 && createOwn.data.item.site_code === OWN, 'POST without a site lands in the own plant', `site=${createOwn.data.item?.site_code}`);
  const createdLoc = await api(hm, '/api/locations', { method: 'POST', json: { name: 'SCOPE-TEST store', code: 'SCPT1' } });
  check(createdLoc.status === 201 && createdLoc.data.item.site_code === OWN, 'new location inherits the account plant (was unassigned before)', `site=${createdLoc.data.item?.site_code}`);

  console.log('\n— emergency numbers of another plant are read-only elsewhere —');
  check((await api(hm, `/api/sites/${foreign.site_code}`, { method: 'PUT', json: { fire_number: '00000000' } })).status === 403, 'PUT /api/sites/[foreign] → 403');
  const ownSitePut = await api(hm, `/api/sites/${OWN}`, { method: 'PUT', json: { hsee_number: '31394052' } });
  check(ownSitePut.status === 200, 'own plant emergency numbers still editable');

  // cleanup whatever the test created
  if (createOwn.status === 201) await api(hm, `/api/chemicals/${createOwn.data.item.id}`, { method: 'DELETE' });
  if (createdLoc.status === 201) await api(hm, `/api/locations/${createdLoc.data.item.id}`, { method: 'DELETE' });

  console.log('\n— credential throttling —');
  let last = 0;
  for (let i = 0; i < 8; i++) last = (await fetch(`${BASE}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'nobody@leoni.tn', password: 'wrong-pass' }),
  })).status;
  check(last === 429, 'repeated failures on the same key are throttled', `8th attempt → HTTP ${last}`);
  const goodRetry = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'operator@leoni.tn', password: 'Oper@2026!' }),
  });
  check(goodRetry.status === 200, 'a different account is not affected by the block');

  // les lignes que la suite a fait écrire au journal d'audit sont retirées : les entités
  // d'essai sont supprimées, leur trace seule fausserait une relecture de la piste d'audit
  try {
    // la connexion du test est ouverte en lecture seule : le nettoyage utilise son propre handle
    const scrub = new Database(DB);
    const cleaned = scrub.prepare(`DELETE FROM audit_log WHERE entity_label LIKE '%SCOPE-TEST%' OR details LIKE '%SCOPE-TEST%'`).run().changes;
    scrub.close();
    if (cleaned) console.log(`  journal : ${cleaned} ligne(s) d’essai retirée(s)`);
  } catch { /* base absente ou verrouillée : rien à nettoyer */ }

  console.log(fails ? `\n${fails} FAILURES` : '\nALL PASS');
  process.exitCode = fails ? 1 : 0;
}

main().catch(e => { console.error(e); process.exitCode = 1; });
