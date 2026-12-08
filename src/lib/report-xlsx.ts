/**
 * Rapport Excel téléchargeable — `GET /api/reports/export`.
 *
 * Le gabarit suit la grammaire du classeur de collecte fourni par le client
 * (`WTNSB_Luxshare green chemical data collection.xlsx`, V2) : une feuille de garde d'identification,
 * puis une feuille par thème (inventaire, composition, GHS, utilisation et maîtrise, …), l'identité du
 * produit répétée en tête de chaque ligne enfant avec **fusion des cellules parentes**, des largeurs
 * calculées, un volet figé et un filtre automatique — et en annexe les listes de référence.
 *
 * Ce que le rapport ajoute pour être exploitable sans mise en forme manuelle :
 *   * un en-tête de titre par feuille (plante, périmètre, horodatage) — une impression se relit seule ;
 *   * les colonnes calculées par la plateforme (score de conformité, échéance FDS, seuils, consommation
 *     12 mois) avec le **même code** que l'interface : `compliance.ts`, `utils.ts`, `compat.ts` sont les
 *     seules sources, rien n'est recalculé ici ;
 *   * une mise en forme conditionnelle sur les seuils et les échéances, pour qu'un classeur ouvert
 *     cinq secondes signale déjà ce qui cloche ;
 *   * la source normative de chaque jeu de données, exigence du dossier de sécurité : une valeur sans
 *     référentiel ne prouve rien.
 *
 * Lecture seule : aucune écriture en base, aucune donnée inventée — une colonne sans donnée disponible
 * est absente, pas remplie de « 0 ».
 */
import ExcelJS from 'exceljs';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { all, get, UPLOAD_DIR } from './db';
import { siteClause } from './scope';
import { DEFAULT_SITE, SITE_META } from './sites';
import { emergencyFor } from './site-settings';
import { chemicalCompliance, collectAlerts, latestSdsMap, locationCompliance } from './compliance';
import { GH_CLASSES, GROUP_LABELS, PPE_ITEMS, PICTOGRAMS, hStatementText, pStatementText } from './i18n';
import { SEVERITY_LABEL, incompatibleGroups } from './compat';
import { bytesLabel, daysUntil, formatQty, parseJson, sdsStatus } from './utils';

export const REPORT_VERSION = '2.0';

/* ─────────────────────────────────────────────────────── palette (gabarit client) */
const INK = 'FF1F2A37';
const MUTED = 'FF6B7280';
const BAND = 'FF2F4358';        // bandeau de titre
const HEAD = 'FF44546A';        // en-tête de colonnes — theme « dk2 » du classeur Luxshare
const ZEBRA = 'FFF5F7FA';
const OK = 'FFE2EFDA';
const OK_INK = 'FF375623';
const WARN = 'FFFFF2CC';
const WARN_INK = 'FF7F6000';
const BAD = 'FFFCE4D6';
const BAD_INK = 'FF843C0C';
const RULE = 'FFD1D5DB';
const MONO = 'Consolas';

const thin = { style: 'thin' as const, color: { argb: RULE } };
const BORDER = { top: thin, left: thin, bottom: thin, right: thin };

type Ctx = { site: string | null; user: { name?: string; email?: string; role?: string } };

/* ─────────────────────────────────────────────────────── aides de mise en forme */

/** Bandeau de titre : titre, sous-titre (périmètre + horodatage), puis ligne d'en-tête en row 3. */
function titleBlock(ws: ExcelJS.Worksheet, opts: { title: string; subtitle: string; note?: string; ncols: number }) {
  const { title, subtitle, ncols } = opts;
  ws.mergeCells(1, 1, 1, ncols);
  const t = ws.getCell(1, 1);
  t.value = title;
  t.font = { name: 'Calibri', size: 15, bold: true, color: { argb: 'FFFFFFFF' } };
  t.alignment = { vertical: 'middle', indent: 1 };
  ws.getRow(1).height = 27;
  for (let c = 1; c <= ncols; c++) ws.getCell(1, c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BAND } };

  ws.mergeCells(2, 1, 2, ncols);
  const s = ws.getCell(2, 1);
  s.value = subtitle;
  s.font = { name: 'Calibri', size: 9.5, color: { argb: 'FFE5E7EB' } };
  s.alignment = { vertical: 'middle', indent: 1 };
  ws.getRow(2).height = 16;
  for (let c = 1; c <= ncols; c++) ws.getCell(2, c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD } };

  ws.getRow(3).height = 34;
}

function headerRow(ws: ExcelJS.Worksheet, headers: string[]) {
  const row = ws.getRow(3);
  headers.forEach((h, i) => {
    const cell = row.getCell(i + 1);
    cell.value = h;
    cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = BORDER;
  });
}

type ColSpec = { head: string; width: number; numFmt?: string; align?: 'left' | 'center' | 'right'; wrap?: boolean; mono?: boolean };

function applyCols(ws: ExcelJS.Worksheet, spec: ColSpec[]) {
  spec.forEach((c, i) => {
    ws.getColumn(i + 1).width = c.width;
    const col = ws.getColumn(i + 1);
    col.alignment = { vertical: 'top', horizontal: c.align ?? 'left', wrapText: c.wrap ?? false };
    col.font = { name: c.mono ? MONO : 'Calibri', size: 9.5, color: { argb: INK } };
    if (c.numFmt) col.numFmt = c.numFmt;
  });
}

/** Zébrage léger + grille : un classeur de 90 lignes doit rester lisible ligne par ligne. */
function stripe(ws: ExcelJS.Worksheet, firstRow: number, lastRow: number, ncols: number) {
  for (let r = firstRow; r <= lastRow; r++) {
    const row = ws.getRow(r);
    row.height = 15;
    if ((r - firstRow) % 2 === 1) {
      for (let c = 1; c <= ncols; c++) row.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ZEBRA } };
    }
    for (let c = 1; c <= ncols; c++) row.getCell(c).border = { bottom: { style: 'hair', color: { argb: RULE } } };
  }
}

const STATUS_BG: Record<string, [string, string]> = {
  current: [OK, OK_INK], compliant: [OK, OK_INK], ok: [OK, OK_INK],
  expiring: [WARN, WARN_INK], warning: [WARN, WARN_INK], caution: [WARN, WARN_INK],
  expired: [BAD, BAD_INK], none: [BAD, BAD_INK], non_compliant: [BAD, BAD_INK], isolate: [BAD, BAD_INK], incompatible: [BAD, BAD_INK],
};

function paintStatus(cell: ExcelJS.Cell, key?: string | null) {
  const hit = key ? STATUS_BG[String(key)] : undefined;
  if (!hit) return;
  const [bg, ink] = hit;
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
  cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: ink } };
}

function finishSheet(ws: ExcelJS.Worksheet, opts: { ncols: number; lastRow: number; freezeX?: number; landscape?: boolean }) {
  const { ncols, lastRow } = opts;
  if (lastRow >= 3) ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: ncols } };
  const fx = Math.max(0, Math.min(opts.freezeX ?? 0, 25));
  ws.views = [{ state: 'frozen', xSplit: fx, ySplit: 3, topLeftCell: `${String.fromCharCode(66 + fx)}4`, showGridLines: true }];
  ws.pageSetup = {
    orientation: opts.landscape === false ? 'portrait' : 'landscape',
    fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9, // A4
    printTitlesRow: '1:3', margins: { left: 0.35, right: 0.35, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
    horizontalCentered: false,
  };
  ws.headerFooter = { oddFooter: '&L&&F · &A · &P/&N&R&HSEE LEONI Tunisie', oddHeader: '' };
}

/* ─────────────────────────────────────────────────────── collecte des données */

