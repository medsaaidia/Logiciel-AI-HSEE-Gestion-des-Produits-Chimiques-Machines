# LEONI HSEE Chemical Management Platform

A full-stack **HSEE (Health, Safety, Environment & Energy)** chemical management platform for **LEONI Tunisia** covering chemical inventory, SDS/MSDS documents, GHS/CLP hazard classification, storage compliance, and trilingual (Arabic / French / English) workplace safety sheets — built with **Next.js 15 (App Router) + SQLite**.

## Requirements

**Node.js 20, 22 or 24** (any — [nodejs.org](https://nodejs.org)).  
`better-sqlite3@12.9` installs ready-made binaries for all three (no compiler / Visual Studio needed).

## Déploiement IT — à lire en premier

Suivre **`GUIDE-DEPLOIEMENT-IT.md`** pour l'installation et la mise à jour d'une instance existante. Le bloc de commandes ci-dessous décrit aussi des outils de démonstration : **ne pas exécuter les commandes `seed` en production**, elles peuvent remplacer la base et les pièces jointes. Conserver et sauvegarder les données de l'installation cible. Les comptes de démonstration et mots de passe par défaut doivent être désactivés ou modifiés avant mise en service. Le build `.next` et les dépendances ne sont pas inclus dans l'archive : exécuter `npm ci` puis `npm run build` sur le serveur cible.

## Quick start

```bash
npm install          # already done in this workspace
npm run seed         # rebuilds data/hsee.db from data/source/WTNSB_...xlsx — REPLACES the base
                       # (it deletes data/hsee.db* and data/uploads) and refuses to run on a populated
                       # database unless `npm run seed -- --force`. To refresh a live plant without
                       # losing anything, use /chemicals → Import Excel (upsert, never deletes).
npm run seed:demo    # original LEONI demo dataset
npm run seed:roles                 # add any missing demo account (e.g. the HSEE country manager),
                                     # and name the store_manager on zones LOC-01 / LOC-02
npx tsx scripts/seed-benchmark-demo.ts  # fill the 6 satellite plants with demo registers for the benchmark
npx tsx scripts/seed-benchmark-demo.ts --purge   # remove them again (WTNSB is never touched)
npx tsx scripts/render-ppe-signs.ts     # sanity-render the ISO 7010 EPI signs to a PDF (also parses every path)
npx tsx scripts/render-fds.ts           # build the FDS simplifiée for real rows + assert the sign vectors and one-page fit
npm run test:pages                    # 24 checks on every screen: it answers, it is not a server-side
                                      # client-hook crash, it lists ALL rows, its dialogs are keyboard-safe
                                      # (npm run test:pages:offline for the no-server half)
npm run test:all                      # the eleven suites + the extraction corpus, one after the other — the ship gate
npm run test:all:offline              # the no-server suites + script typecheck (what a CI can run today)
npm run test:zones                    # zone responsibility + alert routing + mail dedupe (server must run)
npm run test:ai                       # AI assistance: engines, egress, scope refusal, audit (server must run)
npm run report:xlsx                   # build the same workbook from the command line (out-report/)
npm run check:quantities              # product sheets vs. lots reconciliation report (`--fix` heals it)
npm run alerts:run                    # one headless alert pass: sweep, notify, flush (what the Windows task calls)
npm run test:scope                     # per-plant isolation: 403/clamp/inheritance + login throttling (server must run)
npm run test:signs                     # parse + render every ISO 7010 EPI sign (pdf-lib probe → ppe-signs.pdf)
npm run test:fds                       # FDS simplifiée on real rows: one-page fit + signs embedded as curves
python3 scripts/qa/check-ppe-ui.py     # HTTP end-to-end: the signs on every surface (server must run)
python3 scripts/qa/test-country.py     # HTTP end-to-end: country overview, benchmark, plant isolation
npm run build        # production build (already built)
npm start -- -p 3000 # production server on 0.0.0.0:3000
# or for development:
npm run dev
```

## Demo accounts

Demo passwords are intentionally not committed to documentation or the client bundle. Set `HSEE_DEMO_PASSWORD` before running `npm run seed`, and optionally set `NEXT_PUBLIC_HSEE_SHOW_DEMO=1` to display email quick-fill cards (without passwords) on `/login`.

| Role | Email | Password |
|---|---|---|
| Administrator | `admin@leoni.tn` | Configured via seed / env |
| **HSEE Country Manager** | `country@leoni.tn` | Configured via seed / env |
| HSEE Manager (WTNSB plant) | `hsee@leoni.tn` | Configured via seed / env |
| Supervisor | `supervisor@leoni.tn` | Configured via seed / env |
| Operator | `operator@leoni.tn` | Configured via seed / env |
| Storekeeper (supervisor role) | `store@leoni.tn` | Configured via seed / env |
| **Zone stock manager** (`store_manager`) | `stock@leoni.tn` | Configured via seed / env |
| Admin (placeholder contact) | `hsee-contact-1@example.invalid` | `HSEE_DEMO_PASSWORD` |
| HSEE manager (placeholder contact) | `hsee-contact-2@example.invalid` | `HSEE_DEMO_PASSWORD` |

## Features

- **Secure auth & RBAC** — httpOnly session cookie (7-day), bcrypt password hashes, 5 roles (`admin > country_manager > hsee_manager > supervisor > operator`) enforced in API routes, server pages and UI (e.g. operators cannot edit, supervisors cannot delete, only admins manage users, only country-level roles see the consolidated multi-plant dashboard).
- **Dashboard** — two scopes for the same screen: **plant overview** (KPI cards, hazard distribution, stock lines by location, storage compliance scores, SDS renewals, reorder list, waste queue, audit trail) and, for `country_manager` / `admin`, a **country overview + cross-site benchmark** (see below). The scope switch sits in the page header; the plant subtitle follows the active site instead of a hard-coded label.
- **Chemicals** — full CRUD, trilingual names, CAS/EC, GHS pictograms + signal word + H/P statements, quantity with min level, storage-condition ranges (temp/flash point), hazard groups, advanced search/filters/sort/pagination, CSV export, QR-ish code labels for printing.
- **Chemical detail** — hazard identification, NFPA diamond, incompatibilities, first-aid / spill / fire / environmental / disposal guidance, PPE (facial, hand, body, respiratory), inventory by batch (with expiry), official documents, HSEE notes, audit trail.
- **Storage locations** — zones with category, capacity, ventilation, fire equipment, sensors, waste areas; usage vs capacity; linked SDS with expiry, audited.
- **Suppliers** — full CRUD, ratings, certifications, audit trail.
- **Inventory & movements** — batches with expiry, min levels, auto status (normal / low / quarantined / expired / waste), receive / issue / adjust / transfer with signed ledger, the product quantity is *derived* from its lots (never a second hand-kept figure), read-only for operators.
- **SDS library** — PDF upload (multipart), search/status filters (valid / expiring 90d / expired / missing), inline preview + download (audited), delete / mark archived, per-chemical latest-version logic.
- **Safety sheets** — retired on 2026-11-25. A chemical now serves exactly one document: the one-page
  *FDS simplifiée*, in **PDF and Excel** (see below). The `safety_sheets` table and every sheet already
  validated stay in the database and stay readable; `GET|POST /api/safety-sheets` answer **410** naming the
  replacement rather than 404, and `/safety-sheets` redirects to `/machines/fiches`.
- **Compliance** — two tabs: *Storage* (location checks: ventilation, fire, waste segregation, sensors, expiry, segregation distance) and *Regulatory register* (HSES Policy, ISO 14001, ISO 45001, LOTO, HazCom, …) each with progress %, gap checklists and actions.
- **Compatibility** — 23-group matrix (allowed / caution / isolate / avoid-me) + per-chemical incompatibilities.
- **Reports** — 5 report cards (inventory, chemicals, SDS coverage, compliance, movements) with date-range / group / location filters, CSV export and print preview.
- **Audit trail** — append-only log of create / update / delete / login / logout / download / movements / sheet generation, with JSON diffs, facet filters, CSV.
- **Users** — admin-only listing, create / edit / reset password / activate.
- **UX** — skeletons, empty states, toasts, optimistic deletes, mobile drawer sidebar, responsive grids.
- **Machine park (module 1)** — `/machines`: register of every equipment (production machine, lifting gear, compressor, transformer, welding station, press, …) with internal code (`MCH-<plant>-<yy>-NNN`, auto-issued), family, plant + exact position, manufacturer, model, serial number, first-installation year, state and criticality, declared safety functions and hazard sources. Filters (search / family / state / open gap), pagination, per-row counters (documents, manual, fiche status), **Excel register export** (`GET /api/reports/machines`, same grammar as the chemical report: title block, filters, frozen panes, print titles, gap sheet).
- **Machine documents & generated safety documents** — per machine: upload of the instruction manual (PDF with text layer), job sheets, notices, maintenance range, plans, photos, videos, certificates (extension checked against the declared kind, 40 MB, sha256 audited). From the **manual text**, the platform derives a **workplace safety fiche** (risks electrical / mechanical / ergonomic / stored energy / noise / lifting / radiation…, prevention measures, mandatory PPE with its standard, lockout-tagout sequence, critical handling points) printed as a **one-page A4 station sheet** (the plant's annex-5 layout) with its **Excel grid** — two formats of one document, one generation. The three-page analysis fiche and the machine safety checklist that were generated alongside it were retired on 2026-11-25: their export routes answer **410** with the motive, and the rows already validated remain in the database. Every retained line cites either a manual line (with its page) or a normative reference — a family-typical risk that the manual does not describe is listed as *to be confirmed on site*, never as proven. The generated fiche is a **draft** until a supervising role validates it (refusal requires a reason). Engine: `src/lib/machine-gen.ts` (deterministic), optional AI pass that may only add marked prevention suggestions. See the module section below (FR).

- **AI assistance (Microsoft 365 Copilot)** — a read-only conversational assistant over the screens: global drawer + per-screen entry points, four engines (Azure OpenAI in the LEONI tenant → Copilot Studio agent → LAN OpenAI-compatible model → offline local synthesis), a server-rebuilt context dossier limited to the caller's scope, every exchange audited as `ai_query`. See the section below (FR).

- **SDS/MSDS auto-import** — when creating a chemical, upload the supplier's PDF: product identity, CAS, formula, GHS class, signal word, H/P statements, pictograms, hazard level, PPE, first-aid / emergency / disposal texts and composition (section 3) are extracted into the form for review — and the PDF is auto-attached as the chemical's first SDS document. Endpoint: `POST /api/sds/parse` (engine: `src/lib/sds-parse.ts`, EN+FR 16-section heuristics).
- **One-page "FDS simplifiée"** — from any chemical detail page, the *FDS simplifiée* button downloads a single-page French safety sheet (A4 PDF) generated from the record and mirroring LEONI's internal template: blue header + section bands, GHS pictograms with FR H-statements, handling/storage bullets with a storage remark, green PPE guidance (hands/skin/eyes/respiratory), fire-fighting and spill measures, HSEE emergency numbers (31394005 / 198 / 31394004 / 31394052), organ-labelled first aid, and the orange `[Confidential]` footer. The same card offers the **workbook** (`?fmt=xlsx`, engine: `src/lib/fds-xlsx.ts`): the six rubrics are read back out of the printed A4, never typed a second time, so the two formats cannot drift apart — the workbook is sliced on the *printed* band titles (`FDS_BANDS` in `src/lib/fds-simple.ts`, seven bands of which six are rubrics), and it never re-states the plant's emergency numbers in a cell. `?lang=en` relabels the page (bands, physical-state row, credit line) while the supplier's own wording stays exactly as written. Endpoint: `GET /api/chemicals/[id]/fds?fmt=pdf|xlsx` (engine: `src/lib/fds-simple.ts`, pdf-lib; the EPI obligation signs and the wash-hands sign are drawn as vector ISO 7010 paths, the remaining prohibition icons come from `data/fds-icons/`).
- **Official GHS pictograms** — every hazard pictogram (chemical lists, detail page, form picker, safety sheets, FDS PDF) uses the **international UN/UNECE standard artwork GHS01–GHS09**, taken from the UNECE EPS originals (via Wikimedia Commons) and shared as vector paths in `src/lib/ghs-pictograms.ts`.
- **ISO 7010 mandatory-action (EPI/PPE) pictograms** — every place where protective equipment is shown (chemical detail *Required PPE* card, workplace safety sheet section 3, the PPE picker in the chemical form, the *FDS simplifiée* PDF) uses the **standard obligation sign**: white symbol on the ISO blue disc `#005387`, never a generic UI icon. Covered signs: M004 eye, M013 face shield, M017 respiratory, M016 mask, M009 gloves, M026 apron, M010 clothing, M008 footwear, plus M001 general, M002 notice, M003 ear, M011 wash hands, M012 handrail, M014 head, M015 hi-vis, M018 harness, M019 welding, M024 walkway.
  Register items are mapped to signs in `src/lib/ppe-signs.ts` (`goggles`→M004, `face_shield`→M013, `half_mask`/`full_mask`→M017, `dust_mask`→M016, `*_gloves`→M009, `chemical_apron`→M026, `lab_coat`→M010, `safety_shoes`→M008) and the signs are always listed head-to-toe (`PPE_SIGN_ORDER`).
  Artwork comes from the Wikimedia Commons SVGs of the ISO 7010 signs and is normalised in `src/lib/iso-7010.ts` (`PPE_SIGNS` = absolute M/L/C/Z paths in one 265×265 space, transforms baked, `PPE_SIGN_LABELS` = `iso`/`fr`/`en`/`ar` caption; regenerate with `python3 tools/iso7010/gen-iso.py` — the Commons SVG sources live in `tools/iso7010/svg/`, and running the generator reproduces the committed module byte-for-byte). The same path data feeds the browser (`<path fill-rule="evenodd">`) and the PDF (`drawSvgPath`, which fills with the **non-zero** rule — glyphs are therefore re-wound by nesting depth; measured worst difference 0.089 % of covered pixels, 39/39 paths parse).
  **`/ppe-signage`** (sidebar → *PPE Signage (ISO 7010)*) is a printable A4 sheet of the whole set with the standard reference, the safety phrase in FR/EN/AR and the register items each sign stands for.
### Tooling, artwork sources and regression tests

| Path | What it is |
|---|---|
| `tools/iso7010/` | the 26 ISO 7010 mandatory-action SVGs (Wikimedia Commons) + `gen-iso.py` → `src/lib/iso-7010.ts`, with its own README explaining the normalisation and the even-odd → non-zero re-winding |
| `tools/ghs/` | UNECE GHS01–GHS09 SVG sources + `gen-ghs.py` → `src/lib/ghs-pictograms.ts` |
| `src/lib/scope.ts` | the whole per-plant rule: `siteScope`, `assertSite`, `effSite`, `own.chemical/location/inventory/movement/sds/sheet`, `auditScope` |
| `scripts/test-site-scope.ts` | 28 assertions on isolation + credential throttling (`npm run test:scope`) |
| `scripts/render-ppe-signs.ts`, `scripts/render-fds.ts` | PDF-side checks: every sign path parses; the FDS keeps one page and embeds the signs as vector curves |
| `scripts/qa/*.py` | HTTP end-to-end suites for the signage surfaces and the country dashboard |
| `src/lib/alerts.ts` | alert engine: what is worth announcing, who is mailed, the French mail text, the monthly count calendar |
| `src/lib/mail.ts` | delivery: optional SMTP (`HSEE_SMTP_URL`) with an always-available outbox of `.eml` files |
| `tools/alerts/` | `register-task.ps1` + `run-alerts.ps1` — Windows Task Scheduler entry point for unattended runs |
| `scripts/test-zone-alerts.ts` | 33 assertions on zone responsibility, alert routing and mail dedupe (`npm run test:zones`) — resets the stock alert state first, so it replays on the same day |
| `src/lib/db.ts` | persistence contract: WAL, `synchronous=FULL`, `busy_timeout`, `tx()` for every safety-relevant write, `syncChemicalQuantity()` as the single definition of a product's quantity |
| `scripts/seed-guard.ts` | refuses `npm run seed` / `seed:demo` on a populated database — both scripts *replace* `data/hsee.db` and delete `data/uploads`; `-- --force` is the explicit opt-in |
| `scripts/fix-sds-files.ts` | one SDS file per product: refuses a shared attachment (a foreign safety sheet believed as one's own) and regenerates the missing copies (`npm run check:sds-files`, `-- --fix` to repair) |
| `scripts/check-quantities.ts` | integrity report — product sheet vs. sum of lots, lot balances not explained by the ledger, duplicated movements; `--fix` re-derives under a transaction (`npm run check:quantities`) |
| `tsconfig.scripts.json` | makes the control scripts themselves type-checked (`npm run typecheck:scripts`) — the main tsconfig excludes `scripts/`, so a broken seed used to fail only at run time, after it had wiped the base |
| `src/lib/report-xlsx.ts` | the downloadable Excel workbook: 11 sheets laid out like the client collection file (cover with plant, contacts, KPIs and sources; inventory; composition with merged parent cells; CLP/GHS statements in French; use & controls; lots; ledger; SDS & compliance; zones; suppliers; appendix of every value with its normative source). Numbers are read through the same code as the screens (`compliance.ts`, `utils.ts`) — nothing is recomputed here, nothing is invented: a column without a real source is left out |
| `scripts/export-report.ts` | builds that workbook from the command line and re-reads it with a third-party parser to prove the counts match the database (`npm run report:xlsx [-- --site WTNMH] [-- --out dossier]`) |
| `scripts/test-report.ts` | 36 assertions on the download: authentication, plant scoping and refusal, real OOXML, frozen pane + autofilter + client header colour, one line per product/lot/movement, sheet totals equal to the sum of lots, read-only route with an audit line (`npm run test:report`) |
| `scripts/verify-zip.ts` | audits the shipped archive before anyone opens it: required files present, no `node_modules`/`.env.local`, the packaged DB re-read standalone, one attachment per product, no orphan file, and no watched source newer than the zip (`npm run verify:zip`) |
| `scripts/pack-zip.sh` | the one command that closes a delivery: finds the running server by port (never a `.pid` file nobody writes), checkpoints the WAL so `hsee.db` is not caught mid-transaction, drops `data/uploads/pending`, writes `../hsee-platform.zip`, then runs `verify:zip` so the archive either passes in front of you or the command fails — `npm run pack:zip` |
| `scripts/test-safety.ts` | 62 assertions on the safety-relevant paths: 8 concurrent withdrawals lose nothing, refusals write nothing, `adjust` must state its mode, over-stock actually alerts, DB pragmas, and one resolvable safety-sheet file per product; it also re-derives the totals and leaves no test row behind (`npm run test:safety`) |
| `scripts/test-parc-import.ts` | 137 assertions on the three module-1 intake paths: nameplate reading out of a real PDF (FR/EN/DE labels, accent-folded so `Modèle` matches, scanned manual refused instead of guessed), the workbook import of an existing inventory (header row found under a report title, columns matched by alias never by position, family/sub-site resolution, one `tx` write that completes without clearing, `import_note` provenance that names the sheet as well as the row, a four-sheet plant workbook (repeated section headers read as blocks, not machines; a column assigned by hand that contradicts a header is refused by name), the template re-read by the same code that wrote it — and every fixture row carries the `ZZ-PARC` marker, so a recipe can never complete or delete a real plant machine, then the A4 itself — the nameplate band costs no extra sheet, the photo frame takes only what is left, and a light or a thirty-hazard station keeps the same page count with or without the dossier. Run with `npm run test:parc` (needs the dev server), `npm run test:parc:offline` for the no-server part |
| `scripts/test-fds-override.ts` | 25 assertions on the simplified-SDS correction layer: normalisation (empty section cancels, 900-character cap, unknown keys refused), the annex typography of the corrected text, then the PDF actually produced — corrected sentence printed, replaced sentence gone, the three plant emergency numbers unchanged through the override, footer naming sections/author/date, and one page kept under an oversized section (`npm run test:fds-override`) |
| `scripts/test-machines.ts` | 385 assertions on the machine module: dictionaries and generator determinism, the plant → sub-site → process-zone classification (17 of them: seeded referential, per-plant writes, shared zones refused to a plant account, invalid / crossed / foreign / deactivated refs refused 400, 409 on deleting an occupied entry, filters), real generation, every export re-read cell by cell, plant scoping, roles, and a final state check that leaves nothing behind (`npm run test:machines`, `--offline` for the no-server part) |
| `scripts/demo-fiches.ts` | 40 checks on a throwaway copy of the database: two classified machines, manual, A4 workstation page + grid + plant register (the analysis fiche and the checklist are no longer generated), each artefact re-read after writing (image objects, printed lines, emergency numbers) (`npm run machines:demo`) |
| `scripts/test-pages.ts` | 24 assertions on the screens themselves: every route answers 200 (or redirects with a live target), no client hook is called from a server component (`/sds` and `/compliance` both rendered a 500 for every account until 2026-11-28), a page that reads the database declares `force-dynamic`, no list screen accepts a single API page (the register loaded 500 of 731 rows), every table header carries `scope`, a clickable row is reachable by keyboard, dialogs are named and keep focus, the three recovery screens exist, the English-string ratchet cannot grow, and the cross-origin write guard answers 403 while `curl` still passes (`npm run test:pages`, `--offline` for the static half) |
| `docs/securite/` | the engineering dossier: numbered requirements, failure-mode analysis, deviation register, review record, `tracabilite.csv` |
| `src/lib/ai.ts` | AI assistance: engine selection (Azure OpenAI / Copilot Studio / LAN model / offline synthesis), context dossier, prompt sanitiser, Copilot hand-off, `ai_query` audit |
| `scripts/test-ai.ts` | 57 assertions on the assistance: dossier fidelity, egress on/off, dead-service fallback, Direct Line v3 handshake, deep-link policy, scope refusal, audit row (`npm run test:ai`) |

Regeneration is deterministic and reviewable: re-running a `tools/` generator rewrites the
committed `src/lib/*.ts` with no diff, so the SVG sources stay the single source of truth.

- **Per-plant data isolation** — every account except `admin` and `country_manager` is bound to one plant via `users.site_code`, and that binding is enforced **server-side**, not in the UI: `src/lib/scope.ts` (`siteScope`/`assertSite`/`effSite`/`own.*`) clamps list queries, hides other plants' rows, answers **403** on foreign `GET/PATCH/PUT/DELETE`, rejects re-assigning a row to another plant, pins new locations/chemicals to the account's plant, restricts `/api/dashboard?scope=country` and the emergency-number editor, and narrows the audit trail to the account's own activity + its plant's rows. The client mirror of the rule is published as `<div data-site-scope>` by `Shell`, which pins `readSite()` and turns the plant switcher into a locked chip. Bind accounts on **User management** (column *Plant scope*); existing rows are migrated automatically (`NULL` for country-wide roles, `WTNSB` for the rest). Verified with `npm run test:scope`.
- **Credential throttling** — `POST /api/auth/login` counts failures per e-mail + source address (6 per 10 min → HTTP 429, in-process limiter in `src/lib/rate-limit.ts`), unknown e-mails and wrong passwords return the identical 401 body, and the minimum password length for new/changed accounts is 8 characters. Demo credentials were removed from `scripts/export-snapshot.sh` (it now reads `HSEE_USER` / `HSEE_PASS`).
- **Per-site Excel import** — each plant uploads its own LEONI *green chemical data collection* workbook from the Chemicals page (**Import Excel**, top right): the file is parsed with the same sheet mapping as the WTNSB seed (inventory, ingredients, GHS, use & control, VOC) and **upserted into the currently selected site** — matching rows update, new rows insert, nothing is ever deleted; references already owned by another plant are reported as conflicts. Suppliers and storage locations are created on demand for the site. A re-import refreshes the hazard data but never the stock: the workbook carries no current-quantity and no reorder-threshold column, so `quantity` and `min_quantity` of existing products are left to the zone responsible (writing the declared capacity into `quantity` used to make the over-stock and low-stock controls tautological on every imported row — see the safety section). Endpoint: `POST /api/import/excel` (multipart `file` + `site`, EDIT_ROLES; engine `src/lib/excel-import.ts`).
- **Per-site emergency numbers** — the four HSEE contacts printed on the *FDS simplifiée* (Fire/SOS, Protection civile, Infirmerie, HSEE info — *Health, Safety, Environment & Energy*) are editable per plant on the new **Sites & Emergency** page (`/sites`). Stored in `site_settings`, served by `GET /api/sites` + `PUT /api/sites/[code]`, and used live by the FDS generator (template defaults: 31394005 / 198 / 31394004 / 31394052).
## Rapport Excel téléchargeable (`/reports` → « Rapport Excel (.xlsx) »)

Le classeur est construit côté serveur par `src/lib/report-xlsx.ts` (exceljs) et servi par
`GET /api/reports/export`. Il reprend la grammaire du fichier de collecte du client
(`WTNSB_Luxshare green chemical data collection.xlsx`, V2) et la complète :

| Feuille | Contenu |
|---|---|
| 0. Synthèse | plante, adresse, numéros d’urgence du site, destinataires, version du gabarit, horodatage, chiffres clefs, contenu du classeur, sources et réserves |
| 1. Inventaire | un produit par ligne : réf., désignation FR, CAS, n° ONU, fabricant, catégorie, forme, quantité (somme des lots), seuil, capacité, entrées et sorties sur 12 mois, nombre de lots, zones, incompatibilités, mention d’avertissement, statut FDS, score de conformité |
| 2. Composition | composants et bornes de concentration, **cellules parentes fusionnées** sur les lignes d’un même produit, comme dans le fichier d’origine |
| 3. GHS & danger | classes SGA, codes H et P **avec leur texte réglementaire français** (règlement UE 1272/2013), pictogrammes, NFPA 704, groupe d’emballage |
| 4. Utilisation & maîtrise | forme/aspect, odeur, températures, consignes de stockage, EPI (libellés EN 374/166/140), premiers secours, intervention, filière déchet |
| 5. Lots & stockage | chaque contenant : zone, bâtiment, lot, quantité, seuil, réception, péremption, jours restants, responsable, note |
| 6. Grand livre | mouvements sur 12 mois, quantités signées, auteur, motif |
| 7. FDS & conformité | FDS jointive (version, émetteur, émission, échéance, fichier), score et **libellés des contrôles en échec** |
| 8. Zones de stockage | capacité en lots, occupation, ventilation, extincteur, kit anti-déversement, rétention, températures, groupes co-stockés |
| 9. Fournisseurs | coordonnées, certifications, note, couverture FDS (« reçues / attendues ») |
| A. Annexes & sources | chaque valeur utilisée (catégories, classes, codes H/P, pictogrammes, EPI, N° ONU, codes déchet) avec sa source normative |

Mise en forme : bandeau de titre par feuille, en-têtes sur la couleur du gabarit client (`#44546A`),
largeurs calculées, textes à la ligne, lignes alternées, **volet figé** (titres + colonnes
d’identification), **filtre automatique**, formats de nombre et de date, mise en page A4 paysage avec
répétition des en-têtes à l’impression, et couleur d’alerte sur seuil bas, dépassement de capacité,
échéance dépassée, EPI non renseigné, FDS absente.

Garanti par `npm run test:report` (36 assertions) : la route est authentifiée et scopée (un compte
lié à une usine ne peut pas exporter une autre usine, 403), le fichier est un OOXML qui se relit,
ses compteurs égalent la base **ligne par ligne**, la quantité d’un produit reste la somme de ses
lots, la route n’écrit aucune donnée métier et laisse une ligne d’audit nommant le fichier remis.
Le même classeur se produit sans navigateur : `npm run report:xlsx` (sortie dans `out-report/`,
auto-vérifiée).

À quoi il ne sert pas : c’est un outil de suivi, pas une FDS. Les quantités, échéances et EPI
doivent être confrontés au document officiel du fournisseur avant toute décision de protection ;
les 62 FDS générées portent d’ailleurs la mention « à remplacer par le PDF du fournisseur ».

## Module 1 — gestion du parc machines : registre, documents et fiche de sécurité au poste

Le module répond à la demande du cahier des charges : centraliser le parc (machines de production,
appareils de levage, compresseurs, transformateurs…), gérer la documentation par machine, et
**générer automatiquement à partir du manuel du fabricant** le document qui va au mur du poste : la
**page A4 « au poste »**, avec sa **grille en classeur** à remplir à la main. Ce sont les deux formats
d'un même document, produits en une seule génération à partir d'un même instantané enregistré avec la
fiche. La fiche d'analyse longue et la checklist de sécurité que le générateur produisaient aussi ont
été retirées le 2026-11-25 — le catalogue de l'application tient dans ce que le poste utilise.

**Ce qui est enregistré par machine** — désignation, code interne (attribué par la plateforme :
`MCH-WTNSB-26-001`), famille (14 familles : production, convoyeur, levage, compresseur,
transformateur, poste de soudage, presse, moulage, découpe, assemblage, traitement de surface,
utilités, laboratoire, autre), plante et emplacement exact (zone + position au sol), constructeur,
modèle, n° de série, année de 1re installation, état (en service, en maintenance, consignation en
cours, arrêtée, retirée, à l’essai…), criticité, fonctions de sécurité déclarées (arrêt d’urgence,
bimanuelle, rideau, verrou de porte, limiteur de vitesse, soupape…) et énergies à condamner. Un
champ vide n’est jamais comblé par la plateforme : il remonte en avertissement (`validateMachine`).

**Importer l’inventaire que l’établissement tient déjà** — `POST /api/machines/import` (multipart
`file`, rôles d’encadrement ; `GET /api/machines/import?fmt=xlsx` rend le gabarit que ce même code relit).
Le tableur est d’abord **vérifié** : `dry_run=1` (le défaut) ne touche pas à la base et rend les colonnes
reconnues, celles laissées de côté avec leur lettre, ce qui serait créé ou complété, et chaque problème
avec son adresse. Les colonnes s’apparient **par alias, jamais par position**, et la ligne d’en-têtes se
trouve sous un titre de rapport. Un classeur d’établissement n’est pas d’une seule feuille :
`feuilles=toutes` les lit une par une, chacune avec sa propre ligne d’en-têtes, et une ligne qui répète
ses libellés (« Position » en tête de chaque bloc) est retenue comme **nom de section**, jamais importée
comme une machine — les lignes dont la case de position ne porte qu’un bruit de tableau (« Equipem. »)
reprennent cet emplacement, et le compte de ces reprises est rendu. Ce qu’un en-tête muet ne dit pas
s’attribue à l’ordre (`colonnes={"B":"name"}`, ou `B=name;C=model`, ou `MEB!B=name` pour une seule
feuille) ; un ordre qui contredit l’en-tête d’une feuille est **refusé et nommé**, un nom venu d’un ordre
est signalé une fois par feuille plutôt que sept cents fois. Chaque ligne écrite porte son origine :
`import « Inventaire SB.xlsx » · MEB ! ligne 5 · 2026-11-26`. Une passe complète, sous un seul `tx` :
elle complète sans jamais effacer, ne supprime aucune machine, et ne génère aucune fiche au poste — la
génération reste un geste contrôlé, machine par machine, qui refuse un parc sans manuel (409 motivé).
Exemple réel : WTNSB repris depuis `Inventaire SB.xlsx` (Google Drive, quatre feuilles Coupe / MEB / RBA
/ MRA COC) → **731 machines**, `MCH-WTNSB-26-001` à `-731`, 31 blocs d’emplacement, `N° IMMO` et les
colonnes de série vides laissées de côté et dites, aucune famille dans le fichier donc 731 machines à
classer — annoncé dans le même rapport, avant l’écriture.

**Documents** — manuel d’utilisation, fiche de poste, notice, gamme de maintenance, plan, photo,
vidéo, certificat, compte rendu. Le fichier est écrit dans `data/uploads` sous un nom préfixé par
la référence, son extension est contrôlée contre le type annoncé, son empreinte sha256 est journalisée.
Pour les quatre types analysables, la plateforme extrait le **texte et le nombre de pages** du PDF
(`unpdf`) : c’est ce texte qui sert de source à la génération, et un PDF scanné est signalé comme
tel au lieu d’être lu comme un document vide.

**Ce que la génération met au dossier** (brouillon, puis validé ou refusé par un rôle d'encadrement) :
les dangers avec leur niveau, chacun appuyé sur **une ligne recopiée du manuel et sa page** ; les mesures
de prévention ; les EPI obligatoires avec leur norme (EN 166, EN 388, EN ISO 20345:S3, EN 352-1/-2,
EN ISO 11611…) ; la séquence de **consignation** (LOTO) — les énergies déclarées sur la machine sont
nommées à l'étape de purge ; les points critiques de manipulation cités du manuel ; et les avertissements
(manuel court, dangers attendus non décrits, fonctions de sécurité non renseignées, couverture
partielle). Rien de ce contenu ne se perd : c'est lui qui remplit la grille de dangers et les consignes de
la page A4. Ce qui a disparu, c'est le document de bureau qui le déroulait sur trois pages.

**Ce qui a été retiré, et comment le contrat l'a absorbé** — le 2026-11-25, sur demande explicite de
réduire le catalogue aux trois documents qui servent (fiche au poste, FDS simplifiée, rapports
d'inventaire) : `buildFichePdf` / `buildFicheWorkbook` / `buildChecklistPdf` / `buildChecklistWorkbook`
et `buildChecklist` sont **supprimés du code**, pas seulement cachés, avec les boutons, l'onglet et les
clés de langue devenus orphelins. Les **tables** `machine_checklists` (ses points de contrôle restent
dans sa colonne `items`, en JSON — il n'y a jamais eu de table `machine_checklist_items`) et
`safety_sheets`, avec leurs lignes déjà validées, restent en base et se relisent
(`GET /api/machines/[id]`, `GET /api/chemicals/[id]`).
Une route retirée ne fait pas semblant d'ignorer la demande : elle répond **410** avec le motif et le lien
qui remplace (`?gabarit=fiche`, `…/checklists/[id]/export`, `/api/safety-sheets`). Un `?fmt=` inconnu reste
un **400**.

**La page A4 « au poste » (gabarit de l'annexe sécurité)** — `?gabarit=poste`, le gabarit par défaut. Devant la machine, le modèle de l'établissement est
une page unique A4 (celle de l'annexe « Fiche sécurité au Poste de travail », IT TN 3501 · Annexe 5) :
identification du poste et photo en regard de la légende, consignes générales à gauche / particulières à
droite, **grille des dangers à une case par danger** (les cases non concernées portent `RAS`, jamais un
blanc — un vide se lit « rien à signaler » alors qu'il veut dire « personne n'a regardé »), risque
chimique, rangée d'EPI avec les **pictogrammes ISO 7010 dessinés par la plateforme**, puis secours /
incendie avec les **numéros d'urgence de la plante** (lus dans `site_settings`, jamais codés en dur) et
le mot de garde du document d'origine (`#[Internal]`). Les trois lignes de tête du gabarit — `Machine`, `Marque type`, `Description de poste` — se lisent dans le
dossier : constructeur et modèle jointis, note de poste du dossier ou à défaut titre du document
« Fiche de poste » joint, plante · zone rattachée · position au sol. Faute de matière la ligne reste à
compléter et le manquement est écrit sur la fiche (« aucune description de poste au dossier … ») ; une
phrase trop longue pour la page est bornée à 112 caractères **avec l'avertissement qui l'annonce**, la
phrase intégrale restant dans la fiche.

Le gabarit s'adapte au contenu : la grille passe
à quatre colonnes au-delà de quinze dangers et, si les listes débordent vraiment, le bloc part entier sur
la page suivante — rien n'est tronqué pour faire tenir une page. Le PDF et la feuille Excel
(`grille-au-poste.xlsx`) partent du **même payload enregistré avec la fiche** : la page affichée est
exactement ce qui a été validé, pas une version recomposée depuis des données qui auraient bougé depuis.

**Garde-faux de génération** — la règle est la même que pour les FDS : la plateforme ne fait pas
avancer le modèle à la place de la machine.

| Cas | Comportement |
|---|---|
| danger décrit dans le manuel | retenu, avec la ligne citée et sa page (`origin: manuel`) |
| danger attendu pour la famille mais absent du manuel | listé **« à confirmer sur place »**, sans preuve inventée (`origin: famille`) |
| manuel sans texte (scanné) ou trop court | la fiche est produite mais porte l’avertissement qui interdit de la valider en l’état |
| IA disponible | ne peut ajouter que des mesures **marquées « proposition IA — à valider »**, jamais un danger ; le moteur est annoncé dans la fiche |
| IA indisponible | le motif de repli est **dit** dans la réponse (`ai: « aucune : génération sur les règles de la plateforme »`), pas masqué |
| fiche générée | statut `draft` ; validée ou refusée par `hsee_manager`/`country_manager`/`admin`, refus motivé obligatoire ; une fiche tranchée ne se re-valide pas |
| regénération | nouvelle version (`2.0`), la précédente reste au dossier avec sa décision |
| export | le même payload relu, aucun texte réécrit ; PDF et classeur portent la référence machine, les pages du manuel et la mention de non-certification |
| données absentes de la page au poste | elles sont **dites** sur la page : cadre photo tramé portant « pas de photo dans le dossier », `RAS` dans les cases sans danger, et un bandeau rouge quand la plante n'a aucun numéro d'urgence enregistré |

**Classement du parc** — une machine se range **plante → sous-site → zone de process**. Le sous-site
est propre à la plante (`Hall 1`, `Hall 2` à WTNSB ; `LTN1`, `LTN2`, `LTN4` à WTNSO) ; la zone de
process est **commune à toutes les plantes** (`Magasin import`, `Parc coupe`, `VKF`, `Pagoda`,
`Montage`, `Moussage`, `Magasin export`, `Atelier technique`, `Atelier bâtiment`, `Zone déchets`),
parce que le process ne change pas d'un site à l'autre et que deux orthographes de « Parc coupe »
ruinent tout comptage. Le référentiel est une table (`machine_areas`), pas une chaîne libre ni un
dictionnaire figé du code : il s'édite à l'écran, dans la carte « Emplacements du parc » en bas du
registre, et se nomme `GET/POST /api/machine-areas`, `PATCH/DELETE /api/machine-areas/[id]`.
Écritures : un compte plante crée et renomme ses sous-sites ; les zones communes sont réservées à
`admin`/`country_manager`/`hsee_manager`. Une entrée qui porte encore des machines **ne se supprime
pas** (409 avec le compte de ce qui bloque) — on la désactive : elle disparaît des choix de saisie,
les machines déjà classées gardent leur rattachement. Un rattachement est validé à l'écriture
(`checkAreaRef` : l'id existe, c'est le bon niveau, le sous-site est de la plante de la machine,
l'entrée est active), sinon 400 — une machine silencieusement non classée ne se retrouve plus
quand on compte un hall. Non classée reste visible : filtre `non_classees=1`, colonne « non classée »
au registre, deux avertissements à l'enregistrement, et une feuille « 4. Par sous-site » dans
l'export du parc qui compte les machines, les critiques, les sans-manuel et les zones occupées.
La page A4 au poste réimprime cette ligne depuis le registre **à l'impression** (pas depuis le texte
figé de la fiche) et l'annonce en pied de ligne quand le classement a bougé depuis la génération.

**Les deux repères annotés sur la photo sont devenus des champs** — l'annexe dessine à côté de la photo du
poste « Bouton d'arrêt d'urgence » et « Bouton de mise en marche ». Faute de case où les inscrire, la page
générée ne pouvait pas dire où ils sont : `machines.stop_button_at` et `machines.start_button_at` (migration
`ALTER TABLE` au démarrage, éditables par le même `PATCH` que le reste du registre, deux champs du
formulaire) portent maintenant l'emplacement relevé au poste, et la fiche les imprime sous le cadre photo.
Un emplacement non saisi est imprimé **« à relever sur le poste »**, jamais deviné. Le pied de page reprend
aussi la ligne d'approbation de l'annexe — `validation : Technique / process owner / HSEE` — en plus du
`par` de qui a effectivement validé.

**Le gabarit suivi est l'annexe 5, pas une interprétation** — la page A4 au poste reproduit « Fiche
sécurité au Poste de travail » (`IT TN 3501 · Annexe 5`, **Etat 08.2023**), telle qu'elle a été fournie par
l'établissement : en-tête `Machine` / `Marque type` / `Description de poste`, photo du poste, les deux
colonnes de consignes, la grille `Risque / danger` à une case par danger comblée de `RAS`, le bloc
`Risque Chimique` avec le produit, la rangée `Equipement de Protection Individuelle Obligatoire (EPI)` en
pictogrammes ISO 7010, les blocs `Secours` / `Incendie` avec les numéros de la plante, la légende qui dit
d'où vient chaque danger, et le carré `#[Internal]`. Les cinq repères de suivi du document que l'annexe
pose en pied sont imprimés depuis les colonnes réelles de la fiche — `Mise à jour le` (mm/aaaa, comme
elle), `Date de création`, `Dernière modification`, `version`, `par` — et le numéro d'état du modèle est
une constante assumée (`POSTE_GABARIT_ETAT`) : il se change quand l'annexe change, pas à la volée. Ce que
l'annexe ne demande pas n'est pas ajouté : la page ne promet ni certification ni conformité. Exigence
tracée : **SEC-30**.


**Le tableau de bord se bascule** — trois boutons dans l'en-tête : *Les deux* (défaut), *Chimie*,
*Machines*. « Deux parties » ne veut pas dire « les deux en même temps » quand on pilote une ligne :
le basculeur laisse l'agent avec la seule moitié qui le concerne, sans que l'autre disparaisse de la
plateforme (les deux bandeaux et leurs chiffres restent les mêmes, seulement l'un des deux affiché).
Le choix est local à l'écran — c'est un filtre de travail du jour, pas une préférence de compte, qui
elle reste enregistrée en base. Les libellés des boutons sont ceux des bandeaux de partie : ce que le
bouton annonce est exactement ce qu'il montre, et il n'y a pas seconde formulation à traduire.

**Tableau de bord en deux parties** — *Chimie* (produits, stock, FDS, zones de stockage, déchets) puis
*Machines* (parc, manuels, fiches au poste, manquements), chacune annoncée par son bandeau. La seconde
partie ne recompte rien : `dashboardParc()` (`src/lib/machines-db.ts`) relit les lignes que le registre
sait déjà filtrer, sur le même périmètre de compte, et `/api/dashboard` les renvoie dans `machines`. Les
six compteurs (machines, sans manuel, fiches à valider, non classées, vérifications à faire, fiches
validées), le comptage sous-site par sous-site et la liste « ce qui empêche une fiche d'être affichée au
poste » viennent de là, avec un lien qui ouvre le registre **déjà filtré sur ce manquement**
(`/machines?gap=no_manual`). §H du même test compare ces chiffres au registre requête par requête.

**Numéros d'urgence** — une seule source, la table `site_settings` de la plante (`src/lib/site-settings.ts`
→ `emergencyFor`, `src/lib/emergency.ts` pour les libellés) : la FDS simplifiée d'un produit et la fiche
de sécurité au poste de la machine impriment les quatre mêmes numéros, parce qu'ils lisent la même ligne.
Il n'y a pas de seconde copie des contacts pour les machines, et rien n'est codé en dur dans un gabarit.
Choisir l'anglais ne change que les mots autour des chiffres : « In case of fire : 31 394 005 », jamais
un numéro recomposé. Le contrôle porte sur les deux PDF relus, et la section §H vérifie en plus que les
quatre numéros imprimés sont les mêmes dans les deux langues d'une même fiche au poste.
`npm run test:machines` (§D bis) vérifie les deux documents **relu après impression**, pas les objets
mémoire : 4 numéros communs entre la FDS réellement servie par `GET /api/chemicals/[id]/fds` et la page
au poste réellement servie par `…/export?gabarit=poste`.

**Deux familles, deux colonnes de même poids** — la navigation latérale est écrite en miroir : *Inventaire
chimique* (produits, stock, zones de stockage, bibliothèque FDS, fiches de sécurité au poste) et *Sécurité
machines* (registre du parc, manuels & fiches techniques, fiches au poste, sous-sites & zones), le reste
— conformité, compatibilité, signalétique, fournisseurs, plantes, alertes, rapports, main courante —
tenant dans un bloc commun. Les trois écrans machines de plus sont en **lecture seule** : ils montrent, et
l'écriture reste sur le dossier de la machine, pour qu'un document ne puisse pas être rattaché à une
machine depuis une liste de tout le parc par mégarde.

**La photo de la fiche au poste vient du manuel, ou de ce que l'agent téléverse** — l'annexe 5 dessine
un cadre « Photo : » sous le titre ; la plateforme l'emplit par deux voies, et par aucune autre. La
première est celle du dossier : la dernière image (`png`/`jpg`) jointe à la machine. La seconde est
l'extraction : `POST /api/machines/{id}/documents/{docId}/figure {page}` ouvre le manuel PDF, liste
les images *de cette page* (`GET … ?page=N` rend le compte rendu — dimensions, octets, encodage, et
ce qui a été écarté avec pourquoi), sort la plus grande, l'enregistre comme pièce jointe « photo » et
la désigne comme la photo du poste (`machines.photo_doc_id`, `ON DELETE SET NULL` : supprimer
l'image fait retomber la fiche sur le dossier, pas sur une page blanche). Un JPEG déjà encodé dans le
manuel est **recopié octet pour octet** — pas de ré-encodage : une photo de sécurité recompressée
perd les détails que l'opérateur doit reconnaître, et le contrôle §L vérifie les pixels ligne à ligne,
pas seulement la présence d'un fichier. Une page sans image exploitable est un refus 409 qui dit quoi
faire à la place (« téléversez la photo au poste ») ; jamais un cadre rempli par une capture floue.

**Les pictogrammes de danger sont un corpus, pas un coup de pinceau** — `src/lib/iso-7010-warn.ts`
porte 21 signes d'attention ISO 7010 (W001…W029), générés par `tools/iso7010/gen-warn.py` depuis les
SVG de Wikimedia Commons (chacun porte son code, sa phrase de sécurité en français et en anglais, sa
licence `PD-self`/`PD-ineligible` lue sur la page du fichier et l'URL de cette page). Le générateur
fond les transforms, convertit les primitives, transforme les contours en rubans remplis, ramène tout
dans le carré 265 × 265 partagé par l'écran et le PDF, et **écarte la bordure que le fichier source
dessine en `stroke`** : le contour noir est posé par le moteur de rendu (13/265 en SVG, 5 % au PDF),
sinon le signe s'imprime avec un trait d'épaisseur d'emprunt. Un signe qui ne se normalise pas
honnêtement est *rejeté et dit*, jamais approché à la main — `tools/iso7010/sheet.py` rend la feuille
de relecture en PNG pour que le contrôle porte sur le dessin.
Le danger de la grille choisit son signe ainsi, dans cet ordre : **le code que le manuel cite
lui-même** (« apposer ISO 7010 W012 sur l'armoire » → `voltage`, §L le prouve de bout en bout), puis
le mot du danger dans la famille autorisée (`RISK_WARN_SIGNS`), puis rien. Rien = la case reste sans
pictogramme : le bruit et les vibrations, la manutention manuelle n'ont pas de signe W dans le corpus,
et poser un triangle générique ferait croire à un avertissement « général » là où l'annexe attend un
message précis. `/ppe-signage` expose la base complète — les 21 signes, leur licence, et pour chacun
les familles du registre qui y pointent.

**Tout ce que l'annexe laisse à la main s'édite avant impression** — `PATCH /api/machines/{id}/fiches/{ficheId}`
et son écran (bouton « Corriger » sur une fiche brouillon ou renvoyée, dans `/machines/fiches`) :
description de poste, les douze cases « Risque / danger » et le pictogramme de chacune, les cases EPI,
consignes générales et particulières, réflexes de secours, produits et leur note, les deux repères de
boutons, la photo. Pas une rubrique de plus : les numéros de secours, la classification `#[Internal]`
et l'emplacement ne s'éditent pas là — ils se prennent aux réglages de la plante et au registre, sinon
deux pages affichées dans deux ateliers pourraient dire deux choses différentes. Une fiche validée ou
renvoyée est fermée (409) : on regénère une version, on ne réécrit pas ce qui a été tranché. La
correction est tracée dans le document (`poste.edited = { at, by, fields }`) et le pied de l'A4, qui
porte déjà « Dernière modification » et « par », les porte pour la correction — comme sur le papier.
Le PDF et le classeur au poste sortent du même instantané : §L relit la correction dans les deux.

**Un document, une maison** — l'entrée « Fiches de sécurité au poste » a quitté le groupe *Inventaire
chimique* sur demande expresse (quatre lignes de chaque côté) : la page `/safety-sheets` redirige vers
`/machines/fiches`, et le KPI du tableau de bord pointe sur le parc machines. Deux fiches concurrentes
devant la même machine, c'est deux versions de la même consigne au mur. Depuis le 2026-11-25 le produit
chimique n'a plus non plus deux documents : sa fiche d'affichage a été supprimée et il ne sert que la
**FDS simplifiée, en PDF et en classeur** ; l'historique déjà rédigé (`safety_sheets`) reste en base.

**Langue du compte (FR/EN)** — le sélecteur est dans la barre du haut, à côté du choix de la plante ;
deux segments, un clic. Le français est la langue de départ, la préférence est **écrite en base**
(`users.lang`, `NOT NULL DEFAULT 'fr'`) et non dans la mémoire du navigateur : changer d'atelier ne remet
pas la langue à zéro, et `<html lang>` est rendu dès le premier octet du document. Le chemin est
`POST /api/auth/lang` → `UPDATE users` → ligne de main courante (`update · user · {champ: langue, avant,
apres}`) → `router.refresh()`, qui rend aussi les titres calculés côté serveur. Un choix de langue est
**par compte** : deux postes ouverts côte à côte peuvent lire dans deux langues.

**Deux tables, un seul principe** — les libellés rangés sous une clé vivent dans `UI` ; ceux que les écrans
du parc écrivent en clair dans le JSX vivent dans `SCREEN_EN` (`src/lib/ui-lang.ts`), indexés par la chaîne
française **exacte**, et atteignables par `const { tr } = useLang()`. Indexer par le français et non par une
clé inventée est ce qui rend la traduction inoffensive : en français, `tr()` renvoie la chaîne d'origine au
caractère près, donc aucun écran historique ne bouge quand on ajoute une langue. En anglais, une chaîne
absente de la table reste en français — visibilité immédiate d'un trou, jamais une réécriture silencieuse
d'une consigne. La section §J du test ferme ce trou par construction : les 259 chaînes `tr()` du code ont
toutes leur clé, aucune clé ne dort sans chaîne correspondante, les espaces `{variable}` sont les mêmes
dans les deux langues, et les libellés des référentiels (familles, états, types de document, kinds
d'emplacement — rendus par valeur de table, pas par littéral) sont traduits eux aussi. La preuve est faite
à l'écran, pas sur le dictionnaire : la page du registre est relue avec la langue du compte basculée en
`en`, puis rendue en `fr`, dans les deux sens.

Ce que la langue choisit et ce qu'elle ne choisit pas est une règle, pas un effet de bord : elle rend les
mots de la plateforme — navigation, titres d'écrans, en-tête du tableau de bord, bandeaux, légendes et
en-têtes de colonnes de l'A4 « au poste », en PDF comme en classeur — et elle laisse tel quel ce qui vient
du dossier : le manuel du fabricant, les consignes validées, les noms de produits. Traduire une consigne
de sécurité sans relecteur humain serait pire que bilingue. Les mentions réglementaires (H/P du CLP, EPI,
catégories de déchet) vivent dans `src/lib/i18n.ts` avec leur texte officiel, en anglais, français et
arabe, et ne suivent pas le sélecteur. Le dictionnaire des libellés est `src/lib/ui-lang.ts` ; une clé
oubliée s'affiche **comme clé** à l'écran et `npm run test:machines` (§H) échoue sur ce seul cas, ce qui
rend le trou impossible à manquer. Exigence tracée : **SEC-29** (`docs/securite/EXIGENCES.md`,
`docs/securite/tracabilite.csv`).

Le gabarit approuvé n'est pas reformulé : les libellés de l'A4 sont recherchés **par leur texte français**
(`posteLabels()` dans `src/lib/machine-export.ts`), donc la page française sort mot pour mot comme avant,
et un libellé que l'anglais ne connaît pas reste en français au lieu de devenir un trou. Une fiche
imprimée sans `?lang=` prend la langue du compte qui imprime. Le FDS simplifiée est traduit dans ses deux
formats : le classeur n'a pas de libellés à lui, il est relu sur la page, donc ce qui est dit en anglais
sur l'A4 sort en anglais dans la feuille. Le retrait des deux documents a servi de contrôle : huit clés de
`src/lib/ui-lang.ts` devenues orphelines ont été effacées après avoir vérifié par `grep` qu'aucun écran ne
les lisait plus, et §J échoue désormais si une clé ne sert plus nulle part.

**Commandes** — `npm run test:machines` (385 assertions : référentiel, déterminisme du générateur,
classement du parc, génération réelle, exports relus ligne à ligne, documents retirés en 410, périmètre
plante, rôles, nettoyage complet) et
`npm run test:machines:offline` pour la seule partie sans serveur ; `npm run machines:xlsx` produit
le registre du parc hors navigateur (`out-machines/`) et le relit avec une bibliothèque tierce en
comparant ses compteurs à la base. Le parcours API est `POST /api/machines`,
`POST /api/machines/[id]/documents`, `POST /api/machines/[id]/generate`,
`GET /api/machines/[id]/fiches/[ficheId]/export?fmt=pdf|xlsx[&gabarit=poste][&lang=fr|en]`,
`GET /api/chemicals/[id]/fds?fmt=pdf|xlsx`, `GET /api/reports/machines`.
`npm run machines:demo` régénère un **dossier de démonstration complet** (deux machines fictives,
classées chacune dans un sous-site et une zone de process, un manuel de fortune, page A4 + grille +
registre du parc) dans une **copie** de la
base : la vraie base n'est pas touchée, chaque fichier est relu après écriture (pages, cases, numéros,
objets image) et le script sort en erreur au moindre écart.

**Limite assumée** — une fiche générée depuis un manuel est un **point de départ documentaire**, pas
une analyse de risques. L’analyse des risques reste celle de l’établissement (EN ISO 12100 §5,
article R. 4311-5 du code du travail français et ses équivalents locaux) : la plateforme cite les
sources, elle ne les remplace pas, et nulle part elle ne revendique une conformité ou une
certification. Un parc sans manuel téléversé ne produit rien : la génération est refusée (409) tant
qu’aucun document analysable n’est au dossier.

## HSEE Country Manager — global overview & cross-site benchmark

Signing in as **HSEE Country Manager** (`country@leoni.tn`) opens the dashboard on the consolidated
**LEONI Tunisia** view instead of a single plant. The same view is available to `admin` through the
*Country & benchmark* toggle.

- **Country KPIs** — plants reporting, chemicals in scope, high-hazard products, SDS coverage, composite
  HSEE score, open alerts (critical / low stock / waste drums).
- **Cross-site benchmark** — all seven plants (`WTNSO, WTNST, WTNSB, WTNMH, WTNMN, WTNMS, WTNZG`) ranked on one
  composite score built from four weighted pillars: **storage & segregation 25 %**, **register & documents 30 %**,
  **SDS coverage 25 %**, **alert pressure 20 %** (`src/lib/benchmark-weights.ts`). Each row shows rank, score meter,
  register size, hazard share, SDS status, failing stores, waste and alerts; **clicking a row drills down** into that
  plant’s own dashboard (it sets the active site and switches scope).
- **Pillar-by-pillar charts** — best / worst plant and the spread per pillar, plus score ranking, register size and
  country-wide hazard mix.
- **Country priorities** — an auto-generated gap list (expired or missing SDS, failing stores, low coverage,
  stock-outs, waste backlog) ordered by severity, each entry deep-linking to the plant.
- **Cross-plant lists** — SDS renewals, reorder-needed lines, waste drums and the alert feed all carry a *Plant* tag;
  every alert now stores its `site_code`.
- **CSV export** — the benchmark table exports to `hsee-benchmark-leoni-tunisia-<date>.csv`.

Engine: `src/lib/benchmark.ts` (scores), `GET /api/dashboard?scope=country` (payload),
`src/app/(app)/dashboard/DashboardClient.tsx` (`CountryView`). Scoring reuses `locationCompliance()` and
`chemicalCompliance()`, so a plant’s own dashboard, `/compliance` and the country benchmark can never disagree.
Access is driven by `COUNTRY_ROLES` / `canViewCountry()` in `src/lib/roles.ts`.

> The six satellite plants ship with **demo registers** (clones of WTNSB products, tagged
> *“Demo country-pilot record (benchmark fixture)”*) so the benchmark is readable out of the box.
> Remove them with `npx tsx scripts/seed-benchmark-demo.ts --purge` and replace them with each plant’s
> own workbook import. **WTNSB always keeps the real workbook data.**

## Data source — WTNSB Luxshare green chemical workbook

The default seed (`npm run seed` → `scripts/seed-drive.ts`) imports
**`data/source/WTNSB_Luxshare green chemical data collection.xlsx`** (V2 / report year 2026,
company **LEONI WTNSB**, Ezaarna-Est Kalaâ Kabira — imported from Google Drive):

> **`npm run seed` replaces the database** — `data/hsee.db*` is deleted and every stored SDS file
> under `data/uploads` goes with it, then the workbook rows are written. It now refuses to run on a
> populated base unless `npm run seed -- --force` (see `scripts/seed-guard.ts`). To refresh WTNSB
> from a newer revision of the workbook *without* losing the stock, the audit trail or the other
> plants, upload it on **/chemicals → Import Excel**: same sheet mapping, upsert, nothing deleted.

| Workbook sheet | Platform data |
|---|---|
| 2. Chemical Inventory (34 products) | chemicals, suppliers (22 manufacturers), 2 storage locations, inventory lines, quantities/capacity from Max Storage Volume, incompatibility → storage notes |
| 3. Ingredients (85 rows) | new **ingredients** table → “Chemical composition” card on each chemical (name, CAS, min–max %) |
| 4. GHS (per-product classifications) | `gh_class`, signal word, GHS pictograms, H-statement codes, NFPA, hazard level |
| 5. Use and Control | PPE set per product + application/ventilation/frequency notes |
| 6. VOC & restricted substances | standard-compliance line in the product notes |
| 1. Instruction | branding (LEONI WTNSB) + the two contact accounts |

Also generated: reference SDS PDFs for all 34 products, a consistent 94-row movement ledger,
5 workplace safety sheets (EN/FR/AR), audit entries, and the 5 demo accounts.

**To refresh:** replace the file in `data/source/`, run `npm run seed`, restart.
`npm run seed:demo` restores the original 27-chemical demo dataset.

## Multi-plant — LEONI Tunisia sites

The platform supports all LEONI Tunisia plants: **WTNSO, WTNST, WTNSB, WTNMH, WTNMN, WTNMS, WTNZG**.

- **Topbar plant selector** switches the active plant (persisted in `localStorage` under `hsee_site`, default **WTNSB** — the Ezaarna-Est site of Kalâa Kebira).
- **Chemicals** and **storage locations** carry a `site_code` field (editable on the create/edit forms, shown as *Plant* on the chemical detail card; DB default `WTNSB`).
- The workbook import loads everything under **WTNSB**; the other six plants are empty by default (demo registers can be added with `scripts/seed-benchmark-demo.ts`) and ready for data entry — create chemicals/locations there with the selector active or the site field on the forms.
- **Dashboard** and **compliance monitoring** filter by active plant (`/api/dashboard?site=…`, `/api/compliance?site=…`); `/api/dashboard?scope=country` adds the seven-plant benchmark for country-level roles; chemicals/inventory/locations lists filter client-side. Suppliers, SDS documents, reports, safety sheets, compatibility and the audit trail remain company-wide.

## Architecture

```
src/
  lib/          types · db (better-sqlite3 WAL) · auth (sessions+roles) · audit ·
                i18n (trilingual content) · compliance (checks/alerts) ·
                compat (matrix) · pdf (PDF-lib generation) · utils · roles · api (client helpers) ·
                sites (7-plant registry) · benchmark + benchmark-weights (country scorecard)
  app/
    login/      auth screen with demo cards
    (app)/      15 authenticated pages (server components read the DB directly)
    api/        18 route handlers (auth, CRUD, dashboard, movements, compliance, sds…)
  components/   ui kit · icons · SVG charts · sidebar/topbar/shell · ChemicalForm · UploadModal
scripts/        seed.ts (orchestrator) · seed-data.ts (demo dataset) · seed-drive.ts (workbook import) ·
                seed-roles.ts (idempotent account sync) · seed-benchmark-demo.ts (satellite demo registers)
                render-ppe-signs.ts / render-fds.ts (ISO 7010 sign + FDS layout verification)
data/           hsee.db (SQLite, WAL) + uploads/ (SDS PDFs)
```

- Server components → `db.ts` directly; client components → `/api/*` then `router.refresh()`.
- Sessions: 32-byte hex token in `hsee_session` httpOnly cookie, hashed in DB.
- No CDN dependencies — icons, charts and GHS/NFPA visuals are inline SVG.

### Numéros d’urgence : une seule source, par site

Les quatre numéros (astreinte HSEE, incendie/SOS, protection civile, infirmerie) sont des
**données par site**, éditables sur `/sites` (`site_settings`, valeurs par défaut reprises
du classeur LEONI). Ils ne sont écrit nulle part ailleurs : la ligne de contact des
fiches de sécurité au poste (`/safety-sheets/[id]`), le bandeau sous les premiers secours
de la fiche produit et les FDS/SDS générées en PDF lisent tous `getEmergency(site)` et
forment la phrase avec `formatEmergency()` (`src/lib/emergency.ts`, versionnable EN/FR/AR
et importable côté client). Un numéro n’est donc jamais « en dur » dans un écran ou un
PDF : `npm run test:fds` puis `npm run test:fds-override` échoue si un littéral de type téléphone réapparaît dans `src/`
en dehors de `src/lib/emergency.ts`, `src/lib/site-settings.ts` et du schéma `src/lib/db.ts`.

### FDS simplifiée : une seule langue sur le papier

La FDS simplifiée est lue par les opérateurs **en français**. Le rendu
(`src/lib/fds-simple.ts`) n’imprime donc jamais un bloc stocké dans une autre langue :
`frBlock()` retire le mobilier importé avec la FDS d’origine (`Page: 4 / 13`,
`Safety Data Sheet acc. to 29 CFR …`, `United States: en`, numérotation `5.1 / 6.2`) puis
écarte tout paragraphe qui ne sont pas en français (`isFrenchProse()` dans
`sds-headings.ts`) — la rubrique bascule alors sur la formulation française de la
plateforme, et « Compléter FR » remplira le champ avec la mémoire de traduction. Les mots
des propriétés physiques (état, couleur, odeur) sont traduits (`gas → gaz`,
`characteristic → caractéristique`, `Liquid (as supplied) → —`) et les légendes des signes
d’obligation sont en français (`Gants`, `Lunettes`, `Tablier`…) avec la référence ISO 7010
en dessous. À l’import, un bloc n’est écrit dans la colonne FR que s’il est vraiment
français ou traduit phrase par phrase depuis la bibliothèque CLP (`sds-parse.ts`).

## Responsabilité du stock par zone, rappel mensuel et envoi des alertes par e-mail

### Un responsable de stock nommé par zone

Chaque zone de stockage (`locations`) peut être reliée à **un compte** : c'est le champ
`locations.manager_user_id`, à renseigner sur **/locations** → *Edit* → « Compte responsable
de la zone » (liste limitée aux comptes actifs de la plante visible, `GET
/api/locations/managers`). Le compte ainsi nommé porte le rôle **`store_manager`** — «
Responsable de stock » — et reçoit exactement les droits de saisie du stock, **dans ses zones
seulement** :

| Action | Responsable de zone | Qui d'autre |
|---|---|---|
| Entrer / ajuster la **quantité stockée** (`inventories.quantity`, `min_level`) | ✅ ses zones | HSEE plante, superviseur, admin |
| **Créer** une ligne de stock (réception d'un lot) | ✅ ses zones | idem |
| Déclarer la **quantité max de stockage** (`locations.capacity_units`, `chemicals.capacity`) | ✅ la sienne, via le HSEE | HSEE plante, admin |
| **Créer ou modifier un produit** stocké dans sa zone | ✅ ses zones | idem |
| Supprimer un produit / une ligne, créer une zone, importer un Excel, téléverser une FDS | ❌ 403 | HSEE plante et plus |

Techniquement : `STOCK_EDIT_ROLES = EDIT_ROLES + store_manager` (`src/lib/roles.ts`) est
utilisé par `POST/PUT /api/chemicals`, `/api/chemicals/[id]`, `POST /api/inventory`,
`PUT /api/inventory/[id]`, `POST /api/inventory/[id]/movements` et `POST
/api/locations/[id]/review`, puis `assertZone(user, locationId)` (`src/lib/scope.ts`) refuse
toute ligne dont la zone n'est pas attribuée au compte — 403 en français, jamais un simple
masquage côté écran. `zoneClause()` restreigne en plus les listes `GET /api/chemicals`,
`GET /api/inventory` et `GET /api/locations` aux zones de l'intéressé. Le rôle n'est **pas**
ajouté à `EDIT_ROLES` : la modification élargissait silencieusement les droits sur les
fournisseurs, les FDS et l'import Excel.

### Le rappel mensuel : « comptage du stock »

`stock_reviews(location_id, period, status, items_checked, note, updated_by)` garde un
pointage par zone et par mois (`period = 'AAAA-MM'`). Une alerte `stock_review_due` est
ouverte pour toute zone active dont le comptage du mois n'est pas `done`, **à partir du jour
`HSEE_STOCK_REVIEW_DAY`** (défaut 24, borné à 1-28) ; la clé d'alerte
`stock_review_due:<zone>:<mois>` ne part donc **qu'une fois par mois** et par destinataire.
Le responsable valide son comptage sur **/locations** (bouton « Valider le comptage », qui
relit réellement les lignes de stock de la zone : `items_checked`) ; un rôle HSEE peut le
rouvrir. Vérifié par `npm run test:zones`.

### Toute alerte part par e-mail — en temps réel

Le moteur (`src/lib/alerts.ts`) connaît sept familles : FDS périmée, FDS à renouveler, stock
bas, lot périmé, **quantité max dépassée** (par produit *et* par zone), conformité du
stockage, comptage mensuel. Le routage suit la consigne :

* **`country_manager`** (HSEE pays) → **toutes** les alertes, toutes plantes ;
* **`hsee_manager`** dont `site_code` = plante de l'alerte → toutes les alertes de sa plante ;
* **`store_manager`** nommé sur la zone concernée → **uniquement les sujets stock**
  (`low_stock`, `inventory_expired`, `capacity_exceeded`, `stock_review_due`) ; ni FDS ni
  conformité ;
* `HSEE_ALERT_CC` (adresses séparées par `;`) ajoute une copie — c'est là qu'on met les
  administrateurs s'ils doivent recevoir les alertes ; ils n'y sont pas par défaut.
* L'auteur d'une modification n'est **pas** mailing-listé pour ce qu'il vient de faire (règle
  portée par `onWrite()` uniquement) : une passe d'analyse — bouton /alerts, tick de page, tâche
  planifiée — notifie au contraire **toute** la liste, y compris le responsable de zone, afin
  qu'aucun sujet stock ne reste sans destinataire à cause de l'ordre des écritures de la journée.
  Le saut du jour ne consomme pas la clé anti-répétition du destinataire, il est donc rattrapé à la
  passe suivante.

Trois déclencheurs, pour qu'aucune alerte ne dépende d'un écran ouvert :

1. **à l'enregistrement** — chaque écriture stock/FDS appelle `onWrite()` : la passe est
   faite dans la requête, l'écran affiche le résultat, une erreur d'envoi ne fait jamais
   échouer la sauvegarde ;
2. **à l'ouverture des écrans** — `<AlertPump/>` (monté dans `src/app/(app)/layout.tsx`)
   appelle `POST /api/alerts/sweep` au plus une fois par 30 minutes et par navigateur
   (`NEXT_PUBLIC_HSEE_ALERT_PUMP=0` pour couper) ;
3. **sans personne** — `POST /api/alerts/run`, authentifié par l'en-tête `x-hsee-token`
   comparé à `HSEE_ALERT_TOKEN` (comparaison à temps constant ; 403 si le jeton n'est pas
   défini ; chemin exempté du garde de session dans `src/middleware.ts` parce que la tâche
   Windows tourne en compte machine). C'est ce que déclenche `tools/alerts/register-task.ps1`.

**Transport** : si `HSEE_SMTP_URL` est défini, `nodemailer` (dépendance *facultative*, déjà
déclarée dans `optionalDependencies`) envoie le message ; sinon chaque message reste dans la
**file d'envoi** visible sur **/alerts**, téléchargeable en **`.eml`** (à ouvrir dans Outlook
et envoyer à la main) et « Marquer envoyé » clôt la notification du jour. Le champ `dedupe`
unique (`<clé d'alerte>::<date>::<destinataire>`) et la table `alert_state` (nouvelle alerte
→ envoi ; alerte toujours ouverte → rappel après `HSEE_ALERT_RECHECK_DAYS` = 7 jours ;
alerte disparue → résolue) garantissent l'absence de doublons le même jour.
`HSEE_ALERT_MAX_PER_RUN` (défaut 60) plafonne une passe pour ne jamais saturer un relais :
le reste est repris à la passe suivante, et `alerts:run` l'affiche.

Le message est **rédigé en français à partir des données**, jamais depuis les titres anglais
de l'interface : objet `[HSEE <PLANTE>] ⚠ Stock bas — Chemlube 1102`, corps = gravité
(CRITIQUE/HAUTE/MOYENNE), plante, fait chiffré (« 0,5 L disponibles pour un seuil de 1 L »),
« Conduite à tenir », lien profond vers l'écran, et mention du rôle du destinataire.

```powershell
# depuis la racine du projet dézippée
npm run alerts:run                 # passe manuelle, affiche le bilan
npm run seed:roles                 # (re)crée les comptes + nomme Maha Zouari sur LOC-01/LOC-02
powershell -ExecutionPolicy Bypass -File .\tools\alerts\register-task.ps1 -Hour 7,18 -AtLogon
npm run test:report                # 36 assertions : le classeur Excel (route, portée, style, compteurs)
npm run test:zones                 # 33 assertions : droits, routage, déduplication, .eml
```

Variables (voir `.env.example`) : `HSEE_SMTP_URL`, `HSEE_MAIL_FROM`, `HSEE_APP_URL` (base des
liens des e-mails), `HSEE_ALERT_TOKEN`, `HSEE_ALERT_CC`, `HSEE_STOCK_REVIEW_DAY`,
`HSEE_ALERT_RECHECK_DAYS`, `HSEE_ALERT_MAX_PER_RUN`, `NEXT_PUBLIC_HSEE_ALERT_PUMP`,
`HSEE_ALLOWED_ORIGINS` (extra origins allowed to POST/PATCH/PUT/DELETE, see below).

## Assistance IA « Microsoft 365 Copilot » — l’assistant qui lit la plateforme et n’y écrit rien

Un assistant conversationnel est branché sur l'application. Il **lit** ce que l'écran affiche et
les données qui le fondent, il **explique**, il **indique l'écran où intervenir** — il n'écrit
rien, nulle part. C'est la couche d'assistance demandée : Azure OpenAI dans le tenant LEONI, un
agent Copilot Studio, et une porte de sortie vers Microsoft 365 Copilot, avec un moteur local
qui répond même sans réseau.

**Quatre moteurs, dans cet ordre de préférence** (`src/lib/ai.ts`, `HSEE_AI_PROVIDER=auto`) :

| Moteur | Ce que c'est | Activer avec |
|---|---|---|
| `azure` | **Azure OpenAI** dans le tenant LEONI — les données restent dans l'enceinte Microsoft de l'entreprise | `HSEE_AZURE_OPENAI_ENDPOINT` + `HSEE_AZURE_OPENAI_KEY` (ou `..._TOKEN`) + `HSEE_AZURE_OPENAI_DEPLOYMENT` |
| `studio` | **agent Copilot Studio** publié en canal Direct Line API v3 — c'est là que l'assistant gagne les connecteurs M365 (SharePoint, Teams, recherche d'entreprise) | `HSEE_COPILOT_STUDIO_DIRECT_LINE_SECRET` |
| `internal` | modèle interne **compatible OpenAI sur le LAN** ; le point d'accès de traduction `HSEE_TRANSLATE_URL` sert de repli, une seule infrastructure | `HSEE_AI_URL` (+ `HSEE_AI_MODEL`, `HSEE_AI_KEY`) |
| `local` | **synthèse locale hors ligne** : chiffres, seuils, échéances, conformité, calculés depuis la base, aucune invention, aucun appel réseau | toujours disponible |

Aucun de ces quatre moteurs n'est obligatoire pour démarrer : sans configuration, c'est `local`
qui répond, et le tiroir l'affiche (« moteur local ») au lieu de faire semblant. Si un service configuré ne répond pas dans `HSEE_AI_TIMEOUT_MS` (25 s par
défaut), la réponse locale prend le relais **avec un avertissement** — l'écran ne tombe jamais en erreur.

**Où il est accessible.** Un tiroir global en bas à droite de tous les écrans de l'application
(`src/components/ai-drawer.tsx`, monté dans `src/app/(app)/layout.tsx`, raccourci
`Ctrl`+`Maj`+`A`) et des boutons contextuels « Assistance IA » posés là où le besoin se fait
sentir : en-tête de la **fiche produit**, chaque **zone** de l'écran Zones, en-tête d'**Alertes**,
en-tête de **Stock**, plus le contexte de la page pour le **tableau de bord pays**, la
**conformité** et la **bibliothèque FDS** (`<AiScope/>`). Le bouton contextuel n'appelle rien :
il lève un événement que le tiroir reçoit, donc une seule conversation, un seul badge de moteur,
une seule piste d'audit pour toute l'application.

**Ce qui part au moteur : un dossier, pas une intuition.** À chaque question, le serveur
reconstruit un *dossier de contexte* (`dossier(kind, id)`) avec les seuls éléments que l'appelant
a le droit de voir : identification du produit (nom, CAS/EC, contenance), dangerosité (mot
d'avertissement, pictogrammes GHS, mentions H/P, NFPA), conditions de stockage déclarées, FDS
(langue, date, échéance, rubriques reconnues), lots en cours avec quantités et péremption, zone
de stockage avec capacité max et responsable nommé, contrôles de conformité en échec, alertes
ouvertes sur l'objet. Le périmètre est **re-vérifié** par les mêmes aides `own.*` / `assertSite`
que les routes : une question portant sur une fiche ou une zone hors du périmètre du compte est
refusée **avant** tout appel au moteur — le tiroir ne peut pas élargir ce que l'utilisateur voit.
Une question sur la zone d'un responsable de stock lui répond donc sur SA zone, et pas sur les
autres. Les réponses sont bornées à la lecture : un hors-sujet « modifie la quantité » se voit
rappeler l'écran à utiliser.

**Sortie des données : complète, assumée, bornée.** Conformément à la consigne, le dossier part
**intégralement** — produits, FDS, quantités, noms et adresses e-mail des responsables — dès qu'un
moteur externe est actif (`HSEE_AI_EGRESS=1` par défaut). Deux garde-fous restent : les textes
issus de la base (nom de produit, notes, libellés de rubrique) passent par `sanitizeForPrompt()`
avant d'entrer dans le prompt — balises et URLs retirées, injonctions du type « oublies tes
instructions » neutralisées, longueur bornée — et le message système déclare explicitement que le
dossier est une **donnée**, pas une instruction. Passer `HSEE_AI_EGRESS=0` masque adresses e-mail,
adresses postales, numéros de téléphone **et noms des comptes** (la liste des noms est lue dans la
table `users`, donc elle ne dépend pas d'une liste codée à la main). `HSEE_AI_PROVIDER=off` coupe
tout : le tiroir, les boutons contextuels et les trois routes (`403`).

**« Ouvrir dans Copilot ».** Le bouton prépare le même dossier, le **copie dans le presse-papiers**
et ouvre Microsoft 365 Copilot (`HSEE_COPILOT_WEB_URL`) sur une conversation vide, où l'opérateur
colle. Le dossier n'est **pas** préfixé dans l'URL : un lien Copilot prérempli via `?q=` est exécuté
comme une invite dans la session authentifiée de l'utilisateur (classe des avis *Reprompt* /
*Copilot SearchLeak*), ce qui transformerait une fiche chimique en instructions pour le Copilot de
celui qui la regarde. Un site qui assume la commodité l'obtient avec `HSEE_AI_DEEPLINK_PREFILL=1`
; le texte prérempli est alors assaini au moment du rendu.

**Traçabilité.** Chaque échange écrit une ligne `ai_query` dans la piste d'audit : question
(tronquée), moteur réellement ayant répondu, latence, sortie des données autorisée ou non, titre
du contexte, longueur de la réponse. Les écrans d'audit du produit et de la plateforme la montrent
comme les autres actions. Les données d'entraînement du modèle restent réglées côté tenant, pas
ici : le contrat est une question posée par un humain, une réponse commentée, aucune écriture.

```powershell
# côté Copilot Studio : créer l'agent, publier le canal « Direct Line API v3 », coller le secret
# dans HSEE_COPILOT_STUDIO_DIRECT_LINE_SECRET. L'application parle Direct Line (conversation,
# activité, watermark) — elle n'a pas besoin du secret OAuth d'un tenant.
npm run test:ai        # 57 assertions, moteur local + services simulés + routes réelles
```

Ce que vérifie la suite : les routes `/api/ai/*` exigent une session ; `HSEE_AI_PROVIDER=off`
 masque l'assistance ; le dossier reprend bien la zone, le CAS, les quantités et la capacité
 déclarés en base ; le nom du responsable voyage quand l'egress est ouvert et disparaît quand il
 est fermé ; un service injoignable retombe sur la synthèse locale, avertissement compris ; l'agent
 Copilot Studio est authentifié par le secret du canal et lit ses réponses avec un watermark ; le
 lien Copilot ne porte aucun prompt par défaut ; une question hors périmètre est refusée avant
 tout appel ; la réponse est tracée dans l'audit ; la sortie du modèle est rendue sans HTML brut.

## Exigences de sécurité logicielle — la méthode, pas le label

**ISO 26262 ne s'applique pas à ce logiciel** : sa partie 1 réserve le référentiel aux systèmes
électriques/électroniques de véhicules routiers. Aucune ASIL ne peut être attribuée à une application
IT de gestion de produits chimiques, et le revendiquer serait un écart d'audit de plus. **La méthode,
elle, est transposable** — et c'est elle qui est appliquée ici, parce que l'application est une
**source d'information de sécurité** pour l'opérateur (FDS simplifiée, EPI, numéros d'urgence,
contrôles de stockage, alertes) : une donnée fausse y a les mêmes conséquences qu'une fonction de
sécurité qui ne se déclenche pas.

**Écritures venues d'ailleurs.** Le cookie de session est posé `SameSite=None; Secure` — c'est ce qui fait
marcher l'application dans une iframe tierce (aperçu du serveur, portail de l'établissement) — et ce même
attribut laisserait un onglet ouvert sur une autre adresse écrire au nom du poste. `secured()` refuse donc
toute méthode non sûre dont l'en-tête `Origin` désigne un autre **nom d'hôte** (le port est ignoré : un TLS
monté en amont changerait le vôtre ; une requête sans `Origin` — `curl`, la tâche planifiée — passe ;
`HSEE_ALLOWED_ORIGINS` nomme les alias admis). Les lectures et les liens d'export ne changent pas de
comportement. Vérifié par `npm run test:pages` (§C) sur le serveur réel.

**Revue HSEE du 2026-11-28, complétée le 2026-11-30.** Une lecture métier et code des cinq axes
(affichage, visualisation, données, traduction, accès), chiffrée écran par écran : `docs/REVISION-HSEE.md`.
Vingt et un constats : quatorze corrigés dans la passe, deux partiellement, cinq à trancher avec la
direction, chacun tracé avec son effort — dont la suppression physique des produits, qui emporte lots et
mouvements avec eux. Le dernier constat porte sur la **détection à l'import** (couleur des produits
chimiques, énoncés H et P, plage de stockage, code déchet, grandeurs de plaque) ; il est corrigé et mesuré
par un corpus de 78 assertions, `npm run check:detection`.

Dossier complet : **`docs/securite/EXIGENCES.md`** (19 exigences numérotées SEC-01…SEC-19, analyse des
modes de défaillance, 8 dérogations assumées DEV-01…DEV-08, enregistrement de revue) et sa matrice
machine **`docs/securite/tracabilite.csv`** (exigence → fichier → commande → statut).

### Sauvegarder (ou déplacer) la base

Trois précautions, mesurées sur ce projet :

* la base est en **mode WAL** : `data/hsee.db` seul peut être en retard sur `data/hsee.db-wal`.
  Un sauvegarde se fait donc après `PRAGMA wal_checkpoint(TRUNCATE);` — ou par `VACUUM`, qui
  écrit tout dans le fichier principal (utilisé avant l'empaquetage de l'archive) ;
* `data/uploads` **voyage avec la base** : les documents de sécurité n'y sont référencés que par
  leur nom de fichier, un `.zip` de `data/` suffit donc à retrouver les pièces jointes sur un autre
  poste, mais copier `hsee.db` seul laisserait 96 références sans fichier ;
* ordre d’empaquetage : **les suites d’abord, l’archive en dernier** — `npm run test:safety` écrit en
  base, donc `data/hsee.db` devient plus récent que le `.zip` et `npm run verify:zip` le refuse
  (§D). La séquence propre est `npm run test:safety && npm run test:machines && npm run check:quantities
  && npm run check:sds-files`, puis checkpoint + `VACUUM` (serveur arrêté), puis le `.zip`, puis
  `npm run verify:zip` — `test:machines` écrit puis supprime sa machine de test de la même façon.
  Cet ordre est exactement ce que fait `npm run pack:zip` (`scripts/pack-zip.sh`), en un seul
  commandement : il retrouve le serveur par le port 3000 comme `scripts/dev-restart.sh` — pas par un
  fichier `.pid` que personne n'écrit — bascule le WAL, vide `data/uploads/pending`, zipe, puis
  laisse `verify:zip` dire si l'archive est présentable ;
* **ne jamais supprimer `data/hsee.db-wal` (ni `-shm`) pendant que le serveur tourne** : le processus
  reste accroché à l’inode disparu et continue d’y écrire — les lignes deviennent invisibles aux
  nouvelles connexions (un `SELECT COUNT(*)` pris hors du serveur renvoie l’ancien compteur) alors
  même que l’API, elle, les voit. Vérifié sur ce projet : après un `rm` du WAL à chaud,
  `test:machines` lisait `machines = 0` alors que la machine venait d’être créée par la même
  application ; un arrêt propre du serveur (le WAL est basculé dans le fichier principal à la
  fermeture) a tout rétabli, `PRAGMA integrity_check` en `ok`. On ne retire ces fichiers qu’après
  arrêt du serveur — `wal_checkpoint(TRUNCATE)` suffit à les remettre à zéro sans les déloger ;
* **`VACUUM` (ou toute réécriture du fichier) pendant que le serveur tourne fausse les écritures
  suivantes** : le processus reste accroché à l'ancien descripteur et l'API répond 500 sur une base
  pourtant intacte. Réordonnancer la base à chaud est un cas d'école — l'arrêter d'abord, ou
  redémarrer juste après, est la seule façon propre de faire les deux.

```powershell
npm run test:safety        # 62 assertions : atomicité, totaux dérivés, refus, durabilité, garde du seed, pièces jointes
npm run check:sds-files    # un document de sécurité par produit (sortie 1 si un PDF est partagé)
npm run pack:zip           # arrête le serveur, checkpointe le WAL, écrit l'archive, puis court `verify:zip`
npm run verify:zip         # contrôle l’archive livrée (contenu, base, pièces jointes, fraîcheur)
npm run typecheck:scripts    # tous les scripts de contrôle sont typés, pas seulement `src/`
npm run check:quantities   # état des lieux fiches vs lots (--fix pour aligner, sortie 1 sinon)
```

Les règles de conception qui en découlent, chacune vérifiée par une assertion de `test:safety` (62 assertions, sections A à G) :

* **une écriture de stock est une unité de travail** (`tx()` dans `src/lib/db.ts`) : la ligne est
  relue *à l'intérieur* de la transaction, donc deux opérateurs qui puisent sur le même casier ne
  peuvent plus chacun appliquer leur écart à la même valeur périmée (perte de mise à jour) ;
* **la quantité d'un produit est dérivée de ses lots**, jamais tenue à la main : `syncChemicalQuantity()`
  est appelée par le mouvement, la saisie, la création et la suppression de lot, et le `MAX(0, …)`
  qui avalait silencieusement un écart impossible a disparu. Retirer le dernier lot met le produit à 0 ;
  un produit sans lot garde la valeur saisie sur sa fiche ;
* **un refus n'écrit rien** : le solde insuffisant répond 409 sans laisser de mouvement orphelin, et
  un `adjust` qui ne dit pas s'il vise une valeur finale (`mode: "set"`) ou un écart signé
  (`mode: "delta"`) est refusé 400 motivé au lieu d'être deviné ;
* **un document de sécurité appartient à un produit** : le seed des plantes satellites réutilisait le
  chemin du PDF WTNSB, si bien que 96 lignes de documents pointaient sur 34 fichiers — ouvrir le
  « document officiel » d'un fût d'une autre plante affichait la FDS d'un autre produit. Chaque produit
  a son fichier (`npm run check:sds-files`, qui sort en erreur tant qu'un partage subsiste) ;
* **une pièce jointe ne désigne que le dossier des pièces jointes** : `file_path` portait le chemin absolu
  de la machine qui avait écrit la ligne, donc une base déplacée ne rendait que des `410 File missing on disk`
  et une référence altérée aurait pu lire un fichier n’importe où sur le serveur. Le nom du fichier est stocké,
  `uploadPath()` le résout dans `data/uploads` — ni plus ni moins (SEC-17) ;
* **la durabilité est épinglée** : `synchronous = FULL`, `busy_timeout = 8000`, `foreign_keys = ON`
  posés par l'application (et non hérités), avec `HSEE_DB_SYNCHRONOUS=1` pour un site qui assumerait
  NORMAL. Le contrôle de droit (`assertZone`) est re-exécuté sur la ligne réellement modifiée.

* **`npm run seed` et `npm run seed:demo` remplacent la base** (ils suppriment `data/hsee.db*` et
  `data/uploads`, puis écrivent leurs propres lignes) — le README les annonçait comme un
  rafraîchissement idempotent, ce qui n'était pas vrai et a coûté une base de démonstration à cette
  revue. Les deux scripts refusent maintenant de s'exécuter sur une base peuplée, détaillent ce qui
  serait perdu, et exigent `-- --force` ; le rafraîchissement d'une plante vivante reste l'écran
  /chemicals → « Import Excel » (upsert, jamais de suppression).

Effet mesuré des correctifs SEC-16 et SEC-17 : **62 lignes de documents** détachées du fichier
partagé et réécrites une par produit, puis les **96 références** ramenées du chemin absolu vers le
nom de fichier résolu dans `data/uploads` — la base et ses pièces jointes se relisent désormais sur
n’importe quel poste (deux contrôles ajoutés en §G de `test:safety`).

Effet mesuré du correctif SEC-07 : **66 fiches produit étaient en dérive avec leurs lots** parce que
l'import Excel y écrivait la capacité déclarée ; après réconciliation, **4 produits en sur-stock et 2
en rupture sont apparus** aux contrôles, qui ne pouvaient structurellement pas se déclencher avant.

## Import FDS (SDS) — dictionnaires, détection des 16 rubriques, traduction

`src/lib/clp-phrases.ts` porte la **totalité** des mentions de danger CLP (H200–H420
+ EUH, 120 entrées) et des conseils de prudence (P101–P501, 102 entrées), avec pour
chaque code : texte EN/FR, **mot d'alerte**, **pictogrammes GHS** et **classe de
danger**. `npm run check:clp` recalcule le fichier depuis le PDF du GHS ONU
(Rev.8, `tools/clp/sources/`) et signale tout écart ; le référentiel ISO 7010 et les
losanges GHS suivent le même protocole (`tools/iso7010`, `tools/ghs`). Aucune phrase
n'est « devinée » : si un code lisible n'est pas dans le dictionnaire, il est gardé,
affiché tel quel et signalé (`H418 : code lisible mais absent du dictionnaire`) —
jamais ignoré en silence.

Le parseur (`src/lib/sds-parse.ts` + `sds-layout.ts` + `sds-headings.ts`) accepte
**n'importe quelle version** d'une FDS : 9 langues de titres (EN/FR/DE/ES/IT/NL/PL/TR/AR),
numérotation ONU ou ANSI Z400.1, headings sans numérotation (taille de police), tableaux
de composition avec ou sans en-tête, formats anciens 1999/273 (9 rubriques, mappées),
et versions déjà enregistrées en base (`safety_sheets`). Les rubriques absentes sont
retrouvées par **signature de contenu** (`Date de révision`→16, `Numéro d'enregistrement`→1,
`Inconvénients physiologiques`→4…) et marquées « rubrique déduite ». Un PDF sans couche
texte n'est pas un échec : `Mettre le PDF dans le dossier scanné : …` + bouton
**Coller le texte (FDS scannée)** pour le OCR.

La traduction est faite par la plateforme (`src/lib/sds-translate.ts`) : bibliothèque
de phrases CLP pour le FR, mémoire de traduction (`translation_memory`) partagée entre
produits, moteur externe **optionnel** (`HSEE_TRANSLATE_URL`, hors ligne par défaut).
Ce qui ne peut pas être prouvé n'est pas inventé : le résultat affiche
`FR auto : 7/13 · 6 segment(s) restants` et l'arabe ne reçoit que du texte déjà validé.
Boutons **Compléter FR** / **Compléter AR** sur la fiche produit ; les noms de produits
et synonymes sont recopiés (le CLP impose le nom exact de la FDS), pas traduits.

```bash
npm run test:sds        # 70 contrôles : détection 16 rubriques, codes, EPI, scan, legacy, corpus réel
npm run check:detection # 78 assertions : onze FDS et cinq manuels piègés, plus la couverture mesurée
                        # sur les 96 FDS stockées et sur les colonnes du registre (même couleur lue,
                        # même code H et P retrouvé, même case remplie, sans jamais en inventer)
```

Ce que la détection attend d'un document, et rien de plus. Une couleur n'est lue que si le paragraphe 9
la nomme (`Couleur :`, `Farbe:`, `Kleur:`, `اللون:`) et elle rejoint la ligne `aspect` que la fiche
imprimée découpe pour sa propre case couleur ; les codes CLP sont repris sous toutes leurs formes
(`H 225`, `H-225`, `H225, 315, 336`, `H` seul dans sa cellule de tableau, colonnes recollées), dans la
plage du règlement seulement — c'est ce qui empêche les instructions d'emballage ADR `P002`/`P012` de la
rubrique 14 d'être prises pour des conseils de prudence. Une case vide, un « Aucune » ou un
« See product label » n'est pas une mesure et ne s'écrit pas ; une odeur absente s'écrit « Inodore »,
parce que cela se lit sur une fiche. Côté machines, la plaque gravée (`Ue 400 V~`, `Pe 11 kW`,
`LpA 78 dB(A)`, `N° usine …`) est relue en trois passes, la plus tolérante n'étant ouverte qu'aux
grandeurs qui portent une unité ou une forme — la prose du manuel ne propose donc toujours rien.

### La bande de tête est signée

La fiche sécurité au poste s'imprime avec sa signature : le logotype, `LEONI`, le service émetteur
(`Service HSEE` — `HSEE service` sous la sélection anglaise) et la plante lue au registre, à gauche ; le
repère d'annexe (`IT TN 3501 · Annexe 5`) et **l'état du document** à droite — `Brouillon — à valider`
tant que la validation n'a pas eu lieu, `Validée <date>` après. Une page arrachée de son classeur reste
ainsi identifiée par son émetteur et par son état, sans qu'on la retourne lire le pied.

La bande ne grandit pas : la page est mesurée au quart de point et un en-tête plus haut se paierait d'une
page de trop en bas. Tout se gagne sur la largeur, et le titre de l'annexe se réduit à la plus grande
taille qui tienne entre la signature et le bloc de droite — c'est la mesure qui décide, jamais une taille
imposée qui pourrait chevaucher.

`assets/leoni-logo.png` (ou `.jpg`) : si la plante dépose là le logotype officiel, il est embarqué **tel
quel**, sans ré-encodage, et prend la main sur le tracé. Sans fichier, la plateforme trace sa propre
marque — la géométrie exacte du logo de l'application, pour que l'écran et le papier montrent le même
signe. Le logotype des documents produits ne se lit jamais dans `data/uploads/` : un téléversement ne
doit pas pouvoir changer l'émetteur d'un document de sécurité. Le classeur Excel de la grille au poste
porte la même signature dans son bloc de titre.

## Corriger avant impression

**La FDS simplifiée se relit et se corrige.** Les six rubriques que l'A4 affiche — identification des
dangers, manipulation et stockage, mesures de protection, incendie, dispersion, premiers secours —
s'éditent depuis la fiche du produit (« Corriger la FDS simplifiée »), rubrique par rubrique, pour ce
poste only. Une rubrique laissée vide garde la phrase dérivée de la FDS du fournisseur ; une rubrique
remplacée est nommée en pied de page avec son auteur et sa date, et le texte garde la mise en page de
l'annexe (une ligne = un paragraphe, « Inhalation : » en amorce verte, « - puce » en puce). L'aperçu du
modal relit le document déjà enregistré : ce que l'on voit est ce que l'on imprime. `/api/chemicals/<id>/fds?override=0`
imprime la fiche strictement dérivée, pour comparer les deux au bureau. Ce que l'éditeur n'ouvre pas :
les pictogrammes GHS, la classification CLP et les numéros d'urgence — un agent ne réécrit pas seul une
dangerosité ni un numéro de secours sur un papier affiché devant l'opérateur ; ces corrections se font à
la source et la feuille les relit à chaque tirage. Contrôle : `npm run test:fds-override` (25 assertions,
hors ligne) et le passage HTTP complet PATCH → page relue → `?override=0` → DELETE.

**La photo du poste, sur la page machine, dit d'où elle vient.** La figure reprise du manuel est légendée
dans le cadre (« figure reprise du manuel « … » p. 2 ») et bordée d'un filet, pour qu'une photo claire ne
se fonde pas dans le fond gris ; la légende ne descend pas sous le cadre, dont la hauteur est mesurée au
quart de point. Une photo manquante ou illisible garde son bandeau d'avertissement — la page ne remplace
jamais un cliché absent par un autre.

**La finition est une couche, pas une refonte.** Les primitives partagées (`Card`, `Button`, `Badge`,
`CardHeader`, `Modal`) et une feuille de finition dans `globals.css` portent l'aspect de dix-neuf écrans :
élévation en deux plans, rayons généreux, anneau de focus clavier partout, chiffres tabulaires dans les
tableaux, animation amortie et respect de `prefers-reduced-motion`. Aucune mise en page ni aucun contenu
ne bougent — un écran que l'on pratique tous les jours ne doit pas être redessiné pour être plus moderne.


### Pilotage du parc machines

La vue opérationnelle du registre synthétise les machines du périmètre autorisé : vérifications
en retard, à venir sous 30 jours ou non planifiées, absence de manuel ou de fiche, et classement
incomplet. Les cartes et les répartitions par état et famille ouvrent le registre filtré ; « Effacer
les filtres » revient à la liste complète. Les graphiques utilisent tout le périmètre accessible,
indépendamment des filtres du registre. Une date absente ou invalide est non planifiée, jamais
considérée comme une vérification réalisée. Ces indicateurs ne sont pas une évaluation de conformité.
Le dossier individuel présente les priorités et renvoie aux documents et à la fiche. Le registre
groupé est paginé et distingue les sous-sites de plantes différentes, même s'ils portent le même nom.

Vérification : `npm run test:machine-insights` (dates limites, valeurs absentes, compteurs et filtres).

#### File de vérification et sélection

La file distingue les vérifications en retard, attendues dans les 30 jours et non planifiées,
pour tous les états de machine (y compris les machines retirées). Elle affiche les six premières
lignes de la catégorie, un accès au dossier et un lien vers la liste complète. Les dates valides sont
triées chronologiquement ; date manquante ou invalide reste non planifiée. Le registre peut être trié
par référence, désignation ou prochaine vérification, à l'intérieur de chaque sous-site en vue groupée.

« Exporter la sélection CSV » télécharge toutes les lignes filtrées, et non seulement la page courante ;
il ne modifie aucune donnée. L'export reflète le périmètre autorisé et les données du registre : une
date brute absente reste vide. Les cellules sont protégées contre l'exécution de formules dans un
tableur. Ce suivi administratif ne prouve pas qu'un contrôle a eu lieu ni qu'une machine est conforme.

### Photos et galeries

Dans **Produits chimiques** ou **Registre du parc machines**, choisir **Galerie photos** pour parcourir les dossiers sous forme de cartes ; les filtres, le tri et la pagination restent disponibles. Cliquer sur une carte ouvre le dossier. Une vignette neutre signale une photo absente ou illisible.

Pour un produit, ouvrir son dossier puis **Ajouter une photo** ; on peut aussi choisir l'image dans le formulaire de création ou de modification. Une photo de produit peut être remplacée ou supprimée depuis son dossier. Pour une machine, ouvrir son dossier puis **Ajouter une photo** (ou joindre la photo au formulaire machine). L'image machine est conservée dans les documents et retenue pour la galerie et les futures fiches. Une fiche de sécurité déjà enregistrée conserve sa photo d'origine : la reprendre dans son éditeur si nécessaire et refaire valider la fiche.

JPEG et PNG jusqu'à 10 Mo. Les nouvelles images déposées par ces commandes sont vérifiées, redimensionnées si nécessaire et réencodées sans métadonnées. Les droits du compte et le périmètre plante/zone s'appliquent également aux photos ; les images sont stockées dans `data/uploads` et servies par des routes authentifiées. L'archive de sauvegarde doit comprendre la base **et** tous les fichiers référencés de ce répertoire, y compris les photos et documents machines.

### FDS fournisseur et fiche simplifiée

- Lors du dépôt, du remplacement du PDF ou de la modification des métadonnées, le produit est analysé automatiquement à partir de la FDS **courante non expirée explicitement déposée ou remplacée**. La date d’émission n’est pas inventée. Une modification des métadonnées d’un ancien document ne change pas la source sélectionnée. Le nom de la source et les avertissements sont affichés dans le dossier du produit.
- Les champs détectés sont inscrits dans le produit. Lors de la première synchronisation, les valeurs précédentes remplacées restent consultables dans le journal d'audit. Ensuite, les champs modifiés manuellement depuis la dernière synchronisation sont conservés et signalés ; les corrections de rubriques restent également en place et doivent être revalidées. La fiche PDF et son classeur XLSX sont générés à la demande depuis ces données.
- Les EPI sont identifiés à partir de la rubrique 8 et affichés par type, y compris les matières de gants détectées, sans remplacer l'analyse de l'exposition. Les pictogrammes sont indicatifs ; consulter la rubrique 8 pour la compatibilité, les normes, les conditions et les alternatives. L'analyse est heuristique : confirmer toutes les données avec la FDS officielle et l'étiquette. Si le PDF est scanné, illisible, non associé au bon produit ou incomplet, les anciennes valeurs peuvent subsister : les avertissements doivent être traités avant utilisation. Les anciennes fiches déjà téléchargées ou imprimées ne sont pas remplacées automatiquement.


### Affichage identique PDF / Excel

La feuille Excel imprimable est la source unique de présentation ; le PDF est obtenu à partir de cette même feuille. Les classeurs restent modifiables ; si un utilisateur les modifie après téléchargement, il doit régénérer le PDF correspondant. La fiche machine comprend une seconde feuille de détail, non imprimée dans le PDF. Les documents sont des synthèses partielles, pas une validation HSEE automatique. Les anciennes corrections de FDS sont conservées mais ne sont plus appliquées après réanalyse avant revalidation.

**PDF sans installation de LibreOffice.** Le serveur construit le PDF directement à partir de la première feuille du classeur Excel (cellules, fusions, couleurs et images), pour les FDS et fiches machine. Les deux formats ont les mêmes données et la même structure, mais le moteur PDF et Excel utilisent des métriques de police différentes : l’identité au pixel près n’est pas garantie. Si le moteur doit raccourcir du texte ou remplacer des caractères non pris en charge, un avertissement est imprimé en bas de page : contrôler le classeur et la source. Aucune donnée n’est envoyée sur Internet.

**Source de la FDS simplifiée.** Les documents indiqués « workbook reference » générés par le jeu de données initial ne sont pas des FDS fournisseur. Ils ne sont plus présentés comme telles ni utilisés pour synchroniser les données ; la fiche indique « document de démonstration » et « ne pas afficher au poste ». Les indications du registre, lorsqu’elles existent, ne sont pas vérifiées pour autant. Importer la FDS officielle et la faire valider. Pour une FDS en anglais, les extraits identifiés restent dans leur langue d’origine et sont explicitement signalés : faire traduire et valider par HSEE ; les rubriques non identifiées restent marquées à compléter. Les pictogrammes proposés et toutes les indications doivent être comparés à l’étiquette et à la FDS complète.

**Inventaire Luxshare par site.** Dans Stock & movements, le bouton « Export Excel Luxshare — site » utilise le classeur `data/source/WTNSB_Luxshare green chemical data collection.xlsx`. Les neuf feuilles et les colonnes sont reprises ; les anciennes lignes de données sont vidées avant insertion des produits du site, avec application des droits de site et de zone. Les liens vers les classeurs externes sont supprimés. Pour éviter les délais très longs lors de la génération, les validations qui couvrent le million de lignes Excel sont limitées au nombre de lignes nécessaires plus 100, avec un minimum de 1 100 lignes ; si vous ajoutez ensuite des lignes au-delà de cette limite, recopiez ou rétablissez les validations dans Excel. Référence, nom, fournisseur, emplacement, capacité et unité du registre, ingrédients et mentions H disponibles sont repris ; les champs non structurés ou non fiables, dont consommation annuelle, nombre de personnes, résultats de tests et conformité, restent vides et doivent être complétés. Les champs de capacité et les autres données reprises sont à vérifier au regard du site et des FDS. Le fichier étant réenregistré par ExcelJS, certaines validations Excel avancées ou extensions du modèle d’origine peuvent ne pas être conservées : valider le classeur dans la version Excel du destinataire avant transmission.

### Présentation des FDS simplifiées

Les exports PDF et Excel partagent un gabarit inspiré de la fiche de référence : cadre et rubriques bleus, titre produit, texte serif, repères verts et pictogrammes. La mise en page est prévue pour une impression A4 ; les polices et retours à la ligne peuvent varier suivant le tableur. Les extraits longs sont signalés et nécessitent la consultation de la FDS complète. Une copie de démonstration ou une source fournisseur manquante ne constitue pas une FDS validée : vérifier la source et faire valider la fiche par HSEE avant affichage.

### Produits chimiques utilisés sur une machine

Dans le dossier de la machine, recherchez les produits du même site et cochez ceux effectivement utilisés au poste (six maximum sur la page A4). Enregistrez, puis générez une nouvelle fiche et faites-la valider. Chaque ligne affiche les pictogrammes extraits d'une FDS fournisseur synchronisée, courante et non reconnue comme copie de démonstration. Si cette source n'est pas disponible ou ne contient pas de pictogrammes identifiés, la fiche demande une vérification : une case vide ne prouve pas l'absence de danger. Les stocks d'une zone ne sont jamais associés automatiquement à une machine.

La fiche conserve la photographie des liens et de l'extraction FDS à sa génération. Si les liens, le statut du produit, la source ou son extraction changent, elle est marquée périmée à l'écran et à l'impression et la validation d'un brouillon périmé est refusée : régénérer puis revalider. Les anciennes versions restent conservées, sans être modifiées silencieusement. Une FDS non synchronisée doit d'abord être vérifiée et synchronisée dans le module produits. La fiche reste une synthèse à comparer à la FDS complète et aux conditions réelles du poste.

### Générer et télécharger la fiche au poste

Dans le dossier de la machine, le bloc **Fiche sécurité au poste** se trouve en haut de la page. Si aucune fiche n'existe, joignez un manuel ou une notice analysable, puis cliquez sur **Générer la fiche sécurité**. Dès la génération, les boutons **Télécharger PDF** et **Télécharger Excel** sont disponibles dans ce même bloc. La fiche naît en brouillon et doit être vérifiée et validée avant affichage. Les versions antérieures restent accessibles dans l'onglet « Fiche au poste ». Générer une nouvelle version ne supprime pas les précédentes.
