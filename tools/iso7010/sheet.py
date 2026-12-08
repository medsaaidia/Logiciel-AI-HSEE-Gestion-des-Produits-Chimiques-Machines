"""Feuille de relecture du corpus W : rend les tracés générés en PNG (via sharp), pour que la
relecture porte sur le dessin et non sur le code. Outil de fabrication, hors application."""
import json, os, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault("HSEE_W_SHEET", "1")
import importlib.util
spec = importlib.util.spec_from_file_location("gw", os.path.join(os.path.dirname(os.path.abspath(__file__)), "gen-warn.py"))
gw = importlib.util.module_from_spec(spec); spec.loader.exec_module(gw)

out = sys.argv[1] if len(sys.argv) > 1 else "/tmp/warn-sheet.png"
COLS, CELL, N = 5, 170, 265.0
tiles = []
for code, key, fr, en in gw.SIGNS:
    fp = os.path.join(gw.SRC, f"{code}.svg")
    if not os.path.exists(fp):
        continue
    try:
        pcs = gw.keep_inside_frame(gw.parse_file(fp), code)
        pcs = gw.normalise(pcs) if pcs else []
    except Exception as e:
        pcs = []
        tiles.append((key, f"<text x='132' y='140' font-size='20' text-anchor='middle'>REJET</text>"))
        continue
    body = "".join(f"<path d='{p['d']}' fill='{c}' />" for p, c in
                   [(x, {"frame": "#F9A800", "black": "#000", "white": "#fff"}[x["fill"]]) for x in pcs])
    frame = next((p["d"] for p in pcs if p["fill"] == "frame"), "")
    tiles.append((key, f"{body}<path d='{frame}' fill='none' stroke='#000' stroke-width='13' stroke-linejoin='round'/>"
                       f"<text x='132' y='258' font-size='24' text-anchor='middle'>{key}</text>"))
rows = -(-len(tiles) // COLS)
svgs = "".join(
    f"<svg x='{i % COLS * CELL + 3}' y='{i // COLS * CELL + 3}' width='{CELL - 6}' height='{CELL - 6}' viewBox='0 0 {N} {N}'>"
    f"<rect width='{N}' height='{N}' fill='#ffffff'/>{inner}</svg>" for i, (_, inner) in enumerate(tiles))
svg = f"<svg xmlns='http://www.w3.org/2000/svg' width='{COLS * CELL}' height='{rows * CELL}'><rect width='100%' height='100%' fill='#e9edf2'/>{svgs}</svg>"
tmp = "/tmp/warn-sheet.svg"
open(tmp, "w").write(svg)
print("pièces écartées :", list(dict.fromkeys(gw.notes)) or "aucune")
print("tuiles :", len(tiles))
subprocess.run(["node", "-e", f"require('sharp')('{tmp}').png().toFile('{out}').then(i=>console.log('png',i.width+'x'+i.height))"],
               cwd=os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."), check=True)
