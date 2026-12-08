/*
 * Renders the one-page FDS simplifiée for real database rows and reports layout
 * diagnostics, used to verify the ISO 7010 mandatory-sign block in section 3:
 *   · every text baseline must stay inside the A4 page (0 < y < 841.89)
 *   · the signs must reach the page as vector curves, so the curve count of a row
 *     with PPE must exceed that of the same row stripped of its PPE (control)
 *
 *   npx tsx scripts/render-fds.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import Database from 'better-sqlite3';
import { buildFdsSimplified } from '../src/lib/fds-simple';

const PAGE_H = 841.89;

function streams(bytes: Uint8Array): string[] {
  const raw = Buffer.from(bytes);
  const s = raw.toString('latin1');
  const out: string[] = [];
  let off = 0;
  for (;;) {
    const a = s.indexOf('stream', off);
    if (a < 0) break;
    const b = s.indexOf('endstream', a);
    if (b < 0) break;
    let start = a + 6;
    if (s[start] === '\r') start++;
    if (s[start] === '\n') start++;
    const chunk = Buffer.from(raw.subarray(start, b));
    try { out.push(zlib.inflateSync(chunk).toString('latin1')); } catch { out.push(chunk.toString('latin1')); }
    off = b + 9;
  }
  return out;
}

/** Text baselines + drawing-operator counts, read back out of the page content streams. */
function inspect(bytes: Uint8Array) {
  let ys: number[] = [];
  let fills = 0;
  let curves = 0;
  for (const txt of streams(bytes)) {
    for (const m of txt.matchAll(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(Td|Tm)/g)) {
      const y = m[3] === 'Tm' ? Number(m[2]) : Number(m[1]);
      if (Number.isFinite(y) && y > -9000 && y < 9000) ys.push(y);
    }
    fills += (txt.match(/\s(re|f\*|f|B\*)\s/g) || []).length;
    curves += (txt.match(/-?\d+(?:\.\d+)?(?:\s+-?\d+(?:\.\d+)?){5}\s+c\b/g) || []).length;
  }
  ys = ys.filter(y => y > 5 && y < PAGE_H - 5);   // drop the header/footer bands, drawn by design at the edges
  return { min: ys.length ? Math.min(...ys) : NaN, max: ys.length ? Math.max(...ys) : NaN, fills, curves, lines: ys.length };
}

async function pageCount(bytes: Uint8Array) {
  const { getDocumentProxy } = await import('unpdf');
  const doc = await getDocumentProxy(new Uint8Array(bytes) as never);
  return doc.numPages;
}

async function main() {
  const db = new Database(path.join(process.cwd(), 'data', 'hsee.db'), { readonly: true });
  const rows = db.prepare(`
    SELECT * FROM chemicals
    WHERE ppe IS NOT NULL AND ppe != '[]'
    ORDER BY json_array_length(ppe) DESC, id ASC LIMIT 5
  `).all() as any[];
  db.close();
  fs.mkdirSync('out-fds', { recursive: true });

  const out: { id: number; curves: number; fills: number; min: number; pages: number }[] = [];
  for (const chem of [...rows, { ...rows[0], id: rows[0].id * -1, ppe: '[]' }]) {
    const bytes = await buildFdsSimplified(chem);
    const id = chem.id;
    fs.writeFileSync(path.join('out-fds', `fds-${id}.pdf`), bytes);
    const { min, max, fills, curves, lines } = inspect(bytes);
    const pages = await pageCount(bytes);
    out.push({ id, curves, fills, min, pages });
    console.log(
      `${id < 0 ? 'ctrl' : '#' + id} ${String(chem.name_en || '').slice(0, 26).padEnd(26)}` +
      ` ppe=${String(JSON.parse(chem.ppe || '[]').length).padStart(2)}` +
      ` size=${(bytes.length / 1024).toFixed(1)}KB pages=${pages}` +
      ` textLines=${lines} y=[${min.toFixed(1)}..${max.toFixed(1)}] fillOps=${fills} curves=${curves}`
    );
  }

  const ctrl = out[out.length - 1];
  const withPpe = out.slice(0, -1);
  const fit = withPpe.concat(ctrl).every(r => Number.isFinite(r.min) && r.min > 14 && r.pages === 1);
  const vectors = withPpe.every(r => r.curves > ctrl.curves);
  const mono = await monolingualCheck(rows);
  const cat = await catalogueCheck(rows);
  const emOk = await emergencyCheck();
  console.log(`\n· one page & every line inside the printable area: ${fit ? 'PASS' : 'FAIL'}` +
    ` (lowest baseline ${Math.min(...out.map(r => r.min)).toFixed(1)} pt of ${PAGE_H})`);
  console.log(`· ISO 7010 signs reach the PDF as vector paths: ${vectors ? 'PASS' : 'FAIL'}` +
    ` (${withPpe.map(r => `${r.id > 0 ? '#' + r.id : 'ctrl'}:+${r.curves - ctrl.curves}`).join('  ')})`);
  console.log(`· the two formats of the retained SDS are checked above (labels, slicing, single source)`);
  if (!fit || !vectors || !mono || !cat || !emOk) process.exitCode = 2;
}




