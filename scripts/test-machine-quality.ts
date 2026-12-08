import assert from 'node:assert/strict';
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { getDocumentProxy, extractText } from 'unpdf';
import { buildPostePdf, buildPosteWorkbook } from '../src/lib/machine-export';
import { workstationHazardGroups } from '../src/lib/poste-workbook';
import ExcelJS from 'exceljs';
import { printWorkbookPdf } from '../src/lib/xlsx-print-pdf';
import { readManual, analyseManual, buildFiche } from '../src/lib/machine-gen';
import { readNameplate } from '../src/lib/nameplate';

async function main() {
  const reading = await readManual(Buffer.from([
    'MODELE SERIES 2000',
    'DESCRIPTION REFERENCE QTE FABRICANT REFERENCE PIECE',
    'Année de fabrication : 2019',
    'Copyright 2017, all rights reserved by the manufacturer.',
    'Le collet réflecteur est situé sur le poinçon de la presse.',
    'Utiliser un filtre tel que ceux qui servent en peinture.',
    '♦ Utilisez toujours des lunettes de protection quand vous travaillez.',
    'L’opérateur doit impérativement porter des protections auditives.',
    '• Tester le système de sécurité tous les jours.',
    'Etiquette de point de pincement : garder les mains éloignées.',
  ].join('\n')), 'text/plain');
  const plate = readNameplate(reading);
  assert.equal(plate.proposals.model, 'SERIES 2000');
  assert.equal(plate.proposals.manufacturer, undefined);
  assert.equal(plate.proposals.products_handled, undefined);
  assert.equal(plate.year_installed, null);
  assert(!plate.hazard_sources.includes('électrique HT'));
  const prose = await readManual(Buffer.from('Please keep the equipment clear while the system is operating normally.'), 'text/plain');
  const a = analyseManual('autre', prose);
  assert(!a.risks.some(r => r.key === 'electrical' && r.evidences.length));
  assert(!a.risks.some(r => r.key === 'noise_vibration' && r.evidences.length));
  assert(a.risks.every(r => r.level === 'a_confirmer'));
  const machine = { ref:'ZZ-TEST', name:'PRESSE LONGUE POUR VÉRIFICATION SÉCURITÉ SERIES 2000', family:'presses', site_code:'WTNSB', manufacturer:'PennEngineering', model:'SERIES 2000', position:'Zone de test' };
  const fiche = buildFiche({ machine, manual: reading, manualDoc:{id:1,title:'Manuel de test',file_name:'test.pdf'},engine:'test',extras:{products:[]} });
  assert(fiche.prevention.every(p => p.origin !== 'manuel'));
  assert(fiche.risks.find(r=>r.key==='mechanical')?.evidences.some(e=>/pincement/i.test(e.line)), 'specific pinch warning should be cited');
  const pressGroups=workstationHazardGroups(fiche,false,machine);
  assert(pressGroups.groups.some(g=>g.sign==='hand' && g.labels.some(x=>/Pincement.*écrasement/.test(x))), 'press hand crushing must be prominent');
  assert(fiche.poste.particulieres.some(p => p.origin === 'manuel' && /manuel p\. 1/.test(p.text)));
  assert(fiche.poste.ppeCells.some(p => p.sign === 'eyes'));
  assert(fiche.poste.ppeCells.some(p => p.sign === 'ears'));
  assert(fiche.poste.ppeCells.filter(p => p.label !== 'RAS').every(p => !p.standard));
  fiche.poste.hazards = Array.from({length:34},(_,i)=>`Danger candidat ${i+1}`);
  fiche.poste.hazard_signs = Array.from({length:34},()=>null);
  fiche.poste.particulieres = Array.from({length:12},(_,i)=>({text:`Instruction de sécurité numéro ${i+1} à relire attentivement et vérifier au poste avant toute utilisation.`, origin:'famille',for_risk:''}));
  fiche.poste.description = 'Description longue à vérifier avec le responsable de ligne et les opérateurs au poste';
  fiche.poste.descriptionSource = 'case description du dossier machine';
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlH8AAAAASUVORK5CYII=', 'base64');
  const bytes = await buildPostePdf({fiche,meta:{machine,source:'test',generatedAt:'test',by:'test'},photo:{bytes:png,type:'png'}});
  const pdf = await PDFDocument.load(bytes);
  assert(pdf.getPageCount() >= 1);
  const images = pdf.context.enumerateIndirectObjects().filter(([,o]) => o instanceof PDFRawStream && String(o.dict.get(PDFName.of('Subtype'))) === '/Image');
  assert(images.length > 0, 'photo must actually be embedded in the PDF');
  const proxy = await getDocumentProxy(Uint8Array.from(bytes));
  const text = await extractText(proxy, {mergePages:true});
  assert(!String(text.text).includes('photo non imprimée'));
  assert(!String(text.text).includes('vérifié au poste, rien à signaler'));
  const page = await proxy.getPage(1);
  const content = await page.getTextContent();
  const items: any[] = content.items;
  const label = items.find(x => x.str === 'Description de poste :');
  const value = items.find(x => String(x.str).startsWith('Description longue'));
  assert(label && value, 'identification label and value should be on first page');
  assert(value.transform[4] >= label.transform[4] + label.width + 3, 'label and value must not overlap');
  const groups = workstationHazardGroups({poste:{hazards:['Danger A','Danger B','Danger C'],hazard_signs:['laser','laser','voltage']}});
  assert.deepEqual(groups.groups.map(g=>[g.sign,g.labels.length]),[['laser',2],['voltage',1]], 'same signs must group, custom sign preserved');
  const exportXlsx = await buildPosteWorkbook({fiche,meta:{machine,source:'test',generatedAt:'test',by:'test'},photo:{bytes:png,type:'png'}});
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(exportXlsx.buffer as any);
  assert.equal(wb.worksheets.length,2);
  const sheet=wb.worksheets[0], details=wb.worksheets[1];
  assert.equal(sheet.pageSetup.fitToWidth,1); assert.equal(sheet.pageSetup.fitToHeight,1);
  assert.equal(sheet.pageSetup.orientation,'portrait'); assert.equal(sheet.pageSetup.printArea,'A1:L39');
  assert(sheet.getImages().length >= 3, 'photo and pictograms should be embedded');
  assert(String(sheet.getCell('A21').value).includes('RISQUE CHIMIQUE'));
  assert(String(sheet.getCell('A22').value).includes('ne signifie pas absence de risque'));
  // Native offsets are EMUs. A pictogram must not collapse to a thin sliver.
  const anchor:any=sheet.getImages()[1].range;
  const widthEmu=(anchor.br.nativeCol-anchor.tl.nativeCol)*(8.3*7+5)*9525 + anchor.br.nativeColOff-anchor.tl.nativeColOff;
  assert(widthEmu > 70*9525 && widthEmu < 90*9525, `pictogram physical width ${widthEmu/9525}px`);
  const withChemical:any=JSON.parse(JSON.stringify(fiche));
  withChemical.poste.produits=[{name:'Produit test',ref:'X',hazard:'inflammable'}];
  const chemBook=new ExcelJS.Workbook(); await chemBook.xlsx.load((await buildPosteWorkbook({fiche:withChemical,meta:{machine,source:'test',generatedAt:'test',by:'test'}})).buffer as any);
  assert(String(chemBook.worksheets[0].getCell('A22').value).includes('Produit test'));
  const many:any=JSON.parse(JSON.stringify(fiche));
  const keys=['flame','flame_over_circle','corrosion','skull','exclamation','gas_cylinder','health','environment','explosive'];
  many.poste.produits=Array.from({length:6},(_,i)=>({id:i+1,name:`Produit ${i+1}`,ref:`P${i+1}`,pictograms:keys,source_verified:true,source:'FDS fournisseur'}));
  const manyOutput=await buildPosteWorkbook({fiche:many,meta:{machine,source:'test',generatedAt:'test',by:'test'}});
  const manyBook=new ExcelJS.Workbook();await manyBook.xlsx.load(manyOutput.buffer as any);
  assert(manyBook.worksheets[0].getImages().length>=54,'all nine pictograms for all six products are embedded');
  for(let i=0;i<6;i++)assert(manyBook.worksheets[0].getCell(`A${22+i}`).text.includes(`Produit ${i+1}`));
  const manyPdf=await printWorkbookPdf(manyOutput.buffer);assert.equal((await PDFDocument.load(manyPdf)).getPageCount(),1);
  const manyText=String((await extractText(await getDocumentProxy(Uint8Array.from(manyPdf)),{mergePages:true})).text);assert(manyText.includes('Produit 6'));assert(!manyText.includes('Texte raccourci ou caractères non pris en charge'));
  const rows:string[]=[]; details.eachRow(r=>rows.push(String(r.getCell(4).value ?? '')));
  assert(rows.some(r=>r.includes('Danger candidat 34')), 'all original hazards must remain in details');
  assert(rows.some(r=>r.includes('Instruction de sécurité numéro 12')), 'overflow instructions must remain in details');
  assert(String(sheet.getCell('A37').value).includes('NON EXHAUSTIVE'));
  assert(String(sheet.getCell('A39').value).includes('hors synthèse'));
  assert(String(sheet.getCell('J1').value).includes('BROUILLON'));
  console.log('Machine quality: source guards, PDF layout, 1-page Excel, grouping, image embedding and details — ALL PASS');
}
main().catch(e => { console.error(e); process.exitCode = 1; });
