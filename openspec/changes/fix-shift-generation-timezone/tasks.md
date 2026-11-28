## 1. Helper

- [x] 1.1 Add `src/common/helpers/shift-time.helper.ts` (`toWorkDate`, `combineWorkDateAndTime`,
      UTC components only) with a doc comment describing the floating wall-clock convention.
- [x] 1.2 Add `shift-time.helper.spec.ts` (date-only parsing, 08:00 and 21:30 combine).

## 2. Generation

- [x] 2.1 `MasterShiftsService.generateFromTemplate()` uses `toWorkDate` + `combineWorkDateAndTime`;
      remove the private `combineDateAndTemplateTime()`.
- [x] 2.2 Add a `generateFromTemplate` unit test asserting exact master/sub shift times.

## 3. Verification

- [x] 3.1 Unit tests pass under `TZ=UTC`, `TZ=Asia/Ho_Chi_Minh`, `TZ=America/Los_Angeles`.
- [x] 3.2 New generation test fails on the old code under `TZ=Asia/Ho_Chi_Minh` (proves the bug),
      passes under `TZ=UTC` (proves existing Railway data is consistent — no migration).
- [ ] 3.3 Run `pnpm test:e2e` against a dev database (not run in this session: no reachable DB).
