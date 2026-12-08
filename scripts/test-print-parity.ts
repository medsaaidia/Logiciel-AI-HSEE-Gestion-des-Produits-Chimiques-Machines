import assert from 'node:assert/strict';
import fs from 'node:fs';
import ExcelJS from 'exceljs';
import { PDFDocument } from 'pdf-lib';
import { extractText, getDocumentProxy } from 'unpdf';
import { buildFdsPrintWorkbook } from '../src/lib/fds-print-workbook';
import { printWorkbookPdf } from '../src/lib/xlsx-print-pdf';
import { parseSdsPdf } from '../src/lib/sds-parse';
import { extractSupplierSummary } from '../src/lib/sds-source';
import { buildFiche, readManual } from '../src/lib/machine-gen';
import { buildPosteWorkbook } from '../src/lib/machine-export';
const text = async (pdf:Uint8Array) => String((await extractText(await getDocumentProxy(Uint8Array.from(pdf)),{mergePages:true})).text);
async function main(){
 const source:any={state:'pâte',colour:'brun',odor:'caractéristique',eyes:'Lunettes de sécurité',hands:'Caoutchouc nitrile',respiratory:"N’est pas nécessaire, sauf en cas de formation d’aérosols. Filtre de type P",fire:'Moyens inappropriés : jet d’eau à grand débit.',spill:'Nettoyer en balayant.',firstAid:['Yeux : rincer pendant au moins 10 minutes.'],hazards:['H411','EUH208'],euh208:'EUH208 - Peut produire une réaction allergique.',pictograms:['environment'],ppe:['goggles','nitrile_gloves','respiratory_general']};
 const f=await buildFdsPrintWorkbook({ref:'TEST',name_fr:'TEST',site_code:'WTNSB',sds_source:source,sds_source_name:'source.pdf'}); const book=new ExcelJS.Workbook();await book.xlsx.load(f.buffer as any);
 assert.equal(book.worksheets.length,1);assert.equal(book.worksheets[0].getCell('A1').value,'FDS SIMPLIFIÉE');assert.match(String(book.worksheets[0].getCell('A8').value),/Manipulation et stockage/);assert.match(book.worksheets[0].getCell('C7').text,/EUH208/);assert.match(String(book.worksheets[0].getCell('A20').value),/FDS complète/);assert.equal(book.worksheets[0].pageSetup.fitToHeight,1);assert(book.worksheets[0].getImages().length>=3);
 const pdf=await printWorkbookPdf(f.buffer), output=await text(pdf);assert.equal((await PDFDocument.load(pdf)).getPageCount(),1);
 for(const s of ['H411','EUH208','nitrile','10 minutes','jet d’eau','31394052','aérosols'])assert(output.toLowerCase().includes(s.toLowerCase()),s);
 assert(!/ISO M00[49]/.test(output)); assert(!/néoprène|H412|éloigner les bouteilles/i.test(output));
 // More than two supplier pictograms must not be silently omitted, and a
 // conditional respiratory instruction must not become a mandatory sign.
 const multi=await buildFdsPrintWorkbook({ref:'MULTI',site_code:'WTNSB',sds_source:{...source,pictograms:['flame','environment','corrosion','health','exclamation']}});
 const mbook=new ExcelJS.Workbook();await mbook.xlsx.load(multi.buffer as any);
 assert.equal(mbook.worksheets[0].getImages().length,10); // five hazards + two PPE + three informational
 assert.equal((await PDFDocument.load(await printWorkbookPdf(multi.buffer))).getPageCount(),1);
 // The reference style and long text must be present in both output formats.
 const sheet=book.worksheets[0];assert.equal(sheet.getCell('C11').font.name,'Times New Roman');
 const runs:any=(sheet.getCell('C11').value as any).richText;assert(runs.some((r:any)=>r.font?.color?.argb==='FF159957'));
 const pdfDoc=await PDFDocument.load(pdf);const fontNames=Array.from(pdfDoc.context.enumerateIndirectObjects()).map(([,o])=>String(o)).join(' ');assert(/Times-Roman/.test(fontNames));assert(/Times-Bold/.test(fontNames));
 const long=Array.from({length:40},(_,i)=>`Consigne ${i+1} : conserver et vérifier les instructions de la source.`).join('\n');
 const longBook=await buildFdsPrintWorkbook({ref:'LONG',site_code:'WTNSB',sds_source:{...source,handling:long,firstAid:[long],hands:long}});
 const longX=new ExcelJS.Workbook();await longX.xlsx.load(longBook.buffer as any);
 assert(longX.worksheets[0].getCell('C9').text.includes('[suite : FDS complète]'));
 assert(longX.worksheets[0].getCell('C19').text.includes('[suite : FDS complète]'));
 const longPdf=await printWorkbookPdf(longBook.buffer);const longText=await text(longPdf);assert.equal((await PDFDocument.load(longPdf)).getPageCount(),1);assert(longText.includes('[suite : FDS complète]'));assert(!longText.includes('Texte raccourci ou caractères non pris en charge'));
 const machine:any={ref:'TEST-MACHINE',name:'Presse test',family:'presses',site_code:'WTNSB',manufacturer:'fabricant',model:'test',position:'atelier'};
 const manual=await readManual(Buffer.from('La presse présente un point de pincement.\nPorter les lunettes de protection.\n'),'text/plain');
 const fiche=buildFiche({machine,manual,manualDoc:{id:1,title:'manuel test',file_name:'test.pdf'},engine:'test',extras:{products:[]}});
 const input={fiche,meta:{machine,source:'manuel test',generatedAt:'test',by:'test'}};
 const x=await buildPosteWorkbook(input);const machineBook=new ExcelJS.Workbook();await machineBook.xlsx.load(x.buffer as any);
 const mpdf=await printWorkbookPdf(x.buffer);const mt=await text(mpdf);
 assert.equal((await PDFDocument.load(mpdf)).getPageCount(),1);assert.equal(machineBook.worksheets.length,2);assert(/Presse test/i.test(mt));assert(/RISQUE CHIMIQUE/i.test(mt));assert(/BROUILLON/i.test(mt));assert(/pincement|écrasement/i.test(mt));
 // Real user case, optional when the attachment is present, never copied into the application.
 const path='/home/user/uploads/522250.0100_F.pdf';if(fs.existsSync(path)){
  const b=fs.readFileSync(path), parsed=await parseSdsPdf(b,{section8Only:true});
  assert.deepEqual(parsed.draft.h_statements,['H411','EUH208']);assert.deepEqual(parsed.draft.pictograms,['environment']);assert.equal(parsed.draft.signal_word,'');
  assert(!parsed.draft.ppe.includes('neoprene_gloves'));const out=await extractSupplierSummary(b,parsed.draft.name_en);
  assert.equal(out.state,'pâte');assert.equal(out.colour,'brun');assert.match(out.respiratory,/sauf en cas de formation d'aérosols/i);assert.match(out.fire,/inappropriés : Jet d'eau à grand débit/i);assert(out.firstAid.some(x=>/10 minutes/.test(x)));
 }
 console.log('Print parity: editable Excel and PDF same one-page layouts; conditional PPE, no borrowed H codes; machine summary and draft status — ALL PASS');
}
main().catch(e=>{console.error(e);process.exitCode=1});
