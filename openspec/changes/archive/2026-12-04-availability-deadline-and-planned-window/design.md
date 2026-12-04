# Design

## Context

See proposal.md (Why). P2a left what this change reuses: `isEffectivelyClosed()`,
`registrationDeadline()` / `isRegistrationClosed()` and `shopNow()` in
`src/common/helpers/schedule.helper.ts`, and the week payload's `registrationDeadline`.
`AvailabilityService.create/update` are already self-only for **every** role (the body's
`employeeId`, or the row's, must be the caller's employee), while `remove` goes through
`ability.can('delete', …)`: Employee `$self`, Admin unconditioned, Manager has no write grant on
`availability`. `AuthenticatedUserDto.branches` is re-read from `EmployeeBranch` on every request
by `JwtAccessStrategy.validate()`.

## Goals / Non-Goals

**Goals:** the rules in `specs/weekly-schedule-lifecycle/spec.md`; one place that computes a
khung's deadline so the week payload and the write path can't disagree.

**Non-Goals:**
- Manager registering on behalf of staff (backlog B16). Manager stays read-only on `availability`.
- `availabilityOpenDaysBefore` and `allowCustomAvailabilityTime` stay unread (opening = the manager
  opens the week; custom windows stay allowed for everyone, as today).
- Blocking withdrawal of an `ASSIGNED` registration before the deadline: on a draft day the
  employee can't see it is assigned (P2a masking), so rejecting would leak the draft. The
  assignment stays; its `availabilityId` becomes null (existing `onDelete: SetNull`).
- Rule warnings (P3), TimeLogs from planned times (P4).

## Decisions

**D1 — Who the deadline binds.** Create/update: always (they are self-only, so the caller is
acting as staff, Admin included). Delete: only when the row belongs to the caller's own employee;
Admin removing someone else's row is a cleanup action and is not blocked. The assignment endpoints
never read the deadline. *Alternative:* skip the rules for Admin entirely: rejected; an Admin who is
also an employee registering for themselves is staff for that request, and checking roles by name
in a service is what CASL is meant to avoid.

**D2 — Which week a khung belongs to.** The Monday of `masterShift.workDate`
(`weekStartOf(workDate)`, new in `schedule.helper.ts`, UTC getters only), with the branch's
`BranchScheduleConfig.availabilityCloseHoursBefore`. Not per-khung start time (Q3).

**D3 — Order of checks and status codes.** create: self (403) → khung exists (404) → branch
membership (403 `BRANCH_NOT_MEMBER`) → closed (409 `SHIFT_CLOSED`) → deadline (409
`REGISTRATION_CLOSED`) → custom window (400). update: row exists (404) → owner (403) → closed →
deadline → window. delete: row + ability (404) → deadline when own row. 409 matches P2a's
"assign into closed khung"; the request is valid, the schedule's state forbids it. Membership is
403 as the brief asks. Each error carries `details.code` (the same mechanism as
`PASSWORD_CHANGE_REQUIRED`) so the UI doesn't parse Vietnamese text; messages:
- `REGISTRATION_CLOSED`: "Đã hết hạn đăng ký ca của tuần này"
- `SHIFT_CLOSED`: "Khung đã nghỉ hoặc ngày đóng cửa, không thể đăng ký"
- `BRANCH_NOT_MEMBER`: "Bạn chỉ có thể đăng ký ca ở chi nhánh mình làm việc"

**D4 — `status` leaves the availability DTOs** (Huy, 2026-12-04). Removing the field (not
ignoring it) makes the global `forbidNonWhitelisted` pipe answer `400`, so a client that relied on
it learns immediately. `CANCELLED` has no API path any more; withdrawing is `DELETE`. The enum value
stays for existing rows.

**D5 — Planned window storage and validation.** Two nullable `DateTime` columns on `Assignment`,
same floating wall-clock convention as `SubShift.startTime/endTime` (compare `Date` values only, no
local-time getters). DTO fields are `@IsOptional() @IsDateString() @Matches(/Z$/)` (an offset such as
`+07:00` would store a shifted instant; no offset would parse in server-local time) and accept `null`
(`@ValidateIf(v !== null)`) so `PATCH` can clear. The service resolves the final pair, then checks
both-or-neither, start < end, inside the target khung (400, Vietnamese). It is a separate small
function, not shared with `AvailabilityService.validateCustomWindow`: that one keeps its existing
English messages so P0 tests and the current UI are untouched.

**D6 — Resolving the pair on write.**
- One key without the other (even a lone `null`) → 400 before anything else.
- create: body pair if present (validated); else the availability's window if it still fits the
  khung (a khung narrowed after registering drops it → whole khung, no 400); else null/null.
- update: body pair if present (null/null clears; validated against the final khung); else if
  `subShiftId` changes, null/null; else the stored pair unchanged and **not** re-validated —
  `PATCH /sub-shifts/:id` may narrow a staffed khung, and that must not block unrelated edits
  (code-review finding, see review.md).
Copying from the availability happens only on create, not when a later `PATCH` sets `availabilityId`.

**D7 — Week payload.** `WeekAssignmentDto` gains the two fields; the include already loads full
assignment scalars, so only the mapper and DTO change. Audit rows already store the whole
assignment row, so the window is audited without extra code.

## Risks / Trade-offs

- [Frontend sends `status` somewhere we didn't find] → it would now get 400. Checked
  `staffhub-frontend`: the registration call sends `{ employeeId, subShiftId }` only. Called out
  under "API changes" in the PR.
- [Clock at the boundary] → the check uses `shopNow()` at request time; `>= deadline` is closed,
  matching `registrationClosed` in the week payload (same helper).
- [Clearing the window on a khung move surprises the manager] → explicit in the spec and the
  Swagger description; the UI can resend times with the move.

## Migration Plan

- `pnpm db:dev --name add_assignment_planned_window`: `ALTER TABLE "assignments" ADD COLUMN
  "plannedStartTime" TIMESTAMP(3), ADD COLUMN "plannedEndTime" TIMESTAMP(3);` Additive, nullable,
  no backfill, no seed change.
- Rollback: revert the code, then `ALTER TABLE "assignments" DROP COLUMN "plannedStartTime", DROP
  COLUMN "plannedEndTime";` and delete the migration's row from `_prisma_migrations` (or ship it as a
  new down-migration). Data lost on rollback: planned windows only.
