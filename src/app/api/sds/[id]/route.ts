import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { UPLOAD_DIR } from '@/lib/db';
import { syncChemicalSds } from '@/lib/sds-sync';
import { get, run, uploadFile, uploadPath } from '@/lib/db';
import { MANAGE_ROLES, EDIT_ROLES } from '@/lib/auth';
import { logAudit } from '@/lib/audit';
import { bad, ok, secured } from '@/lib/api';
import { own } from '@/lib/scope';

export const GET = secured([], async (req: NextRequest, { params, user }) => {
  const { id } = await params;
  own.sds(user, Number(id));   // 403 on another plant's document
  const doc = get<any>('SELECT * FROM sds_documents WHERE id = ?', Number(id));
  if (!doc) return bad('SDS not found', 404);

  if (req.nextUrl.searchParams.get('download') === '1') {
    const onDisk = uploadFile(doc.file_path);   // jamais le chemin brut stocké en base
    if (!onDisk) return bad('File missing on disk', 410);
    const buf = fs.readFileSync(onDisk);
    logAudit({ userId: user.id, userName: user.name, action: 'download', entityType: 'sds', entityId: doc.id, entityLabel: doc.file_name });
    return new NextResponse(buf as any, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Length': String(buf.length),
        'Content-Disposition': `inline; filename="${doc.file_name.replace(/[^\w.\- ()]/g, '_')}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      },
    });
  }
  const chem = get<any>('SELECT ref, name_en, cas_number FROM chemicals WHERE id = ?', doc.chemical_id);
  return ok({ item: doc, chemical: chem });
});

export const PUT = secured(EDIT_ROLES, async (req: NextRequest, { params, user }) => {
  const { id } = await params;
  own.sds(user, Number(id));   // 403 on another plant's document
  const doc = get<any>('SELECT * FROM sds_documents WHERE id = ?', Number(id));
  if (!doc) return bad('SDS not found', 404);
  const multipart = (req.headers.get('content-type') || '').includes('multipart/form-data');
  const form = multipart ? await req.formData() : null;
  const body: any = form ? Object.fromEntries(form.entries()) : await req.json().catch(() => ({}));
  const file = form?.get('file');
  let newPath = '';
  if (file instanceof File && file.size) {
    if (file.size > 20 * 1024 * 1024 || !(file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf')) return bad('PDF requis, 20 Mo maximum');
    const buf = Buffer.from(await file.arrayBuffer());
    if (!buf.subarray(0, 1024).includes(Buffer.from('%PDF-'))) return bad('Fichier PDF invalide');
    newPath = `sds_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.pdf`;
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    fs.writeFileSync(path.join(UPLOAD_DIR, newPath), buf);
  }
  const sets: string[] = []; const args: any[] = []; const changes: any = {};
  for (const f of ['title', 'version', 'language', 'issuer', 'issue_date', 'expiry_date', 'status']) {
    if (body[f] === undefined) continue;
    const v = String(body[f]);
    if (doc[f] !== v) changes[f] = { from: doc[f], to: v };
    sets.push(`${f} = ?`); args.push(v);
  }
  if (newPath && file instanceof File) { sets.push('file_name = ?', 'file_path = ?', 'size = ?'); args.push(file.name, newPath, file.size); changes.file = { from: doc.file_name, to: file.name }; }
  if (!sets.length) return ok({ item: doc });
  run(`UPDATE sds_documents SET ${sets.join(', ')} WHERE id = ?`, ...args, Number(id));
  const item = get('SELECT * FROM sds_documents WHERE id = ?', Number(id));
  logAudit({ userId: user.id, userName: user.name, action: 'update', entityType: 'sds', entityId: doc.id, entityLabel: doc.file_name, details: { changes } });
  if (newPath) { try { const oldPath = uploadPath(doc.file_path); if (oldPath && !get('SELECT id FROM sds_documents WHERE file_path=? LIMIT 1', doc.file_path) && fs.existsSync(oldPath)) fs.unlinkSync(oldPath); } catch {} }
  const sync = await syncChemicalSds(doc.chemical_id, user, newPath ? Number(id) : undefined);
  return ok({ item, sync });
});

export const DELETE = secured(MANAGE_ROLES, async (_req: NextRequest, { params, user }) => {
  const { id } = await params;
  own.sds(user, Number(id));   // 403 on another plant's document
  const doc = get<any>('SELECT * FROM sds_documents WHERE id = ?', Number(id));
  if (!doc) return bad('SDS not found', 404);
  run('DELETE FROM sds_documents WHERE id = ?', Number(id));
  // only ever inside data/uploads — a tampered file_path cannot delete elsewhere
  try { const doomed = uploadPath(doc.file_path); if (doomed && !get('SELECT id FROM sds_documents WHERE file_path=? LIMIT 1', doc.file_path) && fs.existsSync(doomed)) fs.unlinkSync(doomed); } catch {}
  logAudit({ userId: user.id, userName: user.name, action: 'delete', entityType: 'sds', entityId: doc.id, entityLabel: doc.file_name });
  const sync = await syncChemicalSds(doc.chemical_id, user);
  return ok({ success: true, sync });
});
