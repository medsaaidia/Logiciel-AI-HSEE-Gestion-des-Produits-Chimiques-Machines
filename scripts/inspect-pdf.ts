/* Inspect a PDF: pages + text. Usage: tsx scripts/inspect-pdf.ts <file.pdf> */
import { readFile } from 'node:fs/promises';
import { getDocumentProxy, extractText } from 'unpdf';

async function main() {
  const path = process.argv[2];
  if (!path) { console.error('usage: inspect-pdf.ts <file.pdf>'); process.exit(1); }
  const buf = await readFile(path);
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const { totalPages, text } = await extractText(pdf, { mergePages: false });
  console.log('pages:', totalPages, '| bytes:', buf.length);
  (text as string[]).forEach((t, i) => {
    console.log('===== PAGE ' + (i + 1) + ' =====');
    console.log(t);
  });
}

main().catch(e => { console.error('FATAL', e); process.exit(1); });
