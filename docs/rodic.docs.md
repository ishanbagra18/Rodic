# Rodic — Highway RFI Workflow & Layer-wise Progress Monitoring System
## Complete Engineering Reference, Architecture, Problem-Solving & Q&A Dossier

> **Purpose of this document:** A complete, self-contained technical specification of the **Rodic** application—explaining what the product is, the real-world civil engineering problem it solves, how every subsystem is architected, every component and technology used, the production bugs solved during build & deployment, and detailed engineering Q&A.

---

## 1. What Is This Application?

**Rodic** is a full-stack **Site Control Room** web application for managing **Requests for Inspection (RFIs)** and **layer-wise physical progress** on multi-package highway construction projects.

In highway construction, a road is built in **six sequential pavement layers** from bottom to top:

```text
Top    │ 6. BC (Bituminous Concrete)             — Wearing course
       │ 5. DBM (Dense Bituminous Macadam)       — Binder course
       │ 4. WMM (Wet Mix Macadam)                — Base course
       │ 3. GSB (Granular Sub-Base)              — Sub-base
       │ 2. Subgrade                             — Prepared earthwork top
Bottom │ 1. Embankment                           — Earthwork foundation
```

Before a contractor can lay and inspect an upper layer (for example, **WMM** from chainage `10+000` to `11+000`), the **layer immediately below it (GSB)** must already be **100% approved** across that entire stretch—and, under **Variant A (Curing Time)**, the required curing hours must have elapsed since the lower layer's approval.

### Live & Repository Links
- **Frontend (Vercel):** https://rodic-ten.vercel.app
- **Backend API (Render):** https://rodic.onrender.com/api/v1
- **Swagger / OpenAPI Docs:** https://rodic.onrender.com/api/docs
- **GitHub Repository:** https://github.com/ishanbagra18/Rodic

---

## 2. What Problem Did We Solve?

On real highway sites, tracking RFIs with spreadsheets, WhatsApp messages, or generic CRUD forms causes five critical failures:

1. **Out-of-sequence construction:** Contractors submit inspection requests for upper layers over stretches where the lower layer has an unapproved gap (e.g., `GSB` approved on `10+000–10+500` and `10+700–11+000`, leaving a 200 m gap at `10+500–10+700`).
2. **Double-counting progress:** Partial approvals, resubmissions, and overlapping RFIs inflate reported `km done` when progress is calculated from RFI headers instead of a deduplicated approval ledger.
3. **Floating-point chainage bugs:** Storing `12+300` as `12.3` km in floating point causes boundary mismatches at touching joints (`10+500`).
4. **Race conditions between engineers:** Two site engineers opening the same inspected RFI can overwrite each other's decision or approve the same stretch twice.
5. **Lack of curing-time enforcement & auditability:** Laying WMM or DBM before the underlying layer has cured compromises pavement life, and mutable logs prevent trustworthy dispute resolution.

---

## 3. How We Solved It (Core Engineering Solutions)

| Problem | Engineering Solution in Rodic |
|---|---|
| **Chainage precision & touching boundaries** | Store all chainages as **integer metres** (`12+300` → `12300`) and model every stretch as a **half-open interval `[start_m, end_m)`**. Thus `10+000–10+500` and `10+500–10+700` touch at `10500` with zero overlap. |
| **Double-counted progress** | `approved_stretches` is the **single source of truth**. Every `km done` figure, strip view, planned-vs-actual chart, and layer-below check queries `approved_stretches`. |
| **Out-of-sequence submissions** | On `submit`, `subtractIntervals(rfiRange, mergeIntervals(prevLayerApproved))` computes exact missing sub-stretches and returns `422 LAYER_NOT_APPROVED` naming each gap (e.g. `"GSB not approved on 10+500 to 10+700"`). |
| **Curing time (Variant A)** | `curing_times(layer_id, hours)` stores curing requirements (`GSB: 24h`, `WMM: 24h`, `DBM: 72h`). `findUncuredStretches()` checks `approved_at + hours <= clock.now()`, refusing early submissions with `422 CURING_TIME_NOT_ELAPSED` and the exact IST unlock timestamp. |
| **Partial approvals** | `partlyApproveRfi()` approves `[approvedStartM, approvedEndM)` into `approved_stretches`, marks the parent `PARTLY_APPROVED`, and uses `subtractIntervals` to auto-create 1 or 2 `DRAFT` revision rows (`/R1`, `/R2`) for the rejected remainder(s). |
| **Concurrent engineers** | 1) `pg_advisory_xact_lock(package_id, layer_id)` serializes submissions. 2) **Optimistic locking** (`WHERE id = $1 AND version = $2`) returns `409 CONCURRENT_MODIFICATION` naming who acted and when in IST. 3) **PostgreSQL GiST exclusion constraints** enforce non-overlap at the storage engine level. |
| **Tamper-proof history** | `audit_log` has a `BEFORE UPDATE OR DELETE` trigger raising an exception, and `UPDATE, DELETE` are revoked from `PUBLIC`. |

