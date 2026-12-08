"""Build src/lib/iso-7010.ts from the ISO 7010 mandatory-action (obligation) sign SVGs.

Each source <path> is converted to absolute M/L/C/Z segments (arcs -> cubics, S/T/Q/H/V
expanded), every SVG transform is baked into the coordinates, and glyphs authored with
`fill-rule: evenodd` are re-wound by nesting depth so the *same* `d` renders identically
under the non-zero rule that PDF uses (browsers keep getting `fill-rule: evenodd`).
"""
import json, math, os, re, sys
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'svg')
OUT = os.path.normpath(os.path.join(HERE, '..', '..', 'src', 'lib', 'iso-7010.ts'))
NS = '{http://www.w3.org/2000/svg}'
NUM = re.compile(r'[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?')
CMD = re.compile(r'[MmLlHhVvCcSsQqTtAaZz]')
PAINT = {'#005387': 'blue', '#fff': 'white', '#ffffff': 'white'}

# Commons file -> (app key, French caption, English caption, Arabic caption)
SIGNS = [
    ('M001', 'general',     "Port de l'EPI obligatoire",                    'General mandatory sign',                'إلزام ارتداء معدات الوقاية الشخصية'),
    ('M002', 'read_notice', "Se référer à la notice",                       'Refer to instruction manual/booklet',   'راجع نشرة التعليمات'),
    ('M003', 'ears',        'Protection auditive obligatoire',              'Ear protection must be worn',           'يجب ارتداء واقٍ سمعي'),
    ('M004', 'eyes',        'Protection oculaire obligatoire',              'Eye protection must be worn',           'يجب ارتداء واقٍ للعينين'),
    ('M008', 'feet',        "Chaussures de sécurité obligatoires",          'Foot protection must be worn',          'يجب ارتداء أحذية السلامة'),
    ('M009', 'hands',       'Gants de protection obligatoires',             'Hand protection must be worn',          'يجب ارتداء قفازات واقية'),
    ('M010', 'clothing',    "Vêtements de protection obligatoires",         'Protective clothing must be worn',      'يجب ارتداء ملابس واقية'),
    ('M011', 'wash_hands',  'Se laver les mains',                           'Wash your hands',                       'اغسل يديك'),
    ('M012', 'handrail',    "Usage obligatoire de la main courante",        'Use handrail',                          'استخدم درابزين اليد'),
    ('M013', 'face_shield', 'Écran facial obligatoire',                    'Face shield must be worn',               'يجب ارتداء واقٍ للوجه'),
    ('M014', 'head',        'Casque de protection obligatoire',             'Head protection must be worn',          'يجب ارتداء خوذة واقية'),
    ('M015', 'hivis',       'Vêtement haute visibilité obligatoire',        'High-visibility clothing must be worn','يجب ارتداء سترة عالية الرؤية'),
    ('M016', 'mask',        'Demi-masque filtrant obligatoire',             'Mask must be worn',                     'يجب ارتداء قناع'),
    ('M017', 'respiratory', 'Protection respiratoire obligatoire',          'Respiratory protection must be worn',   'يجب ارتداء واقٍ تنفسي'),
    ('M018', 'harness',     'Harnais antichute obligatoire',                'Safety harness must be worn',           'يجب ارتداء حزام الأمان'),
    ('M019', 'welding',     'Masque de soudure obligatoire',                'Welding mask must be worn',             'يجب ارتداء قناع اللحام'),
    ('M026', 'apron',       'Tablier de protection obligatoire',             'Protective apron must be worn',         'يجب ارتداء مئزر واقٍ'),
    ('M024', 'walkway',     "Cheminement obligatoire pour les piétons",           'Use this walkway',                    'استخدم هذا الممر'),
]


# ─────────────────────────────── path parsing ───────────────────────────────
def tokenize(d):
    i, out = 0, []
    while i < len(d):
        m = CMD.match(d, i)
        if m:
            out.append(m.group(0)); i = m.end(); continue
        m = NUM.match(d, i)
        if m:
            out.append(float(m.group(0))); i = m.end(); continue
        if d[i] in ' \t\r\n,':
            i += 1; continue
        raise ValueError(f'bad path char {d[i]!r} at {i}: {d[:70]}')
    return out


