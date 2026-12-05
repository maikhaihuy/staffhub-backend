# Proposal

## Why

In the sheets the manager (or Claude, QĐ-11) checks every draft week against the `Quy tắc` tab by
eye: nobody unregistered, probation staff never alone, nobody on too many khung, nobody past their
last day, every khung at định mức, peak windows covered. StaffHub now holds the whole week (P2a/P2b)
but shows only a raw `1/2` counter per khung. P3 (`staffhub-docs/briefs/P3-schedule-rule-validation.md`)
gives the manager a list of rule warnings for the week so the draft can be fixed before **Chốt lịch**.
Warnings never block (Q4). The same pure function is the base for auto-suggest later (M5).

## What Changes

- New read endpoint `GET /api/schedules/weeks/:weekStart/validation?branchId=` → `ScheduleWarning[]`,
  same permission (`generate`/`master-shifts`) and branch scope as `GET /schedules/weeks/:weekStart`.
  A week that was not opened returns `[]`, not `404`.
- `ScheduleWarning = { level: 'hard', code, date, subShiftId?, employeeId?, from?, to?, message }`,
  sorted by date, then khung start. `level` is always `hard` for now (Q5: no soft rules).
- Eight hard rules: `NOT_REGISTERED`, `OUTSIDE_REGISTERED_WINDOW`, `TERMINATED`, `MAX_KHUNG_PER_DAY`,
  `PROBATION_WITHOUT_OFFICIAL`, `UNDER_HEADCOUNT`, `UNDER_COVERAGE`, `OVER_CAPACITY`. Presence is
  checked minute by minute ("present" = the assignment's planned window, else the whole khung).
  Closed days and closed khung produce no warnings and count nobody.
- A pure function `validateWeek(input)` (no Prisma) in `src/modules/schedules/`, fed by one load in
  the service; unit-tested with the brief's acceptance week plus two real sheet weeks (NVL
  30/11–06/12/2026, Tân Tạo 17/11–23/11/2026, names replaced).
- No new rule types per branch: NVL's newer staggered staffing (QĐ-39: one person at 8h + one at
  10h, one at 16h + one at 18h) is expressed through existing configuration — khung
  `requiredHeadcount` plus `CoverageRequirement` rows, per the brief's table (Huy, 2026-12-05). No
  code is specific to a branch. The DEV seed's NVL-shaped config is updated to that table.
- `PROBATION_WITHOUT_OFFICIAL` is one red rule for both branches, message ending "(quản lý đứng
  kèm?)" (Q6 = a).
- Answers backlog B10 (`maxAssignments` not enforced): reported as `OVER_CAPACITY`, still not blocked.

## Capabilities

### New Capabilities
- `schedule-rule-validation`: the week validation endpoint, the warning shape and the eight hard rules.

### Modified Capabilities
- none (`weekly-schedule-lifecycle` and `staffing-requirements` keep their requirements; this change
  only reads their data).

## Impact

- Code: `src/modules/schedules/` (controller route, service load, new `schedule-validation.ts`
  pure validator + types, response DTO), `src/common/helpers/` (minute-interval helpers if not
  already present).
- Schema / migration: none. Seed: DEV staffing config only (QĐ-39 table; no new permission, the
  route reuses `generate`/`master-shifts`).
- API (for Pippo via Blaise, P3-FE): one new read endpoint; no change to existing endpoints.
- Config note for the sheet import / parallel run: NVL's khung `requiredHeadcount` should be Sáng 1 /
  Trưa 2 / Tối 1 with the brief's coverage rows (QĐ-39), otherwise every day shows 08:00–10:00 /
  16:00–18:00 gaps.
