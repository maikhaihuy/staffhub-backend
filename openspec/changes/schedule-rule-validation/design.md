# Design

## Context

P3 of `staffhub-docs/plans/2026-11-28-manager-parity-proposals.md`, brief
`staffhub-docs/briefs/P3-schedule-rule-validation.md` (Q1–Q6 answered 2026-12-05; re-read after Blaise's QĐ-39 update `51cc6cd`). All data already
exists: `SubShift.requiredHeadcount/maxAssignments` and `CoverageRequirement` (P1),
`BranchScheduleConfig.maxKhungPerDay` (P1), `Employee.probationStartDate/officialStartDate/terminationDate`,
`isClosed` on day/khung (P2a), availability windows and assignment planned windows (P2b). The week
read in `SchedulesService.readWeek` already loads days → khung → assignments + availabilities.

## Goals / Non-Goals

Goals: one read endpoint returning hard-rule warnings for a branch week; a pure, unit-testable
validator reusable by auto-suggest (M5).

Non-goals: blocking any write on warnings (Q4); soft/info rules (Q5); cross-branch checks (Q2);
the frontend panel (P3-FE); payroll rules. Also not covered: in-week changes after planning — an
`ABSENT` assignment or an approved leave request still counts as present and its replacement is
not counted (approving leave does not touch the assignment today). The validator checks the plan;
follow-up for Blaise's backlog if the manager wants it to reflect leave.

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
date fields), maps to the input and calls the validator. No master shift → `[]`. A date can hold
several master shifts (unique per title): their khung are merged into one validation day, a khung is
closed when it or its master shift is (`isEffectivelyClosed`), and the day is closed only when all
of them are. Registrations with status `CANCELLED` are not loaded (a cancelled registration is no
registration; no API sets it today).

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
- `TERMINATED`: `toWorkDate(terminationDate) ≤ workDate`, one per assignment. A terminated
  employee is also left out of headcount and coverage counts (code review): the khung shows the gap
  the manager faces once the assignment is removed, instead of a new warning appearing then.
- `MAX_KHUNG_PER_DAY`: count of the employee's assignments on open khung of the day > limit; one per
  employee per day, no `subShiftId`.
- `PROBATION_WITHOUT_OFFICIAL` (Q1): probation = `probationStartDate ≤ date && (officialStartDate
  == null || date < officialStartDate)` on calendar days (`toWorkDate`); official = not probation and
  not terminated on that date (an employee with no probation date is official). For each probation
  employee: union of their present intervals minus the union of official employees' present
  intervals, intersected with considered minutes; one warning per remaining segment with
  `subShiftId` = the employee's khung containing the segment start (earliest start on ties). Same
  rule for every branch; the message ends with "(quản lý đứng kèm?)" (Q6, below).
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
| PROBATION_WITHOUT_OFFICIAL | `Thử việc không có nhân viên chính thức đi kèm: Dung 16:00–18:00 T3 08/12 (quản lý đứng kèm?)` |
| UNDER_HEADCOUNT | `Thiếu người: Sáng T2 07/12 08:00–10:00 có 1/2` |
| UNDER_COVERAGE | `Thiếu người giờ cao điểm: CN 13/12 12:00–16:00 có 2/3` |
| OVER_CAPACITY | `Quá số người tối đa: Sáng T2 07/12 có 3/2` |

Sorting: date, time key (khung start if `subShiftId`, else `from`, else 00:00), code (enum order
above), employeeId, then `from` (orders several gaps of one khung).

### D5 — QĐ-39 is configuration, not code (Huy, 2026-12-05)
NVL's QĐ-39 (29/11, replaces QĐ-18 "2–2–2", makes QĐ-38 soft) staggers staff: Sáng one person from
8h + one from 10h, Trưa 2, Tối every day one from 16h + one from 18h, Sunday two people 8–16 + a
third from 12h (a third from 10h is only a preference). The validator stays generic; the rules are
data, exactly the brief's "Headcount rules" table (Huy chose it over this design's first draft,
which also kept Sunday 10–12 ≥ 3 red):

| Window | Min | Data |
|---|---|---|
| Sáng 08:00–12:00 | 1 | khung `requiredHeadcount` |
| every day 10:00–12:00 | 2 | coverage row |
| Sunday 08:00–10:00 | 2 | coverage row |
| Trưa 12:00–16:00 | 2 | khung `requiredHeadcount` |
| Sunday 12:00–16:00 | 3 | coverage row |
| Tối 16:00–21:30 | 1 | khung `requiredHeadcount` |
| every day 18:00–21:30 | 2 | coverage row |

The DEV seed (`seedDevStaffingConfig`) is updated to this table — coverage rows upserted by `note`,
the old "CN 10-16 cần 3 người" row deleted — so re-seeding is idempotent. The real NVL config is
entered on the branch settings screen or imported (P6). Tân Tạo keeps TT-01/TT-04. Rejected:
per-weekday or "arrival slot" rules in code (branch-specific logic).

### Q6 — Probation employee alone at Tân Tạo (Huy, 2026-12-05: option a)
TT-13: at Tân Tạo the manager stands with a probation employee when nobody experienced is planned,
without being on the plan. One red `PROBATION_WITHOUT_OFFICIAL` for both branches, message suffix
"(quản lý đứng kèm?)"; it never blocks. Rejected: per-branch levels (needs a branch setting and
re-opens soft levels that Q5 dropped).

### D6 — Golden weeks
Unit tests replay two accepted sheet weeks, names replaced (`Lịch kế hoạch` tabs):
- NVL 30/11–06/12/2026 with the D5 configuration. Expected: exactly the gaps the manager accepted —
  Mon 30/11 10–12 and Trưa short (sheet warned "Sáng thiếu 1. Trưa thiếu 1."), Sat 05/12
  08:00–09:00 empty (both came at 9h; not in the sheet), Sun 06/12 Tối empty (sheet "Tối thiếu 2.");
  registrations assumed to match.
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
- Tân Tạo staff often register "8-12" for Sáng 8–13, so 12:00–13:00 shows as a gap on most days
  (golden week). Correct per the data; if it is noise, the fix is configuration (Sáng 8–12 or a
  coverage row instead of khung định mức), not code.

## Migration Plan

No schema change. Seed: DEV staffing config only (D5), idempotent; a re-seed is needed for the
DEV branch to show QĐ-39 numbers. Rollback = revert the PR (and re-seed to restore the old rows).

## API changes (for Pippo via Blaise)

New `GET /api/schedules/weeks/:weekStart/validation?branchId=` → `ScheduleWarningDto[]` (D4). No
change to existing endpoints. Permission: same as the week view (`generate`/`master-shifts`).
