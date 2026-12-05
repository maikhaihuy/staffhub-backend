# Design

## Context

Backlog B20 + B22 (`staffhub-docs/backlog.md`), decision D8 (Huy, 2026-12-05). P2b-FE (#51) is
merged, so the frontend no longer sends `allowCustomAvailabilityTime`. Code check on
`origin/develop` @ `e733556`:
- `allowCustomAvailabilityTime` is only stored/returned by the config CRUD and set by the DEV seed;
  no scheduling code reads it.
- Employee draft hiding = the seeded condition `EMPLOYEE_PUBLISHED_ASSIGNMENTS_CONDITION`
  (`src/modules/casl/seeded-conditions.ts`) + `AvailabilityService.present()`.
- `AssignmentsService.create` flips the linked registration to `ASSIGNED`; `remove` never flips it
  back (the stored status stays `ASSIGNED`, so far hidden by the mask for drafts only).

## Decisions

### D1 — Visibility is the seeded condition only
Employee `read:assignments` = `{ employeeId: '$self' }`; the shared constant is renamed
`EMPLOYEE_OWN_ASSIGNMENTS_CONDITION` and keeps being imported by `prisma/seed.ts` and the CASL test.
The seed replaces a role's grants on every run (`rolePermissions.deleteMany` + `create`), so a re-seed
applies it. `present()` is deleted; responses carry the stored status. Draft-ness stays visible via
`masterShift.publishedAt`. Check-in on a draft assignment (left over from B18) is not decided here
(B5).

### D2 — Lock = "has an assignment on that khung", for the caller's own row
`ALREADY_ASSIGNED` when `assignment.findUnique({ employeeId_subShiftId })` exists for the
registration's employee and khung — not only when `availability.assignment` is linked and not by
`status`: a manager may assign directly without linking, and `status` can be stale (D4). Also
locked while any assignment is still linked to the registration (`availabilityId`), so moving an
assignment to another khung can't leave an editable `ASSIGNED` row whose withdrawal would null
the link (code review). Check-then-write is not transactional: a manager assigning in the same
instant can still race an employee edit — accepted residual risk (the manager sees the result). Applies to
`update` (only the owner can update) and to `remove` when the row is the caller's own; an Admin
deleting someone else's row keeps today's behaviour (the assignment is unlinked; P3 would then
report `NOT_REGISTERED`). Order: not found → ownership/permission → `ALREADY_ASSIGNED` → closed →
deadline. Constant next to the other registration errors in `schedule.helper.ts`.

### D3 — `null`/`null` clears the window
`UpdateAvailabilityDto.startTime/endTime` become `string | null` (`@IsOptional()` already lets
`null` through; `@ValidateIf(v !== null)` for `@IsDateString`). Resolution: both `undefined` →
unchanged; both `null` → clear; both strings → validate as today; any other mix → `400` "Both
startTime and endTime are required…".

### D4 — Unassign resets the registration
`AssignmentsService.remove` deletes and, when `existing.availabilityId` is set, updates that
registration to `REGISTERED` in one `$transaction`, mirroring `create` (which flips it to `ASSIGNED`
inside its transaction). Both flips are audited on `availability` (`update`, before/after), and the
assignment's own create/delete audit row moves inside the same transaction (`record(…, tx)`, CLAUDE.md
audit convention — code review). Moving an assignment to another khung keeps its link as today
(out of scope).

### D5 — Drop the column
`ALTER TABLE "branch_schedule_configs" DROP COLUMN "allowCustomAvailabilityTime"` via
`pnpm db:dev --name drop_allow_custom_availability_time`. Removed from create/update DTOs (so
`forbidNonWhitelisted` → 400), response DTO, mapper, seed, unit/e2e tests, the main spec.

## Risks / Trade-offs

- **BREAKING** for any client still sending the field → 400. The only client (frontend) dropped it in
  #51; deploy backend after #51 is live (it is on `develop`).
- Staff now see draft rosters of their own shifts; the frontend label (B23) follows this PR. Until
  B23 ships, drafts look like normal shifts on `/my-calendars` — acceptable short window; release
  together if Dom prefers.
- Existing rows already stale (`ASSIGNED` with no assignment) are not backfilled; they unlock
  (D2 checks the assignment) and show `ASSIGNED` until touched. Optional one-off SQL in the PR.

## Migration Plan

Deploy: `pnpm db:deploy` (drops one column, no data needed), then re-seed (Employee condition).
Rollback: revert the PR and add the column back
(`ALTER TABLE "branch_schedule_configs" ADD COLUMN "allowCustomAvailabilityTime" BOOLEAN NOT NULL DEFAULT false`,
values are lost but were unused), then re-seed to restore the published-only condition.

## API changes (for Pippo via Blaise — B23)

- `GET /assignments` (Employee): own draft assignments now included; use `masterShift.publishedAt`
  to grey them.
- `/availability` responses: real `status` (no more masking).
- `PATCH`/`DELETE /availability/:id`: new `409 details.code: ALREADY_ASSIGNED`.
- `PATCH /availability/:id`: `{ startTime: null, endTime: null }` clears the window.
- `BranchScheduleConfig`: `allowCustomAvailabilityTime` removed (400 if sent).
