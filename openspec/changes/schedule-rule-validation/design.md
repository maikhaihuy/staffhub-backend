# Design

## Context

P3 of `staffhub-docs/plans/2026-11-28-manager-parity-proposals.md`, brief
`staffhub-docs/briefs/P3-schedule-rule-validation.md` (Q1–Q5 answered 2026-12-05). All data already
exists: `SubShift.requiredHeadcount/maxAssignments` and `CoverageRequirement` (P1),
`BranchScheduleConfig.maxKhungPerDay` (P1), `Employee.probationStartDate/officialStartDate/terminationDate`,
`isClosed` on day/khung (P2a), availability windows and assignment planned windows (P2b). The week
read in `SchedulesService.readWeek` already loads days → khung → assignments + availabilities.

## Goals / Non-Goals

Goals: one read endpoint returning hard-rule warnings for a branch week; a pure, unit-testable
validator reusable by auto-suggest (M5).

Non-goals: blocking any write on warnings (Q4); soft/info rules (Q5); cross-branch checks (Q2);
the frontend panel (P3-FE); payroll rules.

## Decisions

### D1 — Pure validator, one load
`src/modules/schedules/schedule-validation.ts` exports `validateWeek(input: WeekValidationInput):
ScheduleWarning[]`, no Prisma, no Nest. The input is plain data:

```
{ maxKhungPerDay: number | null,
  coverage: { daysOfWeek: number[], startTime: Date, endTime: Date, minHeadcount: number }[],
  days: { workDate: Date, isClosed: boolean,
          khung: { id, title, startTime, endTime, isClosed, requiredHeadcount, maxAssignments,
                   assignments: { employee: EmployeeFacts, plannedStartTime, plannedEndTime }[],
                   registrations: { employeeId, startTime, endTime }[] }[] }[] }
EmployeeFacts = { id, fullName, probationStartDate, officialStartDate, terminationDate }
```

`SchedulesService.validateWeek()` does `parseWeekStart` → `ensureBranch` → `assertCanWrite(ability,
'generate', 'master-shifts', { branchId })` (same gate as `getWeek`), then one `Promise.all` of the
config, the branch's coverage rows and the week's master shifts (include extended with the employee
date fields), maps to the input and calls the validator. No master shift → `[]`.

Nested assignment/availability reads keep the caller's `accessibleWhere` filters, like the week
view, so warnings always match what the grid shows. For Admin and a Manager of the branch nothing
is filtered out.

Rejected: computing warnings inside `GET /schedules/weeks/:weekStart` — couples a cheap read to rule
evaluation and changes an existing response (brief: no change to existing endpoints).

### D2 — Time model: minute sweep on floating times
All times are floating wall-clock `Date`s (UTC components). Each present window becomes a half-open
interval `[start, end)` in epoch ms on the work date (khung times are already dated; coverage
`@db.Time` values are combined with `combineWorkDateAndTime`). Counting uses a sweep over the
sorted interval boundaries rather than a per-minute array: between two consecutive boundaries the
count is constant, so "minute by minute" (Q3) is exact, and consecutive pieces with the same count
are merged into one maximal segment. Times never use `getHours/setHours`.

"Considered minutes" for branch-wide checks = union of the day's open khung intervals; coverage and
probation checks are intersected with it, so a closed khung (QĐ-34 "Nghỉ") or hours outside opening
time never produce a coverage gap.

### D3 — Rule details
- `NOT_REGISTERED` / `OUTSIDE_REGISTERED_WINDOW`: looked up by `(employeeId, khungId)` among the
  khung's registrations (the unique pair), not via `Assignment.availabilityId` — that link may be
  null (`SetNull`, or assigned directly) while the registration exists. Outside = present window not
  contained in the registration window. Registration without window = whole khung = never outside.
- `TERMINATED`: `toWorkDate(terminationDate) ≤ workDate`, one per assignment.
- `MAX_KHUNG_PER_DAY`: count of the employee's assignments on open khung of the day > limit; one per
  employee per day, no `subShiftId`.
- `PROBATION_WITHOUT_OFFICIAL` (Q1): probation = `probationStartDate ≤ date && (officialStartDate
  == null || date < officialStartDate)` on calendar days (`toWorkDate`); official = not probation and
  not terminated on that date (an employee with no probation date is official). For each probation
  employee: union of their present intervals minus the union of official employees' present
  intervals, intersected with considered minutes; one warning per remaining segment with
  `subShiftId` = the employee's khung containing the segment start (earliest start on ties).
- `UNDER_HEADCOUNT`: per open khung with `requiredHeadcount`, distinct present employees of that
  khung over the khung interval; one warning per maximal constant-count segment below the minimum.
- `UNDER_COVERAGE`: per coverage row matching `workDate.getUTCDay()`, distinct present employees
  branch-wide over `[row.start, row.end) ∩ considered minutes`; same segmenting.
