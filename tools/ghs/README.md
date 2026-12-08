# GHS pictogram artwork — source + generator

`svg/GHS0x.svg` are the official UN/UNECE (UNECE Rev.3) GHS pictogram originals from
Wikimedia Commons. The app ships them as normalised vector paths in `../../src/lib/ghs-pictograms.ts`
(red frame `#ff0000` + symbol), used by the web UI and by both PDF generators.

    python3 tools/ghs/gen-ghs.py            # from the project root