def arc_to_cubics(x1, y1, rx, ry, phi_deg, fa, fs, x2, y2):
    """Endpoint-parameterised elliptical arc -> cubic segments (pure local space)."""
    if rx == 0 or ry == 0:
        return [('L', [x2, y2])]
    rx, ry = abs(rx), abs(ry)
    phi = math.radians(phi_deg)
    c, s = math.cos(phi), math.sin(phi)
    x1p = c * (x1 - x2) / 2 + s * (y1 - y2) / 2
    y1p = -s * (x1 - x2) / 2 + c * (y1 - y2) / 2
    lam = (x1p / rx) ** 2 + (y1p / ry) ** 2
    if lam > 1:
        rx *= math.sqrt(lam); ry *= math.sqrt(lam)
    num = rx ** 2 * ry ** 2 - rx ** 2 * y1p ** 2 - ry ** 2 * x1p ** 2
    den = rx ** 2 * y1p ** 2 + ry ** 2 * x1p ** 2
    co = math.sqrt(max(0.0, num / den)) * (-1 if fa == fs else 1)
    cxp, cyp = co * rx * y1p / ry, -co * ry * x1p / rx
    cx = c * cxp - s * cyp + (x1 + x2) / 2
    cy = s * cxp + c * cyp + (y1 + y2) / 2

    def ang(ux, uy, vx, vy):
        dot = max(-1.0, min(1.0, (ux * vx + uy * vy) / (math.hypot(ux, uy) * math.hypot(vx, vy))))
        return math.copysign(math.acos(dot), ux * vy - uy * vx)

    th1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry)
    dth = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry)
    if not fs and dth > 0:
        dth -= 2 * math.pi
    if fs and dth < 0:
        dth += 2 * math.pi
    n = max(1, int(math.ceil(abs(dth) / (math.pi / 2 - 1e-9))))
    dta, k, segs = dth / n, 4 / 3 * math.tan(dth / n / 2), []
    for i in range(n):
        a0, a1 = th1 + i * dta, th1 + (i + 1) * dta
        c0, s0, c1, s1 = math.cos(a0), math.sin(a0), math.cos(a1), math.sin(a1)
        e0 = (cx + rx * c0 * c - ry * s0 * s, cy + rx * c0 * s + ry * s0 * c)
        e1 = (cx + rx * c1 * c - ry * s1 * s, cy + rx * c1 * s + ry * s1 * c)
        t0 = (-rx * s0 * c - ry * c0 * s, -rx * s0 * s + ry * c0 * c)
        t1 = (-rx * s1 * c - ry * c1 * s, -rx * s1 * s + ry * c1 * c)
        segs.append(('C', [e0[0] + k * t0[0], e0[1] + k * t0[1],
                           e1[0] - k * t1[0], e1[1] - k * t1[1], e1[0], e1[1]]))
    return segs


def to_segments(d):
    """Absolute user-space segments (cmd, [x, y, …]); no transform applied yet."""
    toks = tokenize(d)
    out, i, cmd = [], 0, None
    px = py = sx = sy = 0.0
    prev_c = prev_q = None

    def num():
        nonlocal i
        v = toks[i]; i += 1
        if not isinstance(v, float):
            raise ValueError(f'expected number, got {v!r} in {d[:70]}')
        return v

    while i < len(toks):
        if isinstance(toks[i], str):
            cmd = toks[i]; i += 1
            if cmd.upper() not in ('C', 'S'):
                prev_c = None
            if cmd.upper() not in ('Q', 'T'):
                prev_q = None
        rel = cmd.islower()
        C = cmd.upper()
        if C == 'M':
            x, y = num(), num()
            if rel:
                x += px; y += py
            px, py = sx, sy = x, y
            out.append(('M', [x, y]))
            cmd = 'l' if rel else 'L'
            continue
        if C == 'L':
            x, y = num(), num()
            if rel:
                x += px; y += py
            px, py = x, y
            out.append(('L', [x, y])); continue
        if C == 'H':
            x = num()
            if rel:
                x += px
            px = x
            out.append(('L', [px, py])); continue
        if C == 'V':
            y = num()
            if rel:
                y += py
            py = y
            out.append(('L', [px, py])); continue
        if C == 'C':
            v = [num() for _ in range(6)]
            if rel:
                v = [p + (px, py)[j % 2] for j, p in enumerate(v)]
            out.append(('C', v))
            prev_c = (v[2], v[3]); px, py = v[4], v[5]; continue
        if C == 'S':
            v = [num() for _ in range(4)]
            if rel:
                v = [p + (px, py)[j % 2] for j, p in enumerate(v)]
            c1 = prev_c if prev_c else (px, py)
            c1 = (2 * px - c1[0], 2 * py - c1[1])
            out.append(('C', [c1[0], c1[1], v[0], v[1], v[2], v[3]]))
            prev_c = (v[0], v[1]); px, py = v[2], v[3]; continue
        if C == 'Q':
            v = [num() for _ in range(4)]
            if rel:
                v = [p + (px, py)[j % 2] for j, p in enumerate(v)]
            qx, qy, x2, y2 = v
            out.append(('C', [px + 2 / 3 * (qx - px), py + 2 / 3 * (qy - py),
                              x2 + 2 / 3 * (qx - x2), y2 + 2 / 3 * (qy - y2), x2, y2]))
            prev_q = (qx, qy); px, py = x2, y2; continue
        if C == 'T':
            x2, y2 = num(), num()
            if rel:
                x2 += px; y2 += py
            q = prev_q if prev_q else (px, py)
            qx, qy = 2 * px - q[0], 2 * py - q[1]
            out.append(('C', [px + 2 / 3 * (qx - px), py + 2 / 3 * (qy - py),
                              x2 + 2 / 3 * (qx - x2), y2 + 2 / 3 * (qy - y2), x2, y2]))
            prev_q = (qx, qy); px, py = x2, y2; continue
        if C == 'A':
            rx, ry, rot, fa, fs = num(), num(), num(), num(), num()
            x2, y2 = num(), num()
            if rel:
                x2 += px; y2 += py
            out.extend(arc_to_cubics(px, py, rx, ry, rot, fa, fs, x2, y2))
            prev_c = prev_q = None
            px, py = x2, y2; continue
        if C == 'Z':
            out.append(('Z', []))
            px, py = sx, sy
            prev_c = prev_q = None; continue
        raise ValueError('unsupported command ' + cmd + ' in ' + d[:70])
    return out


