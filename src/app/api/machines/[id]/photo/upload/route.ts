import { NextRequest } from 'next/server';
import { normalizePhoto, MAX_PHOTO_BYTES } from '@/lib/photo-image';
import { bad, ok, secured } from '@/lib/api';
import { EDIT_ROLES } from '@/lib/roles';
import { own } from '@/lib/scope';
import { setMachinePhoto, storeDocument } from '@/lib/machines-db';

/** Add an image as a new machine document; select it for future sheets, without rewriting existing sheets. */
export const POST=secured(EDIT_ROLES,async(req:NextRequest,{params,user})=>{
  const {id}=await params; const mid=Number(id); own.machine(user,mid);
  const form=await req.formData().catch(()=>null); const file=form?.get('file');
  if(!(file instanceof File) || !file.size) return bad('Choisissez une image JPEG ou PNG.');
  if(file.size>MAX_PHOTO_BYTES) return bad('Photo trop volumineuse : maximum 10 Mo.');
  let image:Buffer;
  try { image=await normalizePhoto(Buffer.from(await file.arrayBuffer())); }
  catch(e:any) { return bad(String(e?.message ?? 'Image illisible.')); }
  const d=await storeDocument({user,machineId:mid,kind:'photo',title:'Photo de la machine',fileName:'photo-machine.jpg',mime:'image/jpeg',buffer:image});
  const selected=setMachinePhoto(user,mid,d.id);
  return ok({document_id:d.id,selected},{status:201});
});
