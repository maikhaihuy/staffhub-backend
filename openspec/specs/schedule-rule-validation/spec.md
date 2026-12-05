# schedule-rule-validation Specification

## Purpose
Checks a branch's planned week against the scheduling rules (registration, termination, khung per
day, probation company, headcount, coverage, capacity) and returns a list of warnings the manager
fixes before publishing. Warnings never block any write.

## Requirements
### Requirement: Week validation endpoint
The system SHALL provide `GET /api/schedules/weeks/:weekStart/validation?branchId=` returning a JSON
array of schedule warnings for the branch's master shifts dated Monday..Sunday of that week,
published or not. It SHALL require the `generate`/`master-shifts` permission and the same branch
scope as `GET /api/schedules/weeks/:weekStart`: a caller whose grant does not cover the branch gets
`403`. `weekStart` SHALL be a Monday (`YYYY-MM-DD`), else `400`; an unknown branch → `404`. A week
with no master shift SHALL return `[]` (not `404`). The endpoint SHALL NOT change any data, and no
other endpoint (assign, publish) SHALL be blocked by warnings.

#### Scenario: Manager validates a week of their branch
- **GIVEN** a Manager who manages NVL and an opened NVL week starting 2026-12-07
- **WHEN** they call `GET /api/schedules/weeks/2026-12-07/validation?branchId=<NVL>`
- **THEN** the system responds `200` with an array of warnings

#### Scenario: Week not opened
- **WHEN** a Manager validates a week of their branch that has no master shift
- **THEN** the system responds `200` with `[]`

#### Scenario: Other branch
- **WHEN** a Manager who manages only NVL validates a Tân Tạo week
- **THEN** the system responds `403`

#### Scenario: Not a Monday
- **WHEN** `weekStart` is `2026-12-08`
- **THEN** the system responds `400`

#### Scenario: Warnings do not block publishing
- **GIVEN** a week whose validation returns warnings
- **WHEN** the manager publishes it
- **THEN** publishing succeeds as before

### Requirement: Warning shape and order
Each warning SHALL be `{ level, code, date, subShiftId?, employeeId?, from?, to?, message }`:
`level` is `"hard"` (the only level for now); `code` is one of the rule codes below; `date` is the
work date `YYYY-MM-DD`; `subShiftId` and `employeeId` are present when the warning concerns one
khung or one employee; `from`/`to` are present for time-range warnings, as floating wall-clock
timestamps (shop-local time in the UTC components, per `shift-time-convention`) with `to`
exclusive; `message` is Vietnamese and names the employee, khung, weekday + date and times, e.g.
"Chưa đăng ký: An – Sáng T2 07/12", "Thiếu người: Sáng T2 07/12 08:00–10:00 có 1/2". Warnings SHALL
be sorted by `date`, then by time (the khung start when `subShiftId` is set, else `from`, else start
of day), then by `code`, then by `employeeId`, then by `from`.

#### Scenario: Time-range warning
- **WHEN** khung Trưa (12:00–16:00, định mức 2) on 2026-12-07 has only Chi
- **THEN** the warning is `{ level: "hard", code: "UNDER_HEADCOUNT", date: "2026-12-07",
  subShiftId: <Trưa>, from: "2026-12-07T12:00:00.000Z", to: "2026-12-07T16:00:00.000Z",
  message: "Thiếu người: Trưa T2 07/12 12:00–16:00 có 1/2" }`

### Requirement: Presence and closed days
An assignment's employee SHALL count as present during its planned window, or during the whole
khung when it has none, checked minute by minute. A closed day (Đóng cửa) and a closed khung
(Nghỉ) SHALL produce no warnings and count nobody as present. An employee on or after their
`terminationDate` SHALL NOT count towards headcount or coverage (they still get `TERMINATED`).
Branch-wide checks (probation company, coverage) SHALL count each employee once however many khung
they are assigned at that moment, and SHALL only consider minutes that fall inside at least one open
khung of the day.

#### Scenario: Closed khung
- **GIVEN** Thursday's Tối is closed (Nghỉ)
- **THEN** no warning has Thursday's Tối as `subShiftId`, and no coverage warning covers its hours

#### Scenario: Closed day
- **GIVEN** Saturday is closed (Đóng cửa)
- **THEN** no warning has Saturday's date

#### Scenario: Terminated employee does not fill a khung
- **WHEN** Friday's Sáng (định mức 2) has An and Em, and Friday is Em's `terminationDate`
- **THEN** a `TERMINATED` warning names Em, and one `UNDER_HEADCOUNT` 08:00–12:00 "có 1/2" is reported

### Requirement: Registration rules
For every assignment on an open khung the system SHALL report `NOT_REGISTERED` when the employee has
no registration (availability) for that khung, and `OUTSIDE_REGISTERED_WINDOW` when the
registration has a custom window and the employee's present window goes outside it. A cancelled
registration (status `CANCELLED`) SHALL count as no registration.

#### Scenario: Registered whole khung
- **WHEN** An and Chi are assigned Sáng Monday and both registered it without a window
- **THEN** no registration warning is reported for them

#### Scenario: Not registered
- **WHEN** Em is assigned Friday's Sáng without a registration for it
- **THEN** a `NOT_REGISTERED` warning names Em and Friday's Sáng

#### Scenario: Assigned outside the registered window
- **WHEN** Bình registered Thursday's Sáng `10:00–12:00` and is assigned the whole Sáng (08:00–12:00)
- **THEN** an `OUTSIDE_REGISTERED_WINDOW` warning names Bình and Thursday's Sáng