def apply_matrix(segs, m):
    a, b, c, d, e, f = m
    out = []
    for cmd, args in segs:
        if cmd == 'Z':
            out.append((cmd, [])); continue
        pts = []
        for j in range(0, len(args), 2):
            x, y = args[j], args[j + 1]
            pts += [a * x + c * y + e, b * x + d * y + f]
        out.append((cmd, pts))
    return out


def split_subpaths(segs):
    groups, cur = [], None
    for cmd, args in segs:
        if cmd == 'M':
            cur = [(cmd, args)]
            groups.append(cur)
        elif cur is None:
            raise ValueError('path starts without a moveto')
        else:
            cur.append((cmd, args))
    return groups


def join_subpaths(groups):
    return [seg for g in groups for seg in g]


def flatten(group, steps=12):
    """Subpath -> polyline (cubics sampled), closed."""
    pts = []
    for cmd, a in group:
        if cmd == 'M':
            pts.append((a[0], a[1]))
        elif cmd == 'L':
            pts.append((a[0], a[1]))
        elif cmd == 'C':
            x0, y0 = pts[-1]
            x1, y1, x2, y2, x3, y3 = a
            for i in range(1, steps + 1):
                t = i / steps
                mt = 1 - t
                pts.append((mt ** 3 * x0 + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t ** 3 * x3,
                            mt ** 3 * y0 + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t ** 3 * y3))
    if len(pts) > 2:
        pts.append(pts[0])
    return pts


def signed_area(poly):
    return sum(poly[i][0] * poly[i + 1][1] - poly[i + 1][0] * poly[i][1] for i in range(len(poly) - 1)) / 2


def inside(pt, poly):
    x, y = pt
    c = False
    for i in range(len(poly) - 1):
        x0, y0 = poly[i]; x1, y1 = poly[i + 1]
        if (y0 > y) != (y1 > y):
            xi = x0 + (y - y0) * (x1 - x0) / (y1 - y0)
            if x < xi:
                c = not c
    return c


def evenodd_to_nonzero(groups):
    """Re-wind subpaths so the non-zero rule reproduces the even-odd result."""
    polys = [flatten(g) for g in groups]
    areas = [signed_area(p) for p in polys]
    # nesting depth = how many other subpaths contain this subpath's start point
    depths = [sum(1 for j, poly in enumerate(polys) if j != i and inside(polys[i][0], poly)) for i in range(len(polys))]
    base = None
    for i, a in enumerate(areas):
        if depths[i] == 0 and a:
            base = 1 if a > 0 else -1
            break
    if base is None:
        base = 1
    out = []
    for i, g in enumerate(groups):
        want = base if depths[i] % 2 == 0 else -base
        have = 1 if areas[i] > 0 else (-1 if areas[i] < 0 else 1)
        out.append(g if want == have else reverse_subpath(g))
    return out