function collect(ctx: Ctx) {
  // le filtre vient du rôle (siteClause) ET du site demandé par l’utilisateur : un compte pays qui
  // choisit WTNMH ne doit pas recevoir le classeur des sept plantes
  const sc = siteClause(ctx.user as any, 'c.site_code');
  const extra = ctx.site ? ' AND c.site_code = ?' : '';
  const base = `${sc.sql}${extra}`;
  const W = base ? `WHERE 1=1 ${base}` : '';
  const params = [...sc.params, ...(ctx.site ? [ctx.site] : [])];
  const only = (cond: string) => (W ? `AND ${cond}` : `WHERE ${cond}`);

  const chemicals = all<any>(`SELECT c.*, s.name AS supplier_name, s.code AS supplier_code, s.country AS supplier_country,
        s.certification AS supplier_cert, s.rating AS supplier_rating, s.status AS supplier_status
      FROM chemicals c LEFT JOIN suppliers s ON s.id = c.supplier_id ${W} ORDER BY c.site_code, c.ref`, ...params);

  const ids = chemicals.map(c => c.id);
  const inList = ids.length ? ids.join(',') : '0';
  const lots = all<any>(`SELECT c.ref, c.name_en, c.name_fr, c.site_code, c.unit AS chem_unit, c.reactivity_group,
        i.*, l.name AS location_name, l.code AS location_code, l.building, l.zone, l.capacity_units, l.ventilation,
        l.fire_extinguisher, l.spill_kit, l.secondary_containment, l.temp_min, l.temp_max, l.responsible,
        l.manager_user_id, u.name AS manager_name
      FROM inventories i JOIN chemicals c ON c.id = i.chemical_id
      LEFT JOIN locations l ON l.id = i.location_id LEFT JOIN users u ON u.id = l.manager_user_id
      WHERE i.chemical_id IN (${inList}) ORDER BY c.site_code, c.ref, i.batch_no`);
  const ing = all<any>(`SELECT g.*, c.ref, c.name_en, c.name_fr, s.name AS supplier_name FROM ingredients g
      JOIN chemicals c ON c.id = g.chemical_id LEFT JOIN suppliers s ON s.id = c.supplier_id
      ${W} ${only(`g.chemical_id IN (${inList})`)} ORDER BY c.site_code, c.ref, g.sort, g.name`, ...params);
  const usage = all<any>(`SELECT c.id, c.ref, c.name_en, c.name_fr, c.ppe, c.first_aid, c.emergency, c.environmental,
        c.disposal_method, c.waste_code, c.waste_category, c.storage_notes, c.temp_min, c.temp_max, c.physical_state,
        c.appearance, c.odor, c.notes, c.site_code, c.supplier_id
      FROM chemicals c ${W} ORDER BY c.site_code, c.ref`, ...params);
  const moves = all<any>(`SELECT m.*, c.ref, c.name_en, c.name_fr, c.site_code, l.name AS location_name, i.batch_no
      FROM movements m JOIN chemicals c ON c.id = m.chemical_id
      LEFT JOIN locations l ON l.id = m.location_id LEFT JOIN inventories i ON i.id = m.inventory_id
      ${W}${only(`m.created_at >= date('now','-365 day')`).replace('AND', ' AND ')} ORDER BY m.created_at DESC, m.id DESC`, ...params);
  const yearly = all<any>(`SELECT chemical_id,
        SUM(CASE WHEN type = 'receive' THEN quantity ELSE 0 END) received,
        SUM(CASE WHEN type <> 'receive' THEN ABS(quantity) ELSE 0 END) consumed,
        COUNT(*) entries, MAX(created_at) last_move
      FROM movements WHERE created_at >= date('now','-365 day') AND chemical_id IN (${inList}) GROUP BY chemical_id`);
  const suppliers = all<any>(`SELECT s.*, (SELECT COUNT(*) FROM chemicals c WHERE c.supplier_id = s.id) AS chem_count
      FROM suppliers s ${ctx.site ? 'WHERE EXISTS (SELECT 1 FROM chemicals c WHERE c.supplier_id = s.id AND c.site_code = ?)' : ''}
      ORDER BY s.code`, ...(ctx.site ? [ctx.site] : []));
  const locations = all<any>(`SELECT l.*, (SELECT COUNT(*) FROM inventories i WHERE i.location_id = l.id AND i.status <> 'waste') AS lots,
        (SELECT COALESCE(SUM(i.quantity),0) FROM inventories i WHERE i.location_id = l.id AND i.status <> 'waste') AS qty,
        (SELECT COUNT(DISTINCT i.chemical_id) FROM inventories i WHERE i.location_id = l.id) AS products,
        (SELECT GROUP_CONCAT(DISTINCT c.reactivity_group) FROM inventories i JOIN chemicals c ON c.id = i.chemical_id
           WHERE i.location_id = l.id) AS groups, u.name AS manager_name
      FROM locations l LEFT JOIN users u ON u.id = l.manager_user_id
      ${ctx.site ? 'WHERE l.site_code = ?' : ''} ORDER BY l.site_code, l.code`,
    ...(ctx.site ? [ctx.site] : []));
  const docs = all<any>(`SELECT d.*, c.ref, c.name_en, c.name_fr, c.site_code FROM sds_documents d JOIN chemicals c ON c.id = d.chemical_id
      ${W} ${only(`d.chemical_id IN (${inList})`)} ORDER BY c.site_code, c.ref, d.issue_date DESC`, ...params);
  const users = all<any>(`SELECT id, name, email, role, site_code FROM users
      WHERE role IN ('hsee_manager','admin','country_manager','store_manager')
      ${ctx.site ? 'AND (site_code = ? OR site_code IS NULL)' : ''} ORDER BY role, name`, ...(ctx.site ? [ctx.site] : []));

  return { chemicals, lots, ing, usage, moves, yearly, suppliers, locations, docs, users };
}

/** hachage du classeur source : le rapport doit dire de quoi il part. */
function sourceStamp() {
  const dir = path.join(process.cwd(), 'data', 'source');
  try {
    const f = fs.readdirSync(dir).find(n => /\.xlsx$/i.test(n));
    if (!f) return null;
    const buf = fs.readFileSync(path.join(dir, f));
    return { name: f, bytes: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16), mtime: fs.statSync(path.join(dir, f)).mtime.toISOString().slice(0, 10) };
  } catch { return null; }
}

/* ─────────────────────────────────────────────────────── feuilles */

