# Proposal

## Why

D8 (Huy, 2026-12-05, `staffhub-docs/CLAUDE.md`) supersedes the "staff see no assignments until
published" part of P2a: staff see their own assignments as soon as the manager makes them, draft
days included (the frontend greys them "Nháp – có thể thay đổi", B23). Today a staff `PATCH`/`DELETE`
on a registration that already led to an assignment desyncs or unlinks it (`onDelete: SetNull`).
Separately, partial registration is always allowed (P2b-FE Q3), so the branch flag
`allowCustomAvailabilityTime` is dead weight; P2b-FE (#51, merged) already removed it from the
settings form. Backlog B20 + B22, one PR.

## What Changes

- **B22 — draft visibility**: the seeded Employee `read:assignments` condition becomes
  `{ employeeId: "$self" }` (no `publishedAt` filter); `AvailabilityService` stops masking
  `ASSIGNED` as `REGISTERED`. Re-seed needed.
- **B22 — registration lock**: `PATCH`/`DELETE /availability/:id` on the caller's own registration
  → `409` with `details.code: "ALREADY_ASSIGNED"` ("Bạn đã được xếp ca này, liên hệ quản lý để đổi")
  when the employee has an assignment on that khung (published or draft).
- **B22 — back to whole khung**: `PATCH /availability/:id` accepts `startTime: null, endTime: null`
  to clear a custom window; one `null` and one value → `400`.
- **Consequence of B22**: deleting an assignment sets its linked registration back to `REGISTERED`
  (today it stays `ASSIGNED`; once unmasked, staff would see "đã xếp" for a removed shift).
- **B20 — BREAKING (API)**: `BranchScheduleConfig.allowCustomAvailabilityTime` is dropped (column,
  DTOs, response, mapper, seed, tests). Sending it → `400` (`forbidNonWhitelisted`); the frontend no
  longer sends it (#51).

## Capabilities

### New Capabilities
- none

### Modified Capabilities
- `weekly-schedule-lifecycle`: Employee assignment visibility (draft included), availability
  masking removed, registration lock, clearing a window, unassign resets the registration.
- `branch-schedule-configs-crud`: the config no longer has `allowCustomAvailabilityTime`.

## Impact

- Code: `src/modules/availability/` (service, update DTO), `src/modules/assignments/` (remove),
  `src/modules/casl/seeded-conditions.ts`, `src/modules/branch-schedule-configs/` (DTOs, response,
  mapper), `src/common/helpers/schedule.helper.ts` (`ALREADY_ASSIGNED`).
- Schema: drop `branch_schedule_configs.allowCustomAvailabilityTime` — migration
  `…_drop_allow_custom_availability_time`.
- Seed: Employee `read:assignments` condition; DEV config no longer sets the flag → **re-seed needed**.
- API (for Pippo via Blaise, B23): draft assignments now returned to their employee; `ALREADY_ASSIGNED`
  409 on availability `PATCH`/`DELETE`; `null`/`null` clears a window; config field removed.
