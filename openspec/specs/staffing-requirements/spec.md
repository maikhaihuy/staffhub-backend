# Staffing Requirements Specification

## Purpose

Records how many people a branch needs: a minimum per khung, and minimum concurrent headcount for
time windows that do not follow khung boundaries. Later scheduling warnings are computed from it.

## Requirements

### Requirement: Khung carry a minimum headcount
Sub shift templates and sub shifts SHALL accept an optional `requiredHeadcount` (integer ≥ 1),
the minimum number of people the khung needs, and return it (`null` when not set). The existing
`maxAssignments` SHALL keep its meaning as an optional ceiling. When both are set,
`requiredHeadcount` SHALL NOT exceed `maxAssignments`.

#### Scenario: Set a headcount on a template khung
- **WHEN** a manager creates the sub shift template "Sáng" 08:00–12:00 with `requiredHeadcount: 2`
- **THEN** it is returned with `requiredHeadcount: 2` and `maxAssignments: null`

#### Scenario: Headcount above the ceiling is rejected
- **WHEN** a request sets `requiredHeadcount: 3` and `maxAssignments: 2` on the same sub shift
  template or sub shift (in the request, or combined with the stored value on update)
- **THEN** the system responds `400` with a field error on `requiredHeadcount`

#### Scenario: Generated sub shifts copy the headcount
- **GIVEN** a template whose sub shift template "Tối" has `requiredHeadcount: 2`
- **WHEN** a manager calls `POST /api/master-shifts/generate` for that template and a work date
- **THEN** the created "Tối" sub shift has `requiredHeadcount: 2`

### Requirement: Branches define time-window coverage requirements
The system SHALL provide create, list, get, update and delete for coverage requirements at
`/api/coverage-requirements`. Each has a `branchId`, weekdays (`daysOfWeek`), a `startTime` and
`endTime` (shop-local wall-clock times per `shift-time-convention`), a `minHeadcount` and an
optional `note`. The list SHALL accept an optional `branchId` filter and order results by branch,
then `startTime`.

#### Scenario: Sunday peak requirement
- **WHEN** a manager of NVL creates `{ branchId: NVL, daysOfWeek: [0], startTime: "10:00",
  endTime: "16:00", minHeadcount: 3 }` (times sent as `1970-01-01T10:00:00.000Z` /
  `1970-01-01T16:00:00.000Z`)
- **THEN** it is returned with those values and is listed by
  `GET /api/coverage-requirements?branchId=<NVL>`

### Requirement: Coverage requirement fields are validated
`daysOfWeek` SHALL be non-empty with values `0`–`6` and no duplicates; `startTime` SHALL be before
`endTime` on the same day; `minHeadcount` SHALL be an integer ≥ 1; `branchId` SHALL reference an
existing branch.

#### Scenario: Invalid window is rejected
- **WHEN** a request has `startTime` equal to or after `endTime`, `minHeadcount: 0`, or an empty
  `daysOfWeek`
- **THEN** the system responds `400` with a field error on the offending field

#### Scenario: Unknown branch
- **WHEN** a request uses a `branchId` that does not exist
- **THEN** the system responds `404`
