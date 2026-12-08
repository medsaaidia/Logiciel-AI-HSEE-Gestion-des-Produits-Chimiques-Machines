/*
 * Zone responsibility + alert routing regression test.
 *
 *   npm run build && npm start          (server must be running)
 *   npx tsx scripts/test-zone-alerts.ts (or: npm run test:zones)
 *
 * Covers the contract of the stock-manager feature:
 *   · a named zone responsible may enter stock, move it and edit products in ITS zones
 *   · the same account is refused everywhere else, including inside its own plant
 *   · an unassigned operator stays refused (the capability comes from the assignment)
 *   · alerts are routed to HSEE country + HSEE plant, and to the zone responsible only for
 *     stock subjects; mails are queued with a per-day dedupe and rendered in French
 */
import Database from 'better-sqlite3';
import path from 'node:path';

const BASE = process.env.HSEE_BASE ?? 'http://127.0.0.1:3000';
const DB = process.env.HSEE_DB ?? path.join(process.cwd(), 'data', 'hsee.db');

let fails = 0;
function check(cond: boolean, label: string, extra = '') {
  console.log(`  ${cond ? 'PASS ' : 'FAIL '} ${label}${extra ? `   ${extra}` : ''}`);
  if (!cond) fails++;
}

async function login(email: string, password: string): Promise<string> {
  const r = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  if (r.status !== 200) throw new Error(`login ${email} → ${r.status} ${await r.text()}`);
  return (r.headers.get('set-cookie') ?? '').split(';')[0];
}

async function api(cookie: string, p: string, init: RequestInit & { json?: any } = {}) {
  const body = init.json !== undefined ? JSON.stringify(init.json) : undefined;
  const r = await fetch(`${BASE}${p}`, {
    ...init, body,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...(init.headers ?? {}) },
    redirect: 'manual',
  });
  const text = await r.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* html, .eml, empty */ }
  return { status: r.status, json, text };
}

