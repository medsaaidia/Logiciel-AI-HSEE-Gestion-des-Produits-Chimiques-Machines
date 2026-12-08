/*
 * La signature LEONI des documents imprimés.
 *
 * Le sigle est tracé, pas collé : une page A4 au poste repasse par la photocopieuse de la plante, et
 * une bitmap de 120 px y devient une tache. Les trois formes ci-dessous sont la géométrie du logo de
 * l'application (`LeoniLogo`, la même dans la barre latérale et à la connexion) exprimée dans un repère
 * 40 × 40, donc le document et l'écran montrent exactement le même signe — un papier qui contredirait
 * l'outil sur son propre émetteur se discute.
 *
 * `assets/leoni-logo.png` (ou .jpg, .jpeg) : si la plante dépose là le logotype officiel, il est embarqué
 * tel quel et prend la main sur le tracé. Personne ne redessine une marque : on met le fichier à
 * disposition, et la page l'utilise. C'est aussi ce qui permet d'imprimer la marque en couleurs
 * réelles dès que la charte fournit un fichier, sans toucher au code.
 */
import fs from "node:fs";
import path from "node:path";
import { rgb, type PDFPage } from "pdf-lib";

/** Repère du tracé : 40 × 40, comme le composant d'écran. */
export const LEONI_MARK_BOX = 40;
/** Le carré arrondi du fond (rx = 8), en un seul tracé SVG — symétrique, donc insensible au retournement d'axe. */
export const LEoniMarkTilePath =
  "M10 2 H30 A8 8 0 0 1 38 10 V30 A8 8 0 0 1 30 38 H10 A8 8 0 0 1 2 30 V10 A8 8 0 0 1 10 2 Z";

/** Barre verticale et barre horizontale du « L », et le point : en coordonnées 40 × 40, y vers le bas. */
export const LEONI_MARK_GLYPH = {
  barV: { x: 8.9, y: 10, w: 4.2, h: 18.5 },
  barH: { x: 8.9, y: 26.4, w: 15.2, h: 4.2 },
  dot: { cx: 27.5, cy: 13.5, r: 4.5 },
} as const;

export const LEONI_WORDMARK = "LEONI";

/** Les formats que pdf-lib sait embarquer sans ré-encoder. */
const LOGO_FILES = ["leoni-logo.png", "leoni-logo.jpg", "leoni-logo.jpeg"] as const;

/**
 * Le logotype déposé par la plante, s'il existe. `root` est injectable pour que le test puisse poser son
 * propre fichier sans écrire dans le dépôt.
 */
export function findLeoniLogo(root: string = process.cwd()): { file: string; bytes: Buffer; type: "png" | "jpg" } | null {
  for (const name of LOGO_FILES) {
    const p = path.join(root, "assets", name);
    try {
      const st = fs.statSync(p);
      if (!st.isFile() || st.size < 64) continue;      // un fichier vide n'est pas une marque
      return { file: p, bytes: fs.readFileSync(p), type: /\.png$/i.test(name) ? "png" : "jpg" };
    } catch {
      /* absent : le tracé vectoriel prend le relais */
    }
  }
  return null;
}

/** Couleurs du sigle sur fond clair ou sur bandeau sombre. */
export function leoniMarkColors(onDark = false) {
  return onDark
    ? { tile: rgb(1, 1, 1), glyph: rgb(0.078, 0.318, 0.871) }
    : { tile: rgb(0.078, 0.318, 0.871), glyph: rgb(1, 1, 1) };
}

/**
 * Le sigle à `(x, yTop)`, haut de `size` points. Les pleins se lisent à 20 pt — en dessous, la marque
 * devient un grain ; l'appelant garde donc la main sur la taille, pas ce module.
 */
export function drawLeoniMark(page: PDFPage, x: number, yTop: number, size: number, onDark = false) {
  const u = size / LEONI_MARK_BOX;
  const c = leoniMarkColors(onDark);
  page.drawSvgPath(LEoniMarkTilePath, { x, y: yTop - size, scale: u, color: c.tile });
  const g = LEONI_MARK_GLYPH;
  page.drawRectangle({ x: x + g.barV.x * u, y: yTop - (g.barV.y + g.barV.h) * u, width: g.barV.w * u, height: g.barV.h * u, color: c.glyph });
  page.drawRectangle({ x: x + g.barH.x * u, y: yTop - (g.barH.y + g.barH.h) * u, width: g.barH.w * u, height: g.barH.h * u, color: c.glyph });
  page.drawCircle({ x: x + g.dot.cx * u, y: yTop - g.dot.cy * u, size: g.dot.r * u, color: c.glyph });
  return size;
}