function sheetCover(ws: ExcelJS.Worksheet, ctx: Ctx, data: ReturnType<typeof collect>, index: { name: string; rows: number; what: string }[]): number {
  const site = ctx.site ?? 'Toutes les plantes';
  const meta = ctx.site ? SITE_META[ctx.site]?.label ?? ctx.site : 'Toutes les plantes LEONI Tunisie';
  const em = emergencyFor(ctx.site ?? DEFAULT_SITE);
  const src = sourceStamp();
  ws.columns = [{ width: 3 }, { width: 34 }, { width: 62 }, { width: 30 }, { width: 26 }, { width: 3 }];
  const NC = 6;

  ws.mergeCells(1, 1, 1, NC);
  const title = ws.getCell(1, 1);
  title.value = 'RAPPORT HSEE — PRODUITS CHIMIQUES, STOCKAGE ET CONFORMITÉ';
  title.font = { name: 'Calibri', size: 17, bold: true, color: { argb: 'FFFFFFFF' } };
  title.alignment = { vertical: 'middle', indent: 1 };
  for (let c = 1; c <= NC; c++) ws.getCell(1, c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BAND } };
  ws.getRow(1).height = 46;

  ws.mergeCells(2, 1, 2, NC);
  const sub = ws.getCell(2, 1);
  sub.value = `${meta} · généré le ${new Date().toLocaleString('fr-FR')} · gabarit classeur client V${REPORT_VERSION} · lecture seule`;
  sub.font = { name: 'Calibri', size: 10, color: { argb: 'FFE5E7EB' } };
  sub.alignment = { vertical: 'middle', indent: 1 };
  for (let c = 1; c <= NC; c++) ws.getCell(2, c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD } };
  ws.getRow(2).height = 20;

  let r = 4;
  const section = (label: string) => {
    ws.mergeCells(r, 2, r, NC - 1);
    const c0 = ws.getCell(r, 2);
    c0.value = label;
    c0.font = { name: 'Calibri', size: 11, bold: true, color: { argb: BAND } };
    c0.border = { bottom: { style: 'medium', color: { argb: HEAD } } };
    ws.getRow(r).height = 22;
    r++;
  };
  const pair = (k: string, v: string, note?: string) => {
    const a = ws.getCell(r, 2); a.value = k; a.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: MUTED } };
    const b = ws.getCell(r, 3); b.value = v; b.font = { name: 'Calibri', size: 10, color: { argb: INK } };
    b.alignment = { wrapText: true, vertical: 'top' };
    if (note) { const c3 = ws.getCell(r, 4); c3.value = note; c3.font = { name: 'Calibri', size: 9, italic: true, color: { argb: MUTED } }; }
    ws.getRow(r).height = 15.5;
    r++;
  };

  section('1 · Identification');
  pair('Plante', site === 'Toutes les plantes' ? 'Toutes les plantes' : site, SITE_META[site]?.note ?? '');
  pair('Libellé du site', String(meta));
  // l’adresse n’est pas une constante : elle vient du site sélectionné, sinon la feuille est
  // multi-plantes et chaque ligne porte déjà sa plante
  pair('Adresse', ctx.site
    ? (SITE_META[ctx.site]?.note ?? SITE_META[ctx.site]?.label ?? ctx.site)
    : 'par plante — la colonne « Plante » de chaque feuille indique le site concerné ; le classeur ne fixe aucune adresse unique');
  pair('Numéros d’urgence', ctx.site
    ? `astreinte ${em.hsee_number} · incendie ${em.fire_number} · protection civile ${em.civil_number} · infirmerie ${em.injury_number}`
    : 'par plante, rappelés avec les premiers secours de chaque produit en feuille 4 — un classeur multi-plantes ne peut pas afficher une seule série de numéros',
    'lus dans site_settings, jamais en dur');
  pair('Établi par', `${ctx.user.name ?? '—'} (${ctx.user.role ?? '—'})`);
  pair('Destinataires internes', data.users.slice(0, 4).map(u => `${u.name} — ${u.email}`).join(' · ') || '—');
  pair('Version du classeur', `V${REPORT_VERSION} — structure du fichier « ${src?.name ?? 'gabarit client'} »`);

  section('2 · Contenu du classeur');
  const head = ['Feuille', 'Ce qu’elle couvre', 'Lignes'];
  ws.getCell(r, 2).value = head[0]; ws.getCell(r, 3).value = head[1]; ws.getCell(r, 4).value = head[2];
  for (let c = 2; c <= 4; c++) {
    const cell = ws.getCell(r, c);
    cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD } };
    cell.alignment = { horizontal: c === 4 ? 'center' : 'left', vertical: 'middle' };
  }
  ws.getRow(r).height = 18;
  r++;
  for (const s of index) {
    const a = ws.getCell(r, 2); a.value = s.name; a.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: INK } };
    const b = ws.getCell(r, 3); b.value = s.what; b.font = { name: 'Calibri', size: 9.5, color: { argb: MUTED } }; b.alignment = { wrapText: true };
    const c0 = ws.getCell(r, 4); c0.value = s.rows; c0.alignment = { horizontal: 'center' };
    c0.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: s.rows ? INK : BAD_INK } };
    if (!s.rows) c0.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: WARN } };
    ws.getRow(r).height = 15.5;
    r++;
  }

  section('3 · Chiffres clefs');
  const products = data.chemicals.length;
  const active = data.chemicals.filter(c => c.status === 'active').length;
  const lots = data.lots.length;
  const waste = data.lots.filter(l => l.status === 'waste').length;
  const belowMin = data.lots.filter(l => l.status !== 'waste' && Number(l.quantity) <= Number(l.min_level || 0)).length;
  const soon = data.lots.filter(l => { const d = daysUntil(l.expiry_date); return d !== null && d <= 90 && l.status !== 'waste'; }).length;
  const sdsBad = data.chemicals.filter(c => ['expired', 'none'].includes(sdsStatus(latestSdsMap().get(c.id)?.expiry_date ?? null))).length;
  const alerts = collectAlerts(ctx.site ?? undefined);
  const scores = chemicalCompliance(data.chemicals, ctx.site ?? undefined);
  const avg = scores.length ? Math.round(scores.reduce((s, x) => s + x.score, 0) / scores.length) : 0;
  const zoneScores = locationCompliance(ctx.site ?? undefined);
  const zoneAvg = zoneScores.length ? Math.round(zoneScores.reduce((s, x) => s + x.score, 0) / zoneScores.length) : 0;
  const vol = new Map<string, number>();
  for (const l of data.lots) if (l.status !== 'waste') vol.set(l.unit || '—', (vol.get(l.unit || '—') ?? 0) + Number(l.quantity || 0));
  pair('Produits suivis', `${products} (${active} actifs)`, 'table chemicals, dérivée du classeur fournisseur');
  pair('Volume en stock', [...vol].map(([u, v]) => `${formatQty(v)} ${u}`).join(' · ') || '—', 'somme des lots hors déchet');
  pair('Lots / contenants', `${lots}${waste ? ` · ${waste} en déchet` : ''}`, 'table inventories');
  pair('Lots sous le seuil mini', String(belowMin), belowMin ? 'alerte low_stock déclenchée' : 'aucun');
  pair('Lots périment ou à moins de 90 jours', String(soon));
  pair('FDS absente ou périmée', `${sdsBad} produit(s)`, 'evidence: sds_documents, une pièce jointe par produit');
  pair('Score de conformité moyen', `produits ${avg}/100 · zones ${zoneAvg}/100`, 'calculé par compliance.ts, mêmes règles que l’écran');
  pair('Alertes ouvertes', String(alerts.length), alerts.length ? alerts.slice(0, 3).map(a => a.title ?? a.kind).join(' · ') : 'aucune');
  pair('Mouvements sur 12 mois', String(data.moves.length), 'grand livre, chaque écriture est dans une unité de travail');

  section('4 · Sources, référentiels et réserves');
  if (src) pair('Classeur source', `${src.name} · ${bytesLabel(src.bytes)} · sha256 ${src.sha256}… · relu le ${src.mtime}`);
  pair('Mentions de danger / conseils', 'Règlement (UE) N° 1272/2013 (CLP) — textes FR repris de src/lib/clp-phrases.ts, code + libellé');
  pair('Pictogrammes', 'SGA/CLP 0,1,2,3 — vecteurs régénérés depuis les SVG CEE-ONU (tools/ghs), tracé revérifié');
  pair('Symboles de sécurité', 'ISO 7010:2017 + amendements — outils tools/iso7010');
  pair('Numérotation UN / classes', 'Recommandations ONU relatives au transport des marchandises dangereuses, Rev. 22 (un_number, packing_group)');
  pair('Seuils et températures', 'Fiche fournisseur (classeur) + consignes du site ; rien n’est extrapolé');
  pair('FDS jointives', `${data.docs.length} document(s) dans data/uploads — un fichier par produit, jamais partagé`,
    'à remplacer par le PDF officiel du fournisseur dès réception');
  const warn = ws.getCell(r, 2);
  ws.mergeCells(r, 2, r, NC - 1);
  warn.value = 'Ce classeur est un outil de suivi interne. Il ne remplace pas la FDS du fournisseur : les quantités, '
    + 'échéances et EPI conseillés doivent y être confrontés avant toute décision de protection.';
  warn.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: BAD_INK } };
  warn.alignment = { wrapText: true, vertical: 'middle', indent: 1 };
  for (let c = 2; c <= NC - 1; c++) ws.getCell(r, c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BAD } };
  ws.getRow(r).height = 30;

  ws.views = [{ showGridLines: false }];
  ws.pageSetup = { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
  return r - 3;   // lignes écrites sur la couverture (la dernière bande est posée sans incrémenter r)
}

