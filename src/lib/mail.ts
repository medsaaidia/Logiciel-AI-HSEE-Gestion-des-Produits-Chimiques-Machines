/*
 * Mail transport for HSEE alerts.
 *
 * Two modes, chosen at run time (never at build time), because the platform runs on a
 * plant laptop that may or may not have a relay reachable:
 *
 *  • `HSEE_SMTP_URL` set (e.g. `smtps://hsee.smtp:port`) → nodemailer sends the message.
 *    nodemailer is an optional dependency: if it is not installed the message stays in the
 *    outbox with `transport = 'nodemailer absent'` instead of breaking the save that
 *    triggered the alert.
 *  • nothing configured → the message is written to `mail_outbox` as `queued`, visible on
 *    /alerts, downloadable as a ready-to-send `.eml`, and can be marked as sent by hand.
 *
 * Nothing in this module ever throws at the caller: an alert that cannot be mailed must not
 * roll back the stock entry that produced it.
 */
import { all, get, run } from './db';

export interface MailInput {
  to: string;
  toName?: string;
  subject: string;
  text: string;
  html?: string;
  kind?: string;
  site?: string;
  severity?: string;
  role?: string;
  alertKey?: string;
  /** one logical mail per (alert, recipient) until the alert is resolved */
  dedupe?: string;
}

export interface OutboxRow {
  id: number; dedupe: string | null; alert_key: string | null; kind: string | null; site: string | null;
  severity: string | null; recipient_role: string | null; to_addr: string; to_name: string | null;
  subject: string; body: string; html: string | null; status: string; attempts: number;
  error: string | null; transport: string | null; created_at: string; sent_at: string | null;
}

export function smtpUrl(): string {
  return String(process.env.HSEE_SMTP_URL ?? '').trim();
}

export function mailFrom(): string {
  return String(process.env.HSEE_MAIL_FROM ?? 'HSEE Plateforme <hsee-alertes@leoni.tn>').trim();
}

