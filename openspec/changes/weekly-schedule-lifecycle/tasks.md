# Tasks

## 1. Schema and migration

- [x] 1.1 `prisma/schema.prisma`: `MasterShift.publishedAt DateTime?`, `MasterShift.isClosed Boolean @default(false)`,
      `SubShift.isClosed Boolean @default(false)`; additive migration `…_add_weekly_schedule_lifecycle`
      (hand-written if the schema engine is blocked). Verify: `prisma validate` + `prisma generate`
      pass; Huy confirms `migrate diff` shows no difference on a real DB.
      _2026-11-29: schema done, `prisma validate`/`format` pass, client generated (engines blocked in
      the sandbox: generated with the local darwin engine paths). Migration
      `20261129100000_add_weekly_schedule_lifecycle` hand-written — still to confirm on a dev DB._

## 2. Shared helpers

- [x] 2.1 `src/common/helpers/schedule.helper.ts`: `SHOP_UTC_OFFSET_MINUTES`, `shopNow()`,
      `parseWeekStart()` (Monday check, Vietnamese 400), `weekDates()`, `registrationDeadline()`,
      `isRegistrationClosed()`, `isEffectivelyClosed()`. Verify: `schedule.helper.spec.ts` covers a
      Tuesday, an invalid date, deadline with config null/36, Sat 22:00 vs Sun 08:00 shop time
      (fake timers), independent of `process.env.TZ`.

## 3. Master shift / sub shift flags

- [x] 3.1 Extract `MasterShiftsService.createDayFromTemplate(tx, template, workDate, userId)` from
      `generateFromTemplate()` (no behaviour change). Verify: existing `master-shift.service.spec.ts`
      generation tests pass unchanged.
- [x] 3.2 Response DTOs/mappers: `publishedAt`, `isClosed` on master shifts, `isClosed` on sub
      shifts; create/update DTOs unchanged. Verify: mapper/service tests assert the new fields; a
      test documents that `publishedAt` is not in `UpdateMasterShiftDto`.
- [x] 3.3 `PATCH /master-shifts/:id/closed` and `PATCH /sub-shifts/:id/closed` (`SetClosedDto`,
      `@RequirePermissions update`, `inScope` → 404, assignment count → 409 Vietnamese message,
      reopen always, no-op when unchanged, audit `close`/`reopen` inside the transaction).
      Verify: unit tests for close empty, close staffed (409), day with staffed khung (409), reopen,
      out-of-scope (404), audit call shape.

## 4. Assignments into closed khung

- [x] 4.1 `AssignmentsService.create` and khung-changing `update` reject an effectively closed
      target with 409. Verify: `assignment.service.spec.ts` cases for closed khung, closed day,
      update that keeps the same khung still allowed.

## 5. Schedules module

- [x] 5.1 `src/modules/schedules/` scaffold (module/controller/service/mapper/types/dto), registered in
      `app.module.ts`, Swagger docs. Verify: app compiles (`tsc --noEmit`).
- [x] 5.2 `POST /schedules/weeks`: branch 404, `assertCanWrite generate` 403, template resolution
      (explicit/one active/none/many), skip existing dates, one transaction, P2002 → 409, returns
      week payload. Verify: unit tests for each acceptance scenario of "Opening a week…".
- [x] 5.3 `GET /schedules/weeks/:weekStart?branchId=`: scope 403, payload shape and ordering,
      `registrationDeadline/Closed`, `days: []` for an unopened week, `accessibleWhere` on nested
      assignments/availabilities. Verify: unit tests incl. ordering and flags.
- [x] 5.4 `POST /schedules/weeks/:weekStart/publish?branchId=`: scope 403 (`publish`), 404 when no
      day, stamp only unpublished days, one audit row, no audit when nothing to publish. Verify:
      unit tests.

## 6. Staff visibility and seed

- [x] 6.1 `prisma/seed.ts`: permission `publish`/`master-shifts`; Manager grant with
      `$managedBranches`; Admin gets it via "all permissions"; Employee `read:assignments`
      condition adds `publishedAt: { not: null }` through the `is` chain. Verify: a CASL test builds
      the Employee ability from the seeded condition and checks draft → denied, published → allowed,
      and the `accessibleBy` filter shape; `GET /permissions/catalog` needs no change (no new token).
- [x] 6.2 `AvailabilityService`: include `masterShift.publishedAt`; mask `ASSIGNED` → `REGISTERED` in
      list/get/create/update responses when the caller can't read the assignment. Verify:
      `availability.service.spec.ts` cases for Employee draft (masked), Employee published (not
      masked), Manager draft (not masked).

## 7. Docs and review

- [x] 7.1 Repo `CLAUDE.md`: audited actions (publish/close), `publishedAt` semantics and the
      Employee draft rule, `schedules` module. Verify: diff reviewed.
- [ ] 7.2 `pnpm lint`, full `pnpm test`, `tsc --noEmit` green; run `spec-reviewer` and
      `code-reviewer` subagents and fix findings. Verify: command output in the PR text.

## Workflow follow-up

- Huy: `pnpm db:deploy`, `migrate diff`, `pnpm db:seed` (re-seed needed), e2e against a real DB.
- PR text with Summary / API changes / Migration / Seed / How to test; notes for Blaise (check-in
  on draft follow-up, FE publish button needed soon after merge).
- After merge: archive on `docs/archive-weekly-schedule-lifecycle`.
