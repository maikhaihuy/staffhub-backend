# Weekly Schedule Lifecycle Specification

## Purpose

How a branch's schedule moves through the week: the manager opens a week (Nháp), staff register,
the manager publishes it (Đã chốt), and days or khung can be closed (Đóng cửa / Nghỉ). Staff never
see assignments of a day that is not published.

## Requirements

### Requirement: Shifts carry a published timestamp and closed flags
The system SHALL store `publishedAt` (nullable; `null` = draft, Nháp) and `isClosed` (default
`false`) on every master shift, and `isClosed` (default `false`) on every sub shift, and SHALL
return them in master shift and sub shift responses. Every master shift starts unpublished,
whichever endpoint creates it. `status` keeps its current meaning.

#### Scenario: Generated day starts as draft
- **WHEN** a manager generates a day with `POST /master-shifts/generate`
- **THEN** the master shift has `publishedAt: null` and `isClosed: false`, and each sub shift has `isClosed: false`

### Requirement: Flags change only through their own endpoints
`POST`/`PATCH /master-shifts` and `POST`/`PATCH /sub-shifts` SHALL reject `publishedAt` and
`isClosed` as unknown fields (`400`). `publishedAt` changes only by publishing a week and
`isClosed` only through the closed endpoints.

#### Scenario: Generic update cannot publish
- **WHEN** a manager sends `PATCH /master-shifts/:id` with `{ "publishedAt": "2026-12-06T10:00:00Z" }`
- **THEN** the system responds `400` and the master shift is unchanged

### Requirement: Opening a week creates draft days
`POST /schedules/weeks` with `{ branchId, weekStart, masterShiftTemplateId? }` SHALL create the
branch's days from Monday `weekStart` to the following Sunday from one master shift template,
copying khung and tasks as single-day generation does, all unpublished and atomically. It responds
with the week payload. Unknown branch or template → `404`.

#### Scenario: Open a new week
- **GIVEN** branch NVL has one active template "Ngày" with khung Sáng 08:00–12:00, Trưa 12:00–16:00, Tối 16:00–21:30
- **WHEN** the NVL manager posts `{ branchId: NVL, weekStart: "2026-12-07" }`
- **THEN** 7 master shifts dated 2026-12-07 … 2026-12-13 exist, each with 3 sub shifts timed
  `T08:00:00Z…T21:30:00Z` on their date regardless of the server's timezone, all with
  `publishedAt: null`, and the response lists the 7 days

### Requirement: Opening a week is idempotent per date
When opening a week the system SHALL skip every date on which the branch already has any master
shift, from any template or none. Repeating the call creates nothing and returns the same week.

#### Scenario: Opening again
- **WHEN** the same open request is posted a second time
- **THEN** no master shift is created and the response lists the same 7 days

#### Scenario: Existing day is skipped
- **GIVEN** NVL already has a master shift on 2026-12-09
- **WHEN** the manager opens week 2026-12-07
- **THEN** 6 master shifts are created and 2026-12-09 keeps only its existing master shift

### Requirement: Week start and template selection
`weekStart` SHALL be a `YYYY-MM-DD` date falling on a Monday, otherwise `400` (for every
`/schedules/weeks` route). When `masterShiftTemplateId` is omitted the branch SHALL have exactly one
`ACTIVE` master shift template, otherwise `400`. A given template SHALL belong to the branch (`400`).

#### Scenario: Week must start on Monday
- **WHEN** the manager posts `weekStart: "2026-12-08"` (a Tuesday)
- **THEN** the system responds `400` and nothing is created

#### Scenario: Several templates need a choice
- **GIVEN** a branch with two `ACTIVE` master shift templates
- **WHEN** the manager opens a week without `masterShiftTemplateId`
- **THEN** the system responds `400` and nothing is created

### Requirement: Reading a week
`GET /schedules/weeks/:weekStart?branchId=` (`branchId` required) SHALL return `branchId`,
`weekStart`, `weekEnd`, the registration deadline fields and `days`: the branch's master shifts
dated in the week (by date, then start time), each with its flags and sub shifts (by start time).
Each sub shift SHALL include its staffing fields, `isClosed`, and its `assignments` and
`availabilities` (with custom window) with employee names. A week never opened returns `days: []`.

#### Scenario: Week payload shows flags
- **GIVEN** week 2026-12-07 of NVL is open, Tối of Thu 10/12 is closed, and An registered Sáng of Mon 07/12
- **WHEN** the NVL manager reads `GET /schedules/weeks/2026-12-07?branchId=NVL`
- **THEN** the response has 7 days with `publishedAt: null`, the Tối khung of 2026-12-10 has
  `isClosed: true`, and the Sáng khung of 2026-12-07 lists An's availability

