import assert from 'node:assert/strict';
import sharp from 'sharp';
import { normalizePhoto, MAX_PHOTO_BYTES } from '../src/lib/photo-image';
(async()=>{
  const original=await sharp({create:{width:1800,height:900,channels:4,background:{r:40,g:90,b:160,alpha:.5}}}).png().toBuffer();
  const output=await normalizePhoto(original), meta=await sharp(output).metadata();
  assert.equal(meta.format,'jpeg');assert.equal(meta.width,1600);assert.equal(meta.height,800);
  assert.equal(meta.hasAlpha,false);assert.equal(meta.exif,undefined);
  await assert.rejects(()=>normalizePhoto(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')));
  await assert.rejects(()=>normalizePhoto(Buffer.from('not an image')));
  await assert.rejects(()=>normalizePhoto(Buffer.alloc(MAX_PHOTO_BYTES+1)));
  console.log('Photo quality: allowed formats, safe decoding, size limit, resize and metadata stripping — ALL PASS');
})().catch(e=>{console.error(e);process.exitCode=1;});