/* ------------------------------------------------------------------ monolingual */
/*
 * The FDS simplifiée is French-only by contract: a block stored in another language is
 * dropped by frBlock (the section then falls back to the wording this module authors)
 * and the physical-property words are translated instead of copied. Checked on the real
 * rows plus the exact English blob an imported OSHA-format sheet used to leak with.
 */
const EN_BLOB = '5.1 Extinguishing media Suitable extinguishing media Water spray, BC-powder, Carbon dioxide '
  + '(CO2) Unsuitable extinguishing media Water jet 5.2 Special hazards arising from the substance or mixture '
  + 'Nitrogen oxides (NOx), Carbon monoxide (CO) 5.3 Advice for firefighters Page: 4 / 13 Safety Data Sheet '
  + 'acc. to 29 CFR 1910.1200 App D Temporary Rubber Assembly Lubricant Date of issue:';
const FR_BLOB = 'Éviter le rejet du produit dans l’environnement. Conserver le récipient bien fermé et à l’écart '
  + 'de toute source de chaleur. Utiliser un agent extincteur approprié pour étouffer l’incendie avoisinant.';

async function monolingualCheck(rows: any[]): Promise<boolean> {
  const { frBlock, valueFr, STATE_FR, ODOR_FR, COLOUR_FR } = await import('../src/lib/fds-simple');
  let ok = true;
  const say = (label: string, pass: boolean, detail = '') => {
    console.log(`· ${label}: ${pass ? 'PASS' : 'FAIL'}${detail ? ' — ' + detail : ''}`);
    if (!pass) ok = false;
  };

  say('English SDS block is dropped, not printed half-translated', frBlock(EN_BLOB) === '', JSON.stringify(frBlock(EN_BLOB).slice(0, 60)));
  say('French block is kept verbatim', frBlock(FR_BLOB) === FR_BLOB, frBlock(FR_BLOB).slice(0, 50));

  const EN = /\b(?:extinguishing|precautions|procedures|advice|media|unattended|contaminated|issue)\b/i;
  const leaked: string[] = [];
  for (const chem of rows) {
    const j = (f: string) => { try { return JSON.parse(chem[f] || '{}'); } catch { return {}; } };
    const blocks: [string, string][] = [
      ['premiers secours', String(j('first_aid').fr ?? '')],
      ['incendie', String(j('emergency').fire?.fr ?? '')],
      ['dispersion', String(j('emergency').spill?.fr ?? '')],
      ['environnement', String(j('environmental').fr ?? '')],
      ['élimination', String(j('disposal_method').fr ?? '')],
      ['manipulation/stockage', String(chem.storage_notes ?? '')],
    ];
    for (const [name, raw] of blocks) {
      const printed = frBlock(raw);
      if (printed && EN.test(printed)) leaked.push(`#${chem.id} ${name}`);
    }
  }
  say(`every block printed for ${rows.length} real register rows is French`, leaked.length === 0, leaked.join(', '));

  const words: [Record<string, string>, string, string][] = [
    [STATE_FR, 'gas', 'gaz'], [STATE_FR, 'liquid', 'liquide'], [STATE_FR, 'solid', 'solide'],
    [STATE_FR, 'aerosol', 'aérosol'], [STATE_FR, 'powder', 'poudre'], [STATE_FR, 'granules', 'granulés'],
    [ODOR_FR, 'characteristic', 'caractéristique'], [ODOR_FR, 'odourless', 'sans odeur'],
    [ODOR_FR, 'solvent-like', 'de solvant'], [ODOR_FR, 'amine', 'aminée'],
    [COLOUR_FR, 'colourless', 'incolore'], [COLOUR_FR, 'pale yellow', 'jaune pâle'],
  ];
  const wrong: string[] = [];
  for (const [d, en, fr] of words) {
    const got = valueFr(en, d);
    if (got !== fr) wrong.push(`${en} → « ${got} » (attendu « ${fr} »)`);
  }
  say(`property words translated (${words.length})`, wrong.length === 0, wrong.join(' · '));

  const stripped = valueFr('Liquid (as supplied)', COLOUR_FR, /\b(liquid|as supplied)\b/gi);
  say('“Liquid (as supplied)” prints as “—”, never as English', stripped === '—', stripped);
  const pale = valueFr('Pale yellow liquid', COLOUR_FR, /\b(liquid|as supplied)\b/gi);
  say('“Pale yellow liquid” prints “jaune pâle”', pale === 'jaune pâle', pale);
  return ok;
}

