# RFI Workflow & Layer-wise Progress Monitoring

A full-stack engineering control-room system for managing highway-construction **Requests for Inspection (RFIs)** across six sequential pavement layers:

**Embankment → Subgrade → GSB → WMM → DBM → BC**

Approved stretches (`approved_stretches`) are the **single source of truth** for all progress metrics, layer-below prerequisite checks, strip views, planned-vs-actual charts, and stuck-stretch alerts. Integrity is enforced end-to-end using integer-metre half-open intervals `[start_m, end_m)`, PostgreSQL GiST exclusion constraints, advisory locks, optimistic locking (`version`), an immutable `audit_log`, and **Variant A (Curing Time)** checks.

---

## Table of Contents

1. [Problem & Domain Rules](#1-problem--domain-rules)
2. [Tech Stack](#2-tech-stack)
3. [Quick Start (Docker Compose)](#3-quick-start-docker-compose)
4. [Environment Variables](#4-environment-variables)
5. [Seeded Accounts](#5-seeded-accounts)
6. [UI & Product Features ("Site Control Room")](#6-ui--product-features-site-control-room)
7. [Extra Features (Part B)](#7-extra-features-part-b)
8. [API Reference & OpenAPI](#8-api-reference--openapi)
9. [Backend Architecture & Request Lifecycle](#9-backend-architecture--request-lifecycle)
10. [Database Schema, Constraints & Folder Structure](#10-database-schema-constraints--folder-structure)
11. [Key Algorithms & Concurrency Strategy](#11-key-algorithms--concurrency-strategy)
12. [Assigned Variant: A — Curing Time](#12-assigned-variant-a--curing-time)
13. [Testing & CI](#13-testing--ci)
14. [Deployment (Render + Vercel)](#14-deployment-render--vercel)
15. [Panel Live Demo Script](#15-panel-live-demo-script)

---

## 1. Problem & Domain Rules

Highway pavement construction is strictly sequential from bottom to top:

| Seq | Layer | Full Name | Prerequisite Layer | Default Curing Time (Variant A) |
|---|---|---|---|---|
| 1 | `Embankment` | Earthwork Embankment | None (Base layer) | 0 h |
| 2 | `Subgrade` | Subgrade (CBR ≥ 8%) | Embankment | 0 h |
| 3 | `GSB` | Granular Sub-Base | Subgrade | 24 h |
| 4 | `WMM` | Wet Mix Macadam | GSB | 24 h |
| 5 | `DBM` | Dense Bituminous Macadam | WMM | 72 h |
| 6 | `BC` | Bituminous Concrete | DBM | 0 h |

### Core Domain Guarantees
- **Integer-metre chainage:** Road chainage `12+300` is parsed into `12300` (`INT` metres) in `backend/src/domain/chainage.ts` and `frontend/src/lib/chainage.ts`, eliminating floating-point rounding bugs.
- **Half-open intervals `[start_m, end_m)`:** `10+000–10+500` (`[10000, 10500)`) and `10+500–10+700` (`[10500, 10700)`) touch at `10500` without overlapping (`int4range(start_m, end_m)`).
- **Single source of truth (`approved_stretches`):** Every approval or partial approval writes to `approved_stretches`. All `kmDone` metrics, layer-below prerequisite checks, strip views, plan-vs-actual charts, and stuck-stretch alerts read exclusively from `approved_stretches`.
- **RFI State Machine:** `DRAFT → SUBMITTED → SCHEDULED → INSPECTED → APPROVED | PARTLY_APPROVED | REJECTED`. Rejected RFIs can be resubmitted as a new `DRAFT` revision (`/R1`, `/R2`, …); partly approved RFIs automatically spawn 1 or 2 `DRAFT` revision rows for the unapproved remainder(s).
- **IST Timezone:** All timestamps are stored as `timestamptz` (UTC in PostgreSQL) and formatted in `Asia/Kolkata` (`IST`) across API responses, audit logs, and UI displays.

---

## 2. Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 18, TypeScript, Vite, Tailwind CSS, Radix UI (`dialog`, `dropdown-menu`, `popover`, `tabs`), TanStack Query v5, React Router v7, Recharts, Lucide Icons, IBM Plex Sans & IBM Plex Mono |
| **Backend** | Node.js 20, Express, TypeScript (`strict`), Zod validation, `pg` (raw parameterized SQL), JWT + `bcrypt`, Pino structured logging, Helmet, `express-rate-limit` |
| **Media & Exports** | `pdfkit` (weekly progress PDF), `exceljs` (`.xlsx` register export), `multer` + `sharp` (image resizing/WebP thumbnails) |
| **Database** | PostgreSQL 16 + `btree_gist` extension (`int4range` exclusion constraints, advisory locks, immutable audit trigger) |
| **Testing & CI** | Vitest + Supertest (unit & integration), Playwright (multi-context E2E), GitHub Actions |

---

## 3. Quick Start (Docker Compose)

### Prerequisites
- Docker Desktop (or Docker Engine + Compose v2)

### One-command start
```bash
docker compose up --build
```

This starts PostgreSQL 16 (initializing both `rfi_dev` and `rfi_test`), runs all SQL migrations (`001`–`003`), seeds idempotent demo data, and launches:

- **Web App:** http://localhost:5173
- **API Base:** http://localhost:4000/api/v1
- **Health Check:** http://localhost:4000/api/v1/health
- **Swagger UI (OpenAPI):** http://localhost:4000/api/docs

### Useful Docker Commands
```bash
# Clean reset (wipes DB and uploads volumes, rebuilds images)
docker compose down -v
docker compose up -d --build

# Reset demo data back to initial panel starting state
docker compose exec backend npm run seed:reset
```

---

## 4. Environment Variables

See [.env.example](./.env.example) for defaults.

| Variable | Scope | Default | Description |
|---|---|---|---|
| `POSTGRES_USER` | DB / Backend | `postgres` | PostgreSQL username |
| `POSTGRES_PASSWORD` | DB / Backend | `postgres` | PostgreSQL password |
| `POSTGRES_DB` | DB / Backend | `rfi_dev` | Development database name |
| `DATABASE_URL` | Backend | `postgres://postgres:postgres@localhost:5432/rfi_dev` | Primary PostgreSQL connection string (SSL auto-enabled for `render.com`, `sslmode=require`, or `DATABASE_SSL=true`) |
| `TEST_DATABASE_URL` | Backend | `postgres://postgres:postgres@localhost:5432/rfi_test` | Isolated database used when `NODE_ENV=test` |
| `PORT` | Backend | `4000` | Express HTTP port |
| `NODE_ENV` | Backend | `development` | `development` \| `test` \| `production` |
| `JWT_SECRET` | Backend | `dev-secret-key-change-in-prod` | Secret for signing JWTs (minimum 8 chars) |
| `JWT_EXPIRES_IN` | Backend | `12h` | JWT expiry duration |
| `CORS_ORIGIN` | Backend | `http://localhost:5173` | Allowed origin(s), comma-separated; trailing slashes are stripped automatically |
| `DEV_CLOCK` | Backend | `true` | Enables `/api/v1/dev/clock` time-travel endpoints (`false` in production `render.yaml`) |
| `UPLOAD_DIR` | Backend | `/app/uploads` | Directory for uploaded RFI/inspection attachments (backed by `uploads_data` volume in Docker) |
| `VITE_API_URL` | Frontend | `http://localhost:4000/api/v1` | Backend API base URL baked into the Vite bundle |

---

## 5. Seeded Accounts

All seeded accounts use the password **`password123`**. Quick-login buttons for all 7 accounts are available on the Login page.

| Role | Email | Package Scope | Capabilities |
|---|---|---|---|
| **Contractor (ABC Infra)** | `contractor@abc.com` | `PKG1` (0+000 – 20+000) | Raise/edit/submit/resubmit RFIs, upload submission attachments |
| **Contractor (XYZ Roads)** | `contractor@xyz.com` | `PKG2` (20+000 – 40+000) | Raise/edit/submit/resubmit RFIs, upload submission attachments |
| **Engineer 1** | `eng1@demo.com` | `PKG1` | Schedule, record site inspection, approve / partly approve / return RFIs |
| **Engineer 2** | `eng2@demo.com` | `PKG1` | Same as Engineer 1 (used for two-browser concurrency demo) |
| **Engineer 3** | `eng3@demo.com` | `PKG2` | Assigned engineer for `PKG2` |
| **Project Manager** | `pm@demo.com` | All packages | View dashboards/strip/charts, upload monthly CSV plans, export reports |
| **Admin** | `admin@demo.com` | Full system | Manage users, packages, layer order, curing times, dev clock, audit viewer, demo reset |

---

## 6. UI & Product Features ("Site Control Room")

Designed for highway engineers, contractors, and PMs: warm-grey light and dark themes (`frontend/src/styles/tokens.css`), **IBM Plex Sans** UI + **IBM Plex Mono** chainage/IDs/metrics (`tabular-nums`), highway signage amber (`#E8A317`) primary accent, and WCAG AA status colours paired with icons/patterns (`pattern-diagonal`, `pattern-dots`) so colour is never the sole indicator.

- **App Shell & Navigation (`Layout.tsx`, `appState.tsx`, `CommandPalette.tsx`, `ShortcutsModal.tsx`):**
  - Collapsible left sidebar grouped by **Work / Progress / Admin** with user, role, and company at the bottom.
  - Top bar with **Package Switcher** (`PKG1` / `PKG2`), breadcrumbs, **Notifications Bell**, **Compact / Comfortable** table density toggle, **Light / Dark** theme toggle, and `?` shortcuts modal.
  - **Command Palette (`Ctrl+K` / `⌘K` / `/`):** Search RFIs by number, jump to screens, switch packages, or toggle theme/density.
  - **Keyboard Shortcuts:** `N` (Raise RFI), `G` then `D` (Dashboard), `G` then `R` (RFI Register), `A` / `R` (Approve / Return on RFI Detail with confirmation).
- **Login (`LoginPage.tsx`):** Split layout with a technical SVG road cross-section (Embankment → BC) and quick-login buttons for all 7 seeded accounts.
- **Progress Dashboard (`DashboardPage.tsx`, `StripView.tsx`):**
  - Header with package info and **"As on"** date picker.
  - Dense **Layer Summary** table (`km done`, target km, completion bar, planned km, days-behind badge).
  - **Hero StripView:** Top chainage ruler (1 km major ticks, 100–500 m minor ticks), stacked layers (BC on top, Embankment at bottom), status patterns, mouse-wheel zoom, drag-to-pan, minimap brush, hover tooltip, right-side **Segment RFIs Drawer**, and **Export PNG**.
  - **Planned vs Actual Small Multiples:** Per-layer Recharts grid with dashed plan line, solid actual line, and shaded behind-schedule gap.
  - **Attention Panel:** *Stuck stretches (> 30 days)* and *Inspections overdue (> 48 h)* tables.
- **RFI Register (`RfiListPage.tsx`):** Saved view chips (*All*, *My open*, *Overdue >48 h*, *Returned to me*), multi-filter bar, **20 km location mini-bar** column, sortable headers, pagination, and **Export Excel**.
- **Raise RFI Form (`NewRfiPage.tsx`):** `__+___` chainage input mask, stretch summary panel, and **live layer-below check** preview showing missing/uncured stretches before submission.
- **RFI Detail (`RfiDetailPage.tsx`):** Status stepper (`Draft → Submitted → Scheduled → Inspected → Decision`), road-position mini strip, clickable revision tree, IST-grouped audit timeline, sticky role-based action bar, **Partly Approve** dialog with synced range sliders, **Attachments** gallery + lightbox (`AttachmentsPanel.tsx`), and **409 Concurrent Modification** modal.
- **Engineer Inspection Queue (`EngineerQueuePage.tsx`):** Grouped into *To Schedule*, *Scheduled*, and *To Decide* with 48-hour SLA countdown/overdue badges and one-click actions.
- **Plan Upload (`PlanUploadPage.tsx`):** CSV upload, validation preview, and confirm.
- **Admin (`AdminPage.tsx`):** User management, package/engineer assignments, layer order & curing-time configuration, **Dev Clock**, **Audit Log Viewer**, and **Demo Reset**.

---

## 7. Extra Features (Part B)

- **B1 — Progress "As On" Past Date:** All progress endpoints (`/progress`, `/strip`, `/plan-vs-actual`) accept `?asOn=YYYY-MM-DD`, filtering `approved_stretches` by `approved_at <= asOn` (IST end-of-day) and reconstructing RFI statuses from lifecycle timestamps (`submitted_at`, `scheduled_at`, `inspected_at`, `decided_at`).
- **B2 — Weekly Progress PDF:** `GET /api/v1/packages/:id/reports/weekly?weekEnding=YYYY-MM-DD` generates an A4 site report via `pdfkit` (`pdfReportService.ts`) with title block, layer km done + weekly delta, vector strip diagram + legend, plan vs actual, stuck/overdue items, weekly decisions, and page-numbered footer.
- **B3 — Strip View PNG Export:** Client-side 2× resolution PNG export (`exportPng.ts`) resolving CSS variables and rendering title, package, as-on date, and legend.
- **B4 — RFI Register Excel Export:** `GET /api/v1/rfis/export/excel` streams a formatted `.xlsx` workbook via `exceljs` with frozen header row, text-formatted chainages, and numeric lengths, respecting active filters.
- **B5 — Attachments:** Upload photos (JPEG, PNG, WebP) or PDFs (max 10 MB) on RFIs/inspections (`attachmentRoutes.ts`). Images are normalized to WebP (`max 1920px`) with `400×300` thumbnails via `sharp`, stored on `uploads_data`, and served only after `assertPackageAccess`.
- **B6 — Dev Clock (Time Travel):** When `DEV_CLOCK=true`, Admins can shift/set/reset the server clock (`POST /api/v1/dev/clock`). A global *"Simulated time: ... IST"* banner appears across the app.
- **B7 — Audit Log Viewer:** Read-only Admin viewer (`GET /api/v1/audit`) with user, entity, RFI number, and date-range filters, old → new diff view, and `?format=csv` export.
- **B8 — In-App Notifications:** Database-backed `notifications` created on RFI submit, schedule, approve, partly-approve, and reject (`notificationService.ts`), surfaced in the top-bar Bell popover with unread count and **Mark all read**.
- **B9 — Live Updates (SSE):** `GET /api/v1/events?token=...` streams `rfi_changed` events (`eventBus.ts`, `eventsRoutes.ts`) so open browsers automatically refresh via TanStack Query invalidation.
- **B10 — OpenAPI / Swagger UI:** Spec at `/api/docs.json` (`openapi.ts`) and interactive Swagger UI at `/api/docs`.
- **B11 — Demo Reset:** `npm run seed:reset` CLI script (`seedReset.ts`) and Admin `POST /api/v1/dev/reset-demo` endpoint.
- **B12 — Playwright E2E + CI:** Multi-browser E2E suite in `e2e/` and GitHub Actions job in [.github/workflows/ci.yml](./.github/workflows/ci.yml).
- **B13 — Hosted Deployment Config:** [render.yaml](./render.yaml) Blueprint and [frontend/vercel.json](./frontend/vercel.json) SPA rewrite config.

---

## 8. API Reference & OpenAPI

Interactive documentation is served at **`/api/docs`** (JSON spec at `/api/docs.json`). All `/api/v1/*` routes except `/health` and `/auth/login` require `Authorization: Bearer <token>`.

| Method & Path | Role | Purpose |
|---|---|---|
| `GET /api/v1/health` | Public | DB connectivity & server health check |
| `POST /api/v1/auth/login` | Public | Authenticate and receive JWT + user profile |
| `GET /api/v1/auth/me` | Any | Current authenticated user |
| `GET /api/v1/packages` | Any | List packages accessible to the current user |
| `GET /api/v1/packages/:id/progress?asOn=` | Any | Layer-wise km done & completion % |
| `GET /api/v1/packages/:id/strip?asOn=` | Any | Pavement strip segments per layer |
| `GET /api/v1/packages/:id/plan-vs-actual?asOn=` | Any | Monthly plan vs actual series & `daysBehind` |
| `GET /api/v1/packages/:id/stuck` | Any | Stuck stretches (>30d) & overdue inspections (>48h) |
| `GET /api/v1/packages/:id/rfis` | Any | RFIs overlapping `[from, to)` on a layer |
| `GET /api/v1/packages/:id/reports/weekly?weekEnding=` | Any | Download Weekly Progress PDF |
| `POST /api/v1/packages/:id/plans` | PM / Admin | Upload monthly plan CSV |
| `GET /api/v1/rfis` | Any | List latest-revision RFIs (supports `package`, `layer`, `status`, `mine`) |
| `GET /api/v1/rfis/export/excel` | Any | Export filtered RFI register as `.xlsx` |
| `GET /api/v1/rfis/:id` | Any | RFI detail, full revision tree, and audit entries |
| `POST /api/v1/rfis` | Contractor | Create Draft RFI |
| `PATCH /api/v1/rfis/:id` | Contractor | Edit Draft RFI (optimistic lock `version`) |
| `POST /api/v1/rfis/:id/submit` | Contractor | Submit RFI (layer-below + curing + overlap checks) |
| `POST /api/v1/rfis/:id/resubmit` | Contractor | Create next Draft revision from `REJECTED` |
| `POST /api/v1/rfis/:id/schedule` | Engineer | Schedule inspection (`SUBMITTED → SCHEDULED`) |
| `POST /api/v1/rfis/:id/inspect` | Engineer | Record inspection notes (`SCHEDULED → INSPECTED`) |
| `POST /api/v1/rfis/:id/approve` | Engineer | Approve full stretch (`INSPECTED → APPROVED`) |
| `POST /api/v1/rfis/:id/partly-approve` | Engineer | Approve sub-stretch & return remainder(s) as Draft |
| `POST /api/v1/rfis/:id/reject` | Engineer | Return RFI for correction (`INSPECTED → REJECTED`) |
| `GET/POST /api/v1/rfis/:id/attachments` | Any | List or upload photo/PDF attachments |
| `GET /api/v1/attachments/:attId/file` | Any | Download attachment (or `?thumb=1` thumbnail) |
| `GET /api/v1/notifications` | Any | List user notifications & unread count |
| `POST /api/v1/notifications/mark-all-read` | Any | Mark all notifications read |
| `GET /api/v1/events?token=` | Any | SSE stream for live `rfi_changed` updates |
| `GET /api/v1/layers` / `PUT /api/v1/layers/curing-times` | Any / Admin | List layers or update Variant A curing hours |
| `GET /api/v1/audit?format=csv` | Admin | Query immutable audit log or export CSV |
| `GET/POST /api/v1/dev/clock` | Any / Admin | Inspect or shift/reset Dev Clock (`DEV_CLOCK=true`) |
| `POST /api/v1/dev/reset-demo` | Admin | Wipe and re-seed demo database |

---

## 9. Backend Architecture & Request Lifecycle

The backend uses a strict layered architecture:

1. **Routes (`backend/src/routes/`):** Attach `requireAuth` (JWT verification) and `requireRole(...)`.
2. **Controllers (`backend/src/controllers/`):** Parse and validate request payloads with **Zod** schemas; map errors to `next(err)`.
3. **Services (`backend/src/services/`):** Execute business rules inside `withTransaction(...)` (`BEGIN` / `COMMIT` / `ROLLBACK`), enforce row-level package access (`assertPackageAccess`), write immutable `audit_log` rows, write `notifications`, and emit SSE events (`emitRfiChanged`) after commit.
4. **Repositories (`backend/src/repositories/`):** Execute parameterized SQL queries via `pg` (`pool.ts`).
5. **Domain (`backend/src/domain/`):** Pure, DB-free TypeScript functions for interval math (`chainage.ts`), state transitions (`rfiStateMachine.ts`), strip slicing (`strip.ts`), plan interpolation (`planMath.ts`), and curing checks (`curing.ts`).

---

## 10. Database Schema, Constraints & Folder Structure

```mermaid
erDiagram
  companies ||--o{ users : employs
  companies ||--o{ packages : contracts
  packages ||--o{ package_engineers : assigns
  users ||--o{ package_engineers : inspects
  packages ||--o{ rfis : has
  layers ||--o{ rfis : targets
  layers ||--o| curing_times : requires
  rfis ||--o{ approved_stretches : produces
  rfis ||--o{ attachments : stores
  users ||--o{ notifications : receives
  packages ||--o{ monthly_plans : plans
  layers ||--o{ monthly_plans : plans
```

### Storage-Level Invariants (`btree_gist`)
- **`approved_stretches_no_overlap`:** `EXCLUDE USING gist (package_id WITH =, layer_id WITH =, int4range(start_m, end_m) WITH &&)` — guarantees no two approvals can ever overlap on the same package and layer.
- **`rfis_no_open_overlap`:** Same GiST exclusion constraint on `rfis` `WHERE (status IN ('SUBMITTED', 'SCHEDULED', 'INSPECTED'))` — `DRAFT` RFIs may overlap, but open/active RFIs cannot.
- **Immutable `audit_log`:** A `BEFORE UPDATE OR DELETE` trigger raises an exception and `UPDATE, DELETE` are revoked from `PUBLIC`.

### Folder Structure
```text
.
├── backend/
│   ├── migrations/
│   │   ├── 001_initial_schema.sql               # Core tables, GiST exclusion constraints, audit trigger
│   │   ├── 002_curing_times.sql                 # Variant A curing_times table
│   │   └── 003_attachments_and_notifications.sql
│   ├── src/
│   │   ├── config/          # env.ts, logger.ts, clock.ts (IST + dev offset), openapi.ts
│   │   ├── controllers/     # Zod request validation & HTTP responses (incl. Excel export)
│   │   ├── db/              # pool.ts (SSL-aware), seed.ts, seedReset.ts
│   │   ├── domain/          # Pure, DB-free logic (chainage, rfiStateMachine, strip, planMath, curing)
│   │   ├── middleware/      # requireAuth, requireRole, central errorHandler
│   │   ├── repositories/    # Parameterized SQL queries
│   │   ├── routes/          # auth, packages, rfis, layers, users, attachments, notifications, events, audit, dev
│   │   ├── services/        # Transactional business rules, access control, pdfReportService, notificationService
│   │   └── utils/           # errors.ts, eventBus.ts (SSE)
│   └── tests/
│       ├── unit/            # chainage, rfiStateMachine, planAndStrip, curing
│       └── integration/     # rfiWorkflow, devTools, asOnAndExports, reportsAuditDocs, health
├── frontend/
│   ├── vercel.json          # SPA rewrite rules for Vercel
│   └── src/
│       ├── styles/tokens.css
│       ├── components/      # Layout, CommandPalette, ShortcutsModal, StatusBadge, MiniStrip, StripView, AttachmentsPanel
│       ├── lib/             # api.ts, auth.tsx, appState.tsx, chainage.ts, exportPng.ts
│       └── pages/           # LoginPage, RfiListPage, NewRfiPage, RfiDetailPage, EngineerQueuePage, DashboardPage, PlanUploadPage, AdminPage
├── e2e/                     # Playwright E2E suite + Dockerfile
├── docker/postgres/         # init-test-db.sql (creates rfi_test)
├── docs/ASSUMPTIONS.md
├── .github/workflows/ci.yml
├── docker-compose.yml
└── render.yaml
```

---

## 11. Key Algorithms & Concurrency Strategy

### Key Algorithms
- **Layer Rule (`submit`):** `missing = subtractIntervals(rfiRange, mergeIntervals(approved_stretches of prevLayer))`. If non-empty, returns `422 LAYER_NOT_APPROVED` listing each missing stretch (e.g. `"GSB not approved on 10+500 to 10+700"`).
- **Partial Approval:** Inserts `[approvedStartM, approvedEndM)` into `approved_stretches`, sets parent RFI to `PARTLY_APPROVED`, and uses `subtractIntervals` to generate 1 or 2 `DRAFT` revision rows (`/R1`, `/R2`) for the rejected remainder(s).
- **Strip View:** Merges and slices `[start_m, end_m)` with precedence `APPROVED > UNDER_INSPECTION > REJECTED > NOT_STARTED`.
- **Days Behind:** Linearly interpolates monthly plans; returns `0` if `actualToday >= plannedToday`, otherwise `floor((today - D) / 1 day)` where `D` is the earliest date the interpolated plan reached `actualToday`.
- **Stuck Stretches:** Approved stretches older than 30 days (via injectable `clock`) minus non-`DRAFT` RFIs on the next layer, plus `SUBMITTED`/`SCHEDULED` RFIs waiting > 48 hours.

### Concurrency Strategy
1. **Advisory locks on submit:** `pg_advisory_xact_lock(package_id, layer_id)` serializes concurrent submissions on the same package and layer.
2. **Optimistic locking on mutations:** Every mutation requires `version` and executes `UPDATE rfis SET ..., version = version + 1 WHERE id = $1 AND version = $2`. Zero affected rows returns `409 CONCURRENT_MODIFICATION` naming who acted and when in IST.
3. **Database exclusion constraints:** `23P01` violations are caught and mapped to `409 OVERLAP`.

---

## 12. Assigned Variant: A — Curing Time

- **Schema:** `curing_times(layer_id PRIMARY KEY, hours INT)` (seeded with `GSB: 24h`, `WMM: 24h`, `DBM: 72h`).
- **Rule:** On `submit`, after verifying the lower layer is approved over the full stretch, `findUncuredStretches()` checks every overlapping lower-layer `approved_stretches.approved_at + hours` against `clock.now()`.
- **Refusal:** Returns `422 CURING_TIME_NOT_ELAPSED` naming the uncured stretch and exact eligibility timestamp in IST (e.g. `"GSB on 10+000 to 10+300 cures at 03 Dec 14:00 IST"`).
- **Admin UI:** Configurable per layer in **Admin** (`PUT /api/v1/layers/curing-times`).

See [docs/ASSUMPTIONS.md](./docs/ASSUMPTIONS.md) for all design assumptions.

---

## 13. Testing & CI

```bash
# 1. Backend unit tests (25 tests, no DB required)
cd backend && npm run test:unit

# 2. Full backend unit + integration suite against rfi_test (40 tests)
docker compose exec -T backend npm test

# 3. Frontend TypeScript & production build
cd frontend && npm run build

# 4. Playwright E2E suite (panel scenario, 2-context 409 conflict, Variant A curing clock)
docker compose run --rm e2e
```

GitHub Actions ([.github/workflows/ci.yml](./.github/workflows/ci.yml)) runs backend lint/build/tests, frontend build, and the Docker Compose Playwright E2E suite on every push/PR to `main`.

---

## 14. Deployment (Render + Vercel)

### Option A: Render Blueprint (All-in-One)
Use [render.yaml](./render.yaml) via **Render Dashboard → New + → Blueprint**.

### Option B: Render (PostgreSQL + Backend) + Vercel (Frontend)
1. **PostgreSQL on Render:** Create a **PostgreSQL 16** database in the same region as your web service and copy its **Internal Database URL**.
2. **Backend on Render:**
   - Connect the repo (`main`), use Docker runtime (`backend/Dockerfile`, which runs `npm run migrate:up && npm run seed && npx tsx src/server.ts`) or Node runtime (`Root Directory: backend`, `Start Command: npm run migrate:up && npm run seed && npm start`).
   - Set environment variables: `NODE_ENV=production`, `PORT=4000`, `DATABASE_URL=<Internal Database URL>`, `JWT_SECRET=<32+ char secret>`, `JWT_EXPIRES_IN=12h`, `CORS_ORIGIN=https://<your-vercel-domain>`, `DEV_CLOCK=false` (or `true` for demo time-travel), `UPLOAD_DIR=/tmp/uploads`.
   - Set Health Check Path to `/api/v1/health`.
3. **Frontend on Vercel:**
   - Import the repo, set **Root Directory** to `frontend`, **Framework Preset** to `Vite` (not `Container`), **Build Command** to `npm run build`, **Output Directory** to `dist`.
   - Set `VITE_API_URL=https://<your-render-domain>/api/v1`.
   - [frontend/vercel.json](./frontend/vercel.json) handles SPA client-side route rewrites (`/assets/*` and `/index.html` excluded).

---

## 15. Panel Live Demo Script

1. **Login as Contractor (`contractor@abc.com`)** using the quick-login button.
2. Go to **Raise RFI**, select `PKG1`, layer `WMM`, `10+000` to `11+000`, enter a description, and click **Save & Submit**.
   - **Result:** Live preview and submission both flag **"GSB not approved on 10+500 to 10+700"** with a mini strip highlighting `10+500 – 10+700` in red.
3. Create & submit a **WMM** RFI on `PKG1` for `10+000` to `10+500`.
4. **Sign out → Login as Engineer 1 (`eng1@demo.com`)**, open the RFI from **Inspection Queue**:
   - Click **Schedule Inspection** → **Record Inspection** → **Partly Approve…** (`10+000` to `10+300`, reason: `"Re-grade 10+300 to 10+500"`).
   - **Result:** Status becomes `PARTLY_APPROVED`, and `/R1` is created in `DRAFT` for `10+300 – 10+500`.
5. Open **Progress Dashboard** → `PKG1`:
   - **WMM km done** displays **`0.300 km`**.
   - Zoom/pan the StripView, click any segment to open the right-side RFI drawer, test **As on** date, **Export PNG**, and **Download Weekly Report**.
6. **Concurrency demo:** Open an `INSPECTED` RFI in two browser tabs (`eng1@demo.com` and `eng2@demo.com`) and click **Approve Full (A)** simultaneously.
   - **Result:** One succeeds (`200`), SSE updates connected views, and a stale submission shows the `409` modal with **Refresh RFI**.
7. **Variant A Curing Time & Dev Clock:** Approve `GSB` on `11+000`–`11+500`, then try submitting `WMM` immediately → refused with *"cures at … IST"*. In **Admin → Dev Clock**, click **+24h** / **+48h** (global *"Simulated time"* banner appears), then resubmit `WMM` successfully.
8. **Excel & Audit:** On **RFI Register**, click **Export Excel**; in **Admin**, inspect the **Audit Log Viewer** and export CSV, or click **Reset Demo Data** to restore the starting state.
