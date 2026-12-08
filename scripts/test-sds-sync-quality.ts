import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { extractText, getDocumentProxy } from 'unpdf';
import { parseSdsText } from '../src/lib/sds-parse';
import { buildFdsSimplified } from '../src/lib/fds-simple';
import { signsForPpe } from '../src/lib/ppe-signs';

async function main() {
  const parsed = parseSdsText(`1. IDENTIFICATION OF THE SUBSTANCE\nProduct name: TEST\n2. HAZARDS IDENTIFICATION\nH225 Highly flammable liquid and vapour\n7. HANDLING AND STORAGE\nStore in a cool place.\n8. EXPOSURE CONTROLS / PERSONAL PROTECTION\nHand protection: nitrile, butyl and PVC gloves.\nEye protection: goggles.\n9. PHYSICAL AND CHEMICAL PROPERTIES\nAppearance: liquid\n10. STABILITY AND REACTIVITY\nStable`);
  const ppe: string[] = parsed.draft.ppe;
  assert(ppe.includes('nitrile_gloves') && ppe.includes('butyl_gloves') && ppe.includes('pvc_gloves') && ppe.includes('goggles'));
  assert(signsForPpe(ppe).includes('hands'));
  const chem = { ref: 'TEST', name_en: 'TEST', ppe: JSON.stringify(ppe), pictograms:'[]', h_statements:'[]', first_aid:'{}', emergency:'{}', sds_sync_warning:true };
  const pdf = await buildFdsSimplified(chem);
  assert.equal((await PDFDocument.load(pdf)).getPageCount(), 1);
  const text = (await extractText(await getDocumentProxy(pdf), { mergePages:true })).text;
  assert(/Nitrile/i.test(text) && /Butyle/i.test(text) && /PVC/i.test(text));
  assert(!/ISO M00[49]/.test(text));
  assert(/Données à vérifier/.test(text));
  assert(!/filtre de vapeurs organiques/.test(text));
  console.log('SDS sync quality: PPE types and multi-material gloves, safety notice, no ISO codes or unsupported respiratory recommendation, one-page PDF — ALL PASS');
}
main().catch(e => { console.error(e); process.exitCode=1; });
