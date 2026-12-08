/*
 * Récupérer la figure d'une page de manuel, plutôt que de redemander une photo.
 *
 * Le besoin est celui de l'annexe 5 : la page au poste montre une photo de la machine, annotée des
 * deux repères d'arrêt d'urgence et de mise en marche. Sur le terrain, cette photo existe déjà le
 * plus souvent… dans le manuel du fournisseur, en figure. Plutôt que de faire un écran de plus, la
 * plateforme va chercher l'image *dans* le PDF : pdf-lib expose les XObjects d'image de la page, et
 * deux formats se rencontrent dans les manuels exportés depuis Word ou depuis un scanner — JPEG
 * (DCTDecode) et TIFF (CCITT/flate). Le JPEG est ré-embarqué tel quel, sans ré-encodage : une image
 * de sécurité recodée perd ses détails, et l'opérateur ne peut pas vérifier ce qu'il affiche.
 *
 * Rien n'est inventé : si la page ne porte aucune image exploitable, la fonction le dit avec le
 * compte rendu de ce qu'elle a trouvé, et l'écran propose alors de téléverser la photo.
 */

import { inflateSync } from "node:zlib";
import { PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef, PDFStream, PDFNumber } from "pdf-lib";

export interface FigureCandidate {
  index: number;
  kind: "jpeg" | "png";
  bytes: Uint8Array;
  width: number;
  height: number;
  filter: string;
}

export interface FigureReport {
  page: number;
  pages: number;
  candidates: FigureCandidate[];
  /** Ce qui a été écarté, et pourquoi — pour que l'absence se lise, pas pour qu'elle se devine. */
  skipped: { index: number; filter: string; why: string }[];
}

const MAX_EDGE = 1600;

/** La page elle-même, par numéro de feuillet (1-based) — un numéro hors bornes est une erreur, pas un repli. */
export function resolvePageNo(pages: number, asked: number) {
  const n = Math.trunc(Number(asked));
  if (!Number.isFinite(n) || n < 1 || n > pages) return null;
  return n;
}

/**
 * Les XObjects d'image de la page. Les dictionnaires d'un PDF sont remplis de références indirectes :
 * il faut les déréférencer dans le contexte du document (`context.lookupMaybe`) avant de pouvoir lire
 * `/Subtype /Image`, sinon on ne trouve jamais rien — c'est ce que la première version de cette
 * fonction donnait sur tous les manuels : zéro image. `PDFDict#entries` rend un tableau de paires
 * `[PDFName, PDFObject]`, pas une Map : le buteur d'itération est donc indexé, pas `(valeur, clé)`.
 */
