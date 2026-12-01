# RFI Workflow & Layer-wise Progress Monitoring

A production-quality full-stack system for managing road-construction **Requests for Inspection (RFIs)** across sequential pavement layers (**Embankment → Subgrade → GSB → WMM → DBM → BC**). Approved RFIs are the single source of truth for progress, enforced by pure chainage interval math, server-side state machines, optimistic locking, PostgreSQL exclusion constraints, and **Variant A (Curing Time)** checks.

---

## 1. How to Run

### One-command start
```bash
docker compose up --build
```
This starts PostgreSQL 16 (creating both `rfi_dev` and `rfi_test`), runs SQL migrations and idempotent seed data, and launches:
- **Web App:** http://localhost:5173
- **API:** http://localhost:4000/api/v1 (health: http://localhost:4000/api/v1/health)
- **API Docs (Swagger UI):** http://localhost:4000/api/docs

### Seeded Accounts (password: `password123`)
| Role | Email | Scope |
|---|---|---|
| Contractor (ABC Infra) | `contractor@abc.com` | PKG1 |
| Contractor (XYZ Roads) | `contractor@xyz.com` | PKG2 |
| Engineer 1 | `eng1@demo.com` | PKG1 |
| Engineer 2 | `eng2@demo.com` | PKG1 |
| Engineer 3 | `eng3@demo.com` | PKG2 |
| Project Manager | `pm@demo.com` | All packages |
| Admin | `admin@demo.com` | Full admin |

In dev mode, the login page includes quick-login buttons for all seeded roles.

---

## 2. How to Run Tests

Run unit + integration tests against the isolated `rfi_test` PostgreSQL database:
```bash
docker compose run --rm backend npm test
```
Run unit tests only (no DB required):
```bash
cd backend && npm run test:unit
```
Run Playwright end-to-end tests:
```bash
docker compose run --rm e2e
```
Reset demo data to initial panel state:
```bash
docker compose exec backend npm run seed:reset
```

---

## 3. Architecture

```mermaid
flowchart LR
  UI["React 18 + Vite + Tailwind\n(Strip SVG, Recharts, TanStack Query)"] -->|REST JSON + JWT| API["Express + TypeScript\n(Routes -> Controllers -> Services -> Repos)"]
  API -->|Pure Domain Logic| DOM["domain/\nchainage.ts, rfiStateMachine.ts,\nstrip.ts, planMath.ts, curing.ts"]
  API -->|pg + Raw SQL Transactions| DB[("PostgreSQL 16 + btree_gist\nExclusion Constraints & Immutable Audit")]
```

### Folder Structure
```
.
├── backend/
│   ├── migrations/          # Plain SQL migrations (001_initial_schema.sql, 002_curing_times.sql)
│   ├── src/
│   │   ├── config/          # env, logger, injectable clock (IST formatting)
│   │   ├── controllers/     # Zod request validation & HTTP responses
│   │   ├── db/              # pg Pool, transaction helper, idempotent seed.ts
│   │   ├── domain/          # Pure, DB-free logic (chainage, state machine, strip, planMath, curing)
│   │   ├── middleware/      # JWT auth, role checks, central error handler
│   │   ├── repositories/    # Parameterized SQL queries
│   │   ├── routes/          # Express routers
│   │   └── services/        # Transactional business rules & row-level access control
│   └── tests/               # Unit tests & Supertest integration tests
├── frontend/
│   └── src/
│       ├── components/      # Layout, StatusBadge, MiniStrip, SVG StripView
│       ├── lib/             # API client, Auth context, chainage & IST formatters
│       └── pages/           # Login, RFI List, New RFI, RFI Detail, Dashboard, Plans, Admin
├── docs/
│   └── ASSUMPTIONS.md
└── docker-compose.yml
```

---