export function smtpConfigured(): boolean {
  return /^smtps?:\/\//i.test(smtpUrl());
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function htmlify(text: string): string {
  return `<div style="font:14px/1.55 -apple-system,Segoe UI,Roboto,sans-serif;color:#0f172a">`
    + text.split('\n').map(l => (l.trim() ? `<p style="margin:0 0 8px">${esc(l)}</p>` : '<p style="margin:0 0 8px">&nbsp;</p>')).join('')
    + `</div>`;
}

/** Store one message in the outbox, then try to send it when a relay is configured. */
export async function queueMail(input: MailInput): Promise<{ id: number; status: string; duplicate?: boolean }> {
  const dedupe = input.dedupe ? `${input.dedupe}::${input.to.toLowerCase()}` : null;
  if (dedupe) {
    const seen = get<{ id: number }>('SELECT id FROM mail_outbox WHERE dedupe = ?', dedupe);
    if (seen) return { id: seen.id, status: 'duplicate', duplicate: true };
  }
  const html = input.html ?? htmlify(input.text);
  const res = run(
    `INSERT INTO mail_outbox (dedupe,alert_key,kind,site,severity,recipient_role,to_addr,to_name,subject,body,html,status,transport)
     VALUES (?,?,?,?,?,?,?,?,?,?,?, 'queued', ?)`,
    dedupe, input.alertKey ?? null, input.kind ?? null, input.site ?? null, input.severity ?? null,
    input.role ?? null, input.to.toLowerCase(), input.toName ?? null, input.subject, input.text, html,
    smtpConfigured() ? 'smtp' : 'outbox'
  );
  const id = res.lastInsertRowid as number;
  if (smtpConfigured()) await deliver(id);
  const row = get<{ status: string }>('SELECT status FROM mail_outbox WHERE id = ?', id);
  return { id, status: row?.status ?? 'queued' };
}

/** Hand one stored message to nodemailer; record the outcome on the row. */
export async function deliver(id: number): Promise<boolean> {
  const row = get<OutboxRow>('SELECT * FROM mail_outbox WHERE id = ?', id);
  if (!row) return false;
  if (!smtpConfigured()) {
    run(`UPDATE mail_outbox SET status = 'skipped', transport = 'outbox (HSEE_SMTP_URL non configuré)', attempts = attempts + 1 WHERE id = ?`, id);
    return false;
  }
  run('UPDATE mail_outbox SET attempts = attempts + 1 WHERE id = ?', id);
  try {
    // Optional dependency: installed only where mail must actually leave the machine.
    // webpackIgnore: nodemailer is optional — a build with `npm install --omit=optional`
    // must still succeed; a missing module then shows up as a mail in status 'failed'
    // (caught below), never as a crash in the request path.
    const nodemailer: any = await import(/* webpackIgnore: true */ 'nodemailer' as any);
    const factory = nodemailer.createTransport ?? nodemailer.default?.createTransport;
    if (typeof factory !== 'function') throw new Error('nodemailer sans createTransport');
    const transport = factory(smtpUrl());
    await transport.sendMail({
      from: formatAddressHeader(mailFrom()),
      to: row.to_name ? `${stripHeader(row.to_name).replace(/"/g, "'")} <${stripHeader(row.to_addr)}>` : stripHeader(row.to_addr),
      subject: stripHeader(row.subject),
      text: row.body,
      html: row.html ?? undefined,
    });
    run(`UPDATE mail_outbox SET status = 'sent', sent_at = datetime('now'), error = NULL, transport = 'smtp' WHERE id = ?`, id);
    return true;
  } catch (e: any) {
    const msg = String(e?.message ?? e).slice(0, 300);
    run(`UPDATE mail_outbox SET status = 'failed', error = ?, transport = 'smtp' WHERE id = ?`, msg, id);
    return false;
  }
}

/** Retry everything still queued/failed (optionally scoped to one plant). */
export async function flushOutbox(limit = 40, site?: string | null): Promise<{ sent: number; failed: number; skipped: number }> {
  const rows = all<{ id: number; status: string }>(
    `SELECT id, status FROM mail_outbox WHERE status IN ('queued','failed')${site ? ' AND site = ?' : ''} ORDER BY id LIMIT ?`,
    ...(site ? [site] : []),
    limit
  );
  let sent = 0, failed = 0, skipped = 0;
  for (const r of rows) {
    if (!smtpConfigured()) { skipped++; continue; }
    if (await deliver(r.id)) sent++; else failed++;
  }
  return { sent, failed, skipped };
}

export function markSent(id: number, by?: string): boolean {
  const note = by ? `outbox (marqué envoyé par ${stripHeader(by)})` : null;
  const res = run(
    `UPDATE mail_outbox SET status = 'sent', sent_at = datetime('now'), transport = COALESCE(?, transport, 'outbox'), error = NULL WHERE id = ?`,
    note, id
  );
  return res.changes > 0;
}

export function outboxStats(site?: string | null): { queued: number; sent: number; failed: number; total: number } {
  const row = get<any>(
    `SELECT SUM(status='queued') queued, SUM(status='sent') sent, SUM(status='failed') failed, COUNT(*) total
     FROM mail_outbox ${site ? 'WHERE site = ?' : ''}`, ...(site ? [site] : [])
  );
  return { queued: row?.queued ?? 0, sent: row?.sent ?? 0, failed: row?.failed ?? 0, total: row?.total ?? 0 };
}

/** One stored message, for the download / resend endpoints. */
export function getMail(id: number): OutboxRow | undefined {
  return get<OutboxRow>('SELECT * FROM mail_outbox WHERE id = ?', id);
}

/** Recent traffic, newest first — the /alerts table. */
export function listMail(opts: { status?: string | null; site?: string | null; limit?: number } = {}): OutboxRow[] {
  const where: string[] = []; const args: any[] = [];
  if (opts.status) { where.push('status = ?'); args.push(opts.status); }
  if (opts.site) { where.push('site = ?'); args.push(opts.site); }
  return all<OutboxRow>(`SELECT * FROM mail_outbox ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY id DESC LIMIT ?`, ...args, Math.min(200, Math.max(1, opts.limit ?? 60)));
}

const stripHeader = (s: string) => String(s ?? '').replace(/[\r\n]+/g, ' ').trim();
const b64header = (s: string) => `=?UTF-8?B?${Buffer.from(stripHeader(s), 'utf8').toString('base64')}?=`;
const b64body = (s: string) => (Buffer.from(s, 'utf8').toString('base64').match(/.{1,76}/g) ?? []).join('\r\n');

function formatAddressHeader(raw: string): string {
  const clean = stripHeader(raw);
  const m = clean.match(/^(.*?)\s*<([^<>]+)>$/);
  if (!m) return clean;
  const display = m[1].replace(/^"|"$/g, '').trim();
  const addr = stripHeader(m[2]);
  return display ? `${b64header(display)} <${addr}>` : `<${addr}>`;
}

/** RFC 822 document — opens in Outlook/Thunderbird as a real, sendable message. */
export function emlDocument(row: OutboxRow): string {
  const addr = stripHeader(row.to_addr);
  const to = row.to_name ? `${b64header(row.to_name)} <${addr}>` : addr;
  return [
    `From: ${formatAddressHeader(mailFrom())}`,
    `To: ${to}`,
    `Subject: ${b64header(row.subject)}`,
    `Date: ${new Date(row.created_at.replace(' ', 'T') + 'Z').toUTCString()}`,
    'MIME-Version: 1.0',
    'Content-Type: multipart/alternative; boundary="hsee"',
    '',
    '--hsee',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    b64body(row.body),
    '',
    '--hsee',
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    b64body(row.html ?? htmlify(row.body)),
    '',
    '--hsee--',
    '',
  ].join('\r\n');
}
