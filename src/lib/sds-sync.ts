import fs from 'node:fs';
import { get, run, tx, uploadFile } from './db';
import { parseSdsPdf } from './sds-parse';
import { extractSupplierSummary, type SdsSourceExtract } from './sds-source';
import { logAudit } from './audit';
import { isWorkbookReference } from './sds-reference';

// Le dernier PDF explicitement choisi est la source, sous réserve de statut et d'expiration.
export async function syncChemicalSds(chemicalId: number, user: any, preferredSourceId?: number) {
  const old = get<any>('SELECT * FROM sds_sync_state WHERE chemical_id=?', chemicalId);
  // An explicit upload or replacement is the user's chosen current source, even if its
  // revision date predates a generated reference sheet. Status/expiry still apply.
  const source = get<any>(`SELECT * FROM sds_documents WHERE chemical_id=? AND status='current'
    AND (expiry_date='' OR expiry_date IS NULL OR date(expiry_date)>=date('now'))
    ORDER BY CASE WHEN id=? THEN 0 WHEN id=? THEN 1 ELSE 2 END, id DESC LIMIT 1`, chemicalId, preferredSourceId ?? -1, old?.source_id ?? -1);
  let baseline: Record<string, any> = {}; try { baseline = JSON.parse(old?.baseline || '{}'); } catch {}
  const warnings: string[] = ['Extraction automatique à vérifier avec la FDS fournisseur, notamment les conditions et le choix des EPI.'];
  let parsed: Awaited<ReturnType<typeof parseSdsPdf>> | null = null;
  let summary: SdsSourceExtract | null = null;
  if (!source) warnings.push('Aucune FDS courante valide : les données précédentes sont conservées et doivent être vérifiées.');
  else if (isWorkbookReference(source)) { warnings.push('Document de démonstration issu du classeur : ce n’est pas une FDS fournisseur. Importer la FDS officielle avant validation.'); }
  else {
    const file = uploadFile(source.file_path);
    if (!file) warnings.push('Fichier FDS introuvable : données précédentes conservées.');
    else try { const buf=fs.readFileSync(file); parsed = await parseSdsPdf(buf, { section8Only: true });
      if (!parsed.meta.scanned) { summary = await extractSupplierSummary(buf, parsed.draft.name_en || ''); summary.hazards = parsed.draft.h_statements || []; summary.pictograms = parsed.draft.pictograms || []; summary.ppe = parsed.draft.ppe || []; } }
    catch { parsed=null; summary=null; warnings.push('Lecture du PDF impossible : données précédentes conservées.'); }
  }
  if (summary?.referenceOnly) { parsed=null; summary=null; warnings.push('Document de démonstration, pas une FDS fournisseur : import officiel requis.'); }
  if (parsed?.meta.scanned) { warnings.push('PDF numérisé sans texte exploitable : utiliser un OCR et vérifier les données.'); parsed = null; }
  const chem = get<any>('SELECT * FROM chemicals WHERE id=?', chemicalId);
  if (!chem) throw new Error('Produit introuvable');
  const fields = ['cas_number','molecular_formula','un_number','packing_group','gh_class','signal_word','pictograms','h_statements','p_statements','physical_state','appearance','odor','hazard_level','reactivity_group','temp_min','temp_max','storage_notes','ppe','first_aid','emergency','environmental','waste_code','disposal_method'];
  const jsonFields = new Set(['pictograms','h_statements','p_statements','ppe','first_aid','emergency','environmental','disposal_method']);
  const updates: Record<string, any> = {}; const next = { ...baseline }; const changes: Record<string, any> = {};
  if (parsed) {
    const foundName = String(parsed.draft.name_en || '').trim();
    const normalize=(s:string)=>s.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'');
    const n=normalize(foundName);
    if (n.length >= 4 && ![chem.name_en,chem.name_fr].some((name:any)=>{const k=normalize(String(name||''));return k.length>=4 && (k===n || k.includes(n) || n.includes(k));})) {
      warnings.push(`Nom lu dans la FDS : « ${foundName.slice(0,120)} » différent du produit. Mise à jour suspendue : vérifier le document et son affectation.`);
      parsed=null; summary=null;
    }
  }
  if (parsed) {
    if (/^(?:p[âa]te|paste)$/i.test(summary?.state || '')) parsed.draft.physical_state='paste';
    // Store legible, explicitly partial excerpts rather than broken page headers or
    // sentences borrowed from elsewhere in the supplier document.
    if (summary?.language === 'fr') {
      if (summary.firstAid.length) parsed.draft.first_aid={en:'',fr:summary.firstAid.join('\n'),ar:''};
      if (summary.fire || summary.spill) parsed.draft.emergency={fire:{en:'',fr:summary.fire,ar:''},spill:{en:'',fr:summary.spill,ar:''}};
      if (summary.storage || summary.handling) parsed.draft.storage_notes=[summary.handling,summary.storage].filter(Boolean).join(' ');
    }
    warnings.push(...parsed.warnings.slice(0, 4));
    if (!parsed.draft.signal_word) warnings.push('Mention d’avertissement non identifiée dans la rubrique 2 : vérifier l’étiquette.');
    if (!parsed.meta.placed.includes(8) || !parsed.draft.ppe?.length) warnings.push('EPI non identifiés avec certitude : contrôler la rubrique 8 de la FDS.');
    for (const f of fields) {
      const v = parsed.draft[f];
      if (v === undefined || v === null || (v === '' && f !== 'signal_word') || (Array.isArray(v) && !v.length)) continue;
      const requiredSection:Record<string,number> = {gh_class:2,signal_word:2,pictograms:2,h_statements:2,p_statements:2,hazard_level:2,reactivity_group:2,ppe:8,physical_state:9,appearance:9,odor:9,storage_notes:7,first_aid:4,emergency:5,environmental:12,disposal_method:13,waste_code:13,un_number:14,packing_group:14};
      if (requiredSection[f] && !parsed.meta.placed.includes(requiredSection[f])) { warnings.push(`Rubrique ${requiredSection[f]} non identifiée : ${f} conservé, à vérifier.`); continue; }
      if (f === 'emergency' && (!parsed.meta.placed.includes(5) || !parsed.meta.placed.includes(6))) { warnings.push('Rubrique incendie ou dispersion incomplète : données précédentes conservées.'); continue; }
      const encoded = jsonFields.has(f) ? JSON.stringify(v) : v;
      if (Object.prototype.hasOwnProperty.call(baseline, f) && String(chem[f] ?? '') !== String(baseline[f] ?? '')) {
        if (String(chem[f] ?? '') !== String(encoded)) warnings.push(`Champ ${f} modifié manuellement : valeur conservée, à comparer à la nouvelle FDS.`);
        continue;
      }
      if (String(chem[f] ?? '') !== String(encoded)) { updates[f] = encoded; changes[f] = { from: chem[f], to: encoded }; }
      next[f] = encoded;
    }
  }
  if (get('SELECT chemical_id FROM fds_overrides WHERE chemical_id=?', chemicalId)) warnings.push('Corrections de la fiche simplifiée conservées : à revalider avec la FDS courante.');
  tx(() => {
    if (summary && source) run(`INSERT INTO sds_source_extract(chemical_id,source_id,payload,extracted_at) VALUES(?,?,?,datetime('now'))
      ON CONFLICT(chemical_id) DO UPDATE SET source_id=excluded.source_id,payload=excluded.payload,extracted_at=excluded.extracted_at`, chemicalId,source.id,JSON.stringify(summary));
    else run('DELETE FROM sds_source_extract WHERE chemical_id=?',chemicalId);
    const names = Object.keys(updates);
    if (names.length) run(`UPDATE chemicals SET ${names.map(k => `${k}=?`).join(',')}, updated_at=datetime('now') WHERE id=?`, ...names.map(k => updates[k]), chemicalId);
    run(`INSERT INTO sds_sync_state (chemical_id,source_id,baseline,warnings,synced_at) VALUES (?,?,?,?,datetime('now'))
      ON CONFLICT(chemical_id) DO UPDATE SET source_id=excluded.source_id,baseline=excluded.baseline,warnings=excluded.warnings,synced_at=excluded.synced_at`,
      chemicalId, source?.id ?? null, JSON.stringify(next), JSON.stringify(warnings));
    logAudit({userId:user.id,userName:user.name,action:'sds_sync',entityType:'chemical',entityId:chemicalId,entityLabel:chem.ref,details:{source_id:source?.id ?? null,changes,warnings}});
  });
  return { source_id: source?.id ?? null, updated_fields: Object.keys(updates), warnings };
}

