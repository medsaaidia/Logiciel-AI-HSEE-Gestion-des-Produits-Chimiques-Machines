import { NextRequest } from 'next/server';
import { get } from '@/lib/db';
import { bad, secured } from '@/lib/api';
import { assertSite } from '@/lib/scope';
import { logAudit } from '@/lib/audit';
import { buildFdsPrintWorkbook } from '@/lib/fds-print-workbook';
import { printWorkbookPdf } from '@/lib/xlsx-print-pdf';
import { loadSupplierForDisplay } from '@/lib/sds-sync';
import { readFdsOverride } from '@/lib/fds-override-db';
import { isWorkbookReference } from '@/lib/sds-reference';

/**
 * GET /api/chemicals/[id]/fds — the one-page "FDS simplifiée", `?fmt=pdf` (the sheet posted at the
 * workstation) or `?fmt=xlsx` (its text read back, for audit and review).
 *
 * One generation serves both formats: the workbook is produced from the very bytes of the page, so a
 * sentence that stopped printing also stops being filed. There is no second content path to drift.
 */
export const GET = secured([], async (req: NextRequest, { params, user }) => {
  const { id } = await params;
  const q = new URL(req.url).searchParams;
  // `?lang=en` ne traduit que les mots autour des numéros : la FDS reste le document français prévu
  // par le règlement, et les quatre numéros sont ceux de la plante dans les deux langues
  const lang = q.get('lang') === 'en' ? ('en' as const) : ('fr' as const);
  const fmt = q.get('fmt') ?? 'pdf';
  if (fmt !== 'pdf' && fmt !== 'xlsx') return bad('Format attendu : pdf (page A4 affichée) ou xlsx (relecture texte).');
  const chem = get<any>('SELECT * FROM chemicals WHERE id = ?', Number(id));
  if (!chem) return bad('Chemical not found', 404);
  const sync = get<any>('SELECT source_id,warnings,synced_at FROM sds_sync_state WHERE chemical_id=?', chem.id);
  const extracted = get<any>('SELECT source_id,payload,extracted_at FROM sds_source_extract WHERE chemical_id=?', chem.id);
  assertSite(user, chem.site_code);
  if (extracted && sync && extracted.source_id === sync.source_id) {
    const doc=get<any>(`SELECT * FROM sds_documents WHERE id=? AND chemical_id=? AND status='current'
      AND (expiry_date='' OR expiry_date IS NULL OR date(expiry_date)>=date('now'))`,extracted.source_id,chem.id);
    if (doc && isWorkbookReference(doc)) { chem.sds_reference_only=true; chem.sds_source_name=doc.file_name; }
    else if (doc) {
      try { chem.sds_source = JSON.parse(extracted.payload); } catch {}
      if (chem.sds_source?.referenceOnly) { chem.sds_source=null; chem.sds_reference_only=true; }
      chem.sds_source_name=doc.file_name;
      // Older versions left all English excerpts empty: refresh in memory,
      // without changing a user's stored values or silently running a sync.
      if (chem.sds_source?.language === 'en' && ![chem.sds_source.handling,chem.sds_source.storage,chem.sds_source.eyes,chem.sds_source.hands,chem.sds_source.fire,chem.sds_source.spill,...(chem.sds_source.firstAid || [])].some(Boolean)) chem.sds_source=null;
    }
  }
  if (!chem.sds_source && !chem.sds_reference_only) {
    const loaded=await loadSupplierForDisplay(chem.id, sync?.source_id ?? null,[chem.name_en,chem.name_fr]);
    if (loaded) {
      chem.sds_source_name=loaded.source.file_name;
      if (loaded.referenceOnly) chem.sds_reference_only=true;
      else chem.sds_source=loaded.summary;
    }
  }
  /*
   * `?override=0` imprime la fiche strictement dérivée de la FDS du fournisseur : le correctif de
   * l'agent est une couche, pas un piège — comparer les deux doit rester possible au bureau HSEE.
   */
  const useOverride = q.get('override') !== '0';
  let override = useOverride ? readFdsOverride(chem.id) : null;
  // An older correction may contradict the new supplier sheet. Keep it in the
  // database, but don't print it until an HSEE editor explicitly revalidates it.
  if (override && (extracted?.extracted_at || sync?.synced_at) && String(override.at || '') <= String(extracted?.extracted_at || sync?.synced_at)) {
    chem.stale_override = true; override = null;
  }
  const slug = `FDS-simplifiee_${String(chem.ref || id).replace(/[^\w.-]+/g, '_')}`;

  const workbook = await buildFdsPrintWorkbook(chem, override, lang);
  logAudit({userId:user.id,userName:user.name,action:'export',entityType:'chemical',entityId:chem.id,
    entityLabel:`FDS simplifiée — ${chem.ref}`,details:{fmt,lang,source_id:sync?.source_id ?? null,override_by:override?.by ?? ''}});
  if (fmt === 'xlsx') return new Response(new Uint8Array(workbook.buffer), { headers: {
    'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition':`attachment; filename="${slug}.xlsx"`,'Cache-Control':'no-store' } });
  try {
    const pdf=await printWorkbookPdf(workbook.buffer);
    return new Response(pdf as any,{headers:{'Content-Type':'application/pdf','Content-Disposition':`inline; filename="${slug}.pdf"`,'Cache-Control':'no-store'}});
  } catch(e:any) { return bad(String(e?.message || e),503); }
});