def reverse_subpath(group):
    closed = group[-1][0] == 'Z'
    body = [g for g in group if g[0] != 'Z']
    start = body[0][1]
    pieces = []
    for cmd, a in body[1:]:
        if cmd == 'C':
            pieces.append(('C', a[2:4], a[0:2]))
        elif cmd == 'L':
            pieces.append(('L', a, None))
        else:
            raise ValueError('cannot reverse ' + cmd)
    out, anchor = [('M', list(start))], tuple(start)
    for i in range(len(pieces) - 1, -1, -1):
        kind, end, ctrl = pieces[i]
        if kind == 'C':
            out.append(('C', [ctrl[0], ctrl[1], anchor[0], anchor[1], end[0], end[1]]))
        else:
            out.append(('L', [end[0], end[1]]))
        anchor = tuple(end)
    if closed:
        out.append(('Z', []))
    else:
        out.append(('Z', []))
    return out


def emit(segs, rnd=2):
    parts = []
    for cmd, a in segs:
        parts.append('Z' if cmd == 'Z' else cmd + ' '.join(f'{round(v, rnd):g}' for v in a))
    return ' '.join(parts)


def parse_svg(path):
    root = ET.parse(path).getroot()
    size = float(root.get('width') or root.get('height') or 265)
    pieces = []

    def walk(el, mat, fill, rule):
        t = el.get('transform')
        if t:
            m = re.fullmatch(r'\s*matrix\(\s*([-\d.eE+, ]+)\)\s*', t)
            if not m:
                raise ValueError(f'unsupported transform in {path}: {t}')
            a1, b1, c1, d1, e1, f1 = (float(x) for x in m.group(1).replace(',', ' ').split())
            a0, b0, c0, d0, e0, f0 = mat           # parent first, then child
            mat = (a0 * a1 + c0 * b1, b0 * a1 + d0 * b1, a0 * c1 + c0 * d1, b0 * c1 + d0 * d1,
                   a0 * e1 + c0 * f1 + e0, b0 * e1 + d0 * f1 + f0)
        if el.get('fill'):
            fill = el.get('fill')
        if el.get('fill-rule'):
            rule = el.get('fill-rule')
        if el.tag == NS + 'path' and (fill or '').strip().lower() == 'none':
            # ISO 7010 files from Commons mix fills with stroked outlines (e.g. the M003
            # headband). pdf-lib has no stroke API in drawSvgPath, so the stroke is converted
            # into an equivalent filled ribbon here and inherits the element's paint.
            col = PAINT.get((el.get('stroke') or '').strip().lower())
            if col is None:
                raise ValueError(f'unknown stroke {el.get("stroke")!r} in {path}')
            sw = float(el.get('stroke-width') or 1)
            scale = math.sqrt(abs(mat[0] * mat[3] - mat[1] * mat[2])) or 1.0
            segs = apply_matrix(to_segments(el.get('d')), mat)
            polys = [poly for g in split_subpaths(segs) for poly in [stroke_outline(g, sw * scale / 2)] if len(poly) > 3]
            if polys:
                pieces.append({'d': ' '.join(emit(poly_to_segs(poly)) for poly in polys), 'fill': col})
            return
        if el.tag == NS + 'path':
            groups = split_subpaths(apply_matrix(to_segments(el.get('d')), mat))
            if (rule or '').strip().lower() == 'evenodd' and len(groups) > 1:
                groups = evenodd_to_nonzero(groups)
            col = PAINT.get((fill or '#000000').strip().lower())
            if col is None:
                raise ValueError(f'unknown fill {fill!r} in {path}')
            piece = {'d': emit(join_subpaths(groups)), 'fill': col}
            if (rule or '').strip().lower() == 'evenodd':
                piece['rule'] = 'evenodd'
            pieces.append(piece)
        for ch in el:
            if el.tag in (NS + 'svg', NS + 'g', NS + 'defs'):
                walk(ch, mat, fill, rule)

    walk(root, (1, 0, 0, 1, 0, 0), root.get('fill'), root.get('fill-rule'))
    return size, pieces


def flatten_open(group, steps=24):
    """Subpath -> open polyline (cubics sampled, no auto-close). Used for strokes."""
    pts = []
    for cmd, a in group:
        if cmd in ('M', 'L'):
            pts.append((a[0], a[1]))
        elif cmd == 'C':
            x0, y0 = pts[-1]
            x1, y1, x2, y2, x3, y3 = a
            for i in range(1, steps + 1):
                t = i / steps
                mt = 1 - t
                pts.append((mt ** 3 * x0 + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t ** 3 * x3,
                            mt ** 3 * y0 + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t ** 3 * y3))
    return pts


