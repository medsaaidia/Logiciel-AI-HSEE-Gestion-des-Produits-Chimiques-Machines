import { NextRequest } from 'next/server';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { all, get, run, UPLOAD_DIR } from '@/lib/db';
import { MANAGE_ROLES, EDIT_ROLES } from '@/lib/auth';
import { logAudit } from '@/lib/audit';
import { bad, ok, secured } from '@/lib/api';
import { siteScope, own } from '@/lib/scope';
import { syncChemicalSds } from '@/lib/sds-sync';
import { sdsStatus } from '@/lib/utils';

export const GET = secured([], async (req: NextRequest, { user }) => {
  const p = req.nextUrl.searchParams;
  const q = (p.get('q') ?? '').trim();
  const chemical = p.get('chemical');
  const status = p.get('status'); // current | expiring | expired | missing
  const language = p.get('language');
  const where: string[] = []; const args: any[] = [];
  const ownSite = siteScope(user);
  if (ownSite) { where.push('c.site_code = ?'); args.push(ownSite); }
  if (q) { where.push('(s.title LIKE ? OR c.name_en LIKE ? OR c.ref LIKE ? OR c.cas_number LIKE ? OR s.issuer LIKE ? OR s.file_name LIKE ?)'); const like = `%${q}%`; args.push(like, like, like, like, like, like); }
  if (chemical) { where.push('s.chemical_id = ?'); args.push(Number(chemical)); }
  if (language) { where.push('s.language = ?'); args.push(language); }
  if (status === 'current') where.push(`date(s.expiry_date) > date('now','+60 days')`);
  if (status === 'expiring') where.push(`date(s.expiry_date) >= date('now') AND date(s.expiry_date) <= date('now','+60 days')`);
  if (status === 'expired') where.push(`date(s.expiry_date) < date('now')`);
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const items = all<any>(
    `SELECT s.*, c.name_en as chemical_name, c.ref as chemical_ref, c.cas_number,
            0 as total_chemicals
     FROM sds_documents s
     JOIN chemicals c ON c.id = s.chemical_id
     ${whereSql}
     ORDER BY s.created_at DESC`, ...args
  ).map(r => ({ ...r, effective_status: sdsStatus(r.expiry_date) === 'none' ? r.status : sdsStatus(r.expiry_date) }));

  // chemicals with zero SDS documents (for "missing" coverage view)
  const uncoveredArgs = ownSite ? [ownSite] : [];
  const uncovered = all<any>(
    `SELECT c.id, c.ref, c.name_en, c.cas_number FROM chemicals c
     WHERE NOT EXISTS (SELECT 1 FROM sds_documents s WHERE s.chemical_id = c.id)
     ${ownSite ? 'AND c.site_code = ?' : ''} ORDER BY c.ref`, ...uncoveredArgs
  );
  const total_chemicals = get<{ n: number }>(
    `SELECT COUNT(*) n FROM chemicals ${ownSite ? 'WHERE site_code = ?' : ''}`, ...uncoveredArgs)?.n ?? 0;
  return ok({ items: items.map(r => ({ ...r, total_chemicals })), uncovered, total_chemicals });
});

export const POST = secured(EDIT_ROLES, async (req: NextRequest, { user }) => {
  const form = await req.formData().catch(() => null);
  if (!form) return bad('Expected multipart form data');
  const file = form.get('file');
  const chemicalId = Number(form.get('chemical_id'));
  if (!chemicalId) return bad('chemical_id is required');
  own.chemical(user, chemicalId);   // uploads only on a visible chemical
  const chem = get<any>('SELECT * FROM chemicals WHERE id = ?', chemicalId);
  if (!chem) return bad('Chemical not found', 404);
  if (!(file instanceof File)) return bad('PDF file is required');
  if (file.size > 20 * 1024 * 1024) return bad('File too large (max 20 MB)');
  const name = file.name.toLowerCase();
  const isPdf = name.endsWith('.pdf') || file.type === 'application/pdf';
  if (!isPdf) return bad('Only PDF documents are accepted for SDS records');

  const title = String(form.get('title') || `${chem.name_en} — Safety Data Sheet`);
  const version = String(form.get('version') || '1.0');
  const language = String(form.get('language') || 'en');
  const issuer = String(form.get('issuer') || '');
  const issueDate = String(form.get('issue_date') || '');
  const expiryDate = String(form.get('expiry_date') || '');

  const safeName = `${chem.ref.replace(/[^\w-]/g, '')}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.pdf`;
  const dest = path.join(UPLOAD_DIR, safeName);
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const buf = Buffer.from(await file.arrayBuffer());
  if (!buf.subarray(0, 1024).includes(Buffer.from('%PDF-'))) return bad('Fichier PDF invalide');
  fs.writeFileSync(dest, buf);

  const res = run(
    `INSERT INTO sds_documents (chemical_id,title,version,language,issuer,file_name,file_path,mime_type,size,issue_date,expiry_date,status,uploaded_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    chemicalId, title, version, language, issuer, file.name, safeName, 'application/pdf', buf.length, issueDate, expiryDate,
    sdsStatus(expiryDate) === 'expired' ? 'expired' : 'current', user.name
  );
  logAudit({ userId: user.id, userName: user.name, action: 'upload', entityType: 'sds', entityId: res.lastInsertRowid as number,
    entityLabel: `${chem.ref} — ${file.name}`, details: { size: buf.length, expiry: expiryDate, version } });
  const item = get('SELECT * FROM sds_documents WHERE id = ?', res.lastInsertRowid);
  const sync = await syncChemicalSds(chemicalId, user, Number(res.lastInsertRowid));
  if (sync.source_id !== Number(res.lastInsertRowid)) {
    sync.warnings.push(
      sync.source_id == null
        ? 'Ce document n’a pas été retenu comme source courante (expiré ou non exploitable).'
        : 'Ce document ne devient pas la source courante : une FDS courante plus récente est sélectionnée.'
    );
  }
  return ok({ item, sync }, { status: 201 });
});