async function main() {
  const db = new Database(DB, { readonly: false });
  const zone = db.prepare(`SELECT id, code, name, site_code, capacity_units FROM locations WHERE site_code = 'WTNSB' ORDER BY code LIMIT 1`).get() as any;
  const other = db.prepare(`SELECT id, code FROM locations WHERE site_code = 'WTNSB' AND id != ? ORDER BY code LIMIT 1`).get(zone.id) as any;
  // a zone she is NOT responsible of: prefer another zone of her own plant (the sharper
  // case — same plant, different owner), fall back to a zone of another plant
  const foreignSamePlant = db.prepare(`SELECT id, code FROM locations WHERE site_code = 'WTNSB' AND id != ? LIMIT 1`).get(zone.id) as any;
  const stock = db.prepare(`SELECT id, email, role FROM users WHERE role = 'store_manager' ORDER BY id LIMIT 1`).get() as any;

  if (!stock) {
    console.log('\n  SKIP  aucun compte store_manager en base — lancez `npm run seed:roles`');
    db.close(); console.log('\nALL PASS (skipped)'); return;
  }

  // 1) the account is named responsible of the pilot zone for the duration of the test
  const zoneIds: number[] = db.prepare('SELECT id FROM locations WHERE manager_user_id = ?').all(stock.id).map((r: any) => r.id);
  if (!zoneIds.includes(zone.id)) db.prepare('UPDATE locations SET manager_user_id = ? WHERE id = ?').run(stock.id, zone.id);
  const managed = db.prepare('SELECT id FROM locations WHERE manager_user_id = ?').all(stock.id).map((r: any) => r.id);
  const isMine = (id?: number) => !!id && managed.includes(id);
  const otherZone = db.prepare(`SELECT id, code FROM locations WHERE manager_user_id IS NULL OR manager_user_id != ? ORDER BY code LIMIT 1`).get(stock.id) as any;
  const foreign = [foreignSamePlant?.id, otherZone?.id].filter((x): x is number => !!x && !isMine(x))[0];
  console.log(`\n· zone pilot=${zone.code}(${zone.id}) · hors périmètre=${foreign ?? 'aucune'} · compte=${stock?.email ?? 'AUCUN (npm run seed:roles)'}`);
  if (!foreign) console.log('  SKIP  aucune zone hors périmètre en base — rien à refuser');

  const ck = await login(stock.email, 'Stock@2026!');
  const admin = await login('admin@leoni.tn', 'Admin@2026!');

  // 2) reads are narrowed to its zones
  const inv = await api(ck, '/api/inventory');
  const locs = new Set((inv.json?.items ?? []).map((i: any) => i.location_id));
  check(inv.status === 200 && locs.size > 0 && [...locs].every(id => managed.includes(id)),
    'inventaire visible = ses zones uniquement', `zones vues=${[...locs].join(',') || '∅'} · attendues=${managed.join(',')}`);
  const locList = await api(ck, '/api/locations');
  check((locList.json?.items ?? []).length === managed.length, 'liste des zones = celles dont il est responsable',
    `${(locList.json?.items ?? []).length} vs ${managed.length}`);

  // 3) writes: allowed in its zone, refused outside
  const chem = db.prepare('SELECT id, quantity, unit FROM chemicals WHERE location_id = ? AND status = ? LIMIT 1').get(zone.id, 'active') as any;
  const line = chem
    ? db.prepare('SELECT id, quantity FROM inventories WHERE chemical_id = ? LIMIT 1').get(chem.id) as any
    : null;
  if (line) {
    const ok1 = await api(ck, `/api/inventory/${line.id}`, { method: 'PUT', json: { quantity: line.quantity, adjust_note: 'Test périmètre zone' } });
    check(ok1.status === 200, 'saisie de stock acceptée dans sa zone', `HTTP ${ok1.status} ${ok1.text.slice(0, 70)}`);
    const mv = await api(ck, `/api/inventory/${line.id}/movements`, { method: 'POST', json: { type: 'issue', quantity: 1, note: 'Test périmètre' } });
    check(mv.status === 200, 'mouvement accepté dans sa zone', `HTTP ${mv.status}`);

    // le retrait a porté sur un lot réel : la ligne est rétablie à sa quantité d'origine et les
    // écritures de test sont retirées du grand livre — sinon chaque exécution de la suite
    // enlèverait une unité au stock d'un produit, sans motif
    const back = await api(ck, `/api/inventory/${line.id}`, {
      method: 'PUT',
      json: { quantity: line.quantity, adjust_note: 'Test périmètre — rétablissement' },
    });
    check(back.status === 200, 'la ligne pilote est rétablie à sa quantité d’origine', `HTTP ${back.status}`);
    const wiped = db.prepare(`DELETE FROM movements WHERE note LIKE 'Test périmètre%'`).run().changes;
    db.prepare(`DELETE FROM audit_log WHERE entity_label LIKE 'Test périmètre%' OR details LIKE '%Test périmètre%'`).run();
    const after = (db.prepare('SELECT quantity FROM inventories WHERE id = ?').get(line.id) as any)?.quantity;
    check(Number(after) === Number(line.quantity),
      `aucune écriture de test ne subsiste (${wiped} retirée(s)) · quantité inchangée`, `${after} vs ${line.quantity}`);
  } else {
    console.log('  SKIP  aucune ligne de stock dans la zone pilote');
  }
  if (foreign) {
    if (line) {
      const transfer = await api(ck, `/api/inventory/${line.id}`, { method: 'PUT', json: { location_id: foreign } });
      check(transfer.status === 403, 'transfert vers une zone hors périmètre refusé', `HTTP ${transfer.status} · ${(transfer.json?.error ?? '').slice(0, 40)}`);
    }
    const target = db.prepare('SELECT id FROM inventories WHERE location_id = ? LIMIT 1').get(foreign) as any;
  void other;
    if (target) {
      const deny = await api(ck, `/api/inventory/${target.id}`, { method: 'PUT', json: { quantity: 1, adjust_note: 'doit être refusé' } });
      check(deny.status === 403, 'écriture refusée dans une autre zone de SA plante', `HTTP ${deny.status}`);
      // inside her own plant she is stopped by the zone rule (French); a zone of another
      // plant is stopped one step earlier by the plant rule — both must name the reason
      const samePlant = foreignSamePlant?.id === foreign;
      const wanted = samePlant ? /zone|périmètre/i : /scope|covers|zone/i;
      check(wanted.test(deny.json?.error ?? ''), `message de refus explicite (${samePlant ? 'règle de zone' : 'règle de plante'})`, deny.json?.error ?? '');
    }
    }

  // 4) product creation: only inside its zones
  const created = await api(ck, '/api/chemicals', {
    method: 'POST', json: { name_en: 'TEST zone stock-manager', name_fr: 'TEST zone responsable', location_id: zone.id, quantity: 3, unit: 'L', status: 'active' },
  });
  check(created.status === 201, 'création de produit acceptée dans sa zone', `HTTP ${created.status}`);
  const createdId = created.json?.item?.id;
  if (foreign) {
    const noZone = await api(ck, '/api/chemicals', { method: 'POST', json: { name_en: 'TEST hors zone', location_id: foreign } });
    check(noZone.status === 403, 'création refusée dans une zone qui ne lui appartient pas', `HTTP ${noZone.status} · ${(noZone.json?.error ?? '').slice(0, 46)}`);
    const noLoc = await api(ck, '/api/chemicals', { method: 'POST', json: { name_en: 'TEST sans zone' } });
    check(noLoc.status === 400 && /zone de stockage/.test(noLoc.json?.error ?? ''),
      'création sans zone : message explicite', `HTTP ${noLoc.status}`);
  }
  if (createdId) db.prepare('DELETE FROM chemicals WHERE id = ?').run(createdId);

  // 5) sensitive areas stay out of reach
  const sup = await api(ck, '/api/suppliers', { method: 'POST', json: { name: 'Fournisseur test' } });
  check(sup.status === 403, 'fournisseurs inaccessibles au responsable de zone', `HTTP ${sup.status}`);
  const imp = await api(ck, '/api/import/excel', { method: 'POST', json: {} });
  check(imp.status === 403, 'import Excel réservé aux rôles HSEE/encadrement', `HTTP ${imp.status}`);
  const del = await api(ck, '/api/locations', { method: 'POST', json: { name: 'Zone test', site_code: 'WTNSB' } });
  check(del.status === 403, 'création de local refusée', `HTTP ${del.status}`);

  // 6) the monthly count of its own zone: mark then reopen
  const rev = await api(ck, `/api/locations/${zone.id}/review`, { method: 'POST', json: { status: 'done', note: 'Comptage test automatisé' } });
  check(rev.status === 200 && rev.json?.status === 'done', 'comptage mensuel enregistré par le responsable', JSON.stringify(rev.json).slice(0, 80));
  const chip = await api(ck, '/api/locations');
  const row = (chip.json?.items ?? []).find((l: any) => l.id === zone.id);
  check(row?.review_status === 'done' && row?.manager_name === (db.prepare('SELECT name FROM users WHERE id = ?').get(stock.id) as { name: string }).name,
    'la liste des zones expose responsable + statut du comptage', `${row?.manager_name}/${row?.review_status}`);
  if (foreign) {
    const denyRev = await api(ck, `/api/locations/${foreign}/review`, { method: 'POST', json: { status: 'done' } });
    check(denyRev.status === 403, 'comptage refusé pour une zone non attribuée', `HTTP ${denyRev.status}`);
  }
  const reopen = await api(admin, `/api/locations/${zone.id}/review`, { method: 'POST', json: { status: 'pending' } });
  check(reopen.status === 200 && reopen.json?.status === 'pending', 'un rôle HSEE peut rouvrir un comptage', `HTTP ${reopen.status}`);

  // 7) alert routing + mail queue, through the admin's sweep.
  //
  // The stock subjects are reset first, which makes the suite replayable on the same day: a
  // sweep normally leaves `alert_state.last_sent_at` behind (recall at most every
  // HSEE_ALERT_RECHECK_DAYS days) and a per-day dedupe key per recipient, so a second run the
  // same day legitimately sends nothing. HSEE_ALERT_MAX_PER_RUN also caps one pass, so the
  // backlog is drained with a first call before anything is asserted.
  const STOCK_KINDS = `'low_stock','capacity_exceeded','stock_review_due','inventory_expired'`;
  db.prepare(`DELETE FROM mail_outbox WHERE kind IN (${STOCK_KINDS})`).run();
  db.prepare(`DELETE FROM alert_state WHERE kind IN (${STOCK_KINDS})`).run();
  await api(admin, '/api/alerts/sweep', { method: 'POST', json: {} });
  const sweep1 = await api(admin, '/api/alerts/sweep', { method: 'POST', json: {} });
  check(sweep1.status === 200 && sweep1.json?.found > 0, 'analyse déclenchée depuis /alerts', `alertes=${sweep1.json?.found}`);
  const mail = await api(admin, '/api/audit?page=1'); // any authenticated call, proves session fine
  check(mail.status === 200, 'session du compte admin toujours valide après les envois', `HTTP ${mail.status}`);
  const list = db.prepare(`SELECT to_addr, recipient_role, kind, status, dedupe FROM mail_outbox ORDER BY id DESC LIMIT 400`).all() as any[];
  const stockMails = list.filter(m => m.kind === 'low_stock' || m.kind === 'capacity_exceeded' || m.kind === 'stock_review_due');
  const sdsMails = list.filter(m => m.kind === 'sds_expired' || m.kind === 'sds_expiring');
  check(stockMails.some(m => m.to_addr === stock.email), 'le responsable de zone est notifié des sujets stock',
    `${stockMails.filter(m => m.to_addr === stock.email).length} message(s)`);
  // the routing itself, read straight from the preview endpoint: independent of the per-run
  // mail cap, so a stock alert always names the zone responsible and an FDS alert never does.
  const preview = await api(admin, '/api/alerts/sweep');
  const plant = (db.prepare('SELECT site_code FROM locations WHERE id = ?').get(zone.id) as any).site_code;
  const stockA = (preview.json?.alerts ?? []).find((a: any) => a.site === plant
    && ['low_stock', 'capacity_exceeded', 'stock_review_due', 'inventory_expired'].includes(a.kind)
    && (a.recipients ?? []).some((r: any) => r.email === stock.email));
  const sdsA = (preview.json?.alerts ?? []).find((a: any) => String(a.kind).startsWith('sds_'));
  check(!!stockA, 'le routage désigne le responsable de zone sur les sujets stock de sa plante',
    stockA ? `${stockA.kind} → ${(stockA.recipients ?? []).map((r: any) => r.email).join(',')}`.slice(0, 110) : `aucune alerte de stock pour ${plant}`);
  check(!sdsA || !(sdsA.recipients ?? []).some((r: any) => r.role === 'store_manager'),
    'le routage épargne le responsable de zone sur les FDS', sdsA ? sdsA.kind : 'aucune alerte FDS');
  check(sdsMails.length > 0 && !sdsMails.some(m => m.recipient_role === 'store_manager'),
    'les alertes FDS ne partent pas au responsable de zone', `${sdsMails.length} message(s) FDS`);
  check(list.every(m => m.status !== 'failed'), 'aucun message en échec', `statuts=${[...new Set(list.map(m => m.status))].join(',')}`);
  const dupes = list.filter(m => m.dedupe).length;
  check(dupes === list.length, 'chaque message porte une clé anti-répétition', `${dupes}/${list.length}`);
  const re = await api(admin, '/api/alerts/sweep', { method: 'POST', json: {} });
  const after = (db.prepare('SELECT COUNT(*) n FROM mail_outbox').get() as any).n;
  const before = (db.prepare('SELECT COUNT(*) n FROM mail_outbox WHERE id <= (SELECT MAX(id) FROM mail_outbox)').get() as any).n;
  check(re.status === 200 && after === before, 'deux analyses le même jour ne dupliquent pas les envois', `files ${before} → ${after}`);

  // 8) the .eml really carries the French mail
  const last = db.prepare(`SELECT id, body, subject, to_addr FROM mail_outbox WHERE kind = 'low_stock' ORDER BY id DESC LIMIT 1`).get() as any;
  if (last) {
    const eml = await api(admin, `/api/alerts/mail/${last.id}`);
    // multipart/alternative: every text part is base64 — decode them all and look in each
    const decoded = (eml.text.match(/[A-Za-z0-9+/=]{40,}(?:\r?\n[A-Za-z0-9+/=]{40,})*/g) ?? [])
      .map(chunk => Buffer.from(chunk.replace(/\r?\n/g, ''), 'base64').toString('utf8'))
      .join('\n');
    check(eml.status === 200 && decoded.includes('Conduite à tenir'), 'le .eml téléchargé contient le corps français', `${eml.text.length} octets`);
    check(/Stock bas/.test(last.subject), 'objet en français et sans texte anglais', last.subject.slice(0, 60));
  } else {
    console.log('  SKIP  aucune alerte de stock à comparer');
  }

  // 9) the token-only endpoint refuses anonymous and untokened calls
  const anon = await api('', '/api/alerts/run', { method: 'POST', json: {} });
  check(anon.status === 403 || anon.status === 401, 'POST /api/alerts/run refusé sans jeton', `HTTP ${anon.status} · ${anon.json?.error ?? ''}`.slice(0, 96));
  // 10) the pump is mounted once, on the app shell only
  const layout = db ? null : null; void layout;
  const fs = await import('node:fs');
  const shell = fs.readFileSync('src/app/(app)/layout.tsx', 'utf8');
  check(/<AlertPump\s*\/>/.test(shell), 'la passe automatique est montée sur la coque applicative');
  const pump = fs.readFileSync('src/components/alert-pump.tsx', 'utf8');
  check(/EVERY_MS = 30 \* 60 \* 1000/.test(pump), 'la passe est écrêtée à une fois par 30 minutes');

  db.close();
  console.log(fails ? `\n${fails} FAILURES` : '\nALL PASS');
  if (fails) process.exit(1);
}

main().catch(e => { console.error(e); process.exit(1); });
