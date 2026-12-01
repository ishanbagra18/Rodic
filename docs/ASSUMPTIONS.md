# Assumptions

1. **Assigned Variant:** Variant A (Curing time) is implemented.
2. **Half-open chainage intervals:** All chainage ranges `[start_m, end_m)` are stored as integer metres and treated as half-open, so `10+000–10+500` and `10+500–10+700` touch without overlapping.
3. **Embankment prerequisite:** Embankment is the lowest layer (`seq = 1`, or minimum `seq` in `layers`) and has no prerequisite layer below it.
4. **Draft overlaps:** Multiple `DRAFT` RFIs may overlap each other or existing stretches; overlap and layer-prerequisite rules are enforced on `submit`, backed by PostgreSQL exclusion constraints on open (`SUBMITTED`, `SCHEDULED`, `INSPECTED`) RFIs and `approved_stretches`.
5. **Partial approval:** An engineer approves one contiguous sub-range strictly inside the RFI range. The remaining one or two rejected pieces become new `DRAFT` revision rows (`/R1`, `/R2`, ...) with the same `rfi_no` and `parent_rfi_id` set.
6. **Next layer started (for stuck stretches):** A stretch of layer `L+1` is considered started if layer `L+1` has any RFI in a non-`DRAFT` status (`SUBMITTED`, `SCHEDULED`, `INSPECTED`, `APPROVED`, `REJECTED`, `PARTLY_APPROVED`).
7. **Days behind calculation:** If today's actual cumulative km >= today's planned cumulative km (linearly interpolated within the current month), days behind = 0. Otherwise, we find the earliest date `D` on which the linearly interpolated cumulative plan reached today's actual km, and `days_behind = floor((today - D) / 1 day)`.
8. **Timezone:** All timestamps are stored as `timestamptz` (UTC in Postgres) and formatted in `Asia/Kolkata` (IST) in API messages and the UI.
9. **As-on date (`?asOn=YYYY-MM-DD`):** Treated as end-of-day IST (`23:59:59.999+05:30`). Strip-view RFI statuses as of a past date are reconstructed from the RFI's monotonic lifecycle timestamps (`submitted_at`, `scheduled_at`, `inspected_at`, `decided_at`).
10. **Dev clock (`DEV_CLOCK=true`):** Enabled by default in local Docker Compose development/demo environments and disabled in production (`render.yaml`). Shifts an in-memory offset on the server clock service.
11. **Attachments:** Uploaded images (JPEG, PNG, WebP) are normalized to WebP (`max width 1920px`) with a `400×300` thumbnail using `sharp`; PDFs are stored verbatim. Files are persisted on a Docker volume (`uploads_data`) and served only after `assertPackageAccess`.
12. **Live updates (SSE):** Browser `EventSource` cannot send custom `Authorization` headers, so `/api/v1/events` accepts a JWT via `?token=` query parameter (or `Authorization` header) and broadcasts `rfi_changed` events to trigger TanStack Query invalidation.
13. **Weekly PDF report:** Generated server-side with `pdfkit` (including vector strip diagram, weekly delta, plan-vs-actual, stuck/overdue items, and page numbers) so no headless Chromium dependency is required in the API container.
14. **PostgreSQL Docker image:** Uses `postgres:16` in `docker-compose.yml` for broad host compatibility.