---

## 4. System Architecture

```mermaid
flowchart LR
  Browser["React 18 + Vite + Tailwind + Radix UI\n(StripView SVG, Recharts, TanStack Query, SSE)"]
  API["Express + TypeScript (strict)\nRoutes -> Controllers (Zod) -> Services -> Repos"]
  Domain["Pure Domain Layer\n(chainage, rfiStateMachine, strip, planMath, curing)"]
  DB[("PostgreSQL 16 + btree_gist\nExclusion Constraints, Advisory Locks, Audit Trigger")]
  Disk[("Docker Volume /uploads\nSharp WebP Images & Thumbnails")]

  Browser -->|"REST JSON + JWT + SSE"| API
  API --> Domain
  API --> DB
  API --> Disk
```

### Request Lifecycle (`Routes → Controllers → Services → Repositories → Domain`)
1. **Routes (`backend/src/routes/`):** Enforce JWT authentication (`requireAuth`) and role authorization (`requireRole('CONTRACTOR' | 'ENGINEER' | 'PM' | 'ADMIN')`).
2. **Controllers (`backend/src/controllers/`):** Validate HTTP inputs using **Zod** schemas and delegate to services.
3. **Services (`backend/src/services/`):** Wrap multi-step operations in `withTransaction(...)` (`BEGIN` / `COMMIT` / `ROLLBACK`), enforce row-level package access (`assertPackageAccess`), write `audit_log` and `notifications`, and emit SSE events (`emitRfiChanged`) after commit.
4. **Repositories (`backend/src/repositories/`):** Execute parameterized SQL queries via `pg`.
5. **Domain (`backend/src/domain/`):** Zero-dependency pure TypeScript functions that are unit-tested without a database.

---

## 5. Technology Stack & Why Each Was Chosen

| Technology | Role | Why Chosen |
|---|---|---|
| **PostgreSQL 16 + `btree_gist`** | Primary database | Supports `int4range` GiST exclusion constraints and `pg_advisory_xact_lock` natively—ORMs cannot express these invariants cleanly. |
| **Raw `pg` SQL (No ORM)** | Data access | Full control over transactions, `DISTINCT ON`, `int4range` operators (`&&`), and zero-overhead parameterized queries. |
| **Node.js 20 + Express + TypeScript (`strict`)** | Backend API | Strong compile-time safety across controllers, services, and pure domain modules. |
| **Zod** | Schema validation | Validates request bodies/params cleanly and powers consistent `400 VALIDATION_ERROR` responses. |
| **React 18 + TypeScript + Vite** | Frontend SPA | Fast HMR in dev, lean static bundle (`dist/`) for production hosting on Vercel. |
| **TanStack Query v5** | Server state & cache | Declarative caching, loading/error states, and instant multi-screen refresh via SSE query invalidation. |
| **Radix UI Primitives** | Accessible UI primitives | Unstyled, WAI-ARIA compliant `Dialog`, `DropdownMenu`, `Popover`, and `Tabs` styled with custom control-room CSS tokens. |
| **Tailwind CSS + `tokens.css`** | Styling & theming | Warm-grey light/dark themes, highway amber (`#E8A317`) accent, 4–6 px radii, and compact/comfortable table density. |
| **Recharts** | Progress analytics | Powers the 6-layer small-multiple Planned vs Actual charts with dashed targets and shaded behind-schedule gaps. |
| **PDFKit** | Weekly PDF reports | Generates A4 site progress reports with vector strip diagrams and page numbers in pure Node (no headless Chrome needed in API container). |
| **ExcelJS** | Register export | Streams `.xlsx` workbooks with frozen header rows, text-formatted chainages, and numeric lengths. |
| **Multer + Sharp** | Site attachments | Resizes uploaded photos to WebP (`max 1920px`) and generates `400×300` thumbnails on disk. |
| **Vitest + Supertest + Playwright** | Testing | Fast unit tests, real-Postgres integration tests (`rfi_test`), and multi-browser E2E tests. |