## 4. Data Model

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
  packages ||--o{ monthly_plans : plans
  layers ||--o{ monthly_plans : plans
```

### Core Design Choices
- **Integer-metre chainage:** `12+300` is stored as `12300` (`INT`). No floating-point rounding errors.
- **Half-open intervals `[start_m, end_m)`:** `10+000–10+500` and `10+500–10+700` touch at `10500` without overlapping (`int4range(start_m, end_m)`).
- **`approved_stretches` as single source of truth:** Both the layer prerequisite check and all progress metrics (km done, strip view, charts, stuck stretches) read from `approved_stretches`.
- **PostgreSQL exclusion constraints:**
  - `approved_stretches_no_overlap`: `EXCLUDE USING gist (package_id WITH =, layer_id WITH =, int4range(start_m, end_m) WITH &&)`
  - `rfis_no_open_overlap`: same exclusion constraint on `rfis` `WHERE (status IN ('SUBMITTED', 'SCHEDULED', 'INSPECTED'))`
- **Immutable `audit_log`:** A `BEFORE UPDATE OR DELETE` trigger raises an exception and `UPDATE, DELETE` are revoked from `PUBLIC`.

---

## 5. Key Algorithms

- **Layer Rule (`submit`):** `missing = subtractIntervals(rfiRange, mergeIntervals(approved_stretches of prevLayer))`. If non-empty, returns `422 LAYER_NOT_APPROVED` listing each missing stretch (e.g. `"GSB not approved on 10+500 to 10+700"`).
- **Partial Approval:** Approves `[approvedStartM, approvedEndM)` into `approved_stretches`, sets parent RFI to `PARTLY_APPROVED`, and uses `subtractIntervals` to generate 1 or 2 `DRAFT` revision rows (`/R1`, `/R2`) for the rejected remainder(s).
- **km Done:** `totalLength(approved_stretches) / 1000` formatted to 3 decimals.
- **Strip View:** Merges and slices `[0, 20000)` with precedence `APPROVED > UNDER_INSPECTION > REJECTED > NOT_STARTED`.
- **Days Behind:** Linearly interpolates monthly plans; if `actualToday >= plannedToday`, returns `0`; otherwise `floor((today - D) / 1 day)` where `D` is the earliest date the interpolated plan reached `actualToday`.
- **Stuck Stretches:** Approved stretches older than 30 days (via injectable `clock`) minus non-`DRAFT` RFIs on the next layer; plus `SUBMITTED`/`SCHEDULED` RFIs waiting > 48 hours.

---

## 6. Concurrency Strategy

1. **Advisory locks on submit:** `pg_advisory_xact_lock(package_id, layer_id)` serializes concurrent submissions on the same package and layer.
2. **Optimistic locking on RFI mutations:** Every mutation requires `version` and executes `UPDATE rfis SET ..., version = version + 1 WHERE id = $1 AND version = $2`. Zero affected rows returns `409 CONCURRENT_MODIFICATION` with who acted and when in IST.
3. **Database exclusion constraints:** `23P01` violations are caught and mapped to `409 OVERLAP`.

---

## 7. Why This Stack

- **PostgreSQL 16 + `btree_gist` + raw SQL (`pg`):** ORMs do not natively express `int4range` GiST exclusion constraints or advisory locks cleanly; Postgres enforces no-overlap invariants at the storage level.
- **TypeScript (`strict`) + Express + Zod:** End-to-end type safety, clean `routes → controllers → services → repositories` layering, and pure unit-testable `domain/` functions.
- **React 18 + TanStack Query + Tailwind + Recharts:** Responsive UI for laptop/tablet with automatic cache invalidation, custom SVG strip view, and interactive charts.

---

## 8. Assigned Variant: A — Curing Time

- **Schema:** `curing_times(layer_id PRIMARY KEY, hours INT)` (seeded with `GSB: 24h`, `WMM: 24h`, `DBM: 72h`).
- **Rule:** On `submit`, after verifying the lower layer is approved over the full stretch, `findUncuredStretches()` checks every overlapping lower-layer `approved_stretches.approved_at + hours` against `clock.now()`.
- **Refusal:** If any sub-stretch has not cured, `submit` returns `422 CURING_TIME_NOT_ELAPSED` naming the stretch and exact eligibility timestamp in IST (e.g. `"GSB on 10+000 to 10+300 cures at 03 Dec 14:00 IST"`).
- **Admin UI:** Admins can configure curing hours per layer in the **Admin** screen (`PUT /api/v1/layers/curing-times`).

See [docs/ASSUMPTIONS.md](./docs/ASSUMPTIONS.md) for all design assumptions.

---

## 9. Demo Script (Panel Live Scenario)

1. **Login as Contractor (`contractor@abc.com`)** using the quick-login button.
2. Go to **New RFI**, select `PKG1`, layer `WMM`, `10+000` to `11+000`, enter a description, and click **Save & Submit**.
   - **Result:** Refused with **"GSB not approved on 10+500 to 10+700"** and a mini strip highlighting `10+500 – 10+700` in red.
3. Create & submit a **WMM** RFI on `PKG1` for `10+000` to `10+500`.
4. **Sign out → Login as Engineer 1 (`eng1@demo.com`)**, open the RFI from the Inspection Queue:
   - Click **Schedule Inspection** → **Record Inspection** → **Partly Approve** (`10+000` to `10+300`, reason: `"Re-grade 10+300 to 10+500"`).
   - **Result:** Status becomes `PARTLY_APPROVED`, and `/R1` is created in `DRAFT` for `10+300 – 10+500`.
5. Open **Progress Dashboard** → `PKG1`:
   - **WMM km done** displays **`0.300 km`**.
   - Strip view shows green on `10+000 – 10+300` and red on `10+300 – 10+500`.
6. **Concurrency demo:** Open an `INSPECTED` RFI in two browser tabs (logged in as `eng1@demo.com` and `eng2@demo.com`) and click **Approve Full (A)** simultaneously.
   - **Result:** One succeeds (`200`), and live SSE updates refresh the second browser; if both clicked before refresh, the second sees a `409` modal: *"Already approved by Eng. R. Sharma at ... IST"* with a **Refresh RFI** button.
7. **Variant A Curing Time & Dev Clock:** Approve `GSB` on `11+000`–`11+500`, then try submitting `WMM` immediately → refused with *"cures at … IST"*. In **Admin → Dev Clock**, click **+24h** (or **+48h**) — a *"Simulated time"* banner appears across the app — then resubmit `WMM` successfully.
8. **Exports & Reports:** On **Progress Dashboard**, pick an **As on** date, click **Export PNG** (2× strip image) or **Download Weekly Report** (PDF); on **RFI Register**, click **Export Excel** (`.xlsx`).

---

## 10. Extra Features & Deployment

- **As-on Date (`?asOn=YYYY-MM-DD`):** Historical snapshot of km done, strip view, and plan-vs-actual.
- **Weekly Progress PDF (`GET /api/v1/packages/:id/reports/weekly`):** Vector strip diagram, weekly delta, plan-vs-actual, stuck/overdue items, and weekly decisions.
- **PNG & Excel Exports:** 2× PNG strip export and filtered `.xlsx` RFI register.
- **Attachments (`sharp` + Docker volume):** Photo/PDF uploads on RFIs with thumbnail generation and lightbox viewer.
- **Notifications & Live SSE:** In-app bell notifications and automatic TanStack Query refresh via `/api/v1/events`.
- **Admin Audit Viewer & OpenAPI:** Filterable audit log with CSV export and Swagger UI at `/api/docs`.
- **Hosted Demo (`render.yaml`):** Blueprint for deploying Postgres 16, Node backend, and static React frontend on Render (`DEV_CLOCK=false` in production).

