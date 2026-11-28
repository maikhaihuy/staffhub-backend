# Proposal

## Why

The manager role is replacing two Google Sheets (see `staffhub-docs/plans/2026-11-28-manager-sheet-parity.md`).
Before the weekly scheduling loop (P2) can generate a branch's week from its template and warn
about understaffed khung, the branch configuration must express what the sheets' `Khung` and
`Quy tắc` tabs already do: a minimum headcount per khung (QĐ-18), a headcount rule that does not
follow khung boundaries (CN 10:00–16:00 needs 3 people, QĐ-38), a max number of khung one employee
may work per day (QĐ-20, TT-07), and the date an employee stops working (QĐ-24). None of these
exist today.

## What Changes

- `SubShiftTemplate.requiredHeadcount` and `SubShift.requiredHeadcount`: the minimum number of
  people a khung needs (định mức). Copied from template to instance by
  `POST /master-shifts/generate`. `maxAssignments` keeps its current meaning (optional ceiling);
  when both are set, `requiredHeadcount ≤ maxAssignments`.
- New `CoverageRequirement` resource (`/coverage-requirements`, CRUD): per branch, a set of
  weekdays, a wall-clock time window and a minimum number of people present at the same time.
  Branch-scoped for Manager like the other scheduling subjects (including writes); readable by
  Employee.
- `BranchScheduleConfig.maxKhungPerDay` (optional): the most khung (sub shifts) one employee may be
  assigned on one day at that branch.
- `Employee.terminationDate` (optional): the first day the employee no longer works; must not be
  earlier than the employee's probation/official start date.
- Validation and storage only. Using these values (week generation, warnings) is P2/P3. No
  business data is seeded; real NVL/Tân Tạo data comes from the sheet import (P6). `seed.ts` gets
  one NVL-like demo branch config for local development.
- Templates stay weekday-agnostic: one template serves every day of a branch (user decision
  2026-11-28). Tân Tạo's Saturday/Sunday differences (TT-04) are adjusted by the manager on the
  generated week (P2), not modelled in templates.

## Capabilities

### New Capabilities
- `staffing-requirements`: minimum headcount per khung (template and dated sub shift) and
  time-window coverage requirements per branch and weekday.
- `employee-termination`: recording the date an employee leaves, with its validation.

### Modified Capabilities
- `branch-schedule-configs-crud`: the config gains `maxKhungPerDay`.
- `managed-branch-scoping`: `coverage-requirements` is scoped to the Manager's managed branches
  like the other branch-owned scheduling subjects.

## Impact

- `prisma/schema.prisma` + one migration (new columns are nullable, one new table — no data
  backfill needed).
- `src/modules/sub-shift-templates`, `sub-shifts`, `master-shifts` (generation copies
  `requiredHeadcount`), `branch-schedule-configs`, `employees`; new
  `src/modules/coverage-requirements`.
- `prisma/seed.ts` (new subject in the scheduling group, demo config),
  `src/common/guards/permission-condition.helper.ts` (`GET /permissions/catalog`).
- API is additive; no existing request or response field changes meaning. Frontend
  (`branch-schedule-settings-ui`, P1-FE) consumes it later.
