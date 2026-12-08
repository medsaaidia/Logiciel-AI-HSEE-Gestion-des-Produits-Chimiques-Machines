/*
 * Renders the real app shell + dashboard (data pre-injected by export-snapshot.sh)
 * into ONE self-contained HTML file: all CSS inlined, zero network requests.
 * Output: exports/LEONI-HSEE-Dashboard-WTNSB.html
 */
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';
import { Shell } from '@/components/shell';
import Dashboard from '../src/app/(app)/dashboard/DashboardClient.snapshot';

const ROOT = process.cwd();

function inlineCss(): string {
  const dir = path.join(ROOT, '.next/static/css');
  if (!fs.existsSync(dir)) throw new Error('.next/static/css missing — run `npm run build` first');
  return fs
    .readdirSync(dir)
    .filter(f => f.endsWith('.css'))
    .map(f => fs.readFileSync(path.join(dir, f), 'utf8'))
    .join('\n');
}

function adminUser(): any {
  const db = new Database(path.join(ROOT, 'data/hsee.db'), { readonly: true });
  const user = db
    .prepare(
      `SELECT id, name, email, role, department, phone, active, created_at, updated_at
       FROM users WHERE role = 'admin' AND active = 1 ORDER BY id LIMIT 1`
    )
    .get();
  db.close();
  return user;
}

function main() {
  const user = adminUser();
  if (!user) throw new Error('no active admin user in data/hsee.db');

  const appHtml = renderToString(h(Shell as any, { user } as any, h(Dashboard as any)));

  const generated = new Date().toISOString().replace('T', ' ').slice(0, 16);
  const html = `<!DOCTYPE html>
<!-- LEONI HSEE Chemical Management Platform — static snapshot (single file, no server needed).
     Generated ${generated} UTC from the live app (site WTNSB). Data embedded at render time. -->
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>LEONI HSEE Platform — Dashboard (WTNSB)</title>
<meta name="description" content="HSEE Chemical Management Platform — dashboard snapshot for LEONI WTNSB" />
<style>
${inlineCss()}
</style>
<style>
/* snapshot-only tweaks */
html { -webkit-text-size-adjust: 100%; }
body { margin: 0; background: #f1f5f9; }
a { text-decoration: none; color: inherit; }
</style>
</head>
<body>
${appHtml}
</body>
</html>
`;

  const outDir = path.join(ROOT, 'exports');
  fs.mkdirSync(outDir, { recursive: true });
  const out = path.join(outDir, 'LEONI-HSEE-Dashboard-WTNSB.html');
  fs.writeFileSync(out, html, 'utf8');

  const size = fs.statSync(out).size;
  const okOverview = html.includes('HSEE overview');
  const okKpi = html.includes('Chemicals');
  console.log(`WROTE ${out} (${size} bytes) overview=${okOverview} kpi=${okKpi}`);
  if (!okOverview || !okKpi || size < 60000) throw new Error('snapshot sanity check failed');
}

main();