---

## 6. Components & Pages Inventory

### Frontend (`frontend/src/`)
| File | Responsibility |
|---|---|
| `styles/tokens.css` & `index.css` | Light/dark warm-grey CSS variables, WCAG AA status colours, `pattern-diagonal` / `pattern-dots`, dense `.cr-table` styles, `prefers-reduced-motion`. |
| `lib/appState.tsx` | Manages `theme`, `density`, `sidebarCollapsed`, `selectedPackageId`, `packages` list, and toast notifications. |
| `lib/auth.tsx` & `lib/api.ts` | JWT token storage, `apiFetch` wrapper with typed `ApiError` (`status`, `code`, `details`), `/auth/me` session hydration. |
| `lib/chainage.ts` & `lib/exportPng.ts` | `km+mmm` parser/formatter, IST date formatting, and 2× canvas PNG exporter for `StripView`. |
| `components/Layout.tsx` | Collapsible role-grouped sidebar, top-bar Package Switcher, breadcrumbs, Notifications Bell popover, SSE `EventSource` listener, Dev Clock simulated-time banner, keyboard shortcuts (`Ctrl+K`, `/`, `?`, `N`, `G+D`, `G+R`). |
| `components/CommandPalette.tsx` | `Ctrl+K` / `⌘K` Radix Dialog to jump to any RFI by number, switch screens/packages, or toggle theme/density. |
| `components/ShortcutsModal.tsx` | `?` keyboard shortcuts reference dialog. |
| `components/StatusBadge.tsx` | Accessible status pills combining muted WCAG AA colours, icons, and patterns. |
| `components/StripView.tsx` | Interactive SVG corridor strip: top chainage ruler, BC→Embankment stacking, diagonal hatching for under-inspection, wheel zoom, drag-to-pan, minimap brush, hover tooltip, and PNG export slot. |
| `components/MiniStrip.tsx` | Compact lower-layer eligibility bar highlighting missing/uncured sub-stretches in red. |
| `components/AttachmentsPanel.tsx` | Authenticated photo/PDF uploader, thumbnail grid, and Radix Dialog lightbox. |
| `pages/LoginPage.tsx` | Split layout with technical 6-layer road cross-section SVG and quick-login buttons for all 7 seeded accounts. |
| `pages/DashboardPage.tsx` | Package header + `As on` date picker + Weekly PDF button, Layer Summary table, Hero `StripView` + right-side Segment RFIs drawer, Planned vs Actual small-multiples, and Stuck/Overdue attention tables. |
| `pages/RfiListPage.tsx` | RFI Register with saved views, multi-filters, **20 km location mini-bar** column, sortable headers, pagination, and Excel export. |
| `pages/NewRfiPage.tsx` | Contractor Raise RFI form with `__+___` input mask, stretch summary panel, and **live layer-below check** preview. |
| `pages/RfiDetailPage.tsx` | Two-column detail: status stepper, road-position strip, revision tree, IST audit timeline, attachments, sticky action bar, **Partly Approve** dual-slider dialog, and **409 Conflict** modal. |
| `pages/EngineerQueuePage.tsx` | Engineer Inspection Queue grouped by *To Schedule / Scheduled / To Decide* with 48 h SLA timers and quick actions. |
| `pages/PlanUploadPage.tsx` | PM monthly plan CSV upload and validation preview. |
| `pages/AdminPage.tsx` | User management, package/engineer assignment, layer order & curing-time editor, Dev Clock controls, Audit Log Viewer (with CSV export), and Demo Reset. |

### Backend (`backend/src/`)
- **Config:** `env.ts` (Zod-validated env), `clock.ts` (injectable + offset Dev Clock + IST formatting), `logger.ts` (Pino), `openapi.ts` (OpenAPI 3.0.3 spec).
- **Domain:** `chainage.ts`, `rfiStateMachine.ts`, `strip.ts`, `planMath.ts`, `curing.ts`.
- **Services:** `rfiService.ts`, `progressService.ts`, `accessService.ts`, `authService.ts`, `adminService.ts`, `pdfReportService.ts`, `notificationService.ts`.
- **Routes:** `authRoutes.ts`, `packageRoutes.ts`, `rfiRoutes.ts`, `layerRoutes.ts`, `userRoutes.ts`, `attachmentRoutes.ts`, `notificationRoutes.ts`, `eventsRoutes.ts`, `auditRoutes.ts`, `devRoutes.ts`.

