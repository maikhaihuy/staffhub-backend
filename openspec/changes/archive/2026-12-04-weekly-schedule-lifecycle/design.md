# Design

## Context

See proposal.md (Why) and `staffhub-docs/briefs/P2-weekly-schedule-lifecycle.md` (code check and
Huy's decisions Q1–Q8, 2026-11-29). Relevant current state on `develop` @ `fc119ce`:

- `MasterShiftsService.generateFromTemplate()` creates one day (master shift + sub shifts + tasks)
  inside a `$transaction`, guarded by `assertCanWrite(ability, 'generate', 'master-shifts', { branchId })`.
- Employee reads all scheduling subjects unconditioned; `read:assignments` is `{ employeeId: "$self" }`.
  `masterShiftInclude` / `subShiftInclude` do not embed assignments, so the only Employee read paths
  that expose an assignment are `/assignments` and the `status` of their own `/availability` rows
  (`ASSIGNED` is set by `AssignmentsService.create`).
- `BranchScheduleConfig.availabilityCloseHoursBefore` is stored, never read.
- Shift times are floating wall-clock (UTC components = shop-local time).

Decisions confirmed by Huy (2026-11-29, on top of brief Q1–Q8): D2 permission mapping as below;
assigning into a closed khung/day → `409` (D6); availability `ASSIGNED` masked for staff until
published (D5); staff see no assignments until a week is published after merge (Risks).

## Goals / Non-Goals

**Goals:** one call opens a week; one call publishes it; staff cannot learn a draft roster from the
API; closing cannot silently drop or strand assignments.

**Non-Goals:** enforcing the registration deadline, closed khung and branch membership on
availability writes, and `plannedStartTime/plannedEndTime` (all P2b); TimeLogs at publish (P4);
rule warnings (P3); notifications; weekday templates; branch-scoping Employee schedule reads;
blocking check-in on a draft assignment (Employee cannot discover its id once hidden — follow-up).

## Decisions

### D1 — New `schedules` module, generation shared with `master-shifts`
`src/modules/schedules/` (controller, service, mapper, types, dto) owns `/schedules/weeks…`.
The body of `generateFromTemplate()` is extracted into
`MasterShiftsService.createDayFromTemplate(tx, template, workDate, userId)` (exported service,
already in `MasterShiftsModule.exports`) and used by both the single-day route and week opening,
so week days are byte-for-byte what single-day generation produces. Opening a week runs all
missing days in **one** `$transaction` (atomic, Q4 skip check inside it). A concurrent second open
hits `@@unique([branchId, workDate, title])` → mapped to `409` "Tuần đang được mở, vui lòng thử lại".
_Alternative_: call `generateFromTemplate` seven times — rejected, not atomic and re-reads the
template seven times.

### D2 — Permissions reuse `master-shifts`; one new action
- Open and read a week: `@RequirePermissions({ action: 'generate', subject: 'master-shifts' })` +
  `assertCanWrite(ability, 'generate', 'master-shifts', { branchId })`. The planning view is for
  whoever may build the schedule; `generate` is already Admin + Manager (`$managedBranches`) and not
  Employee. Inside the read, assignments/availabilities are also filtered with `accessibleWhere`
  (defence in depth).
- Publish: new permission `publish` / `master-shifts`; Admin unconditioned, Manager
  `{ branchId: { in: "$managedBranches" } }`; Employee none.
- Close: existing `update` on `master-shifts` / `sub-shifts`, row looked up with `inScope` → 404.
_Alternative_: a new `schedules` subject with its own CRUD grants — rejected, duplicates the
branch-scope wiring and the catalog entry for no extra control.

### D3 — Published state = `MasterShift.publishedAt` (Q1)
A week is the set of the branch's master shifts with `workDate` in `[weekStart, weekStart+6]`.
Publish runs `updateMany({ where: { branchId, workDate in week, publishedAt: null }, data: { publishedAt: now, updatedBy } })`
plus the audit row in one transaction; the audit `after` lists the ids re-read with this call's
exact `publishedAt`, so a concurrent publish never makes two rows claim the same days. Audit: `subject: 'schedule-weeks'`, `action: 'publish'`, `entityId: branchId`
(precedent: `manager-branches` uses the parent id), `after: { weekStart, masterShiftIds, publishedAt }`.
Nothing to publish → no write, no audit, `200`. No master shift in the week → `404`
"Tuần này chưa được mở".

### D4 — Hiding drafts from staff is a seed condition, not service code (Q2)
Employee `read:assignments` becomes
`{ employeeId: '$self', subShift: { is: { masterShift: { is: { publishedAt: { not: null } } } } } }`.
Verified against `@casl/prisma` 1.5.2: `accessibleBy` emits the Prisma filter and the
instance matcher evaluates `not: null` correctly (draft → false, published → true). Every code path
that already uses `accessibleWhere` / `ability.can` for `read:assignments` is covered with no
service change, and Manager/Admin rules are separate rows, so their visibility is unchanged.
`check-in`/`check-out` grants are untouched. Needs a re-seed.
_Alternative_: filter in `AssignmentsService` by role — rejected, the codebase never branches on
role names; scope lives in `RolePermission.condition`.

### D5 — Availability status masking
`AvailabilityService` read/create/update responses map `ASSIGNED` → `REGISTERED` when
`!ability.can('read', subject('assignments', { employeeId, subShift: { masterShift: { branchId, publishedAt } } }))`.
The availability include gains `masterShift.publishedAt`. The same CASL rule as D4 decides, so the
two can't drift. Stored data is unchanged.

### D6 — Closed flags and the 409 guard (Q5)
Two endpoints `PATCH /master-shifts/:id/closed` and `PATCH /sub-shifts/:id/closed`
(`SetClosedDto { isClosed: boolean }`). Closing checks `assignment.count` for the khung (or all
khung of the day) and throws `ConflictException` with the Vietnamese message; count + update run
in one transaction. Reopen is unconditional. Day and khung flags are independent; "effectively
closed" (`subShift.isClosed || masterShift.isClosed`) is a helper in the new `src/common/helpers/schedule.helper.ts`, reused by P2b. Audited as `close`/`reopen`
(before/after row); flipping to the current value is a no-op with no audit row.
`AssignmentsService.create` and a khung-changing `update` call the helper and throw `409`
"Khung đã nghỉ hoặc ngày đóng cửa, không thể phân ca" — otherwise the guard is trivially bypassed
right after closing.

### D7 — Registration deadline and "shop now"
`shopNow()` = `new Date(Date.now() + 7 h)`, read through UTC getters — Asia/Ho_Chi_Minh has no DST,
and this keeps the floating convention (comparison against floating times stays apples to apples).
`registrationDeadline = weekStart(UTC midnight) − (availabilityCloseHoursBefore ?? 24) h`;
`registrationClosed = shopNow() >= registrationDeadline`. Both live in `schedule.helper.ts`; P2b
enforces with the same functions. The constant offset is named (`SHOP_UTC_OFFSET_MINUTES = 420`).

### D8 — Week payload
```
{ branchId, weekStart, weekEnd, registrationDeadline, registrationClosed,
  days: [{ id, workDate, title, startTime, endTime, note, publishedAt, isClosed,
    subShifts: [{ id, title, type, startTime, endTime, requiredHeadcount, maxAssignments, isClosed, note,
      assignments:    [{ id, employeeId, employeeName, availabilityId, status, note }],
      availabilities: [{ id, employeeId, employeeName, startTime, endTime, status, note }] }] }] }
```
One Prisma query (`masterShift.findMany` with nested include, `orderBy workDate, startTime`);
lists inside a khung sorted by `employeeName` in the mapper (`localeCompare('vi')`). P2b adds
`plannedStartTime/plannedEndTime` to the assignment entries.

### D9 — Validation and messages
`weekStart` validated by a small pipe/helper: `YYYY-MM-DD`, real date, `getUTCDay() === 1`,
otherwise `400` "weekStart phải là thứ Hai (YYYY-MM-DD)". `branchId` query param required
(`ParseIntPipe`). New business-rule errors (Monday, template choice, week not opened, closed khung,
concurrent open) are in Vietnamese because the UI shows them; existing generic 404s stay English.
Template resolution: explicit id → must exist (404) and belong to the branch (400); omitted →
`ACTIVE` templates of the branch: 0 → 400 "Chi nhánh chưa có mẫu ca đang hoạt động", >1 → 400
"Chi nhánh có nhiều mẫu ca, hãy chọn masterShiftTemplateId".

### D10 — DTO surface
`MasterShiftResponseDto` + `publishedAt`, `isClosed`; `SubShiftResponseDto` + `isClosed`, and its
`masterShift` ref + `isClosed`, `publishedAt` (so a client can tell "effectively closed" / draft
from one sub shift). Create /
update DTOs unchanged, so the global `forbidNonWhitelisted` pipe rejects the new fields. The
nested `subShifts` array in master shift responses is the raw Prisma row and gains `isClosed`
automatically.

## Risks / Trade-offs

- [After merge every existing and single-day-generated shift is a draft (Q8, no backfill), so staff
  see no assignments until someone publishes; the FE publish button comes with P2/P3-FE] →
  PR "How to test" shows publishing via Swagger; Huy merges FE soon after, prod has test data only.
- [Re-seed forgotten → Employees keep seeing draft assignments (old condition)] → PR body says
  "re-seed needed"; seed upsert replaces role grants wholesale.
- [Fixed +07:00 offset] → correct for Vietnam (no DST); isolated in one constant.
- [Publish is not tied to the registration deadline] → by design (Q6, manager's call).
- [Employee could still check in to a draft assignment by guessing its id, and sees their own
  draft assignment embedded in `GET /leave-requests` if a manager files leave against a draft day]
  → no UI path to either; follow-up note for BA (draft-visibility hardening).
- [Close vs assign race: `setClosed` counts then updates and `AssignmentsService.create` checks
  the flag outside its transaction, so a close and an assign landing at the same moment could both
  succeed] → accepted for a two-branch shop (same trade-off as concurrent open); a row lock
  (`FOR UPDATE` / `FOR SHARE`) is the fix if it ever shows up.

## Migration Plan

One additive migration `add_weekly_schedule_lifecycle`: `master_shifts.publishedAt TIMESTAMP(3) NULL`,
`master_shifts.isClosed BOOLEAN NOT NULL DEFAULT false`, `sub_shifts.isClosed BOOLEAN NOT NULL DEFAULT false`.
Hand-written if the Prisma schema engine is unavailable in the sandbox; Huy runs `pnpm db:deploy`,
`prisma migrate diff` (expect no difference) and `pnpm db:seed`. Rollback: drop the three columns
and re-seed from the previous commit.
