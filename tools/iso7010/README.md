# ISO 7010 mandatory-action (EPI) sign artwork — source + generator

`svg/M0xx.svg` are the Wikimedia Commons SVG files of the ISO 7010 mandatory-action signs
(one per sign, e.g. `M009` = wear protective gloves). They are NOT the runtime assets: the app
ships normalised vector paths in `../../src/lib/iso-7010.ts`.

Regenerate after adding or editing an SVG:

    python3 tools/iso7010/gen-iso.py        # from the project root

The generator bakes every SVG transform into absolute `M/L/C/Z` segments in a single
265×265 space, keeps the first piece as the blue disc, re-winds even-odd glyphs by nesting
depth (so the identical path renders correctly under the browser's `evenodd` AND pdf-lib's
`nonzero` fill rule in the FDS simplifiée), and prints a per-sign report
(`pieces=`/`bbox:` — the disc bbox must be `0 0 265 265`). The `SIGNS` table at the top of
`gen-iso.py` maps each Commons file to its semantic key and the FR/EN/AR safety phrase;
`../../src/lib/ppe-signs.ts` then maps the register's PPE items onto those keys.

Verify the result renders: `npm run test:signs` (parses every path with pdf-lib and writes
`ppe-signs.pdf`).
