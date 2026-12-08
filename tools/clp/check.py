#!/usr/bin/env python3
"""
Cross-check the authored dictionary in src/lib/clp-phrases.ts against the phrases
machine-extracted from the UN GHS PDF (tools/clp/clp.json).

    python3 tools/clp/extract-clp.py      # refresh clp.json from sources/*.txt
    python3 tools/clp/check.py            # report differences

Reads only, prints a report, always exits 0 (the UN extraction is noisy: a
difference is a prompt to look, not necessarily an error). Handy flags:
    --codes      list codes present in one source only
    --weak 0.8   also list pairs whose similarity is below this ratio
"""
from __future__ import annotations

import argparse
import difflib
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
ROW = re.compile(r"""^\s{2}(H\d{3}[A-Z]?|EUH\d{3}[A-Z]?|P\d{3}):\s*\[(?P<body>.*?)\],?\s*$""", re.M)


def mine() -> tuple[dict, dict]:
    src = (ROOT / 'src/lib/clp-phrases.ts').read_text(encoding='utf8')
    H, P = {}, {}
    for section, target in (('H_ROWS', H), ('P_ROWS', P)):
        i = src.index('const ' + section)
        seg = src[i: src.index('\n};', i)]
        for m in ROW.finditer(seg):
            parts = re.findall(r"'((?:[^'\\]|\\.)*)'", m.group('body'))
            if parts:
                target[m.group(1)] = parts[0].replace("\\'", "'")
    return H, P


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--codes', action='store_true')
    ap.add_argument('--weak', type=float, default=0.0)
    a = ap.parse_args()

    un = json.loads((HERE / 'clp.json').read_text(encoding='utf8'))
    UN_H, UN_P = un['H'], un['P']
    myH, myP = mine()

    print(f'mine: {len(myH)} H/EUH codes, {len(myP)} P codes')
    print(f'un  : {len(UN_H)} H codes,     {len(UN_P)} P codes')

    for label, mineSet, unSet in (('H', set(myH) - {'EUH' + c for c in []} , set(UN_H)), ('P', set(myP), set(UN_P))):
        mineCodes = {c for c in mineSet if c.startswith(label)}
        only_me = sorted(mineCodes - unSet)
        only_un = sorted(unSet - mineCodes)
        if a.codes:
            print(f'\n{label} — only in the app dictionary ({len(only_me)}): {", ".join(only_me) or "none"}')
            print(f'{label} — only in the UN extraction   ({len(only_un)}): {", ".join(only_un) or "none"}')

    strong, weak, missing = 0, [], []
    for c in sorted(set(myH) | set(myP)):
        ref = (UN_H | UN_P).get(c, {}).get('en', '')
        text = myH.get(c) or myP.get(c)
        if not ref or not text:
            missing.append(c)
            continue
        ratio = difflib.SequenceMatcher(None, ref.lower(), text.lower()).ratio()
        # the UN extraction glues neighbouring table cells together, so compare on
        # the assumption that the shorter string should be *contained* in the longer
        contained = text.lower().strip('.') in ref.lower() or ref.lower().strip('.') in text.lower()
        if ratio >= 0.72 or contained:
            strong += 1
        elif ratio >= a.weak:
            weak.append((c, round(ratio, 2), ref, text))

    print(f'\nphrase match: {strong} verified against UN text, {len(weak)} to review, {len(missing)} with no UN counterpart')
    for c, r, ref, text in weak[:40]:
        print(f'  {c} ({r})\n     UN : {ref[:150]}\n     APP: {text[:150]}')
    if missing:
        print('  no counterpart (CLP-only codes, fine): ' + ', '.join(missing[:40]))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