---

## 7. Real Engineering Problems Solved During Build & Deployment

1. **Windows `node_modules` overwriting Linux Docker binaries (`ERR_DLOPEN_FAILED`):**
   - *Symptom:* `backend` crashed inside Docker on `seed.ts` with `bcrypt_lib.node: Exec format error`.
   - *Cause:* Missing `.dockerignore` caused `COPY . .` to copy Windows-compiled `node_modules` over the Linux Alpine `node_modules` built during `RUN npm install`.
   - *Fix:* Added `backend/.dockerignore` and `frontend/.dockerignore` excluding `node_modules`, `dist`, `coverage`, and `.git`.
2. **`postgres:16-alpine` `exec format error` on Windows Docker Desktop:**
   - *Symptom:* `db` container exited with code `255` (`exec /usr/local/bin/docker-entrypoint.sh: exec format error`).
   - *Fix:* Switched `db` image in `docker-compose.yml` to `postgres:16`.
3. **Vercel `500 FUNCTION_INVOCATION_FAILED` on static React SPA:**
   - *Symptom:* Deployed Vercel URL returned `500 FUNCTION_INVOCATION_FAILED`.
   - *Cause:* Vercel auto-detected `frontend/Dockerfile` (`Framework Preset: Container`) instead of Vite, and a broad `/(.*)` rewrite looped on `/index.html`.
   - *Fix:* Switched Vercel preset to `Vite` (`Root Directory: frontend`) and updated `frontend/vercel.json` to exclude `assets/` and `index.html`.
4. **Production CORS mismatch (`https://rodic-ten.vercel.app/` vs `https://rodic-ten.vercel.app`):**
   - *Symptom:* Login preflight failed with `Access-Control-Allow-Origin` mismatch due to a trailing slash in `CORS_ORIGIN`.
   - *Fix:* Updated `backend/src/app.ts` to strip trailing slashes and support comma-separated origins.
5. **Render PostgreSQL SSL & Docker Startup:**
   - *Symptom:* `/api/v1/health` returned `500` on Render; nested quotes in Render's Docker Command field failed.
   - *Fix:* Added automatic SSL detection in `backend/src/db/pool.ts` for `render.com` / `sslmode=require` URLs, and moved `npm run migrate:up && npm run seed && npx tsx src/server.ts` into `backend/Dockerfile`'s default `CMD`.

---

## 8. Detailed Engineering Q&A (For Interviews & Panel Reviews)

### Q1: Why did you use raw SQL (`pg`) instead of Prisma or TypeORM?
ORMs do not natively model PostgreSQL `int4range` GiST exclusion constraints (`EXCLUDE USING gist`), `DISTINCT ON (r.rfi_no)`, or transaction-scoped advisory locks (`pg_advisory_xact_lock`). Using `pg` with parameterized SQL in `repositories/` keeps queries explicit, type-safe via TypeScript interfaces, and lets PostgreSQL enforce non-overlap invariants at the storage level.

### Q2: How do you prevent two engineers from approving the same RFI simultaneously?
Every RFI has an integer `version` column. When an engineer clicks Approve, Reject, or Partly Approve, the frontend sends the `version` it loaded. The backend runs `UPDATE rfis SET ..., version = version + 1 WHERE id = $1 AND version = $2`. The first engineer's transaction succeeds (`rowCount === 1`); the second gets `rowCount === 0`, which triggers `409 CONCURRENT_MODIFICATION` telling them who acted and when in IST. Meanwhile, SSE broadcasts `rfi_changed` so connected UIs refresh automatically.

### Q3: How do you handle touching stretches like `10+000–10+500` and `10+500–10+700`?
All intervals are half-open `[start_m, end_m)` in integer metres (`int4range(start_m, end_m)` in PostgreSQL, which defaults to `[)`). Therefore `[10000, 10500) && [10500, 10700)` evaluates to `false` (no overlap), while `[10000, 10500) && [10499, 10700)` evaluates to `true` and is rejected with `409 OVERLAP`.

