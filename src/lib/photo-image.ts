import sharp from 'sharp';

export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
/** Decode and re-encode, removing metadata and active or unsupported file contents. */
export async function normalizePhoto(raw: Buffer): Promise<Buffer> {
  if (!raw.length || raw.length > MAX_PHOTO_BYTES) throw new Error('Photo vide ou trop volumineuse : maximum 10 Mo.');
  try {
    const decoder=sharp(raw,{limitInputPixels:40000000,failOn:'error'});
    const meta=await decoder.metadata();
    if(!['jpeg','png'].includes(String(meta.format)) || (meta.pages ?? 1)>1) throw new Error('Format refusé');
    return await decoder.rotate().resize(1600,1600,{fit:'inside',withoutEnlargement:true})
      .flatten({background:'#ffffff'}).jpeg({quality:85}).toBuffer();
  } catch { throw new Error('Image illisible ou trop grande : JPEG ou PNG valide uniquement.'); }
}
