#!/usr/bin/env python3
"""
Extract the complete GHS phrase set (H, P, and the class → P recommendation matrix)
from text dumps of the UN "Globally Harmonized System of Classification and Labelling
of Chemicals" (ST/SG/AC.10/30/Rev.8, © United Nations 2019), Annex 1 and Annex 3.

The PDF itself sits behind a CDN challenge, so the page dumps are committed in
`sources/` together with the SHA-256 of the PDF they came from:

    sources/ghs_a1.txt   pages 251-320  Annex 1  "Classification and labelling summary tables"
                                        → per class/category: signal word, hazard statement text, H code
    sources/ghs_a3.txt   pages 321-420  Annex 3 §1/§3, one block per hazard class
                                        → adds the *name* of the label element symbol (the pictogram is an
                                          image in Annex 1 and invisible to a text extractor)
    sources/ghs_a3b.txt  pages 416-570  Annex 3 §2/§3 continued → precautionary statements

Everything is read from the label-element tables, so a phrase is only kept when it
appears in that exact legal wording at least once; candidates are voted (most common
longest string) across the ~200 pages, which cancels PDF line-wrap artefacts.

Output: clp.json  { "H": {...}, "P": {...}, "P_MATRIX": {...} }
Usage:  python3 tools/clp/extract-clp.py [--dump]

This is a *dev-time* tool: the application ships the generated
`src/lib/clp-phrases.ts`, never this script's output.
"""
from __future__ import annotations

import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
SRC = HERE / "sources"

CODE_RE = {
    "H": re.compile(r"\b(H\d{3}[A-Z]?)\b"),
    "P": re.compile(r"\bP\d{3}\b"),
}
COMBO_RE = re.compile(r"(?<![A-Z0-9])([HP]\d{3}(?:\s*\+\s*[HP]\d{3}\s*\+?\s*[HP]\d{3}|\s*\+\s*[HP]\d{3}))(?![A-Z0-9])")
PAGE_RE = re.compile(r"^<<<P(\d+)>>>$")
SIGNAL_RE = re.compile(r"\b(Danger|Warning|No signal\s*word|Not required|No hazard statement)\b", re.I)
CAT_RE = re.compile(r"^(?:Division\s+)?(1\.?[1-6]|[1-5][A-C]?|[1-5](?:,\s*[1-5])?)$")
CLASS_A1_RE = re.compile(r"^A1\.(\d{1,2})\s+(.{4,80}?)\s*\(see Chapter", re.M)
CLASS_A3_RE = re.compile(r"^([A-Z][A-Z ,/\-()0-9.\u2019']+?)\s*\(CHAPTER\s+\d+\.\d+\)", re.M)
CLASS_ANY_RE = re.compile(r"^(?:A1\.\d{1,2}\s+)?([A-Z][A-Za-z ,/\-()0-9.\u2019']+?)\s*\((?:see Chapter|CHAPTER)", re.M)

SYMBOLS = {  # Annex 3 spells the pictogram out; → platform pictogram key
    "exploding bomb": "explosive",
    "flame over circle": "flame_over_circle",
    "skull and crossbones": "skull",
    "gas cylinder": "gas_cylinder",
    "health hazard": "health",
    "environment": "environment",
    "exclamation mark": "exclamation",
    "corrosion": "corrosion",
    "flame": "flame",
}
JUNK_WORDS = set("""danger warning no signal word not required oral dermal inhalation exposure route pictogram
signal hazard statement code codes class category classification labelling ghs un model regulations a b c d
precautionary statements prevention response storage disposal division chapter see for criteria n a none
the and or of to in for by symbol label elements may be shown black instead white under recommendations""".split())
NOTES = re.compile(r"\s*[–—-]\s+(?:if|the|where|text|whereas|unless|only|subject to|may).*$|\s+Manu(?:facturer|facturers)/supplier.*$|\s*\.\.\..*$", re.I)
ROUTE_PREFIX = re.compile(r"^(Oral|Dermal|Inhalation|Ingestion|By inhalation|Exposure route)\s*[:,]?\s*", re.I)