function sheetInventory(wb: ExcelJS.Workbook, ctx: Ctx, data: ReturnType<typeof collect>) {
  const spec: ColSpec[] = [
    { head: 'N°', width: 5, align: 'center' },
    { head: 'Plante\nSite', width: 8.5 },
    { head: 'Réf.\nID #', width: 11, mono: true },
    { head: 'Désignation\nChemical product name', width: 38, wrap: true },
    { head: 'CAS #', width: 13, mono: true },
    { head: 'N° ONU\nUN #', width: 9, mono: true },
    { head: 'Fabricant\nChemical manufacturer', width: 26, wrap: true },
    { head: 'Catégorie\nCategory', width: 22, wrap: true },
    { head: 'Forme\nPhysical state', width: 11 },
    { head: 'Qté actuelle\nCurrent qty', width: 12, numFmt: '#,##0.00', align: 'right' },
    { head: 'Unité\nUnit', width: 7.5, align: 'center' },
    { head: 'Seuil mini\nMin', width: 10, numFmt: '#,##0.00', align: 'right' },
    { head: 'Capacité max\nMax storage', width: 12, numFmt: '#,##0.00', align: 'right' },
    { head: 'Entrées 12 mois\nReceived', width: 13, numFmt: '#,##0.00', align: 'right' },
    { head: 'Sorties 12 mois\nConsumed', width: 13, numFmt: '#,##0.00', align: 'right' },
    { head: 'Lots', width: 6, align: 'center' },
    { head: 'Zones de stockage\nMain storage location', width: 24, wrap: true },
    { head: 'Dernier mouvement\nLast move', width: 12, align: 'center' },
    { head: 'Incompatibilités\nIncompatibility', width: 34, wrap: true },
    { head: 'Mention\nSignal word', width: 10, align: 'center' },
    { head: 'FDS', width: 11, align: 'center' },
    { head: 'Conformité\nScore', width: 10, align: 'center' },
    { head: 'Statut\nStatus', width: 10, align: 'center' },
  ];
  const ws = wb.addWorksheet('1. Inventaire', { properties: { tabColor: { argb: HEAD } } });
  applyCols(ws, spec);
  titleBlock(ws, {
    title: `1 · Inventaire des produits chimiques — ${ctx.site ?? 'toutes plantes'}`,
    subtitle: `${data.chemicals.length} produit(s) · quantités dérivées de la somme des lots · entrées/sorties sur les 12 derniers mois · tri par plante puis référence`,
    ncols: spec.length,
  });
  headerRow(ws, spec.map(c => c.head));

  const yearly = new Map(data.yearly.map(y => [y.chemical_id, y]));
  const perProduct = new Map<number, any[]>();
  for (const l of data.lots) { const a = perProduct.get(l.chemical_id) ?? []; a.push(l); perProduct.set(l.chemical_id, a); }
  const scores = new Map(chemicalCompliance(data.chemicals, ctx.site ?? undefined).map(s => [s.chemical.id, s]));
  const sds = latestSdsMap();

  let r = 4;
  data.chemicals.forEach((c, i) => {
    const lots = perProduct.get(c.id) ?? [];
    const y = yearly.get(c.id) ?? {};
    const zones = [...new Set(lots.map(l => l.location_name).filter(Boolean))];
    const SEV_FR: Record<string, string> = { compatible: 'compatible', caution: 'prudence', isolate: 'à isoler', incompatible: 'incompatible' };
    const incomp = incompatibleGroups(String(c.reactivity_group || '')).map(x => `${GROUP_LABELS[x.group]?.fr ?? x.group} (${SEV_FR[x.severity] ?? x.severity})`);
    const sc = scores.get(c.id);
    const values = [
      i + 1, c.site_code ?? '', c.ref ?? '', c.name_fr || c.name_en || '', c.cas_number || '—', c.un_number || '—',
      c.supplier_name || '—', GROUP_LABELS[c.reactivity_group]?.fr ?? c.reactivity_group ?? '—', c.physical_state || '—',
      Number(c.quantity || 0), c.unit || '—', Number(c.min_quantity || 0), Number(c.capacity || 0),
      Number(y.received || 0), Number(y.consumed || 0), lots.length, zones.join(', ') || '—',
      String(y.last_move ?? '').slice(0, 10) || '—', incomp.length ? incomp.join(' ; ') : '—', c.signal_word || '—',
      sdsStatus(sds.get(c.id)?.expiry_date ?? null), sc ? `${sc.score}/100` : '—', c.status || '',
    ];
    const row = ws.getRow(r);
    row.values = values;
    paintStatus(row.getCell(21), sdsStatus(sds.get(c.id)?.expiry_date ?? null));
    if (sc) paintStatus(row.getCell(22), sc.status);
    paintStatus(row.getCell(23), c.status === 'active' ? 'current' : 'expiring');
    const qty = Number(c.quantity || 0), min = Number(c.min_quantity || 0);
    if (min && qty <= min) { row.getCell(10).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BAD } }; row.getCell(10).font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: BAD_INK } }; }
    else if (Number(c.capacity || 0) && qty > Number(c.capacity)) { row.getCell(10).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: WARN } }; }
    ws.getRow(r).commit?.();
    r++;
  });
  stripe(ws, 4, r - 1, spec.length);
  finishSheet(ws, { ncols: spec.length, lastRow: r - 1, freezeX: 4 });
  return r - 4;
}

function sheetIngredients(wb: ExcelJS.Workbook, data: ReturnType<typeof collect>) {
  const spec: ColSpec[] = [
    { head: 'Réf.\nID #', width: 11, mono: true },
    { head: 'Désignation\nChemical product name', width: 34, wrap: true },
    { head: 'Fabricant\nManufacturer', width: 26, wrap: true },
    { head: 'Composant\nIngredient', width: 44, wrap: true },
    { head: 'CAS #', width: 15, mono: true },
    { head: '% min', width: 9, align: 'right', numFmt: '0.###' },
    { head: '% max', width: 9, align: 'right', numFmt: '0.###' },
    { head: 'Rejet restrictif\nRestricted', width: 14, align: 'center' },
  ];
  const ws = wb.addWorksheet('2. Composition', { properties: { tabColor: { argb: 'FF5B9BD5' } } });
  applyCols(ws, spec);
  titleBlock(ws, {
    title: '2 · Composition des préparations',
    subtitle: `${data.ing.length} ligne(s) de composition · un produit peut compter plusieurs composants : la cellule d’identification est fusionnée sur ses lignes, comme dans le classeur client · CAS n° tels que déclarés au classeur/FDS`,
    ncols: spec.length,
  });
  headerRow(ws, spec.map(c => c.head));
  const RESTRICTED = /^(1[0-4]|9[0-9]|8[0-9])$/; // n° CAS des phtalates listsés au tableau II — indicatif, non exhaustif
  let r = 4;
  let start = 4;
  let prevRef = '';
  const flush = (refFrom: number, refTo: number) => { if (refTo > refFrom) for (const col of [1, 2, 3]) ws.mergeCells(refFrom, col, refTo, col); };
  data.ing.forEach(g => {
    const ref = g.ref ?? '';
    if (prevRef && ref !== prevRef) { flush(start, r - 1); start = r; }
    prevRef = ref;
    const row = ws.getRow(r);
    row.values = [ref, g.name_fr || g.name_en || '', g.supplier_name || '—', g.name || '—', g.cas || '—',
      g.min_pct ?? '', g.max_pct ?? '', g.cas && RESTRICTED.test(String(g.cas).split('-')[1] ?? '') ? 'à vérifier' : '—'];
    row.getCell(4).font = { name: 'Calibri', size: 9.5, color: { argb: INK } };
    r++;
  });
  flush(start, r - 1);
  for (let c = start; c < r; c++) void c;
  stripe(ws, 4, r - 1, spec.length);
  for (let i = 4; i < r; i++) ws.getRow(i).height = 14.6;
  finishSheet(ws, { ncols: spec.length, lastRow: r - 1, freezeX: 3 });
  return r - 4;
}