def stroke_outline(group, half):
    """Open stroked subpath -> filled ribbon polygon (butt caps, averaged normals)."""
    pts = flatten_open(group)
    if len(pts) < 2:
        return []
    n, left, right = len(pts), [], []
    for i in range(n):
        j, k = max(i - 1, 0), min(i + 1, n - 1)
        tx, ty = pts[k][0] - pts[j][0], pts[k][1] - pts[j][1]
        ln = math.hypot(tx, ty) or 1.0
        nx, ny = -ty / ln * half, tx / ln * half
        left.append((pts[i][0] + nx, pts[i][1] + ny))
        right.append((pts[i][0] - nx, pts[i][1] - ny))
    return left + right[::-1] + [left[0]]


def poly_to_segs(poly):
    out = [('M', [poly[0][0], poly[0][1]])]
    out += [('L', [x, y]) for x, y in poly[1:]]
    out.append(('Z', []))
    return out


def bbox(d, rnd=2):
    xs, ys = [], []
    for cmd, a in to_segments(d):
        for j in range(0, len(a), 2):
            xs.append(a[j]); ys.append(a[j + 1])
    return min(xs), min(ys), max(xs), max(ys)


if __name__ == '__main__':
    report, data = [], {}
    for code, key, fr, en, ar in SIGNS:
        size, pieces = parse_svg(os.path.join(SRC, f'{code}.svg'))
        data[key] = {'vb': size, 'pieces': pieces, 'iso': code, 'fr': fr, 'en': en, 'ar': ar,
                     'src': f'ISO 7010 {code}.svg'}
        cmds = ''.join(sorted({c for p in pieces for c, _ in to_segments(p['d'])}))
        boxes = [' '.join(f'{v:g}' for v in bbox(p['d'])) for p in pieces]
        report.append(f"{key:12} ←{code} pieces={len(pieces)} cmds={cmds} vb={size:g} rules={[p.get('rule') for p in pieces]}")
        report.append(f"{'':12}   bbox: {boxes}")
    print('\n'.join(report))

    L = ['/*',
         ' * ISO 7010 mandatory-action ("obligation") pictograms — the standard EPI / PPE signs.',
         ' * Glyph artwork: Wikimedia Commons SVG files of the ISO 7010 mandatory signs (white',
         ' * symbol on the mandatory blue disc #005387), e.g. ISO 7010_M009.svg (hand protection).',
         ' * Each path is pre-normalised to absolute M/L/C/Z segments in a 0 0 265 265 space with',
         ' * every SVG transform baked in, so the web UI (inline <path>) and the FDS simplifiée',
         ' * PDF (pdf-lib drawSvgPath, which fills with the non-zero rule) share one dataset —',
         ' * even-odd glyphs are re-wound by nesting depth to stay identical under both rules.',
         ' */', '', 'export type PpeSignKey =']
    for key in data:
        L.append(f"  | '{key}'")
    L += [';', '', 'export interface PpeSignPiece { d: string; fill: \'blue\' | \'white\'; rule?: \'evenodd\' }',
          '', 'export interface PpeSignArtwork { vb: number; pieces: PpeSignPiece[] }', '',
          '/** ISO 7010 / ISO 3864: mandatory blue disc, white symbol. */',
          "export const PPE_SIGN_PAINT = { blue: '#005387', white: '#ffffff' } as const;", '',
          '/** Captions under the pictogram (also used on printable signage sheets). */',
          'export interface PpeSignLabel { iso: string; fr: string; en: string; ar: string; src: string }', '',
          'export const PPE_SIGN_LABELS: Record<PpeSignKey, PpeSignLabel> = {']
    for key, a in data.items():
        L.append(f'  {key}: {{ iso: {json.dumps(a["iso"])}, fr: {json.dumps(a["fr"], ensure_ascii=False)}, '
                 f'en: {json.dumps(a["en"])}, ar: {json.dumps(a["ar"], ensure_ascii=False)}, '
                 f'src: {json.dumps(a["src"])} }},')
    L += ['};', '', 'export const PPE_SIGNS: Record<PpeSignKey, PpeSignArtwork> = {']
    for key, a in data.items():
        L.append(f'  {key}: {{')
        L.append(f"    vb: {a['vb']:g},")
        L.append('    pieces: [')
        for p in a['pieces']:
            L.append('      ' + json.dumps(p, ensure_ascii=False) + ',')
        L.append('    ],')
        L.append('  },')
    L += ['};', '']
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    open(OUT, 'w', encoding='utf8').write('\n'.join(L))
    print('wrote', OUT, os.path.getsize(OUT), 'bytes')
