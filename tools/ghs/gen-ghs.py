"""Convert official UNECE GHS pictogram SVGs (Wikimedia Commons) into a shared TS module."""
import json, os, re, xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'svg')
OUT = os.path.normpath(os.path.join(HERE, '..', '..', 'src', 'lib', 'ghs-pictograms.ts'))
MAP = {  # commons file -> app key
    'explos': 'explosive', 'flamme': 'flame', 'rondflam': 'flame_over_circle',
    'bottle': 'gas_cylinder', 'acid': 'corrosion', 'skull': 'skull',
    'exclam': 'exclamation', 'silhouette': 'health', 'pollu': 'environment',
}
NS = '{http://www.w3.org/2000/svg}'

def norm_color(c):
    if c is None: return None
    c = c.strip().lower()
    if c in ('none', 'transparent'): return None
    if c in ('#fff', '#ffffff', 'white'): return 'white'
    if c in ('#f00', '#ff0000', 'red'): return 'red'
    if c in ('#000', '#000000', 'black'): return 'black'
    raise ValueError('unknown color ' + c)

def style_props(el):
    out = {}
    st = el.get('style') or ''
    for part in st.split(';'):
        if ':' in part:
            k, v = part.split(':', 1)
            out[k.strip()] = v.strip()
    return out

def parse_scale(el):
    t = el.get('transform')
    if not t: return None
    m = re.fullmatch(r'\s*scale\(\s*([-\d.e]+)\s*(?:,\s*([-\d.e]+)\s*)?\)\s*', t)
    if not m: raise ValueError('unsupported transform: ' + t)
    a = float(m.group(1)); d = float(m.group(2)) if m.group(2) else a
    if abs(a - d) > 1e-12: raise ValueError('non-uniform scale ' + t)
    return a

def walk(el, inh, out_pieces):
    fill = norm_color(el.get('fill') or style_props(el).get('fill') or inh.get('fill', 'black'))
    stroke = norm_color(el.get('stroke') or style_props(el).get('stroke') or inh.get('stroke'))
    sw = float(el.get('stroke-width') or inh.get('sw', 1))
    k = parse_scale(el)
    if k is not None and inh.get('k'): k = k * inh['k']
    tag = el.tag
    d = None
    if tag == NS + 'path':
        d = el.get('d')
    elif tag == NS + 'ellipse':
        cx, cy = float(el.get('cx')), float(el.get('cy'))
        rx, ry = float(el.get('rx')), float(el.get('ry'))
        d = (f'M {cx-rx} {cy} a {rx} {ry} 0 1 0 {2*rx} 0 a {rx} {ry} 0 1 0 {-2*rx} 0 z')
    elif tag == NS + 'g':
        pass
    elif tag in (NS + 'svg',):
        pass
    else:
        raise ValueError('unsupported element ' + tag)
    if d:
        piece = {'d': ' '.join(d.split())}
        if fill: piece['fill'] = fill
        if stroke: piece['stroke'] = stroke; piece['sw'] = sw
        if k and abs(k - 1) > 1e-12: piece['k'] = round(k, 6)
        out_pieces.append(piece)
    for child in el:
        walk(child, {'fill': fill if el.get('fill') or style_props(el).get('fill') else inh.get('fill', 'black'),
                     'stroke': stroke, 'sw': sw, 'k': k}, out_pieces)

art = {}
for f, key in MAP.items():
    root = ET.parse(f'{SRC}/{f}.svg').getroot()
    vb = float(root.get('viewBox').split()[2])
    assert float(root.get('viewBox').split()[3]) == vb, f + ' non-square'
    pieces = []
    for child in root:
        walk(child, {}, pieces)
    art[key] = {'vb': vb, 'pieces': pieces}
    print(f'{key:20} vb={vb:6.0f} pieces={len(pieces)} k={[p.get("k") for p in pieces if p.get("k")]}')

# emit TS
lines = []
lines.append("/*")
lines.append(" * Official UN GHS pictogram artwork (GHS01–GHS09).")
lines.append(" * Source: UNECE EPS files (the international standard originals), via Wikimedia Commons:")
lines.append(" * GHS-pictogram-{explos,flamme,rondflam,bottle,acid,skull,exclam,silhouette,pollu}.svg")
lines.append(" * Shared by the web UI (GhsPictogram) and the FDS simplifiée PDF generator.")
lines.append(" * Coordinates are kept in each file's native square viewBox; `k` applies a")
lines.append(" * uniform scale about the origin (as in the source SVGs).")
lines.append(" */")
lines.append("")
lines.append("export type GhsKey =")
for key in ['flame', 'flame_over_circle', 'corrosion', 'skull', 'exclamation', 'gas_cylinder', 'health', 'environment', 'explosive']:
    lines.append(f"  | '{key}'")
lines.append(";")
lines.append("")
lines.append("export interface GhsPiece {")
lines.append("  d: string;")
lines.append("  fill?: 'white' | 'red' | 'black';")
lines.append("  stroke?: 'black';")
lines.append("  sw?: number;")
lines.append("  k?: number;")
lines.append("}")
lines.append("")
lines.append("export interface GhsArtwork { vb: number; pieces: GhsPiece[] }")
lines.append("")
lines.append("export const GHS_PAINT = { white: '#ffffff', red: '#ff0000', black: '#000000' } as const;")
lines.append("")
lines.append("export const GHS_ART: Record<GhsKey, GhsArtwork> = {")
for key in ['flame', 'flame_over_circle', 'corrosion', 'skull', 'exclamation', 'gas_cylinder', 'health', 'environment', 'explosive']:
    a = art[key]
    lines.append(f"  {key}: {{")
    lines.append(f"    vb: {a['vb']:g},")
    lines.append("    pieces: [")
    for p in a['pieces']:
        lines.append('      ' + json.dumps(p, ensure_ascii=False) + ',')
    lines.append("    ],")
    lines.append("  },")
lines.append("};")
lines.append("")
open(OUT, 'w', encoding='utf8').write('\n'.join(lines))
print('wrote', OUT)
