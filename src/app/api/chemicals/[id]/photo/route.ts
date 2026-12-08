import { NextRequest, NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { normalizePhoto, MAX_PHOTO_BYTES } from '@/lib/photo-image';
import { bad, ok, secured } from '@/lib/api';
import { get, run, UPLOAD_DIR, uploadFile } from '@/lib/db';
import { own, assertZone } from '@/lib/scope';
import { STOCK_EDIT_ROLES } from '@/lib/roles';
import { logAudit } from '@/lib/audit';


function guard(user:any,id:number) {
  const chemical=own.chemical(user,id);
  const location=get<{location_id:number|null}>('SELECT location_id FROM chemicals WHERE id = ?',id);
  assertZone(user,location?.location_id);
  return chemical;
}
function unlinkPhoto(name:string | null | undefined) {
  // Only delete files created by this module, never another document or a user-supplied path.
  if (!name || !/^chemical-photo-\d+-[a-f0-9-]+\.jpg$/.test(name)) return;
  const file=uploadFile(name); if(file) { try { fs.unlinkSync(file); } catch { /* report orphan in backup checks */ } }
}
export const GET=secured([],async (_req:NextRequest,{params,user})=>{
  const {id}=await params; guard(user,Number(id));
  const row=get<{file_path:string}>('SELECT file_path FROM chemical_photos WHERE chemical_id = ?',Number(id));
  const file=uploadFile(row?.file_path);
  if(!file) return bad('Photo non disponible.',404);
  const bytes=fs.readFileSync(file);
  return new NextResponse(new Uint8Array(bytes),{headers:{'Content-Type':'image/jpeg','Content-Length':String(bytes.length),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
});
export const POST=secured(STOCK_EDIT_ROLES,async (req:NextRequest,{params,user})=>{
  const {id}=await params; const cid=Number(id); const chemical=guard(user,cid);
  const form=await req.formData().catch(()=>null); const file=form?.get('file');
  if(!(file instanceof File) || !file.size) return bad('Choisissez une image JPEG ou PNG.');
  if(file.size>MAX_PHOTO_BYTES) return bad('Photo trop volumineuse : maximum 10 Mo.');
  const raw=Buffer.from(await file.arrayBuffer());
  let image:Buffer;
  try { image=await normalizePhoto(raw); }
  catch(e:any) { return bad(String(e?.message ?? 'Image illisible.')); }
  const name=`chemical-photo-${cid}-${crypto.randomUUID()}.jpg`;
  fs.mkdirSync(UPLOAD_DIR,{recursive:true});
  const dest=path.join(UPLOAD_DIR,name); fs.writeFileSync(dest,image,{flag:'wx'});
  const old=get<{file_path:string}>('SELECT file_path FROM chemical_photos WHERE chemical_id = ?',cid)?.file_path;
  try { run(`INSERT INTO chemical_photos (chemical_id,file_path,uploaded_by,updated_at) VALUES (?,?,?,datetime('now'))
    ON CONFLICT(chemical_id) DO UPDATE SET file_path=excluded.file_path,uploaded_by=excluded.uploaded_by,updated_at=excluded.updated_at`,cid,name,user.name); }
  catch(e){ try{fs.unlinkSync(dest);}catch{} throw e; }
  unlinkPhoto(old);
  logAudit({userId:user.id,userName:user.name,action:'upload',entityType:'chemical',entityId:cid,entityLabel:`${chemical.ref} — photo`,details:{bytes:image.length,replaced:!!old}});
  return ok({photo_version:name},{status:201});
});
export const DELETE=secured(STOCK_EDIT_ROLES,async (_req:NextRequest,{params,user})=>{
  const {id}=await params; const cid=Number(id); const chemical=guard(user,cid);
  const old=get<{file_path:string}>('SELECT file_path FROM chemical_photos WHERE chemical_id = ?',cid)?.file_path;
  run('DELETE FROM chemical_photos WHERE chemical_id = ?',cid); unlinkPhoto(old);
  logAudit({userId:user.id,userName:user.name,action:'delete',entityType:'chemical',entityId:cid,entityLabel:`${chemical.ref} — photo`,details:{had_photo:!!old}});
  return ok({ok:true});
});
