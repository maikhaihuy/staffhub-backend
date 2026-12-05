# Weekly Schedule Lifecycle Specification

## Purpose

How a branch's schedule moves through the week: the manager opens a week (Nháp), staff register,
the manager publishes it (Đã chốt), and days or khung can be closed (Đóng cửa / Nghỉ). Staff see
their own assignments as soon as they are made, draft days included, never a colleague's; once
assigned, their registration is locked.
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

### Requirement: Staff registration closes at the week's deadline
Creating, updating or deleting one's own availability SHALL be rejected with `409` and a
Vietnamese message (`details.code: "REGISTRATION_CLOSED"`) once the current shop time
(Asia/Ho_Chi_Minh) has reached the registration deadline of the week that contains the khung's
work date. The deadline is the same value the week payload reports as `registrationDeadline`
(`weekStart` 00:00 shop time minus the branch's `availabilityCloseHoursBefore`, 24 h when unset).
Deleting another employee's availability (a caller allowed to do so, e.g. Admin) is not subject to
the deadline. The manager's assignment endpoints are not subject to it.

#### Scenario: Register before the deadline
- **GIVEN** week 2026-12-07 of NVL is open and NVL has no `availabilityCloseHoursBefore`
- **WHEN** Chi (an NVL employee) registers on Sáng of Mon 07/12 at Sat 05/12 22:00 shop time
- **THEN** the system responds `201`

#### Scenario: Register after the deadline
- **WHEN** Chi registers on Sáng of Mon 07/12 at Sun 06/12 08:00 shop time
- **THEN** the system responds `409` with a Vietnamese message and `details.code: "REGISTRATION_CLOSED"`,
  and nothing is created

#### Scenario: Branch-specific deadline
- **GIVEN** NVL's `availabilityCloseHoursBefore` is 48
- **WHEN** Chi registers on a khung of week 2026-12-07 at Sat 05/12 08:00 shop time
- **THEN** the system responds `409` (the deadline was Sat 05/12 00:00)

#### Scenario: Edit or withdraw after the deadline
- **WHEN** Chi updates the window of, or deletes, her registration for week 2026-12-07 at Sun 06/12 08:00 shop time
- **THEN** the system responds `409` and the registration is unchanged

#### Scenario: Manager still assigns after the deadline
- **WHEN** the NVL manager assigns Chi to Sáng of Mon 07/12 at Sun 06/12 08:00 shop time
- **THEN** the assignment is created

### Requirement: No registration on a closed khung or day
Creating or updating one's own availability on a khung that is closed, or whose day is closed,
SHALL be rejected with `409` and a Vietnamese message (`details.code: "SHIFT_CLOSED"`). Deleting a
registration on a closed khung or day is allowed (before the deadline).

#### Scenario: Register on a Nghỉ khung
- **GIVEN** Tối of Thu 10/12 is closed
- **WHEN** An registers on it before the deadline
- **THEN** the system responds `409` with `details.code: "SHIFT_CLOSED"` and nothing is created

#### Scenario: Register on an Đóng cửa day
- **GIVEN** Fri 11/12 is closed
- **WHEN** An registers on Sáng of Fri 11/12
- **THEN** the system responds `409`

### Requirement: Staff register only at their own branches
Creating an availability SHALL be rejected with `403` and a Vietnamese message
(`details.code: "BRANCH_NOT_MEMBER"`) when the khung's branch is not one of the caller's employee
branches. A non-existent khung still yields `404`, and registering for another employee still
yields `403`.

#### Scenario: Register at another branch
- **GIVEN** Dũng works only at Tân Tạo
- **WHEN** Dũng registers on an NVL khung
- **THEN** the system responds `403` with `details.code: "BRANCH_NOT_MEMBER"` and nothing is created

#### Scenario: Register at an own branch
- **GIVEN** Dũng works at Tân Tạo
- **WHEN** Dũng registers on a Tân Tạo khung before the deadline
- **THEN** the system responds `201`

### Requirement: Registration status is set by the system only
`POST /availability` and `PATCH /availability/:id` SHALL NOT accept `status`; a body containing it
SHALL be rejected with `400`. A new availability SHALL always be `REGISTERED`; it becomes
`ASSIGNED` only when an assignment is created from it.

#### Scenario: Self-assigning is rejected
- **WHEN** An posts `POST /availability` with `status: "ASSIGNED"`
- **THEN** the system responds `400` and nothing is created

#### Scenario: Default status
- **WHEN** An registers without `status`
- **THEN** the availability is created with `status: "REGISTERED"`

### Requirement: Assignment planned window
An assignment SHALL carry an optional planned window `plannedStartTime`/`plannedEndTime`
(floating wall-clock times sent with a `Z` suffix; both null = the whole khung). `POST /assignments`
and `PATCH /assignments/:id` SHALL accept both or neither; one without the other (including a lone
`null`), a time with another offset, start not before end, or a window outside the target khung
SHALL be rejected with `400`. On `PATCH`, both `null` SHALL clear the window. A stored window is
validated only when the request sets it; a `PATCH` that does not touch it SHALL NOT fail because the
khung's times changed since. The window SHALL appear in assignment responses and in the assignment
entries of `GET /schedules/weeks/:weekStart`.

#### Scenario: Planned window inside the khung
- **WHEN** the manager assigns Bình to Sáng (08:00–12:00) with planned `10:00–12:00`
- **THEN** the assignment is created with `plannedStartTime` 10:00 and `plannedEndTime` 12:00, and
  the week payload shows that window on Bình's assignment

#### Scenario: Planned window outside the khung
- **WHEN** the manager assigns Bình to Sáng (08:00–12:00) with planned `07:00–12:00`
- **THEN** the system responds `400` and nothing is created

#### Scenario: Only one bound
- **WHEN** the manager sends only `plannedStartTime`
- **THEN** the system responds `400`

#### Scenario: Unrelated edit after the khung was narrowed
- **GIVEN** Bình's assignment has planned `10:00–12:00` and the manager later narrowed Sáng to `11:00–12:00`
- **WHEN** the manager patches only the assignment's `note`
- **THEN** the system responds `200` and the planned window is unchanged

#### Scenario: Clear the window
- **GIVEN** Bình's assignment has planned `10:00–12:00`
- **WHEN** the manager patches it with `plannedStartTime: null, plannedEndTime: null`
- **THEN** both are null (whole khung)

### Requirement: Planned window follows the registration
When an assignment is created from an availability that has a custom window and the body carries
no planned times, the system SHALL copy the availability's window into the planned window, unless
that window no longer fits the khung (the khung was narrowed after registering), in which case the
assignment gets the whole khung. Planned times in the body take precedence. When `PATCH /assignments/:id` moves the assignment to another
khung without planned times in the body, the planned window SHALL be cleared.

#### Scenario: Copy the registered window
- **GIVEN** Bình registered Sáng with window `10:00–12:00`
- **WHEN** the manager assigns Bình from that availability without planned times
- **THEN** the assignment has planned `10:00–12:00`

#### Scenario: Body overrides the registered window
- **GIVEN** Bình registered Sáng with window `10:00–12:00`
- **WHEN** the manager assigns Bình from that availability with planned `09:00–12:00`
- **THEN** the assignment has planned `09:00–12:00`

#### Scenario: Moving to another khung clears the window
- **GIVEN** Bình's assignment on Sáng has planned `10:00–12:00`
- **WHEN** the manager moves it to Trưa without planned times
- **THEN** the assignment is on Trưa with no planned window

### Requirement: Employee sees own assignments, draft days included
The seeded `Employee` role's `read` grant on `assignments` SHALL be `{ employeeId: "$self" }`, so an
employee sees their own assignments as soon as they are created, on draft (unpublished) days too
(D8). `GET /assignments` and `GET /assignments/:id` SHALL still never return another employee's
assignment to an Employee. Manager and Admin visibility is unchanged. Whether a day is a draft stays
visible through its master shift's `publishedAt`.

#### Scenario: Draft assignment visible to its employee
- **GIVEN** An is assigned Sáng of Mon 07/12 and the week is unpublished
- **WHEN** An calls `GET /assignments`
- **THEN** that assignment is in the result, and its master shift has `publishedAt: null`

#### Scenario: Other employees' assignments stay hidden
- **GIVEN** Bình is assigned Sáng of Mon 07/12
- **WHEN** An calls `GET /assignments/<Bình's assignment id>`
- **THEN** the system responds `404`

### Requirement: An assigned registration is locked for staff
`PATCH /availability/:id` and `DELETE /availability/:id` on the caller's own registration SHALL be
rejected with `409`, message "Bạn đã được xếp ca này, liên hệ quản lý để đổi" and `details.code:
"ALREADY_ASSIGNED"`, when the employee holds an assignment on that khung (published or draft,
linked to the registration or not), or while an assignment is still linked to that registration.
This check SHALL run before the closed-khung and deadline
checks. An Admin deleting another employee's registration is not affected.

#### Scenario: Withdraw after being assigned
- **GIVEN** An registered Sáng of Mon 07/12 and the manager assigned An there (week still draft)
- **WHEN** An calls `DELETE /availability/:id` before the deadline
- **THEN** the system responds `409` with `details.code: "ALREADY_ASSIGNED"` and the registration
  and assignment are unchanged

#### Scenario: Change the window after being assigned
- **WHEN** An calls `PATCH /availability/:id` with a new window
- **THEN** the system responds `409` with `details.code: "ALREADY_ASSIGNED"`

#### Scenario: Not assigned yet
- **GIVEN** An registered Trưa and has no assignment there
- **WHEN** An withdraws it before the deadline
- **THEN** the registration is deleted

### Requirement: Clearing a registration window
`PATCH /availability/:id` SHALL accept `startTime: null` and `endTime: null` together to clear a
custom window (back to the whole khung). Omitted fields SHALL leave the window unchanged. Exactly
one of them `null`, or one `null` and the other a time, SHALL be rejected with `400`.

#### Scenario: Back to whole khung
- **GIVEN** Bình registered Sáng `10:00–12:00`
- **WHEN** Bình sends `PATCH /availability/:id` `{ "startTime": null, "endTime": null }`
- **THEN** the registration has `startTime: null` and `endTime: null`

#### Scenario: Half cleared
- **WHEN** Bình sends `{ "startTime": null, "endTime": "2026-12-07T12:00:00.000Z" }`
- **THEN** the system responds `400`

### Requirement: Unassigning resets the registration
When an assignment linked to a registration is deleted, the system SHALL set that registration's
status back to `REGISTERED` in the same transaction, and SHALL audit that change on the
`availability` subject (`action: 'update'`) in the same transaction; the assignment's own `delete`
audit row is written in it too. Assigning from a registration audits its `ASSIGNED` flip the same way.

#### Scenario: Manager removes an assignment
- **GIVEN** An's registration on Sáng is `ASSIGNED` through an assignment
- **WHEN** the manager calls `DELETE /assignments/:id`
- **THEN** An's registration has status `REGISTERED`

