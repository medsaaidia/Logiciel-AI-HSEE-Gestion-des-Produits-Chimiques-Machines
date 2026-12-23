/*
 * Alert notification layer.
 *
 * `collectAlerts()` (compliance.ts) is the single place where the platform decides that
 * something is wrong. This module turns those alerts into French e-mails and routes them:
 *
 *   • every alert            → HSEE country manager + the HSEE manager of the plant
 *   • stock / inventory ones → plus the responsible account(s) of the storage zone involved
 *     (a zone manager is not mailed about SDS or storage-compliance findings they cannot act on)
 *
 * State lives in `alert_state`: an alert that is still open is not mailed again until
 * `HSEE_ALERT_RECHECK_DAYS` (7 by default) have passed; resolving it closes the row, so a
 * recurring problem is announced once and re-announced on a rhythm instead of on every save.
 * The monthly stock-count reminder is generated here as well (period = 'YYYY-MM').
 */
import { all, get, run } from './db';
import { collectAlerts, type Alert } from './compliance';
import { flushOutbox, outboxStats, queueMail, smtpConfigured } from './mail';

export type StockKind = 'low_stock' | 'inventory_expired' | 'capacity_exceeded' | 'stock_review_due';
export interface NotifyAlert extends Alert {
  location_id?: number | null;
  chemical_id?: number | null;
  /** machine-readable facts, so the French mail is composed from data and not from the English UI title */
  data?: Record<string, any>;
}

/** Kinds the responsible of a zone must see (the rest is HSEE business). */
export const ZONE_KINDS = new Set(['low_stock', 'inventory_expired', 'capacity_exceeded', 'stock_review_due']);
const SEVERITY_FR: Record<string, string> = { critical: 'CRITIQUE', high: 'HAUTE', medium: 'MOYENNE' };

export function appBase(): string {
  return String(process.env.HSEE_APP_URL ?? 'http://localhost:3000').replace(/\/$/, '');
}

function recheckDays(): number {
  const n = Number(process.env.HSEE_ALERT_RECHECK_DAYS ?? 7);
  return Number.isFinite(n) && n > 0 ? n : 7;
}

