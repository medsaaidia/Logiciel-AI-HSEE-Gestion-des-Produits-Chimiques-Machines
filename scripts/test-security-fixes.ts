/*
 * Offline security & bug-fix regression suite (`npm run test:security`).
 *
 * Covers the fixes introduced on branch `fix/security-audit-improvements`:
 *   1. CSV formula neutralization (`csvEscape`)
 *   2. Mail transport scheme validation, RFC 2047 headers & CRLF stripping
 *   3. Fail-closed `isCountryScope()` and scoped `auditScope()`
 *   4. Session cookie policy (`SameSite=Lax` default, opt-in `HSEE_ALLOW_URL_SID=1`)
 *   5. ExcelJS reader rejects legacy OLE2 `.xls` and accepts `.xlsx`
 *   6. `translation_memory` accepts same `source_hash` across distinct `target_lang`
 *   7. Source-level guardrails (no SheetJS, no login bundle passwords, no `?token=`, nosniff, etc.)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

import { csvEscape } from '../src/lib/utils';
import { emlDocument, smtpConfigured } from '../src/lib/mail';
import { auditScope, isCountryScope } from '../src/lib/scope';
import { sessionClearCookie, sessionSetCookie, urlSidEnabled } from '../src/lib/auth';
import { isOleXls, isXlsxZip, loadXlsxWorkbook } from '../src/lib/xlsx-reader';

const ROOT = path.resolve(__dirname, '..');
let pass = 0;
let fail = 0;

async function check(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    pass++;
    console.log(`  PASS  ${name}`);
  } catch (e: any) {
    fail++;
    console.log(`  FAIL  ${name}: ${e?.message ?? e}`);
  }
}

const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

async function main() {
  console.log('\n── Security & regression checks ──');

  await check('csvEscape neutralizes formula injection prefixes', () => {
    assert.equal(csvEscape('=SUM(A1:A2)'), "'=SUM(A1:A2)");
    assert.equal(csvEscape('+1+1'), "'+1+1");
    assert.equal(csvEscape('-2+3'), "'-2+3");
    assert.equal(csvEscape('@cmd'), "'@cmd");
    assert.equal(csvEscape('\t=1'), "'\t=1");
    assert.equal(csvEscape('\r=1'), '"\'\r=1"');
    assert.equal(csvEscape(-42.5), '-42.5');
    assert.equal(csvEscape('-42.5'), '-42.5');
    assert.equal(csvEscape('123'), '123');
    assert.equal(csvEscape('acétone, pur'), '"acétone, pur"');
  });

  await check('smtpConfigured accepts only smtp:// and smtps://', () => {
    const prev = process.env.HSEE_SMTP_URL;
    try {
      for (const [val, expect] of [
        ['smtp://user:pass@smtp.example.com:587', true],
        ['smtps://user:pass@smtp.example.com:465', true],
        ['file:///etc/passwd', false],
        ['http://localhost:8080', false],
        ['ftp://example.com', false],
        ['', false],
      ] as [string, boolean][]) {
        process.env.HSEE_SMTP_URL = val;
        assert.equal(smtpConfigured(), expect, `HSEE_SMTP_URL=${val}`);
      }
    } finally {
      if (prev === undefined) delete process.env.HSEE_SMTP_URL;
      else process.env.HSEE_SMTP_URL = prev;
    }
  });

  await check('emlDocument RFC 2047 encodes only display names and strips CRLF', () => {
    const prevFrom = process.env.HSEE_MAIL_FROM;
    try {
      process.env.HSEE_MAIL_FROM = 'HSEE Plateforme\r\nBcc: evil@x <alerts@example.invalid>';
      const eml = emlDocument({
        id: 1, dedupe: null, alert_key: null, kind: 'test', site: 'WTNSB', severity: 'high',
        recipient_role: 'hsee_manager', to_addr: 'user@example.invalid\r\nCc: x@y', to_name: 'Rania Khelifi',
        subject: 'Alerte\r\nInjected: yes', body: 'Hello', html: null, status: 'queued',
        attempts: 0, error: null, transport: 'outbox', created_at: '2026-12-23 10:00:00', sent_at: null,
      });
      const headers = eml.split('\r\n\r\n')[0];
      assert.match(headers, /^From: =\?UTF-8\?B\?[^?]+\?= <alerts@example\.invalid>$/m);
      assert.match(headers, /^To: =\?UTF-8\?B\?[^?]+\?= <user@example\.invalid Cc: x@y>$/m);
      assert.doesNotMatch(headers, /^Injected:/m);
      assert.doesNotMatch(headers, /^Bcc:/m);
      assert.doesNotMatch(headers, /^Cc:/m);
    } finally {
      if (prevFrom === undefined) delete process.env.HSEE_MAIL_FROM;
      else process.env.HSEE_MAIL_FROM = prevFrom;
    }
  });

  await check('isCountryScope fails closed on null, undefined, and non-country roles', () => {
    assert.equal(isCountryScope(null), false);
    assert.equal(isCountryScope(undefined), false);
    assert.equal(isCountryScope({ role: 'hsee_manager', site_code: null } as any), false);
    assert.equal(isCountryScope({ role: 'operator', site_code: '' } as any), false);
    assert.equal(isCountryScope({ role: 'admin', site_code: null } as any), true);
    assert.equal(isCountryScope({ role: 'country_manager', site_code: null } as any), true);
    assert.equal(isCountryScope({ role: 'admin', site_code: 'WTNSB' } as any), false);
  });

  await check('auditScope scopes plant users across chemical/machine/sds and blocks supplier', () => {
    const scope = auditScope({ id: 7, role: 'hsee_manager', site_code: 'WTNSB', name: 'Rania' } as any);
    assert.doesNotMatch(scope.sql, /user_name\s*=/i);
    assert.match(scope.sql, /machine/i);
    assert.match(scope.sql, /sds/i);
    assert.match(scope.sql, /supplier/i);
    assert.ok(scope.params.includes('WTNSB'));
  });

  await check('session cookies default to SameSite=Lax and gate SameSite=None behind HSEE_ALLOW_URL_SID=1', () => {
    const prevSid = process.env.HSEE_ALLOW_URL_SID;
    const prevSec = process.env.HSEE_COOKIE_SECURE;
    try {
      delete process.env.HSEE_ALLOW_URL_SID;
      delete process.env.HSEE_COOKIE_SECURE;
      assert.equal(urlSidEnabled(), false);
      const cHttp = sessionSetCookie('a'.repeat(64), new Request('http://localhost:3000/api/auth/login'));
      assert.match(cHttp, /SameSite=Lax/);
      assert.doesNotMatch(cHttp, /SameSite=None|Partitioned|;\s*Secure\b/);

      const cHttps = sessionSetCookie('a'.repeat(64), new Request('https://hsee.example.com/api/auth/login'));
      assert.match(cHttps, /SameSite=Lax/);
      assert.match(cHttps, /;\s*Secure\b/);

      process.env.HSEE_ALLOW_URL_SID = '1';
      assert.equal(urlSidEnabled(), true);
      const cIframe = sessionSetCookie('a'.repeat(64));
      assert.match(cIframe, /SameSite=None/);
      assert.match(cIframe, /Partitioned/);
      assert.match(cIframe, /;\s*Secure\b/);

      const clr = sessionClearCookie();
      assert.match(clr, /Max-Age=0/);
      assert.match(clr, /SameSite=None/);
    } finally {
      if (prevSid === undefined) delete process.env.HSEE_ALLOW_URL_SID;
      else process.env.HSEE_ALLOW_URL_SID = prevSid;
      if (prevSec === undefined) delete process.env.HSEE_COOKIE_SECURE;
      else process.env.HSEE_COOKIE_SECURE = prevSec;
    }
  });

  await check('xlsx-reader rejects legacy OLE2 .xls and accepts zip header check', async () => {
    const ole = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    assert.equal(isOleXls(ole), true);
    assert.equal(isXlsxZip(ole), false);
    await assert.rejects(() => loadXlsxWorkbook(ole), /Legacy \.xls/i);
    assert.equal(isXlsxZip(Buffer.from([0x50, 0x4b, 0x03, 0x04])), true);
  });

  await check('translation_memory schema allows duplicate source_hash across target_lang', () => {
    const db = new Database(':memory:');
    db.exec(`CREATE TABLE translation_memory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_hash TEXT NOT NULL,
      source_lang TEXT NOT NULL DEFAULT '',
      target_lang TEXT NOT NULL,
      source_text TEXT NOT NULL,
      target_text TEXT NOT NULL,
      engine TEXT NOT NULL DEFAULT 'glossary',
      reviewed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(source_hash, target_lang)
    )`);
    const ins = db.prepare(`INSERT INTO translation_memory (source_hash, target_lang, source_text, target_text) VALUES (?,?,?,?)
      ON CONFLICT(source_hash, target_lang) DO NOTHING`);
    ins.run('h1', 'fr', 'Wash hands', 'Se laver les mains');
    ins.run('h1', 'ar', 'Wash hands', 'اغسل اليدين');
    const count = (db.prepare('SELECT COUNT(*) n FROM translation_memory').get() as any).n;
    assert.equal(count, 2);
    db.close();
  });

  await check('source guardrails: no SheetJS, no bundle passwords, header-only token, nosniff, no audit spoofing', () => {
    const pkg = JSON.parse(read('package.json'));
    assert.equal(pkg.dependencies?.xlsx, undefined);
    assert.equal(pkg.devDependencies?.xlsx, undefined);
    assert.doesNotMatch(read('next.config.mjs'), /'xlsx'|"xlsx"/);
    assert.match(read('next.config.mjs'), /X-Content-Type-Options/);

    const login = read('src/app/login/page.tsx');
    assert.doesNotMatch(login, /Admin@2026!|Country@2026!|Hsee@2026!|Super@2026!|Oper@2026!/);
    assert.match(login, /NEXT_PUBLIC_HSEE_SHOW_DEMO/);
    assert.match(login, /NEXT_PUBLIC_HSEE_ALLOW_URL_SID/);

    const alertRun = read('src/app/api/alerts/run/route.ts');
    assert.doesNotMatch(alertRun, /searchParams\.get\(['"]token['"]\)/);
    assert.match(alertRun, /createHash\(['"]sha256['"]\)/);
    assert.match(alertRun, /timingSafeEqual/);

    assert.match(read('src/app/api/sds/[id]/route.ts'), /X-Content-Type-Options/);
    assert.match(read('src/app/api/machines/[id]/documents/[docId]/route.ts'), /X-Content-Type-Options/);
    assert.match(read('src/lib/machines-db.ts'), /sniffDocumentMime/);
    assert.match(read('src/app/api/machines/attachments/route.ts'), /isOwner/);

    for (const rel of ['src/app/api/chemicals/route.ts', 'src/app/api/locations/route.ts', 'src/app/api/suppliers/route.ts']) {
      assert.doesNotMatch(read(rel), /created_by_id/, rel);
    }

    assert.match(read('src/lib/db.ts'), /UNIQUE\(source_hash, target_lang\)/);
    assert.match(read('src/app/api/chemicals/[id]/translate/route.ts'), /ON CONFLICT\(source_hash, target_lang\)/);

    const seedDrive = read('scripts/seed-drive.ts');
    assert.doesNotMatch(seedDrive, /saaa?idia|aloui2|Leoni@2026!/i);
    const readme = read('README.md');
    assert.doesNotMatch(readme, /saaa?idia|aloui2|Admin@2026!|Leoni@2026!/i);
  });

  console.log(`\n== ${pass} PASS / ${fail} FAIL ==`);
  if (fail > 0) process.exit(1);
  console.log('ALL PASS');
}

main().catch(e => {
  console.error(e);
  process.exit(1);
});