function sheetGhs(wb: ExcelJS.Workbook, data: ReturnType<typeof collect>) {
  const spec: ColSpec[] = [
    { head: 'Réf.\nID #', width: 11, mono: true },
    { head: 'Désignation\nChemical product name', width: 32, wrap: true },
    { head: 'Fabricant\nManufacturer', width: 22, wrap: true },
    { head: 'Classe / catégorie SGA\nGHS hazard class', width: 30, wrap: true },
    { head: 'Mention d’avertissement\nSignal word', width: 12, align: 'center' },
    { head: 'Codes H\nHazard codes', width: 15, mono: true, wrap: true },
    { head: 'Mentions de danger — texte réglementaire CLP\nHazard statements', width: 62, wrap: true },
    { head: 'Codes P\nPrecaution codes', width: 15, mono: true, wrap: true },
    { head: 'Conseils de prudence\nPrecautionary statements', width: 52, wrap: true },
    { head: 'Pictogrammes\nPictograms', width: 18, wrap: true },
    { head: 'NFPA 704\nH / F / R', width: 11, align: 'center', mono: true },
    { head: 'Groupe d’emballage\nPacking group', width: 10, align: 'center' },
    { head: 'Niveau de danger interne\nHSEE level', width: 11, align: 'center' },
  ];
  const ws = wb.addWorksheet('3. GHS & danger', { properties: { tabColor: { argb: 'FFC00000' } } });
  applyCols(ws, spec);
  const hCount = data.chemicals.reduce((s, c) => s + parseJson<string[]>(c.h_statements, []).length, 0);
  titleBlock(ws, {
    title: '3 · Classification SGA/CLP et mentions',
    subtitle: `${data.chemicals.length} produit(s) · ${hCount} mention(s) de danger · libellés en français repris du règlement (UE) 1272/2013 via src/lib/clp-phrases.ts — un code absent du référentiel est signalé, jamais inventé`,
    ncols: spec.length,
  });
  headerRow(ws, spec.map(c => c.head));
  let r = 4;
  for (const c of data.chemicals) {
    const h = parseJson<string[]>(c.h_statements, []);
    const p = parseJson<string[]>(c.p_statements, []);
    const pic = parseJson<string[]>(c.pictograms, []);
    const row = ws.getRow(r);
    row.values = [
      c.ref ?? '', c.name_fr || c.name_en || '', c.supplier_name || '—',
      GH_CLASSES[c.gh_class]?.fr ?? c.gh_class ?? '—', c.signal_word || '—',
      h.join(', '), h.map(x => hStatementText(x, 'fr')).join(' · ') || '—',
      p.join(', '), p.map(x => pStatementText(x, 'fr')).join(' · ') || '—',
      pic.map(x => PICTOGRAMS[x]?.label?.fr ?? x).join(', ') || '—',
      [c.nfpa_h, c.nfpa_f, c.nfpa_r].map(v => v ?? 0).join(' / '), c.packing_group || '—', c.hazard_level || '—',
    ];
    row.getCell(5).font = { name: 'Calibri', size: 9.5, bold: /danger/i.test(String(c.signal_word)) };
    if (/danger/i.test(String(c.signal_word))) { row.getCell(5).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BAD } }; row.getCell(5).font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: BAD_INK } }; }
    else if (/warning|attention/i.test(String(c.signal_word))) { row.getCell(5).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: WARN } }; }
    for (const col of [6, 8]) row.getCell(col).font = { name: MONO, size: 9, color: { argb: INK } };
    const unknown = h.filter(x => !hStatementText(x, 'fr'));
    if (unknown.length) { row.getCell(6).font = { name: MONO, size: 9, bold: true, color: { argb: BAD_INK } }; }
    r++;
  }
  stripe(ws, 4, r - 1, spec.length);
  finishSheet(ws, { ncols: spec.length, lastRow: r - 1, freezeX: 3 });
  return r - 4;
}

function sheetUseControl(wb: ExcelJS.Workbook, ctx: Ctx, data: ReturnType<typeof collect>) {
  const spec: ColSpec[] = [
    { head: 'Réf.\nID #', width: 11, mono: true },
    { head: 'Désignation\nChemical product name', width: 30, wrap: true },
    { head: 'Forme / aspect\nPhysical state · appearance', width: 20, wrap: true },
    { head: 'Odor\nOdor', width: 12 },
    { head: 'Températures de stockage\nStorage temp', width: 13, align: 'center' },
    { head: 'Consignes de stockage\nStorage notes', width: 34, wrap: true },
    { head: 'EPI obligatoires\nRequired PPE', width: 40, wrap: true },
    { head: 'Premiers secours\nFirst aid', width: 48, wrap: true },
    { head: 'Intervention incendie / fuite\nFire · spill', width: 34, wrap: true },
    { head: 'Environnement\nEnvironmental', width: 26, wrap: true },
    { head: 'Déchet — filière\nWaste route', width: 22, wrap: true },
    { head: 'Code déchet\nWaste code', width: 12, mono: true, align: 'center' },
    { head: 'Observations\nNotes', width: 26, wrap: true },
  ];
  const ws = wb.addWorksheet('4. Utilisation & maîtrise', { properties: { tabColor: { argb: 'FF70AD47' } } });
  applyCols(ws, spec);
  titleBlock(ws, {
    title: '4 · Utilisation, protection et maîtrise opérationnelle',
    subtitle: `EPI traduits du catalogue interne (références EN 374 / EN 166 / EN 140) · numéros d’urgence du site ${ctx.site ?? 'par plante'} · textes premiers secours repris de la fiche, langue FR`,
    ncols: spec.length,
  });
  headerRow(ws, spec.map(c => c.head));
  let r = 4;
  for (const u of data.usage) {
    const ppe = parseJson<string[]>(u.ppe, []).map(k => PPE_ITEMS[k]?.fr ?? k);
    const fa = parseJson<Record<string, string>>(u.first_aid, {});
    const em = parseJson<Record<string, string>>(u.emergency, {});
    const e = emergencyFor(u.site_code ?? DEFAULT_SITE);
    const row = ws.getRow(r);
    row.values = [
      u.ref ?? '', u.name_fr || u.name_en || '', [u.physical_state, u.appearance].filter(Boolean).join(' · ') || '—',
      u.odor || '—', u.temp_min != null || u.temp_max != null ? `${u.temp_min ?? '—'} à ${u.temp_max ?? '—'} °C` : '—',
      u.storage_notes || '—', ppe.join(' · ') || 'aucun EPI déclaré au classeur', fa.fr || fa.en || '—',
      [em.fr || em.en || '—', `Incendie ${e.fire_number} · Protection civile ${e.civil_number} · Infirmerie ${e.injury_number}`].filter(Boolean).join(' — '),
      u.environmental || '—', u.disposal_method || '—', u.waste_code || '—', u.notes || '',
    ];
    if (!ppe.length) { row.getCell(7).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: WARN } }; }
    row.height = 30;
    r++;
  }
  for (let i = 4; i < r; i++) { void i; }
  finishSheet(ws, { ncols: spec.length, lastRow: r - 1, freezeX: 2 });
  return r - 4;
}

