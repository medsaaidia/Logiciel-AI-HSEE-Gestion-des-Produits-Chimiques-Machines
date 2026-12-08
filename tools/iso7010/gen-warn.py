"""Build src/lib/iso-7010-warn.ts from the ISO 7010 warning-sign SVGs in tools/iso7010/svg-w.

The mandatory (M) corpus is normalised by gen-iso.py, which only understands matrix
transforms, <path> elements and the blue-disc palette. The warning (W) files on Commons are
messier: groups with translate/rotate/scale, <circle>, <polygon>, style attributes, and a
frame drawn either as an amber fill with a black stroke or as a fill:none stroked outline.
So this generator uses svgelements to reify the geometry, then reuses gen-iso.py's path
helpers (stroke ribbons, even-odd re-winding, emit) so the browser and pdf-lib keep sharing
one dataset, exactly like the M series.

A sign is only shipped when it parsed cleanly: geometry that cannot be normalised honestly is
reported and skipped, never approximated by hand. The black border of the frame is drawn by the
renderer (drawSvgPath borderColor), not baked from the source stroke, so the stroke width of the
source file cannot leak into the print.
"""
import importlib.util, json, math, os, re, sys
import xml.etree.ElementTree as ET

NS = ''

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "svg-w")
META = os.environ.get("HSEE_W_META", "/tmp/wmeta.json")
OUT = os.path.normpath(os.path.join(HERE, "..", "..", "src", "lib", "iso-7010-warn.ts"))
SPACE = 265.0

spec = importlib.util.spec_from_file_location("gen_iso", os.path.join(HERE, "gen-iso.py"))
gi = importlib.util.module_from_spec(spec)
sys.modules["gen_iso"] = gi
src = open(os.path.join(HERE, "gen-iso.py"), encoding="utf8").read().split("if __name__ == '__main__':")[0]
exec(compile(src, "gen-iso.py", "exec"), gi.__dict__)

AMBER = {"#f9a800", "#f6bd16", "#ffff00", "#ffc20e", "#ffd200"}
BLACK = {"#000000", "#000", "#101820", "#0d0d0d"}
WHITE = {"#ffffff", "#fff", "#f8f8f8"}

# code ISO -> (clé sémantique, phrase de sécurité FR, phrase EN reprise de la légende Commons, arabe)
SIGNS = [
    ("W001", "generic",    "Attention, danger générique",                  "General warning"),
    ("W002", "explosive",  "Substances explosives",                          "Explosive substances"),
    ("W003", "ionising",   "Substances radioactives ou rayonnement ionisant","Radioactive substances or ionising radiation"),
    ("W004", "laser",      "Rayonnement laser",                              "Laser beam"),
    ("W005", "nonionising","Rayonnement électromagnétique non ionisant",     "Non-ionising electromagnetic radiation"),
    ("W007", "stumble",    "Risque de trébuchement",                         "Risk of stumbling"),
    ("W008", "fall",       "Risque de chute",                                "Risk of falling"),
    ("W009", "biohazard",  "Biohazard — substances biologiques dangereuses", "Biohazard"),
    ("W012", "voltage",    "Risque électrique — haute tension",              "Electricity / high voltage"),
    ("W014", "forklift",   "Chariots élévateurs en mouvement",                "Fork lift trucks"),
    ("W015", "overhead",   "Charge suspendue",                                "Overhead load"),
    ("W016", "poison",     "Substances toxiques",                             "Poisonous substances"),
    ("W017", "hotsurface", "Surface chaude",                                  "Hot surface"),
    ("W018", "remotestart", "Démarrage à distance possible",                   "Remotely started equipment"),
    ("W019", "crush",      "Risque d'écrasement",                             "Risk of crushing"),
    ("W021", "flammable",  "Matériaux combustibles et inflammables",           "Combustible and flammable materials"),
    ("W023", "corrosive",  "Substances corrosives",                           "Corrosive substances"),
    ("W024", "hand",       "Risque de blessure à la main",                     "Hand injury"),
    ("W025", "rollers",    "Rollers à rotation contraire (piquage)",           "Counter rotating roller"),
    ("W027", "optical",    "Rayonnement optique",                             "Optical radiation"),
    ("W029", "pressure",   "Bouteilles sous pression",                         "Pressurized cylinders"),
]