function imageXObjects(doc: PDFDocument, pageIndex: number) {
  const page = doc.getPage(pageIndex);
  const ctx = doc.context;
  const found: { name: string; stream: PDFRawStream; dict: PDFDict }[] = [];
  const res = page.node.lookupMaybe(PDFName.of("Resources"), PDFDict);
  const xo = res?.lookupMaybe(PDFName.of("XObject"), PDFDict);
  if (!xo) return found;
  // `lookupMaybe(value, Type)` LANCE une erreur quand l'objet existe mais n'est pas du type attendu :
  // un XObject d'image est un flux, pas un dictionnaire. On déréférence donc nu, puis on trie.
  for (const [key, value] of xo.entries()) {
    let obj: unknown;
    try { obj = value instanceof PDFRef ? ctx.lookup(value) : value; } catch { continue; }
    if (!(obj instanceof PDFDict) && !(obj as any)?.dict) continue;
    const dict: PDFDict = (obj as any).dict ?? obj;
    const subtype = String(dict.lookup(PDFName.of("Subtype")) ?? "").replace(/^\//, "");
    if (subtype !== "Image") continue;
    found.push({ name: String(key).replace(/^\//, ""), stream: obj as PDFRawStream, dict });
  }
  return found;
}

function num(dict: PDFDict | undefined, name: any, fallback = 0) {
  const v = dict?.get(name);
  if (v instanceof PDFNumber) return v.asNumber();
  const raw = Number(String(v ?? "").trim());
  return Number.isFinite(raw) ? raw : fallback;
}

function filterOf(dict: PDFDict | undefined) {
  return String(dict?.get(PDFName.of("Filter")) ?? "").replace(/\//g, "");
}

function toPng(raw: Uint8Array, w: number, h: number, colors: number): Uint8Array {
  /* PNG 8 bits sans compression : l'entête est écrit à la main (pdf-lib ne sait pas encoder un PNG),
   * et le rendu reste un fichier, pas un tableau de pixels à recoller dans l'application. */
  const ch = colors === 1 ? 1 : 3;
  const stride = w * ch;
  const data = new Uint8Array((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    data[y * (stride + 1)] = 0;
    if (colors === 1) {
      for (let x = 0; x < w; x++) data[y * (stride + 1) + 1 + x] = raw[y * w + x] ?? 0;
    } else {
      data.set(raw.subarray(y * stride, y * stride + stride), y * (stride + 1) + 1);
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Uint8Array) => {
    let c = 0xffffffff;
    for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, body: Uint8Array) => {
    const len = new Uint8Array(4);
    new DataView(len.buffer).setUint32(0, body.length);
    const t = new Uint8Array([...len, ...new TextEncoder().encode(type), ...body]);
    const c = new Uint8Array(4);
    new DataView(c.buffer).setUint32(0, crc(t.subarray(4)));
    return [...len, ...body, ...c, ...new Uint8Array(0)].length === 0 ? [] : [t, c];
  };
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w); dv.setUint32(4, h);
  ihdr[8] = 8; ihdr[9] = colors === 1 ? 0 : 2;
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    ...chunk("IHDR", ihdr), ...chunk("IDAT", deflateSyncLite(data)), ...chunk("IEND", new Uint8Array(0)),
  ];
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

function deflateSyncLite(b: Uint8Array) {
  // zlib.deflateSync est synchrone et sans dépendance ; l'import direct garde le module isomorphe
  const { deflateSync } = require("node:zlib") as typeof import("node:zlib");
  return new Uint8Array(deflateSync(b, { level: 6 }));
}

/** L'image d'une page, choisie sur la surface affichée — la plus grande est la figure, les autres sont des logos. */
export async function extractPageFigure(bytes: Uint8Array | Buffer, pageIndex: number): Promise<FigureReport> {
  const doc = await PDFDocument.load(Uint8Array.from(bytes), { ignoreEncryption: true });
  const pages = doc.getPageCount();
  const no = resolvePageNo(pages, pageIndex);
  const report: FigureReport = { page: no ?? 0, pages, candidates: [], skipped: [] };
  if (no === null) throw new RangeError(`Numéro de page hors du document : ${pageIndex} (le manuel en compte ${pages})`);
  const at = no - 1;
  for (const { name, stream, dict } of imageXObjects(doc, at)) {
    const filter = filterOf(dict as PDFDict);
    const w = num(dict, PDFName.of("Width")), h = num(dict, PDFName.of("Height"));
    const bpc = num(dict, PDFName.of("BitsPerComponent"), 8);
    const colors = num(dict, PDFName.of("ColorSpace"), 3) === 1 ? 1 : 3;
    const idx = report.candidates.length + report.skipped.length;
    if (!w || !h) { report.skipped.push({ index: idx, filter: filter || "?", why: "dimensions illisibles" }); continue; }
    if (Math.max(w, h) > MAX_EDGE * 3) { report.skipped.push({ index: idx, filter, why: `image de ${w}×${h} trop grande pour la page A4` }); continue; }
    let raw: Uint8Array;
    try {
      raw = (stream as any).decode ? (stream as any).decode() : stream.getContents();
    } catch {
      report.skipped.push({ index: idx, filter: filter || "?", why: "contenu de flux illisible" });
      continue;
    }
    if (filter === "DCTDecode") {
      report.candidates.push({ index: idx, kind: "jpeg", bytes: raw, width: w, height: h, filter });
      continue;
    }
    if (filter === "FlateDecode" || filter === "LZWDecode") {
      if (filter === "LZWDecode") { report.skipped.push({ index: idx, filter, why: "LZW non décodé — téléverser la figure en image" }); continue; }
      if (bpc !== 8) { report.skipped.push({ index: idx, filter, why: `${bpc} bits par composante non pris en charge` }); continue; }
      try {
        const decoded = new Uint8Array(inflateSync(raw));
        report.candidates.push({ index: idx, kind: "png", bytes: toPng(decoded, w, h, colors), width: w, height: h, filter });
      } catch (e) {
        report.skipped.push({ index: idx, filter, why: `flate défectueux (${(e as Error).message.slice(0, 40)})` });
      }
      continue;
    }
    report.skipped.push({ index: idx, filter: filter || "aucun", why: "encodage d'image non pris en charge (ni JPEG niflate 8 bits)" });
  }
  report.candidates.sort((a, b) => b.width * b.height - a.width * a.height);
  return report;
}