function sheetLots(wb: ExcelJS.Workbook, data: ReturnType<typeof collect>) {
  const spec: ColSpec[] = [
    { head: 'Plante\nSite', width: 8.5 },
    { head: 'Zone de stockage\nStorage area', width: 24, wrap: true },
    { head: 'Bâtiment / secteur', width: 18, wrap: true },
    { head: 'Réf.\nID #', width: 11, mono: true },
    { head: 'Désignation', width: 28, wrap: true },
    { head: 'N° de lot\nBatch', width: 15, mono: true },
    { head: 'Quantité', width: 11, numFmt: '#,##0.00', align: 'right' },
    { head: 'Unité', width: 7, align: 'center' },
    { head: 'Seuil mini', width: 10, numFmt: '#,##0.00', align: 'right' },
    { head: 'Réception\nReceived', width: 11, align: 'center', numFmt: 'yyyy-mm-dd' },
    { head: 'Péremption\nExpiry', width: 11, align: 'center', numFmt: 'yyyy-mm-dd' },
    { head: 'Jours restants', width: 10, align: 'center', numFmt: '0' },
    { head: 'Statut', width: 10, align: 'center' },
    { head: 'Responsable de zone', width: 20, wrap: true },
    { head: 'Notes', width: 30, wrap: true },
  ];
  const ws = wb.addWorksheet('5. Lots & stockage', { properties: { tabColor: { argb: 'FF4472C4' } } });
  applyCols(ws, spec);
  const byLoc = new Map<number, number>();
  for (const l of data.lots) byLoc.set(l.location_id, (byLoc.get(l.location_id) ?? 0) + 1);
  titleBlock(ws, {
    title: '5 · Lots, contenants et occupation des zones',
    subtitle: `${data.lots.length} lot(s) · la quantité du produit est la somme de ses lots (aucun total saisi à la main) · capacité d’une zone = nombre de lots (inventories) au regard de capacity_units`,
    ncols: spec.length,
  });
  headerRow(ws, spec.map(c => c.head));
  const capOf = new Map(data.locations.map(l => [l.id, Number(l.capacity_units || 0)]));
  let r = 4;
  for (const l of data.lots) {
    const left = daysUntil(l.expiry_date);
    const cap = capOf.get(l.location_id) ?? 0;
    const row = ws.getRow(r);
    row.values = [l.site_code ?? '', l.location_name ?? '—', [l.building, l.zone].filter(Boolean).join(' / ') || '—',
      l.ref ?? '', (l.name_fr || l.name_en) ?? '', l.batch_no || '—', Number(l.quantity || 0), l.unit ?? '',
      Number(l.min_level || 0), (l.received_at ?? '').slice(0, 10) || '—', (l.expiry_date ?? '').slice(0, 10) || '—',
      left ?? '', l.status ?? '', l.manager_name ?? '—', l.notes ?? ''];
    const qtyCell = row.getCell(7);
    if (Number(l.quantity || 0) <= Number(l.min_level || 0) && l.status !== 'waste') {
      qtyCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BAD } };
      qtyCell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: BAD_INK } };
    }
    if (left !== null && left <= 0) { row.getCell(11).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BAD } }; row.getCell(12).value = 0; }
    else if (left !== null && left <= 90) { row.getCell(11).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: WARN } }; }
    paintStatus(row.getCell(13), l.status === 'waste' ? 'expired' : 'ok');
    if (cap && (byLoc.get(l.location_id) ?? 0) > cap) { row.getCell(2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: WARN } }; }
    r++;
  }
  stripe(ws, 4, r - 1, spec.length);
  finishSheet(ws, { ncols: spec.length, lastRow: r - 1, freezeX: 5 });
  return r - 4;
}

function sheetMovements(wb: ExcelJS.Workbook, data: ReturnType<typeof collect>) {
  const spec: ColSpec[] = [
    { head: 'Date', width: 11, align: 'center', numFmt: 'yyyy-mm-dd' },
    { head: 'Heure', width: 7, align: 'center' },
    { head: 'Type', width: 12, align: 'center' },
    { head: 'Plante', width: 8, align: 'center' },
    { head: 'Zone', width: 22, wrap: true },
    { head: 'Réf.', width: 11, mono: true },
    { head: 'Désignation', width: 30, wrap: true },
    { head: 'Lot', width: 15, mono: true },
    { head: 'Quantité signée', width: 12, numFmt: '#,##0.00;[Red]-#,##0.00', align: 'right' },
    { head: 'Unité', width: 7, align: 'center' },
    { head: 'Auteur', width: 20, wrap: true },
    { head: 'Motif / note', width: 34, wrap: true },
  ];
  const ws = wb.addWorksheet('6. Grand livre', { properties: { tabColor: { argb: 'FF7F7F7F' } } });
  applyCols(ws, spec);
  titleBlock(ws, {
    title: '6 · Grand livre des mouvements (12 derniers mois)',
    subtitle: `${data.moves.length} écriture(s) · chaque écriture est produite dans la même unité de travail que la ligne de stock, un refus n’y figure pas · quantités négatives = sortie`,
    ncols: spec.length,
  });
  headerRow(ws, spec.map(c => c.head));
  const FR: Record<string, string> = { receive: 'réception', issue: 'sortie', adjust: 'ajustement', dispose: 'élimination', transfer: 'transfert' };
  let r = 4;
  for (const m of data.moves) {
    const row = ws.getRow(r);
    const iso = String(m.created_at ?? '');
    row.values = [iso.slice(0, 10), iso.slice(11, 16), FR[m.type] ?? m.type, m.site_code ?? '', m.location_name ?? '—',
      m.ref ?? '', (m.name_fr || m.name_en) ?? '', m.batch_no ?? '—', Number(m.quantity || 0), m.unit ?? '',
      m.user_name || '—', m.note ?? ''];
    if (Number(m.quantity) < 0) row.getCell(9).font = { name: 'Calibri', size: 9.5, color: { argb: BAD_INK } };
    r++;
  }
  stripe(ws, 4, r - 1, spec.length);
  finishSheet(ws, { ncols: spec.length, lastRow: r - 1, freezeX: 1 });
  return r - 4;
}

function sheetSdsCompliance(wb: ExcelJS.Workbook, ctx: Ctx, data: ReturnType<typeof collect>) {
  const spec: ColSpec[] = [
    { head: 'Plante', width: 8 },
    { head: 'Réf.\nID #', width: 11, mono: true },
    { head: 'Désignation', width: 30, wrap: true },
    { head: 'Titre de la FDS\nSDS title', width: 30, wrap: true },
    { head: 'Version', width: 8, align: 'center' },
    { head: 'Langue', width: 7, align: 'center' },
    { head: 'Émetteur\nIssuer', width: 26, wrap: true },
    { head: 'Émission', width: 11, align: 'center', numFmt: 'yyyy-mm-dd' },
    { head: 'Échéance', width: 11, align: 'center', numFmt: 'yyyy-mm-dd' },
    { head: 'Jours restants', width: 10, align: 'center', numFmt: '0' },
    { head: 'Statut FDS', width: 11, align: 'center' },
    { head: 'Fichier joint', width: 30, wrap: true, mono: true },
    { head: 'Taille', width: 9, align: 'right' },
    { head: 'Score conformité', width: 11, align: 'center' },
    { head: 'Statut conformité', width: 13, align: 'center' },
    { head: 'Contrôles en échec (libellé · détail)', width: 62, wrap: true },
  ];
  const ws = wb.addWorksheet('7. FDS & conformité', { properties: { tabColor: { argb: 'FFED7D31' } } });
  applyCols(ws, spec);
  const perDoc = new Map<number, any>();
  for (const d of data.docs) if (!perDoc.has(d.chemical_id)) perDoc.set(d.chemical_id, d);
  const scores = chemicalCompliance(data.chemicals, ctx.site ?? undefined);
  titleBlock(ws, {
    title: '7 · Fiches de données de sécurité et conformité produit',
    subtitle: `une FDS par produit, jamais un fichier partagé (contrôle npm run check:sds-files) · scores et contrôles produits par src/lib/compliance.ts, les mêmes que l’écran · ${scores.filter(s => s.status !== 'compliant').length} produit(s) non conforme(s) sur ${scores.length}`,
    ncols: spec.length,
  });
  headerRow(ws, spec.map(c => c.head));
  const byScore = new Map(scores.map(s => [s.chemical.id, s]));
  let r = 4;
  for (const c of data.chemicals) {
    const d = perDoc.get(c.id);
    const sc = byScore.get(c.id);
    const left = d ? daysUntil(d.expiry_date) : null;
    const st = sdsStatus(d?.expiry_date ?? null);
    const failed = (sc?.checks ?? []).filter((x: any) => !x.passed).map((x: any) => `${x.label} — ${x.detail}`);
    const row = ws.getRow(r);
    row.values = [c.site_code ?? '', c.ref ?? '', (c.name_fr || c.name_en) ?? '', d?.title ?? 'aucune FDS jointive', d?.version ?? '—',
      d?.language ?? '—', d?.issuer ?? '—', d?.issue_date ?? '', d?.expiry_date ?? '', left ?? '', st,
      d?.file_name ?? '—', d ? bytesLabel(Number(d.size || 0)) : '—', sc ? `${sc.score}/100` : '—', sc?.status ?? '—',
      failed.length ? failed.join(' · ') : 'tous les contrôles passent'];
    paintStatus(row.getCell(11), st);
    paintStatus(row.getCell(15), sc?.status);
    if (sc && sc.score < 70) { row.getCell(14).font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: BAD_INK } }; }
    if (!d) { row.getCell(4).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BAD } }; row.getCell(4).font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: BAD_INK } }; }
    row.height = 22;
    r++;
  }
  finishSheet(ws, { ncols: spec.length, lastRow: r - 1, freezeX: 3 });
  return r - 4;
}

