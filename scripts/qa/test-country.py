#!/usr/bin/env python3
# Run against a live server:  python3 scripts/qa/test-country.py
#!/usr/bin/env python3
"""E2E check for the HSEE Country Manager global overview + cross-site benchmark."""
import json, re, sqlite3, urllib.request, urllib.error, sys

BASE = 'http://127.0.0.1:3000'
import pathlib as _p
ROOT = _p.Path(__file__).resolve().parents[2]
DB = str(ROOT / 'data' / 'hsee.db')
fails = []


def call(path, cookie=None, method='GET', body=None):
    req = urllib.request.Request(BASE + path, method=method)
    if cookie:
        req.add_header('Cookie', cookie)
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        req.add_header('Content-Type', 'application/json')
    try:
        with urllib.request.urlopen(req, data=data, timeout=25) as r:
            raw = r.read()
            ctype = r.headers.get('Content-Type', '')
            payload = json.loads(raw) if 'json' in ctype else raw.decode('utf-8', 'replace')
            return r.status, payload, r.headers
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw), e.headers
        except Exception:
            return e.code, raw.decode('utf-8', 'replace'), e.headers


def login(email, password):
    st, body, hdrs = call('/api/auth/login', method='POST', body={'email': email, 'password': password})
    assert st == 200, f'login {email} -> {st} {body}'
    sc = hdrs.get('Set-Cookie') or hdrs.get('set-cookie')
    return sc.split(';')[0]


def check(cond, label, extra=''):
    print(('  PASS  ' if cond else '  FAIL  ') + label + (f'   {extra}' if extra else ''))
    if not cond:
        fails.append(label)


print('══ 1. HSEE Country Manager login ══')
ck = login('country@leoni.tn', 'Country@2026!')
check(ck.startswith('hsee_session='), 'session cookie issued for country@leoni.tn', ck[:24] + '…')

st, me, _ = call('/api/auth/me', ck)
check(st == 200 and me['user']['role'] == 'country_manager', 'role is country_manager', me['user']['name'])

print('\n══ 2. /api/dashboard?scope=country — payload ══')
st, d, _ = call('/api/dashboard?scope=country', ck)
check(st == 200, 'HTTP 200', str(st))
b = d.get('benchmark') or {}
sites = b.get('sites', [])
t = b.get('totals', {})
check(d.get('mode') == 'country', "mode == 'country'")
check(len(sites) == 7, '7 plants in the benchmark', ', '.join(s['site'] for s in sites))
check([s['site'] for s in sites] == ['WTNSO', 'WTNST', 'WTNSB', 'WTNMH', 'WTNMN', 'WTNMS', 'WTNZG'], 'plant order = SITE_CODES')
check(len(b.get('pillarSpreads', [])) == 4, '4 benchmark pillars',
      ' / '.join(p['label'] for p in b['pillarSpreads']))
check(t.get('chemicals') == 104, 'country register = 104 chemicals', str(t.get('chemicals')))
check(sum(s['chemicals'] for s in sites) == t['chemicals'], 'per-site registers sum to the country total')
check(all(s['hasData'] for s in sites), 'every plant reports a register')
check(t.get('sitesEmpty') == 0 and t.get('sitesReporting') == 7, 'sitesReporting=7 / sitesEmpty=0')

print('\n══ 3. score arithmetic (weights 25/30/25/20) ══')
for s in sites:
    expect = round(min(100, max(0, 0.25 * s['storage'] + 0.30 * s['documentation'] + 0.25 * s['sds'] + 0.20 * s['alerts_score'])))
    check(abs(s['score'] - expect) <= 1, f"{s['site']} score {s['score']} == recomputed {expect}")
check(t['score'] == round(sum(s['score'] for s in sites) / len(sites)), f"country score = mean of plant scores ({t['score']}%)")
ranked = sorted([s['score'] for s in sites], reverse=True)
check([s['score'] for s in sorted(sites, key=lambda x: x['rank'])] == ranked, 'ranks follow score order',
      ' > '.join(f"{s['site']}:{s['score']}" for s in sorted(sites, key=lambda x: x['rank'])))