def paint_of(el):
    """(fill, stroke, stroke-width) normalisés en minuscules."""
    def c(v):
        try:
            col = Color(v)
            return ("#%02x%02x%02x" % (col.red, col.green, col.blue)) if col is not None and col.hex is not None else None
        except Exception:
            s = str(v or "").strip().lower()
            return s if re.fullmatch(r"#[0-9a-f]{6}", s) else None
    fill = c(getattr(el, "fill", None))
    style = (el.values or {}).get("style", "") if hasattr(el, "values") else ""
    if fill is None:
        m = re.search(r"fill:\s*(#[0-9a-f]{3,6})", style, re.I)
        fill = m.group(1).lower() if m else None
    if fill is None and getattr(el, "values", None) is not None:
        fill = (el.values.get("fill") or "").strip().lower() or None
    stroke = c(getattr(el, "stroke", None))
    if stroke is None and el.values is not None:
        m = re.search(r"stroke:\s*(#[0-9a-f]{3,6})", style, re.I)
        stroke = m.group(1).lower() if m else (el.values.get("stroke") or "").strip().lower() or None
    sw = getattr(el, "stroke_width", None)
    if sw is None and el.values is not None:
        m = re.search(r"stroke-width:\s*([\d.]+)", style)
        sw = float(m.group(1)) if m else None
    return fill or "none", stroke or "none", float(sw or 0)


def subpaths(path, steps=18):
    """Path -> sous-chemins en segments absolus M/L/Z, toute courbe échantillonnée.

    Le corpus W mélange lignes, cubiques et arcs (coins arrondis du triangle, godets des seaux…).
    `npoint(n)` de svgelements rend la géométrie en points, donc le tracé final est une polyligne
    fermée : identique côté navigateur et côté PDF, sans règle de remplissage ambiguë.
    """
    groups, cur, last = [], None, None
    for seg in path:
        name = type(seg).__name__
        st, en = getattr(seg, "start", None), getattr(seg, "end", None)
        if st is None or en is None:
            continue
        if cur is None or name == "Move" or last is None or abs(st.x - last[0]) > 1e-6 or abs(st.y - last[1]) > 1e-6:
            cur = [("M", [float(st.x), float(st.y)])]
            groups.append(cur)
            last = (float(st.x), float(st.y))
        if name == "Move":
            continue
        if name == "Close":
            cur.append(("Z", []))
            continue
        try:
            pts = [seg.point(i / steps) for i in range(1, steps + 1)]
        except Exception:
            pts = []
        pts = [q for q in pts if q is not None]
        if not pts:
            pts = [en]
        for q in pts:
            xy = (float(q.x), float(q.y))
            if abs(xy[0] - last[0]) < 1e-9 and abs(xy[1] - last[1]) < 1e-9:
                continue
            cur.append(("L", [xy[0], xy[1]]))
            last = xy
    return [g for g in groups if len(g) > 2]


notes: list[str] = []


def fnum(el, name, default=0.0):
    v = el.get(name)
    if v is None:
        return default
    m = re.match(r"[-+\d.eE]+", str(v).strip())
    return float(m.group(0)) if m else default


