import { NextRequest } from 'next/server';
import fs from 'node:fs';
import { all, get, run, tx, uploadFile } from '@/lib/db';
import { MANAGE_ROLES, EDIT_ROLES, STOCK_EDIT_ROLES } from '@/lib/auth';
import { logAudit, diff } from '@/lib/audit';
import { bad, ok, readJson, secured } from '@/lib/api';
import { own, assertSite, assertZone } from '@/lib/scope';
import { onWrite } from '@/lib/alerts';
import type { Chemical } from '@/lib/types';

export const GET = secured([], async (_req: NextRequest, { params, user }) => {
  const { id } = await params;
  const guarded = own.chemical(user, Number(id));
  const item = get<any>('SELECT * FROM chemicals WHERE id = ?', Number(id));
  if (!item) return bad('Chemical not found', 404);
  const sds = get<any>(
    `SELECT * FROM sds_documents WHERE chemical_id = ?
     ORDER BY CASE WHEN status = 'current' THEN 0 ELSE 1 END, id DESC LIMIT 1`,
    Number(id)
  );
  const inventory = get<any>('SELECT * FROM inventories WHERE chemical_id = ? ORDER BY id DESC LIMIT 1', Number(id));
  const ingredients = all<any>('SELECT * FROM ingredients WHERE chemical_id = ? ORDER BY sort, id', Number(id));
  const audit = get<any>('SELECT COUNT(*) as n FROM audit_log WHERE entity_type = ? AND entity_id = ?', 'chemical', Number(id));
  return ok({ item, latestSds: sds, inventory, ingredients, auditCount: audit?.n ?? 0 });
});

const EDITABLE = [
  'name_en','name_fr','name_ar','cas_number','molecular_formula','un_number','packing_group',
  'gh_class','signal_word','physical_state','appearance','odor','hazard_level','nfpa_h','nfpa_f','nfpa_r',
  'reactivity_group','site_code','supplier_id','location_id','quantity','unit','min_quantity','capacity',
  'temp_min','temp_max','storage_notes','status','notes','waste_code','waste_category',
];

