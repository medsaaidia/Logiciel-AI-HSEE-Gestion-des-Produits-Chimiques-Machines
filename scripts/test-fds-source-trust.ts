import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { extractText, getDocumentProxy } from 'unpdf';
import { extractSupplierSummary } from '../src/lib/sds-source';
import { extractSdsLayout } from '../src/lib/sds-layout';
import { isWorkbookReference, isGeneratedReferenceText } from '../src/lib/sds-reference';
import { buildFdsPrintWorkbook } from '../src/lib/fds-print-workbook';
import { printWorkbookPdf } from '../src/lib/xlsx-print-pdf';
const pdfText=async(pdf:Uint8Array)=>String((await extractText(await getDocumentProxy(Uint8Array.from(pdf)),{mergePages:true})).text);
async function makeEnglishSds(demo=false){
 const lines=[
 '1. IDENTIFICATION OF THE SUBSTANCE','Product name: TEST 345',
 '2. HAZARDS IDENTIFICATION','H225 Highly flammable liquid and vapour.',
 '3. COMPOSITION / INFORMATION ON INGREDIENTS','No ingredients listed.',
 '4. FIRST-AID MEASURES','Inhalation: Move to fresh air; call a doctor if symptoms persist.','Skin contact: Remove clothing; wash skin with water.','Eye contact: Rinse cautiously for 15 minutes.','Ingestion: Do not induce vomiting; seek medical attention.',
 '5. FIREFIGHTING MEASURES','Suitable extinguishing media: Carbon dioxide or foam.','Unsuitable extinguishing media: Water jet.','Special protective equipment: Use breathing apparatus.',
 '6. ACCIDENTAL RELEASE MEASURES','Environmental precautions: Prevent entry into drains.','Cleanup: Absorb with inert material.',
 '7. HANDLING AND STORAGE','Safe handling: Avoid breathing vapour and keep away from ignition sources.','Storage conditions: Keep in a cool, ventilated place.','Incompatible materials: Strong oxidizers.',
 '8. EXPOSURE CONTROLS / PERSONAL PROTECTION','Respiratory: Wear a respirator if ventilation is insufficient.','Hand protection: Wear nitrile gloves.','Eye protection: Wear safety goggles.','Body: Wear protective clothing.',
 '9. PHYSICAL AND CHEMICAL PROPERTIES','Physical state: liquid','Colour: colourless','Odour: characteristic','10. STABILITY AND REACTIVITY','Stable under normal conditions.',
 '11. TOXICOLOGICAL INFORMATION','No data.','12. ECOLOGICAL INFORMATION','No data.','13. DISPOSAL CONSIDERATIONS','Dispose of safely.',
 '14. TRANSPORT INFORMATION','UN number: 1234.','15. REGULATORY INFORMATION','See label.','16. OTHER INFORMATION',demo ? 'This simplified document is generated for demonstration purposes inside the LEONI HSEE platform.' : 'Supplier issue, product TEST 345.'
 ];
 const d=await PDFDocument.create(),font=await d.embedFont(StandardFonts.Helvetica);let page=d.addPage([595,842]),y=810;
 for(const l of lines){if(y<35){page=d.addPage([595,842]);y=810;}page.drawText(l,{x:35,y,size:9,font});y-=16;}
 return Buffer.from(await d.save());
}
(async()=>{
 assert(isWorkbookReference({title:'Rust Loosener and Contact Spray — Safety Data Sheet (workbook reference)'}));
 assert(isGeneratedReferenceText('This simplified document is generated for demonstration purposes inside the LEONI HSEE platform.'));
 assert(!isWorkbookReference({title:'WEICON Rust Loosener Safety Data Sheet'}));
 const reference=await extractSupplierSummary(await makeEnglishSds(true),'TEST 345'); assert(reference.referenceOnly);
 const actual=await makeEnglishSds();const layout=await extractSdsLayout(actual);assert(layout.lines.some(line=>line.y>0),'layout retains PDF coordinates, not fallback text');
 const src=await extractSupplierSummary(actual,'TEST 345');assert.equal(src.language,'en');assert(!src.referenceOnly);
 assert.match(src.handling,/Avoid breathing vapour/);assert.match(src.storage,/cool, ventilated/);assert.match(src.hands,/nitrile gloves/);assert.match(src.respiratory,/if ventilation is insufficient/);assert.match(src.fire,/Water jet/);assert.match(src.spill,/drains/);assert(src.firstAid.some(x=>/15 minutes/.test(x)));assert.equal(src.state,'liquid');assert.equal(src.colour,'colourless');
 const chem={name_fr:'TEST 345',ref:'T345',site_code:'WTNSB',sds_source:{...src,hazards:['H225'],pictograms:['flame'],ppe:['respiratory_general','nitrile_gloves','goggles']},sds_source_name:'official-test.pdf'};
 const x=await buildFdsPrintWorkbook(chem);const w=new ExcelJS.Workbook();await w.xlsx.load(x.buffer as any);let text=await pdfText(await printWorkbookPdf(x.buffer));
 assert.match(text,/anglais non traduits/i);for(const t of ['nitrile','if ventilation is insufficient','Water jet','15 minutes'])assert(text.includes(t),t);
 assert(!/protection respiratoire.*obligatoire/i.test(text));assert.equal(w.worksheets[0].getImages().length,6); // 1 GHS + 2 PPE + 3 informational
 const empty=await buildFdsPrintWorkbook({ref:'2025-13',name_fr:'Rust Loosener and Contact Spray',site_code:'WTNSB',sds_reference_only:true,h_statements:'["H222"]',pictograms:'["flame"]'});
 const x2=new ExcelJS.Workbook();await x2.xlsx.load(empty.buffer as any);const ws=x2.worksheets[0];assert.match(String(ws.getCell('A4').value),/DÉMONSTRATION/);assert.match(ws.getCell('C11').text,/Information non identifiée/);assert.match(String(ws.getCell('A20').value),/NE PAS AFFICHER/);assert.equal(ws.getImages().length,3);
 const noExtract=await buildFdsPrintWorkbook({ref:'T',site_code:'WTNSB',sds_source:{language:'en',hazards:[],pictograms:[],ppe:[]}});const w3=new ExcelJS.Workbook();await w3.xlsx.load(noExtract.buffer as any);assert.match(w3.worksheets[0].getCell('C11').text,/Information non identifiée/);
 console.log('PASS: FDS de démonstration signalée, extraction anglaise étiquetée et conditions préservées, EPI manquant non silencieux, PDF/Excel');
})().catch(e=>{console.error(e);process.exitCode=1;});