#### Scenario: Planned inside the registered window
- **WHEN** the same assignment has planned window 10:00–12:00
- **THEN** no `OUTSIDE_REGISTERED_WINDOW` warning is reported

### Requirement: Employment rules
The system SHALL report `TERMINATED` for each assignment on a work date on or after the employee's
`terminationDate`. It SHALL report one `MAX_KHUNG_PER_DAY` per employee and date when the employee
holds more assignments on open khung of this branch that day than the branch's `maxKhungPerDay`
(no limit when it is not set; other branches are not counted).

#### Scenario: Last day passed
- **WHEN** Em's `terminationDate` is Friday 2026-12-11 and Em is assigned Friday's Sáng
- **THEN** a `TERMINATED` warning names Em and Friday's Sáng

#### Scenario: Three khung in one day
- **GIVEN** `maxKhungPerDay` is 2
- **WHEN** An is assigned Sáng, Trưa and Tối on Wednesday
- **THEN** exactly one `MAX_KHUNG_PER_DAY` warning names An and Wednesday

### Requirement: Probation employees are accompanied
An employee is in probation on a date when `probationStartDate ≤ date` and either
`officialStartDate` is not set or `date < officialStartDate`. Any other employee who is not
terminated on that date counts as "nhân viên chính thức". For each probation employee present on a
date, the system SHALL report `PROBATION_WITHOUT_OFFICIAL` for each maximal period of their presence
during which no nhân viên chính thức is present at the branch, with `from`/`to` = that period. The
rule is the same for every branch; its message SHALL end with "(quản lý đứng kèm?)", since at Tân
Tạo the manager may stand in without being on the plan (TT-13, Q6).

#### Scenario: Probation alone until 18:00
- **GIVEN** Tối 16:00–21:30 with định mức 1 and coverage 18:00–21:30 ≥ 2
- **WHEN** Dung (in probation) is assigned Tuesday's Tối and An only from 18:00
- **THEN** exactly one warning: `PROBATION_WITHOUT_OFFICIAL` for Dung, `from` 16:00, `to` 18:00,
  message "Thử việc không có nhân viên chính thức đi kèm: Dung 16:00–18:00 T3 08/12 (quản lý đứng kèm?)"

#### Scenario: Accompanied the whole time
- **WHEN** a probation employee works Sáng 08:00–12:00 while a nhân viên chính thức is present at the
  branch 08:00–12:00 (in any khung)
- **THEN** no `PROBATION_WITHOUT_OFFICIAL` warning is reported

### Requirement: Headcount, coverage and capacity
For each open khung with `requiredHeadcount`, the system SHALL report `UNDER_HEADCOUNT` for each
maximal period of the khung during which the number of its present employees is the same and below
`requiredHeadcount`, with `from`/`to` and the count in the message. For each coverage requirement of
the branch whose `daysOfWeek` contains the date's weekday (0 = Sunday), the system SHALL report
`UNDER_COVERAGE` in the same way for the branch-wide present count against `minHeadcount`. For each
open khung with `maxAssignments`, the system SHALL report `OVER_CAPACITY` when it has more
assignments than `maxAssignments`. Branch-specific staffing such as NVL's staggered starts (QĐ-39)
SHALL be expressed only through these two settings, never through branch-specific rules.

#### Scenario: Khung short all along
- **WHEN** Monday's Trưa (định mức 2) has only Chi
- **THEN** one `UNDER_HEADCOUNT` 12:00–16:00 "có 1/2"

#### Scenario: Gaps with different counts
- **WHEN** a khung 16:00–21:30 with định mức 2 has Dung the whole khung and An from 18:00
- **THEN** one `UNDER_HEADCOUNT` 16:00–18:00 "có 1/2" and nothing for 18:00–21:30

#### Scenario: Staggered morning (QĐ-39 configuration)
- **GIVEN** Sáng 08:00–12:00 with định mức 1 and coverage every day 10:00–12:00 ≥ 2
- **WHEN** Monday's Sáng has An the whole khung and Chi 10:00–12:00
- **THEN** no warning; with only An, one `UNDER_COVERAGE` 10:00–12:00 "có 1/2"

#### Scenario: Staggered evening (QĐ-39 configuration)
- **GIVEN** Tối 16:00–21:30 with định mức 1 and coverage every day 18:00–21:30 ≥ 2
- **WHEN** Tuesday's Tối has An the whole khung and Giang 18:00–21:30
- **THEN** no warning; with only An, one `UNDER_COVERAGE` 18:00–21:30 "có 1/2"

#### Scenario: Sunday covered (QĐ-39 configuration)
- **GIVEN** khung định mức Sáng 1 / Trưa 2 / Tối 1 and coverage every day 10:00–12:00 ≥ 2, Sunday
  08:00–10:00 ≥ 2, Sunday 12:00–16:00 ≥ 3, every day 18:00–21:30 ≥ 2
- **WHEN** Sunday's Sáng has An + Chi, Trưa An + Chi + Hà, Tối Bình + Giang 18:00–21:30
- **THEN** no warning (a third person on 10–12 is only a preference and is not checked)

#### Scenario: Sunday afternoon short
- **WHEN** Hà is removed from Sunday's Trưa
- **THEN** one `UNDER_COVERAGE` 12:00–16:00 "có 2/3"

#### Scenario: Sunday morning alone
- **WHEN** Sunday's Sáng has only An
- **THEN** `UNDER_COVERAGE` 08:00–10:00 "có 1/2" and `UNDER_COVERAGE` 10:00–12:00 "có 1/2"

#### Scenario: Over capacity
- **WHEN** a khung with `maxAssignments` 2 has three assignments
- **THEN** one `OVER_CAPACITY` warning for that khung