/** Period key used by the monthly stock count. */
export function reviewPeriod(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Day of the month from which the count is considered late (24 by default). */
export function reviewDueDay(): number {
  const n = Number(process.env.HSEE_STOCK_REVIEW_DAY ?? 24);
  return Math.min(28, Math.max(1, Number.isFinite(n) ? n : 24));
}

export function reviewDueToday(d = new Date()): boolean {
  return d.getDate() >= reviewDueDay();
}

/* ------------------------------------------------------------------- alert sources */

/** Products stored above their declared maximum quantity. */
export function capacityAlerts(site?: string | null): NotifyAlert[] {
  const rows = all<any>(
    `SELECT c.id, c.ref, c.name_en, c.name_fr, COALESCE(l.site_code, c.site_code) AS site_code,
            c.quantity, c.capacity, c.unit, c.location_id, l.code AS loc_code
     FROM chemicals c LEFT JOIN locations l ON l.id = c.location_id
     WHERE c.capacity > 0 AND c.quantity > c.capacity AND c.status = 'active'
       ${site ? 'AND COALESCE(l.site_code, c.site_code) = ?' : ''}
     ORDER BY (c.quantity / NULLIF(c.capacity,0)) DESC`, ...(site ? [site] : []));
  const out: NotifyAlert[] = rows.map(r => ({
    kind: 'capacity_exceeded' as const, severity: (r.quantity / r.capacity >= 1.25 ? 'critical' : 'high') as Alert['severity'],
    title: `Over stock limit — ${r.name_en}`, detail: `${r.quantity} ${r.unit} stored, max ${r.capacity} ${r.unit} (${r.loc_code ?? '—'}).`,
    href: `/chemicals/${r.id}`, site: r.site_code, location_id: r.location_id, chemical_id: r.id,
    data: { chemical: r.name_fr || r.name_en, ref: r.ref, qty: r.quantity, max: r.capacity, unit: r.unit, location: r.loc_code },
  }));

  // the zone itself: `locations.capacity_units` is the maximum number of stock lines the
  // place may hold — the figure the responsible is expected to keep under control
  const zones = all<any>(
    `SELECT l.id, l.code, l.name, l.site_code, l.capacity_units, l.manager_user_id,
            (SELECT COUNT(*) FROM inventories i WHERE i.location_id = l.id AND i.status != 'waste') AS used
     FROM locations l
     WHERE l.status = 'active' AND l.capacity_units > 0
       AND (SELECT COUNT(*) FROM inventories i WHERE i.location_id = l.id AND i.status != 'waste') > l.capacity_units
       ${site ? 'AND l.site_code = ?' : ''}
     ORDER BY l.site_code, l.code`, ...(site ? [site] : []));
  for (const z of zones) {
    out.push({
      kind: 'capacity_exceeded',
      severity: (z.used / z.capacity_units >= 1.25 ? 'critical' : 'high') as Alert['severity'],
      title: `Zone over capacity — ${z.code}`,
      detail: `${z.used} stock lines stored, max ${z.capacity_units} slots.`,
      href: '/locations', site: z.site_code, location_id: z.id,
      data: { zone: true, location: `${z.code} — ${z.name}`, qty: z.used, max: z.capacity_units, unit: 'emplacements' },
    } as NotifyAlert);
  }
  return out;
}

/** Zones whose monthly count has not been recorded yet (once the day has come). */
export function reviewAlerts(site?: string | null, today = new Date()): NotifyAlert[] {
  if (!reviewDueToday(today)) return [];
  const period = reviewPeriod(today);
  const rows = all<any>(
    `SELECT l.id, l.code, l.name, l.site_code, l.manager_user_id, u.name AS manager_name, u.email AS manager_email,
            (SELECT COUNT(*) FROM inventories i WHERE i.location_id = l.id AND i.status != 'waste') AS items
     FROM locations l LEFT JOIN users u ON u.id = l.manager_user_id
     WHERE l.status = 'active' ${site ? 'AND l.site_code = ?' : ''}
       AND NOT EXISTS (SELECT 1 FROM stock_reviews r WHERE r.location_id = l.id AND r.period = ? AND r.status = 'done')
     ORDER BY l.site_code, l.code`, ...(site ? [site] : []), period);
  return rows.map(r => ({
    kind: 'stock_review_due' as const, severity: (r.manager_user_id ? 'high' : 'medium') as Alert['severity'],
    title: `Monthly stock count — ${r.code}`, detail: r.manager_user_id
      ? `${r.name} (${r.site_code}): ${r.items} lot(s) to confirm for ${period}.`
      : `${r.name} (${r.site_code}): no responsible account named for this zone.`,
    href: `/inventory?location=${r.id}`, site: r.site_code, location_id: r.id,
    data: { location: r.code, location_name: r.name, items: r.items, period, manager: r.manager_name ?? null },
  }));
}

/** Everything the platform considers worth mailing right now, for one plant or all. */
export function currentAlerts(site?: string | null, today = new Date()): NotifyAlert[] {
  const base = (collectAlerts(site ?? undefined) as NotifyAlert[]).map(a => {
    // attach the storage zone when the alert is about a stock row, so routing can find its manager
    const id = Number(a.data?.inventory_id ?? 0);
    if (!a.location_id && id) a.location_id = get<{ location_id: number }>('SELECT location_id FROM inventories WHERE id = ?', id)?.location_id ?? null;
    if (!a.location_id && a.kind === 'location') a.location_id = a.data?.location_id ?? null;
    return a;
  });
  return [...base, ...capacityAlerts(site), ...reviewAlerts(site, today)];
}

/* --------------------------------------------------------------------- recipients */

export interface Recipient { id: number; name: string; email: string; role: string; site_code: string | null }

export function recipientsFor(alert: NotifyAlert): Recipient[] {
  const site = alert.site || '';
  const out: Recipient[] = [];
  const push = (r: Recipient) => { if (r.email && !out.some(x => x.email.toLowerCase() === r.email.toLowerCase())) out.push(r); };

  // the country HSEE manager hears about everything. Administrators are deliberately NOT
  // in the default list — the safety mailbox must not become an IT inbox; add them through
  // HSEE_ALERT_CC if a plant really wants the copy.
  for (const r of all<Recipient>(`SELECT id, name, email, role, site_code FROM users
    WHERE active = 1 AND email != '' AND role = 'country_manager'`)) push(r);
  for (const r of all<Recipient>(`SELECT id, name, email, role, site_code FROM users
    WHERE active = 1 AND email != '' AND role = 'hsee_manager' AND (site_code = ? OR site_code IS NULL)`, site)) push(r);

  if (ZONE_KINDS.has(alert.kind)) {
    const zones = alert.location_id ? [alert.location_id] : null;
    for (const r of all<Recipient>(
      `SELECT u.id, u.name, u.email, u.role, u.site_code FROM users u
        JOIN locations l ON l.manager_user_id = u.id
       WHERE u.active = 1 AND u.email != '' AND u.role = 'store_manager'
         AND (? IS NULL OR l.id = ?) AND (? = '' OR l.site_code = ?)`,
      zones ? zones[0] : null, zones ? zones[0] : null, site, site)) push(r);
  }
  const cc = String(process.env.HSEE_ALERT_CC ?? '').split(/[,;]/).map(s => s.trim()).filter(Boolean);
  cc.forEach((email, i) => push({ id: 0, name: '', email, role: 'cc', site_code: null }));
  return out;
}

/* ------------------------------------------------------------------------ rendering */

const KIND_FR: Record<string, { label: string; sentence: (a: NotifyAlert) => string; action: string }> = {
  sds_expired: {
    label: 'FDS périmée', action: 'Télécharger la révision fournisseur et l’importer dans l’application.',
    sentence: a => `La fiche de données de sécurité du produit ${a.data?.chemical ?? ''} a expiré le ${a.data?.date ?? a.detail}.`,
  },
  sds_expiring: {
    label: 'FDS à renouveler', action: 'Demander la révision au fournisseur avant la date d’expiration.',
    sentence: a => `La FDS du produit ${a.data?.chemical ?? ''} arrive à échéance (${a.data?.date ?? a.detail}).`,
  },
  low_stock: {
    label: 'Stock bas', action: 'Réapprovisionner ou ajuster le seuil avec le magasin.',
    sentence: a => `${a.data?.chemical ?? ''} (${a.data?.ref ?? ''}) : ${a.data?.qty ?? ''} ${a.data?.unit ?? ''} disponibles pour un seuil de ${a.data?.min ?? ''} ${a.data?.unit ?? ''}${a.data?.location ? ` — zone ${a.data.location}` : ''}.`,
  },
  inventory_expired: {
    label: 'Lot périmé', action: 'Mettre le lot en quarantaine et le diriger vers l’élimination.',
    sentence: a => `Le lot ${a.data?.batch ?? ''} de ${a.data?.chemical ?? ''} est périmé depuis le ${a.data?.date ?? a.detail}.`,
  },
  capacity_exceeded: {
    label: 'Quantité max dépassée', action: 'Séparer le surplus vers un autre point de stockage conforme.',
    sentence: a => a.data?.zone
      ? `La zone ${a.data?.location} contient ${a.data?.qty} lignes de stock pour une capacité maximale déclarée de ${a.data?.max} emplacements — le surplus doit être redirigé.`
      : `${a.data?.chemical ?? ''} : ${a.data?.qty} ${a.data?.unit} stockés pour un maximum déclaré de ${a.data?.max} ${a.data?.unit}${a.data?.location ? ` (${a.data.location})` : ''}.`,
  },
  location: {
    label: 'Conformité du stockage', action: 'Traiter les points de contrôle en échec dans l’onglet conformité.',
    sentence: a => `Le point de stockage ${a.data?.location ?? ''} obtient un score de ${a.data?.score ?? ''} % : contrôles en échec à lever.`,
  },
  stock_review_due: {
    label: 'Comptage mensuel de stock', action: 'Saisir les quantités réelles et la capacité max de chaque produit de la zone, puis valider le comptage du mois.',
    sentence: a => `Zone ${a.data?.location ?? ''} (${a.data?.location_name ?? ''}) : le comptage de ${a.data?.period} (${a.data?.items ?? 0} lot(s)) n’est pas encore enregistré.${a.data?.manager ? '' : ' Aucun responsable de zone n’est nommé pour ce local.'}`,
  },
};

export function frSubject(a: NotifyAlert): string {
  const label = KIND_FR[a.kind]?.label ?? a.title;
  return `[HSEE ${a.site}]${a.severity === 'critical' ? ' ⚠' : ''} ${label}${a.data?.chemical ? ` — ${a.data.chemical}` : a.data?.location ? ` — ${a.data.location}` : ''}`;
}

export function frBody(a: NotifyAlert, recipient: Recipient): string {
  const k = KIND_FR[a.kind];
  const who = recipient.role === 'store_manager'
    ? 'Vous êtes responsable de cette zone de stockage : la mise à jour vous incombe.'
    : recipient.role === 'country_manager' ? 'Notification pays — toutes plantes.' : 'Notification HSEE de votre plante.';
  return [
    `Plateforme HSEE — LEONI Tunisia`,
    ``,
    `${k?.label ?? 'Alerte'} (${SEVERITY_FR[a.severity] ?? a.severity}) — plante ${a.site}`,
    ``,
    k ? k.sentence(a) : a.detail,
    ``,
    `Conduite à tenir : ${k?.action ?? 'Voir le détail dans l’application.'}`,
    ``,
    `Ouvrir dans l’application : ${appBase()}${a.href}`,
    ``,
    who,
    ``,
    `—`,
    `Message automatique de la plateforme HSEE (Santé, Sécurité, Environnement & Énergie).`,
    `Ne pas répondre ; répondre à l’alerte dans l’application.`,
  ].join('\n');
}

/* --------------------------------------------------------------------------- sweep */

export interface SweepResult {
  found: number; opened: number; resolved: number; notified: number; recipients: number;
  mailed: { sent: number; queued: number; failed: number; skipped: number; duplicate: number };
  recheckDays: number; reviewPeriod: string; reviewDue: boolean;
  /** notifications left for the next pass by HSEE_ALERT_MAX_PER_RUN */ throttled: number;
  /** active zones still missing the monthly count, and the day it becomes late */
  pendingZones: number; reviewDay: number;
}

export async function sweep(opts: { site?: string | null; force?: boolean; userId?: number | null } = {}): Promise<SweepResult> {
  const today = new Date();
  const alerts = currentAlerts(opts.site ?? null, today);
  const seenKeys = new Set<string>();
  const out: SweepResult = {
    found: alerts.length, opened: 0, resolved: 0, notified: 0, recipients: 0,
    mailed: { sent: 0, queued: 0, failed: 0, skipped: 0, duplicate: 0 },
    recheckDays: recheckDays(), reviewPeriod: reviewPeriod(today), reviewDue: reviewDueToday(today),
    pendingZones: 0, reviewDay: reviewDueDay(), throttled: 0,
  };
  // One pass must never melt a mail relay: the first sweep of a live database can hold
  // hundreds of notifications. The remainder is announced by the next page load or the
  // next scheduled run, because `alert_state.last_sent_at` only moves when something was sent.
  const cap = Math.max(1, Number(process.env.HSEE_ALERT_MAX_PER_RUN ?? 60));
  let budget = cap;

  for (const a of alerts) {
    const key = alertKey(a);
    seenKeys.add(key);
    const prev = get<any>(`SELECT * FROM alert_state WHERE key = ?`, key);
    if (!opts.force && prev?.status === 'open' && prev.last_sent_at
      && daysSince(prev.last_sent_at) < recheckDays()) continue;

    if (!prev) {
      run(`INSERT INTO alert_state (key,kind,site,entity_type,entity_id,severity,title,detail,status)
           VALUES (?,?,?,?,?,?,?,?,'open')`,
        key, a.kind, a.site, a.chemical_id ? 'chemical' : a.location_id ? 'location' : null,
        a.chemical_id ?? a.location_id ?? null, a.severity, a.title, a.detail);
      out.opened++;
    } else if (prev.status === 'resolved') {
      run(`UPDATE alert_state SET status='open', first_seen=datetime('now'), resolved_at=NULL,
             title=?, detail=?, severity=? WHERE key = ?`, a.title, a.detail, a.severity, key);
      out.opened++;
    }

    if (budget <= 0) { out.throttled++; continue; }
    const sent = await notify(a, opts.userId);
    budget -= sent.to.length;
    if (sent.duplicate) { out.mailed.duplicate++; continue; }
    out.notified++;
    out.recipients += sent.to.length;
    const buckets = out.mailed as unknown as Record<string, number>;
    for (const st of sent.statuses) buckets[st] = (buckets[st] ?? 0) + 1;
    run(`UPDATE alert_state SET last_sent_at = datetime('now'), sent_count = sent_count + 1 WHERE key = ?`, key);
  }

  // alerts that disappeared are closed, so they can fire again later if they come back
  for (const stale of all<{ key: string }>(`SELECT key FROM alert_state WHERE status = 'open' ${opts.site ? 'AND site = ?' : ''}`, ...(opts.site ? [opts.site] : []))) {
    if (seenKeys.has(stale.key)) continue;
    run(`UPDATE alert_state SET status='resolved', resolved_at=datetime('now') WHERE key = ?`, stale.key);
    out.resolved++;
  }
  out.pendingZones = alerts.filter(a => a.kind === 'stock_review_due').length;
  const flush = smtpConfigured() ? await flushOutbox(60, opts.site ?? null) : { sent: 0, failed: 0, skipped: 0 };
  out.mailed.sent += flush.sent; out.mailed.failed += flush.failed; out.mailed.skipped += flush.skipped;
  return out;
}

function alertKey(a: NotifyAlert): string {
  if (a.kind === 'stock_review_due') return `stock_review_due:${a.location_id ?? a.site}:${a.data?.period}`;
  const ent = a.chemical_id ? `c${a.chemical_id}` : a.location_id ? `l${a.location_id}` : a.site;
  return `${a.kind}:${ent}`;
}

function daysSince(iso: string): number {
  const t = Date.parse(String(iso).replace(' ', 'T') + (/[z+]/i.test(iso) ? '' : 'Z'));
  return Number.isFinite(t) ? (Date.now() - t) / 86400_000 : Infinity;
}

/** Mail one alert to its routed recipients (deduped while the alert stays open). */
export async function notify(a: NotifyAlert, skipUserId?: number | null) {
  // the author of the save is not mailed about what they just did — they already know
  const people = recipientsFor(a).filter(p => !skipUserId || p.id !== skipUserId);
  const key = alertKey(a);
  const statuses: string[] = [];
  for (const p of people) {
    const res = await queueMail({
      to: p.email, toName: p.name || undefined, role: p.role,
      subject: frSubject(a), text: frBody(a, p),
      kind: a.kind, site: a.site, severity: a.severity, alertKey: key,
      dedupe: `${key}:${new Date().toISOString().slice(0, 10)}`,
    });
    statuses.push(res.status as any);
  }
  return { to: people, statuses, duplicate: people.length > 0 && statuses.every(s => s === 'duplicate') };
}

/**
 * Called after a write that can create or clear an alert (stock entry, adjustment, product
 * create/edit, SDS upload). It never throws: a mail problem must not roll back the save.
 */
export async function onWrite(opts: { site?: string | null; userId?: number | null } = {}): Promise<SweepResult | null> {
  try {
    return await sweep({ site: opts.site ?? null, userId: opts.userId ?? null });
  } catch (e) {
    console.error('[alerts] onWrite skipped:', e);
    return null;
  }
}

/** Open alert rows with their last notification, for the /alerts screen. */
export function alertState(site?: string | null) {
  // `alert_state` is the dedupe ledger itself: one row per alert key, with the day it was
  // first seen, how often it was announced and when it was last re-checked.
  return all<any>(`SELECT s.* FROM alert_state s
     ${site ? 'WHERE s.site = ?' : ''}
     ORDER BY CASE s.status WHEN 'open' THEN 0 ELSE 1 END, s.first_seen DESC LIMIT 200`,
    ...(site ? [site] : []));
}

export { outboxStats };