function sheetZones(wb: ExcelJS.Workbook, ctx: Ctx, data: ReturnType<typeof collect>) {
  const spec: ColSpec[] = [
    { head: 'Plante', width: 8 },
    { head: 'Code', width: 10, mono: true },
    { head: 'Zone de stockage', width: 26, wrap: true },
    { head: 'Bâtiment', width: 14 },
    { head: 'Secteur', width: 14 },
    { head: 'Catégorie', width: 14 },
    { head: 'Capacité (lots)', width: 10, align: 'center', numFmt: '0' },
    { head: 'Lots présents', width: 10, align: 'center', numFmt: '0' },
    { head: 'Occupation', width: 11, align: 'center', numFmt: '0%' },
    { head: 'Produits distincts', width: 10, align: 'center', numFmt: '0' },
    { head: 'Quantité', width: 11, align: 'right', numFmt: '#,##0.00' },
    { head: 'Unité', width: 7, align: 'center' },
    { head: 'Ventilation', width: 14, align: 'center' },
    { head: 'Extincteur', width: 10, align: 'center' },
    { head: 'Kit anti-déversement', width: 10, align: 'center' },
    { head: 'Rétention', width: 10, align: 'center' },
    { head: 'T° min / max', width: 12, align: 'center' },
    { head: 'Responsable', width: 22, wrap: true },
    { head: 'Groupes incompatibles présents', width: 24, wrap: true },
    { head: 'Statut', width: 10, align: 'center' },
    { head: 'Notes', width: 26, wrap: true },
  ];
  const ws = wb.addWorksheet('8. Zones de stockage', { properties: { tabColor: { argb: 'FF44546A' } } });
  applyCols(ws, spec);
  const zoneScores = new Map(locationCompliance(ctx.site ?? undefined).map(x => [x.location.id, x]));
  titleBlock(ws, {
    title: '8 · Zones, capacités et moyens de prévention',
    subtitle: `${data.locations.length} zone(s) · occupation = nombre de lots / capacity_units, seuil d’alerte à 125 % · la compatibilité de co-stockage est calculée par src/lib/compat.ts (groupes NFPA/CHRIS adaptés)`,
    ncols: spec.length,
  });
  headerRow(ws, spec.map(c => c.head));
  let r = 4;
  const units = new Map(data.lots.map(l => [l.location_id, l.unit]));
  for (const l of data.locations) {
    const z = zoneScores.get(l.id);
    const groups = String(l.groups || '').split(',').filter(Boolean).map(g => GROUP_LABELS[g]?.fr ?? g);
    const row = ws.getRow(r);
    row.values = [l.site_code, l.code, l.name, l.building ?? '—', l.zone ?? '—', l.category ?? '—', Number(l.capacity_units || 0),
      Number(l.lots || 0), l.capacity_units ? Number(l.lots || 0) / Number(l.capacity_units) : '', Number(l.products || 0),
      Number(l.qty || 0), units.get(l.id) ?? '—', l.ventilation ?? '—', l.fire_extinguisher ? 'oui' : 'non',
      l.spill_kit ? 'oui' : 'non', l.secondary_containment ? 'oui' : 'non',
      l.temp_min != null || l.temp_max != null ? `${l.temp_min ?? '—'} / ${l.temp_max ?? '—'} °C` : '—',
      l.responsible || l.manager_name || '—', groups.join(', ') || '—', l.status ?? '', l.notes ?? ''];
    row.getCell(9).numFmt = '0%';
    const occ = l.capacity_units ? Number(l.lots || 0) / Number(l.capacity_units) : 0;
    if (occ > 1.25) { row.getCell(9).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BAD } }; }
    else if (occ > 1) { row.getCell(9).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: WARN } }; }
    for (const col of [14, 15, 16]) if (row.getCell(col).value === 'non') { row.getCell(col).font = { name: 'Calibri', size: 9.5, color: { argb: BAD_INK } }; }
    paintStatus(row.getCell(20), z?.status ?? (l.status === 'active' ? 'current' : 'warning'));
    r++;
  }
  stripe(ws, 4, r - 1, spec.length);
  finishSheet(ws, { ncols: spec.length, lastRow: r - 1, freezeX: 3 });
  return r - 4;
}

function sheetSuppliers(wb: ExcelJS.Workbook, data: ReturnType<typeof collect>) {
  const spec: ColSpec[] = [
    { head: 'Code', width: 10, mono: true },
    { head: 'Fournisseur\nSupplier', width: 34, wrap: true },
    { head: 'Pays', width: 12 },
    { head: 'Contact', width: 22, wrap: true },
    { head: 'Courriel', width: 26, mono: true },
    { head: 'Téléphone', width: 15, mono: true },
    { head: 'Adresse', width: 30, wrap: true },
    { head: 'Site web', width: 24, mono: true },
    { head: 'Certifications\n(e.g. ISO 9001 / 14001)', width: 22, wrap: true },
    { head: 'Note', width: 8, align: 'center', numFmt: '0.0' },
    { head: 'Produits fournis', width: 11, align: 'center', numFmt: '0' },
    { head: 'Statut', width: 11, align: 'center' },
    { head: 'FDS reçues / attendues', width: 14, align: 'center' },
  ];
  const ws = wb.addWorksheet('9. Fournisseurs', { properties: { tabColor: { argb: 'FF954F72' } } });
  applyCols(ws, spec);
  titleBlock(ws, {
    title: '9 · Fournisseurs et couvertures FDS',
    subtitle: 'la certification reprise du classeur client ; « FDS attendues » = produits du fournisseur sans document joint, à réclamer',
    ncols: spec.length,
  });
  headerRow(ws, spec.map(c => c.head));
  const docs = new Set(data.docs.map(d => d.chemical_id));
  const bySupplier = new Map<number, { total: number; missing: number }>();
  for (const c of data.chemicals) {
    if (!c.supplier_id) continue;
    const s = bySupplier.get(c.supplier_id) ?? { total: 0, missing: 0 };
    s.total++; if (!docs.has(c.id)) s.missing++;
    bySupplier.set(c.supplier_id, s);
  }
  let r = 4;
  for (const s of data.suppliers) {
    const cov = bySupplier.get(s.id);
    const row = ws.getRow(r);
    row.values = [s.code, s.name, s.country ?? '—', s.contact ?? '—', s.email ?? '—', s.phone ?? '—', s.address ?? '—',
      s.website ?? '—', s.certification ?? '—', s.rating ?? '', Number(s.chem_count || 0), s.status ?? '',
      cov ? `${cov.total - cov.missing}/${cov.total}` : '—'];
    if (cov && cov.missing) { row.getCell(13).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: WARN } }; }
    paintStatus(row.getCell(12), s.status === 'active' ? 'current' : 'warning');
    r++;
  }
  stripe(ws, 4, r - 1, spec.length);
  finishSheet(ws, { ncols: spec.length, lastRow: r - 1, freezeX: 2 });
  return r - 4;
}

