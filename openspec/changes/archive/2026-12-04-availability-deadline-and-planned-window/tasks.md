# Tasks

## 1. Schema and migration

- [x] 1.1 `prisma/schema.prisma`: `Assignment.plannedStartTime DateTime?`, `plannedEndTime DateTime?`;
      `pnpm db:dev --name add_assignment_planned_window` against the local DB. Verify: migration SQL
      is the two `ADD COLUMN`s only; `prisma generate` ok. Rollback: design.md → Migration Plan.

## 2. Helpers

- [x] 2.1 `schedule.helper.ts`: `weekStartOf(workDate)` (Monday, UTC getters), error codes +
      Vietnamese messages for `REGISTRATION_CLOSED`, `SHIFT_CLOSED`, `BRANCH_NOT_MEMBER`.
      Verify: `schedule.helper.spec.ts` — Monday→itself, Sunday→previous Monday, Wednesday,
      independent of `process.env.TZ`.

## 3. Availability rules

- [x] 3.1 DTOs: remove `status` from `CreateAvailabilityDto` / `UpdateAvailabilityDto`; create
      always `REGISTERED`. Verify: unit test that create writes `REGISTERED`; e2e `status` → 400.
- [x] 3.2 `create()`: pass `AuthenticatedUserDto`; load khung with `masterShift { branchId,
      workDate, isClosed }` + branch config; checks in D3 order. Verify unit tests: other branch
      403 `BRANCH_NOT_MEMBER`; closed khung 409; closed day 409; Sat 22:00 shop → ok, Sun 08:00 →
      409 `REGISTRATION_CLOSED` (fake timers); config 48 h; non-existent khung still 404; other
      employee still 403.
- [x] 3.3 `update()`: closed + deadline checks. Verify: unit tests after deadline 409, closed 409,
      before deadline ok.
- [x] 3.4 `remove()`: deadline when the row is the caller's own; Admin on another's row not
      blocked; closed khung does not block. Verify: unit tests for all three.

## 4. Planned window

- [x] 4.1 `CreateAssignmentDto` (+ `UpdateAssignmentDto` via `PartialType`): `plannedStartTime`,
      `plannedEndTime` (ISO, nullable), Swagger text incl. "moving khung clears". Response DTO +
      mapper. Verify: mapper test.
- [x] 4.2 `AssignmentsService.create/update`: resolve pair (D6), validate (both/neither, start <
      end, inside khung → 400). Verify unit tests: inside ok; outside 400; one bound 400; start ≥
      end 400; copy from availability window; body overrides availability; patch null/null clears;
      khung move without times clears; khung move with times validated against the new khung.
- [x] 4.3 Week payload: `WeekAssignmentDto` + `ScheduleMapper` carry the window. Verify:
      `schedule.service.spec.ts` asserts the fields.

## 5. E2E

- [x] 5.1 `test/availability-registration-rules.e2e-spec.ts` against the local DB: a week in the
      past (closed) vs far future (open) for the deadline; other branch 403; closed khung 409;
      `status` 400; assignment planned window copy + outside-khung 400 + week payload shows it.
      Verify: `pnpm test:e2e availability-registration-rules` green, plus the existing e2e suite.

## 6. Docs and review

- [x] 6.1 Repo `CLAUDE.md`: availability write rules (deadline/closed/membership, `details.code`),
      planned window semantics. Verify: diff reviewed.
- [x] 6.2 `pnpm lint`, `pnpm test`, `tsc --noEmit`, `pnpm test:e2e` green; run `spec-reviewer` and
      `code-reviewer`, fix findings, record both in `review.md`. Verify: output in the PR body.

## Workflow follow-up

- PR body: Summary / API changes (for Pippo via Blaise) / Migration (`pnpm db:deploy`, rollback) /
  Seed (none) / Review / How to test.
- After merge: archive on `docs/archive-availability-deadline-and-planned-window`.
