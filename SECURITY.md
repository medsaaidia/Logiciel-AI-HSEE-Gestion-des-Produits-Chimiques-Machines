# Security Policy

## Reporting a vulnerability

Please **do not** open a public issue with credentials, tokens, database exports, or exploit details targeting a live deployment. Contact the repository maintainers privately through your organization's HSEE / IT security channel with:

- Affected endpoint, file path, or workflow
- Minimal reproduction steps (using synthetic data)
- Impact assessment (cross-plant/zone access, upload handling, authentication, etc.)

## Security model & configuration defaults

- **Authentication & sessions**: `httpOnly` session tokens stored server-side in SQLite (`sessions` table). Cookies default to `SameSite=Lax` with `Secure` enabled on HTTPS (override via `HSEE_COOKIE_SECURE=1|0`).
- **Iframe preview opt-in**: URL-borne `?sid=` sessions, `fallback_token`, Referer redirects, and `SameSite=None; Secure; Partitioned` cookies are **disabled by default**. Only enable `HSEE_ALLOW_URL_SID=1` (and `NEXT_PUBLIC_HSEE_ALLOW_URL_SID=1`) in isolated cross-origin preview sandboxes.
- **CSRF protection**: Unsafe API methods (`POST`, `PUT`, `PATCH`, `DELETE`) enforce strict scheme + host + port `Origin` verification (`HSEE_ALLOWED_ORIGINS` / `HSEE_APP_URL` for reverse-proxy aliases).
- **Authorization & isolation**: Role-based access (`admin`, `country_manager`, `hsee_manager`, `supervisor`, `store_manager`, `operator`) paired with plant (`site_code`) and storage-zone (`location_id` / `manager_user_id`) isolation across APIs, exports, audit logs, alerts, and AI context builders. `isCountryScope()` fails closed on missing or plant-bound accounts.
- **Uploads & downloads**: PDF SDS files and machine documents are validated by magic bytes, assigned server-derived MIME types from `DOC_KIND_FR`, served with `X-Content-Type-Options: nosniff`, and non-inline-safe MIME types force `Content-Disposition: attachment`. Staged upload deletions verify uploader ownership or `MANAGE_ROLES`.
- **Excel parsing**: Legacy binary `.xls` (OLE2) and `xlsx@0.18.5` have been removed in favor of `exceljs` OOXML `.xlsx` parsing via `src/lib/xlsx-reader.ts`.
- **Scheduled alerts endpoint**: `POST /api/alerts/run` accepts only the `x-hsee-token` HTTP header (never `?token=` query parameters) verified with SHA-256 + `crypto.timingSafeEqual`.
- **Secrets & packaging**: `.env*` (except `.env.example`), SQLite files/WAL/SHM/journals, uploads, and build exports are gitignored. `scripts/pack-zip.sh` excludes secrets and database files by default (`--with-db` opts in to a consistent SQLite backup).
- **Demo accounts**: No demo passwords are shipped in the client bundle or `README.md`. Configure `HSEE_DEMO_PASSWORD` before seeding, and set `NEXT_PUBLIC_HSEE_SHOW_DEMO=1` only in non-production demos.
- **AI data egress**: `HSEE_AI_EGRESS=0` redacts colleague names, e-mails, and phone numbers before sending prompts to external AI providers; it does **not** disable external calls. To keep all AI processing local or disabled, set `HSEE_AI_PROVIDER=local` or `HSEE_AI_PROVIDER=off`.
- **Security headers**: `next.config.mjs` sets `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options: SAMEORIGIN` / `Content-Security-Policy: frame-ancestors 'self'` (unless `HSEE_ALLOW_URL_SID=1`), and HSTS when `HSEE_COOKIE_SECURE=1`.

## Out of scope

- This repository does not include a pre-populated production database or real user credentials.
- No open-source license is granted unless the repository owner adds an explicit `LICENSE` file.