function sheetAppendix(wb: ExcelJS.Workbook, ctx: Ctx, data: ReturnType<typeof collect>) {
  const ws = wb.addWorksheet('A. Annexes & sources', { properties: { tabColor: { argb: MUTED } } });
  const spec: ColSpec[] = [
    { head: 'Bloc', width: 26, wrap: true },
    { head: 'Valeur / code', width: 18, mono: true },
    { head: 'Libellé', width: 46, wrap: true },
    { head: 'Source normative', width: 40, wrap: true },
  ];
  applyCols(ws, spec);
  titleBlock(ws, {
    title: 'A · Annexes : listes de référence et sources',
    subtitle: 'chaque valeur du classeur se relit ici avec sa source — une donnée sans référentiel ne serait pas opposable en audit',
    ncols: spec.length,
  });
  headerRow(ws, spec.map(c => c.head));
  let r = 4;
  const put = (bloc: string, code: string, label: string, source: string) => {
    const row = ws.getRow(r);
    row.values = [bloc, code, label, source];
    row.getCell(2).font = { name: MONO, size: 9, color: { argb: INK } };
    r++;
  };
  const seenGroups = [...new Set(data.chemicals.map(c => c.reactivity_group).filter(Boolean))];
  for (const g of seenGroups) put('Catégorie chimique', g, GROUP_LABELS[g]?.fr ?? g, 'groupes de compatibilité interne — src/lib/compat.ts, d’après NFPA 400 / CHRIS');
  const seenClass = [...new Set(data.chemicals.map(c => c.gh_class).filter(Boolean))];
  for (const g of seenClass) put('Classe SGA', g, GH_CLASSES[g]?.fr ?? g, 'Règlement (UE) N° 1272/2013 (CLP), annexe I');
  const codes = [...new Set(data.chemicals.flatMap(c => parseJson<string[]>(c.h_statements, [])))].sort();
  for (const code of codes) put('Mention de danger', code, hStatementText(code, 'fr') || 'hors référentiel — à corriger', 'CLP annexe III ; texte FR src/lib/clp-phrases.ts');
  const pcodes = [...new Set(data.chemicals.flatMap(c => parseJson<string[]>(c.p_statements, [])))].sort();
  for (const code of pcodes) put('Conseil de prudence', code, pStatementText(code, 'fr') || 'hors référentiel', 'CLP annexe III');
  const pics = [...new Set(data.chemicals.flatMap(c => parseJson<string[]>(c.pictograms, [])))];
  for (const code of pics) put('Pictogramme', code, PICTOGRAMS[code]?.label?.fr ?? code, 'CLP/SGA — vecteurs régénérés depuis les SVG CEE-ONU (tools/ghs)');
  const ppe = [...new Set(data.usage.flatMap(u => parseJson<string[]>(u.ppe, [])))];
  for (const code of ppe) put('EPI', code, PPE_ITEMS[code]?.fr ?? code, 'catalogue interne, références EN — src/lib/i18n.ts');
  const un = [...new Set(data.chemicals.map(c => c.un_number).filter(Boolean))];
  for (const n of un) put('N° ONU', n, `matières dangereuses — classe ${[...new Set(data.chemicals.filter(c => c.un_number === n).map(c => c.gh_class))].join(' / ') || '—'}`, 'Recommandations ONU Rev. 22, liste des marchandises dangereuses');
  const waste = [...new Set(data.chemicals.map(c => c.waste_code).filter(Boolean))];
  for (const w of waste) put('Code déchet', w, 'déchet dangereux selon la liste européenne', 'Décision 2000/532/CE (liste des déchets)');
  const sdsDocs = latestSdsMap();
  put('FDS', `${data.docs.length} document(s)`, `statuts : ${Object.entries(data.chemicals.reduce((m, c) => { const k = sdsStatus(sdsDocs.get(c.id)?.expiry_date ?? null); m[k] = (m[k] ?? 0) + 1; return m; }, {} as Record<string, number>)).map(([k, v]) => `${k} ${v}`).join(' · ')}`, 'article 31 REACH ; contrôle npm run check:sds-files');
  put('Numéros d’urgence', ctx.site ?? 'par plante', (() => { const e = emergencyFor(ctx.site ?? DEFAULT_SITE); return `astreinte ${e.hsee_number} · incendie ${e.fire_number} · protection civile ${e.civil_number} · infirmerie ${e.injury_number}`; })(),
      'site_settings, écran Réglages — jamais une constante');
  const srcFile = sourceStamp();
  if (srcFile) put('Classeur source', srcFile.sha256.slice(0, 8), `${srcFile.name} · ${bytesLabel(srcFile.bytes)} · relu le ${srcFile.mtime}`, 'fourni par le client, importé par src/lib/excel-import.ts');
  stripe(ws, 4, r - 1, spec.length);
  finishSheet(ws, { ncols: spec.length, lastRow: r - 1, freezeX: 0 });
  return r - 4;
}

/* ─────────────────────────────────────────────────────── assemblage */

export async function buildReportWorkbook(ctx: Ctx): Promise<{ buffer: Buffer; sheets: { name: string; rows: number; what: string }[] }> {
  const data = collect(ctx);
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Plateforme HSEE LEONI Tunisie';
  wb.created = new Date();
  wb.title = `Rapport HSEE produits chimiques — ${ctx.site ?? 'toutes plantes'}`;
  wb.subject = 'Inventaire, composition, classification SGA/CLP, lots, grand livre, FDS et conformité';
  wb.keywords = 'HSEE; produits chimiques; CLP; SGA; FDS; stockage; LEONI Tunisie';
  wb.description = 'Généré en lecture seule depuis la base SQLite de la plateforme. Les totaux produits sont dérivés de la somme des lots.';

  const index: { name: string; rows: number; what: string }[] = [];
  const push = (name: string, rows: number, what: string) => index.push({ name, rows, what });

  // la couverture annonce les compteurs des autres feuilles : elle est créée en premier (ordre des
  // onglets) mais remplie en dernier, exceljs écrivant les cellules au moment de la sérialisation.
  const cover = wb.addWorksheet('0. Synthèse', { properties: { tabColor: { argb: BAND } } });
  push('1. Inventaire', sheetInventory(wb, ctx, data), 'produits, quantités dérivées des lots, capacités, entrées/sorties 12 mois, incompatibilités, FDS et score');
  push('2. Composition', sheetIngredients(wb, data), 'composants et bornes de concentration, cellules parentes fusionnées comme dans le classeur client');
  push('3. GHS & danger', sheetGhs(wb, data), 'classes SGA, codes H/P avec leur texte réglementaire FR, pictogrammes, NFPA, N° ONU');
  push('4. Utilisation & maîtrise', sheetUseControl(wb, ctx, data), 'formes et odeurs, températures, consignes, EPI, premiers secours, intervention, déchet');
  push('5. Lots & stockage', sheetLots(wb, data), 'chaque contenant : lot, zone, seuil, réception, péremption, responsable');
  push('6. Grand livre', sheetMovements(wb, data), 'mouvements sur 12 mois avec auteur et motif, quantités signées');
  push('7. FDS & conformité', sheetSdsCompliance(wb, ctx, data), 'FDS jointives, échéances, score de contrôle et libellés des contrôles en échec');
  push('8. Zones de stockage', sheetZones(wb, ctx, data), 'capacités, occupation, ventilation, extincteurs, kits, rétention, températures, co-stockage');
  push('9. Fournisseurs', sheetSuppliers(wb, data), 'coordonnées, certifications, note, couverture FDS par fournisseur');
  push('A. Annexes & sources', sheetAppendix(wb, ctx, data), 'liste des valeurs utilisés avec leur source normative (CLP, ONU, EN, REACH)');

  const coverRows = sheetCover(cover, ctx, data, index);

  const out = await wb.xlsx.writeBuffer();
  // la couverture compte comme une feuille du classeur : l’en-tête de réponse et la ligne d’audit
  // doivent annoncer le même nombre d’onglets que celui que l’on ouvre
  return { buffer: Buffer.from(out), sheets: [{ name: '0. Synthèse', rows: coverRows, what: 'identification, chiffres clefs, sources' }, ...index] };
}