export const PUT = secured(STOCK_EDIT_ROLES, async (req: NextRequest, { params, user }) => {
  const { id } = await params;
  const existing = get<Chemical>('SELECT * FROM chemicals WHERE id = ?', Number(id));
  if (!existing) return bad('Chemical not found', 404);
  assertSite(user, existing.site_code);   // 403 for another plant's row
  const body = await readJson(req);
  // a zone responsible may only touch products stored in its own zones
  try {
    assertZone(user, existing.location_id);
    if (body.location_id !== undefined) assertZone(user, Number(body.location_id));
  } catch (e: any) { return bad(e.message, e.status ?? 403); }
  if (body.ref && body.ref !== existing.ref) return bad('Reference cannot be changed');
  // a plant-bound account may not move a product into (or out of) its own plant
  if (body.site_code !== undefined) assertSite(user, body.site_code);
  const targetSite = body.site_code !== undefined ? String(body.site_code) : existing.site_code;
  const targetLocId = body.location_id !== undefined
    ? (body.location_id === '' || body.location_id === null ? null : Number(body.location_id))
    : existing.location_id;
  if (targetLocId !== null) {
    if (!Number.isInteger(targetLocId) || targetLocId <= 0) return bad('location_id invalide', 400);
    const loc = get<{ site_code: string }>('SELECT site_code FROM locations WHERE id = ?', targetLocId);
    if (!loc) return bad('Zone de stockage introuvable', 404);
    if (loc.site_code !== targetSite) return bad('La zone de stockage doit appartenir au même site que le produit.', 403);
  }

  const sets: string[] = [];
  const args: any[] = [];
  const changed: any = {};
  // A product whose stock is tracked by lots does not carry a hand-typed quantity: the sheet is
  // the sum of the lots, and the zones are where the units actually live. Accepting a typed value
  // here would put the product card, the FDS storage remark and the /inventory screen out of
  // agreement until the next movement silently fixed it — so the field is refused with the reason.
  const lots = (get<{ n: number }>('SELECT COUNT(*) n FROM inventories WHERE chemical_id = ?', Number(id))?.n ?? 0);
  const quantityFromLots = lots > 0 && body.quantity !== undefined;
  for (const f of EDITABLE) {
    if (body[f] === undefined) continue;
    if (f === 'quantity' && quantityFromLots) continue;
    let v: any = body[f];
    if (['nfpa_h','nfpa_f','nfpa_r','supplier_id','location_id'].includes(f)) v = v === '' || v === null ? (f === 'supplier_id' || f === 'location_id' ? null : 0) : Number(v);
    if (['quantity','min_quantity','capacity','temp_min','temp_max'].includes(f)) v = v === '' || v === null ? null : Number(v);
    sets.push(`${f} = ?`);
    args.push(v);
    if ((existing as any)[f] !== v) changed[f] = { from: (existing as any)[f], to: v };
  }
  for (const f of ['pictograms','h_statements','p_statements','ppe']) {
    if (body[f] === undefined) continue;
    const json = JSON.stringify(body[f] ?? []);
    sets.push(`${f} = ?`);
    args.push(json);
    if ((existing as any)[f] !== json) changed[f] = { from: (existing as any)[f], to: json };
  }
  for (const f of ['first_aid','emergency','environmental','disposal_method']) {
    if (body[f] === undefined) continue;
    const json = JSON.stringify(body[f] ?? {});
    sets.push(`${f} = ?`);
    args.push(json);
    if ((existing as any)[f] !== json) changed[f] = { from: (existing as any)[f], to: json };
  }

  const qtyWarning = quantityFromLots
    ? `Quantité non modifiée depuis la fiche : ${lots} lot(s) en stock la déterminent. Saisissez l’écart sur l’écran Stock.`
    : undefined;
  if (!sets.length) return ok({ item: existing, warning: qtyWarning });
  sets.push(`updated_at = datetime('now')`);
  run(`UPDATE chemicals SET ${sets.join(', ')} WHERE id = ?`, ...args, Number(id));
  const updated = get<Chemical>('SELECT * FROM chemicals WHERE id = ?', Number(id))!;
  logAudit({
    userId: user.id, userName: user.name, action: 'update', entityType: 'chemical', entityId: updated.id,
    entityLabel: `${updated.ref} — ${updated.name_en}`, details: { changes: changed },
  });
  await onWrite({ site: existing.site_code ?? undefined, userId: user.id ?? null });   // alerts after the change
  return ok({ item: updated, warning: qtyWarning });
});

export const DELETE = secured(MANAGE_ROLES, async (_req: NextRequest, { params, user }) => {
  const { id } = await params;
  const existing = get<Chemical>('SELECT * FROM chemicals WHERE id = ?', Number(id));
  if (!existing) return bad('Chemical not found', 404);
  assertSite(user, existing.site_code);   // 403 for another plant's row
  const photo = get<{ file_path: string }>('SELECT file_path FROM chemical_photos WHERE chemical_id = ?', Number(id));
  const sdsDocs = all<{ file_path: string }>('SELECT file_path FROM sds_documents WHERE chemical_id = ?', Number(id));
  tx(() => {
    run('DELETE FROM chemicals WHERE id = ?', Number(id));
  });
  if (photo?.file_path && /^chemical-photo-\d+-[a-f0-9-]+\.jpg$/.test(photo.file_path)) {
    const file = uploadFile(photo.file_path);
    if (file) { try { fs.unlinkSync(file); } catch { /* orphan reported in backup checks */ } }
  }
  for (const d of sdsDocs) {
    if (!d.file_path) continue;
    const stillUsed = get('SELECT id FROM sds_documents WHERE file_path = ? LIMIT 1', d.file_path);
    if (stillUsed) continue;
    const file = uploadFile(d.file_path);
    if (file) { try { fs.unlinkSync(file); } catch { /* orphan reported in backup checks */ } }
  }
  logAudit({
    userId: user.id, userName: user.name, action: 'delete', entityType: 'chemical', entityId: existing.id,
    entityLabel: `${existing.ref} — ${existing.name_en}`, details: { ref: existing.ref, sds_files_checked: sdsDocs.length },
  });
  return ok({ success: true });
});
