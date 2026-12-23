# LEONI HSEE Chemical & Machine Safety Platform

A full-stack **HSEE (Health, Safety, Environment & Energy)** platform for **LEONI Tunisia** covering chemical inventory, SDS/MSDS documents, GHS/CLP hazard classification, storage compliance, the machine park register, and trilingual (Arabic / French / English) workplace safety sheets — built with **Next.js 15 (App Router) + SQLite + ExcelJS**.

## Requirements

- **Node.js >= 20.0.0** (see `package.json` `engines`; `better-sqlite3@12.9` ships prebuilt binaries for Node 20/22/24).

## Déploiement IT — à lire en premier

Suivre **`GUIDE-DEPLOIEMENT-IT.md`** pour l'installation et la mise à jour d'une instance existante. **Ne pas exécuter les commandes `seed` en production** : elles peuvent remplacer la base et les pièces jointes. Conserver et sauvegarder les données de l'installation cible. Le build `.next` et les dépendances ne sont pas inclus dans l'archive (`npm ci && npm run build` sur le serveur cible).

## Quick start

```bash
npm ci
cp .env.example .env.local
# Configure HSEE_DEMO_PASSWORD (and optional SMTP / AI / cookie settings) in .env.local

# Seed a disposable dev database (refuses to overwrite a populated DB unless --force)
npm run seed

# Development server
npm run dev

# Production build & start
npm run build
npm start -- -p 3000
```

### Verification & CI commands

GitHub Actions (`.github/workflows/ci.yml`) runs the offline checks on every push and PR to `main`:

```bash
npm run typecheck           # tsc --noEmit
npm run typecheck:scripts   # tsc -p tsconfig.scripts.json
npm run test:all:offline    # all offline suites including test:security
npm run test:security       # security & bug-fix regression checks
npm run build               # production Next.js build
```

Full live-server suites (`npm run test:all`, `test:pages`, `test:scope`, `test:zones`, `test:ai`, `test:report`, `test:safety`, `test:machines`, `test:parc`, `python3 scripts/qa/*.py`) require a running instance on `http://127.0.0.1:3000`.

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

## Key capabilities

- **Authentication, RBAC & plant/zone isolation** — `httpOnly` server-side sessions (`SameSite=Lax` by default, HTTPS-aware `Secure`), credential throttling, 6 roles enforced server-side, strict `site_code` and `location_id` isolation across APIs, exports, audit trail, alerts, and AI context.
- **Chemicals & FDS simplifiée** — full CRUD, trilingual names, CAS/UN/GHS/NFPA, ingredients, chemical photo gallery, one-page *FDS simplifiée* (PDF and `.xlsx`) with optional override layer (`?override=0` compares against supplier source, `?lang=fr|en`).
- **Inventory & movements** — atomic lot ledger (`receive` / `issue` / `adjust` with explicit `mode` / `dispose`), derived product totals, CSV export with formula-injection neutralization.
- **SDS library** — PDF upload (magic-byte verified), inline preview with `X-Content-Type-Options: nosniff`, expiry tracking, automated section extraction and translation memory (`UNIQUE(source_hash, target_lang)`).
- **Machine park module** — machine register, sub-sites & shared process zones, magic-byte-verified document uploads, nameplate extraction from PDF manuals, A4 workstation safety sheets and Excel exports.
- **Excel I/O (`.xlsx` only)** — powered by `exceljs` (`src/lib/xlsx-reader.ts`); legacy binary `.xls` and `xlsx@0.18.5` are removed.
- **Compliance, compatibility & reports** — storage audits, regulatory register, 23-group compatibility matrix, 11-sheet Excel report (`src/lib/report-xlsx.ts`).
- **Alerts & mail outbox** — scoped alert sweep/flush, `.eml` downloads (RFC 2047 encoded display names), optional `smtp://` / `smtps://` transport, header-authenticated scheduler endpoint (`POST /api/alerts/run` with `x-hsee-token`).
- **Optional read-only AI assistant** — Azure OpenAI, Copilot Studio Direct Line v3, LAN OpenAI-compatible model, or offline local synthesis; `HSEE_AI_EGRESS=0` strips personal contacts before external calls (`HSEE_AI_PROVIDER=local|off` disables external egress entirely).

## Packaging

```bash
npm run pack:zip            # code & .env.example archive (excludes secrets and DB by default)
bash scripts/pack-zip.sh --with-db  # includes a consistent SQLite backup + uploads and runs verify:zip
```

## Documentation

| Document | Contents |
|---|---|
| [`docs/ARCHITECTURE-NOTES.md`](docs/ARCHITECTURE-NOTES.md) | Detailed design notes for Excel reports, the machine park module, country overview, zone responsibility, alerts, AI assistance, security requirements, SDS parsing, and overrides (moved verbatim from the original README). |
| [`docs/API-OVERVIEW.md`](docs/API-OVERVIEW.md) | Complete API route inventory, auth/RBAC/CSRF guarantees, and scheduler contract. |
| [`SECURITY.md`](SECURITY.md) | Vulnerability reporting, cookie/iframe opt-in (`HSEE_ALLOW_URL_SID`), upload hardening, and egress defaults. |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | Development workflow, required checks, and repository conventions. |
| [`GUIDE-DEPLOIEMENT-IT.md`](GUIDE-DEPLOIEMENT-IT.md) | IT deployment and upgrade guide. |
| [`docs/securite/EXIGENCES.md`](docs/securite/EXIGENCES.md) | Security requirements and traceability dossier. |

## License

No license file is currently present in this repository. All rights reserved by the repository owner unless a `LICENSE` file is explicitly added.
