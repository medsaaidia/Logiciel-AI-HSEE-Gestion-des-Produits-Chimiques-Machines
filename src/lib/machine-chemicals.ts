/* Explicit product/workstation links. A FDS snapshot is captured on generation;
 * reprinting never silently changes an HSEE-approved document. */
import crypto from 'node:crypto';
import { all, get, run, tx } from './db';
import { own, zoneClause } from './scope';
import { AuthError } from './auth';
import { logAudit } from './audit';
import { isWorkbookReference } from './sds-reference';
import { GHS_ART } from './ghs-pictograms';

export const MAX_MACHINE_PRODUCTS=6;
export function machineChemicalCandidates(user:any,machineId:number,q='') {
 const m=own.machine(user,machineId), z=zoneClause(user,'c.location_id');
 return all<any>(`SELECT c.id,c.ref,c.name_fr,c.name_en,c.status,c.pictograms,
   EXISTS(SELECT 1 FROM machine_chemicals mc WHERE mc.machine_id=? AND mc.chemical_id=c.id) AS selected
   FROM chemicals c WHERE c.site_code=? AND (c.status='active' OR EXISTS(SELECT 1 FROM machine_chemicals mc WHERE mc.machine_id=? AND mc.chemical_id=c.id))
   ${z.where?'AND '+z.where:''} AND (c.ref LIKE ? OR c.name_fr LIKE ? OR c.name_en LIKE ?)
   ORDER BY selected DESC,c.ref LIMIT 200`,m.id,m.site_code,m.id,...z.params,...Array(3).fill(`%${q.trim().slice(0,100)}%`));
}
export function machineChemicalSnapshot(machineId:number) {
 const rows=all<any>(`SELECT c.id,c.ref,c.name_fr,c.name_en,c.hazard_level,c.site_code,c.status,
   e.payload,e.extracted_at,e.source_id,d.title,d.issuer,d.file_name,d.status AS doc_status,d.expiry_date,s.source_id AS synced_id
   FROM machine_chemicals mc JOIN machines m ON m.id=mc.machine_id JOIN chemicals c ON c.id=mc.chemical_id
   LEFT JOIN sds_source_extract e ON e.chemical_id=c.id
   LEFT JOIN sds_sync_state s ON s.chemical_id=c.id
   LEFT JOIN sds_documents d ON d.id=e.source_id AND d.chemical_id=c.id
   WHERE mc.machine_id=? AND c.site_code=m.site_code ORDER BY c.ref,c.id`,machineId);
 return rows.map(r=>{
  let payload:any=null;try{payload=JSON.parse(r.payload||'null');}catch{}
  const dateOK=!r.expiry_date || String(r.expiry_date).slice(0,10)>=new Date().toISOString().slice(0,10);
  const trusted=!!payload && !payload.referenceOnly && r.source_id===r.synced_id && r.doc_status==='current' && dateOK && !isWorkbookReference(r);
  const pictograms:string[]=trusted && Array.isArray(payload.pictograms)?[...new Set<string>((payload.pictograms as unknown[]).filter((p:unknown):p is string=>typeof p==='string' && Object.prototype.hasOwnProperty.call(GHS_ART,p)))]:[];
  return {id:r.id,ref:String(r.ref),name:String(r.name_fr||r.name_en||r.ref),hazard:String(r.hazard_level||''),pictograms,
    source_id:trusted?r.source_id:null,source:trusted?String(r.file_name||'FDS fournisseur'):'FDS fournisseur non vérifiée',
    source_verified:trusted, source_digest:trusted?crypto.createHash('sha256').update(String(r.payload||'')).digest('hex'):'',
    source_extracted_at:trusted?String(r.extracted_at||''):'', source_expiry:trusted?String(r.expiry_date||''):'', status:String(r.status||''), site_code:String(r.site_code||'')};
 });
}
export function machineChemicalFingerprint(products:ReturnType<typeof machineChemicalSnapshot>) {
 return crypto.createHash('sha256').update(JSON.stringify(products)).digest('hex');
}
export function ficheChemicalStale(poste:any,machineId:number) {
 const current=machineChemicalSnapshot(machineId),stored=poste?.chemical_fingerprint;
 // Historical sheets predate links. Never infer usage from storage location.
 return stored ? stored!==machineChemicalFingerprint(current) : current.length>0 || (Array.isArray(poste?.produits) && poste.produits.length>0);
}
export function setMachineChemicals(user:any,machineId:number,ids:unknown) {
 const machine=own.machine(user,machineId);
 if(!Array.isArray(ids) || ids.length>MAX_MACHINE_PRODUCTS || ids.some(x=>!Number.isInteger(x)||x<=0) || new Set(ids).size!==ids.length)
  throw new AuthError(400,`Sélectionner au maximum ${MAX_MACHINE_PRODUCTS} produits distincts.`);
 const z=zoneClause(user,'c.location_id');
 for(const id of ids){
  const c=get<any>(`SELECT c.id,c.site_code,c.status FROM chemicals c WHERE c.id=? ${z.where?'AND '+z.where:''}`,id,...z.params);
  if(!c)throw new AuthError(404,'Produit introuvable ou hors de votre périmètre.');
  if(c.site_code!==machine.site_code)throw new AuthError(403,'Le produit et la machine doivent appartenir au même site.');
  if(c.status!=='active' && !get('SELECT 1 FROM machine_chemicals WHERE machine_id=? AND chemical_id=?',machine.id,id))throw new AuthError(400,'Un produit inactif ne peut pas être ajouté.');
 }
 const before=machineChemicalSnapshot(machine.id).map(x=>x.id);
 tx(()=>{run('DELETE FROM machine_chemicals WHERE machine_id=?',machine.id);for(const id of ids)run('INSERT INTO machine_chemicals(machine_id,chemical_id,created_by) VALUES(?,?,?)',machine.id,id,user?.name||'');});
 logAudit({userId:user?.id,userName:user?.name,action:'update',entityType:'machine',entityId:machine.id,entityLabel:`${machine.ref} — produits au poste`,details:{before,after:ids}});
 return machineChemicalSnapshot(machine.id);
}
