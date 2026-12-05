# Tasks

## 1. Validator (pure)

- [x] 1.1 `src/modules/schedules/schedule-validation.types.ts`: `WeekValidationInput`,
      `ScheduleWarning`, `ScheduleWarningCode` (D1, D4). Verify: `tsc --noEmit`.
- [x] 1.2 Interval helpers (half-open `[start, end)` ms intervals: union, subtract, intersect,
      constant-count segments via sweep) — in `schedule-validation.ts` or
      `src/common/helpers/interval.helper.ts`. Verify: unit tests for touching/overlapping
      intervals, empty results, segment merging; independent of `process.env.TZ`.
- [x] 1.3 `validateWeek()` with the eight rules (D3), closed day/khung handling and considered
      minutes (D2), messages + sort (D4). Verify: `schedule-validation.spec.ts` covers every brief
      acceptance bullet (Mon Sáng none; Mon Trưa 1/2; Tue probation + headcount 16–18; Wed one
      MAX_KHUNG; Thu outside window / planned 10–12 none + headcount 08–10; Fri NOT_REGISTERED +
      TERMINATED; Sun coverage ok / 2/3 without Bình; Thu Tối closed and Sat closed → none),
      plus OVER_CAPACITY, no `requiredHeadcount` → no headcount check, no `maxKhungPerDay` → no
      limit, an employee in two overlapping khung counted once branch-wide, exact message strings,
      sort order.
- [x] 1.4 Golden weeks (D6): NVL 30/11–06/12/2026 with D5 config and Tân Tạo 17/11–23/11/2026,
      names replaced. Verify: the spec asserts the full warning list of each week, with comments
      for every difference from the sheet's "Cảnh báo" column.

## 2. Endpoint

- [x] 2.1 `ScheduleWarningDto` (Swagger, optional fields omitted when absent) in
      `src/modules/schedules/dto/`. Verify: `tsc --noEmit`.
- [x] 2.2 `schedule.types.ts`: validation include (week include + employee date fields);
      `SchedulesService.validateWeek(weekStart, branchId, ability)` — parse, ensureBranch,
      `assertCanWrite(generate/master-shifts)`, one parallel load, map, call validator; no shifts →
      `[]`. Verify: `schedule.service.spec.ts` — empty week `[]`; unknown branch 404; bad Monday
      400; other-branch Manager 403; mapping passes coverage/config/employee dates through.
- [x] 2.3 Controller route `GET :weekStart/validation` with
      `@RequirePermissions({ action: 'generate', subject: 'master-shifts' })`, `branchId` via
      `ParseIntPipe`, declared so it does not collide with `GET :weekStart`. Verify: e2e below.

## 3. E2E

- [x] 3.1 `test/schedule-validation.e2e-spec.ts` against the local DB: open a far-future week,
      assign an unregistered employee and leave a khung short → warnings contain `NOT_REGISTERED`
      and `UNDER_HEADCOUNT`; an unopened week → `[]`; Manager of another branch → 403; publishing
      the same week still `200`. Verify: `pnpm test:e2e schedule-validation` green plus the
      existing e2e suite.

## 3b. Seed

- [x] 3b.1 `prisma/seed.ts` `seedDevStaffingConfig`: khung định mức Sáng 1 / Trưa 2 / Tối 1 and the
      four QĐ-39 coverage rows (upsert by `note`, delete the old Sunday-peak row). Verify: `pnpm
      db:seed` twice on the local DB → 4 rows, no duplicates. Rollback: revert + re-seed.

## 4. Docs and review

- [x] 4.1 Repo `CLAUDE.md`: week validation endpoint, pure validator location, D5 config note.
      Verify: diff reviewed.
- [x] 4.2 `pnpm lint`, `pnpm test`, `tsc --noEmit`, `pnpm test:e2e` green; run `spec-reviewer` and
      `code-reviewer`, fix findings, record both in `review.md`. Verify: output in the PR body.

## Workflow follow-up

- Migration: none (rollback = revert). Seed: DEV staffing config changed → re-seed needed.
- PR body: Summary / API changes (new endpoint, for Pippo via Blaise) / Migration (none) / Seed
  (none) / Review / How to test, plus a note for Blaise: NVL configuration per D5 for the import /
  parallel run, and B10 answered by `OVER_CAPACITY`.
- After merge: archive on `docs/archive-schedule-rule-validation`.