check(t['gap'] == max(ranked) - min(ranked), f"leader/laggard spread = {t['gap']} pts",
      f"{t['leader']['site']} {t['leader']['score']} vs {t['laggard']['site']} {t['laggard']['score']}")

print('\n══ 4. benchmark agrees with the per-plant API ══')
for code in ['WTNSO', 'WTNST', 'WTNMH', 'WTNZG', 'WTNSB']:
    st2, sd, _ = call(f'/api/dashboard?site={code}', ck)
    k = sd['kpis']
    row = next(s for s in sites if s['site'] == code)
    checks = [
        (row['chemicals'] == k['chemicals'], 'register'),
        (row['storage'] == k['avgCompliance'] or (k['locations'] == 0), 'storage score == /api/dashboard avgCompliance'),
        (row['locations'] == k['locations'], 'locations'),
        (row['locationsFailing'] == k['locationsNonCompliant'], 'failing stores'),
        (row['sdsExpired'] == k['sdsExpired'], 'expired SDS'),
        (row['sdsExpiring'] == k['sdsExpiring'], 'expiring SDS'),
        (row['missingSds'] == k['chemicalsMissingSds'], 'missing SDS'),
        (row['wasteLines'] == k['wasteLines'], 'waste lines'),
        (row['alerts'] == len(sd['alerts']), 'open alerts'),
    ]
    bad = [lbl for ok, lbl in checks if not ok]
    check(not bad, f'{code}: benchmark matches plant dashboard', 'MISMATCH → ' + ', '.join(bad) if bad else f"{row['chemicals']} chem, score {row['score']}%")

print('\n══ 5. alert tagging (country view needs a plant per alert) ══')
alerts = d.get('alerts', [])
check(len(alerts) > 0, f'{len(alerts)} country-wide alerts returned')
check(all(a.get('site') for a in alerts), 'every alert carries site_code', ', '.join(sorted({a['site'] for a in alerts})))
per_site = {c: len([a for a in alerts if a['site'] == c]) for c in [s['site'] for s in sites]}
check(all(per_site[c] == s['alerts'] for c, s in ((x['site'], x) for x in sites)), 'alert counts match per plant', str(per_site))
check(sum(1 for a in alerts if a['severity'] == 'critical') == t['criticalAlerts'], 'critical alert total', str(t['criticalAlerts']))
check(all(r.get('site') for r in d['lowStock']) and all(r.get('site') for r in d['sdsAttention']),
      'SDS + low-stock rows carry a plant tag (cross-plant tables)')

print('\n══ 6. /dashboard SSR — role-driven default view ══')
st, html, _ = call('/dashboard', ck)
check(st == 200, 'dashboard 200 for country manager', str(st))
check('HSEE country overview' in html, 'SSR renders “HSEE country overview” heading')
check('Country &amp; benchmark' in html or 'Country & benchmark' in html, 'scope toggle rendered')
check(re.search(r'WTNSB(<!-- -->)?\s*only', html) is not None, 'drill-down half of the toggle shows the active plant',
      re.search(r'.{60}only.{10}', html).group(0) if re.search(r'.{60}only.{10}', html) else 'not found')
check('LEONI WTNSB — Ezaarna-Est Kalaâ Kabira' not in html, 'hardcoded WTNSB subtitle is gone')
st2, h2, _ = call('/users', ck)
check(st2 == 200, 'users page reachable by a country manager (read-only gate)', str(st2))

print('\n══ 7. plant-level accounts keep the single-plant dashboard ══')
ck2 = login('hsee@leoni.tn', 'Hsee@2026!')
st, html2, _ = call('/dashboard', ck2)
check(st == 200, 'dashboard 200 for plant HSEE manager')
check('HSEE plant overview' in html2, 'plant manager sees the plant overview')
check('Country &amp; benchmark' not in html2 and 'Country & benchmark' not in html2, 'no country toggle for a plant manager')
check('Ezaarna-Est' in html2, 'plant subtitle resolved from the active site')
st, sd3, _ = call('/api/dashboard?scope=country', ck2)
check(st == 200 and sd3.get('mode') == 'site' and 'benchmark' not in sd3,
      'a plant account asking for the country scope is clamped to its own plant (bell still works)',
      f"mode={sd3.get('mode')} site={sd3.get('site')}")
