# Spec Delta

## ADDED Requirements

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