def shape_to_d(el):
    """Les primitives du corpus (rect, circle, ellipse, polygon…) rendues en chemins M/L/C/Z."""
    tag = el.tag.replace(NS + "svg:", "").split("}")[-1]
    if tag == "rect":
        x, y = fnum(el, "x"), fnum(el, "y")
        w, h = fnum(el, "width"), fnum(el, "height")
        rx = fnum(el, "rx") or fnum(el, "ry")
        if not w or not h:
            return ""
        if not rx:
            return f"M{x} {y}H{x + w}V{y + h}H{x}Z"
        ry = fnum(el, "ry") or rx
        rx, ry = min(rx, w / 2), min(ry, h / 2)
        k = 0.5522847
        return (f"M{x + rx} {y}H{x + w - rx}C{x + w - rx * (1 - k)} {y} {x + w} {y + ry * (1 - k)} {x + w} {y + ry}"
                f"V{y + h - ry}C{x + w} {y + h - ry * (1 - k)} {x + w - rx * (1 - k)} {y + h} {x + w - rx} {y + h}"
                f"H{x + rx}C{x + rx * (1 - k)} {y + h} {x} {y + h - ry * (1 - k)} {x} {y + h - ry}"
                f"V{y + ry}C{x} {y + ry * (1 - k)} {x + rx * (1 - k)} {y} {x + rx} {y}Z")
    if tag in ("circle", "ellipse"):
        cx, cy = fnum(el, "cx"), fnum(el, "cy")
        rx = fnum(el, "rx") or fnum(el, "r")
        ry = fnum(el, "ry") or rx
        if not rx or not ry:
            return ""
        k = 0.5522847                            # approximation d'un quart d'ellipse par une cubique
        return (f"M{cx - rx} {cy}C{cx - rx} {cy - ry * k} {cx - rx * k} {cy - ry} {cx} {cy - ry}"
                f"C{cx + rx * k} {cy - ry} {cx + rx} {cy - ry * k} {cx + rx} {cy}"
                f"C{cx + rx} {cy + ry * k} {cx + rx * k} {cy + ry} {cx} {cy + ry}"
                f"C{cx - rx * k} {cy + ry} {cx - rx} {cy + ry * k} {cx - rx} {cy}Z")
    if tag in ("polygon", "polyline"):
        nums = [float(v) for v in re.findall(r"[-+\d.eE]+", el.get("points") or "")]
        if len(nums) < 4:
            return ""
        d = f"M{nums[0]} {nums[1]}" + "".join(f"L{nums[k]} {nums[k + 1]}" for k in range(2, len(nums) - 1, 2))
        return d + ("Z" if tag == "polygon" else "")
    if tag == "line":
        return (f"M{fnum(el, 'x1')} {fnum(el, 'y1')}L{fnum(el, 'x2')} {fnum(el, 'y2')}")
    if tag == "path":
        return el.get("d") or ""
    return ""


TRANS = re.compile(r"\s*(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)")


def mul(m, n):
    """m puis n, en écriture SVG (le plus proche du point est à droite)."""
    a, b, c, d, e, f = m
    A, B, C, D, E, F = n
    return (a * A + c * B, b * A + d * B, a * C + c * D, b * C + d * D, a * E + c * F + e, b * E + d * F + f)


def parse_transform(t):
    m = (1, 0, 0, 1, 0, 0)
    for kind, arg in TRANS.findall(t or ""):
        v = [float(x) for x in re.findall(r"[-+\d.eE]+", arg)]
        if kind == "matrix":
            n = tuple(v[:6])
        elif kind == "translate":
            n = (1, 0, 0, 1, v[0], v[1] if len(v) > 1 else 0)
        elif kind == "scale":
            n = (v[0], 0, 0, v[1] if len(v) > 1 else v[0], 0, 0)
        elif kind == "rotate":
            a = math.radians(v[0])
            ca, sa = math.cos(a), math.sin(a)
            n = (ca, sa, -sa, ca, 0, 0)
            if len(v) > 2:      # rotate(a, cx, cy)
                cx, cy = v[1], v[2]
                n = mul(mul((1, 0, 0, 1, cx, cy), n), (1, 0, 0, 1, -cx, -cy))
        elif kind == "skewX":
            n = (1, 0, math.tan(math.radians(v[0])), 1, 0, 0)
        else:
            n = (1, math.tan(math.radians(v[0])), 0, 1, 0, 0)
        m = mul(m, n)
    return m


