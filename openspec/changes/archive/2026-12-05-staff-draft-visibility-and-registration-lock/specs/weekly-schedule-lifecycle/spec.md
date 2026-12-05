## REMOVED Requirements

### Requirement: Employee sees own assignments of published days only
**Reason**: D8 — staff see their own assignments on draft days too; replaced by "Employee sees own
assignments, draft days included".
**Migration**: re-seed (Employee `read:assignments` condition becomes `{ employeeId: "$self" }`).

### Requirement: Availability does not reveal draft assignments
**Reason**: D8 — staff may see their own draft assignments, so an `ASSIGNED` registration is no
longer shown as `REGISTERED`.
**Migration**: none for clients; `/availability` now returns the stored status. The frontend greys
draft assignments itself (B23).

## ADDED Requirements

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