def pages(fname: str):
    raw = (SRC / fname).read_text(encoding="utf8", errors="replace")
    out, cur, buf = [], None, []
    for line in raw.split("\n"):
        if PAGE_RE.match(line.strip()):
            if cur is not None:
                out.append((cur, "\n".join(buf)))
            cur, buf = int(PAGE_RE.match(line.strip()).group(1)), []
        else:
            buf.append(line)
    if cur is not None:
        out.append((cur, "\n".join(buf)))
    return out


def sq(s: str) -> str:
    return re.sub(r"\s+", " ", s or "").strip()


def phrase_of(s: str) -> str:
    """Clean a candidate legal phrase: drop notes/footnotes, fix wrap artefacts."""
    s = s.replace("\u00ad", "").replace("\u2013", "-").replace("\u2019", "'")
    s = re.sub(r"\s+([,.;:])", r"\1", sq(s))
    # PDF column-wrap artefact ("explosiv e"): join a 1-2 letter tail, but only at the
    # very end of the fragment or right before sentence punctuation, never mid-sentence.
    s = re.sub(r"\b([A-Za-z]{2,}) ([a-z]{1,2})(?=[.,;)]?$)", r"\1\2", s)
    s = NOTES.sub("", s)
    s = ROUTE_PREFIX.sub("", s)
    s = re.sub(r"\s*\([^)]{0,3}\)\s*$", "", s)                 # trailing footnote letter
    s = re.sub(r"[|•·]+$", "", s).strip(" -:;,")
    s = sq(s)
    if s and not s.endswith((".", "...", ")", "?", ":")):
        s += "."
    if s:
        s = s[0].upper() + s[1:]
    return s