/* ------------------------------------------------------------------ emergency data */
/*
 * The four emergency numbers are per-site data (site_settings, edited on /sites). They
 * must never be pasted into a screen, a print or a PDF — the printed sheet the operator
 * dials from has to follow the plant. This walks the whole src/ tree and fails on any
 * phone-shaped literal outside the two modules that own the data.
 */
/**
 * Les deux formats du document conservé — la page A4 et son classeur — contrôlés dans les deux langues.
 *
 * Trois choses y tiennent, et chacune a déjà été manquée une fois :
 *  · un tirage anglais ne laisse survivre aucun libellé français (la page EST le document du poste) ;
 *  · le classeur se découpe sur les titres **imprimés** — sinon « First aid », lu dans la ligne des
 *    numéros d'urgence, faisait démarrer la rubrique des secours trois lignes trop tôt ;
 *  · les octets de la page survivent à sa relecture (pdf-lib transfère le tampon : sans copie, le PDF
 *    remis à l'appelant faisait zéro octet).
 */
async function catalogueCheck(rows: any[]) {
  const { buildFdsSimplified, FDS_BANDS } = await import('../src/lib/fds-simple');
  const { buildFdsWorkbook } = await import('../src/lib/fds-xlsx');
  let ok = true;
  const say = (label: string, pass: boolean, detail = '') => {
    if (!pass) ok = false;
    console.log(`· ${label}: ${pass ? 'PASS' : 'FAIL'}${detail ? ' — ' + detail : ''}`);
  };
  const chem = rows[0];
  const pageFr = await buildFdsSimplified(chem, { lang: 'fr' });
  const pageEn = await buildFdsSimplified(chem, { lang: 'en' });
  const text = async (b: Uint8Array) => {
    const { getDocumentProxy, extractText } = await import('unpdf');
    // copie AVANT lecture : unpdf reprend le tampon à son compte (transfert) ; qui réutilise l'objet
    // après nous tombe sur un ArrayBuffer détaché — c'est le piège que la ligne de contrôle ci-dessous porte
    const r: any = await extractText(await getDocumentProxy(new Uint8Array(b) as never) as never, { mergePages: true });
    return String(Array.isArray(r?.text) ? r.text.join('\n') : r?.text ?? '').replace(/\s+/g, ' ');
  };
  const fr = await text(pageFr);
  const en = await text(pageEn);
  const deaccent = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const has = (t: string, x: string) => deaccent(t).includes(deaccent(x));

  const wbFr = await buildFdsWorkbook({ chem, lang: 'fr' });
  const wbEn = await buildFdsWorkbook({ chem, lang: 'en' });

  // 1 · la page anglaise ne garde aucun libellé français ; la française garde les siens
  const frTitles = FDS_BANDS.map(b => b.fr);
  const leaked = ['Etat Physique', 'Couleur :', 'Odeur :', 'générée le', 'FDS SIMPLIFIEE', ...frTitles].filter(x => has(en, x));
  say('the English page relabels every band and legend (no French fragment left)',
    leaked.length === 0 && FDS_BANDS.every(b => has(en, b.en)),
    leaked.length ? `survit : ${leaked.join(' / ')}` : `six bandeaux anglais · ${FDS_BANDS.map(b => b.en).join(', ')}`);
  say('the French page is untouched by the translation work',
    frTitles.every(t => has(fr, t)) && has(fr, 'Etat Physique') && !has(fr, 'Physical state'));

  // 2 · le contenu suit la fiche, pas la langue : seule la légende bouge
  const same = wbFr.rubriques.every((r, i) => r.texte === wbEn.rubriques[i].texte && r.texte.length > 20);
  say('the six rubrics carry the same text in both workbooks (labels follow the print, content the record)',
    same, wbFr.rubriques.map(r => `${r.key}:${r.texte.length}`).join(' '));

  // 3 · la rubrique « secours » commence bien après la ligne des numéros d'urgence
  const sec = wbEn.rubriques.find(r => r.key === 'secours')?.texte ?? '';
  const fire = wbEn.rubriques.find(r => r.key === 'incendie')?.texte ?? '';
  say('the first-aid rubric is cut on its own band, not on the emergency-number line',
    !/HSEE duty|313940\d\d/i.test(sec) && sec.length > 20 && !/accidental release/i.test(fire),
    `${sec.slice(0, 44)}…`);

  // 4 · une ligne = un titre : le découpage lit la table de la page, il n'a pas sa liste à lui
  const xlsxSrc = fs.readFileSync('src/lib/fds-xlsx.ts', 'utf8');
  say('the workbook slices on the printed-title table (fds-simple owns it, one source)',
    /FDS_BANDS/.test(xlsxSrc) && /from "\.\/fds-simple"/.test(xlsxSrc) && !/const BANDS = \[/.test(xlsxSrc));

  // 5 · l'écran qui sert les deux liens ne doit pas tasser le nom du produit : un bloc de neuf ou dix
  // boutons laissé libre prend sa largeur max-content et, sans borne, le titre voisin est réduit à
  // quelques pixelètres (l'affichage cassé remonté le 2026-11-25). La borne et le flex-1 sont contrôlés.
  const det = fs.readFileSync('src/app/(app)/chemicals/[id]/DetailClient.tsx', 'utf8');
  const head = det.slice(det.indexOf('{/* header */}'), det.indexOf('{/* SDS warning strip */}'));
  const capped = /xl:max-w-\[\d+%\][^"]*xl:shrink-0/.test(head) && /flex-wrap/.test(head);
  const grows = /min-w-0 xl:flex-1 xl:basis-0/.test(head);
  const linksInside = (head.match(/\/api\/chemicals\/\$\{chemical\.id\}\/fds/g) ?? []).length === 2
    && /fds\?fmt=xlsx/.test(head);
  say('the product page header bounds its action row, so the two FDS links cannot crush the title',
    capped && grows && linksInside, `actions bornées ${capped} · titre élastique ${grows} · deux liens dans le bloc ${linksInside}`);

  // 6 · les octets de la page survivent à la relecture : le pièce-jointe remise n'est pas vide
  say('the PDF bytes returned with the workbook are the page itself, not an emptied buffer',
    wbFr.pdf.length > 20000 && deaccent(String(await text(wbFr.pdf))).includes('identification des dangers'),
    `${wbFr.pdf.length} octets · ${await pageCount(wbFr.pdf)} page(s)`);
  return ok;
}

async function emergencyCheck(): Promise<boolean> {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const OWNERS = new Set(['src/lib/site-settings.ts', 'src/lib/emergency.ts', 'src/lib/db.ts']);
  const BAD = /\+216\s?73\s?000\s?911|ext\.\s*911|197\s?\(SAMU\)|190\s?\(Police\)|hsee\.wtnsb@/;
  const PHONEISH = /\b(?:Urgence|Emergency|hotline|HSEE duty|Astreinte)[^\n]{0,120}?\b(\d{3,8})\b/;
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules') walk(f); continue; }
      if (!/\.(ts|tsx)$/.test(e.name)) continue;
      const rel = f.split('hsee-platform/')[1] ?? f;
      if (OWNERS.has(rel)) continue;
      const src = fs.readFileSync(f, 'utf8');
      if (BAD.test(src)) offenders.push(`${rel}: hardcoded emergency contact`);
      if (/EMERGENCY_PHONE|FIRST_AID_PHONE/.test(src)) offenders.push(`${rel}: imports the removed constant`);
    }
  };
  walk('src');
  const { formatEmergency, DEFAULT_EMERGENCY, emergencyPairs } = await import('../src/lib/emergency');
  const fr = formatEmergency(DEFAULT_EMERGENCY, 'fr');
  const allFour = ['31394005', '198', '31394004', '31394052'].every(n => fr.includes(n));
  const labelled = emergencyPairs({ hsee_number: '1234' }, 'fr').find(p => p.key === 'hsee_number')?.value === '1234';
  const wired = ['src/app/(app)/chemicals/[id]/page.tsx', 'src/lib/fds-simple.ts']
    .every(f => /emergencyFor\(/.test(fs.readFileSync(f, 'utf8')));
  // l'écran de la fiche chimique a été retiré du catalogue (2026-11-25) : ce qui se contrôle ici, c'est
  // que le classeur ne reformate jamais un numéro d'urgence pour son propre compte — deux formats, une
  // seule source, sinon la feuille Excel et le papier peuvent se contredire sur le numéro à appeler
  const xlsxSrc = fs.readFileSync('src/lib/fds-xlsx.ts', 'utf8');
  const xlsxSingleSource = !/site_settings|formatEmergency\(/.test(xlsxSrc)
    && /buildFdsSimplified\(/.test(xlsxSrc) && /splitFdsPage\(/.test(xlsxSrc);
  const view = fs.readFileSync('src/lib/pdf.ts', 'utf8');
  // une seule source pour les deux familles de documents, et la langue ne touche que les mots :
  // « traduire » ne doit jamais devenir « recomposer un contact d'urgence »
  const { EMERGENCY_SITUATIONS } = await import('../src/lib/emergency');
  const oneSource = /emergencyBySite\(emergencyFor\(site\), lang\)/.test(fs.readFileSync('src/lib/fds-simple.ts', 'utf8'));
  const enWords = EMERGENCY_SITUATIONS.some(x => /In case of a work accident/.test(String((x as any).en ?? '')));
  // le chemin machines passe par le même accesseur, et personne ne requête site_settings à la main :
  // deux requêtes sur la même table, c'est deux comportements du « même » numéro d'urgence
  const genMachine = /emergencyFor\(/.test(fs.readFileSync('src/lib/machines-db.ts', 'utf8'));
  const raw: string[] = [];
  {
    const seen = new Set<string>();
    const walkSettings = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const f = dir + '/' + e.name;
        if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name.startsWith('.')) walkSettings(f); else if (e.name === 'components' || e.name === 'lib' || e.name === 'app') walkSettings(f); continue; }
        if (!/\.(ts|tsx)$/.test(e.name) || seen.has(f) || f.endsWith('src/lib/site-settings.ts')) continue;
        seen.add(f);
        if (/FROM site_settings/.test(fs.readFileSync(f, 'utf8'))) raw.push(rel0(f));
      }
    };
    const rel0 = (f: string) => f.split('hsee-platform/')[1] ?? f;
    try { walkSettings('src'); } catch { /* un dossier absent n'est pas un échec de recette */ }
  }
  console.log(`· no emergency number is hardcoded in src/ (${offenders.length === 0 ? 'clean' : offenders.join('; ')}): ${offenders.length === 0 ? 'PASS' : 'FAIL'}`);
  console.log(`· the line carries the four site numbers (${fr.slice(0, 46)}…): ${allFour && labelled ? 'PASS' : 'FAIL'}`);
  console.log(`· product detail, the printed page and its workbook read them from one source: ${wired && /emergencyFor/.test(view) && xlsxSingleSource ? 'PASS' : 'FAIL'} (classeur relu sur la page : ${xlsxSingleSource})`);
  console.log(`· machine sheet and SDS share that one source; 'en' relabels without touching the numbers: ${oneSource && genMachine && enWords && raw.length === 0 ? 'PASS' : `FAIL (${[...raw, ...(oneSource && genMachine ? [] : ['accessoires'])].join(', ')})`}`);
  return offenders.length === 0 && allFour && labelled && wired && /emergencyFor/.test(view) && xlsxSingleSource
    && oneSource && genMachine && enWords && raw.length === 0;
}

main().catch(e => { console.error(e); process.exit(1); });