### Requirement: Registration deadline of a week
A week's `registrationDeadline` SHALL be `weekStart` 00:00 shop time minus the branch's
`availabilityCloseHoursBefore` hours (24 when unset), expressed as a floating wall-clock time, and
`registrationClosed` SHALL be `true` once the current shop time (Asia/Ho_Chi_Minh) reaches it.

#### Scenario: Before and after the deadline
- **GIVEN** NVL has no `availabilityCloseHoursBefore`
- **WHEN** the manager reads week 2026-12-07 at Sat 05/12 22:00 shop time, then at Sun 06/12 08:00 shop time
- **THEN** `registrationDeadline` is `2026-12-06T00:00:00.000Z` and `registrationClosed` is `false`, then `true`

### Requirement: Publishing a week
`POST /schedules/weeks/:weekStart/publish?branchId=` SHALL set one current timestamp as
`publishedAt` on every master shift of that branch and week whose `publishedAt` is `null`, leave
published days unchanged, and respond with the week payload. No master shift in the week → `404`;
nothing left to publish → `200` with no change. There is no unpublish.

#### Scenario: Publish the week
- **GIVEN** week 2026-12-07 of NVL is open and unpublished
- **WHEN** the NVL manager publishes it
- **THEN** all 7 master shifts have the same non-null `publishedAt`

#### Scenario: Day added after publishing
- **GIVEN** week 2026-12-07 was published and the manager then creates an extra master shift on 2026-12-12
- **WHEN** the manager publishes the week again
- **THEN** only the new master shift gets `publishedAt`; the other days keep their timestamp

### Requirement: Closing and reopening a day or khung
`PATCH /master-shifts/:id/closed` and `PATCH /sub-shifts/:id/closed` with `{ isClosed }` SHALL set
the flag. Closing SHALL respond `409` "Khung đã có người, gỡ phân ca trước khi đóng" while the
khung, or for a day any of its khung, has an assignment. Reopening always succeeds. Closing a day
does not change its khung's flags; a khung is effectively closed when it or its day is closed.

#### Scenario: Close a khung (Nghỉ)
- **WHEN** the manager closes Tối of Thu 10/12, which has no assignment
- **THEN** the sub shift has `isClosed: true` and the week payload shows it closed

#### Scenario: Close a day (Đóng cửa)
- **WHEN** the manager closes the master shift of Fri 11/12, which has no assignment
- **THEN** the master shift has `isClosed: true`

#### Scenario: Closing a staffed khung is rejected
- **GIVEN** An and Bình are assigned to Tối of Wed 09/12
- **WHEN** the manager closes that khung
- **THEN** the system responds `409` with "Khung đã có người, gỡ phân ca trước khi đóng"
- **AND** after both assignments are removed, the same request responds `200`

### Requirement: No assignment into a closed khung
`POST /assignments`, and `PATCH /assignments/:id` when it moves the assignment to another khung,
SHALL respond `409` when the target khung is effectively closed.

#### Scenario: Assigning into a closed day
- **GIVEN** the master shift of Fri 11/12 is closed
- **WHEN** the manager creates an assignment on any of its khung
- **THEN** the system responds `409` and no assignment is created

### Requirement: Employee sees own assignments of published days only
The seeded `Employee` role's `read` grant on `assignments` SHALL be
`{ employeeId: "$self", subShift: { is: { masterShift: { is: { publishedAt: { not: null } } } } } }`,
so `GET /assignments` omits, and `GET /assignments/:id` answers `404` for, any assignment of an
unpublished day, the caller's own included. Master shifts and sub shifts of unpublished days, with
their flags, stay readable. Manager and Admin visibility is unchanged.

#### Scenario: Draft assignment hidden
- **GIVEN** An is assigned Sáng of Mon 07/12 and the week is unpublished
- **WHEN** An calls `GET /assignments`
- **THEN** that assignment is not in the result, and `GET /master-shifts?from=2026-12-07&to=2026-12-07`
  still returns Mon 07/12 with its khung

#### Scenario: Published assignment visible
- **WHEN** the manager publishes week 07/12 and An calls `GET /assignments`
- **THEN** An's Sáng assignment of Mon 07/12 is in the result

### Requirement: Availability does not reveal draft assignments
Wherever availability is returned through `/availability` (list, get, create and update
responses), a row with status `ASSIGNED` SHALL be returned as `REGISTERED` when the caller may not
read the assignment it led to.

#### Scenario: Status masked until published
- **GIVEN** Bình's availability on Sáng of Mon 07/12 led to an assignment and the week is unpublished
- **WHEN** Bình calls `GET /availability`
- **THEN** that availability has `status: "REGISTERED"`; after the week is published it has `status: "ASSIGNED"`