ck3 = login('country@leoni.tn', 'Country@2026!')
st4, sd4, _ = call('/api/dashboard?scope=country', ck3)
check(st4 == 200 and 'benchmark' in sd4 and len(sd4['benchmark']['sites']) == 7,
      'the country benchmark is reserved to admin + HSEE country manager',
      f"plants={len(sd4.get('benchmark', {}).get('sites', []))}")
st, html3, _ = call('/chemicals', ck2)
check(st == 200, 'chemicals page still 200 for plant manager')

print('\n══ 8. role plumbing: user management accepts country_manager ══')
ck3 = login('admin@leoni.tn', 'Admin@2026!')
st, created, _ = call('/api/users', ck3, 'POST', {
    'name': 'Temp Country Test', 'email': 'temp.country.test@leoni.tn',
    'password': 'Temp@2026!', 'role': 'country_manager', 'department': 'HSEE'})
uid = (created or {}).get('item', {}).get('id')
check(st == 201 and created.get('item', {}).get('role') == 'country_manager', 'POST /api/users accepts role=country_manager', str(created.get('item')))
st, badrole, _ = call('/api/users', ck3, 'POST', {
    'name': 'Bad Role', 'email': 'bad.role.test@leoni.tn', 'password': 'Temp@2026!', 'role': 'superuser'})
check(st == 201 and badrole.get('item', {}).get('role') == 'operator', 'unknown role falls back to operator', str(badrole.get('item', {}).get('role')))
badid = badrole.get('item', {}).get('id')
if uid:
    st, upd, _ = call(f'/api/users/{uid}', ck3, 'PUT', {'role': 'hsee_manager'})
    check(st == 200 and (upd.get('item', {}) or {}).get('role', 'hsee_manager') == 'hsee_manager', 'PUT role change accepted', str(upd)[:100])
for drop in (uid, badid):
    if drop:
        call(f'/api/users/{drop}', ck3, 'DELETE')
st, users, _ = call('/api/users', ck3)
emails = [u['email'] for u in users['items']]
check('temp.country.test@leoni.tn' not in emails and 'bad.role.test@leoni.tn' not in emails, 'test accounts cleaned up')
check(any(u['role'] == 'country_manager' for u in users['items']), 'country_manager listed in /api/users')
roles_json = json.dumps(users)
check('she_number' not in roles_json, 'no legacy she_number key in API payloads')

print('\n══ 9. DB ground truth (sqlite) ══')
con = sqlite3.connect(DB)
rows = dict(con.execute("SELECT site_code, COUNT(*) FROM chemicals GROUP BY site_code").fetchall())
check(sum(rows.values()) == t['chemicals'], 'chemical count from sqlite matches the API', str(rows))
check(dict(con.execute("SELECT role, COUNT(*) FROM users GROUP BY role").fetchall()).get('country_manager') == 1,
      'exactly one country_manager account seeded')
cols = [r[1] for r in con.execute('PRAGMA table_info(site_settings)')]
check('hsee_number' in cols and 'she_number' not in cols, 'site_settings column renamed to hsee_number', str(cols))
check(con.execute("SELECT COUNT(*) FROM chemicals WHERE site_code != 'WTNSB' AND notes LIKE '%benchmark fixture%'").fetchone()[0] == 70,
      '70 demo fixture rows outside WTNSB (all tagged as demo)')

print('\n══ 10. routes smoke ══')
for path, ckx in [('/login', None), ('/chemicals', ck), ('/sds', ck), ('/compliance', ck), ('/sites', ck),
                  ('/reports', ck), ('/audit', ck), ('/inventory', ck), ('/locations', ck), ('/suppliers', ck),
                  ('/safety-sheets', ck), ('/compatibility', ck), ('/chemicals/1', ck), ('/api/sites', ck)]:
    st, _, _ = call(path, ckx)
    check(st == 200, f'GET {path} → {st}')

print('\n' + ('❌ %d FAILURE(S): %s' % (len(fails), fails) if fails else '✅ ALL COUNTRY-MANAGER DASHBOARD CHECKS PASSED'))
sys.exit(1 if fails else 0)
