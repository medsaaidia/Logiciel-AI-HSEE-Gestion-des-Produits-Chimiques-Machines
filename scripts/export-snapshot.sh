#!/usr/bin/env bash
# Build a self-contained HTML snapshot of the dashboard (WTNSB).
# Steps: 1) fetch live KPI data  2) pre-fill DashboardClient  3) bundle SSR  4) render + inline CSS  5) cleanup
set -euo pipefail
cd "$(dirname "$0")/.."

echo "[1/4] fetching live dashboard data (server must be running)…"
python3 - <<'PY'
import json, os, urllib.request, pathlib, sys

BASE = 'http://localhost:3000'
# Credentials come from the environment — never commit or ship them in this file:
#   HSEE_USER=admin@leoni.tn HSEE_PASS='…' npm run snapshot
LOGIN = {'email': os.environ.get('HSEE_USER', ''), 'password': os.environ.get('HSEE_PASS', '')}
if not LOGIN['email'] or not LOGIN['password']:
    sys.exit('set HSEE_USER and HSEE_PASS before running the snapshot script')

def post_login():
    req = urllib.request.Request(BASE + '/api/auth/login',
                                 data=json.dumps(LOGIN).encode(),
                                 headers={'Content-Type': 'application/json'})
    resp = urllib.request.urlopen(req, timeout=15)
    for c in (resp.headers.get_all('Set-Cookie') or []):
        if c.startswith('hsee_session='):
            return c.split('hsee_session=')[1].split(';')[0]
    return None

try:
    token = post_login()
    if not token:
        sys.exit('ERROR: login returned no session cookie')
    req = urllib.request.Request(BASE + '/api/dashboard?site=WTNSB',
                                 headers={'Cookie': 'hsee_session=' + token})
    data = json.load(urllib.request.urlopen(req, timeout=15))
except Exception as e:
    sys.exit(f'ERROR: cannot fetch dashboard data from :3000 ({e}) — start the server first')
src_path = pathlib.Path('src/app/(app)/dashboard/DashboardClient.tsx')
src = src_path.read_text(encoding='utf-8')
old1 = 'const [data, setData] = useState<DashData | null>(null);'
old2 = 'const [loading, setLoading] = useState(true);'
if old1 not in src or old2 not in src:
    sys.exit('ERROR: DashboardClient state declarations changed; update export-snapshot.sh')
src = src.replace(old1, 'const [data, setData] = useState<any>(' + json.dumps(data) + ');', 1)
src = src.replace(old2, 'const [loading, setLoading] = useState(false);', 1)
out = src_path.with_name('DashboardClient.snapshot.tsx')
out.write_text(src, encoding='utf-8')
print('      snapshot component written')
PY

echo "[2/4] bundling SSR renderer…"
node_modules/.bin/esbuild scripts/export-snapshot.tsx \
  --bundle --platform=node --format=cjs --packages=external \
  --alias:@=./src \
  --alias:next/link=./scripts/.stubs/link.tsx \
  --alias:next/navigation=./scripts/.stubs/navigation.tsx \
  --jsx=automatic --loader:.css=empty \
  --outfile=scripts/.export-snapshot.cjs --log-level=warning

echo "[3/4] rendering HTML…"
node scripts/.export-snapshot.cjs

echo "[4/4] cleaning up…"
rm -f "src/app/(app)/dashboard/DashboardClient.snapshot.tsx" scripts/.export-snapshot.cjs
echo "done."
