/* Outil de relecture du corpus W : les chemins générés sont rendus en PNG par sharp, exactement
 * tels que le navigateur les lirait, pour que la relecture porte sur le tracé et non sur le code.
 * Volontairement hors application : la plateforme n'embarque pas sharp. */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const src = fs.readFileSync(path.resolve("src/lib/iso-7010-warn.ts"), "utf8");
const body = src.slice(src.indexOf("export const WARN_SIGNS") , src.indexOf("export const RISK_WARN_SIGNS"));
const tiles = [];
for (const m of body.matchAll(/(\w+): \{ vb: ([\d.]+), pieces: \[([\s\S]*?)\n    \],/g)) {
  const [, key, vb, raw] = m;
  const pieces = [...raw.matchAll(/\{[^{}]*\}/g)].map(s => JSON.parse(s[0].replace(/,(\s*})/g, "$1").replace(/([{,])\s*"?([a-z]+)"?:\s*/, "$1\"$2\":").replace(/:\s*"([a-z#]+)"\s*$/, ': "$1"')));
  const paint = { frame: "#F9A800", black: "#000000", white: "#ffffff" };
  const N = 265;
  const inner = pieces.map(p => `<path d="${p.d}" fill="${paint[p.fill] ?? "#000"}" />`).join("");
  tiles.push({ key, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${N} ${N}" width="150" height="150">
    <rect width="${N}" height="${N}" fill="#ffffff"/>${inner}
    <path d="${pieces[0]?.d ?? ""}" fill="none" stroke="#000" stroke-width="12" stroke-linejoin="round"/>
    <text x="${N / 2}" y="${N - 4}" font-size="26" text-anchor="middle" font-family="sans-serif" fill="#000">${key}</text>
  </svg>` });
}
const COLS = 5, CELL = 160;
const rows = Math.ceil(tiles.length / COLS);
const composite = [];
for (let i = 0; i < tiles.length; i++) {
  const buf = await sharp(Buffer.from(tiles[i].svg)).png().toBuffer();
  composite.push({ input: buf, left: (i % COLS) * CELL + 5, top: Math.floor(i / COLS) * CELL + 5 });
}
await sharp({ create: { width: COLS * CELL, height: rows * CELL, channels: 3, background: "#eef1f5" } })
  .composite(composite).png().toFile(process.argv[2] ?? "/tmp/warn-sheet.png");
console.log("rendu :", tiles.length, "signes →", process.argv[2] ?? "/tmp/warn-sheet.png");