- `OVER_CAPACITY`: `assignments.length > maxAssignments`, one per khung.
- A probation employee with no planned window etc. needs no special case: presence is the only input.

### D4 — Warning DTO and messages
`ScheduleWarningDto { level: 'hard'; code: ScheduleWarningCode; date: string; subShiftId?: number;
employeeId?: number; from?: string; to?: string; message: string }` — `from`/`to` are ISO strings of
dated floating times (`2026-12-08T16:00:00.000Z`), consistent with every other shift time in the
API; the FE renders them with its existing UTC helpers. Absent fields are omitted (not `null`).
Message builders live next to the validator; weekday labels T2…T7, CN; dates `dd/MM`; times `HH:mm`:

| code | message |
|---|---|
| NOT_REGISTERED | `Chưa đăng ký: An – Sáng T2 07/12` |
| OUTSIDE_REGISTERED_WINDOW | `Ngoài giờ đăng ký: Bình – Sáng T5 10/12 (đăng ký 10:00–12:00, xếp 08:00–12:00)` |
| TERMINATED | `Đã nghỉ việc: Em – Sáng T6 11/12 (nghỉ từ 11/12)` |
| MAX_KHUNG_PER_DAY | `Quá 2 khung/ngày: An – T4 09/12 (3 khung)` |
| PROBATION_WITHOUT_OFFICIAL | `Thử việc không có nhân viên chính thức đi kèm: Dung 16:00–18:00 T3 08/12` |
| UNDER_HEADCOUNT | `Thiếu người: Sáng T2 07/12 08:00–10:00 có 1/2` |
| UNDER_COVERAGE | `Thiếu người giờ cao điểm: CN 13/12 10:00–12:00 có 2/3` |
| OVER_CAPACITY | `Quá số người tối đa: Sáng T2 07/12 có 3/2` |

Sorting: date, time key (khung start if `subShiftId`, else `from`, else 00:00), code (enum order
above), employeeId.

### D5 — QĐ-39 is configuration, not code (Huy, 2026-12-05)
The brief was written from QĐ-18/QĐ-38 (2–2–2, CN 10–16 ≥ 3 hard). The NVL sheet's newer QĐ-39
(29/11) staggers staff: Monday–Saturday Sáng one person at 8h + one at 10h, Tối every day one at 16h
+ one at 18h, Sunday two people 8–16 + a third from 10h (from 12h when short; "báo quản lý").
Taken literally the 2–2–2 rule would flag 08:00–10:00 and 16:00–18:00 almost every day of the
accepted week 30/11–06/12. Decision: the validator stays generic; NVL is configured as khung
định mức Sáng 1 / Trưa 2 / Tối 1 plus coverage rows Mon–Sat 10:00–12:00 ≥ 2, every day
18:00–21:30 ≥ 2, Sunday 08:00–16:00 ≥ 2 and Sunday 10:00–16:00 ≥ 3 (kept red = "báo quản lý";
never blocks, Q4). This is data for the sheet import / parallel run, not part of this change's
seed (the DEV seed stays the brief's 2–2–2 sample). Rejected: per-weekday or "arrival slot" rules in
code (branch-specific logic; Tân Tạo TT-04 already adjusts the generated draft).

### D6 — Golden weeks
Unit tests replay two accepted sheet weeks, names replaced (`Lịch kế hoạch` tabs):
- NVL 30/11–06/12/2026 with the D5 configuration. Expected: exactly the gaps the manager accepted —
  Mon 30/11 Sáng/Trưa short (sheet warned "Sáng thiếu 1. Trưa thiếu 1."), Sat 05/12 08:00–09:00
  short (both 9-12), Sun 06/12 Tối empty and CN 10:00–12:00 2/3; registrations assumed to match.
- Tân Tạo 17/11–23/11/2026 (4 overlapping khung, định mức 1–1–1–2, T7 no Tối, CN no Chiều — TT-04 on
  the edited draft), with one employee in probation 17/11–27/11. Expected warnings include
  `PROBATION_WITHOUT_OFFICIAL` where the probation employee was alone (Tue 17/11 08:00–10:00: the colleague came at 9h, clipped to Giữa's 10h) —
  a rule the sheet never checked; the test documents each such difference in a comment.
Where a sheet entry goes outside its khung (not representable after P2b), the fixture uses the
nearest valid window and says so.

## Risks / Trade-offs

- Warnings computed from `accessibleWhere`-filtered rows could under-report for a role with
  `generate` but narrower `read` scope → no such seeded role; documented.
- Coverage on a khung that runs past midnight is not modelled (no branch has one).
- Many warnings on a badly configured branch (e.g. NVL left at 2–2–2) → D5 config note in the PR.

## Migration Plan

None — no schema or seed change. Rollback = revert the PR.

## API changes (for Pippo via Blaise)

New `GET /api/schedules/weeks/:weekStart/validation?branchId=` → `ScheduleWarningDto[]` (D4). No
change to existing endpoints. Permission: same as the week view (`generate`/`master-shifts`).
