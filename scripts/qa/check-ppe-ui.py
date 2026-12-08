#!/usr/bin/env python3
# Run against a live server:  python3 scripts/qa/check-ppe-ui.py
#!/usr/bin/env python3
"""E2E check: ISO 7010 mandatory-action (EPI) pictograms on every display surface."""
import json, re, sqlite3, urllib.request, urllib.error, subprocess, pathlib, sys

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
        with urllib.request.urlopen(req, data=data, timeout=40) as r:
            raw = r.read()
            ctype = r.headers.get('Content-Type', '')
            if 'json' in ctype:
                return r.status, json.loads(raw), r.headers
            if 'pdf' in ctype:
                return r.status, raw, r.headers
            return r.status, raw.decode('utf-8', 'replace'), r.headers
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


CK = login('admin@leoni.tn', 'Admin@2026!')
db = sqlite3.connect(DB)

print('\n— signage page /ppe-signage —')
st, html, _ = call('/ppe-signage', CK)
check(st == 200, 'GET /ppe-signage returns 200', f'st={st}')
check('Signalétique EPI' in html, 'title present')
codes = re.findall(r'ISO 7010 ·\s*(?:<!-- -->)?\s*(M\d+)', html)
check(len(set(codes)) == 18, 'all 18 mandatory signs listed', f'distinct={sorted(set(codes))}')
check(html.count('#005387') >= 18, 'obligation blue used per sign', f"blue={html.count('#005387')}")
check('Protection auditive obligatoire' in html, 'ear protection sign (M003) present')
check('fill-rule="evenodd"' in html, 'even-odd rule emitted for the web paths')
check('viewBox="0 0 265 265"' in html, 'signs drawn from the 265×265 symbol space')
check(html.count('<path') >= 39, 'vector paths in SSR markup', f'paths={html.count("<path")}')

print('\n— chemical detail (PPE card) —')
for cid in (15, 16, 2):
    ppe = json.loads(db.execute('SELECT ppe FROM chemicals WHERE id=?', (cid,)).fetchone()[0])
    st, html, _ = call(f'/chemicals/{cid}', CK)
    got = set(re.findall(r'ISO 7010 ·\s*(?:<!-- -->)?\s*(M\d+)', html))
    want = {
        'goggles': 'M004', 'face_shield': 'M013', 'nitrile_gloves': 'M009', 'neoprene_gloves': 'M009',
        'gloves_general': 'M009', 'cryo_gloves': 'M009', 'chemical_apron': 'M026', 'lab_coat': 'M010',
        'half_mask': 'M017', 'full_mask': 'M017', 'dust_mask': 'M016', 'safety_shoes': 'M008',
    }
    exp = {want[k] for k in ppe if k in want}
    check(st == 200 and exp and exp <= got, f'chemical #{cid} shows its EPI obligation signs',
          f'expected={sorted(exp)} found={sorted(got)}')
    det = (ROOT / 'src/app/(app)/chemicals/[id]/DetailClient.tsx').read_text()
    blk = det.split('Required PPE')[1][:1400]
    check('<Icon name="gloves"' not in blk and 'PpePictogram sign={sign}' in blk,
          f'chemical #{cid} PPE card uses the ISO sign, not the generic gloves icon')

print('\n— workplace safety sheet (section 3) —')
sid = db.execute('SELECT id FROM safety_sheets ORDER BY id LIMIT 1').fetchone()[0]
st, html, _ = call(f'/safety-sheets/{sid}', CK)
check(st == 200 and re.search(r'ISO 7010 · M\d+', html), f'safety sheet #{sid} carries the standard signs',
      f'codes={sorted(set(re.findall(r"ISO 7010 \u00b7\s*(?:<!-- -->)?\s*(M\d+)", html)))}')

print('\n— FDS simplifiée PDF —')
st, raw, hdr = call('/api/chemicals/15/fds', CK)
check(st == 200 and raw[:4] == b'%PDF', 'PDF still served', f'st={st} type={hdr.get("Content-Type")}')
check(len(raw) > 150_000, 'vector sign artwork embedded (size grew, no raster icons)', f'{len(raw)/1024:.0f} KB')
src = (ROOT / 'src/lib/fds-simple.ts').read_text()
check('sign_gloves' not in src and 'sign_suit' not in src, 'PNG EPI icons removed from the FDS generator')

print('\n— client bundle + navigation —')
out = subprocess.run(f'grep -rl "M026" {ROOT}/.next/static/chunks 2>/dev/null | head -3',
                     shell=True, capture_output=True, text=True).stdout.strip()
check(bool(out), 'ISO label data shipped to the browser bundle', out.splitlines()[0] if out else '')
st, html, _ = call('/dashboard', CK)
check('/ppe-signage' in html, 'sidebar links the signage sheet')
check('PPE Signage' in html, 'sidebar label present')

print('\n— form picker (React client component code) —')
form = (ROOT / 'src/components/chemicals/ChemicalForm.tsx').read_text()
check('PpePictogram sign={sign}' in form and 'ppeSignForItem' in form, 'PPE picker renders the standard sign per item')
check('Checkbox key={p}' not in form, 'plain checkbox list replaced')

print('\n— regression: country benchmark still served —')
r = subprocess.run(['python3', str(pathlib.Path(__file__).with_name('test-country.py'))], capture_output=True, text=True)
tail = [l for l in r.stdout.splitlines() if 'FAIL' in l]
check(r.returncode == 0 and not tail, 'test-country.py green', f'{len(r.stdout.splitlines())} lines; fails={tail[:2]}')

print('\n' + ('ALL PASS' if not fails else f'{len(fails)} FAILURES: {fails}'))
sys.exit(1 if fails else 0)
