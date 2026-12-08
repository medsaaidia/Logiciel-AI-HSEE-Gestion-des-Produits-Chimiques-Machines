import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { all } from '../src/lib/db';
import { buildGreenChemicalWorkbook } from '../src/lib/green-chemical-export';
(async()=>{
 const target='WTNMH', other='WTNSB';
 const a=all<any>('SELECT ref FROM chemicals WHERE site_code=?',target).map(x=>x.ref);
 const b=all<any>('SELECT ref FROM chemicals WHERE site_code=?',other).map(x=>x.ref).filter(x=>!a.includes(x));
 const result=await buildGreenChemicalWorkbook(target,{id:1,role:'admin'} as any);
 assert.equal(result.count,a.length);const wb=new ExcelJS.Workbook();await wb.xlsx.load(result.buffer as any);assert.equal(wb.worksheets.length,9);
 const ws=wb.worksheets[1];assert.equal(ws.getCell('C1').value,'Chemical Product Name');
 assert(ws.getCell('I2').dataValidation, 'validation du lieu de stockage conservée');
 assert(ws.getCell('I1100').dataValidation, 'validation prolongée jusqu’à la ligne 1100');
 assert(!ws.getCell('I1101').dataValidation, 'plage limitée, sans million de cellules');
 const refs:string[]=[];for(let r=2;r<=ws.rowCount;r++){const id=ws.getCell(r,2).value;if(id)refs.push(String(id));assert.equal(ws.getCell(r,6).value,null);assert.equal(ws.getCell(r,8).value,null);}
 assert.deepEqual(refs.sort(),a.sort());assert(!refs.some(x=>b.includes(x)));assert.equal(ws.getCell('A3').note,undefined);
 for(const sh of wb.worksheets.slice(1,6))for(const m of sh.model.merges || [])assert(Number(m.match(/\d+/)?.[0]||0)<=2);
 assert(!(wb.model as any).externalReferences?.length);
 assert.equal(wb.worksheets[0].getCell('B4').value,'LEONI WTNMH');
 const restricted=await buildGreenChemicalWorkbook(target,{id:-999,role:'store_manager',site_code:target} as any);assert.equal(restricted.count,0);
 console.log('PASS: 9 feuilles, périmètre site et zone, absence des données de référence, valeurs annuelles vides et pas de liens externes');
})().catch(e=>{console.error(e);process.exitCode=1;});
