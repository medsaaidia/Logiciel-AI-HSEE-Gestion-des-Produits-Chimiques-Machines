# Contributing

## Prerequisites

- Node.js `>=20.0.0` (see `package.json` `engines`)
- npm (bundled with Node 20)
- Optional: Python 3 for `npm run check:clp` and QA helpers under `scripts/qa/`

## Local setup

```bash
npm ci
cp .env.example .env.local
# Edit .env.local — set HSEE_DEMO_PASSWORD before seeding a dev database
npm run seed
npm run dev
```

Never commit `.env*` files, SQLite databases (`data/*.db*`), uploaded files (`data/uploads/`), or real employee emails/passwords.

## Required checks before opening a PR

GitHub Actions (`.github/workflows/ci.yml`) runs these checks on every push and pull request targeting `main`:

```bash
npm run typecheck          # tsc --noEmit (Next.js app)
npm run typecheck:scripts  # tsc -p tsconfig.scripts.json
npm run test:all:offline   # offline regression & security suites
npm run build              # production Next.js build
```

Run `npm run test:security` after touching auth, cookies, uploads, mail, CSV exports, scope helpers, or Excel parsing.

## Engineering conventions

- **Runtime boundary**: Keep shared code under `src/lib/`. Never import modules from `scripts/` inside `src/`.
- **Excel I/O**: Use `exceljs` and `src/lib/xlsx-reader.ts` (`.xlsx` only). Do not reintroduce SheetJS (`xlsx`).
- **Authz & audit**: Enforce `assertSite()` / `assertZone()` / `own.*` inside route handlers and derive audit actor fields from the authenticated `user`, never request JSON bodies.
- **Database migrations**: Add idempotent schema guards in `src/lib/db.ts` `getDb()` so existing SQLite databases upgrade cleanly on startup.
- **Tests**: Prefer isolated/in-memory fixtures or clean up any rows written during offline tests.