def junky(s: str) -> bool:
    """True when a text fragment is table scaffolding rather than a phrase."""
    w = [t for t in re.findall(r"[A-Za-zÀ-ÿ]+", s)]
    if len(s) < 14 or not w:
        return True
    return sum(1 for t in w if t.lower() in JUNK_WORDS) >= max(2, len(w) // 2)


def scan(fname: str, letter: str):
    """Yield (code_or_combo, candidate_phrase, class, category, signal, symbol) tuples."""
    rex = CODE_RE[letter]
    for pno, text in pages(fname):
        lines = [l.rstrip() for l in text.split("\n")]
        cls, cat, signal = "", "", ""
        classes = list(CLASS_ANY_RE.finditer(text))
        cidx = 0
        for i, raw in enumerate(lines):
            line = sq(raw)
            if not line or line.startswith("<<<P") or re.match(r"^- ?\d{1,3} ?-$", line):
                continue
            while cidx < len(classes) and classes[cidx].start() < sum(len(x) + 1 for x in lines[:i]):
                cls = sq(classes[cidx].group(1))
                cidx += 1
            mc = re.match(r"^A1\.\d{1,2}\s+(.{4,80}?)\s*\(see Chapter", line)
            if mc:
                cls = sq(mc.group(1))
                continue
            m3 = CLASS_A3_RE.match(line)
            if m3:
                cls = sq(m3.group(1)).title().replace(" And ", " and ")
                continue
            if not cls:
                m_any = CLASS_A3_RE.search(line) or CLASS_A1_RE.search(line)
                if m_any:
                    cls = sq((m_any.group(1) if m_any.lastindex else line)).title()
            if CAT_RE.match(line):
                cat = line
                continue
            sm = SIGNAL_RE.search(line)
            if sm and not rex.search(line):
                signal = sq(sm.group(1))
                continue
            codes = rex.findall(line)
            combo = COMBO_RE.search(line)
            key = combo.group(1) if combo and letter == "P" else None
            if not codes and not key:
                continue
            if letter == "H":
                key = "+".join(dict.fromkeys(codes)) if len(codes) > 1 else codes[0]
            keys = [key] if key else codes
            first = line.find(keys[0])
            last = line.rfind(keys[-1]) + len(keys[-1])
            pre, post = sq(line[:first]), sq(line[last:])
            if len(post) > len(pre):
                pre = pre if not junky(pre) or junky(post) else ""
                cand = post
            else:
                cand = pre or post
            if junky(cand):
                # phrase may sit on the neighbouring line(s)
                nxt = sq(" ".join(l for l in lines[i + 1:i + 4]))
                prv = sq(" ".join(l for l in lines[max(0, i - 3):i]))
                cand = next((c for c in (nxt, prv, cand) if not junky(c)), "")
            sym = ""
            low = line.lower()
            for name in sorted(SYMBOLS, key=len, reverse=True):
                if name in low:
                    sym = name
                    break
            sig = sq(sm.group(1)) if sm else signal
            for k in keys:
                if not k:
                    continue
                yield (k, phrase_of(cand), cls.title() if cls else "", cat, sig, sym)


def collect(letter: str) -> dict:
    votes = defaultdict(Counter)
    meta = defaultdict(lambda: {"classes": Counter(), "cats": Counter(), "signals": Counter(), "symbols": Counter()})
    for fname in ("ghs_a1.txt", "ghs_a3.txt", "ghs_a3b.txt"):
        for key, cand, cls, cat, sig, sym in scan(fname, letter):
            if cand:
                votes[key][cand] += 1
            m = meta[key]
            if cls:
                m["classes"][cls] += 1
            if cat:
                m["cats"][cat] += 1
            if sig:
                m["signals"][sig.title()] += 1
            if sym:
                m["symbols"][sym] += 1
    out = {}
    for key, counter in votes.items():
        cand = max(counter.items(), key=lambda kv: (kv[1], len(kv[0])))[0]
        e = {"en": cand}
        if letter == "H":
            m = meta[key]
            sym = m["symbols"].most_common(1)[0][0] if m["symbols"] else ""
            e["pictograms"] = [SYMBOLS[sym]] if sym else []
            e["signal"] = (m["signals"].most_common(1)[0][0] if m["signals"] else "Danger").lower()
            e["gh_class"] = m["classes"].most_common(1)[0][0] if m["classes"] else ""
            e["category"] = m["cats"].most_common(1)[0][0] if m["cats"] else ""
        out[key] = e
    return dict(sorted(out.items(), key=lambda kv: (kv[0][:1], len(kv[0]), kv[0])))


def matrix() -> dict:
    """hazard class → {category → {type → [P codes]}} from the Annex 3 §3 tables."""
    out: dict = {}
    for fname in ("ghs_a3.txt", "ghs_a3b.txt"):
        for pno, text in pages(fname):
            cls, cat, typ = "", "", "prevention"
            for raw in text.split("\n"):
                line = sq(raw)
                if not line:
                    continue
                m = re.match(r"^([A-Z][A-Za-z ,/\-()0-9.']+?)\s*\(CHAPTER\s+\d+\.\d+\)", line)
                if m:
                    cls, cat, typ = sq(m.group(1)).title(), "", "prevention"
                    continue
                if re.match(r"^Prevention\s+Response\s+Storage\s+Disposal$", line, re.I):
                    typ = "prevention"
                    continue
                mt = re.match(r"^(Prevention|Response|Storage|Disposal)$", line, re.I)
                if mt:
                    typ = mt.group(1).lower()
                    continue
                if CAT_RE.match(line):
                    cat = line
                    typ = "prevention"
                    continue
                mc = re.match(r"^(P\d{3}(?:\s*\+\s*P\d{3})*)$", line)
                if mc and cls:
                    codes = [c.strip() for c in mc.group(1).split("+")]
                    slot = out.setdefault(cls, {}).setdefault(cat or "-", {}).setdefault(typ, [])
                    for c in codes:
                        if c not in slot:
                            slot.append(c)
    return out


def main() -> int:
    H, P = collect("H"), collect("P")
    P = {k: v for k, v in P.items() if "+" not in k}
    H = {k: v for k, v in H.items() if "+" not in k and re.match(r"^H[234]\d\d[A-Z]?$", k)}
    M = matrix()
    (HERE / "clp.json").write_text(json.dumps({"H": H, "P": P, "P_MATRIX": M}, indent=1, ensure_ascii=False), encoding="utf8")
    print(f"H codes: {len(H)}   P codes: {len(P)}   matrix classes: {len(M)}")
    if "--dump" in sys.argv:
        for k in sorted(H):
            e = H[k]
            print(f"{k}\t{e['en']}\t{e['signal']}\t{'/'.join(e['pictograms']) or '-'}\t{e['gh_class']}")
        print("──── P ────")
        for k in sorted(P):
            print(f"{k}\t{P[k]['en']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