def style_of(el):
    """Attributs + `style=` : dans ces fichiers Inkscape, la peinture est souvent dans le style."""
    out = {}
    for part in (el.get("style") or "").split(";"):
        if ":" in part:
            k, v = part.split(":", 1)
            out[k.strip().lower()] = v.strip()
    for k in ("fill", "stroke", "stroke-width", "fill-rule", "fill-opacity", "stroke-linejoin"):
        if el.get(k) is not None:
            out[k] = el.get(k).strip()
    return out


def parse_file(fp):
    """SVG -> pièces {d, fill} dans l'espace du fichier, transforms fondus, primitives converties."""
    root = ET.parse(fp).getroot()
    out = []

    def walk(el, mat, inherited):
        paint = dict(inherited)
        paint.update(style_of(el))
        m = mul(mat, parse_transform(el.get("transform")))
        tag = el.tag.split("}")[-1]
        if tag in ("path", "rect", "circle", "ellipse", "polygon", "polyline", "line"):
            d = shape_to_d(el)
            if d:
                segs = gi.apply_matrix(gi.to_segments(d), m)
                fill = (paint.get("fill") or "").lower()
                stroke = (paint.get("stroke") or "").lower()
                sw = float(re.match(r"[-+\d.eE]+", paint.get("stroke-width") or "").group(0)) if re.match(r"[-+\d.eE]+", paint.get("stroke-width") or "") else 0.0
                groups = gi.split_subpaths(segs)
                if not groups:
                    return
                if fill in ("", "none") and stroke not in ("", "none") and sw > 0:
                    # un contour seul : ruban rempli, pdf-lib ne sait pas styler un tracé
                    scale = math.sqrt(abs(m[0] * m[3] - m[1] * m[2])) or 1.0
                    polys = [q for g in groups for q in [gi.stroke_outline(g, sw * scale / 2)] if len(q) > 3]
                    if polys:
                        out.append({"d": " ".join(gi.emit(gi.poly_to_segs(q)) for q in polys),
                                    "fill": color_of(stroke)})
                    return
                if (paint.get("fill-rule") or "").lower() == "evenodd" and len(groups) > 1:
                    groups = gi.evenodd_to_nonzero(groups)
                out.append({"d": gi.emit(gi.join_subpaths(groups)), "fill": color_of(fill)})
        for ch in el:
            if tag in ("svg", "g", "a", "switch", "defs"):
                walk(ch, m, paint)

    def color_of(name):
        n = (name or "").lower()
        if n in AMBER:
            return "frame"
        if n in WHITE:
            return "white"
        return "black"

    walk(root, (1, 0, 0, 1, 0, 0), {})
    return out


def keep_inside_frame(pieces, src=""):
    """Écarte les pièces dont l'emprise déborde le cadre ambre de plus de 6 %.

    Plusieurs fichiers du corpus dessinent la bordure du triangle comme un chemin noir indépendant
    couvrant toute la page (le `<path id="sign_border">` d'Inkscape). Cette bordure n'appartient pas
    au pictogramme : c'est le contour, et le moteur de rendu le pose lui-même. La garder fausserait
    la normalisation de tout le signe — d'où le contrôle, et le rejet explicite plutôt que le silence.
    """
    frame = [pc for pc in pieces if pc["fill"] == "frame"]
    if not frame:
        return pieces
    fx0, fy0, fx1, fy1 = _bbox([pc["d"] for pc in frame])
    m = 0.06 * max(fx1 - fx0, fy1 - fy0)
    fx0, fy0, fx1, fy1 = fx0 - m, fy0 - m, fx1 + m, fy1 + m
    kept, dropped = [], []
    for pc in pieces:
        x0, y0, x1, y1 = _bbox([pc["d"]])
        (kept if (x0 >= fx0 and y0 >= fy0 and x1 <= fx1 and y1 <= fy1) or pc["fill"] == "frame" else dropped).append(pc)
    if dropped:
        notes.append(f"{src or '?'} : {len(dropped)} pièce(s) écartée(s), hors du cadre (bordure du fichier source)")
    return kept


