/* Export a single site's register into the supplied Luxshare workbook. The
 * template's structure and styles are retained; all six data tabs are cleared
 * before filling, so neither another site's data nor cached external workbooks
 * can leak. Unknown measurements / compliance / use fields stay blank. */
import ExcelJS from 'exceljs';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { all } from './db';
import { zoneClause, type ScopeUser } from './scope';
import { H_STATEMENTS } from './i18n';

const json=(s:any)=>{try{const x=JSON.parse(s || '[]');return Array.isArray(x)?x:[];}catch{return [];}};
const pct=(v:any)=>{let s=String(v ?? '').trim().replace(',','.').replace(/%$/,'');if(!s||!/^\d+(?:\.\d+)?$/.test(s))return null;const n=Number(s);return n>=0 && n<=100?n/100:null;};
const text=(s:any)=>String(s??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').slice(0,30000);
export async function buildGreenChemicalWorkbook(site:string,user:ScopeUser){
 const z=zoneClause(user,'c.location_id');
 const chemicals=all<any>(`SELECT c.*,s.name AS supplier_name,l.name AS location_name FROM chemicals c
 LEFT JOIN suppliers s ON s.id=c.supplier_id LEFT JOIN locations l ON l.id=c.location_id
 WHERE c.site_code=? ${z.where?' AND '+z.where:''} ORDER BY c.ref`,site,...z.params);
 const ids=chemicals.map(x=>Number(x.id));const ingredients=ids.length?all<any>(`SELECT * FROM ingredients WHERE chemical_id IN (${ids.map(()=>'?').join(',')}) ORDER BY chemical_id,sort,id`,...ids):[];
 const ingBy=new Map<number,any[]>();for(const i of ingredients){const a=ingBy.get(i.chemical_id)||[];a.push(i);ingBy.set(i.chemical_id,a);}
 // ExcelJS expands validation ranges cell by cell. The original template has
 // three rules extending to row 1,048,576: expanding them takes minutes on some
 // Windows PCs. Clamp only the ranges, before parsing, to the populated rows
 // plus room for 100 additional entries (at least 1,100 rows). All other XML
 // stays in the workbook; ExcelJS limitations still apply.
 const lastRow=Math.max(1100,chemicals.length+101,ingredients.length+101,chemicals.reduce((n,c)=>n+json(c.h_statements).length,0)+102);
 const zip=await JSZip.loadAsync(await readFile(path.join(process.cwd(),'data/source/WTNSB_Luxshare green chemical data collection.xlsx')));
 for(const [name,entry] of Object.entries(zip.files)) if(/^xl\/worksheets\/sheet\d+\.xml$/.test(name)) {
   let xml=await entry.async('string');
   xml=xml.replace(/\bsqref="([^"]*)"/g,(all,refs:string)=>'sqref="'+refs.replace(/(:\$?[A-Z]{1,3}\$?)(\d+)/g,(match:string,col:string,n:string)=>Number(n)>lastRow?col+lastRow:match)+'"');
   zip.file(name,xml);
 }
 const template=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE',compressionOptions:{level:3}});
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(template as any);
 wb.creator='LEONI HSEE Platform';wb.lastModifiedBy='LEONI HSEE Platform';wb.created=new Date();wb.modified=new Date();wb.calcProperties.fullCalcOnLoad=true;
 const info=wb.worksheets[0];for(let r=2;r<=11;r++)info.getCell(r,2).value=null;
 info.getCell('B2').value='V2';info.getCell('B3').value=new Date().getFullYear();info.getCell('B4').value=`LEONI ${site}`;info.getCell('B11').value=chemicals.length;
 for(let index=1;index<=5;index++){
  const ws=wb.worksheets[index];const header=index===3?2:1;
  for(const m of [...(ws.model.merges||[])]){const first=Number(m.match(/\d+/)?.[0]||0);if(first>header)ws.unMergeCells(m);}
  // Drop all original data values, formulas, notes, and hyperlinks, including the
  // many prefilled/formatted rows in the VOC tab. Keep formatting and headers.
  for(let r=header+1;r<=ws.rowCount;r++){const row=ws.getRow(r);row.eachCell({includeEmpty:true},c=>{c.value=null;delete (c as any)._comment;});}
  // External-book validations cannot travel safely. Internal reference lists stay.
  const dv=(ws as any).dataValidations?.model || {};for(const [key,v] of Object.entries(dv))if(((v as any)?.formulae || []).some((f:unknown)=>typeof f==='string' && /\[[^\]]+\]/.test(f)))delete dv[key];
 }
 const inv=wb.worksheets[1], ing=wb.worksheets[2], ghs=wb.worksheets[3], use=wb.worksheets[4], voc=wb.worksheets[5];
 let ir=2,gr=3;
 const write=(ws:ExcelJS.Worksheet,r:number,vals:any[],styleRow=2)=>{
  const row=ws.getRow(r);for(let i=0;i<vals.length;i++){
   const c=row.getCell(i+1);if(r>ws.rowCount || !Object.keys(c.style||{}).length)c.style={...ws.getRow(styleRow).getCell(i+1).style};
   const v=vals[i];c.value=v===undefined||v===null||v===''?null:typeof v==='number'?v:text(v);
  }
 };
 chemicals.forEach((c,i)=>{
  const cap=Number(c.capacity);write(inv,i+2,[i+1,c.ref,c.name_en||c.name_fr,c.supplier_name,'',null,'',null,c.location_name,Number.isFinite(cap)&&cap>0?cap:null,cap>0?c.unit:'','']);
  for(const ingRow of ingBy.get(c.id)||[]){write(ing,ir++,[c.ref,c.name_en,c.supplier_name,ingRow.name,ingRow.cas,pct(ingRow.min_pct),pct(ingRow.max_pct)]);ing.getCell(ir-1,6).numFmt='0.00%';ing.getCell(ir-1,7).numFmt='0.00%';}
  const codes=json(c.h_statements);for(const code of codes){write(ghs,gr++,[c.ref,c.name_en,c.supplier_name,'',code,c.signal_word,(H_STATEMENTS as any)[code]?.en || ''],3);}
  write(use,i+2,[c.ref,c.name_en||c.name_fr,c.supplier_name]);
  // Test results and compliance are never inferred from classification or free text.
  write(voc,i+2,[c.ref,c.name_en,c.supplier_name]);
 });
 return {buffer:Buffer.from(await wb.xlsx.writeBuffer()),count:chemicals.length,sheets:wb.worksheets.map(s=>s.name)};
}