### Q4: What happens if two contractors submit overlapping RFIs at the exact same millisecond?
`submitRfi()` acquires `pg_advisory_xact_lock(package_id, layer_id)` at the start of the transaction, serializing submissions on the same package and layer. As a second line of defense, `rfis_no_open_overlap` rejects any overlapping `SUBMITTED`/`SCHEDULED`/`INSPECTED` row with SQLSTATE `23P01`, which the service maps to `409 OVERLAP`.

### Q5: How does Partial Approval work without losing track of the rejected portion?
If an RFI covers `[10000, 10500)` and the engineer approves `[10000, 10300)`:
1. `[10000, 10300)` is inserted into `approved_stretches`.
2. The parent RFI is marked `PARTLY_APPROVED`.
3. `subtractIntervals({ startM: 10000, endM: 10500 }, [{ startM: 10000, endM: 10300 }])` returns `[{ startM: 10300, endM: 10500 }]` (or 2 intervals if the approved piece was in the middle).
4. Each remainder becomes a new `DRAFT` RFI with the same `rfi_no`, incremented `revision`, and `parent_rfi_id` pointing to the parent.

### Q6: How does the "As on" past date feature (`?asOn=YYYY-MM-DD`) reconstruct history?
`approved_stretches` records `approved_at`, so `kmDone` and `plan-vs-actual` filter by `approved_at <= endOfDayIST(asOn)`. For the StripView, `getPackageStrip` reconstructs each RFI's status as of `asOn` using its monotonic lifecycle timestamps (`decided_at`, `inspected_at`, `scheduled_at`, `submitted_at`, `created_at`).

### Q7: How does Variant A (Curing Time) work and how is it tested deterministically?
`curing_times` stores required curing hours per layer (`GSB: 24h`, `WMM: 24h`, `DBM: 72h`). On `submit`, after verifying full lower-layer approval, `findUncuredStretches()` checks every overlapping lower-layer `approved_stretches.approved_at + hours` against `clock.now()`. Because all time-sensitive logic reads from `backend/src/config/clock.ts`, both Vitest integration tests and the Admin **Dev Clock** (`POST /api/v1/dev/clock`) can shift time forward deterministically without `sleep()`.

### Q8: How is "Days Behind" calculated on the Dashboard?
In `backend/src/domain/planMath.ts`, monthly `planned_km` targets are linearly interpolated within each month to produce a daily cumulative plan curve. If `actualTodayKm >= plannedTodayKm`, `daysBehind = 0`. Otherwise, we find the earliest date `D` where the interpolated plan reached `actualTodayKm`, and return `floor((today - D) / 1 day)`.

### Q9: How does real-time updating (SSE) work with authentication?
Browser `EventSource` cannot send custom `Authorization` headers, so `/api/v1/events` accepts the JWT via `?token=` (or `Authorization` header), verifies it with `jwt.verify`, and subscribes to `eventBus`. Whenever an RFI transaction commits, `emitRfiChanged` pushes an `rfi_changed` event, and `Layout.tsx` invalidates the relevant TanStack Query keys (`rfis`, `rfi/:id`, `queue-rfis`, `progress`, `strip`, `notifications`).

### Q10: How are uploaded attachments secured and processed?
`POST /api/v1/rfis/:id/attachments` validates MIME type (`JPEG`, `PNG`, `WebP`, `PDF`) and size (10 MB max) with `multer`, checks `assertPackageAccess(req.user, rfi.package_id)`, resizes images to WebP (`1920px` max + `400×300` thumbnail) via `sharp`, and stores metadata in `attachments`. `GET /api/v1/attachments/:attId/file` re-checks `assertPackageAccess` before streaming from disk.

### Q11: How is the system tested?
- **25 Unit Tests (`tests/unit/`):** Pure domain math (chainage, state machine, strip slicing, plan interpolation, curing).
- **15 Integration Tests (`tests/integration/`):** Supertest against isolated `rfi_test` PostgreSQL DB covering the full panel scenario, overlap/touching rules, 409 optimistic locking, audit immutability, stuck/overdue clock checks, CSV plans, curing, `?asOn=`, Excel/PDF/PNG/OpenAPI, and Dev Clock/Reset.
- **3 Playwright E2E Tests (`e2e/tests/rfi.spec.ts`):** Real Chromium tests for the panel scenario, 2-browser concurrent approval (`409` modal), and Variant A curing with the Dev Clock.
