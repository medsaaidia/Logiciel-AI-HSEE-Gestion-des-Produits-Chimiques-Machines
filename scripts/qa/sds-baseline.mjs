/**
 * Measurement harness: how much of a real SDS does the CURRENT detector see?
 * Prints per-file page count, extractable characters, the length of the
 * heading chain splitSections() would build, and the H-codes present.
 *
 *   node scripts/qa/sds-baseline.mjs [dir-with-pdfs]
 */
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] || new URL('../../data', import.meta.url).pathname;
const { extractText, getDocumentProxy } = await import('unpdf');

/* the current detector, verbatim from src/lib/sds-parse.ts */
const SECTION_KEYS = [
  [1, /identification\s+of\s+the\s+substance|identification de la substance|substance\s*\/\s*preparation/i],
  [2, /hazards?\s+identification|identification des dangers/i],
  [3, /composition\s*(?:\/|and|et)?\s*information|composition de la substance|composition\s*\/\s*information/i],
  [4, /first[\s-]?aid|premiers secours/i],
  [5, /fire[\s-]?fighting|lutte anti[\s-]?incendie/i],
  [6, /accidental release|interventions d'urgence|interventions d’urgence/i],
  [7, /handling and storage|manipulation et stockage/i],
  [8, /exposure controls|contrôles d'exposition|contrôles d’exposition/i],
  [9, /physical and chemical|propriétés physiques et chimiques|propriétés physico/i],
  [10, /stability and reactivity|stabilité/i],
  [11, /toxicological|toxicologie/i],
  [12, /ecological|écologique|écologie/i],
  [13, /disposal considerations|disposal|élimination|elimination/i],
  [14, /transport information|transport/i],
  [15, /regulatory information|réglementaire|reglementaire/i],
  [16, /other information|autres informations/i],
];

function detect(txt) {
  const lines = txt.split(/\r?\n/);
  const cand = {};
  lines.forEach((line, i) => {
    if (/\.{3}/.test(line)) return;
    const m = line.match(/^\s*(\d{1,2})[.)]\s+/);
    const num = m ? Number(m[1]) : null;
    for (const [n, re] of SECTION_KEYS) {
      const numberedOk = num === n && re.test(line);
      const namedOk = !num && re.test(line) && line.trim().length < 90 && /^\s*[A-Za-zÀ-ÿ]/.test(line);
      if (numberedOk || namedOk) { (cand[n] ??= []).push(i); break; }
    }
  });
  let best = [];
  let bestScore = -1;
  const starts1 = cand[1]?.length ? cand[1] : [0];
  for (const s1 of starts1) {
    const chain = [s1];
    let prev = s1;
    for (let n = 2; n <= 16; n++) {
      const next = (cand[n] ?? []).find((li) => li > prev + 1);
      if (next === undefined) break;
      chain.push(next);
      prev = next;
    }
    const score = chain[chain.length - 1] - chain[0];
    if (score > bestScore) { bestScore = score; best = chain; }
  }
  return best.length;
}

const files = fs.readdirSync(dir).filter((f) => /\.pdf$/i.test(f)).sort();
console.log(`${'file'.padEnd(20)} ${'pg'.padStart(3)} ${'chars'.padStart(7)} ${'ch/pg'.padStart(6)} ${'chain'.padStart(6)}  H-codes found`);
for (const f of files) {
  const buf = fs.readFileSync(path.join(dir, f));
  let txt = '';
  let pages = 0;
  try {
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    pages = pdf.numPages;
    txt = String((await extractText(pdf, { mergePages: true })).text ?? '');
  } catch (e) {
    console.log(`${f.padEnd(20)}  ERROR ${e.message}`);
    continue;
  }
  const codes = [...new Set(txt.match(/\bH[234]\d{2}[A-Z]?\b/g) ?? [])];
  const known = JSON.parse(process.env.KNOWN ?? '[]');
  const missing = codes.filter((c) => !known.includes(c));
  console.log(
    `${f.padEnd(20)} ${String(pages).padStart(3)} ${String(txt.length).padStart(7)} ` +
    `${String(Math.round(txt.length / Math.max(pages, 1))).padStart(6)} ${String(detect(txt) + '/16').padStart(6)}  ` +
    `${codes.length} codes, ${missing.length} outside dictionary${missing.length ? ' → ' + missing.slice(0, 8).join(',') : ''}`,
  );
}
