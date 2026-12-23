# API Overview

All API routes live under `src/app/api/` and are built on Next.js App Router route handlers.

## Cross-cutting guarantees

- **Authentication**: Cookie session (`hsee_session`, `httpOnly`, default `SameSite=Lax`). Unauthenticated requests to `secured()` routes return `401`.
- **Authorization**: Routes declare an allow-list of roles (`ADMIN_ROLES`, `MANAGE_ROLES`, `EDIT_ROLES`, `STOCK_EDIT_ROLES`, or `[]` for any signed-in user) and enforce plant (`site_code`) and storage-zone (`location_id`) isolation via `src/lib/scope.ts`.
- **CSRF**: `POST`, `PUT`, `PATCH`, and `DELETE` requests carrying an `Origin` header must match the request scheme, host, and port (or `HSEE_ALLOWED_ORIGINS` / `HSEE_APP_URL`).
- **Errors**: Client errors return `{ error }` with `4xx`. Unexpected errors return a generic `500 Internal server error` without leaking stack traces or internal messages.
- **Pagination**: `page` and `limit` query parameters are validated as finite positive integers and clamped per endpoint.

## Route groups

| Domain | Endpoints | Notes |
|---|---|---|
| **Auth** | `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/lang` | `fallback_token` returned only when `HSEE_ALLOW_URL_SID=1`. |
| **Users (Admin)** | `GET/POST /api/users`, `GET/PUT/DELETE /api/users/[id]` | Role validation enforced; sessions revoked on password, role, site, or `active` change. |
| **Sites** | `GET /api/sites`, `GET/PATCH /api/sites/[code]` | Plant settings and emergency numbers; edits restricted to `MANAGE_ROLES`. |
| **Dashboard & Compliance** | `GET /api/dashboard`, `GET /api/compliance` | Scoped to active plant/zone or country benchmark for unbound `admin` / `country_manager`. |
| **Chemicals** | `GET/POST /api/chemicals`, `GET/PUT/DELETE /api/chemicals/[id]`, `GET/POST /api/chemicals/[id]/photo`, `GET /api/chemicals/[id]/fds`, `GET/PUT /api/chemicals/[id]/fds-override`, `POST /api/chemicals/[id]/translate` | `DELETE` removes unreferenced SDS files and chemical photo post-commit. `?fmt=pdf\|xlsx` and `?lang=fr\|en` supported on `/fds`. |
| **SDS Library** | `GET/POST /api/sds`, `GET/PUT/DELETE /api/sds/[id]`, `POST /api/sds/parse` | PDF magic-byte check on upload; `X-Content-Type-Options: nosniff` on download. |
| **Inventory & Movements** | `GET/POST /api/inventory`, `GET/PUT/DELETE /api/inventory/[id]`, `GET/POST /api/inventory/[id]/movements`, `GET /api/movements`, `GET /api/inventory/green-export` | Atomic lot transactions; `mode` (`set`/`delta`) rejected on non-`adjust` movements; `chemicals.quantity` derived from lots. |
| **Storage Locations** | `GET/POST /api/locations`, `GET/PUT/DELETE /api/locations/[id]`, `POST /api/locations/[id]/review`, `GET /api/locations/managers` | Cross-plant `manager_user_id` rejected; zone reviews trigger post-update alerts. |
| **Suppliers** | `GET/POST /api/suppliers`, `GET/PUT/DELETE /api/suppliers/[id]` | Shared supplier registry; audit actor derived from session user. |
| **Machines & Park** | `GET/POST /api/machines`, `GET/PUT/DELETE /api/machines/[id]`, `GET /api/machine-park`, `GET/POST /api/machine-areas`, `PUT/DELETE /api/machine-areas/[id]`, `POST /api/machines/[id]/generate`, `POST /api/machines/[id]/nameplate`, `GET/POST /api/machines/[id]/chemicals`, `GET/POST /api/machines/[id]/photo`, `POST /api/machines/[id]/photo/upload` | Cross-plant area/location references rejected. |
| **Machine Documents & Uploads** | `POST/DELETE /api/machines/attachments`, `GET/POST /api/machines/[id]/documents`, `GET/DELETE /api/machines/[id]/documents/[docId]`, `GET /api/machines/[id]/documents/[docId]/figure`, `POST /api/machines/[id]/attachments` | Magic-byte validation, server-derived MIME allowlist, `nosniff`, ownership check on staged `DELETE`. |
| **Machine Fiches & Checklists** | `GET/PUT/DELETE /api/machines/[id]/fiches/[ficheId]`, `POST /api/machines/[id]/fiches/[ficheId]/review`, `GET /api/machines/[id]/fiches/[ficheId]/export`, `GET/PUT/DELETE /api/machines/[id]/checklists/[checklistId]`, `GET /api/machines/[id]/checklists/[checklistId]/export` | PDF and ExcelJS `.xlsx` exports. |
| **Excel Imports & Reports** | `POST /api/import/excel`, `GET/POST /api/machines/import`, `GET /api/reports/export`, `GET /api/reports/machines` | OOXML `.xlsx` only via `exceljs`; legacy `.xls` rejected. |
| **Alerts & Mail** | `POST /api/alerts/sweep`, `POST /api/alerts/flush`, `GET /api/alerts/mail/[id]`, `POST /api/alerts/run` | `sweep`/`flush` restricted to `MANAGE_ROLES` and scoped. `mail/[id]` enforces plant scope + `nosniff`. `/api/alerts/run` uses `x-hsee-token` header + SHA-256 `timingSafeEqual`. |
| **Audit** | `GET /api/audit` | Scoped per plant/zone across `chemical`, `machine`, `machine_document`, `sds`, and `supplier`. |
| **AI Assistant (Read-only)** | `GET /api/ai/status`, `POST /api/ai/chat`, `POST /api/ai/dossier` | Zone/plant isolated context; `HSEE_AI_EGRESS=0` strips personal contacts before external calls. |
| **Legacy** | `GET/POST /api/safety-sheets` | Retired endpoint returning `410 Gone`. |