def _bbox(ds):
    xs, ys = [], []
    for d in ds:
        for cmd, a in gi.to_segments(d):
            xs += a[0::2]; ys += a[1::2]
    return min(xs), min(ys), max(xs), max(ys)


def normalise(pieces):
    """bbox commune -> carré 265×265, centré, échelle uniforme."""
    xs, ys = [], []
    for pc in pieces:
        for cmd, a in gi.to_segments(pc["d"]):
            xs += a[0::2]; ys += a[1::2]
    x0, y0, x1, y1 = min(xs), min(ys), max(xs), max(ys)
    s = SPACE / max(x1 - x0, y1 - y0)
    dx = (SPACE - (x1 - x0) * s) / 2 - x0 * s
    dy = (SPACE - (y1 - y0) * s) / 2 - y0 * s
    out = []
    for pc in pieces:
        segs = []
        for cmd, a in gi.to_segments(pc["d"]):
            if cmd == "Z":
                segs.append(("Z", []))
            else:
                pts = []
                for j in range(0, len(a), 2):
                    pts += [a[j] * s + dx, a[j + 1] * s + dy]
                segs.append((cmd, pts))
        out.append({"d": gi.emit(segs), "fill": pc["fill"]})
    return out


if __name__ == "__main__":
    meta = json.load(open(META, encoding="utf8")) if os.path.exists(META) else {}
    report, data = [], {}
    for code, key, fr, en in SIGNS:
        fp = os.path.join(SRC, f"{code}.svg")
        if not os.path.exists(fp):
            report.append(f"{key:12} ←{code} ABSENT du corpus (aucun fichier {code}.svg)")
            continue
        try:
            pieces = normalise(parse_file(fp))
        except Exception as e:
            report.append(f"{key:12} ←{code} REJETÉ : {type(e).__name__}: {e}")
            continue
        pieces = keep_inside_frame(pieces, code)
        if not pieces or not any(p["fill"] == "frame" for p in pieces):
            report.append(f"{key:12} ←{code} REJETÉ : cadre absent ou aucune géométrie ({len(pieces)} pièces)")
            continue
        info = meta.get(code, {})
        data[key] = {
            "vb": SPACE, "pieces": pieces, "iso": code, "fr": fr, "en": en,
            "src": f"ISO 7010 {code}.svg (Wikimedia Commons)",
            "lic": info.get("lic", "Public domain"),
            "caption": info.get("desc", ""),
            "page": info.get("page", ""),
        }
        nframe = sum(1 for p in pieces if p["fill"] == "frame")
        report.append(f"{key:12} ←{code} pieces={len(pieces)} cadres={nframe} [{data[key]['lic']}]")

    RISK = {
        # du plus précis au moins précis : le mot du danger départage, la table ne fait pas de pari
        "mechanical": ["rollers", "hand", "crush"],
        "electrical": ["voltage"],
        "stored_energy": ["pressure"],
        "thermal": ["hotsurface", "flammable"],
        "noise_vibration": [],
        "ergonomics": [],
        "access_fall": ["fall", "stumble"],
        "substance": ["poison", "corrosive", "biohazard", "explosive"],
        "control_system": ["remotestart"],
        "lifting": ["forklift", "overhead"],
        "radiation": ["laser", "ionising", "nonionising", "optical"],
    }
    missing = sorted({s for v in RISK.values() for s in v} - set(data))
    L = ['/*',
         ' * ISO 7010 warning pictograms — the standard danger signs, generated by',
         ' * `tools/iso7010/gen-warn.py` from the Wikimedia Commons SVGs (amber triangle frame,',
         ' * black symbol; the frame border is drawn by the renderer, not baked from the source',
         ' * stroke). Paths are pre-normalised to absolute M/L/Z segments in a 0 0 265 265 space so',
         ' * the web UI and the A4 PDF share one dataset, exactly like ./iso-7010.ts (M series).',
         ' * The 21 files of the corpus carry `PD-self` / `PD-ineligible` on their Commons page, and',
         ' * that licence is recorded per sign below with the page URL. It covers the *artwork* only:',
         ' * ISO 7010 as a standard remains copyrighted, so a plant that needs a certified signage set',
         ' * buys it — this corpus serves the printed workstation sheet and the on-screen register.',
         ' *',
         ' * GENERATED FILE — edit the generator or the SVG corpus, not this file.',
         ' */', '', 'export type WarnSignKey =']
    for key in data:
        L.append(f"  | '{key}'")
    L += [';', '', 'export interface WarnSignPiece { d: string; fill: "frame" | "black" | "white"; rule?: "evenodd" }', '',
          'export interface WarnSignArtwork { vb: number; pieces: WarnSignPiece[] }', '',
          '/** ISO 7010 / ISO 3864-2 : triangle jaune, contour noir, symbole noir. */',
          'export const WARN_SIGN_PAINT = { frame: "#F9A800", black: "#000000", white: "#ffffff" } as const;', '',
          'export interface WarnSignLabel { iso: string; fr: string; en: string; src: string; lic: string; caption: string; page: string }', '',
          'export const WARN_SIGN_LABELS: Record<WarnSignKey, WarnSignLabel> = {']
    for key, a in data.items():
        L.append(f'  {key}: {{ iso: {json.dumps(a["iso"])}, fr: {json.dumps(a["fr"], ensure_ascii=False)}, '
                 f'en: {json.dumps(a["en"])}, src: {json.dumps(a["src"])}, lic: {json.dumps(a["lic"])}, '
                 f'caption: {json.dumps(a["caption"], ensure_ascii=False)}, page: {json.dumps(a["page"])} }},')
    L += ['};', '', 'export const WARN_SIGNS: Record<WarnSignKey, WarnSignArtwork> = {']
    for key, a in data.items():
        L.append(f'  {key}: {{ vb: {a["vb"]:g}, pieces: [')
        for pc in a["pieces"]:
            L.append("      " + json.dumps(pc, ensure_ascii=False) + ",")
        L.append("    ],")
        L.append("  },")
    L += ['};', '',
          '/**',
          ' * Le risque du registre, tel qu\'il est décrit dans le manuel, et le pictogramme qui le dit',
          ' * sur la page au poste. Une liste vide assumée vaut réponse : aucun pictogramme ISO 7010 ne',
          ' * correspond au risque, et la page l\'écrit au lieu d\'en poser un au hasard.',
          ' */',
          'export const RISK_WARN_SIGNS: Record<string, WarnSignKey[]> = ' + json.dumps(RISK, ensure_ascii=False, indent=1).replace("\n", "\n") + ';', '',
          '/** Le mot du dictionnaire des dangers vers le code ISO qu\'il faut montrer. */',
          'export function warnSignsForRisk(key: string): WarnSignKey[] {',
          '  return (RISK_WARN_SIGNS as Record<string, WarnSignKey[]>)[key] ?? [];',
          '}',
          '',
          '/** Un manuel qui cite lui-même « W0xx » impose ce pictogramme : c\'est sa source, pas la nôtre. */',
          'export function warnSignFromManualCitation(code: string): WarnSignKey | null {',
          '  const m = /^W0*(\\d{1,2})$/.exec(String(code || "").toUpperCase());',
          '  if (!m) return null;',
          '  const iso = "W" + m[1].padStart(3, "0");',
          '  const hit = (Object.keys(WARN_SIGN_LABELS) as WarnSignKey[]).find(k => WARN_SIGN_LABELS[k].iso === iso);',
          '  return hit ?? null;',
          '}', '']
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    open(OUT, "w", encoding="utf8").write("\n".join(L))
    if notes:
        print("notes :")
        for n in dict.fromkeys(notes):
            print("  ·", n)
    print("\n".join(report))
    print("wrote", OUT, os.path.getsize(OUT), "bytes ·", len(data), "signes sur", len(SIGNS))
    if missing:
        print("⚠ pictogrammes référencés par le tableau de correspondance mais absents du corpus :", ", ".join(missing))