/** Load a supplier source for printing old records after upgrading, without
 * modifying the chemical during a GET. Never use a source attached to another
 * product just because the parser found some safety phrases. */
export async function loadSupplierForDisplay(chemicalId:number, preferredId:number|null, names:string[]) {
  const source = preferredId
    ? get<any>(`SELECT * FROM sds_documents WHERE id=? AND chemical_id=? AND status='current' AND (expiry_date='' OR expiry_date IS NULL OR date(expiry_date)>=date('now'))`,preferredId,chemicalId)
    : get<any>(`SELECT * FROM sds_documents WHERE chemical_id=? AND status='current' AND (expiry_date='' OR expiry_date IS NULL OR date(expiry_date)>=date('now')) ORDER BY id DESC LIMIT 1`,chemicalId);
  if (!source) return null;
  if (isWorkbookReference(source)) return {source,summary:null,referenceOnly:true};
  const file=uploadFile(source.file_path); if(!file)return null;
  try {
    const b=fs.readFileSync(file), parsed=await parseSdsPdf(b,{section8Only:true});
    if(parsed.meta.scanned)return null;
    const normalize=(s:string)=>s.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'');
    const n=normalize(String(parsed.draft.name_en || ''));
    if(n.length>=4 && !names.some(x=>{const k=normalize(x||'');return k.length>=4 && (k===n || k.includes(n) || n.includes(k));})) return null;
    const summary=await extractSupplierSummary(b,parsed.draft.name_en || '');
    if(summary.referenceOnly) return {source,summary:null,referenceOnly:true};
    summary.hazards=parsed.draft.h_statements || []; summary.pictograms=parsed.draft.pictograms || []; summary.ppe=parsed.draft.ppe || [];
    return {source,summary,referenceOnly:false};
  } catch { return null; }
}
